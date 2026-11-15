import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import {
  DISCLAIMER,
  EnterpriseInputError,
  PURPOSE_BOUNDARY,
  buildDeterministicSummary,
  createErrorResult,
  evaluateEnterpriseInfo,
} from "../../运行文件/tools/contract_review_local.mjs";

const COMPANY = "虚构测试主体甲";
const CLI_PATH = fileURLToPath(
  new URL("../../运行文件/tools/contract_review_local.mjs", import.meta.url),
);

function registration(overrides = {}) {
  return {
    company: COMPANY,
    status: "ok",
    data: { registration_no: "虚构登记号甲" },
    source: "虚构本地来源",
    queried_at: "2026-11-08T00:00:00Z",
    ...overrides,
  };
}

function annualReports(overrides = {}) {
  return {
    company: COMPANY,
    status: "ok",
    data: [{ year: 2025, note: "虚构年报记录" }],
    source: "虚构本地来源",
    queried_at: "2026-11-08T00:00:00Z",
    ...overrides,
  };
}

function assertInputError(fn, code) {
  assert.throws(
    fn,
    (error) => error instanceof EnterpriseInputError && error.code === code,
  );
}

function runCli(input, args = []) {
  const tempDirectory = mkdtempSync(
    join(tmpdir(), "contract-review-local-test-"),
  );
  const inputPath = join(tempDirectory, "stdin.json");
  const outputPath = join(tempDirectory, "stdout.json");
  const errorPath = join(tempDirectory, "stderr.txt");

  const inputWriter = openSync(inputPath, "w");
  writeFileSync(inputWriter, input ?? "");
  closeSync(inputWriter);

  const inputFd = openSync(inputPath, "r");
  const outputFd = openSync(outputPath, "w");
  const errorFd = openSync(errorPath, "w");

  try {
    const result = spawnSync(process.execPath, [CLI_PATH, ...args], {
      stdio: [inputFd, outputFd, errorFd],
    });
    return {
      status: result.status,
      stdout: readFileSync(outputPath, "utf8"),
      stderr: readFileSync(errorPath, "utf8"),
      error: result.error,
    };
  } finally {
    closeSync(inputFd);
    closeSync(outputFd);
    closeSync(errorFd);
    rmSync(tempDirectory, { recursive: true, force: true });
  }
}

test("空、空白、缺失或 null 主体返回 not_identified", () => {
  for (const input of [
    { company: "" },
    { company: "   " },
    {},
    { company: null },
  ]) {
    const result = evaluateEnterpriseInfo(input);
    assert.equal(result.status, "not_identified");
    assert.equal(result.company, null);
    assert.equal(result.sources.registration.status, "not_evaluated");
    assert.equal(result.sources.annual_reports.status, "not_evaluated");
    assert.equal(result.disclaimer, DISCLAIMER);
    assert.match(result.summary.join(" "), /未识别到待查询企业主体/);
  }
});

test("有主体但未配置来源时返回 not_configured", () => {
  const result = evaluateEnterpriseInfo({ company: `  ${COMPANY}  ` });

  assert.equal(result.status, "not_configured");
  assert.equal(result.company, COMPANY);
  assert.equal(result.sources.registration.status, "not_configured");
  assert.equal(result.sources.annual_reports.status, "not_configured");
  assert.equal(result.sources.registration.data, null);
  assert.equal(result.sources.annual_reports.data, null);
  assert.equal(result.not_acquired.abnormal.status, "not_acquired");
  assert.equal(result.not_acquired.tax_credit.status, "not_acquired");
  assert.equal(result.disclaimer, DISCLAIMER);
  assert.equal(result.purpose_boundary, PURPOSE_BOUNDARY);
});

