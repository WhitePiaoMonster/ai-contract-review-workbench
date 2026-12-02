#!/usr/bin/env node
/*
 * local_contract_review_server.mjs
 *
 * 本地合同审查服务。仅绑定 127.0.0.1，仅提供：
 * - GET /                                  白名单主页面
 * - GET /合同审查工作台.html               主页面别名（评审指引页返回链接）
 * - GET /合同评审流程指引.html             评审指引页
 * - GET /contract-review-policy-core.js    共享纯规则模块
 * - GET /data/合同评审制度库.js            制度库（运行包存在时）
 * - GET /contract-document-parser.mjs      本机文档解析入口（按需）
 * - GET /contract-document-parser.worker.mjs 隔离解析 Worker（按需）
 * - GET /contract-document-ocr.mjs         本机 OCR 适配入口（按需）
 * - GET /document-parser/<固定资源>        PDF.js / JSZip / OCR 及 CJK、字体资源（存在时）
 * - GET /healthz                           服务状态与上游是否已配置
 * - POST /api/review                       合同初审（同源、JSON、严格字段校验）
 * - POST /api/document/doc-text            旧版 Word .doc 内存 Worker（同源、二进制）
 *
 * 静态资源按精确 URL 或固定类别白名单读取，无目录列表、无任意文件读取；
 * 无 CORS、无依赖。原始 PDF/图片/DOCX 不经过本服务；旧版 .doc 仅在主动选择后
 * 进入本机内存 Worker，不落盘、不送上游。API Key 只在服务端环境变量。
 */
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import {
  createDeepSeekProvider,
  FOCUS_LABELS,
  MAX_CONTRACT_CHARS,
  ProviderError,
  STANCE_LABELS,
} from "./deepseek_review_provider.mjs";

export const HOST = "127.0.0.1";
export const DEFAULT_PORT = 8765;
export const MAX_REQUEST_BYTES = 128 * 1024;
export const MAX_CONTRACT_CHARS_PUBLIC = MAX_CONTRACT_CHARS;

