"use strict";

/*
 * 旧版 Word .doc 隔离 Worker。
 *
 * 只接受内存 Buffer，使用负责人提供的纯 JavaScript word-extractor 读取
 * getBody() 正文；不启动 Office/Word/宏，不读取外链，不落盘原件。
 * 本文件是 CommonJS Worker 入口，主线程会在完成、超时、断连后终止并释放。
 */

const { parentPort } = require("node:worker_threads");
const path = require("node:path");

const MAX_TEXT_UTF16_UNITS = 20000;
const VENDOR_WORD_EXTRACTOR = path.join(
  __dirname,
  "vendor",
  "word-extractor",
  "node_modules",
  "word-extractor",
);
const OLE_SIGNATURE = Buffer.from("d0cf11e0a1b11ae1", "hex");
const WORD_FIB_MAGIC = 0xa5ec;
const WORD_FIB_FLAGS_OFFSET = 0x0a;
const WORD_FIB_ENCRYPTED = 0x0100;
const WORD_FIB_OBFUSCATED = 0x8000;
// 对外仍使用服务端已映射的固定错误码，避免改宽 Worker 消息契约。
const DOC_ENCRYPTED = "LEGACY_WORD_ENCRYPTED";

class LegacyWordError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "LegacyWordError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new LegacyWordError(code, message);
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

function hasOleSignature(buffer) {
  return (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(OLE_SIGNATURE)
  );
}

function hasZipSignature(buffer) {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06)
  );
}

function requireVendorClass(filePath, exportName) {
  let loaded;
  try {
    loaded = require(filePath);
  } catch (error) {
    if (error && error.code === "MODULE_NOT_FOUND") {
      fail(
        "LEGACY_WORD_DEPENDENCY_MISSING",
        "旧版 Word .doc 解析依赖缺失。请由负责人把固定版本的 word-extractor 及传递依赖放入 运行文件/tools/vendor/word-extractor/node_modules/word-extractor；本工具不会联网安装，也不会改用 Office/COM。",
      );
    }
    fail(
      "LEGACY_WORD_DEPENDENCY_MISSING",
      "旧版 Word .doc 解析依赖无法加载，请检查固定版本 word-extractor 及传递依赖是否完整。",
    );
  }
  const candidate =
    loaded && typeof loaded[exportName] === "function"
      ? loaded[exportName]
      : typeof loaded === "function"
        ? loaded
        : null;
  if (!candidate) {
    fail(
      "LEGACY_WORD_DEPENDENCY_MISSING",
      `固定版本 word-extractor 未导出 ${exportName}，请检查依赖是否完整。`,
    );
  }
  return candidate;
}

function loadVendorWordOleClasses() {
  const BufferReader = requireVendorClass(
    path.join(VENDOR_WORD_EXTRACTOR, "lib", "buffer-reader.js"),
    "BufferReader",
  );
  const WordOleExtractor = requireVendorClass(
    path.join(VENDOR_WORD_EXTRACTOR, "lib", "word-ole-extractor.js"),
    "WordOleExtractor",
  );
  return { BufferReader, WordOleExtractor };
}

/**
 * 容器解析、WordDocument 流读取和正文/表格提取全部交给固定版本
 * word-extractor；这里只在它拿到 WordDocument 流后补 FIB 加密位检查。
 * 不自行实现 FAT/DIFAT/SSAT/目录/扇区读取，也不改库原型或重复解析。
 */
function createEncryptedAwareWordOleExtractor(WordOleExtractor) {
  return new (class extends WordOleExtractor {
    extractWordDocument(document, wordDocument) {
      if (
        !wordDocument ||
        typeof wordDocument.readUInt16LE !== "function" ||
        wordDocument.length < WORD_FIB_FLAGS_OFFSET + 2
      ) {
        fail(
          "LEGACY_WORD_INVALID",
          "旧版 Word 的 WordDocument 流头不完整，文件可能已损坏或被错误改名。",
        );
      }
      if (wordDocument.readUInt16LE(0) !== WORD_FIB_MAGIC) {
        fail(
          "LEGACY_WORD_INVALID",
          "旧版 Word 的 WordDocument 流头无效，文件可能已损坏或被错误改名。",
        );
      }
      const flags = wordDocument.readUInt16LE(WORD_FIB_FLAGS_OFFSET);
      if ((flags & (WORD_FIB_ENCRYPTED | WORD_FIB_OBFUSCATED)) !== 0) {
        fail(
          DOC_ENCRYPTED,
          "该旧版 Word .doc 受密码/加密或混淆保护，无法读取文字。请在 Word 中取消密码并另存为普通 .doc 或 .docx 后重试。",
        );
      }
      return super.extractWordDocument(document, wordDocument);
    }
  })();
}

