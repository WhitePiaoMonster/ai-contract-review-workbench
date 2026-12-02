/*
 * 本机 PDF / DOCX 文字提取适配层。
 *
 * 设计边界：
 * - 只在同源环回页面按需加载，不发起跨源请求，不上传原始文件。
 * - PDF 使用负责人提供的 PDF.js 5.6.205 资源，只调用 getDocument + getTextContent。
 * - DOCX 使用负责人提供的 JSZip 3.10.1 UMD，只在隔离 Worker 中解压正文 XML。
 * - 不在本模块中渲染 HTML、不执行文档脚本、不读取凭据。
 * - 解析在独立 Worker 中执行；主线程只接收正文 XML 并用标准 DOMParser 提取文字。
 */

import {
  ContractOcrError,
  MAX_IMAGE_EDGE,
  MAX_IMAGE_PIXELS,
  OCR_LOW_CONFIDENCE,
  OCR_MAX_PAGES,
  OCR_TIMEOUT_MS,
  formatOcrPageList,
  recognizeOcrPages,
  validateImageForOcr,
} from "./contract-document-ocr.mjs";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_CONTRACT_UTF16_UNITS = 20000;
export const MAX_PDF_PAGES = 300;
export const MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
export const MAX_DOCX_ENTRIES = 2000;
export const MAX_DOCX_XML_BYTES = 2 * 1024 * 1024;
export const PARSE_TIMEOUT_MS = 45000;
export const DOC_PARSE_TIMEOUT_MS = 15000;
export const MAX_PDF_RENDER_PIXELS = 8 * 1000 * 1000;
export const MAX_PDF_RENDER_SCALE = 3;
export const DOC_TEXT_ENDPOINT = "/api/document/doc-text";
export { MAX_IMAGE_EDGE, MAX_IMAGE_PIXELS, OCR_MAX_PAGES, OCR_TIMEOUT_MS };

const DOCUMENT_PARSER_DIR = "./document-parser/";
const PDF_CMAP_DIR = `${DOCUMENT_PARSER_DIR}cmaps/`;
const PDF_STANDARD_FONT_DIR = `${DOCUMENT_PARSER_DIR}standard_fonts/`;
const PDF_WORKER_PATH = `${DOCUMENT_PARSER_DIR}pdf.worker.mjs`;
const PDF_LIBRARY_PATH = `${DOCUMENT_PARSER_DIR}pdf.mjs`;
const JSZIP_PATH = `${DOCUMENT_PARSER_DIR}jszip.min.js`;
const DOCX_REQUIRED_ENTRIES = Object.freeze(["[Content_Types].xml", "word/document.xml"]);
const WORD_NAMESPACES = Object.freeze([
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  "http://purl.oclc.org/ooxml/wordprocessingml/main",
]);

export class DocumentParseError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "DocumentParseError";
    this.code = code;
    if (Array.isArray(details.pages) && details.pages.length) {
      this.pages = details.pages.slice();
    }
  }
}

function fail(code, message, details) {
  throw new DocumentParseError(code, message, details);
}

function toUint8Array(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

function toArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function asciiPrefix(bytes, length = 1024) {
  const end = Math.min(bytes.length, length);
  let text = "";
  for (let index = 0; index < end; index += 1) {
    text += String.fromCharCode(bytes[index]);
  }
  return text;
}

function hasZipSignature(bytes) {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06)
  );
}