const MAIN_PAGE_PATH = fileURLToPath(
  new URL("../demo/合同审查工作台.html", import.meta.url),
);
const GUIDE_PAGE_PATH = fileURLToPath(
  new URL("../demo/合同评审流程指引.html", import.meta.url),
);
const POLICY_CORE_PATH = fileURLToPath(
  new URL("../demo/contract-review-policy-core.js", import.meta.url),
);
const POLICY_DB_PATH = fileURLToPath(
  new URL("../data/合同评审制度库.js", import.meta.url),
);
const PARSER_MODULE_PATH = fileURLToPath(
  new URL("../demo/contract-document-parser.mjs", import.meta.url),
);
const PARSER_WORKER_PATH = fileURLToPath(
  new URL("../demo/contract-document-parser.worker.mjs", import.meta.url),
);
const OCR_MODULE_PATH = fileURLToPath(
  new URL("../demo/contract-document-ocr.mjs", import.meta.url),
);
const LEGACY_WORD_WORKER_PATH = fileURLToPath(
  new URL("./legacy_word_worker.cjs", import.meta.url),
);
const DOCUMENT_PARSER_ROOT = resolve(
  fileURLToPath(new URL("../demo/document-parser/", import.meta.url)),
);
export const MAX_DOC_BYTES = 10 * 1024 * 1024;
export const DOC_REQUEST_TIMEOUT_MS = 15000;
const DOC_WORKER_MEMORY_MB = 128;
const ALLOWED_INPUT_KEYS = new Set(["contract_text", "stance", "focus"]);
// 静态资源按精确 URL 或固定类别白名单提供。解析资源只允许下面固定
// 文件与 CMap、标准字体三类明确扩展名；不提供目录、源码目录、
// SQLite/JSON、.map、wasm/icc、环境文件或任意路径读取。
const STATIC_ROUTES = Object.freeze({
  "/": {
    pathKey: "htmlPath",
    contentType: "text/html; charset=utf-8",
    label: "page",
  },
  "/合同审查工作台.html": {
    pathKey: "htmlPath",
    contentType: "text/html; charset=utf-8",
    label: "page",
  },
  "/合同评审流程指引.html": {
    pathKey: "guidePath",
    contentType: "text/html; charset=utf-8",
    label: "guide",
  },
  "/contract-review-policy-core.js": {
    pathKey: "corePath",
    contentType: "text/javascript; charset=utf-8",
    label: "policy_core",
  },
  "/data/合同评审制度库.js": {
    pathKey: "dataPath",
    contentType: "text/javascript; charset=utf-8",
    label: "policy_db",
  },
  "/contract-document-parser.mjs": {
    pathKey: "parserModulePath",
    contentType: "text/javascript; charset=utf-8",
    label: "parser_module",
    cacheControl: "no-cache",
  },
  "/contract-document-parser.worker.mjs": {
    pathKey: "parserWorkerPath",
    contentType: "text/javascript; charset=utf-8",
    label: "parser_worker",
    cacheControl: "no-cache",
  },
  "/contract-document-ocr.mjs": {
    pathKey: "ocrModulePath",
    contentType: "text/javascript; charset=utf-8",
    label: "ocr_module",
    cacheControl: "no-cache",
  },
});
const DOCUMENT_FILE_ROUTES = Object.freeze({
  "/document-parser/pdf.mjs": {
    relativeName: "pdf.mjs",
    contentType: "text/javascript; charset=utf-8",
    label: "document_asset",
  },
  "/document-parser/pdf.worker.mjs": {
    relativeName: "pdf.worker.mjs",
    contentType: "text/javascript; charset=utf-8",
    label: "document_asset",
  },
  "/document-parser/jszip.min.js": {
    relativeName: "jszip.min.js",
    contentType: "text/javascript; charset=utf-8",
    label: "document_asset",
  },
  "/document-parser/ocr/tesseract.mjs": {
    relativeName: "ocr/tesseract.mjs",
    contentType: "text/javascript; charset=utf-8",
    label: "ocr_asset",
  },
  "/document-parser/ocr/worker.min.js": {
    relativeName: "ocr/worker.min.js",
    contentType: "text/javascript; charset=utf-8",
    label: "ocr_asset",
  },
  "/document-parser/ocr/tesseract-core-lstm.wasm.js": {
    relativeName: "ocr/tesseract-core-lstm.wasm.js",
    contentType: "text/javascript; charset=utf-8",
    label: "ocr_asset",
  },
  "/document-parser/ocr/chi_sim.traineddata.gz": {
    relativeName: "ocr/chi_sim.traineddata.gz",
    contentType: "application/octet-stream",
    label: "ocr_asset",
  },
  "/document-parser/ocr/eng.traineddata.gz": {
    relativeName: "ocr/eng.traineddata.gz",
    contentType: "application/octet-stream",
    label: "ocr_asset",
  },
});
const DOCUMENT_ASSET_CATEGORIES = Object.freeze([
  {
    prefix: "/document-parser/cmaps/",
    relativeDir: "cmaps",
    suffix: ".bcmap",
    contentType: "application/octet-stream",
    label: "document_asset",
  },
  {
    prefix: "/document-parser/standard_fonts/",
    relativeDir: "standard_fonts",
    suffix: ".pfb",
    contentType: "application/octet-stream",
    label: "document_asset",
  },
  {
    prefix: "/document-parser/standard_fonts/",
    relativeDir: "standard_fonts",
    suffix: ".ttf",
    contentType: "font/ttf",
    label: "document_asset",
  },
]);
const SAFE_DOCUMENT_ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const KNOWN_METHODS = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);
const PROVIDER_STATUS = Object.freeze({
  MODEL_NOT_CONFIGURED: 503,
  UPSTREAM_AUTH: 502,
  UPSTREAM_INVALID: 502,
  UPSTREAM_FAILURE: 502,
  UPSTREAM_RATE_LIMIT: 429,
  UPSTREAM_TIMEOUT: 504,
});
const DOC_ERROR_STATUS = Object.freeze({
  LEGACY_WORD_DEPENDENCY_MISSING: 503,
  LEGACY_WORD_INVALID: 400,
  LEGACY_WORD_ENCRYPTED: 422,
  LEGACY_WORD_NO_TEXT: 422,
  LEGACY_WORD_TOO_LONG: 413,
  LEGACY_WORD_FAILED: 422,
  DOC_PARSE_FAILED: 422,
  DOC_TIMEOUT: 504,
  DOC_CANCELLED: 400,
});
const SAFE_MESSAGES = Object.freeze({
  INVALID_INPUT: "请求内容无效，请检查合同文本、立场和审查重点。",
  ORIGIN_DENIED: "请求来源不被允许。",
  INPUT_TOO_LARGE: "合同文本或请求体超过限制。",
  UNSUPPORTED_MEDIA_TYPE: "请求必须使用 application/json。",
  MODEL_NOT_CONFIGURED: "本地服务未配置 DEEPSEEK_API_KEY。",
  UPSTREAM_AUTH: "上游模型鉴权失败。",
  UPSTREAM_INVALID: "上游模型返回结果不完整或格式无效。",
  UPSTREAM_FAILURE: "上游模型调用失败。",
  UPSTREAM_RATE_LIMIT: "上游模型限流，请稍后重试。",
  UPSTREAM_TIMEOUT: "上游模型响应超时。",
  NOT_FOUND: "未找到请求的资源。",
  METHOD_NOT_ALLOWED: "请求方法不被支持。",
  INTERNAL_ERROR: "服务处理失败。",
  DOC_UNSUPPORTED_MEDIA_TYPE: "旧版 Word 解析请求必须使用 application/octet-stream。",
  DOC_TOO_LARGE: "旧版 Word 文件超过 10 MiB，本工具不会截断。",
  DOC_EMPTY: "旧版 Word 文件为空。",
  DOC_BUSY: "本机旧版 Word 解析正忙，请稍后重试。",
  DOC_TIMEOUT: "旧版 Word 本机解析超时，已终止本次解析。",
  DOC_CANCELLED: "旧版 Word 本机解析已取消。",
  LEGACY_WORD_DEPENDENCY_MISSING: "旧版 Word 解析依赖缺失，请由负责人放入固定版本 word-extractor。",
  LEGACY_WORD_INVALID: "该文件不是可读取的旧版 Word .doc。",
  LEGACY_WORD_ENCRYPTED: "该旧版 Word .doc 受密码/加密保护，无法读取。",
  LEGACY_WORD_NO_TEXT: "旧版 Word .doc 未提取到正文文字。",
  LEGACY_WORD_TOO_LONG: "旧版 Word .doc 提取文字超过 20,000 字，请拆分。",
  LEGACY_WORD_FAILED: "旧版 Word .doc 解析失败。",
  DOC_PARSE_FAILED: "旧版 Word .doc 解析失败。",
});

