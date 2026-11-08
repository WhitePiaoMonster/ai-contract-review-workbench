#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DISCLAIMER = "AI 初审辅助，不构成法律意见";
export const PURPOSE_BOUNDARY =
  "本工具仅用于合同初审辅助，不替代官方企业信息核验、律师审查或法律意见。";
export const SCHEMA_VERSION = "contract-review-local.enterprise.v2";

const SOURCE_DEFINITIONS = Object.freeze({
  registration: Object.freeze({ label: "工商登记" }),
  annual_reports: Object.freeze({ label: "年报" }),
});

const SOURCE_KEYS = Object.freeze(["registration", "annual_reports"]);
const ALLOWED_INPUT_KEYS = new Set(["company", ...SOURCE_KEYS]);
const ALLOWED_SOURCE_KEYS = new Set([
  "company",
  "status",
  "data",
  "source",
  "queried_at",
]);
const SOURCE_STATUSES = new Set(["ok", "empty", "error"]);

const REGISTRATION_FIELDS = new Set([
  "legal_name",
  "registration_no",
  "registration_status",
  "credit_code",
  "legal_rep",
  "registered_capital",
  "established_date",
  "address",
]);
const ANNUAL_REPORT_FIELDS = new Set(["year", "note", "source"]);

const ERROR_MESSAGES = Object.freeze({
  INVALID_JSON: "输入不是有效的 JSON。",
  INVALID_INPUT: "输入必须是 JSON 对象。",
  UNKNOWN_INPUT_FIELD: "输入包含不允许的字段。",
  INVALID_COMPANY: "company 类型无效。",
  INVALID_SOURCE_TYPE: "来源必须是对象或 null。",
  SOURCE_FIELD_MISSING: "来源缺少必填字段。",
  SOURCE_FIELD_UNKNOWN: "来源包含不允许的字段。",
  INVALID_SOURCE_COMPANY: "来源 company 字段无效。",
  INVALID_SOURCE_STATUS: "来源状态必须是 ok、empty 或 error。",
  INVALID_SOURCE_DATA: "来源 data 不符合该来源类型与状态规定的字段结构。",
  INVALID_SOURCE_METADATA: "来源的 source 或 queried_at 字段无效。",
  COMPANY_MISMATCH: "来源主体与待查询主体不一致。",
  LEGAL_NAME_MISMATCH: "工商登记 legal_name 与待查询主体不一致。",
  INVALID_ARGUMENT: "命令行参数无效。",
  INPUT_READ_FAILED: "无法读取标准输入。",
  INTERNAL_ERROR: "处理失败。",
});

export class EnterpriseInputError extends Error {
  constructor(code) {
    const safeCode = Object.hasOwn(ERROR_MESSAGES, code)
      ? code
      : "INTERNAL_ERROR";
    super(ERROR_MESSAGES[safeCode]);
    this.name = "EnterpriseInputError";
    this.code = safeCode;
  }
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isNonEmptyRecord(value) {
  return isPlainObject(value) && Object.keys(value).length > 0;
}

function rejectUnknownKeys(value, allowedKeys, code) {
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      throw new EnterpriseInputError(code);
    }
  }
}

function normalizeOptionalMetadata(source, key) {
  if (!hasOwn(source, key) || source[key] === null || source[key] === undefined) {
    return undefined;
  }
  if (typeof source[key] !== "string" || source[key].trim() === "") {
    throw new EnterpriseInputError("INVALID_SOURCE_METADATA");
  }
  return source[key].trim();
}

function validateRegistrationData(data, company) {
  if (!isNonEmptyRecord(data)) {
    throw new EnterpriseInputError("INVALID_SOURCE_DATA");
  }

  for (const [key, value] of Object.entries(data)) {
    if (!REGISTRATION_FIELDS.has(key)) {
      throw new EnterpriseInputError("INVALID_SOURCE_DATA");
    }
    if (typeof value !== "string" || value.trim() === "") {
      throw new EnterpriseInputError("INVALID_SOURCE_DATA");
    }
  }

  if (hasOwn(data, "legal_name") && data.legal_name.trim() !== company) {
    throw new EnterpriseInputError("LEGAL_NAME_MISMATCH");
  }
}