function hasCompoundFileSignature(bytes) {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

export function detectDocumentExtension(filename) {
  const name = typeof filename === "string" ? filename : "";
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function validateLocalDocumentSelection(file) {
  if (!file || typeof file !== "object") {
    fail("FILE_REQUIRED", "请选择一个本机文件后再开始解析。");
  }
  const name = typeof file.name === "string" ? file.name.trim() : "";
  const size = Number(file.size);
  if (!name || !Number.isFinite(size) || size < 0) {
    fail("FILE_INVALID", "无法读取该文件的基本信息，请重新选择。");
  }
  if (size === 0) {
    fail("FILE_EMPTY", "文件为空，未读取到任何内容；请重新导出或选择其他文件。");
  }
  if (size > MAX_FILE_BYTES) {
    fail("FILE_TOO_LARGE", "文件超过 10 MiB，请压缩、拆分后再上传。本工具不会截断文件。");
  }
  const extension = detectDocumentExtension(name);
  if (
    extension !== "pdf" &&
    extension !== "docx" &&
    extension !== "doc" &&
    extension !== "png" &&
    extension !== "jpg" &&
    extension !== "jpeg"
  ) {
    fail(
      "FILE_TYPE_UNSUPPORTED",
      "本机解析只支持 PDF、.doc、.docx、PNG 与 JPG/JPEG；TXT 会按 UTF-8 在页面读取。",
    );
  }
  return { extension, name, size };
}

export function isPdfSignature(value) {
  const bytes = toUint8Array(value);
  if (!bytes) return false;
  return asciiPrefix(bytes).includes("%PDF-");
}

export function isDocxSignature(value) {
  const bytes = toUint8Array(value);
  return !!bytes && hasZipSignature(bytes);
}

function assertPdfBytes(value) {
  const bytes = toUint8Array(value);
  if (!bytes || bytes.length === 0) {
    fail("FILE_EMPTY", "PDF 文件为空，未读取到任何内容；请重新导出或选择其他文件。");
  }
  if (!isPdfSignature(bytes)) {
    fail(
      "PDF_SIGNATURE",
      "文件内容不是有效的 PDF（未找到 %PDF- 签名），可能已损坏或扩展名不正确。",
    );
  }
  return bytes;
}

function readUint16(view, offset) {
  return view.getUint16(offset, true);
}

function readUint32(view, offset) {
  return view.getUint32(offset, true);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

/** 标准 CRC-32（IEEE 802.3，无符号），只用于校验正文 XML 的有限字节。 */
function computeCrc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function decodeZipName(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return "";
  }
}

/**
 * 只读取 ZIP 中央目录，不在这里解压。用于在交给 JSZip 之前限制
 * 条目数和解压后总量，并识别加密/缺少正文的伪 DOCX。
 */
export function inspectZipDirectory(value) {
  const bytes = toUint8Array(value);
  if (!bytes || bytes.length < 22) {
    fail("DOCX_SIGNATURE", "文件内容不是有效的 .docx（ZIP 结构不完整）。");
  }
  if (!hasZipSignature(bytes)) {
    fail(
      "DOCX_SIGNATURE",
      "文件内容不是有效的 .docx（未找到 ZIP 签名）。旧版 .doc 或加密文件请先在 Word 中另存为普通 .docx。",
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const searchStart = Math.max(0, bytes.length - 22 - 0xffff);
  let eocd = -1;
  for (let index = bytes.length - 22; index >= searchStart; index -= 1) {
    if (readUint32(view, index) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) {
    fail("DOCX_INVALID", "无法读取 .docx 的 ZIP 目录，文件可能已损坏。");
  }

  const diskNumber = readUint16(view, eocd + 4);
  const directoryDisk = readUint16(view, eocd + 6);
  const entriesOnDisk = readUint16(view, eocd + 8);
  const totalEntries = readUint16(view, eocd + 10);
  const directorySize = readUint32(view, eocd + 12);
  const directoryOffset = readUint32(view, eocd + 16);
  const commentLength = readUint16(view, eocd + 20);
  if (
    diskNumber !== 0 ||
    directoryDisk !== 0 ||
    entriesOnDisk !== totalEntries
  ) {
    fail("DOCX_UNSUPPORTED", "该 .docx 使用了不支持的分卷 ZIP 结构，请重新另存为普通 .docx。");
  }
  if (
    totalEntries === 0xffff ||
    directorySize === 0xffffffff ||
    directoryOffset === 0xffffffff
  ) {
    fail("DOCX_UNSUPPORTED", "该 .docx 使用了 ZIP64 结构，当前边界不支持；请重新另存为普通 .docx。");
  }
  if (eocd + 22 + commentLength > bytes.length) {
    fail("DOCX_INVALID", "DOCX 的 ZIP 尾部信息不完整，文件可能已损坏。");
  }
  if (totalEntries === 0) {
    fail("DOCX_INVALID", "DOCX 的 ZIP 包为空，未找到正文。");
  }
  if (totalEntries > MAX_DOCX_ENTRIES) {
    fail(
      "DOCX_TOO_MANY_ENTRIES",
      `DOCX 内含 ${totalEntries} 个条目，超过 ${MAX_DOCX_ENTRIES} 个的安全上限；请精简文档后重试。`,
    );
  }
  if (directoryOffset + directorySize > bytes.length) {
    fail("DOCX_INVALID", "DOCX 的 ZIP 中央目录越界，文件可能已损坏。");
  }

  const entries = [];
  let offset = directoryOffset;
  let totalUncompressedBytes = 0;
  for (let index = 0; index < totalEntries; index += 1) {
    if (offset + 46 > bytes.length || readUint32(view, offset) !== 0x02014b50) {
      fail("DOCX_INVALID", "DOCX 的 ZIP 中央目录损坏，无法安全读取。");
    }
    const flags = readUint16(view, offset + 8);
    const compressedSize = readUint32(view, offset + 20);
    const uncompressedSize = readUint32(view, offset + 24);
    const nameLength = readUint16(view, offset + 28);
    const extraLength = readUint16(view, offset + 30);
    const entryCommentLength = readUint16(view, offset + 32);
    const localHeaderOffset = readUint32(view, offset + 42);
    const nextOffset =
      offset + 46 + nameLength + extraLength + entryCommentLength;
    if (nextOffset > bytes.length) {
      fail("DOCX_INVALID", "DOCX 的 ZIP 条目信息越界，文件可能已损坏。");
    }
    if ((flags & 0x0001) !== 0) {
      fail(
        "DOCX_ENCRYPTED",
        "该 DOCX 仍受密码/加密保护，无法直接读取。请在 Word 中取消密码后另存为普通 .docx。",
      );
    }
    const name = decodeZipName(bytes.subarray(offset + 46, offset + 46 + nameLength));
    if (!name || name.startsWith("/") || name.includes("\\")) {
      fail("DOCX_INVALID", "DOCX 内含不安全的 ZIP 路径，已拒绝解析。");
    }
    const segments = name.split("/");
    if (segments.some((segment) => segment === ".." || segment === ".")) {
      fail("DOCX_INVALID", "DOCX 内含目录穿越路径，已拒绝解析。");
    }
    if (localHeaderOffset >= bytes.length) {
      fail("DOCX_INVALID", "DOCX 的 ZIP 条目偏移越界，文件可能已损坏。");
    }
    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > MAX_DOCX_UNCOMPRESSED_BYTES) {
      fail(
        "DOCX_TOO_LARGE_UNCOMPRESSED",
        `DOCX 解压后超过 ${Math.round(MAX_DOCX_UNCOMPRESSED_BYTES / 1024 / 1024)} MiB 的安全上限；请拆分或精简文档后重试。本工具不会解压超限文件。`,
      );
    }
    entries.push({
      name,
      compressionMethod: readUint16(view, offset + 10),
      crc32: readUint32(view, offset + 16),
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    offset = nextOffset;
  }
  if (entries.length !== totalEntries) {
    fail("DOCX_INVALID", "DOCX 的 ZIP 条目数与目录声明不一致，文件可能已损坏。");
  }

  const names = new Set(entries.map((entry) => entry.name));
  for (const required of DOCX_REQUIRED_ENTRIES) {
    if (!names.has(required)) {
      fail(
        "DOCX_INVALID",
        "该文件不是可解析的 .docx（缺少标准正文结构）。请从 Word 另存为 .docx 后重试。",
      );
    }
  }

  return {
    entries,
    names,
    totalEntries,
    totalUncompressedBytes,
    mediaCount: entries.filter((entry) => entry.name.startsWith("word/media/")).length,
    embeddedObjectCount: entries.filter((entry) => entry.name.startsWith("word/embeddings/")).length,
    headerFooterCount: entries.filter((entry) => /^word\/(header|footer)\d*\.xml$/i.test(entry.name)).length,
    noteCount: entries.filter((entry) => /^word\/(footnotes|endnotes|comments)\.xml$/i.test(entry.name)).length,
  };
}

function docxXmlTooLargeError() {
  return new DocumentParseError(
    "DOCX_XML_TOO_LARGE",
    `DOCX 正文 XML 超过 ${Math.round(MAX_DOCX_XML_BYTES / 1024 / 1024)} MiB 的安全上限；请精简正文后重试。本工具不会解压或读取超限正文。`,
  );
}

async function readEntryBytesLimited(entry, limit) {
  if (typeof entry.internalStream === "function") {
    return await new Promise((resolve, reject) => {
      let settled = false;
      let total = 0;
      const chunks = [];
      const finish = (handler, value) => {
        if (settled) return;
        settled = true;
        handler(value);
      };
      let stream;
      try {
        stream = entry.internalStream("uint8array");
      } catch {
        finish(
          reject,
          new DocumentParseError("DOCX_INVALID", "无法读取 DOCX 正文 XML，文件可能已损坏。"),
        );
        return;
      }
      if (!stream || typeof stream.on !== "function" || typeof stream.resume !== "function") {
        finish(
          reject,
          new DocumentParseError("DOCX_INVALID", "DOCX 解压流不可用，无法安全读取正文。"),
        );
        return;
      }
      stream.on("data", (chunk) => {
        if (settled) return;
        const part = toUint8Array(chunk);
        if (!part) {
          finish(
            reject,
            new DocumentParseError("DOCX_INVALID", "DOCX 正文 XML 解压结果无效。"),
          );
          return;
        }
        total += part.byteLength;
        if (total > limit) {
          // 只读取正文 XML：一旦实际输出超限立即暂停流并拒绝，绝不继续解压。
          try {
            stream.pause?.();
          } catch {
            // 暂停失败不影响拒绝结果。
          }
          finish(reject, docxXmlTooLargeError());
          return;
        }
        chunks.push(part);
      });
      stream.on("error", () => {
        finish(
          reject,
          new DocumentParseError("DOCX_INVALID", "DOCX 正文 XML 解压失败，文件可能已损坏。"),
        );
      });
      stream.on("end", () => {
        if (settled) return;
        const output = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          output.set(chunk, offset);
          offset += chunk.byteLength;
        }
        finish(resolve, output);
      });
      try {
        stream.resume?.();
      } catch {
        finish(
          reject,
          new DocumentParseError("DOCX_INVALID", "DOCX 正文 XML 解压流启动失败。"),
        );
      }
    });
  }

  let data;
  try {
    data = await entry.async("uint8array");
  } catch {
    throw new DocumentParseError("DOCX_INVALID", "DOCX 正文 XML 解压失败，文件可能已损坏。");
  }
  const bytes = toUint8Array(data);
  if (!bytes) {
    throw new DocumentParseError("DOCX_INVALID", "DOCX 正文 XML 解压结果无效。");
  }
  if (bytes.byteLength > limit) throw docxXmlTooLargeError();
  return bytes;
}

function assertDocumentXmlIntegrity(documentEntry, xmlBytes) {
  // 假元数据/旧注入可能没有中央目录的 CRC 与声明大小；只有真实校验字段齐全时才检查。
  if (
    !documentEntry ||
    !Number.isFinite(documentEntry.crc32) ||
    !Number.isFinite(documentEntry.uncompressedSize)
  ) {
    return;
  }
  if (xmlBytes.byteLength !== documentEntry.uncompressedSize) {
    fail(
      "DOCX_INVALID",
      "DOCX 正文 XML 的实际大小与 ZIP 中央目录声明不一致，文件可能已损坏。",
    );
  }
  if (computeCrc32(xmlBytes) !== (documentEntry.crc32 >>> 0)) {
    fail("DOCX_INVALID", "DOCX 正文 XML 的 CRC-32 校验失败，文件可能已损坏。");
  }
}

function decodeXmlBytes(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new DocumentParseError(
      "DOCX_INVALID",
      "DOCX 正文 XML 不是有效的 UTF-8 文本，无法可靠提取。请重新另存为 .docx 后重试。",
    );
  }
}

function classifyDocxError(error, { mediaCount = 0 } = {}) {
  if (error instanceof DocumentParseError) return error;
  const name = typeof error?.name === "string" ? error.name : "";
  const message = typeof error?.message === "string" ? error.message : "";
  if (/password|encrypt|decrypt/i.test(name + " " + message)) {
    return new DocumentParseError(
      "DOCX_ENCRYPTED",
      "该 DOCX 受密码或加密保护，无法读取文字。请在 Word 中取消密码后另存为普通 .docx。",
    );
  }
  if (/failed to fetch|dynamically imported|module script|importing|jszip/i.test(message)) {
    return new DocumentParseError(
      "PARSER_ASSETS_MISSING",
      "DOCX 解析资源缺失或加载失败。请确认本机服务已提供 document-parser/jszip.min.js；本工具不会从 CDN 下载。",
    );
  }
  if (/zip|corrupt|invalid|end of central directory|unexpected/i.test(name + " " + message)) {
    return new DocumentParseError(
      "DOCX_INVALID",
      "DOCX 结构损坏或不是标准 Word 文档，无法可靠提取文字。请重新另存为 .docx 后重试。",
    );
  }
  if (mediaCount > 0) {
    return new DocumentParseError(
      "DOCX_PARSE_FAILED",
      "DOCX 解析失败，且文档含图片；图片中的文字无法读取。请重新另存为文本版 .docx 后重试。",
    );
  }
  return new DocumentParseError(
    "DOCX_PARSE_FAILED",
    "DOCX 解析失败，未得到可用文字。请重新另存为 .docx，或粘贴文字后重试。",
  );
}

async function defaultLoadJSZip() {
  const moduleUrl = new URL(JSZIP_PATH, import.meta.url).href;
  let loaded;
  try {
    loaded = await import(moduleUrl);
  } catch {
    fail(
      "PARSER_ASSETS_MISSING",
      "DOCX 解析模块未加载。请确认本机服务已提供 document-parser/jszip.min.js，并检查文件是否完整。",
    );
  }
  const candidate =
    (loaded && typeof loaded.loadAsync === "function" && loaded) ||
    (loaded?.default && typeof loaded.default.loadAsync === "function" && loaded.default) ||
    (typeof globalThis.JSZip?.loadAsync === "function" && globalThis.JSZip);
  if (!candidate) {
    fail(
      "PARSER_ASSETS_MISSING",
      "DOCX 解析模块不完整（缺少 JSZip.loadAsync）。请使用负责人选定的 JSZip 3.10.1 UMD。",
    );
  }
  return candidate;
}

/**
 * 隔离 Worker 入口：先校验 ZIP 中央目录，再用 JSZip 只解压 word/document.xml。
 * 不读取 word/media、页眉页脚、嵌入对象或任何外部关系文件。
 */
export async function readDocxDocumentXml(value, options = {}) {
  const bytes = toUint8Array(value);
  if (!bytes || bytes.length === 0) {
    fail("FILE_EMPTY", "DOCX 文件为空，未读取到任何内容；请重新导出或选择其他文件。");
  }
  if (hasCompoundFileSignature(bytes)) {
    fail(
      "DOCX_ENCRYPTED",
      "该文件可能是受密码/加密保护的 DOCX，或扩展名被改成了 .docx 的旧版 .doc；无法读取文字。请在 Word 中取消密码并另存为普通 .docx 后重试。",
    );
  }
  if (!hasZipSignature(bytes)) {
    fail(
      "DOCX_SIGNATURE",
      "文件内容不是有效的 .docx（未找到 ZIP 签名）。旧版 .doc 或加密文件请先在 Word 中另存为普通 .docx。",
    );
  }

  let zip;
  try {
    zip =
      typeof options.inspectZip === "function"
        ? await options.inspectZip(bytes)
        : inspectZipDirectory(bytes);
  } catch (error) {
    throw classifyDocxError(error);
  }
  if (
    !zip ||
    !(zip.names instanceof Set) ||
    !zip.names.has("word/document.xml") ||
    !zip.names.has("[Content_Types].xml")
  ) {
    fail(
      "DOCX_INVALID",
      "该文件不是可解析的 .docx（缺少标准正文结构）。请从 Word 另存为 .docx 后重试。",
    );
  }

  const documentEntry = Array.isArray(zip.entries)
    ? zip.entries.find((entry) => entry.name === "word/document.xml")
    : null;
  if (documentEntry) {
    if (documentEntry.compressionMethod !== 0 && documentEntry.compressionMethod !== 8) {
      fail(
        "DOCX_UNSUPPORTED",
        "DOCX 正文使用了不支持的压缩方式，请重新另存为普通 .docx 后重试。",
      );
    }
    if (
      Number.isFinite(documentEntry.uncompressedSize) &&
      documentEntry.uncompressedSize > MAX_DOCX_XML_BYTES
    ) {
      throw docxXmlTooLargeError();
    }
  }

  const loadJSZip =
    typeof options.loadJSZip === "function" ? options.loadJSZip : defaultLoadJSZip;
  let JSZip;
  try {
    JSZip = await loadJSZip();
  } catch (error) {
    throw classifyDocxError(error, { mediaCount: zip.mediaCount || 0 });
  }
  if (!JSZip || typeof JSZip.loadAsync !== "function") {
    fail(
      "PARSER_ASSETS_MISSING",
      "DOCX 解析模块不完整（缺少 JSZip.loadAsync）。请使用负责人选定的 JSZip 3.10.1 UMD。",
    );
  }

  let archive;
  try {
    archive = await JSZip.loadAsync(bytes, { checkCRC32: false });
  } catch (error) {
    throw classifyDocxError(error, { mediaCount: zip.mediaCount || 0 });
  }
  if (!archive || typeof archive.file !== "function") {
    fail(
      "PARSER_ASSETS_MISSING",
      "DOCX 解析模块未返回可读取的档案对象。请确认 document-parser/jszip.min.js 是负责人选定的 JSZip 3.10.1。",
    );
  }

  // 只取正文条目；JSZip 在调用 file/internalStream 前不会解压其他条目。
  let entry;
  try {
    entry = archive.file("word/document.xml");
  } catch (error) {
    throw classifyDocxError(error, { mediaCount: zip.mediaCount || 0 });
  }
  if (!entry) {
    fail(
      "DOCX_INVALID",
      "DOCX 缺少 word/document.xml 正文条目，无法提取文字。",
    );
  }

  let xmlBytes;
  try {
    xmlBytes = await readEntryBytesLimited(entry, MAX_DOCX_XML_BYTES);
  } catch (error) {
    throw classifyDocxError(error, { mediaCount: zip.mediaCount || 0 });
  }
  if (xmlBytes.byteLength > MAX_DOCX_XML_BYTES) throw docxXmlTooLargeError();
  assertDocumentXmlIntegrity(documentEntry, xmlBytes);
  const documentXml = decodeXmlBytes(xmlBytes);
  if (!documentXml.trim()) {
    fail("DOCX_NO_TEXT", "DOCX 的正文 XML 为空，未提取到任何文字。请提供带文字正文的 DOCX。");
  }
  if (/<!DOCTYPE/i.test(documentXml) || /<!\s*ENTITY/i.test(documentXml)) {
    fail(
      "DOCX_XML_UNSAFE",
      "DOCX 正文 XML 包含 DOCTYPE/实体声明，已拒绝解析。请重新另存为普通 .docx 后重试。",
    );
  }

  return {
    format: "docx",
    documentXml,
    meta: {
      mediaCount: zip.mediaCount || 0,
      embeddedObjectCount: zip.embeddedObjectCount || 0,
      headerFooterCount: zip.headerFooterCount || 0,
      noteCount: zip.noteCount || 0,
      totalEntries: zip.totalEntries || 0,
    },
  };
}

function isWordNamespace(namespaceUri) {
  return WORD_NAMESPACES.includes(namespaceUri);
}

function isWordNode(node) {
  return !!node && isWordNamespace(node.namespaceURI);
}

function nodeChildren(node) {
  if (!node || !node.children) return [];
  return Array.from(node.children);
}

function wordChildren(node, localName) {
  return nodeChildren(node).filter(
    (child) => isWordNode(child) && child.localName === localName,
  );
}

function containsWordElement(root, localName) {
  const stack = nodeChildren(root);
  while (stack.length > 0) {
    const node = stack.pop();
    if (isWordNode(node) && node.localName === localName) return true;
    stack.push(...nodeChildren(node));
  }
  return false;
}

function scanDocxBody(body) {
  const flags = {
    blocking: new Set(),
    textBoxes: false,
    images: false,
    revisions: false,
    fields: false,
    unsupported: false,
  };
  const stack = [body];
  while (stack.length > 0) {
    const node = stack.pop();
    for (const child of nodeChildren(node)) {
      const localName = typeof child.localName === "string" ? child.localName : "";
      if (!isWordNode(child)) {
        stack.push(child);
        continue;
      }
      switch (localName) {
        case "sdt":
          flags.blocking.add("内容控件（w:sdt）");
          break;
        case "object":
        case "altChunk":
        case "subDoc":
        case "contentPart":
          flags.blocking.add("嵌入对象或外部内容（w:object / w:altChunk 等）");
          break;
        case "txbxContent":
          flags.textBoxes = true;
          break;
        case "drawing":
        case "pict":
          flags.images = true;
          if (containsWordElement(child, "txbxContent")) flags.textBoxes = true;
          break;
        case "ins":
        case "del":
        case "moveFrom":
        case "moveTo":
          flags.revisions = true;
          stack.push(child);
          break;
        case "fldSimple":
          flags.fields = true;
          stack.push(child);
          break;
        case "instrText":
          flags.fields = true;
          break;
        default:
          stack.push(child);
          break;
      }
    }
  }
  return flags;
}

function trimLineEnds(text) {
  return text.replace(/[ \t]+$/gm, "");
}

function extractParagraphText(paragraph, context) {
  let text = "";
  const walk = (node) => {
    for (const child of nodeChildren(node)) {
      const localName = typeof child.localName === "string" ? child.localName : "";
      if (!isWordNode(child)) continue;
      switch (localName) {
        case "t":
          text += typeof child.textContent === "string" ? child.textContent : "";
          break;
        case "tab":
        case "ptab":
          text += "\t";
          break;
        case "br":
        case "cr":
          text += "\n";
          break;
        case "noBreakHyphen":
          text += "-";
          break;
        case "softHyphen":
          text += "\u00ad";
          break;
        case "delText":
        case "instrText":
          break;
        case "drawing":
        case "pict":
          context.images = true;
          if (containsWordElement(child, "txbxContent")) context.textBoxes = true;
          break;
        case "txbxContent":
          context.textBoxes = true;
          break;
        case "object":
          context.embedded = true;
          break;
        case "sdt":
          context.contentControls = true;
          break;
        case "del":
        case "moveFrom":
          // 删除/移出的修订文字不进入当前正文。
          break;
        case "pPr":
        case "rPr":
        case "tblPr":
        case "trPr":
        case "tcPr":
        case "sectPr":
          break;
        default:
          walk(child);
          break;
      }
    }
  };
  walk(paragraph);
  return text;
}

function extractTableText(table, context) {
  const rows = [];
  for (const row of wordChildren(table, "tr")) {
    const cells = [];
    for (const cell of wordChildren(row, "tc")) {
      const blocks = [];
      collectBlockText(cell, blocks, context);
      cells.push(blocks.join("\n").trim());
    }
    if (cells.length > 0) rows.push(cells.join(" | "));
  }
  return rows.join("\n");
}

function collectBlockText(container, output, context) {
  for (const child of nodeChildren(container)) {
    if (!isWordNode(child)) continue;
    const localName = child.localName;
    if (localName === "p") {
      const text = trimLineEnds(extractParagraphText(child, context));
      if (text.trim() || text.includes("\n")) output.push(text);
    } else if (localName === "tbl") {
      const text = extractTableText(child, context);
      if (text.trim()) output.push(text);
    } else if (localName === "sectPr") {
      continue;
    } else if (
      localName === "tcPr" ||
      localName === "trPr" ||
      localName === "tblPr" ||
      localName === "tblGrid" ||
      localName === "customXmlPr" ||
      localName === "sdtPr" ||
      localName === "sdtEndPr"
    ) {
      continue;
    } else if (localName === "sdt") {
      context.contentControls = true;
    } else if (localName === "del" || localName === "moveFrom") {
      // 块级删除/移出修订不进入当前正文。
      continue;
    } else if (
      localName === "ins" ||
      localName === "moveTo" ||
      localName === "customXml" ||
      localName === "sdtContent" ||
      localName === "smartTag"
    ) {
      collectBlockText(child, output, context);
    } else {
      context.unsupported = true;
      collectBlockText(child, output, context);
    }
  }
}

function utf8ByteLength(text) {
  if (typeof TextEncoder === "function") return new TextEncoder().encode(text).byteLength;
  return text.length;
}

/**
 * 主线程入口：用标准 DOMParser 解析 Worker 返回的正文 XML，再按文档顺序
 * 提取 w:p / w:tbl 中的 w:t。不执行 XML、不渲染 HTML，也不读取其他条目。
 */
export function extractDocxTextFromXml(xml, meta = {}, options = {}) {
  if (typeof xml !== "string" || !xml.trim()) {
    fail("DOCX_NO_TEXT", "DOCX 正文 XML 为空，未提取到任何文字。请提供带文字正文的 DOCX。");
  }
  if (utf8ByteLength(xml) > MAX_DOCX_XML_BYTES) throw docxXmlTooLargeError();
  if (/<!DOCTYPE/i.test(xml) || /<!\s*ENTITY/i.test(xml)) {
    fail(
      "DOCX_XML_UNSAFE",
      "DOCX 正文 XML 包含 DOCTYPE/实体声明，已拒绝解析。请重新另存为普通 .docx 后重试。",
    );
  }

  const Parser =
    typeof options.DOMParser === "function" ? options.DOMParser : globalThis.DOMParser;
  if (typeof Parser !== "function") {
    fail(
      "PARSER_DOM_UNAVAILABLE",
      "当前浏览器不支持标准 DOMParser，无法安全解析 DOCX 正文。请换用较新的浏览器或粘贴文字。",
    );
  }

  let document;
  try {
    document = new Parser().parseFromString(xml, "application/xml");
  } catch {
    fail("DOCX_XML_INVALID", "DOCX 正文 XML 解析失败，文件可能已损坏。请重新另存为 .docx 后重试。");
  }
  const root = document?.documentElement;
  if (!root || (typeof root.localName === "string" && root.localName.toLowerCase() === "parsererror")) {
    fail("DOCX_XML_INVALID", "DOCX 正文 XML 解析失败，文件可能已损坏。请重新另存为 .docx 后重试。");
  }
  if (typeof document.getElementsByTagName === "function") {
    const parserErrors = document.getElementsByTagName("parsererror");
    if (parserErrors && parserErrors.length > 0) {
      fail("DOCX_XML_INVALID", "DOCX 正文 XML 解析失败，文件可能已损坏。请重新另存为 .docx 后重试。");
    }
  }
  if (root.localName !== "document" || !isWordNamespace(root.namespaceURI)) {
    fail(
      "DOCX_INVALID",
      "DOCX 正文 XML 缺少 w:document 根元素，或不是标准 WordprocessingML。请从 Word 另存为 .docx 后重试。",
    );
  }
  const body = wordChildren(root, "body")[0];
  if (!body) {
    fail(
      "DOCX_INVALID",
      "DOCX 正文 XML 缺少 w:body，无法提取正文。请从 Word 另存为 .docx 后重试。",
    );
  }

  const scan = scanDocxBody(body);
  if (scan.blocking.size > 0) {
    fail(
      "DOCX_UNSUPPORTED_STRUCTURE",
      `DOCX 正文含无法可靠读取的结构：${[...scan.blocking].join("、")}。本工具只读取普通段落与表格文字，请另存为普通文字版后重试。`,
    );
  }

  const context = {
    contentControls: false,
    textBoxes: scan.textBoxes,
    images: scan.images,
    revisions: scan.revisions,
    fields: scan.fields,
    unsupported: scan.unsupported,
    embedded: false,
  };
  const blocks = [];
  collectBlockText(body, blocks, context);
  const text = trimLineEnds(blocks.join("\n"))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const mediaCount = Number.isFinite(meta.mediaCount) ? meta.mediaCount : 0;
  const embeddedObjectCount = Number.isFinite(meta.embeddedObjectCount)
    ? meta.embeddedObjectCount
    : 0;
  const headerFooterCount = Number.isFinite(meta.headerFooterCount)
    ? meta.headerFooterCount
    : 0;
  const noteCount = Number.isFinite(meta.noteCount) ? meta.noteCount : 0;

  if (!text) {
    if (mediaCount > 0 || context.images) {
      fail(
        "DOCX_NO_TEXT",
        "DOCX 未提取到正文文字，且文档含图片/绘图；只有图片的 DOCX 无法读取文字。请提供带文字正文的 DOCX，或先 OCR 后粘贴文字。",
      );
    }
    if (context.textBoxes) {
      fail(
        "DOCX_NO_TEXT",
        "DOCX 未提取到正文文字，且文字仅位于文本框或绘图中；这些位置的正文无法可靠读取。请另存为普通文字版后重试。",
      );
    }
    if (headerFooterCount > 0) {
      fail(
        "DOCX_NO_TEXT",
        "DOCX 正文未提取到文字；页眉页脚文字不属于正文，本工具不读取。请提供带正文文字的 DOCX。",
      );
    }
    fail(
      "DOCX_NO_TEXT",
      "DOCX 未提取到任何文字正文，可能是空白文档、仅含图片或内容控件。请提供带文字正文的 DOCX。",
    );
  }
  if (text.length > MAX_CONTRACT_UTF16_UNITS) {
    fail(
      "CONTENT_TOO_LONG",
      `DOCX 提取文字超过 ${MAX_CONTRACT_UTF16_UNITS.toLocaleString("zh-CN")} 个 UTF-16 字符单元，请拆分后重试。本工具不会截断正文。`,
    );
  }

  const warnings = [
    "DOCX 只按 word/document.xml 的正文顺序读取普通段落与表格；表格单元格以“ | ”分隔、行以换行分隔，合并单元格可能留下空单元格，引用时请以 Word 原件核对。",
  ];
  if (mediaCount > 0 || context.images) {
    const count = mediaCount > 0 ? ` ${mediaCount} 个` : "";
    warnings.push(
      `DOCX 含${count}图片/绘图；图片中的文字不会被读取。已提取的文字正文可用，但缺失的图片内容必须人工补核，不能视为已完整审查。`,
    );
  }
  if (context.textBoxes) {
    warnings.push(
      "DOCX 含文本框或绘图文字；本工具只读取正文流，文本框内容可能缺失，请以 Word 原件核对。",
    );
  }
  if (headerFooterCount > 0) {
    warnings.push("DOCX 含页眉或页脚；本工具只提取正文流，页眉页脚文字不在预览中。");
  }
  if (noteCount > 0) {
    warnings.push("DOCX 含脚注、尾注或批注；这些内容不在正文预览中，请人工核对。");
  }
  if (context.revisions) {
    warnings.push(
      "DOCX 含修订标记（插入/删除/移动）；本工具读取当前正文文字并跳过删除内容，但修订状态可能与 Word 显示不同，请以原件核对。",
    );
  }
  if (context.fields) {
    warnings.push(
      "DOCX 含域代码或自动编号；本工具只读取已生成的文字结果，域计算值与编号可能需要人工核对。",
    );
  }
  if (context.unsupported) {
    warnings.push(
      "DOCX 含未支持的正文结构；相关文字可能缺失，请人工核对或另存为普通文字版。",
    );
  }
  if (embeddedObjectCount > 0) {
    warnings.push(
      `DOCX 含 ${embeddedObjectCount} 个嵌入对象；嵌入对象中的文字不会被读取，请人工核对。`,
    );
  }

  return {
    format: "docx",
    text,
    pageCount: null,
    charCount: text.length,
    warnings,
  };
}

function joinPdfChunk(existing, next, gap, fontSize) {
  if (!existing) return next;
  if (/\s$/.test(existing) || /^\s/.test(next)) return existing + next;
  const bothNonCjk = !/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(
    existing.slice(-1) + next.slice(0, 1),
  );
  if (bothNonCjk && gap > fontSize * 0.16) return `${existing} ${next}`;
  return existing + next;
}

/**
 * 按 PDF 内容流顺序组合文本；用 hasEOL 与坐标补足缺失的换行。
 * 不重新排序页面，也不为了“好看”丢弃低置信度文本。
 */
export function layoutPdfTextItems(items) {
  if (!Array.isArray(items)) return "";
  const lines = [];
  let current = null;
  let forceBreak = false;

  for (const item of items) {
    if (!item || typeof item.str !== "string") continue;
    const text = item.str;
    if (!text) {
      if (item.hasEOL) forceBreak = true;
      continue;
    }
    const transform = Array.isArray(item.transform) ? item.transform : null;
    const x = Number(transform?.[4]);
    const y = Number(transform?.[5]);
    const fontSize = Math.max(
      Math.abs(Number(transform?.[0]) || 0),
      Math.abs(Number(transform?.[3]) || 0),
      Number(item.height) || 0,
      1,
    );
    const width = Number(item.width) || 0;
    const safeX = Number.isFinite(x) ? x : 0;
    const safeY = Number.isFinite(y) ? y : 0;
    const startsNewLine =
      !current ||
      forceBreak ||
      Math.abs(safeY - current.y) > fontSize * 0.45 ||
      safeX < current.lastEndX - fontSize * 0.8;

    if (startsNewLine) {
      current = {
        text,
        x: safeX,
        y: safeY,
        fontSize,
        lastEndX: safeX + width,
      };
      lines.push(current);
    } else {
      const gap = safeX - current.lastEndX;
      current.text = joinPdfChunk(current.text, text, gap, fontSize);
      current.lastEndX = Math.max(current.lastEndX, safeX + width);
      current.fontSize = Math.max(current.fontSize, fontSize);
    }
    forceBreak = item.hasEOL === true;
    if (forceBreak) current = null;
  }

  const output = [];
  let previous = null;
  for (const line of lines) {
    const cleaned = line.text.replace(/[ \t]+$/g, "");
    if (!cleaned) continue;
    if (
      previous &&
      Math.abs(previous.y - line.y) >
        Math.max(previous.fontSize, line.fontSize, 1) * 1.8
    ) {
      if (output[output.length - 1] !== "") output.push("");
    }
    output.push(cleaned);
    previous = line;
  }
  return output.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function formatPageList(pages) {
  if (!Array.isArray(pages) || pages.length === 0) return "";
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let index = 1; index <= sorted.length; index += 1) {
    const value = sorted[index];
    if (value === end + 1) {
      end = value;
      continue;
    }
    parts.push(start === end ? String(start) : `${start}–${end}`);
    start = value;
    end = value;
  }
  return parts.join("、");
}

function classifyPdfError(error, { page = null, passwordSeen = false } = {}) {
  if (error instanceof DocumentParseError) return error;
  const name = typeof error?.name === "string" ? error.name : "";
  const message = typeof error?.message === "string" ? error.message : "";
  if (passwordSeen || name === "PasswordException") {
    return new DocumentParseError(
      "PDF_PASSWORD",
      "该 PDF 受密码保护，无法读取文字层。请取消密码或提供未加密的文本版 PDF 后重试。",
    );
  }
  if (/worker|cmap|standard ?font|wasm|failed to fetch|dynamically imported|module script|importing/i.test(message)) {
    return new DocumentParseError(
      "PARSER_ASSETS_MISSING",
      "PDF 解析资源缺失或加载失败。请确认本机服务的 document-parser/pdf.mjs、pdf.worker.mjs、cmaps 和 standard_fonts 已由负责人放入；本工具不会从 CDN 下载。",
    );
  }
  if (/invalid|corrupt|malformed|xref|trailer/i.test(name + " " + message)) {
    return new DocumentParseError(
      "PDF_INVALID",
      "PDF 内容损坏或结构无效，无法可靠提取文字。请重新导出或提供可复制文字的 PDF。",
    );
  }
  if (page) {
    return new DocumentParseError(
      "PDF_PAGE_FAILED",
      `PDF 第 ${page} 页解析失败，本次提交已整体拒绝。请检查该页是否损坏后重试。`,
      { pages: [page] },
    );
  }
  return new DocumentParseError(
    "PDF_PARSE_FAILED",
    "PDF 解析失败，本次提交已整体拒绝。请确认文件可正常打开后重试。",
  );
}

function classifyOcrError(error, { page = null, timedOut = false } = {}) {
  if (timedOut) {
    return new DocumentParseError(
      "OCR_TIMEOUT",
      `本机 OCR 超过 ${Math.round(OCR_TIMEOUT_MS / 1000)} 秒，已终止并整体拒绝本次解析${
        page ? `（第 ${page} 页）` : ""
      }。请拆分文件或减少扫描页后重试。`,
      page ? { pages: [page] } : {},
    );
  }
  if (error instanceof DocumentParseError) return error;
  if (error instanceof ContractOcrError) {
    if (error.code === "OCR_ABORTED") return abortError();
    return new DocumentParseError(error.code, error.message, {
      pages: error.pages || (page ? [page] : []),
    });
  }
  if (page) {
    return new DocumentParseError(
      "OCR_PAGE_FAILED",
      `第 ${page} 页本机 OCR 失败，本次提交已整体拒绝。请检查该页图片或渲染结果后重试。`,
      { pages: [page] },
    );
  }
  return new DocumentParseError(
    "OCR_FAILED",
    "本机 OCR 失败，本次提交已整体拒绝。请检查图片或扫描页后重试。",
  );
}

function abortError() {
  return new DocumentParseError("PARSE_ABORTED", "已取消本次文档解析。");
}

/**
 * 在隔离 Worker 内把一页 PDF 渲染成白底 PNG。scale 同时受 3、8 MP 和
 * 最长边 6000 限制；画布在产生 PNG 后立即释放。
 */
async function renderPdfPageToPng(page, options = {}) {
  const Offscreen =
    typeof options.OffscreenCanvas === "function"
      ? options.OffscreenCanvas
      : typeof globalThis.OffscreenCanvas === "function"
        ? globalThis.OffscreenCanvas
        : null;
  if (!Offscreen) {
    fail(
      "OCR_RENDER_UNAVAILABLE",
      "当前解析 Worker 不支持 OffscreenCanvas，无法在隔离 Worker 内渲染扫描页；请使用较新的 Edge/Chromium 浏览器。",
    );
  }
  let baseViewport;
  try {
    baseViewport = page.getViewport({ scale: 1 });
  } catch {
    fail("OCR_PAGE_FAILED", "无法读取 PDF 页面尺寸，扫描页渲染失败。");
  }
  const baseWidth = Number(baseViewport?.width);
  const baseHeight = Number(baseViewport?.height);
  if (!(baseWidth > 0) || !(baseHeight > 0)) {
    fail("OCR_PAGE_FAILED", "PDF 页面尺寸无效，扫描页渲染失败。");
  }
  const scale = Math.min(
    MAX_PDF_RENDER_SCALE,
    Math.sqrt(MAX_PDF_RENDER_PIXELS / (baseWidth * baseHeight)),
    MAX_IMAGE_EDGE / baseWidth,
    MAX_IMAGE_EDGE / baseHeight,
  );
  if (!(scale > 0) || !Number.isFinite(scale)) {
    fail("OCR_PAGE_FAILED", "PDF 页面过大，无法在安全尺寸内渲染扫描页。");
  }
  const viewport = page.getViewport({ scale });
  const width = Math.max(1, Math.ceil(viewport.width));
  const height = Math.max(1, Math.ceil(viewport.height));
  if (width * height > MAX_PDF_RENDER_PIXELS || width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE) {
    fail("OCR_PAGE_FAILED", "PDF 页面渲染尺寸超过安全上限，已拒绝 OCR。");
  }

  const canvas = new Offscreen(width, height);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) {
    fail("OCR_PAGE_FAILED", "无法创建页面渲染画布。");
  }
  let renderTask = null;
  let abortReject = null;
  const abortPromise = new Promise((_, reject) => {
    abortReject = reject;
  });
  const signal = options.signal;
  const onAbort = () => {
    try {
      renderTask?.cancel?.();
    } catch {
      // 取消渲染失败不改变中止结果。
    }
    abortReject?.(abortError());
  };
  try {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    signal?.addEventListener?.("abort", onAbort, { once: true });
    renderTask = page.render({
      canvasContext: context,
      viewport,
      background: "#ffffff",
    });
    await Promise.race([renderTask.promise, abortPromise]);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return new Uint8Array(await blob.arrayBuffer());
  } catch (error) {
    if (signal?.aborted || error instanceof DocumentParseError) throw error;
    fail("OCR_PAGE_FAILED", "PDF 扫描页渲染失败，本次提交已整体拒绝。");
  } finally {
    signal?.removeEventListener?.("abort", onAbort);
    try {
      canvas.width = 0;
      canvas.height = 0;
    } catch {
      // 画布释放失败不影响已经得到的渲染结果。
    }
  }
}

const destroyedLoadingTasks = new WeakSet();

function destroyLoadingTask(loadingTask) {
  if (!loadingTask || typeof loadingTask !== "object") return;
  if (destroyedLoadingTasks.has(loadingTask)) return;
  destroyedLoadingTasks.add(loadingTask);
  try {
    const result = loadingTask.destroy?.();
    // PDF.js 的 destroy() 可能异步拒绝；这里统一吞掉清理错误，避免未处理拒绝。
    if (result && typeof result.then === "function") {
      Promise.resolve(result).catch(() => {});
    }
  } catch {
    // 清理失败不改变用户可见错误。
  }
}

function cleanupPdfPage(page) {
  try {
    const result = page?.cleanup?.();
    if (result && typeof result.then === "function") {
      Promise.resolve(result).catch(() => {});
    }
  } catch {
    // 页资源清理失败不影响已得到的解析结果。
  }
}

/** 把渲染/读取失败收敛成带页号的 OCR 安全错误，不暴露原库异常文本。 */
function withRenderedPageError(error, pageNumber, fallbackMessage) {
  if (error instanceof ContractOcrError) {
    if (error.code === "OCR_ABORTED" || (error.pages && error.pages.length > 0)) {
      return error;
    }
    return new ContractOcrError(
      error.code,
      `第 ${pageNumber} 页：${error.message}`,
      { pages: [pageNumber] },
    );
  }
  if (error instanceof DocumentParseError) {
    if (error.code === "PARSE_ABORTED") return error;
    return new ContractOcrError(
      error.code,
      `第 ${pageNumber} 页：${error.message}`,
      { pages: [pageNumber] },
    );
  }
  return new ContractOcrError("OCR_PAGE_FAILED", fallbackMessage, {
    pages: [pageNumber],
  });
}

/**
 * 只在该扫描页即将被 OCR 时读取并渲染，渲染完成后立刻清理 page；
 * 返回的 PNG bytes 交给 recognizeOcrPages 当前页使用，随后由调用方释放。
 */
async function renderPdfPageForOcr(pdf, pageNumber, renderPage, options) {
  let page = null;
  try {
    page = await pdf.getPage(pageNumber);
    return await renderPage(page, {
      signal: options.signal,
      OffscreenCanvas: options.OffscreenCanvas,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw withRenderedPageError(
      error,
      pageNumber,
      `第 ${pageNumber} 页本机 OCR 渲染失败，本次提交已整体拒绝。请检查该页是否损坏后重试。`,
    );
  } finally {
    cleanupPdfPage(page);
  }
}

function pdfAssetsMissingError() {
  return new DocumentParseError(
    "PARSER_ASSETS_MISSING",
    "PDF 解析资源缺失或加载失败。请确认本机服务的 document-parser/pdf.mjs、pdf.worker.mjs、cmaps 和 standard_fonts 已由负责人放入，且路由可访问；本工具不会从 CDN 下载，也不会把缺少字体/码表的文本当作可用正文。",
  );
}

/**
 * 在 Worker 内包住 fetch，记录 document-parser 资源的 404/网络失败。
 * PDF.js 可能会在缺 CMap/字体时静默回退；解析结束后只要出现失败，
 * 就明确拒绝，而不是把降级文本当作可用正文。
 */
function beginPdfResourceFetchTracking(fetchImpl) {
  const failures = [];
  const baseFetch =
    typeof fetchImpl === "function"
      ? fetchImpl
      : typeof globalThis.fetch === "function"
        ? globalThis.fetch
        : null;
  if (!baseFetch) {
    return { failures, restore() {} };
  }
  const assetPrefix = new URL(DOCUMENT_PARSER_DIR, import.meta.url).href;
  const originalFetch = globalThis.fetch;
  const wrappedFetch = async (input, init) => {
    let resourceUrl = "";
    try {
      const raw =
        typeof input === "string"
          ? input
          : typeof input?.url === "string"
            ? input.url
            : "";
      resourceUrl = raw ? new URL(raw, import.meta.url).href : "";
    } catch {
      resourceUrl = "";
    }
    // OCR 资源有自己的安全错误；不要把它误报成 PDF 字体/码表缺失。
    const tracked =
      resourceUrl.startsWith(assetPrefix) && !resourceUrl.includes("/ocr/");
    try {
      const response = await baseFetch(input, init);
      if (tracked && response && response.ok !== true) failures.push(resourceUrl);
      return response;
    } catch (error) {
      if (tracked) failures.push(resourceUrl);
      throw error;
    }
  };
  let installed = false;
  try {
    globalThis.fetch = wrappedFetch;
    installed = true;
  } catch {
    installed = false;
  }
  return {
    failures,
    restore() {
      if (!installed) return;
      if (globalThis.fetch !== wrappedFetch) return;
      try {
        if (originalFetch === undefined) {
          delete globalThis.fetch;
        } else {
          globalThis.fetch = originalFetch;
        }
      } catch {
        // 恢复失败不影响已经完成的解析。
      }
    },
  };
}

async function defaultLoadPdfJs() {
  const libraryUrl = new URL(PDF_LIBRARY_PATH, import.meta.url).href;
  const workerUrl = new URL(PDF_WORKER_PATH, import.meta.url).href;
  let pdfjs;
  try {
    pdfjs = await import(libraryUrl);
  } catch {
    fail(
      "PARSER_ASSETS_MISSING",
      "PDF 解析模块未加载。请确认本机服务已提供 document-parser/pdf.mjs，并检查文件是否完整。",
    );
  }
  if (pdfjs?.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  }
  return pdfjs;
}

async function runPdfExtraction(value, options = {}) {
  const bytes = assertPdfBytes(value);
  const loadPdfJs =
    typeof options.loadPdfJs === "function" ? options.loadPdfJs : defaultLoadPdfJs;
  let pdfjs;
  try {
    pdfjs = await loadPdfJs();
  } catch (error) {
    throw classifyPdfError(error);
  }
  if (!pdfjs || typeof pdfjs.getDocument !== "function") {
    fail(
      "PARSER_ASSETS_MISSING",
      "PDF 解析模块未提供 getDocument。请确认 document-parser/pdf.mjs 是负责人选定的官方版本。",
    );
  }

  let passwordSeen = false;
  let rejectPassword;
  const passwordFailure = new Promise((_, reject) => {
    rejectPassword = reject;
  });
  let loadingTask;
  try {
    loadingTask = pdfjs.getDocument({
      data: bytes,
      cMapUrl: new URL(PDF_CMAP_DIR, import.meta.url).href,
      cMapPacked: true,
      standardFontDataUrl: new URL(PDF_STANDARD_FONT_DIR, import.meta.url).href,
      // 字体和 CJK 码表由 PDF.js Worker 以同源 fetch 获取；失败时由外层
      // 资源跟踪器明确拒绝，避免缺资源时静默输出降级文本。
      useWorkerFetch: true,
      useWasm: false,
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
    });
  } catch (error) {
    throw classifyPdfError(error);
  }
  if (!loadingTask || typeof loadingTask.promise?.then !== "function") {
    fail(
      "PARSER_ASSETS_MISSING",
      "PDF 解析模块未返回有效的加载任务。请确认 document-parser/pdf.mjs 是负责人选定的官方版本。",
    );
  }

  loadingTask.onPassword = () => {
    passwordSeen = true;
    const error = new DocumentParseError(
      "PDF_PASSWORD",
      "该 PDF 受密码保护，无法读取文字层。请取消密码或提供未加密的文本版 PDF 后重试。",
    );
    destroyLoadingTask(loadingTask);
    rejectPassword(error);
  };

  let pdf;
  try {
    pdf = await Promise.race([loadingTask.promise, passwordFailure]);
  } catch (error) {
    destroyLoadingTask(loadingTask);
    throw classifyPdfError(error, { passwordSeen });
  }

  const pageTexts = [];
  const noTextPages = [];
  const ocrEnabled = options.ocr === true;
  const renderPage =
    typeof options.renderPdfPage === "function"
      ? options.renderPdfPage
      : renderPdfPageToPng;
  const ocrPageNumbers = [];
  const ocrController = new AbortController();
  let ocrTimedOut = false;
  let ocrTimer = null;
  const onOuterAbort = () => {
    try {
      ocrController.abort();
    } catch {
      // 已中止不影响后续安全错误。
    }
  };
  if (ocrEnabled) {
    if (options.signal?.aborted) throw abortError();
    options.signal?.addEventListener?.("abort", onOuterAbort, { once: true });
    ocrTimer = setTimeout(() => {
      ocrTimedOut = true;
      onOuterAbort();
    }, OCR_TIMEOUT_MS);
  }
  const cleanupOcrTimer = () => {
    if (ocrTimer) {
      clearTimeout(ocrTimer);
      ocrTimer = null;
    }
    options.signal?.removeEventListener?.("abort", onOuterAbort);
  };

  try {
    const pageCount = Number(pdf?.numPages);
    if (!Number.isInteger(pageCount) || pageCount <= 0) {
      fail("PDF_INVALID", "PDF 未声明有效页数，无法安全解析。");
    }
    if (pageCount > MAX_PDF_PAGES) {
      fail(
        "PDF_PAGE_LIMIT",
        `PDF 共 ${pageCount} 页，超过 ${MAX_PDF_PAGES} 页的安全上限。请拆分后重试；本工具不会只读取部分页。`,
      );
    }

    let totalLength = 0;
    let stopError = null;
    let nextPageNumber = 1;
    const extractPageText = async (pageNumber) => {
      let page;
      try {
        if (stopError) throw stopError;
        if (ocrEnabled && (options.signal?.aborted || ocrTimedOut)) {
          throw abortError();
        }
        page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent({
          includeMarkedContent: false,
          disableNormalization: false,
        });
        const pageText = layoutPdfTextItems(content?.items);
        pageTexts[pageNumber - 1] = pageText;
        if (!pageText.trim()) {
          noTextPages.push(pageNumber);
          if (ocrEnabled) {
            if (ocrPageNumbers.length >= OCR_MAX_PAGES) {
              fail(
                "OCR_PAGE_LIMIT",
                `需要 OCR 的页面超过 ${OCR_MAX_PAGES} 页的安全上限，本次提交已整体拒绝。请拆分 PDF 后重试。`,
                { pages: noTextPages },
              );
            }
            // 只记录扫描页号；OCR 阶段按页渲染/识别，避免同时囤积多页 PNG。
            ocrPageNumbers.push(pageNumber);
          }
        } else {
          totalLength += pageText.length + (pageNumber > 1 ? 2 : 0);
          if (totalLength > MAX_CONTRACT_UTF16_UNITS) {
            fail(
              "CONTENT_TOO_LONG",
              `PDF 提取文字超过 ${MAX_CONTRACT_UTF16_UNITS.toLocaleString("zh-CN")} 个 UTF-16 字符单元，请拆分后重试。本工具不会截断正文。`,
            );
          }
        }
      } catch (error) {
        if (error instanceof DocumentParseError) throw error;
        throw classifyPdfError(error, { page: pageNumber });
      } finally {
        cleanupPdfPage(page);
      }
    };
    const extractPageWorker = async () => {
      while (!stopError) {
        const pageNumber = nextPageNumber;
        nextPageNumber += 1;
        if (pageNumber > pageCount) return;
        try {
          await extractPageText(pageNumber);
        } catch (error) {
          if (!stopError) stopError = error;
          throw error;
        }
      }
    };
    const pdfTextWorkerCount = Math.min(4, pageCount);
    try {
      await Promise.all(
        Array.from({ length: pdfTextWorkerCount }, () => extractPageWorker()),
      );
    } catch (error) {
      throw stopError || error;
    }
    noTextPages.sort((a, b) => a - b);
    ocrPageNumbers.sort((a, b) => a - b);

    // 扫描页只保存了页号；现在按页依次渲染并识别，上一页 bytes 在识别后立即释放。
    // loadingTask 保持存活到最后一页 OCR 完成，最终在本函数的 finally 销毁。
    const ocrPages = [];
    if (ocrEnabled && ocrPageNumbers.length > 0) {
      const ocrCandidates = ocrPageNumbers.map((pageNumber) => ({
        pageNumber,
        getBytes: () =>
          renderPdfPageForOcr(pdf, pageNumber, renderPage, {
            signal: ocrController.signal,
            OffscreenCanvas: options.OffscreenCanvas,
          }),
      }));
      let ocrResults;
      try {
        ocrResults = await recognizeOcrPages(ocrCandidates, {
          signal: ocrController.signal,
          loadWorker: options.loadOcrWorker,
        });
      } catch (error) {
        throw classifyOcrError(error, { timedOut: ocrTimedOut });
      } finally {
        if (ocrTimer) clearTimeout(ocrTimer);
        options.signal?.removeEventListener?.("abort", onOuterAbort);
      }
      for (const result of ocrResults) {
        if (
          !Number.isInteger(result.pageNumber) ||
          result.pageNumber < 1 ||
          result.pageNumber > pageTexts.length
        ) {
          fail("OCR_FAILED", "本机 OCR 返回了无效页码，本次提交已整体拒绝。");
        }
        pageTexts[result.pageNumber - 1] = result.text;
        ocrPages.push({
          pageNumber: result.pageNumber,
          confidence: result.confidence,
        });
      }
    } else {
      if (ocrTimer) clearTimeout(ocrTimer);
      options.signal?.removeEventListener?.("abort", onOuterAbort);
    }

    if (noTextPages.length > 0 && !ocrEnabled) {
      const listed = formatPageList(noTextPages);
      fail(
        "PDF_NO_TEXT_PAGES",
        `PDF 第 ${listed} 页没有可读文字层（可能是扫描页、图片页或空白页）；本次提交已整体拒绝，不会跳过该页。请改用 OCR 模式或提供带文字层的 PDF。`,
        { pages: noTextPages },
      );
    }
    if (ocrEnabled && noTextPages.length > 0 && ocrPages.length !== noTextPages.length) {
      const missing = noTextPages.filter(
        (page) => !ocrPages.some((item) => item.pageNumber === page),
      );
      fail(
        "OCR_NO_TEXT",
        `PDF 第 ${formatOcrPageList(missing)} 页未得到可用 OCR 结果，本次提交已整体拒绝，不会跳过该页。`,
        { pages: missing },
      );
    }

    const text = pageTexts.join("\n\n").replace(/\r\n?/g, "\n").trim();
    if (!text) {
      fail(
        "PDF_NO_TEXT_PAGES",
        ocrEnabled
          ? "这份 PDF 没有可读文字层，且本机 OCR 未得到可用文字；本次提交已整体拒绝。"
          : "这份 PDF 没有可读文字层，可能整份为扫描件或图片；请改用 OCR 模式或提供文本版。",
        { pages: pageTexts.map((_, index) => index + 1) },
      );
    }
    if (text.length > MAX_CONTRACT_UTF16_UNITS) {
      fail(
        "CONTENT_TOO_LONG",
        `PDF 提取文字超过 ${MAX_CONTRACT_UTF16_UNITS.toLocaleString("zh-CN")} 个 UTF-16 字符单元，请拆分后重试。本工具不会截断正文。`,
      );
    }

    const warnings = [
      "PDF 按文字层和页面顺序提取；双栏、表格、页眉页脚与文本框的阅读顺序可能与原件版式不同，请以 PDF 原件预览为准。",
    ];
    if (ocrEnabled) {
      if (ocrPages.length > 0) {
        const listed = formatOcrPageList(ocrPages.map((item) => item.pageNumber));
        warnings.push(
          `第 ${listed} 页使用本机 OCR 识别（顺序已按原页合并），必须人工逐字核对；扫描页、手写、印章和表格线都可能造成误识。`,
        );
        const lowConfidence = ocrPages
          .filter(
            (item) =>
              item.confidence === null ||
              !Number.isFinite(item.confidence) ||
              item.confidence < OCR_LOW_CONFIDENCE,
          )
          .map((item) => item.pageNumber);
        if (lowConfidence.length > 0) {
          warnings.push(
            `第 ${formatOcrPageList(lowConfidence)} 页 OCR 平均置信度低或不可用（阈值 ${OCR_LOW_CONFIDENCE}），请重点人工核对，不能直接作为最终文本。`,
          );
        }
      }
      warnings.push(
        "OCR 模式优先使用 PDF 文字层；若某页同时含少量可选文字（如页眉页脚）和扫描图，本工具不会对图片重复 OCR，图片正文可能遗漏，请核对图片文字。",
      );
    } else {
      warnings.push("未使用 OCR；图片或扫描页中的文字不会被读取。");
    }

    return {
      format: "pdf",
      text,
      pageCount: pageTexts.length,
      charCount: text.length,
      warnings,
      ocr: ocrEnabled,
      ocrPages,
    };
  } finally {
    cleanupOcrTimer();
    destroyLoadingTask(loadingTask);
  }
}

export async function parsePdfBuffer(value, options = {}) {
  const tracker = beginPdfResourceFetchTracking(options.fetch);
  try {
    const result = await runPdfExtraction(value, options);
    if (tracker.failures.length > 0) throw pdfAssetsMissingError();
    return result;
  } catch (error) {
    if (
      tracker.failures.length > 0 &&
      !(error instanceof DocumentParseError && error.code === "PARSER_ASSETS_MISSING")
    ) {
      throw pdfAssetsMissingError();
    }
    throw error;
  } finally {
    tracker.restore();
  }
}

/**
 * 图片入口：先校验 PNG/JPEG 签名和尺寸，再直接把原始 bytes 交给本机 OCR。
 * 不渲染、不压缩、不上传；单张图片也算一个 OCR 页面。
 */
export async function parseImageBuffer(value, options = {}) {
  const bytes = toUint8Array(value);
  if (!bytes || bytes.length === 0) {
    fail("IMAGE_EMPTY", "图片文件为空，未读取到任何内容。");
  }
  const controller = new AbortController();
  let timedOut = false;
  const onOuterAbort = () => controller.abort();
  if (options.signal?.aborted) throw abortError();
  options.signal?.addEventListener?.("abort", onOuterAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, OCR_TIMEOUT_MS);
  try {
    const info = validateImageForOcr(bytes, options.extension);
    const results = await recognizeOcrPages(
      [{ pageNumber: 1, bytes }],
      { signal: controller.signal, loadWorker: options.loadOcrWorker },
    );
    const result = results[0];
    if (!result || !result.text) {
      fail(
        "OCR_NO_TEXT",
        "图片未识别到可用文字，本次提交已整体拒绝。请提供更清晰或带文字层的文件。",
        { pages: [1] },
      );
    }
    const warnings = [
      "图片已在本机 OCR，顺序为一页；扫描、手写、印章和表格线都可能造成误识，请逐字人工核对，不能直接作为最终文本。",
    ];
    if (
      result.confidence === null ||
      !Number.isFinite(result.confidence) ||
      result.confidence < OCR_LOW_CONFIDENCE
    ) {
      warnings.push(
        `图片 OCR 平均置信度低或不可用（阈值 ${OCR_LOW_CONFIDENCE}），请重点人工核对。`,
      );
    }
    return {
      format: info.format === "png" ? "png" : "jpg",
      text: result.text,
      pageCount: 1,
      charCount: result.text.length,
      warnings,
      ocr: true,
      ocrPages: [{ pageNumber: 1, confidence: result.confidence }],
    };
  } catch (error) {
    throw classifyOcrError(error, { page: 1, timedOut });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener?.("abort", onOuterAbort);
  }
}

/**
 * 旧版 .doc 只送到同源本机服务；请求体是原始 bytes，不带文件名。
 * 页面切换/文件切换时通过 signal 中止 fetch。
 */
export async function parseLegacyDocViaLocalService(file, options = {}) {
  const selection = validateLocalDocumentSelection(file);
  if (selection.extension !== "doc") {
    fail("FILE_TYPE_UNSUPPORTED", "本机旧版 Word 解析只接受 .doc 文件。");
  }
  const signal = options.signal;
  if (signal?.aborted) throw abortError();
  if (typeof file.arrayBuffer !== "function") {
    fail("FILE_READ_FAILED", "当前浏览器无法读取该文件，请换用较新的浏览器。");
  }
  let buffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    fail("FILE_READ_FAILED", "文件读取失败，请确认文件未被移动、删除或占用后重试。");
  }
  if (signal?.aborted) throw abortError();
  const bytes = toUint8Array(buffer);
  if (!bytes || bytes.length === 0) {
    fail("FILE_EMPTY", "文件为空，未读取到任何内容；请重新导出或选择其他文件。");
  }
  if (bytes.length > MAX_FILE_BYTES) {
    fail("FILE_TOO_LARGE", "文件超过 10 MiB，请压缩、拆分后再选择。本工具不会截断文件。");
  }
  const fetchImpl = typeof options.fetch === "function" ? options.fetch : globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    fail("DOC_SERVICE_UNAVAILABLE", "当前浏览器无法连接本机 .doc 解析服务。");
  }
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.min(Number(options.timeoutMs), DOC_PARSE_TIMEOUT_MS)
      : DOC_PARSE_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  signal?.addEventListener?.("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    let response;
    try {
      response = await fetchImpl(DOC_TEXT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: toArrayBuffer(bytes),
        signal: controller.signal,
        credentials: "same-origin",
        cache: "no-store",
      });
    } catch {
      if (signal?.aborted) throw abortError();
      if (timedOut) {
        fail(
          "DOC_TIMEOUT",
          `旧版 Word .doc 本机解析超过 ${Math.round(timeoutMs / 1000)} 秒，已终止本次解析。请压缩/拆分或另存为 .docx 后重试。`,
        );
      }
      fail(
        "DOC_SERVICE_UNAVAILABLE",
        "无法连接同源本机 .doc 解析服务。请确认本地服务正在运行；本工具不会在演示模式或离线 file: 页面请求该接口。",
      );
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      if (signal?.aborted) throw abortError();
      if (timedOut) {
        fail(
          "DOC_TIMEOUT",
          `旧版 Word .doc 本机解析超过 ${Math.round(timeoutMs / 1000)} 秒，已终止本次解析。`,
        );
      }
      payload = null;
    }
    if (!response.ok) {
      const code =
        typeof payload?.error?.code === "string" ? payload.error.code : "DOC_PARSE_FAILED";
      const message =
        typeof payload?.error?.message === "string" && payload.error.message
          ? payload.error.message
          : "旧版 Word .doc 本机解析失败，本次提交已整体拒绝，不会回退到示例文本。";
      throw new DocumentParseError(code, message);
    }
    const text = typeof payload?.text === "string" ? payload.text : "";
    if (!text.trim()) {
      fail("DOC_NO_TEXT", "旧版 Word .doc 未提取到正文文字，本次提交已整体拒绝。");
    }
    if (text.length > MAX_CONTRACT_UTF16_UNITS) {
      fail(
        "CONTENT_TOO_LONG",
        `旧版 Word .doc 提取文字超过 ${MAX_CONTRACT_UTF16_UNITS.toLocaleString("zh-CN")} 个 UTF-16 字符单元，请拆分后重试。本工具不会截断正文。`,
      );
    }
    const serverWarnings = Array.isArray(payload?.warnings)
      ? payload.warnings.filter((item) => typeof item === "string")
      : [];
    return {
      format: "doc",
      text,
      pageCount: null,
      charCount: text.length,
      warnings: [
        ...serverWarnings,
        "旧版 Word .doc 只在本机服务中读取正文与表格文本；页眉页脚、文本框、批注、图片和复杂版式可能缺失，请以 Word 原件核对。",
      ],
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.("abort", onAbort);
  }
}

export function serializeParseError(error) {
  if (error instanceof DocumentParseError || error instanceof ContractOcrError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.pages ? { pages: error.pages.slice() } : {}),
    };
  }
  return {
    code: "PARSE_FAILED",
    message: "文档解析失败，未生成可用正文。本次不会提交，也不会回退到示例文本。",
  };
}

export function finalizeParsedWorkerResult(result, options = {}) {
  if (!result || typeof result !== "object") {
    throw new DocumentParseError(
      "PARSE_FAILED",
      "文档解析失败，未生成可用正文。本次不会提交，也不会回退到示例文本。",
    );
  }
  if (result.format === "docx") {
    // 成功分支只在这里用标准 DOMParser 解析正文 XML；Worker 不返回 HTML。
    return extractDocxTextFromXml(result.documentXml, result.meta, {
      DOMParser: options.DOMParser,
    });
  }
  if (
    ["pdf", "png", "jpg", "jpeg", "doc"].includes(result.format) &&
    typeof result.text === "string"
  ) {
    const text = result.text;
    if (!text.trim()) {
      throw new DocumentParseError(
        "DOCUMENT_EMPTY_TEXT",
        "解析未得到任何文字正文，本次不会提交。请提供可读的 PDF、图片、.doc 或 .docx。",
      );
    }
    if (text.length > MAX_CONTRACT_UTF16_UNITS) {
      throw new DocumentParseError(
        "CONTENT_TOO_LONG",
        `提取文字超过 ${MAX_CONTRACT_UTF16_UNITS.toLocaleString("zh-CN")} 个 UTF-16 字符单元，请拆分后重试。本工具不会截断正文。`,
      );
    }
    return { ...result, text };
  }
  throw new DocumentParseError(
    "PARSE_FAILED",
    "文档解析未返回可识别的正文结果。本次不会提交，也不会回退到示例文本。",
  );
}

/**
 * 浏览器入口：把 File 的 ArrayBuffer 交给隔离 Worker，等待结果；
 * 超时、abort 或任何错误都终止 Worker，不保留旧结果。
 */
export async function parseContractDocument(file, options = {}) {
  const selection = validateLocalDocumentSelection(file);
  if (selection.extension === "doc") {
    // .doc 走同源本机服务，不进入浏览器解析 Worker。
    return parseLegacyDocViaLocalService(file, options);
  }
  const signal = options.signal;
  if (signal?.aborted) throw abortError();
  if (typeof file.arrayBuffer !== "function") {
    fail("FILE_READ_FAILED", "当前浏览器无法读取该文件，请换用较新的浏览器或直接粘贴文字。");
  }

  let buffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    fail("FILE_READ_FAILED", "文件读取失败，请确认文件未被移动、删除或占用后重试。");
  }
  if (signal?.aborted) throw abortError();
  const bytes = toUint8Array(buffer);
  if (!bytes || bytes.length === 0) {
    fail("FILE_EMPTY", "文件为空，未读取到任何内容；请重新导出或选择其他文件。");
  }
  if (bytes.length > MAX_FILE_BYTES) {
    fail("FILE_TOO_LARGE", "文件超过 10 MiB，请压缩、拆分后再上传。本工具不会截断文件。");
  }

  if (typeof Worker !== "function") {
    fail(
      "PARSER_WORKER_UNAVAILABLE",
      "当前浏览器不支持隔离解析 Worker。请使用较新的浏览器，或直接粘贴文字后审查。",
    );
  }

  const workerUrl = new URL("./contract-document-parser.worker.mjs", import.meta.url);
  let worker;
  try {
    worker = new Worker(workerUrl, {
      type: "module",
      name: "contract-document-parser",
    });
  } catch {
    fail(
      "PARSER_WORKER_UNAVAILABLE",
      "无法启动隔离解析 Worker；请刷新页面后重试，或直接粘贴文字。",
    );
  }

  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.min(Number(options.timeoutMs), OCR_TIMEOUT_MS)
      : PARSE_TIMEOUT_MS;

  return await new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const cleanup = (notifyAbort = false) => {
      if (timer) clearTimeout(timer);
      timer = null;
      signal?.removeEventListener?.("abort", onAbort);
      if (notifyAbort) {
        // 先通知外层 Worker 中止内部 Tesseract worker，再终止解析 Worker。
        try {
          worker.postMessage({ id: 1, type: "abort" });
        } catch {
          // 已终止时忽略。
        }
        setTimeout(() => {
          try {
            worker.terminate();
          } catch {
            // 已终止时忽略。
          }
        }, 50);
      } else {
        worker.terminate();
      }
    };
    const finish = (handler, value, optionsForCleanup = {}) => {
      if (settled) return;
      settled = true;
      cleanup(optionsForCleanup.abort === true);
      handler(value);
    };
    const onAbort = () => finish(reject, abortError(), { abort: true });

    worker.addEventListener("error", () => {
      finish(
        reject,
        new DocumentParseError(
          "PARSER_WORKER_FAILED",
          "隔离解析 Worker 异常终止，未得到可用正文。请确认本机服务已提供 contract-document-parser.worker.mjs 及 document-parser 资源后刷新重试；本工具不会回退到示例文本。",
        ),
      );
    });
    worker.addEventListener("message", (event) => {
      const data = event?.data;
      if (!data || data.id !== 1) return;
      if (data.ok === true && data.result) {
        let finalized;
        try {
          finalized = finalizeParsedWorkerResult(data.result, {
            DOMParser: options.DOMParser,
          });
        } catch (error) {
          finish(
            reject,
            error instanceof DocumentParseError
              ? error
              : new DocumentParseError(
                  "PARSE_FAILED",
                  "文档解析失败，未生成可用正文。本次不会提交，也不会回退到示例文本。",
                ),
          );
          return;
        }
        finish(resolve, {
          ...finalized,
          fileName: selection.name,
          extension: selection.extension,
        });
        return;
      }
      const error = data.error || {};
      finish(
        reject,
        new DocumentParseError(
          typeof error.code === "string" ? error.code : "PARSE_FAILED",
          typeof error.message === "string" && error.message
            ? error.message
            : "文档解析失败，未生成可用正文。本次不会提交，也不会回退到示例文本。",
          { pages: error.pages },
        ),
      );
    });

    timer = setTimeout(() => {
      finish(
        reject,
        new DocumentParseError(
          "PARSE_TIMEOUT",
          `文档解析超过 ${Math.round(timeoutMs / 1000)} 秒，已终止并清理本次解析。请压缩/拆分文件，或减少扫描页后重试。`,
        ),
        { abort: true },
      );
    }, timeoutMs);
    signal?.addEventListener?.("abort", onAbort, { once: true });

    try {
      const transferBuffer = toArrayBuffer(bytes);
      worker.postMessage(
        {
          id: 1,
          extension: selection.extension,
          name: selection.name,
          arrayBuffer: transferBuffer,
        },
        [transferBuffer],
      );
    } catch {
      finish(
        reject,
        new DocumentParseError(
          "PARSER_WORKER_FAILED",
          "无法把文件交给隔离解析 Worker。请刷新页面后重试，或直接粘贴文字。",
        ),
      );
    }
  });
}
