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
import { runInNewContext } from "node:vm";

import contractReviewResult from "../../运行文件/tools/contract_review_result.cjs";

const {
  SCHEMA_VERSION,
  STANDARD_DISCLAIMER,
  normalizeContractReview,
  renderMarkdown,
  createErrorEnvelope,
} = contractReviewResult;

const CJS_PATH = fileURLToPath(
  new URL("../../运行文件/tools/contract_review_result.cjs", import.meta.url),
);
const SCHEMA_PATH = fileURLToPath(
  new URL("../../运行文件/tools/contract_review_result.schema.json", import.meta.url),
);
const CLI_PATH = fileURLToPath(
  new URL("../../运行文件/tools/normalize_contract_review.mjs", import.meta.url),
);
const HTML_PATH = fileURLToPath(
  new URL("../../运行文件/demo/合同审查工作台.html", import.meta.url),
);

const CONTRACT_TEXT = "虚构合同\n第一条 虚构付款条款\n第二条 虚构验收条款\n";
const WARNING_PATTERN = /^[A-Z][A-Z0-9_]*$/;

function issue(overrides = {}) {
  return {
    id: "ISSUE-01",
    severity: "high",
    title: "虚构付款风险",
    category: "payment",
    clause_ref: "第一条",
    quote: "虚构付款条款",
    analysis: "虚构分析",
    suggestion: "虚构建议",
    confidence: 0.9,
    needs_human_review: false,
    ...overrides,
  };
}

function payload(overrides = {}) {
  return {
    issues: [issue()],
    old_law: [],
    summary: { one_liner: "虚构摘要" },
    counterparty: null,
    ...overrides,
  };
}

function completeEmpty(overrides = {}) {
  return {
    issues: [],
    old_law: [],
    summary: { one_liner: "本次初审未发现可明确判断的问题" },
    counterparty: null,
    ...overrides,
  };
}

function runCli(input, args = []) {
  const tempDirectory = mkdtempSync(
    join(tmpdir(), "contract-review-result-test-"),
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

function extractEmbeddedSource() {
  const html = readFileSync(HTML_PATH, "utf8");
  const startMarker = "/* CONTRACT_REVIEW_RESULT_START */";
  const endMarker = "/* CONTRACT_REVIEW_RESULT_END */";
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker);
  assert.ok(start >= 0, "Demo 缺少 CONTRACT_REVIEW_RESULT_START");
  assert.ok(end > start, "Demo 缺少 CONTRACT_REVIEW_RESULT_END");
  return html
    .slice(start + startMarker.length, end)
    .replace(/\r\n/g, "\n")
    .replace(/^\n/, "")
    .replace(/\n$/, "");
}

function createFakeElement(selector) {
  return {
    selector,
    textContent: "",
    innerHTML: "",
    className: "",
    hidden: false,
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() {
        return false;
      },
    },
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
    remove() {},
    scrollIntoView() {},
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    closest() {
      return null;
    },
  };
}

function loadDemoApi() {
  const html = readFileSync(HTML_PATH, "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (match) => match[1],
  );
  assert.ok(scripts.length >= 2, "Demo 需要独立的结果模块与主脚本区块");
  const mainScript = scripts[scripts.length - 1];
  const marker = 'document.addEventListener("DOMContentLoaded", init);';
  assert.ok(mainScript.includes(marker), "Demo 主脚本初始化入口缺失");
  const instrumented = mainScript.replace(
    marker,
    "globalThis.__demoTest = { sampleResult, analyzeText, adaptNormalized, safeNormalize, highlightBody, renderResult, addHistory, renderHistory, SAMPLE };",
  );
  const elements = Object.create(null);
  const document = {
    addEventListener() {},
    querySelector(selector) {
      if (!elements[selector]) elements[selector] = createFakeElement(selector);
      return elements[selector];
    },
    querySelectorAll() {
      return [];
    },
    getElementById(id) {
      return this.querySelector(`#${id}`);
    },
    createElement() {
      return createFakeElement("created");
    },
    body: { appendChild() {}, style: {} },
  };
  const sandbox = { console, document };
  sandbox.window = sandbox;
  runInNewContext(extractEmbeddedSource(), sandbox, {
    filename: "contract-review-result.demo.cjs",
  });
  runInNewContext(instrumented, sandbox, {
    filename: "contract-review-workbench.demo.js",
  });
  assert.ok(sandbox.__demoTest, "Demo 测试钩子未初始化");
  return { ...sandbox.__demoTest, elements };
}