function validateAnnualReportRecord(report) {
  if (!isNonEmptyRecord(report)) {
    throw new EnterpriseInputError("INVALID_SOURCE_DATA");
  }

  for (const key of Object.keys(report)) {
    if (!ANNUAL_REPORT_FIELDS.has(key)) {
      throw new EnterpriseInputError("INVALID_SOURCE_DATA");
    }
  }

  if (!hasOwn(report, "year")) {
    throw new EnterpriseInputError("INVALID_SOURCE_DATA");
  }
  if (
    !Number.isInteger(report.year) ||
    report.year < 1900 ||
    report.year > 2100
  ) {
    throw new EnterpriseInputError("INVALID_SOURCE_DATA");
  }

  for (const key of ["note", "source"]) {
    if (
      hasOwn(report, key) &&
      (typeof report[key] !== "string" || report[key].trim() === "")
    ) {
      throw new EnterpriseInputError("INVALID_SOURCE_DATA");
    }
  }
}

function validateSourceData(kind, status, data, company) {
  if (status === "ok") {
    if (kind === "registration") {
      validateRegistrationData(data, company);
      return;
    }
    if (!Array.isArray(data) || data.length === 0) {
      throw new EnterpriseInputError("INVALID_SOURCE_DATA");
    }
    for (const report of data) {
      validateAnnualReportRecord(report);
    }
    return;
  }

  if (status === "empty") {
    if (data === null) {
      return;
    }
    if (kind === "registration") {
      if (!isPlainObject(data) || Object.keys(data).length !== 0) {
        throw new EnterpriseInputError("INVALID_SOURCE_DATA");
      }
      return;
    }
    if (!Array.isArray(data) || data.length !== 0) {
      throw new EnterpriseInputError("INVALID_SOURCE_DATA");
    }
    return;
  }

  if (data !== null) {
    throw new EnterpriseInputError("INVALID_SOURCE_DATA");
  }
}

function normalizeSource(input, kind, company) {
  const source = input[kind];
  if (source === undefined || source === null) {
    return null;
  }
  if (!isPlainObject(source)) {
    throw new EnterpriseInputError("INVALID_SOURCE_TYPE");
  }

  rejectUnknownKeys(source, ALLOWED_SOURCE_KEYS, "SOURCE_FIELD_UNKNOWN");
  for (const key of ["company", "status", "data"]) {
    if (!hasOwn(source, key)) {
      throw new EnterpriseInputError("SOURCE_FIELD_MISSING");
    }
  }

  if (typeof source.company !== "string") {
    throw new EnterpriseInputError("INVALID_SOURCE_COMPANY");
  }
  const sourceCompany = source.company.trim();
  if (sourceCompany === "") {
    throw new EnterpriseInputError("INVALID_SOURCE_COMPANY");
  }
  if (sourceCompany !== company) {
    throw new EnterpriseInputError("COMPANY_MISMATCH");
  }

  if (typeof source.status !== "string" || !SOURCE_STATUSES.has(source.status)) {
    throw new EnterpriseInputError("INVALID_SOURCE_STATUS");
  }

  validateSourceData(kind, source.status, source.data, company);

  const metadata = {};
  const sourceName = normalizeOptionalMetadata(source, "source");
  const queriedAt = normalizeOptionalMetadata(source, "queried_at");
  if (sourceName !== undefined) {
    metadata.source = sourceName;
  }
  if (queriedAt !== undefined) {
    metadata.queried_at = queriedAt;
  }

  return {
    company,
    status: source.status,
    data: source.data,
    ...metadata,
  };
}