function normalizeLegacyWordText(value) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    .replace(/\x07/g, "\t")
    .replace(/[\x0b\x0c]/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function extractLegacyWord(input) {
  const buffer = toBuffer(input);
  if (!buffer || buffer.length === 0) {
    fail("LEGACY_WORD_EMPTY", "旧版 Word .doc 文件为空，未读取到任何内容。");
  }
  if (hasZipSignature(buffer)) {
    fail(
      "LEGACY_WORD_INVALID",
      "该文件实际是 ZIP/.docx，不是旧版 Word .doc；请把扩展名改回 .docx，或重新导出为 .doc。",
    );
  }
  if (!hasOleSignature(buffer)) {
    fail(
      "LEGACY_WORD_INVALID",
      "该文件不是有效的旧版 Word .doc（缺少 OLE 复合文档签名）。请确认文件未损坏、扩展名正确。",
    );
  }
  // ZIP/OLE 预检只做类型分流；加密/混淆位在库拿到 WordDocument 流后检查。
  const { BufferReader, WordOleExtractor } = loadVendorWordOleClasses();

  let document;
  try {
    const extractor = createEncryptedAwareWordOleExtractor(WordOleExtractor);
    document = await extractor.extract(new BufferReader(buffer));
  } catch (error) {
    if (error instanceof LegacyWordError) throw error;
    const detail = `${error?.name || ""} ${error?.message || ""}`;
    if (/password|encrypt|decrypt|obfuscat/i.test(detail)) {
      fail(
        DOC_ENCRYPTED,
        "该旧版 Word .doc 受密码/加密保护，无法读取文字。请在 Word 中取消密码后重试。",
      );
    }
    if (/invalid|corrupt|not a valid|magic number|compound document/i.test(detail)) {
      fail(
        "LEGACY_WORD_INVALID",
        "旧版 Word .doc 结构损坏或不是标准 Word 文档，无法可靠提取文字。请重新另存为 .doc 或 .docx 后重试。",
      );
    }
    fail(
      "LEGACY_WORD_FAILED",
      "旧版 Word .doc 解析失败，未得到可用文字。请重新另存为 .doc 或 .docx 后重试。",
    );
  }
  if (!document || typeof document.getBody !== "function") {
    fail(
      "LEGACY_WORD_FAILED",
      "旧版 Word 解析库未返回可读取的正文对象，请检查固定版本依赖。",
    );
  }
  let text;
  try {
    text = document.getBody({ filterUnicode: false });
  } catch {
    try {
      text = document.getBody();
    } catch {
      fail(
        "LEGACY_WORD_FAILED",
        "旧版 Word .doc 正文读取失败，文件可能已损坏。请另存为 .docx 后重试。",
      );
    }
  }
  if (typeof text !== "string") {
    try {
      text = document.getBody();
    } catch {
      text = "";
    }
  }
  const normalized = normalizeLegacyWordText(text);
  if (!normalized) {
    fail(
      "LEGACY_WORD_NO_TEXT",
      "旧版 Word .doc 未提取到正文文字，可能是空白文档或仅含图片。请提供带文字正文的 .doc，或另存为 .docx。",
    );
  }
  if (normalized.length > MAX_TEXT_UTF16_UNITS) {
    fail(
      "LEGACY_WORD_TOO_LONG",
      `旧版 Word .doc 提取文字超过 ${MAX_TEXT_UTF16_UNITS.toLocaleString("zh-CN")} 个 UTF-16 字符单元，请拆分后重试。本工具不会截断正文。`,
    );
  }
  return {
    text: normalized,
    warnings: [
      "旧版 Word .doc 仅在本机服务中用纯 JavaScript 读取正文与表格文本；表格隔离符和顺序按解析库结果保留，页眉页脚、文本框、批注、图片和复杂版式可能缺失，请以 Word 原件核对。",
      "旧版 .doc 的版式与编号可能无法完整还原，请在大段引用前人工确认。",
    ],
  };
}

if (!parentPort) {
  throw new Error("legacy_word_worker.cjs 只能作为 Worker 运行。");
}

parentPort.on("message", async (event) => {
  const data = event || {};
  if (data.type !== "extract") return;
  try {
    const result = await extractLegacyWord(data.buffer);
    parentPort.postMessage({ id: data.id, ok: true, ...result });
  } catch (error) {
    const code =
      error instanceof LegacyWordError ? error.code : "LEGACY_WORD_FAILED";
    parentPort.postMessage({
      id: data.id,
      ok: false,
      error: {
        code,
        message:
          error instanceof LegacyWordError
            ? error.message
            : "旧版 Word .doc 解析失败，未得到可用文字。",
      },
    });
  }
});