test("工商登记与年报两源有效时保留原始数据并给出确定性摘要", () => {
  const registrationData = {
    legal_name: COMPANY,
    registration_no: "虚构登记号甲",
    registration_status: "虚构存续",
  };
  const annualData = [
    { year: 2024, note: "虚构年报记录甲" },
    { year: 2025, note: "虚构年报记录乙", source: "虚构本地来源" },
  ];
  const result = evaluateEnterpriseInfo({
    company: COMPANY,
    registration: registration({ data: registrationData }),
    annual_reports: annualReports({ data: annualData }),
  });

  assert.equal(result.status, "ok");
  assert.equal(result.company, COMPANY);
  assert.equal(result.sources.registration.status, "ok");
  assert.deepEqual(result.sources.registration.data, registrationData);
  assert.equal(result.sources.registration.source, "虚构本地来源");
  assert.equal(
    result.sources.registration.queried_at,
    "2026-11-08T00:00:00Z",
  );
  assert.equal(result.sources.annual_reports.status, "ok");
  assert.deepEqual(result.sources.annual_reports.data, annualData);
  assert.match(
    result.summary.join(" "),
    /工商登记：已提供、格式校验通过的输入字段共 3 项/,
  );
  assert.match(
    result.summary.join(" "),
    /年报：已提供、格式校验通过的年报记录共 2 条/,
  );
  assert.match(result.summary.join(" "), /未独立核验真实性/);
  assert.match(result.summary.join(" "), /经营异常：未获取/);
  assert.match(result.summary.join(" "), /纳税信用：未获取/);
  assert.equal(result.disclaimer, DISCLAIMER);
  assert.equal(result.purpose_boundary, PURPOSE_BOUNDARY);
});

test("仅配置一个有效来源时标记为 degraded", () => {
  const result = evaluateEnterpriseInfo({
    company: COMPANY,
    registration: registration(),
  });

  assert.equal(result.status, "degraded");
  assert.equal(result.sources.registration.status, "ok");
  assert.equal(result.sources.annual_reports.status, "not_configured");
  assert.match(result.summary.join(" "), /年报：未配置来源/);
});

test("empty 与 error 来源分别保留状态并给出降级摘要", () => {
  const result = evaluateEnterpriseInfo({
    company: COMPANY,
    registration: registration({ status: "empty", data: {} }),
    annual_reports: annualReports({ status: "error", data: null }),
  });

  assert.equal(result.status, "degraded");
  assert.equal(result.sources.registration.status, "empty");
  assert.deepEqual(result.sources.registration.data, {});
  assert.equal(result.sources.annual_reports.status, "error");
  assert.equal(result.sources.annual_reports.data, null);
  assert.match(result.summary.join(" "), /工商登记：来源返回空记录/);
  assert.match(result.summary.join(" "), /年报：来源查询失败/);
  assert.match(result.summary.join(" "), /空记录不等同于无风险/);
  assert.match(result.summary.join(" "), /失败不等同于无风险/);
  assert.equal(result.disclaimer, DISCLAIMER);
});

test("年报 empty 可使用 null 或空数组", () => {
  for (const data of [null, []]) {
    const result = evaluateEnterpriseInfo({
      company: COMPANY,
      annual_reports: annualReports({ status: "empty", data }),
    });
    assert.equal(result.status, "degraded");
    assert.equal(result.sources.annual_reports.status, "empty");
  }
});

test("两源均 error 仍为可解析的降级结果，不伪造成功", () => {
  const result = evaluateEnterpriseInfo({
    company: COMPANY,
    registration: registration({ status: "error", data: null }),
    annual_reports: annualReports({ status: "error", data: null }),
  });

  assert.equal(result.status, "degraded");
  assert.equal(result.sources.registration.status, "error");
  assert.equal(result.sources.annual_reports.status, "error");
  assert.match(result.summary.join(" "), /工商登记：来源查询失败/);
  assert.match(result.summary.join(" "), /年报：来源查询失败/);
  assert.equal(result.disclaimer, DISCLAIMER);
});

test("来源主体首尾去空白后严格匹配，错配则拒绝", () => {
  const matched = evaluateEnterpriseInfo({
    company: `  ${COMPANY}  `,
    registration: registration({ company: ` ${COMPANY} ` }),
  });
  assert.equal(matched.status, "degraded");
  assert.equal(matched.company, COMPANY);

  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({ company: "虚构测试主体乙" }),
      }),
    "COMPANY_MISMATCH",
  );
});

