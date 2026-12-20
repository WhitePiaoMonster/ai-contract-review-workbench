import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  aggregateMetrics,
  evaluateContract,
  matchIssues,
  normalizeForMatch,
  quoteSimilarity,
} from "../../评测/metrics.mjs";

const PROJECT_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RUN_EVAL = fileURLToPath(new URL("../../评测/run_eval.mjs", import.meta.url));

const GOLD = [
  {
    id: "g1",
    severity: "high",
    category: "payment",
    title: "预付全款",
    quote: "甲方应在签约后 3 日内支付全部合同价款。",
  },
  {
    id: "g2",
    severity: "medium",
    category: "liability",
    title: "违约金过低",
    quote: "乙方逾期交货的，每日按合同总价 0.01% 支付违约金。",
  },
];

function predicted(issue, overrides = {}) {
  return {
    id: `p-${issue.id}`,
    severity: issue.severity,
    category: issue.category,
    title: issue.title,
    quote: issue.quote,
    ...overrides,
  };
}

test("引用相似度支持逐字、包含和轻微改写，并忽略空白与标点", () => {
  assert.equal(
    normalizeForMatch("甲方应在签约后 3 日内，支付全部合同价款。"),
    "甲方应在签约后3日内支付全部合同价款",
  );
  assert.equal(quoteSimilarity(GOLD[0].quote, GOLD[0].quote), 1);
  assert.equal(
    quoteSimilarity(GOLD[0].quote, "甲方应在签约后 3 日内支付全部合同价款"),
    1,
  );
  assert.ok(quoteSimilarity(GOLD[0].quote, "签约后3日内支付全部合同价款") >= 0.55);
  assert.ok(quoteSimilarity(GOLD[0].quote, "完全无关的引用内容") < 0.55);
  assert.equal(quoteSimilarity("", "任何内容"), 0);
});

test("问题匹配是一对一贪心匹配，并记录未命中和误报", () => {
  const predictions = [
    predicted(GOLD[0]),
    predicted(GOLD[0], { id: "p-dup" }),
    predicted(GOLD[1], { quote: "完全无关的引用内容" }),
  ];
  const result = matchIssues(GOLD, predictions);
  assert.equal(result.matchedPairs.length, 1);
  assert.deepEqual(result.unmatchedGoldIndexes, [1]);
  assert.equal(result.unmatchedPredictedIndexes.length, 2);
});

test("单合同完美预测：召回、精确、引用、高风险全部为 100%", () => {
  const contractText = `${GOLD[0].quote}\n${GOLD[1].quote}`;
  const result = evaluateContract({
    contractId: "T1",
    name: "测试合同",
    goldIssues: GOLD,
    predictedIssues: [predicted(GOLD[0]), predicted(GOLD[1])],
    contractText,
  });
  assert.equal(result.goldTotal, 2);
  assert.equal(result.predictedTotal, 2);
  assert.equal(result.matched, 2);
  assert.equal(result.recall, 1);
  assert.equal(result.precision, 1);
  assert.equal(result.f1, 1);
  assert.equal(result.highRecall, 1);
  assert.equal(result.citationAccuracy, 1);
  assert.equal(result.severityAgreement, 1);
  assert.equal(result.categoryAgreement, 1);
});

test("单合同部分命中：漏检、误报和未逐字引用均被统计", () => {
  const contractText = `${GOLD[0].quote}\n${GOLD[1].quote}`;
  const result = evaluateContract({
    contractId: "T2",
    name: "测试合同二",
    goldIssues: GOLD,
    predictedIssues: [
      predicted(GOLD[0]),
      {
        id: "p-false",
        severity: "low",
        category: "other",
        title: "误报",
        quote: "一段不存在于合同的引用。",
      },
    ],
    contractText,
  });
  assert.equal(result.matched, 1);
  assert.equal(result.missed, 1);
  assert.equal(result.falsePositives, 1);
  assert.equal(result.recall, 0.5);
  assert.equal(result.precision, 0.5);
  assert.equal(result.f1, 0.5);
  assert.equal(result.highRecall, 1);
  assert.equal(result.citedCount, 1);
  assert.equal(result.citationAccuracy, 0.5);
  assert.equal(result.severityAgreement, 1);
  assert.deepEqual(result.missedIssues.map((item) => item.id), ["g2"]);
  assert.equal(result.falsePositiveIssues[0].id, "p-false");
});

