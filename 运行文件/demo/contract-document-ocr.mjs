/*
 * 本机 OCR 适配层（只在隔离解析 Worker 中使用）。
 *
 * 边界：
 * - Tesseract.js 7 从固定同源目录加载，ESM 入口支持默认导出或命名 createWorker。
 * - 只把图片 bytes 交给 recognize；不拼 data URL、不写持久缓存、不访问 CDN。
 * - 单个文档复用同一个 OCR worker；正常、错误或外层中止时都终止内部 worker。
 * - PNG/JPEG 先校验真实签名和尺寸，再交给 OCR；不在这里解码图片。
 */

export const OCR_MAX_PAGES = 20;
export const OCR_TIMEOUT_MS = 180000;
export const MAX_IMAGE_PIXELS = 16 * 1000 * 1000;
export const MAX_IMAGE_EDGE = 6000;
export const OCR_LOW_CONFIDENCE = 60;

const OCR_DIRECTORY = new URL("./document-parser/ocr/", import.meta.url);

export const OCR_ASSET_PATHS = Object.freeze({
  tesseractModule: new URL("tesseract.mjs", OCR_DIRECTORY).href,
  workerPath: new URL("worker.min.js", OCR_DIRECTORY).href,
  corePath: new URL("tesseract-core-lstm.wasm.js", OCR_DIRECTORY).href,
  // Tesseract.js 会自行拼接 "/<lang>.traineddata.gz"，目录不带尾斜杠避免双斜杠。
  langPath: OCR_DIRECTORY.href.replace(/\/$/, ""),
});

export class ContractOcrError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "ContractOcrError";
    this.code = code;
    if (Array.isArray(details.pages) && details.pages.length) {
      this.pages = details.pages.slice();
    }
  }
}

function fail(code, message, details) {
  throw new ContractOcrError(code, message, details);
}

function toUint8Array(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

function readUint16BE(bytes, offset) {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes, offset) {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  ) >>> 0;
}

function hasPngSignature(bytes) {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function hasJpegSignature(bytes) {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

/** 只读取 PNG IHDR，不解码像素。 */
export function readPngDimensions(value) {
  const bytes = toUint8Array(value);
  if (!bytes || !hasPngSignature(bytes)) return null;
  if (bytes.length < 24) {
    fail("IMAGE_INVALID", "PNG 图片头不完整，无法安全读取尺寸。请重新导出图片后重试。");
  }
  if (readUint32BE(bytes, 12) !== 0x49484452) {
    fail("IMAGE_INVALID", "PNG 图片缺少标准 IHDR 头，文件可能已损坏。");
  }
  return {
    format: "png",
    width: readUint32BE(bytes, 16),
    height: readUint32BE(bytes, 20),
  };
}

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/** 遍历 JPEG 段，只读取 SOF 里的宽高，不解码像素。 */
export function readJpegDimensions(value) {
  const bytes = toUint8Array(value);
  if (!bytes || !hasJpegSignature(bytes)) return null;
  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      fail("IMAGE_INVALID", "JPEG 段结构无效，无法安全读取尺寸。请重新导出图片后重试。");
    }
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) break;
    const marker = bytes[offset];
    offset += 1;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break;
    if (offset + 2 > bytes.length) break;
    const segmentLength = readUint16BE(bytes, offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) {
      fail("IMAGE_INVALID", "JPEG 段长度越界，文件可能已损坏。");
    }
    if (JPEG_SOF_MARKERS.has(marker)) {
      if (segmentLength < 7) {
        fail("IMAGE_INVALID", "JPEG SOF 段不完整，无法读取尺寸。");
      }
      return {
        format: "jpeg",
        width: readUint16BE(bytes, offset + 5),
        height: readUint16BE(bytes, offset + 3),
      };
    }
    offset += segmentLength;
  }
  fail("IMAGE_INVALID", "JPEG 未包含可读的 SOF 尺寸信息，文件可能已损坏。");
}