test("规范 envelope：外层固定结构、内外 meta 一致、标准声明", () => {
  const out = normalizeContractReview(
    {
      ...payload(),
      contract: { title: "虚构合同", party_a: "虚构甲方" },
      meta: { mode: "api", model: "虚构模型" },
    },
    CONTRACT_TEXT,
    { mode: "api" },
  );

  assert.deepEqual(Object.keys(out).sort(), [
    "markdown",
    "meta",
    "result_json",
    "url",
  ]);
  assert.equal(out.meta, out.result_json.meta);
  assert.equal(out.meta.schema_version, SCHEMA_VERSION);
  assert.equal(out.meta.partial, false);
  assert.equal(out.meta.model, "虚构模型");
  assert.equal(out.meta.workflow, undefined);
  assert.equal(out.meta.duration_ms, undefined);
  assert.equal(out.result_json.disclaimer, STANDARD_DISCLAIMER);
  assert.equal(out.result_json.issues.length, 1);
  assert.equal(out.result_json.issues[0].quote_verified, true);
  assert.equal(
    out.result_json.issues[0].quote_start,
    CONTRACT_TEXT.indexOf("虚构付款条款"),
  );
  assert.equal(
    out.result_json.issues[0].quote_end,
    CONTRACT_TEXT.indexOf("虚构付款条款") + "虚构付款条款".length,
  );
  assert.deepEqual(out.result_json.summary.counts, {
    high: 1,
    medium: 0,
    low: 0,
    total: 1,
  });
  assert.equal(out.result_json.summary.risk_level, "high");
  assert.equal(out.url, "");
  assert.ok(out.markdown.includes(STANDARD_DISCLAIMER));
});

test("支持旧 result、外层 result_json、裸对象和 JSON 字符串", () => {
  const oldResult = normalizeContractReview({ result: payload() }, CONTRACT_TEXT);
  assert.equal(oldResult.result_json.issues.length, 1);
  assert.equal(oldResult.meta.partial, false);

  const outer = normalizeContractReview(
    { result_json: payload(), url: "https://example.com/report" },
    CONTRACT_TEXT,
  );
  assert.equal(outer.result_json.issues.length, 1);
  assert.equal(outer.url, "https://example.com/report");

  const bare = normalizeContractReview(payload(), CONTRACT_TEXT);
  assert.equal(bare.result_json.issues.length, 1);
  assert.equal(bare.meta.partial, false);

  const text = normalizeContractReview(JSON.stringify(payload()), CONTRACT_TEXT);
  assert.equal(text.result_json.issues.length, 1);
  assert.equal(text.result_json.issues[0].quote_verified, true);
});

test("传统 output 原文与仅有 summary 的对象安全降级，不当作完整结果", () => {
  const raw = normalizeContractReview(
    { output: "## 原始输出\n上游称未发现问题" },
    CONTRACT_TEXT,
  );
  assert.equal(raw.result_json.issues.length, 0);
  assert.equal(raw.result_json.summary.risk_level, "unknown");
  assert.equal(raw.meta.partial, true);
  assert.match(raw.result_json.raw_text, /原始输出/);
  assert.ok(raw.markdown.includes(STANDARD_DISCLAIMER));
  assert.doesNotMatch(raw.markdown, /低风险/);

  const onlySummary = normalizeContractReview(
    { summary: { risk_level: "low", one_liner: "没有风险" } },
    CONTRACT_TEXT,
  );
  assert.equal(onlySummary.result_json.summary.risk_level, "unknown");
  assert.equal(onlySummary.meta.partial, true);
  assert.equal(onlySummary.result_json.issues.length, 0);
});