test("非法来源类型被拒绝", () => {
  for (const source of ["虚构来源", [], 42, true]) {
    assertInputError(
      () => evaluateEnterpriseInfo({ company: COMPANY, registration: source }),
      "INVALID_SOURCE_TYPE",
    );
  }
  assertInputError(
    () => evaluateEnterpriseInfo({ company: COMPANY, annual_reports: "x" }),
    "INVALID_SOURCE_TYPE",
  );
});

test("非法 company 类型被拒绝", () => {
  for (const company of [42, true, [], {}]) {
    assertInputError(
      () => evaluateEnterpriseInfo({ company }),
      "INVALID_COMPANY",
    );
  }
});

test("非法状态被拒绝", () => {
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({ status: "success" }),
      }),
    "INVALID_SOURCE_STATUS",
  );
});

test("ok 状态不能使用空对象或其他错误 data 形状", () => {
  for (const input of [
    {
      company: COMPANY,
      registration: registration({ data: {} }),
    },
    {
      company: COMPANY,
      registration: registration({ data: [] }),
    },
    {
      company: COMPANY,
      annual_reports: annualReports({ data: {} }),
    },
    {
      company: COMPANY,
      annual_reports: annualReports({ data: [] }),
    },
    {
      company: COMPANY,
      annual_reports: annualReports({ data: [{}] }),
    },
    {
      company: COMPANY,
      annual_reports: annualReports({ data: [null] }),
    },
  ]) {
    assertInputError(
      () => evaluateEnterpriseInfo(input),
      "INVALID_SOURCE_DATA",
    );
  }
});

test("工商登记 data 只接受明确的工商字段且值必须为非空字符串", () => {
  const invalidData = [
    { foo: "bar" },
    { registration_no: null },
    { registration_no: "" },
    { registration_no: "   " },
    { registration_no: 123 },
    { registration_no: true },
    { status: "存续" },
    { legal_name: COMPANY, address: {} },
  ];
  for (const data of invalidData) {
    assertInputError(
      () =>
        evaluateEnterpriseInfo({
          company: COMPANY,
          registration: registration({ data }),
        }),
      "INVALID_SOURCE_DATA",
    );
  }

  const validData = {
    legal_name: ` ${COMPANY} `,
    registration_no: "虚构登记号甲",
    registration_status: "虚构存续",
    credit_code: "虚构统一社会信用代码甲",
    legal_rep: "虚构法定代表人甲",
    registered_capital: "虚构注册资本甲",
    established_date: "2020-01-01",
    address: "虚构地址甲",
  };
  const valid = evaluateEnterpriseInfo({
    company: COMPANY,
    registration: registration({ data: validData }),
  });

  assert.equal(valid.status, "degraded");
  assert.equal(valid.sources.registration.status, "ok");
  assert.deepEqual(valid.sources.registration.data, validData);
  assert.match(
    valid.summary.join(" "),
    /工商登记：已提供、格式校验通过的输入字段共 8 项/,
  );
  assert.match(valid.summary.join(" "), /未独立核验真实性/);
});

test("工商登记 data.legal_name 与请求主体不一致时拒绝", () => {
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({
          data: {
            legal_name: "虚构测试主体乙",
            registration_no: "虚构登记号乙",
          },
        }),
      }),
    "LEGAL_NAME_MISMATCH",
  );
});