export function validateRequest(input) {
  if (!isPlainObject(input)) {
    throw new EnterpriseInputError("INVALID_INPUT");
  }
  rejectUnknownKeys(input, ALLOWED_INPUT_KEYS, "UNKNOWN_INPUT_FIELD");

  const rawCompany = hasOwn(input, "company") ? input.company : undefined;
  if (rawCompany === undefined || rawCompany === null) {
    return { company: null, registration: null, annual_reports: null };
  }
  if (typeof rawCompany !== "string") {
    throw new EnterpriseInputError("INVALID_COMPANY");
  }

  const company = rawCompany.trim();
  if (company === "") {
    return { company: null, registration: null, annual_reports: null };
  }

  return {
    company,
    registration: normalizeSource(input, "registration", company),
    annual_reports: normalizeSource(input, "annual_reports", company),
  };
}

function notEvaluatedSource(kind, company) {
  return {
    company,
    status: "not_evaluated",
    data: null,
    reason: `待查询主体未识别，本次未校验${SOURCE_DEFINITIONS[kind].label}来源。`,
  };
}

function notConfiguredSource(kind, company) {
  return {
    company,
    status: "not_configured",
    data: null,
    reason: `未提供${SOURCE_DEFINITIONS[kind].label}来源，本次未获取。`,
  };
}

function normalizedSourceResult(source) {
  return {
    company: source.company,
    status: source.status,
    data: source.data,
    ...(hasOwn(source, "source") ? { source: source.source } : {}),
    ...(hasOwn(source, "queried_at") ? { queried_at: source.queried_at } : {}),
  };
}

function notAcquiredDimensions() {
  return {
    abnormal: {
      status: "not_acquired",
      reason: "本次输入不包含经营异常来源；不得由工商登记或年报推断。",
    },
    tax_credit: {
      status: "not_acquired",
      reason: "本次输入不包含纳税信用来源；不得由工商登记或年报推断。",
    },
  };
}

function sourceRecordCount(kind, data) {
  return kind === "registration" ? Object.keys(data).length : data.length;
}

export function buildDeterministicSummary(sources) {
  const lines = [];
  for (const kind of SOURCE_KEYS) {
    const label = SOURCE_DEFINITIONS[kind].label;
    const source = sources[kind];
    if (source.status === "ok") {
      const count = sourceRecordCount(kind, source.data);
      if (kind === "registration") {
        lines.push(
          `${label}：已提供、格式校验通过的输入字段共 ${count} 项，未独立核验真实性；原始数据保留供人工核对。`,
        );
      } else {
        lines.push(
          `${label}：已提供、格式校验通过的年报记录共 ${count} 条，未独立核验真实性；原始数据保留供人工核对。`,
        );
      }
    } else if (source.status === "empty") {
      lines.push(`${label}：来源返回空记录；空记录不等同于无风险。`);
    } else if (source.status === "error") {
      lines.push(`${label}：来源查询失败；失败不等同于无风险。`);
    } else if (source.status === "not_configured") {
      lines.push(`${label}：未配置来源，本次未获取。`);
    } else {
      lines.push(`${label}：待查询主体未识别，本次未校验来源。`);
    }
  }

  lines.push("经营异常：未获取；不得依据工商登记或年报推断。");
  lines.push("纳税信用：未获取；不得依据工商登记或年报推断。");
  lines.push(
    "仅汇总上述来源的提供、格式校验与未获取状态；未独立核验真实性，不生成企业风险结论。",
  );
  return lines;
}

function successfulResult({
  company,
  status,
  sources,
  summaryPrefix = [],
}) {
  return {
    schema_version: SCHEMA_VERSION,
    company,
    status,
    sources,
    not_acquired: notAcquiredDimensions(),
    summary: [...summaryPrefix, ...buildDeterministicSummary(sources)],
    disclaimer: DISCLAIMER,
    purpose_boundary: PURPOSE_BOUNDARY,
  };
}