test("缺字段、null、非法数组元素和错误类型不抛未捕获异常", () => {
  const cases = [
    [null, ""],
    [42, ""],
    [true, ""],
    [[], ""],
    [{ issues: "x", summary: {} }, CONTRACT_TEXT],
    [
      {
        issues: [null, "x", 42, [], issue()],
        old_law: {},
        summary: null,
        counterparty: "x",
      },
      CONTRACT_TEXT,
    ],
    [
      {
        issues: [{ ...issue(), confidence: Number.NaN }],
        old_law: [],
        summary: {},
      },
      CONTRACT_TEXT,
    ],
    [
      {
        issues: [{ ...issue(), confidence: "0.9" }],
        old_law: [],
        summary: {},
      },
      CONTRACT_TEXT,
    ],
    [
      {
        issues: [
          {
            ...issue(),
            quote: 123,
            severity: "critical",
            needs_human_review: "true",
          },
        ],
        old_law: [],
        summary: {},
      },
      CONTRACT_TEXT,
    ],
    [{ issues: [{}], old_law: [], summary: {} }, CONTRACT_TEXT],
  ];

  for (const [input, contractText] of cases) {
    let out;
    assert.doesNotThrow(() => {
      out = normalizeContractReview(input, contractText);
    });
    assert.ok(Array.isArray(out.result_json.issues));
    assert.ok(Array.isArray(out.result_json.old_law));
    assert.ok(out.result_json.meta.warnings.every((code) => WARNING_PATTERN.test(code)));
    assert.notEqual(out.result_json.summary.risk_level, "low");
    for (const item of out.result_json.issues) {
      assert.equal(typeof item.id, "string");
      assert.ok(Number.isFinite(item.confidence));
      assert.ok(item.confidence >= 0 && item.confidence <= 1);
      assert.equal(typeof item.quote_verified, "boolean");
      assert.equal(typeof item.needs_human_review, "boolean");
    }
  }
});

test("空输入、空对象与完整空 issues 的风险分级", () => {
  const empty = normalizeContractReview({}, "");
  assert.equal(empty.result_json.summary.risk_level, "unknown");
  assert.equal(empty.meta.partial, true);
  assert.ok(empty.result_json.meta.warnings.includes("EMPTY_INPUT"));
  assert.equal(empty.result_json.raw_text, undefined);

  const complete = normalizeContractReview(completeEmpty(), CONTRACT_TEXT);
  assert.equal(complete.result_json.summary.risk_level, "low");
  assert.equal(complete.meta.partial, false);
  assert.deepEqual(complete.result_json.summary.counts, {
    high: 0,
    medium: 0,
    low: 0,
    total: 0,
  });
  assert.equal(complete.result_json.disclaimer, STANDARD_DISCLAIMER);

  const noText = normalizeContractReview(completeEmpty(), "");
  assert.equal(noText.result_json.summary.risk_level, "unknown");
  assert.equal(noText.meta.partial, true);
  assert.ok(noText.result_json.meta.warnings.includes("MISSING_CONTRACT_TEXT"));
});

test("引用命中、未命中、缺原文与 high 强制人工复核", () => {
  const hit = normalizeContractReview(payload(), CONTRACT_TEXT);
  assert.equal(hit.result_json.issues[0].quote_verified, true);
  assert.equal(hit.result_json.issues[0].needs_human_review, true);

  const miss = normalizeContractReview(
    {
      issues: [issue({ quote: "不存在的虚构引用", confidence: 0.99 })],
      old_law: [],
      summary: {},
    },
    CONTRACT_TEXT,
  );
  assert.equal(miss.result_json.issues[0].quote_verified, false);
  assert.ok(miss.result_json.issues[0].confidence <= 0.49);
  assert.equal(miss.result_json.issues[0].needs_human_review, true);
  assert.equal(miss.meta.partial, true);
  assert.match(miss.markdown, /引用待核验/);

  const spaced = normalizeContractReview(
    {
      issues: [issue({ quote: " 虚构付款条款 " })],
      old_law: [],
      summary: {},
    },
    CONTRACT_TEXT,
  );
  assert.equal(spaced.result_json.issues[0].quote_verified, false);

  const missingText = normalizeContractReview(
    { issues: [issue()], old_law: [], summary: {} },
    "",
  );
  assert.equal(missingText.result_json.issues[0].quote_verified, false);
  assert.equal(missingText.result_json.summary.risk_level, "high");
  assert.ok(
    missingText.result_json.meta.warnings.includes("MISSING_CONTRACT_TEXT"),
  );

  const high = normalizeContractReview(
    {
      issues: [issue({ severity: "high", needs_human_review: false })],
      old_law: [],
      summary: {},
    },
    CONTRACT_TEXT,
  );
  assert.equal(high.result_json.issues[0].needs_human_review, true);
  assert.ok(
    high.result_json.meta.warnings.includes("HIGH_FORCED_HUMAN_REVIEW"),
  );
});