class HttpError extends Error {
  constructor(status, code) {
    const safeCode = Object.hasOwn(SAFE_MESSAGES, code) ? code : "INTERNAL_ERROR";
    super(SAFE_MESSAGES[safeCode]);
    this.name = "HttpError";
    this.status = status;
    this.code = safeCode;
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  return Object.prototype.toString.call(value) === "[object Object]";
}

function getListeningPort(server) {
  const address = server.address();
  if (!address || typeof address === "string") return null;
  return address.port;
}

function logStatus(logger, method, route, status, code) {
  if (!logger || typeof logger.log !== "function") return;
  try {
    // 只记录固定路由标签，不写入用户可控的 pathname / query。
    const safeRoute = typeof route === "string" && route ? route : "not_found";
    const safeMethod = KNOWN_METHODS.has(method) ? method : "OTHER";
    logger.log(
      `[local-contract-review] ${safeMethod} ${safeRoute} ${status}${code ? ` ${code}` : ""}`,
    );
  } catch {
    // 日志失败不影响响应。
  }
}

function decodeStaticPathname(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return null;
  const rawPath = rawUrl.split("?")[0].split("#")[0];
  // 在 URL 规范化之前拒绝目录穿越和编码斜杠/反斜杠/点。
  if (!rawPath.startsWith("/")) return null;
  if (/%2f|%5c|%2e/i.test(rawPath)) return null;
  if (rawPath.includes("\0") || rawPath.includes("\\")) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const segments = decoded.split("/");
  if (segments.some((segment) => segment === ".." || segment === ".")) {
    return null;
  }
  return decoded;
}

function isPathInside(root, target) {
  const relativePath = relative(root, target);
  return (
    relativePath !== "" &&
    !relativePath.startsWith("..") &&
    !isAbsolute(relativePath)
  );
}

function resolveDocumentAssetRoute(pathname, context) {
  const exact = Object.hasOwn(DOCUMENT_FILE_ROUTES, pathname)
    ? DOCUMENT_FILE_ROUTES[pathname]
    : null;
  if (exact) {
    const filePath = resolve(
      context.paths.documentParserRoot,
      exact.relativeName,
    );
    if (!isPathInside(context.paths.documentParserRoot, filePath)) return null;
    return { ...exact, filePath };
  }

  for (const category of DOCUMENT_ASSET_CATEGORIES) {
    if (!pathname.startsWith(category.prefix)) continue;
    const fileName = pathname.slice(category.prefix.length);
    if (
      !fileName ||
      fileName.includes("/") ||
      fileName.includes("\\") ||
      !fileName.endsWith(category.suffix) ||
      !SAFE_DOCUMENT_ASSET_NAME.test(fileName) ||
      fileName.toLowerCase().endsWith(".map")
    ) {
      continue;
    }
    const filePath = resolve(
      context.paths.documentParserRoot,
      category.relativeDir,
      fileName,
    );
    if (!isPathInside(context.paths.documentParserRoot, filePath)) return null;
    return { ...category, filePath };
  }
  return null;
}

async function serveStaticFile(req, res, filePath, contentType, cacheControl = "no-store") {
  let info;
  try {
    info = await stat(filePath);
  } catch {
    throw new HttpError(404, "NOT_FOUND");
  }
  const cacheable = cacheControl !== "no-store";
  const etag = cacheable
    ? `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`
    : null;
  if (etag && req.headers["if-none-match"] === etag) {
    res.writeHead(304, {
      ETag: etag,
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    });
    res.end();
    return;
  }
  let body;
  try {
    body = await readFile(filePath);
  } catch {
    throw new HttpError(404, "NOT_FOUND");
  }
  const headers = {
    "Content-Type": contentType,
    "Content-Length": body.length,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
  };
  if (etag) headers.ETag = etag;
  res.writeHead(200, headers);
  res.end(body);
}

function sendJson(res, status, payload, options = {}) {
  const body = JSON.stringify(payload);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body, "utf8"),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (options.close) headers.Connection = "close";
  res.writeHead(status, headers);
  res.end(body);
}