export function evaluateEnterpriseInfo(input) {
  const request = validateRequest(input);

  if (request.company === null) {
    return successfulResult({
      company: null,
      status: "not_identified",
      sources: {
        registration: notEvaluatedSource("registration", null),
        annual_reports: notEvaluatedSource("annual_reports", null),
      },
      summaryPrefix: [
        "未识别到待查询企业主体，本次未执行工商登记或年报查询。",
      ],
    });
  }

  if (request.registration === null && request.annual_reports === null) {
    return successfulResult({
      company: request.company,
      status: "not_configured",
      sources: {
        registration: notConfiguredSource("registration", request.company),
        annual_reports: notConfiguredSource("annual_reports", request.company),
      },
    });
  }

  const sources = {
    registration:
      request.registration === null
        ? notConfiguredSource("registration", request.company)
        : normalizedSourceResult(request.registration),
    annual_reports:
      request.annual_reports === null
        ? notConfiguredSource("annual_reports", request.company)
        : normalizedSourceResult(request.annual_reports),
  };

  const status = SOURCE_KEYS.every((kind) => sources[kind].status === "ok")
    ? "ok"
    : "degraded";

  return successfulResult({ company: request.company, status, sources });
}

export function parseInputText(text) {
  if (typeof text !== "string") {
    throw new EnterpriseInputError("INVALID_JSON");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new EnterpriseInputError("INVALID_JSON");
  }
}

export function createErrorResult(code) {
  const safeCode = Object.hasOwn(ERROR_MESSAGES, code)
    ? code
    : "INTERNAL_ERROR";
  return {
    schema_version: SCHEMA_VERSION,
    status: "error",
    error: {
      code: safeCode,
      message: ERROR_MESSAGES[safeCode],
    },
    disclaimer: DISCLAIMER,
    purpose_boundary: PURPOSE_BOUNDARY,
  };
}

const HELP_TEXT = `contract-review-local：本地合同初审企业信息步骤

用法：
  node tools/contract_review_local.mjs
  node tools/contract_review_local.mjs --help

从标准输入读取一个 JSON 对象，向标准输出写入一个 JSON 结果。
支持字段：company、registration、annual_reports。来源对象必须包含
company、status、data，可选 source、queried_at；不接受未知字段。

工商登记 registration 的 ok data 必须是非空对象，只允许 legal_name、
registration_no、registration_status、credit_code、legal_rep、
registered_capital、established_date、address；每个值必须是非空字符串，
legal_name 存在时须与 company 去空白后严格一致。

年报 annual_reports 的 ok data 必须是非空数组，每项只允许整数 year
（1900..2100，必填）以及可选的、非空字符串 note、source。

empty 可用 null、空对象（工商）或空数组（年报）；error 的 data 必须为 null。
未知业务字段须由调用方先规范化或移除，本工具拒绝而不会静默丢弃。
摘要只说明来源的提供、格式校验与未获取状态，未独立核验真实性，不生成企业风险结论。

退出码：
  0  已生成结果（包括 not_identified、not_configured、degraded）
  1  参数、输入或处理失败，输出安全错误 JSON

本工具不联网，不执行真实企业查询。所有结果均为：
${DISCLAIMER}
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
    writeJson(createErrorResult("INVALID_ARGUMENT"));
    return 1;
  }

  let inputText;
  try {
    inputText = readFileSync(0, "utf8");
  } catch {
    writeJson(createErrorResult("INPUT_READ_FAILED"));
    return 1;
  }

  try {
    const result = evaluateEnterpriseInfo(parseInputText(inputText));
    writeJson(result);
    return 0;
  } catch (error) {
    const code =
      error instanceof EnterpriseInputError ? error.code : "INTERNAL_ERROR";
    writeJson(createErrorResult(code));
    return 1;
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath !== null && fileURLToPath(import.meta.url) === invokedPath) {
  process.exitCode = runCli(process.argv.slice(2));
}