test("置信度只接受有限 0..1 数字，越界或字符串安全降级", () => {
  const values = [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    -0.1,
    1.1,
    "0.9",
    null,
    undefined,
  ];
  for (const value of values) {
    const out = normalizeContractReview(
      {
        issues: [issue({ confidence: value })],
        old_law: [],
        summary: {},
      },
      CONTRACT_TEXT,
    );
    const normalizedIssue = out.result_json.issues[0];
    assert.equal(Number.isFinite(normalizedIssue.confidence), true);
    assert.ok(normalizedIssue.confidence >= 0 && normalizedIssue.confidence <= 1);
    assert.equal(normalizedIssue.needs_human_review, true);
    if (value === undefined) {
      assert.ok(out.result_json.meta.warnings.includes("MISSING_CONFIDENCE"));
    } else {
      assert.ok(out.result_json.meta.warnings.includes("INVALID_CONFIDENCE"));
    }
  }
});

test("伪统计与输入 risk_level 不掩盖实际 high", () => {
  const out = normalizeContractReview(
    {
      issues: [issue()],
      old_law: [],
      summary: {
        risk_level: "low",
        one_liner: "低风险",
        counts: { high: 0, medium: 0, low: 0, total: 0 },
      },
    },
    CONTRACT_TEXT,
  );
  assert.equal(out.result_json.summary.risk_level, "high");
  assert.deepEqual(out.result_json.summary.counts, {
    high: 1,
    medium: 0,
    low: 0,
    total: 1,
  });
  assert.ok(out.result_json.meta.warnings.includes("FAKE_STATS_IGNORED"));
  assert.ok(out.result_json.meta.warnings.includes("SUMMARY_RISK_RECOMPUTED"));
  assert.notEqual(out.result_json.summary.one_liner, "低风险");
  assert.doesNotMatch(out.result_json.summary.one_liner, /^低风险/);
});

test("重复 id 去重，避免 DOM 冲突", () => {
  const out = normalizeContractReview(
    {
      issues: [
        issue({ id: "DUP" }),
        issue({
          id: "DUP",
          title: "虚构验收风险",
          quote: "虚构验收条款",
          clause_ref: "第二条",
        }),
      ],
      old_law: [],
      summary: {},
    },
    CONTRACT_TEXT,
  );
  const ids = out.result_json.issues.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(out.result_json.meta.warnings.includes("DUPLICATE_ID"));
});

test("恶意 disclaimer 与不安全 URL 被替换/丢弃，原文报告仍追加标准声明", () => {
  const malicious = normalizeContractReview(
    {
      issues: [issue()],
      old_law: [],
      summary: {},
      disclaimer: "本结果仅供参考，不构成法律意见。",
      url: "javascript:alert(1)",
    },
    CONTRACT_TEXT,
  );
  assert.equal(malicious.result_json.disclaimer, STANDARD_DISCLAIMER);
  assert.equal(malicious.url, "");
  assert.ok(malicious.result_json.meta.warnings.includes("INVALID_URL"));
  assert.doesNotMatch(malicious.markdown, /本结果仅供参考/);

  const safe = normalizeContractReview(
    {
      ...completeEmpty(),
      url: "https://example.com/report",
    },
    CONTRACT_TEXT,
  );
  assert.equal(safe.url, "https://example.com/report");

  for (const url of [
    "data:text/html,<script>alert(1)</script>",
    "file:///C:/secret.txt",
    "javascript:alert(1)",
    "https://user:pass@example.com/report",
  ]) {
    const out = normalizeContractReview(
      { ...completeEmpty(), url },
      CONTRACT_TEXT,
    );
    assert.equal(out.url, "");
    assert.ok(out.result_json.meta.warnings.includes("INVALID_URL"));
  }

  const raw = normalizeContractReview(
    { output: "上游 Markdown 报告" },
    CONTRACT_TEXT,
  );
  assert.ok(raw.markdown.trim().endsWith(STANDARD_DISCLAIMER));
});

