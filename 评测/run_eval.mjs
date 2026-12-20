#!/usr/bin/env node
/**
 * AI 合同审查质量评测入口。
 *
 * 用法：
 *   node 评测/run_eval.mjs --mock
 *   node 评测/run_eval.mjs --real
 *   node 评测/run_eval.mjs --mock --out 评测/示例报告_mock自检.md
 *
 * --mock 只用黄金标注生成一份可预期的模拟预测，用于验证指标脚本和报告格式，
 * 不是模型质量证据。--real 会读取 DEEPSEEK_API_KEY 并真实调用 DeepSeek。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createDeepSeekProvider } from "../运行文件/tools/deepseek_review_provider.mjs";
import { aggregateMetrics, evaluateContract } from "./metrics.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const options = { mock: false, real: false, out: "", limit: 0 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--mock") options.mock = true;
    else if (arg === "--real") options.real = true;
    else if (arg === "--out") {
      options.out = argv[index + 1] || "";
      index += 1;
    } else if (arg === "--limit") {
      options.limit = Number(argv[index + 1]) || 0;
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    }
  }
  return options;
}

function readLabels() {
  const labels = JSON.parse(fs.readFileSync(path.join(HERE, "labels.json"), "utf8"));
  return labels.contracts.map((contract) => {
    const contractText = fs.readFileSync(path.join(HERE, contract.file), "utf8");
    return { ...contract, contractText };
  });
}

function mockPrediction(contract, contractText) {
  const issues = contract.issues
    .filter((_, index) => index % 4 !== 3)
    .map((issue) => ({
      id: `mock-${issue.id}`,
      severity: issue.severity,
      title: issue.title,
      category: issue.category,
      clause_ref: "",
      quote: issue.quote,
      analysis: issue.rationale,
      suggestion: issue.suggestion,
      confidence: 0.8,
      quote_verified: contractText.includes(issue.quote),
      needs_human_review: issue.severity === "high",
    }));
  issues.push({
    id: `mock-extra-${contract.id}`,
    severity: "low",
    title: "模拟误报（不存在的引用）",
    category: "other",
    clause_ref: "",
    quote: "本条款为模拟误报，不存在于合同原文。",
    analysis: "用于验证未匹配预测会进入误报统计。",
    suggestion: "无。",
    confidence: 0.3,
    quote_verified: false,
    needs_human_review: true,
  });
  return { result_json: { issues } };
}

function percent(value) {
  return `${(value * 100).toFixed(1)}%`;
}

function truncate(text, max = 60) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function renderReport({ mode, rows, total, errors, modelInfo, date }) {
  const lines = [];
  lines.push("# AI 合同审查质量评测报告");
  lines.push("");
  if (mode === "mock") {
    lines.push("> **注意：这是 MOCK 自检报告，用黄金标注人为生成预测，只用于验证指标脚本和报告格式，不是模型质量证据。**");
    lines.push("");
  }
  lines.push(`- 评测日期：${date}`);
  lines.push(`- 模式：${mode === "mock" ? "mock 自检" : "真实 DeepSeek API"}`);
  lines.push(`- 合同数：${total.contractCount}`);
  lines.push(`- 黄金问题数：${total.goldTotal}`);
  lines.push(`- 预测问题数：${total.predictedTotal}`);
  if (modelInfo) {
    lines.push(`- 模型：${modelInfo.model || "未知"}`);
    lines.push(`- Prompt 版本：${modelInfo.prompt || "未知"}`);
  }
  lines.push("");
  lines.push("## 总览");
  lines.push("");
  lines.push("| 指标 | 数值 | 说明 |");
  lines.push("|---|---:|---|");
  lines.push(`| 召回率 Recall | ${percent(total.recall)} | 命中 ${total.matched} / 黄金 ${total.goldTotal} |`);
  lines.push(`| 精确率 Precision | ${percent(total.precision)} | 命中 ${total.matched} / 预测 ${total.predictedTotal} |`);
  lines.push(`| F1 | ${percent(total.f1)} | 召回与精确的调和平均 |`);
  lines.push(`| 高风险召回 | ${percent(total.highRecall)} | 命中 ${total.highMatched} / 高风险 ${total.highGold} |`);
  lines.push(`| 引用逐字命中率 | ${percent(total.citationAccuracy)} | 预测引用在原文逐字出现 ${total.citedCount} / ${total.predictedTotal} |`);
  lines.push(`| 严重度一致率 | ${percent(total.severityAgreement)} | 仅统计已命中问题 |`);
  lines.push(`| 类别一致率 | ${percent(total.categoryAgreement)} | 仅统计已命中问题 |`);
  lines.push("");
  lines.push("## 分合同");
  lines.push("");
  lines.push("| 合同 | 黄金 | 预测 | 命中 | 召回 | 精确 | 引用命中 | 高风险召回 |");
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|");
  for (const row of rows) {
    lines.push(
      `| ${row.name || row.contractId} | ${row.goldTotal} | ${row.predictedTotal} | ${row.matched} | ${percent(row.recall)} | ${percent(row.precision)} | ${percent(row.citationAccuracy)} | ${percent(row.highRecall)} |`,
    );
  }
  lines.push("");
  lines.push("## 未命中（漏检）");
  lines.push("");
  const misses = rows.flatMap((row) =>
    row.missedIssues.map((issue) => ({ contract: row.name || row.contractId, issue })),
  );
  if (misses.length === 0) {
    lines.push("无。");
  } else {
    for (const { contract, issue } of misses) {
      lines.push(`- ${contract}｜${issue.severity}｜${issue.title}｜引用：${truncate(issue.quote)}`);
    }
  }
  lines.push("");
  lines.push("## 误报");
  lines.push("");
  const extras = rows.flatMap((row) =>
    row.falsePositiveIssues.map((issue) => ({ contract: row.name || row.contractId, issue })),
  );
  if (extras.length === 0) {
    lines.push("无。");
  } else {
    for (const { contract, issue } of extras) {
      lines.push(`- ${contract}｜${issue.severity}｜${issue.title}｜引用：${truncate(issue.quote)}`);
    }
  }
  if (errors.length > 0) {
    lines.push("");
    lines.push("## 调用失败");
    lines.push("");
    for (const error of errors) {
      lines.push(`- ${error.contractId}：${error.message}`);
    }
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || (!options.mock && !options.real)) {
    process.stdout.write(
      [
        "用法：",
        "  node 评测/run_eval.mjs --mock",
        "  node 评测/run_eval.mjs --real",
        "可选：--out <报告路径>  --limit <合同数>",
        "",
        "--mock 是脚本自检，不是模型质量证据；--real 需要 DEEPSEEK_API_KEY。",
        "",
      ].join("\n"),
    );
    process.exitCode = options.help ? 0 : 1;
    return;
  }

  let contracts = readLabels();
  if (options.limit > 0) contracts = contracts.slice(0, options.limit);

  let provider = null;
  if (options.real) {
    provider = createDeepSeekProvider({ env: process.env });
    if (!provider.configured) {
      process.stderr.write(
        "未配置 DEEPSEEK_API_KEY，无法运行真实评测。请先在当前终端设置密钥后再执行 --real；本次没有调用任何模型。\n",
      );
      process.exitCode = 2;
      return;
    }
  }

  const rows = [];
  const errors = [];
  let modelInfo = null;
  for (const contract of contracts) {
    let predictedIssues = [];
    try {
      if (options.mock) {
        predictedIssues = mockPrediction(contract, contract.contractText).result_json.issues;
      } else {
        const result = await provider.review({
          contractText: contract.contractText,
          stance: contract.stance,
          focus: contract.focus,
        });
        predictedIssues = result?.result_json?.issues || [];
        if (!modelInfo && result?.meta) modelInfo = result.meta;
      }
    } catch (error) {
      errors.push({
        contractId: contract.id,
        message: error?.message || String(error),
      });
    }
    rows.push(
      evaluateContract({
        contractId: contract.id,
        name: contract.name,
        goldIssues: contract.issues,
        predictedIssues,
        contractText: contract.contractText,
      }),
    );
  }

  const total = aggregateMetrics(rows);
  const report = renderReport({
    mode: options.mock ? "mock" : "real",
    rows,
    total,
    errors,
    modelInfo,
    date: new Date().toISOString().slice(0, 19).replace("T", " "),
  });

  if (options.out) {
    const outPath = path.resolve(process.cwd(), options.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, report, "utf8");
    process.stdout.write(`报告已写入：${outPath}\n`);
  }
  process.stdout.write(report);
}

main().catch((error) => {
  process.stderr.write(`${error?.stack || error}\n`);
  process.exitCode = 1;
});