export function detectImageFormat(value) {
  const bytes = toUint8Array(value);
  if (!bytes) return null;
  if (hasPngSignature(bytes)) return "png";
  if (hasJpegSignature(bytes)) return "jpeg";
  return null;
}

/**
 * 校验扩展名、实际签名和像素上限。返回的宽高来自文件头，未解码图片。
 * 16 MP / 最长边 6000 是 OCR 前的硬边界，避免先解码超大图片。
 */
export function validateImageForOcr(value, extension) {
  const bytes = toUint8Array(value);
  if (!bytes || bytes.length === 0) {
    fail("IMAGE_EMPTY", "图片文件为空，未读取到任何内容。");
  }
  const expected =
    extension === "png"
      ? "png"
      : extension === "jpg" || extension === "jpeg"
        ? "jpeg"
        : "";
  if (!expected) {
    fail("IMAGE_UNSUPPORTED", "本机 OCR 只接受 PNG、JPG/JPEG 图片。");
  }
  const actual = detectImageFormat(bytes);
  if (!actual) {
    fail(
      "IMAGE_SIGNATURE",
      "图片内容与扩展名不符或文件已损坏（未找到有效的 PNG/JPEG 签名）。请重新导出后重试。",
    );
  }
  if (actual !== expected) {
    fail(
      "IMAGE_SIGNATURE",
      `图片扩展名是 .${extension}，但实际内容是 ${actual === "png" ? "PNG" : "JPEG"}；请确认文件扩展名后再重试。`,
    );
  }
  const dimensions = actual === "png" ? readPngDimensions(bytes) : readJpegDimensions(bytes);
  if (!dimensions) {
    fail("IMAGE_INVALID", "无法读取图片尺寸，文件可能已损坏。");
  }
  const { width, height } = dimensions;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    fail("IMAGE_DIMENSIONS", "图片宽高无效，无法安全进行本机 OCR。");
  }
  if (width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE) {
    fail(
      "IMAGE_TOO_LARGE",
      `图片最长边为 ${Math.max(width, height)} 像素，超过 ${MAX_IMAGE_EDGE} 像素的安全上限；请缩小后重试。`,
    );
  }
  if (width * height > MAX_IMAGE_PIXELS) {
    fail(
      "IMAGE_TOO_LARGE",
      `图片为 ${width}×${height} 像素，超过 ${MAX_IMAGE_PIXELS / 1000 / 1000} MP 的安全上限；请缩小后重试。本工具不会截断图片。`,
    );
  }
  return { format: actual, width, height };
}

function getCreateWorker(tesseractModule) {
  if (!tesseractModule) return null;
  if (typeof tesseractModule.createWorker === "function") {
    return tesseractModule.createWorker.bind(tesseractModule);
  }
  if (typeof tesseractModule.default?.createWorker === "function") {
    return tesseractModule.default.createWorker.bind(tesseractModule.default);
  }
  if (typeof tesseractModule.default === "function") {
    return tesseractModule.default;
  }
  return null;
}