function sendError(res, status, code, options = {}) {
  const safeCode = Object.hasOwn(SAFE_MESSAGES, code) ? code : "INTERNAL_ERROR";
  sendJson(
    res,
    status,
    { error: { code: safeCode, message: SAFE_MESSAGES[safeCode] } },
    options,
  );
}

function isJsonContentType(value) {
  if (typeof value !== "string") return false;
  const [type, ...parameters] = value.split(";").map((item) => item.trim());
  if (type.toLowerCase() !== "application/json") return false;
  for (const parameter of parameters) {
    if (!parameter) continue;
    const separator = parameter.indexOf("=");
    const name =
      separator === -1
        ? parameter.trim().toLowerCase()
        : parameter.slice(0, separator).trim().toLowerCase();
    const parameterValue =
      separator === -1 ? "" : parameter.slice(separator + 1).trim();
    if (name !== "charset") return false;
    if (parameterValue.toLowerCase() !== "utf-8") return false;
  }
  return true;
}

async function readRequestBody(req) {
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) {
    req.resume();
    return { text: "", bytes: declared, tooLarge: true };
  }
  let bytes = 0;
  let tooLarge = false;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_REQUEST_BYTES) {
      tooLarge = true;
      continue;
    }
    chunks.push(chunk);
  }
  return {
    text: tooLarge ? "" : Buffer.concat(chunks).toString("utf8"),
    bytes,
    tooLarge,
  };
}

function bufferToArrayBuffer(buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

/**
 * 只读取 application/octet-stream 请求体；声明或实际超过 10 MiB 都拒绝。
 * 超时/断连时销毁 socket，避免继续接收 stalled body。
 */
function readBinaryRequestBody(req, options = {}) {
  const maxBytes =
    Number.isFinite(options.maxBytes) && options.maxBytes > 0
      ? options.maxBytes
      : MAX_DOC_BYTES;
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DOC_REQUEST_TIMEOUT_MS;
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > maxBytes) {
    req.resume();
    return Promise.reject(new HttpError(413, "DOC_TOO_LARGE"));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let total = 0;
    const chunks = [];
    let timer = null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("aborted", onAborted);
      req.removeListener("error", onError);
      req.removeListener("close", onClose);
    };
    const finish = (handler, value, { destroy = false } = {}) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (destroy) {
        try {
          req.destroy();
        } catch {
          // 已断开时忽略。
        }
      }
      handler(value);
    };
    const onData = (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        chunks.length = 0;
        // 继续排空已到达的数据，随后由路由返回固定 413；不再缓存正文。
        req.resume();
        finish(reject, new HttpError(413, "DOC_TOO_LARGE"));
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => finish(resolve, Buffer.concat(chunks, total));
    const onAborted = () => finish(reject, new HttpError(400, "DOC_CANCELLED"));
    const onError = () => finish(reject, new HttpError(400, "DOC_CANCELLED"));
    const onClose = () => {
      if (!req.complete) finish(reject, new HttpError(400, "DOC_CANCELLED"));
    };
    timer = setTimeout(() => {
      finish(reject, new HttpError(504, "DOC_TIMEOUT"), { destroy: true });
    }, timeoutMs);
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("aborted", onAborted);
    req.on("error", onError);
    req.on("close", onClose);
  });
}