test("类别不一致但引用完全一致时可匹配，并计入类别一致率", () => {
  const contractText = GOLD[0].quote;
  const result = evaluateContract({
    contractId: "T3",
    goldIssues: [GOLD[0]],
    predictedIssues: [predicted(GOLD[0], { category: "other" })],
    contractText,
  });
  assert.equal(result.matched, 1);
  assert.equal(result.categoryAgreement, 0);
  assert.equal(result.recall, 1);
});

test("汇总指标按微平均计算，空预测不会除零", () => {
  const perfect = evaluateContract({
    contractId: "A",
    goldIssues: GOLD,
    predictedIssues: [predicted(GOLD[0]), predicted(GOLD[1])],
    contractText: `${GOLD[0].quote}\n${GOLD[1].quote}`,
  });
  const partial = evaluateContract({
    contractId: "B",
    goldIssues: GOLD,
    predictedIssues: [predicted(GOLD[0])],
    contractText: `${GOLD[0].quote}\n${GOLD[1].quote}`,
  });
  const total = aggregateMetrics([perfect, partial]);
  assert.equal(total.contractCount, 2);
  assert.equal(total.goldTotal, 4);
  assert.equal(total.predictedTotal, 3);
  assert.equal(total.matched, 3);
  assert.equal(total.recall, 0.75);
  assert.equal(total.precision, 1);
  assert.equal(total.highRecall, 1);

  const empty = evaluateContract({
    contractId: "C",
    goldIssues: GOLD,
    predictedIssues: [],
    contractText: GOLD[0].quote,
  });
  assert.equal(empty.recall, 0);
  assert.equal(empty.precision, 0);
  assert.equal(empty.f1, 0);
});

test("黄金集数据完整：23 个问题、引用逐字存在、类别与严重度合法", () => {
  const labelsUrl = new URL("../../评测/labels.json", import.meta.url);
  const labels = JSON.parse(fs.readFileSync(labelsUrl, "utf8"));
  const allowedSeverities = new Set(["high", "medium", "low"]);
  const allowedCategories = new Set([
    "payment",
    "liability",
    "ip",
    "acceptance",
    "termination",
    "confidentiality",
    "dispute",
    "invoice",
    "service",
    "other",
  ]);
  let total = 0;
  for (const contract of labels.contracts) {
    const fixturePath = new URL(`../../评测/${contract.file}`, import.meta.url);
    const text = fs.readFileSync(fixturePath, "utf8");
    assert.match(text, /虚构样例/);
    for (const issue of contract.issues) {
      total += 1;
      assert.ok(text.includes(issue.quote), `${contract.id}/${issue.id} 引用不在正文中`);
      assert.ok(allowedSeverities.has(issue.severity));
      assert.ok(allowedCategories.has(issue.category));
      assert.ok(issue.title && issue.rationale && issue.suggestion);
    }
  }
  assert.equal(labels.contracts.length, 6);
  assert.equal(total, 23);
});

test("评测命令行：mock 可运行并明确标注不是质量证据", () => {
  const result = spawnSync(process.execPath, [RUN_EVAL, "--mock", "--limit", "1"], {
    cwd: PROJECT_ROOT,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /MOCK 自检报告/);
  assert.match(result.stdout, /不是模型质量证据/);
  assert.match(result.stdout, /合同数：1/);
});

test("评测命令行：真实模式缺少密钥时明确退出且不调用模型", () => {
  const env = { ...process.env };
  delete env.DEEPSEEK_API_KEY;
  const result = spawnSync(process.execPath, [RUN_EVAL, "--real", "--limit", "1"], {
    cwd: PROJECT_ROOT,
    encoding: "utf8",
    env,
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /未配置 DEEPSEEK_API_KEY/);
  assert.match(result.stderr, /没有调用任何模型/);
});
