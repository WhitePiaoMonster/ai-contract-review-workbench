#!/usr/bin/env node
/*
 * normalize_contract_review.mjs
 *
 * 本地合同初审结果规范化 CLI。从 stdin 读取 {payload, contract_text}，
 * 向 stdout 写入 {result_json, markdown, url, meta}。无网络、无依赖。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import contractReviewResult from "./contract_review_result.cjs";

const { normalizeContractReview, createErrorEnvelope } = contractReviewResult;

const ERROR_MESSAGES = Object.freeze({
  INVALID_JSON: "输入不是有效的 JSON。",
  INVALID_INPUT: "输入必须是 JSON 对象，且格式符合工具约定。",
  INVALID_ARGUMENT: "命令行参数无效。",
  INPUT_READ_FAILED: "无法读取标准输入。",
  INTERNAL_ERROR: "处理失败，未生成审查结果。",
});

class CliInputError extends Error {
  constructor(code) {
    const safeCode = Object.hasOwn(ERROR_MESSAGES, code)
      ? code
      : "INTERNAL_ERROR";
    super(ERROR_MESSAGES[safeCode]);
    this.name = "CliInputError";
    this.code = safeCode;
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  return Object.prototype.toString.call(value) === "[object Object]";
}

function parseInput(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CliInputError("INVALID_JSON");
  }
  if (!isPlainObject(parsed)) {
    throw new CliInputError("INVALID_INPUT");
  }

  if (Object.hasOwn(parsed, "payload")) {
    const allowed = new Set(["payload", "contract_text", "contractText"]);
    for (const key of Object.keys(parsed)) {
      if (!allowed.has(key)) throw new CliInputError("INVALID_INPUT");
    }
    const hasSnake = Object.hasOwn(parsed, "contract_text");
    const hasCamel = Object.hasOwn(parsed, "contractText");
    if (hasSnake && hasCamel) throw new CliInputError("INVALID_INPUT");
    const contractText = hasSnake
      ? parsed.contract_text
      : hasCamel
        ? parsed.contractText
        : "";
    if (contractText !== null && typeof contractText !== "string") {
      throw new CliInputError("INVALID_INPUT");
    }
    return {
      payload: parsed.payload,
      contractText: typeof contractText === "string" ? contractText : "",
    };
  }

  let contractText = "";
  if (typeof parsed.contract_text === "string") {
    contractText = parsed.contract_text;
  } else if (typeof parsed.contractText === "string") {
    contractText = parsed.contractText;
  } else if (
    (Object.hasOwn(parsed, "contract_text") &&
      parsed.contract_text !== null) ||
    (Object.hasOwn(parsed, "contractText") && parsed.contractText !== null)
  ) {
    throw new CliInputError("INVALID_INPUT");
  }
  return { payload: parsed, contractText };
}

const HELP_TEXT = `normalize-contract-review：本地合同初审结果规范化 CLI

用法：
  node tools/normalize_contract_review.mjs
  node tools/normalize_contract_review.mjs --help

从标准输入读取一个 JSON 对象，向标准输出写入外层契约：
  { "result_json": {...}, "markdown": "...", "url": "", "meta": {...} }

输入约定：
  {
    "payload": <待规范化的结果>,
    "contract_text": "<用于逐字核对引用的合同原文，可为空字符串>"
  }

payload 支持：外层 result_json、旧 result、裸结构化对象、JSON 字符串，以及
传统 output / output1 / output2 原文。未识别的对象不会被当作完整结果；
会返回 partial=true、risk_level=unknown 的可读降级 envelope。

result_json 固定包含：
  issues[]、summary、old_law[]、counterparty、meta、disclaimer；
可选 contract、task_id、raw_text。meta 至少包含 schema_version、partial、
warnings（安全代码，不含原始正文），并与外层 meta 内容一致。

引用规则：
  - 每条 issue 的非空 quote 必须在 contract_text 中逐字匹配，才可
    quote_verified=true；clause_ref 存在不能替代原文核对。
  - 未匹配、缺原文或 quote 为空：quote_verified=false，confidence<=0.49，
    needs_human_review=true；high 一律需要人工复核。
  - 首次匹配位置以 UTF-16 起止偏移返回；未匹配为 null。

输出边界：
  - Markdown 由规范化结果生成，始终追加标准声明；不直接采用上游 markdown
    或自定义 disclaimer 绕过引用与声明校验。
  - url 仅保留安全 http(s) 链接，丢弃 javascript:、data: 等协议。
  - 本工具不联网、不调用模型、不查询企业 API，也不构成法律意见。
  - 真实模型/API、PDF/Word 解析和 HTTP 服务尚未实现。

退出码：
  0  已生成结果（包括 partial=true 的降级 envelope）
  1  参数、输入或处理失败，输出安全 JSON 错误；不回显原始输入或底层异常

Schema：
  tools/contract_review_result.schema.json

标准声明：
  AI 初审辅助，不构成法律意见。本结果仅用于合同初审和修改讨论，不替代
  执业律师审查或法律意见。
`;

function writeJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function runCli(argv) {
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }
  if (argv.length > 0) {
    writeJson(createErrorEnvelope("INVALID_ARGUMENT"));
    return 1;
  }

  let inputText;
  try {
    inputText = readFileSync(0, "utf8");
  } catch {
    writeJson(createErrorEnvelope("INPUT_READ_FAILED"));
    return 1;
  }

  try {
    const { payload, contractText } = parseInput(inputText);
    writeJson(normalizeContractReview(payload, contractText));
    return 0;
  } catch (error) {
    const code = error instanceof CliInputError ? error.code : "INTERNAL_ERROR";
    writeJson(createErrorEnvelope(code));
    return 1;
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath !== null && fileURLToPath(import.meta.url) === invokedPath) {
  process.exitCode = runCli(process.argv.slice(2));
}