/**
 * 在独立 Node Worker 中运行 word-extractor。env:{} 明确移除 provider 密钥等
 * 继承环境；resourceLimits 限制 Worker 堆，超时/断连时 terminate。
 */
function runLegacyWordWorker(buffer, options = {}) {
  const workerPath =
    typeof options.workerPath === "string" && options.workerPath
      ? options.workerPath
      : LEGACY_WORD_WORKER_PATH;
  const timeoutMs =
    Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.min(options.timeoutMs, DOC_REQUEST_TIMEOUT_MS)
      : DOC_REQUEST_TIMEOUT_MS;
  const signal = options.signal;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let worker;
    try {
      worker = new Worker(workerPath, {
        env: {},
        resourceLimits: {
          maxOldGenerationSizeMb: DOC_WORKER_MEMORY_MB,
          maxYoungGenerationSizeMb: 32,
        },
      });
    } catch {
      reject(
        new HttpError(503, "LEGACY_WORD_DEPENDENCY_MISSING"),
      );
      return;
    }
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      signal?.removeEventListener?.("abort", onAbort);
      try {
        worker.terminate();
      } catch {
        // 已退出时忽略。
      }
    };
    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      handler(value);
    };
    const onAbort = () => finish(reject, new HttpError(400, "DOC_CANCELLED"));
    signal?.addEventListener?.("abort", onAbort, { once: true });
    worker.once("message", (message) => {
      if (!message || typeof message !== "object") {
        finish(reject, new HttpError(422, "LEGACY_WORD_FAILED"));
        return;
      }
      if (message.ok === true) {
        const text = typeof message.text === "string" ? message.text : "";
        if (!text.trim()) {
          finish(reject, new HttpError(422, "LEGACY_WORD_NO_TEXT"));
          return;
        }
        if (text.length > 20000) {
          finish(reject, new HttpError(413, "LEGACY_WORD_TOO_LONG"));
          return;
        }
        const warnings = Array.isArray(message.warnings)
          ? message.warnings
              .filter((item) => typeof item === "string" && item.length <= 500)
              .slice(0, 8)
          : [];
        finish(resolve, { text, warnings });
        return;
      }
      const code =
        typeof message.error?.code === "string" &&
        Object.hasOwn(DOC_ERROR_STATUS, message.error.code)
          ? message.error.code
          : "LEGACY_WORD_FAILED";
      finish(reject, new HttpError(DOC_ERROR_STATUS[code], code));
    });
    worker.once("error", (error) => {
      const code =
        error?.code === "MODULE_NOT_FOUND"
          ? "LEGACY_WORD_DEPENDENCY_MISSING"
          : "LEGACY_WORD_FAILED";
      finish(reject, new HttpError(DOC_ERROR_STATUS[code], code));
    });
    worker.once("exit", () => {
      if (!settled) finish(reject, new HttpError(422, "LEGACY_WORD_FAILED"));
    });
    timer = setTimeout(() => {
      finish(reject, new HttpError(504, "DOC_TIMEOUT"));
    }, timeoutMs);
    if (signal?.aborted) {
      onAbort();
      return;
    }
    try {
      const arrayBuffer = bufferToArrayBuffer(buffer);
      worker.postMessage({ type: "extract", id: 1, buffer: arrayBuffer }, [
        arrayBuffer,
      ]);
    } catch {
      finish(reject, new HttpError(422, "LEGACY_WORD_FAILED"));
    }
  });
}