test("年报记录只接受整数 year 1900..2100 及可选非空字符串 note/source", () => {
  const invalidRecords = [
    [{ year: 1899 }],
    [{ year: 2101 }],
    [{ year: "2025" }],
    [{ year: 2025.5 }],
    [{ year: null }],
    [{ note: "缺少年份" }],
    [{ year: 2025, employees: 3 }],
    [{ year: 2025, note: "" }],
    [{ year: 2025, source: "   " }],
    [{ year: 2025, note: 123 }],
    [{ year: 2025, extra: "无关字段" }],
  ];
  for (const data of invalidRecords) {
    assertInputError(
      () =>
        evaluateEnterpriseInfo({
          company: COMPANY,
          annual_reports: annualReports({ data }),
        }),
      "INVALID_SOURCE_DATA",
    );
  }

  const validData = [
    { year: 1900 },
    { year: 2100, note: "虚构边界年报", source: "虚构本地来源" },
  ];
  const valid = evaluateEnterpriseInfo({
    company: COMPANY,
    annual_reports: annualReports({ data: validData }),
  });

  assert.equal(valid.status, "degraded");
  assert.equal(valid.sources.annual_reports.status, "ok");
  assert.deepEqual(valid.sources.annual_reports.data, validData);
  assert.match(
    valid.summary.join(" "),
    /年报：已提供、格式校验通过的年报记录共 2 条/,
  );
});

test("empty 与 error 的 data 形状受到限制", () => {
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({
          status: "empty",
          data: { registration_no: "不应存在" },
        }),
      }),
    "INVALID_SOURCE_DATA",
  );
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        annual_reports: annualReports({ status: "empty", data: [{}] }),
      }),
    "INVALID_SOURCE_DATA",
  );
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({ status: "error", data: {} }),
      }),
    "INVALID_SOURCE_DATA",
  );
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        annual_reports: annualReports({ status: "error", data: [] }),
      }),
    "INVALID_SOURCE_DATA",
  );
});

test("来源缺字段、未知字段及未知顶层字段被拒绝", () => {
  const missingStatus = registration();
  delete missingStatus.status;
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: missingStatus,
      }),
    "SOURCE_FIELD_MISSING",
  );

  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({ note: "不在契约内" }),
      }),
    "SOURCE_FIELD_UNKNOWN",
  );

  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        fixed_company: "固定公司名",
      }),
    "UNKNOWN_INPUT_FIELD",
  );
});

test("来源 company 与可选元数据字段类型受到校验", () => {
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({ company: 123 }),
      }),
    "INVALID_SOURCE_COMPANY",
  );
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({ company: "   " }),
      }),
    "INVALID_SOURCE_COMPANY",
  );
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({ source: 123 }),
      }),
    "INVALID_SOURCE_METADATA",
  );
  assertInputError(
    () =>
      evaluateEnterpriseInfo({
        company: COMPANY,
        registration: registration({ queried_at: "   " }),
      }),
    "INVALID_SOURCE_METADATA",
  );
});

test("摘要函数只描述来源状态，不生成风险结论", () => {
  const summary = buildDeterministicSummary({
    registration: {
      company: COMPANY,
      status: "ok",
      data: { registration_no: "虚构登记号甲" },
    },
    annual_reports: {
      company: COMPANY,
      status: "empty",
      data: null,
    },
  });
  const text = summary.join(" ");

  assert.match(
    text,
    /工商登记：已提供、格式校验通过的输入字段共 1 项/,
  );
  assert.match(text, /未独立核验真实性/);
  assert.match(text, /年报：来源返回空记录/);
  assert.match(text, /经营异常：未获取/);
  assert.match(text, /纳税信用：未获取/);
  assert.doesNotMatch(text, /确认.{0,4}无风险|风险较低|经营正常/);
});

test("所有成功、降级及错误结果均保留声明与用途边界", () => {
  const results = [
    evaluateEnterpriseInfo({ company: "" }),
    evaluateEnterpriseInfo({ company: COMPANY }),
    evaluateEnterpriseInfo({
      company: COMPANY,
      registration: registration(),
      annual_reports: annualReports(),
    }),
    evaluateEnterpriseInfo({
      company: COMPANY,
      registration: registration({ status: "empty", data: {} }),
      annual_reports: annualReports({ status: "error", data: null }),
    }),
    createErrorResult("INVALID_SOURCE_DATA"),
    createErrorResult("UNKNOWN_CODE"),
  ];

  for (const result of results) {
    assert.equal(result.disclaimer, DISCLAIMER);
    assert.equal(result.purpose_boundary, PURPOSE_BOUNDARY);
  }
});