test("P0-1 企业未获取维度保持未获取，不转换成无记录", () => {
  const counterparty = {
    company: "虚构测试主体甲",
    status: "degraded",
    sources: {
      registration: {
        company: "虚构测试主体甲",
        status: "ok",
        data: {
          legal_name: "虚构测试主体甲",
          registration_no: "虚构登记号甲",
        },
        source: "虚构本地来源",
        queried_at: "2026-11-08T00:00:00Z",
      },
      annual_reports: {
        company: "虚构测试主体甲",
        status: "empty",
        data: null,
      },
    },
    not_acquired: {
      abnormal: {
        status: "not_acquired",
        reason: "本次输入不包含经营异常来源；不得推断。",
      },
      tax_credit: {
        status: "not_acquired",
        reason: "本次输入不包含纳税信用来源；不得推断。",
      },
    },
    purpose_boundary: "仅用于合同初审辅助。",
  };

  const out = normalizeContractReview(
    { ...completeEmpty(), counterparty },
    CONTRACT_TEXT,
  );
  const cp = out.result_json.counterparty;
  assert.equal(cp.name, "虚构测试主体甲");
  assert.equal(cp.abnormal_status, "not_acquired");
  assert.equal(cp.tax_credit_status, "not_acquired");
  assert.deepEqual(cp.abnormal, []);
  assert.equal(cp.registration_data.registration_no, "虚构登记号甲");
  assert.ok(cp.sources.some((source) => source.name === "工商登记" && source.status === "ok"));
  assert.ok(cp.sources.some((source) => source.name === "年报" && source.status === "empty"));
  assert.equal(cp.not_acquired.abnormal.status, "not_acquired");
  assert.match(out.markdown, /经营异常：未获取/);
  assert.match(out.markdown, /纳税信用：未获取/);
  assert.doesNotMatch(out.markdown, /未查询到经营异常记录/);
  assert.doesNotMatch(out.markdown, /未查询到纳税信用记录/);
});

test("Schema 明确 issue、summary、counterparty 与 meta 的关键约束", () => {
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
  assert.equal(schema.type, "object");
  assert.deepEqual(schema.required, ["result_json", "markdown", "url", "meta"]);
  for (const key of [
    "id",
    "severity",
    "title",
    "category",
    "clause_ref",
    "quote",
    "analysis",
    "suggestion",
    "confidence",
    "quote_verified",
    "needs_human_review",
  ]) {
    assert.ok(schema.$defs.issue.required.includes(key), `issue 缺少 ${key}`);
  }
  assert.deepEqual(schema.$defs.issue.properties.severity.enum, [
    "high",
    "medium",
    "low",
  ]);
  assert.equal(schema.$defs.issue.properties.confidence.minimum, 0);
  assert.equal(schema.$defs.issue.properties.confidence.maximum, 1);
  assert.deepEqual(schema.$defs.summary.properties.risk_level.enum, [
    "high",
    "medium",
    "low",
    "unknown",
  ]);
  assert.ok(schema.$defs.counterparty.required.includes("not_acquired"));
  assert.ok(schema.$defs.counterparty.properties.sources);
  assert.equal(
    schema.$defs.meta.properties.schema_version.const,
    SCHEMA_VERSION,
  );
  assert.equal(schema.properties.url.pattern.includes("https?"), true);
});