async function handleDocText(req, res, context) {
  const port = getListeningPort(context.server);
  const expectedOrigin = `http://${HOST}:${port}`;
  if (req.headers.origin !== expectedOrigin) {
    throw new HttpError(403, "ORIGIN_DENIED");
  }
  const contentType =
    typeof req.headers["content-type"] === "string"
      ? req.headers["content-type"].trim().toLowerCase()
      : "";
  if (contentType !== "application/octet-stream") {
    throw new HttpError(415, "DOC_UNSUPPORTED_MEDIA_TYPE");
  }
  if (context.docActive) {
    throw new HttpError(429, "DOC_BUSY");
  }
  context.docActive = true;
  const startedAt = Date.now();
  const controller = new AbortController();
  let resClosed = false;
  const onResClose = () => {
    if (!res.writableEnded) {
      resClosed = true;
      controller.abort();
    }
  };
  res.once("close", onResClose);
  try {
    const remaining = Math.max(1, DOC_REQUEST_TIMEOUT_MS - (Date.now() - startedAt));
    const body = await readBinaryRequestBody(req, {
      maxBytes: MAX_DOC_BYTES,
      timeoutMs: remaining,
    });
    if (resClosed || controller.signal.aborted) {
      throw new HttpError(400, "DOC_CANCELLED");
    }
    if (body.length === 0) throw new HttpError(400, "DOC_EMPTY");
    if (body.length > MAX_DOC_BYTES) throw new HttpError(413, "DOC_TOO_LARGE");
    const workerRemaining = Math.max(
      1,
      DOC_REQUEST_TIMEOUT_MS - (Date.now() - startedAt),
    );
    const result = await runLegacyWordWorker(body, {
      workerPath: context.paths.legacyWordWorkerPath,
      timeoutMs: workerRemaining,
      signal: controller.signal,
    });
    if (resClosed || controller.signal.aborted) {
      throw new HttpError(400, "DOC_CANCELLED");
    }
    sendJson(res, 200, { text: result.text, warnings: result.warnings });
  } finally {
    context.docActive = false;
    res.removeListener("close", onResClose);
  }
}

function validateReviewInput(value) {
  if (!isPlainObject(value)) throw new HttpError(400, "INVALID_INPUT");
  const keys = Object.keys(value);
  if (keys.length !== ALLOWED_INPUT_KEYS.size) {
    throw new HttpError(400, "INVALID_INPUT");
  }
  for (const key of keys) {
    if (!ALLOWED_INPUT_KEYS.has(key)) {
      throw new HttpError(400, "INVALID_INPUT");
    }
  }
  if (
    !Object.hasOwn(value, "contract_text") ||
    !Object.hasOwn(value, "stance") ||
    !Object.hasOwn(value, "focus")
  ) {
    throw new HttpError(400, "INVALID_INPUT");
  }

  if (typeof value.contract_text !== "string") {
    throw new HttpError(400, "INVALID_INPUT");
  }
  if (!value.contract_text.trim()) {
    throw new HttpError(400, "INVALID_INPUT");
  }
  if (value.contract_text.length > MAX_CONTRACT_CHARS) {
    throw new HttpError(413, "INPUT_TOO_LARGE");
  }
  if (
    typeof value.stance !== "string" ||
    !Object.hasOwn(STANCE_LABELS, value.stance)
  ) {
    throw new HttpError(400, "INVALID_INPUT");
  }
  if (!Array.isArray(value.focus) || value.focus.length === 0) {
    throw new HttpError(400, "INVALID_INPUT");
  }
  if (value.focus.length > Object.keys(FOCUS_LABELS).length) {
    throw new HttpError(400, "INVALID_INPUT");
  }
  const seen = new Set();
  for (const item of value.focus) {
    if (typeof item !== "string" || !Object.hasOwn(FOCUS_LABELS, item)) {
      throw new HttpError(400, "INVALID_INPUT");
    }
    if (seen.has(item)) throw new HttpError(400, "INVALID_INPUT");
    seen.add(item);
  }

  return {
    // 只 trim 判空；送核验的原文保持原样，避免引用偏移被改变。
    contractText: value.contract_text,
    stance: value.stance,
    focus: value.focus.slice(),
  };
}