test("CLI 成功路径输出单个 JSON 且退出码为 0", () => {
  const result = runCli(
    JSON.stringify({
      company: COMPANY,
      registration: registration(),
      annual_reports: annualReports(),
    }),
  );

  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, "ok");
  assert.equal(output.company, COMPANY);
  assert.equal(output.disclaimer, DISCLAIMER);
  assert.equal(result.stdout.trim().startsWith("{"), true);
  assert.equal(result.stdout.trim().endsWith("}"), true);
});

test("CLI 空主体输出 not_identified 且退出码为 0", () => {
  const result = runCli('{"company":""}');

  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, "not_identified");
  assert.equal(output.disclaimer, DISCLAIMER);
});

test("CLI 未配置来源输出 not_configured 且退出码为 0", () => {
  const result = runCli(JSON.stringify({ company: COMPANY }));

  assert.equal(result.status, 0);
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, "not_configured");
  assert.equal(output.sources.annual_reports.status, "not_configured");
});

test("CLI 无效 JSON 返回安全错误码、非零退出码且不回显输入", () => {
  const marker = "虚构敏感输入不应回显";
  const result = runCli(`{"company":"${marker}"`);

  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, "error");
  assert.equal(output.error.code, "INVALID_JSON");
  assert.equal(output.disclaimer, DISCLAIMER);
  assert.equal(output.purpose_boundary, PURPOSE_BOUNDARY);
  assert.equal(result.stdout.includes(marker), false);
  assert.equal(result.stdout.includes("SyntaxError"), false);
  assert.equal(result.stdout.includes("    at "), false);
});

test("CLI 主体错配返回非零退出码且错误信息不含输入主体", () => {
  const otherCompany = "虚构测试主体乙";
  const result = runCli(
    JSON.stringify({
      company: COMPANY,
      registration: registration({ company: otherCompany }),
    }),
  );

  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, "error");
  assert.equal(output.error.code, "COMPANY_MISMATCH");
  assert.equal(result.stdout.includes(otherCompany), false);
  assert.equal(result.stdout.includes(COMPANY), false);
});

test("CLI data.legal_name 错配返回非零安全错误且不回显输入", () => {
  const otherCompany = "虚构测试主体乙";
  const result = runCli(
    JSON.stringify({
      company: COMPANY,
      registration: registration({
        data: { legal_name: otherCompany, registration_no: "虚构登记号乙" },
      }),
    }),
  );

  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, "error");
  assert.equal(output.error.code, "LEGAL_NAME_MISMATCH");
  assert.equal(output.disclaimer, DISCLAIMER);
  assert.equal(output.purpose_boundary, PURPOSE_BOUNDARY);
  assert.equal(result.stdout.includes(otherCompany), false);
  assert.equal(result.stdout.includes(COMPANY), false);
});

test("CLI 非法来源 data 字段返回安全错误且不回显原输入", () => {
  const marker = "虚构未知字段值不应回显";
  const result = runCli(
    JSON.stringify({
      company: COMPANY,
      registration: registration({ data: { [marker]: marker } }),
    }),
  );

  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, "error");
  assert.equal(output.error.code, "INVALID_SOURCE_DATA");
  assert.equal(output.disclaimer, DISCLAIMER);
  assert.equal(output.purpose_boundary, PURPOSE_BOUNDARY);
  assert.equal(result.stdout.includes(marker), false);
  assert.equal(result.stdout.includes(COMPANY), false);
});

test("CLI --help 成功且包含用法和不联网边界", () => {
  const result = runCli(undefined, ["--help"]);

  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /contract-review-local/);
  assert.match(result.stdout, /node tools\/contract_review_local\.mjs/);
  assert.match(result.stdout, /不联网/);
  assert.match(result.stdout, new RegExp(DISCLAIMER));
});

test("CLI 未知参数返回非零安全错误", () => {
  const result = runCli(undefined, ["--unknown"]);

  assert.equal(result.status, 1);
  const output = JSON.parse(result.stdout);
  assert.equal(output.error.code, "INVALID_ARGUMENT");
  assert.equal(output.disclaimer, DISCLAIMER);
});
