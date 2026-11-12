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
 * - GET /healthz                           服务状态与上游是否已配置
 * - POST /api/review                       合同初审（同源、JSON、严格字段校验）
 *
 * 静态资源按精确 URL 白名单读取，无目录列表、无任意文件读取；无 CORS、无依赖。
 * API Key 只在服务端环境变量。
 */
import http from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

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
const ALLOWED_INPUT_KEYS = new Set(["contract_text", "stance", "focus"]);
// 精确静态资源白名单：只按固定 URL 提供页面、共享规则和制度库。
// 不提供目录、源码目录、SQLite/JSON/PDF、环境文件或任意路径读取。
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
});
const ROUTE_LABELS = Object.freeze({
  "/": "page",
  "/合同审查工作台.html": "page",
  "/合同评审流程指引.html": "guide",
  "/contract-review-policy-core.js": "policy_core",
  "/data/合同评审制度库.js": "policy_db",
  "/healthz": "healthz",
  "/api/review": "review",
});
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

function logStatus(logger, method, pathname, status, code) {
  if (!logger || typeof logger.log !== "function") return;
  try {
    // 只记录固定路由标签，不写入用户可控的 pathname / query。
    const route = Object.hasOwn(ROUTE_LABELS, pathname)
      ? ROUTE_LABELS[pathname]
      : "not_found";
    const safeMethod = KNOWN_METHODS.has(method) ? method : "OTHER";
    logger.log(
      `[local-contract-review] ${safeMethod} ${route} ${status}${code ? ` ${code}` : ""}`,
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

async function serveStaticFile(res, filePath, contentType) {
  let body;
  try {
    body = await readFile(filePath);
  } catch {
    throw new HttpError(404, "NOT_FOUND");
  }
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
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
      if (method !== "GET") {
        throw new HttpError(405, "METHOD_NOT_ALLOWED");
      }
      await serveStaticFile(
        res,
        context.paths[staticRoute.pathKey],
        staticRoute.contentType,
      );
      status = 200;
      return;
    }

    if (pathname === "/healthz" && method === "GET") {
      sendJson(res, 200, {
        status: "ok",
        upstream_configured: context.provider.configured === true,
      });
      status = 200;
      return;
    }

    if (pathname === "/api/review") {
      if (method !== "POST") {
        throw new HttpError(405, "METHOD_NOT_ALLOWED");
      }
      await handleReview(req, res, context);
      status = 200;
      return;
    }

    if (pathname === "/healthz") {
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
    logStatus(
      context.logger,
      method,
      decodedPathname === null ? pathname : decodedPathname,
      status,
      code,
    );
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
  const logger =
    options.logger && typeof options.logger.log === "function"
      ? options.logger
      : console;
  const context = {
    provider,
    paths: { htmlPath, guidePath, corePath, dataPath },
    logger,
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