async function handleReview(req, res, context) {
  const port = getListeningPort(context.server);
  const expectedOrigin = `http://${HOST}:${port}`;
  if (req.headers.origin !== expectedOrigin) {
    throw new HttpError(403, "ORIGIN_DENIED");
  }
  if (!isJsonContentType(req.headers["content-type"])) {
    throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE");
  }

  const body = await readRequestBody(req);
  if (body.tooLarge) {
    throw new HttpError(413, "INPUT_TOO_LARGE");
  }
  if (!body.text.trim()) {
    throw new HttpError(400, "INVALID_INPUT");
  }

  let parsed;
  try {
    parsed = JSON.parse(body.text);
  } catch {
    throw new HttpError(400, "INVALID_INPUT");
  }
  const input = validateReviewInput(parsed);

  if (context.provider.configured !== true) {
    throw new HttpError(503, "MODEL_NOT_CONFIGURED");
  }

  let outer;
  try {
    outer = await context.provider.review(input);
  } catch (error) {
    if (error instanceof ProviderError) {
      const status = PROVIDER_STATUS[error.code] || 502;
      throw new HttpError(status, error.code);
    }
    throw new HttpError(502, "UPSTREAM_FAILURE");
  }
  if (!isPlainObject(outer) || !isPlainObject(outer.result_json)) {
    throw new HttpError(502, "UPSTREAM_INVALID");
  }
  sendJson(res, 200, outer);
}

async function handleRequest(req, res, context) {
  const method = typeof req.method === "string" ? req.method : "GET";
  let pathname = "/";
  try {
    pathname = new URL(req.url || "/", `http://${HOST}`).pathname;
  } catch {
    pathname = "/";
  }
  const decodedPathname = decodeStaticPathname(req.url);

  let status = 500;
  let code = "";
  let routeLabel = "not_found";
  try {
    const port = getListeningPort(context.server);
    const expectedHost = port === null ? "" : `${HOST}:${port}`;
    if (!expectedHost || req.headers.host !== expectedHost) {
      throw new HttpError(403, "ORIGIN_DENIED");
    }
    if (decodedPathname === null) {
      throw new HttpError(404, "NOT_FOUND");
    }

    const staticRoute = Object.hasOwn(STATIC_ROUTES, decodedPathname)
      ? STATIC_ROUTES[decodedPathname]
      : null;
    if (staticRoute) {
      routeLabel = staticRoute.label;
      if (method !== "GET") {
        throw new HttpError(405, "METHOD_NOT_ALLOWED");
      }
      await serveStaticFile(
        req,
        res,
        context.paths[staticRoute.pathKey],
        staticRoute.contentType,
        staticRoute.cacheControl,
      );
      status = 200;
      return;
    }

    const documentAssetRoute = resolveDocumentAssetRoute(
      decodedPathname,
      context,
    );
    if (documentAssetRoute) {
      routeLabel = documentAssetRoute.label;
      if (method !== "GET") {
        throw new HttpError(405, "METHOD_NOT_ALLOWED");
      }
      await serveStaticFile(
        req,
        res,
        documentAssetRoute.filePath,
        documentAssetRoute.contentType,
        "no-cache",
      );
      status = 200;
      return;
    }

    if (pathname === "/healthz" && method === "GET") {
      routeLabel = "healthz";
      sendJson(res, 200, {
        status: "ok",
        upstream_configured: context.provider.configured === true,
      });
      status = 200;
      return;
    }

    if (pathname === "/api/review") {
      routeLabel = "review";
      if (method !== "POST") {
        throw new HttpError(405, "METHOD_NOT_ALLOWED");
      }
      await handleReview(req, res, context);
      status = 200;
      return;
    }

    if (pathname === "/api/document/doc-text") {
      routeLabel = "doc_text";
      if (method !== "POST") {
        throw new HttpError(405, "METHOD_NOT_ALLOWED");
      }
      await handleDocText(req, res, context);
      status = 200;
      return;
    }

    if (pathname === "/healthz") {
      routeLabel = "healthz";
      throw new HttpError(405, "METHOD_NOT_ALLOWED");
    }
    throw new HttpError(404, "NOT_FOUND");
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (error instanceof HttpError) {
      status = error.status;
      code = error.code;
      sendError(res, error.status, error.code, {
        close: error.status === 413,
      });
    } else {
      status = 500;
      code = "INTERNAL_ERROR";
      sendError(res, 500, "INTERNAL_ERROR");
    }
  } finally {
    logStatus(context.logger, method, routeLabel, status, code);
  }
}

/**
 * 返回可测试的 http.Server；调用方可用 server.listen(0, "127.0.0.1")。
 * provider 仅用于本地注入测试，生产默认从环境变量创建 DeepSeek 适配器。
 */