function normalizeRecognizedText(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function confidenceOf(result) {
  const value = Number(result?.data?.confidence);
  return Number.isFinite(value) ? value : null;
}

/**
 * 从固定同源资源创建 Tesseract.js 7 worker。所有路径都是绝对同源 URL，
 * workerBlobURL:false、cacheMethod:none，且不启用 legacy core/lang 或 CDN。
 */
export async function createTesseractOcrWorker(options = {}) {
  let tesseractModule = options.tesseractModule;
  if (!tesseractModule) {
    try {
      tesseractModule = await import(OCR_ASSET_PATHS.tesseractModule);
    } catch {
      fail(
        "OCR_ASSETS_MISSING",
        "本机 OCR 模块未加载。请确认本机服务已提供 document-parser/ocr/tesseract.mjs、worker.min.js、tesseract-core-lstm.wasm.js 与 chi_sim/eng 语言包；本工具不会从 CDN 下载。",
      );
    }
  }
  const createWorker = getCreateWorker(tesseractModule);
  if (!createWorker) {
    fail(
      "OCR_ASSETS_MISSING",
      "本机 OCR 模块不完整（缺少 Tesseract.js 7 createWorker）。请使用负责人提供的固定版本。",
    );
  }

  let worker;
  try {
    worker = await createWorker("chi_sim+eng", 1, {
      workerPath: OCR_ASSET_PATHS.workerPath,
      corePath: OCR_ASSET_PATHS.corePath,
      langPath: OCR_ASSET_PATHS.langPath,
      workerBlobURL: false,
      cacheMethod: "none",
      legacyCore: false,
      legacyLang: false,
      gzip: true,
      logger: () => {},
    });
  } catch {
    fail(
      "OCR_ENGINE_FAILED",
      "本机 OCR 引擎初始化失败。请确认固定版本的 worker、LSTM core 与 chi_sim/eng 语言包完整，且浏览器允许同源 Worker/WASM；本工具不会改用 CDN。",
    );
  }
  if (!worker || typeof worker.recognize !== "function") {
    try {
      await worker?.terminate?.();
    } catch {
      // 清理失败不改变安全错误。
    }
    fail(
      "OCR_ENGINE_FAILED",
      "本机 OCR 引擎未返回可用的 recognize 接口，无法识别图片文字。",
    );
  }

  let terminated = false;
  return {
    async recognize(bytes) {
      if (terminated) {
        fail("OCR_ENGINE_FAILED", "本机 OCR 引擎已结束，无法继续识别。");
      }
      try {
        return await worker.recognize(bytes);
      } catch {
        fail(
          "OCR_RECOGNITION_FAILED",
          "本机 OCR 识别失败；图片可能损坏、语言包缺失或浏览器 Worker/WASM 不可用。",
        );
      }
    },
    async terminate() {
      if (terminated) return;
      terminated = true;
      try {
        await worker.terminate();
      } catch {
        // 终止失败不影响已经完成的清理语义。
      }
    },
  };
}

function abortOcrError() {
  return new ContractOcrError("OCR_ABORTED", "已取消本次本机 OCR。");
}

/** 给非中止的 OCR 错误补上当前页号，保留已有页号与安全错误码。 */
function withOcrPage(error, pageNumber) {
  if (!(error instanceof ContractOcrError)) return null;
  if (error.code === "OCR_ABORTED") return abortOcrError();
  if (Array.isArray(error.pages) && error.pages.length > 0) return error;
  return new ContractOcrError(
    error.code,
    `第 ${pageNumber} 页：${error.message || "本机 OCR 失败。"}`,
    { pages: [pageNumber] },
  );
}

/** 让识别/渲染等待可被外层中止立刻打断，同时吞掉已放弃的异步结果。 */
function abortable(promise, signal) {
  const source = Promise.resolve(promise);
  if (!signal) return source;
  if (signal.aborted) {
    // 已放弃的识别/渲染仍可能稍后拒绝；挂上处理器避免未处理拒绝。
    source.catch(() => {});
    return Promise.reject(abortOcrError());
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener?.("abort", onAbort);
      reject(abortOcrError());
    };
    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener?.("abort", onAbort);
      handler(value);
    };
    // 先挂 source 处理器，确保中止后 source 的拒绝不会变成未处理拒绝。
    source.then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );
    signal.addEventListener?.("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
}

function pageBytesError(pageNumber) {
  return new ContractOcrError(
    "OCR_PAGE_FAILED",
    `第 ${pageNumber} 页本机 OCR 前的页面读取/渲染失败，本次提交已整体拒绝。请检查该页是否损坏后重试。`,
    { pages: [pageNumber] },
  );
}