test("Demo 内嵌源码与 CJS 源文件一致（仅统一换行与容器换行）", () => {
  const embedded = extractEmbeddedSource();
  const source = readFileSync(CJS_PATH, "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/^\n/, "")
    .replace(/\n$/, "");
  assert.equal(embedded, source);
});

test("Demo 内嵌逻辑与 Node 模块输出一致", () => {
  const embedded = extractEmbeddedSource();
  const sandbox = {};
  runInNewContext(embedded, sandbox, {
    filename: "contract-review-result.embedded.cjs",
  });
  const embeddedApi = sandbox.ContractReviewResult;
  assert.ok(embeddedApi);
  assert.equal(typeof embeddedApi.normalizeContractReview, "function");
  assert.equal(typeof embeddedApi.renderMarkdown, "function");

  const samples = [
    [payload(), CONTRACT_TEXT],
    [{ summary: { risk_level: "low", one_liner: "没有风险" } }, CONTRACT_TEXT],
    [{ output: "上游原始输出" }, CONTRACT_TEXT],
    [
      {
        ...completeEmpty(),
        counterparty: {
          company: "虚构公司",
          not_acquired: {
            abnormal: { status: "not_acquired", reason: "未获取" },
            tax_credit: { status: "not_acquired", reason: "未获取" },
          },
        },
      },
      CONTRACT_TEXT,
    ],
  ];
  for (const [input, contractText] of samples) {
    const embeddedOut = embeddedApi.normalizeContractReview(input, contractText);
    const sourceOut = normalizeContractReview(input, contractText);
    assert.equal(JSON.stringify(embeddedOut), JSON.stringify(sourceOut));
    assert.equal(embeddedOut.markdown, sourceOut.markdown);
  }
});

test("Demo 适配逻辑（VM 逻辑，非浏览器渲染）：样例、降级与规则模拟", () => {
  const demo = loadDemoApi();
  const sample = demo.sampleResult();

  assert.equal(sample.issues.length, 9);
  const counts = sample.issues.reduce((result, item) => {
    result[item.severity] = (result[item.severity] || 0) + 1;
    return result;
  }, {});
  assert.deepEqual(counts, { high: 4, medium: 4, low: 1 });
  assert.equal(sample.issues.filter((item) => item.quoteVerified).length, 9);
  for (const item of sample.issues) {
    assert.equal(sample.contractText.indexOf(item.quote), item.quoteStart);
    assert.equal(item.quoteStart + item.quote.length, item.quoteEnd);
  }
  assert.equal(sample.oldLaw.length, 1);
  assert.ok(sample.enterprise);
  assert.equal(sample.enterprise.abnormal.length, 1);
  assert.equal(sample.riskLevel, "high");
  assert.equal(sample.partial, false);
  assert.equal(sample.meta.model, undefined);
  assert.equal(sample.meta.workflow, undefined);
  assert.equal(sample.meta.duration_ms, undefined);
  assert.ok(sample.markdown.includes(STANDARD_DISCLAIMER));

  let marks = 0;
  let notes = 0;
  for (const clause of sample.clauses) {
    const hits = sample.issues.filter(
      (item) =>
        item.clauseRef === clause.no ||
        (item.quote && clause.body.includes(item.quote)),
    );
    const html = demo.highlightBody(clause.body, hits);
    marks += (html.match(/<mark /g) || []).length;
    notes += hits.length;
  }
  assert.equal(marks, 9);
  assert.equal(notes, 9);

  const unknownInput = demo.safeNormalize(
    { summary: { risk_level: "low", one_liner: "无风险" } },
    "虚构合同",
    { mode: "demo" },
  );
  const unknown = demo.adaptNormalized(unknownInput, {
    contractText: "虚构合同",
  });
  assert.equal(unknown.riskLevel, "unknown");
  assert.equal(unknown.partial, true);
  assert.ok(unknown.rawOutput);
  assert.ok(unknown.markdown.includes(STANDARD_DISCLAIMER));
  assert.doesNotMatch(unknown.markdown, /低风险/);

  const raw = demo.adaptNormalized(
    demo.safeNormalize({ output: "上游原文输出" }, "虚构合同", {
      mode: "demo",
    }),
    { contractText: "虚构合同" },
  );
  assert.ok(raw.rawOutput.includes("上游原文输出"));
  assert.equal(raw.riskLevel, "unknown");
  assert.ok(raw.markdown.includes(STANDARD_DISCLAIMER));

  const analyzed = demo.analyzeText(
    "虚构合同\n第一条 付款方式：合同签订后 5 个工作日内支付合同总金额的 50%。",
    { stance: "party_a", type: "purchase" },
  );
  assert.ok(Array.isArray(analyzed.issues));
  assert.ok(analyzed.markdown.includes(STANDARD_DISCLAIMER));
});

test("Demo 渲染逻辑（DOM stub，非浏览器）：印章、卡片、批注、报告与未获取维度", () => {
  const demo = loadDemoApi();
  const sample = demo.sampleResult();
  demo.renderResult(sample);

  assert.equal(demo.elements["#risk-level"].textContent, "高风险");
  assert.equal(
    (demo.elements["#panel-issues"].innerHTML.match(/<article class="issue /g) ||
      []).length,
    9,
  );
  assert.equal(
    (demo.elements["#panel-annotate"].innerHTML.match(/<mark /g) || []).length,
    9,
  );
  assert.equal(
    (demo.elements["#panel-annotate"].innerHTML.match(/class="note /g) || [])
      .length,
    9,
  );
  assert.equal(demo.elements["#result-warning"].hidden, true);
  assert.ok(
    demo.elements["#panel-report"].innerHTML.includes(STANDARD_DISCLAIMER),
  );
  assert.ok(demo.elements["#panel-enterprise"].innerHTML.includes("经营异常"));

  const unknownInput = demo.safeNormalize(
    { summary: { risk_level: "low", one_liner: "无风险" } },
    "虚构合同",
    { mode: "demo" },
  );
  const unknown = demo.adaptNormalized(unknownInput, {
    contractText: "虚构合同",
  });
  demo.renderResult(unknown);
  assert.equal(demo.elements["#risk-level"].textContent, "待核验");
  assert.match(demo.elements["#summary-count"].textContent, /问题清单待核验/);
  assert.equal(demo.elements["#result-warning"].hidden, false);
  assert.match(demo.elements["#result-warning"].innerHTML, /原文降级/);
  assert.match(demo.elements["#panel-report"].innerHTML, /原文降级/);
  assert.doesNotMatch(
    demo.elements["#panel-issues"].innerHTML,
    /未发现可明确判断的问题/,
  );
  demo.addHistory(unknown);
  demo.renderHistory();
  assert.match(demo.elements["#history-list"].innerHTML, /待核验/);

  const unverified = demo.adaptNormalized(
    demo.safeNormalize(
      {
        issues: [
          {
            id: "UNVERIFIED",
            severity: "medium",
            title: "未核验引用",
            category: "other",
            clause_ref: "第一条",
            quote: "不存在的引用",
            analysis: "虚构分析",
            suggestion: "虚构建议",
            confidence: 0.9,
            needs_human_review: false,
          },
        ],
        old_law: [],
        summary: {},
      },
      "虚构合同\n第一条 虚构条款",
      { mode: "demo" },
    ),
    { contractText: "虚构合同\n第一条 虚构条款" },
  );
  demo.renderResult(unverified);
  assert.equal(demo.elements["#risk-level"].textContent, "待核验");
  assert.match(demo.elements["#panel-issues"].innerHTML, /引用待核验/);
  assert.match(demo.elements["#panel-issues"].innerHTML, /建议人工复核/);
  assert.match(demo.elements["#panel-annotate"].innerHTML, /引用待核验/);
  assert.match(demo.elements["#panel-annotate"].innerHTML, /需人工复核/);
  assert.match(demo.elements["#panel-report"].innerHTML, /引用待核验/);
  assert.match(demo.elements["#panel-report"].innerHTML, /人工复核：需要/);

  const counterparty = {
    company: "虚构测试主体甲",
    sources: {
      registration: {
        company: "虚构测试主体甲",
        status: "ok",
        data: { legal_name: "虚构测试主体甲", registration_no: "虚构登记号甲" },
      },
      annual_reports: {
        company: "虚构测试主体甲",
        status: "empty",
        data: null,
      },
    },
    not_acquired: {
      abnormal: { status: "not_acquired", reason: "未提供经营异常来源" },
      tax_credit: { status: "not_acquired", reason: "未提供纳税信用来源" },
    },
  };
  const p01 = demo.adaptNormalized(
    demo.safeNormalize(
      {
        issues: [],
        old_law: [],
        summary: { one_liner: "完整空结果" },
        counterparty,
      },
      "虚构合同",
      { mode: "demo" },
    ),
    { contractText: "虚构合同" },
  );
  demo.renderResult(p01);
  assert.match(demo.elements["#panel-enterprise"].innerHTML, /经营异常 · 未获取/);
  assert.match(demo.elements["#panel-enterprise"].innerHTML, /纳税信用/);
  assert.match(demo.elements["#panel-enterprise"].innerHTML, /未获取/);
  assert.doesNotMatch(
    demo.elements["#panel-enterprise"].innerHTML,
    /未查询到经营异常记录/,
  );
  assert.match(demo.elements["#panel-report"].innerHTML, /经营异常：未获取/);
});

test("CLI 成功：输出外层契约，退出码 0", () => {
  const result = runCli(
    JSON.stringify({
      payload: payload(),
      contract_text: CONTRACT_TEXT,
    }),
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  const output = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(output).sort(), [
    "markdown",
    "meta",
    "result_json",
    "url",
  ]);
  assert.deepEqual(output.meta, output.result_json.meta);
  assert.equal(output.result_json.issues[0].quote_verified, true);
  assert.equal(output.result_json.disclaimer, STANDARD_DISCLAIMER);
});

test("CLI 有效 JSON 但结构异常：降级 envelope 且退出码 0", () => {
  const result = runCli(
    '{"payload":{"issues":{},"summary":{}},"contract_text":"虚构合同"}',
  );
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  const output = JSON.parse(result.stdout);
  assert.equal(output.result_json.summary.risk_level, "unknown");
  assert.equal(output.meta.partial, true);
  assert.equal(output.result_json.disclaimer, STANDARD_DISCLAIMER);
});

test("CLI 非法 JSON：安全错误、非零退出且不回显原始输入", () => {
  const marker = "虚构敏感输入不应回显";
  const result = runCli(`{"payload":"${marker}"`);

  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  const output = JSON.parse(result.stdout);
  assert.equal(output.result_json.error.code, "INVALID_JSON");
  assert.equal(output.result_json.disclaimer, STANDARD_DISCLAIMER);
  assert.equal(output.meta.partial, true);
  assert.equal(result.stdout.includes(marker), false);
  assert.equal(result.stdout.includes("SyntaxError"), false);
  assert.equal(result.stdout.includes("    at "), false);
});

test("CLI 非法参数与非法 contract_text 类型：安全错误且非零退出", () => {
  const invalidType = runCli(
    JSON.stringify({ payload: {}, contract_text: 42 }),
  );
  assert.equal(invalidType.status, 1);
  const invalidTypeOutput = JSON.parse(invalidType.stdout);
  assert.equal(invalidTypeOutput.result_json.error.code, "INVALID_INPUT");
  assert.equal(invalidTypeOutput.result_json.disclaimer, STANDARD_DISCLAIMER);

  const unknownArg = runCli(undefined, ["--unknown"]);
  assert.equal(unknownArg.status, 1);
  const unknownArgOutput = JSON.parse(unknownArg.stdout);
  assert.equal(unknownArgOutput.result_json.error.code, "INVALID_ARGUMENT");
  assert.equal(unknownArgOutput.result_json.disclaimer, STANDARD_DISCLAIMER);
});

test("CLI --help 说明输入、退出码与不联网边界", () => {
  const result = runCli(undefined, ["--help"]);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /normalize-contract-review/);
  assert.match(result.stdout, /--help/);
  assert.match(result.stdout, /contract_review_result\.schema\.json/);
  assert.match(result.stdout, /不联网/);
  assert.match(result.stdout, new RegExp(STANDARD_DISCLAIMER.split("。")[0]));
});

test("renderMarkdown 对异常输入安全降级并保留标准声明", () => {
  assert.doesNotThrow(() => renderMarkdown(null));
  const markdown = renderMarkdown(null);
  assert.ok(markdown.includes(STANDARD_DISCLAIMER));
  assert.doesNotMatch(markdown, /低风险/);

  const errorEnvelope = createErrorEnvelope("INVALID_JSON");
  assert.equal(errorEnvelope.result_json.disclaimer, STANDARD_DISCLAIMER);
  assert.deepEqual(errorEnvelope.meta, errorEnvelope.result_json.meta);
  assert.ok(errorEnvelope.markdown.includes(STANDARD_DISCLAIMER));
});