export function createLocalReviewServer(options = {}) {
  const env = isPlainObject(options.env) ? options.env : process.env;
  const provider =
    options.provider && typeof options.provider.review === "function"
      ? options.provider
      : createDeepSeekProvider({ env });
  const htmlPath =
    typeof options.htmlPath === "string" && options.htmlPath.trim()
      ? resolve(options.htmlPath)
      : MAIN_PAGE_PATH;
  const guidePath =
    typeof options.guidePath === "string" && options.guidePath.trim()
      ? resolve(options.guidePath)
      : GUIDE_PAGE_PATH;
  const corePath =
    typeof options.corePath === "string" && options.corePath.trim()
      ? resolve(options.corePath)
      : POLICY_CORE_PATH;
  const dataPath =
    typeof options.dataPath === "string" && options.dataPath.trim()
      ? resolve(options.dataPath)
      : POLICY_DB_PATH;
  const parserModulePath =
    typeof options.parserModulePath === "string" && options.parserModulePath.trim()
      ? resolve(options.parserModulePath)
      : PARSER_MODULE_PATH;
  const parserWorkerPath =
    typeof options.parserWorkerPath === "string" && options.parserWorkerPath.trim()
      ? resolve(options.parserWorkerPath)
      : PARSER_WORKER_PATH;
  const ocrModulePath =
    typeof options.ocrModulePath === "string" && options.ocrModulePath.trim()
      ? resolve(options.ocrModulePath)
      : OCR_MODULE_PATH;
  const legacyWordWorkerPath =
    typeof options.legacyWordWorkerPath === "string" &&
    options.legacyWordWorkerPath.trim()
      ? resolve(options.legacyWordWorkerPath)
      : LEGACY_WORD_WORKER_PATH;
  const documentParserRoot =
    typeof options.documentParserRoot === "string" &&
    options.documentParserRoot.trim()
      ? resolve(options.documentParserRoot)
      : DOCUMENT_PARSER_ROOT;
  const logger =
    options.logger && typeof options.logger.log === "function"
      ? options.logger
      : console;
  const context = {
    provider,
    paths: {
      htmlPath,
      guidePath,
      corePath,
      dataPath,
      parserModulePath,
      parserWorkerPath,
      ocrModulePath,
      legacyWordWorkerPath,
      documentParserRoot,
    },
    logger,
    docActive: false,
    server: null,
  };

  const server = http.createServer((req, res) => {
    handleRequest(req, res, context).catch(() => {
      if (!res.headersSent) sendError(res, 500, "INTERNAL_ERROR");
      else res.destroy();
    });
  });
  context.server = server;

  server.on("clientError", (_error, socket) => {
    if (!socket.writable) {
      socket.destroy();
      return;
    }
    const body = JSON.stringify({
      error: {
        code: "INVALID_INPUT",
        message: SAFE_MESSAGES.INVALID_INPUT,
      },
    });
    socket.end(
      `HTTP/1.1 400 Bad Request\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(
        body,
        "utf8",
      )}\r\nConnection: close\r\n\r\n${body}`,
    );
  });

  return server;
}

export function resolvePort(value = process.env.REVIEW_PORT) {
  if (value === undefined || value === null || value === "") return DEFAULT_PORT;
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) {
    throw new Error("REVIEW_PORT 必须是 1-65535 的整数。");
  }
  const port = Number(text);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("REVIEW_PORT 必须是 1-65535 的整数。");
  }
  return port;
}

export function startLocalReviewServer(options = {}) {
  const server = createLocalReviewServer(options);
  const port =
    options.port === undefined ? resolvePort(process.env.REVIEW_PORT) : options.port;
  return new Promise((resolvePromise, reject) => {
    const onError = (error) => {
      server.removeListener("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      resolvePromise(server);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, HOST);
  });
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath !== null && fileURLToPath(import.meta.url) === invokedPath) {
  let port;
  try {
    port = resolvePort(process.env.REVIEW_PORT);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
  if (process.exitCode !== 1) {
    const server = createLocalReviewServer();
    server.listen(port, HOST, () => {
      process.stdout.write(
        `本地合同审查服务已启动：http://${HOST}:${port}\n` +
          `上游 DEEPSEEK_API_KEY：${process.env.DEEPSEEK_API_KEY?.trim() ? "已配置" : "未配置"}\n`,
      );
    });
    server.on("error", () => {
      process.stderr.write("本地服务启动失败，请检查端口是否被占用。\n");
      process.exitCode = 1;
    });
    const shutdown = () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 3000).unref();
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }
}