/**
 * 单个文档只创建一个 OCR worker，按传入页顺序识别，最后在 finally 中终止。
 * pages: [{ pageNumber, bytes }] 或 [{ pageNumber, getBytes }]；后者只为当前页
 * 按需异步渲染/读取 bytes，上一页 bytes 在进入下一页前即可释放。
 * 返回 [{ pageNumber, text, confidence }]。
 */
export async function recognizeOcrPages(pages, options = {}) {
  if (!Array.isArray(pages) || pages.length === 0) return [];
  if (pages.length > OCR_MAX_PAGES) {
    fail(
      "OCR_PAGE_LIMIT",
      `需要 OCR 的页面共 ${pages.length} 页，超过 ${OCR_MAX_PAGES} 页的安全上限；请拆分后重试。`,
      { pages: pages.map((page) => page.pageNumber) },
    );
  }
  const signal = options.signal;
  if (signal?.aborted) throw abortOcrError();

  const loadWorker =
    typeof options.loadWorker === "function"
      ? options.loadWorker
      : createTesseractOcrWorker;
  let worker = null;
  let terminated = false;
  const terminateWorker = async () => {
    if (terminated || !worker) return;
    terminated = true;
    try {
      await worker.terminate?.();
    } catch {
      // 内部 worker 清理失败不覆盖用户可见错误。
    }
  };
  const onAbort = () => {
    // 外层中止时立刻终止 Tesseract 内部 worker；等待中的识别/渲染由
    // abortable 统一转成 OCR_ABORTED。
    Promise.resolve(terminateWorker()).catch(() => {});
  };
  signal?.addEventListener?.("abort", onAbort, { once: true });

  try {
    worker = await loadWorker({ signal });
    if (!worker || typeof worker.recognize !== "function") {
      fail("OCR_ENGINE_FAILED", "本机 OCR 引擎未返回可用的 recognize 接口。");
    }
    const results = [];
    for (const page of pages) {
      if (signal?.aborted) throw abortOcrError();
      const pageNumber = page.pageNumber;
      let pageBytes;
      try {
        if (page.bytes !== undefined && page.bytes !== null) {
          pageBytes = page.bytes;
        } else if (typeof page.getBytes === "function") {
          pageBytes = await abortable(page.getBytes({ pageNumber }), signal);
        } else {
          throw pageBytesError(pageNumber);
        }
      } catch (error) {
        if (signal?.aborted) throw abortOcrError();
        const scoped = withOcrPage(error, pageNumber);
        if (scoped) throw scoped;
        throw pageBytesError(pageNumber);
      }
      if (pageBytes === undefined || pageBytes === null) {
        throw pageBytesError(pageNumber);
      }
      if (signal?.aborted) throw abortOcrError();

      let result;
      try {
        result = await abortable(worker.recognize(pageBytes), signal);
      } catch (error) {
        if (signal?.aborted) throw abortOcrError();
        const scoped = withOcrPage(error, pageNumber);
        if (scoped) throw scoped;
        fail(
          "OCR_PAGE_FAILED",
          `第 ${pageNumber} 页本机 OCR 识别失败，本次提交已整体拒绝。请检查该页图片是否损坏后重试。`,
          { pages: [pageNumber] },
        );
      } finally {
        // 识别结束立即释放本页 bytes；下一页的渲染/读取只在下一轮循环发生。
        pageBytes = null;
      }
      if (signal?.aborted) throw abortOcrError();
      const text = normalizeRecognizedText(result?.data?.text);
      if (!text) {
        fail(
          "OCR_NO_TEXT",
          `第 ${pageNumber} 页未识别到可用文字，本次提交已整体拒绝，不会跳过该页。请提供更清晰的图片或带文字层的文件。`,
          { pages: [pageNumber] },
        );
      }
      results.push({
        pageNumber,
        text,
        confidence: confidenceOf(result),
      });
    }
    return results;
  } finally {
    signal?.removeEventListener?.("abort", onAbort);
    await terminateWorker();
  }
}

export function formatOcrPageList(pages) {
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
