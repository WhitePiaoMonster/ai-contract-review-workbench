/*
 * contract_review_result.cjs
 *
 * 本地合同初审结果契约：纯规范化与 Markdown 渲染。无依赖、无网络。
 * 浏览器环境挂到 globalThis.ContractReviewResult；Node 使用 module.exports。
 *
 * 本文件同时被 Demo 原样内嵌（CONTRACT_REVIEW_RESULT_START/END），
 * 修改时必须保持 UMD 结构和纯函数边界。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ContractReviewResult = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SCHEMA_VERSION = "contract-review-local.result.v1";
  const STANDARD_DISCLAIMER =
    "AI 初审辅助，不构成法律意见。本结果仅用于合同初审和修改讨论，不替代执业律师审查或法律意见。";
  const MAX_UNWRAP_DEPTH = 4;
  const SEVERITIES = ["high", "medium", "low"];
  const SEVERITY_WEIGHT = { high: 0, medium: 1, low: 2 };
  const SEVERITY_LABEL = { high: "高", medium: "中", low: "低" };
  const DIMENSION_STATUSES = [
    "records",
    "empty",
    "available",
    "not_acquired",
    "not_configured",
    "error",
    "unknown",
  ];
  const OLD_LAW_STATUSES = ["repealed", "amended", "needs_review"];
  const WARNING_PATTERN = /^[A-Z][A-Z0-9_]*$/;

  const STRUCTURAL_WARNINGS = new Set([
    "INVALID_PAYLOAD",
    "UNRECOGNIZED_PAYLOAD",
    "DEPTH_LIMIT",
    "EMPTY_INPUT",
    "MISSING_ISSUES",
    "INVALID_ISSUES",
    "INVALID_ISSUE_ITEM",
    "EMPTY_ISSUE_ITEM",
    "MISSING_TITLE",
    "MISSING_ANALYSIS",
    "MISSING_OLD_LAW",
    "INVALID_OLD_LAW",
    "INVALID_OLD_LAW_ITEM",
    "INVALID_OLD_LAW_STATUS",
    "MISSING_SUMMARY",
    "INVALID_SUMMARY",
    "INVALID_CONTRACT_TEXT",
    "MISSING_CONFIDENCE",
    "INVALID_CONFIDENCE",
    "INVALID_SEVERITY",
    "MISSING_QUOTE",
    "INVALID_QUOTE",
    "QUOTE_NOT_VERIFIED",
    "INVALID_COUNTERPARTY",
    "INVALID_NOT_ACQUIRED",
    "INVALID_SOURCES",
    "INVALID_ABNORMAL_RECORD",
    "INVALID_ANNUAL_REPORT_RECORD",
    "INVALID_SOURCE",
    "UPSTREAM_PARTIAL",
    "RAW_TEXT_DEGRADED",
  ]);

  function hasOwn(value, key) {
    return Object.prototype.hasOwnProperty.call(value, key);
  }

  function isPlainObject(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return false;
    }
    return Object.prototype.toString.call(value) === "[object Object]";
  }

  function safeText(value) {
    if (typeof value === "string") return value;
    if (value === null || value === undefined) return "";
    try {
      return String(value);
    } catch {
      return "";
    }
  }

  function safeTrimmed(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function firstText() {
    for (let i = 0; i < arguments.length; i += 1) {
      const text = safeTrimmed(arguments[i]);
      if (text) return text;
    }
    return "";
  }

  function safeJson(value) {
    try {
      const text = JSON.stringify(value, null, 2);
      return typeof text === "string" ? text : "";
    } catch {
      return "";
    }
  }

  function tryParseJson(text) {
    const trimmed = text.trim();
    if (!trimmed) return { ok: false, value: null };
    if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) {
      return { ok: false, value: null };
    }
    try {
      return { ok: true, value: JSON.parse(trimmed) };
    } catch {
      return { ok: false, value: null };
    }
  }

  function createWarnings() {
    const list = [];
    return {
      add(code) {
        const safeCode = typeof code === "string" ? code : "";
        if (WARNING_PATTERN.test(safeCode) && !list.includes(safeCode)) {
          list.push(safeCode);
        }
      },
      list() {
        return list.slice().sort();
      },
    };
  }

  function sanitizeUrl(value) {
    const raw = safeTrimmed(value);
    if (!raw) return "";
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return "";
      }
      if (parsed.username || parsed.password) return "";
      return parsed.href;
    } catch {
      return "";
    }
    return "";
  }

  function normalizeConfidence(value, warnings) {
    if (
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 1
    ) {
      return value;
    }
    if (value !== undefined) warnings.add("INVALID_CONFIDENCE");
    return 0.4;
  }

  function verifyQuote(quote, contractText) {
    if (!quote || !contractText) {
      return { verified: false, start: null, end: null };
    }
    const index = contractText.indexOf(quote);
    if (index < 0) {
      return { verified: false, start: null, end: null };
    }
    return { verified: true, start: index, end: index + quote.length };
  }

  function makeIssueId(rawId, index, seen, warnings) {
    const base =
      safeTrimmed(rawId).slice(0, 120) ||
      `ISSUE-${String(index + 1).padStart(2, "0")}`;
    let id = base;
    if (seen.has(id)) {
      warnings.add("DUPLICATE_ID");
      let suffix = 2;
      while (seen.has(`${base}-${suffix}`)) suffix += 1;
      id = `${base}-${suffix}`;
    }
    seen.add(id);
    return id;
  }

  function countIssues(issues) {
    const counts = { high: 0, medium: 0, low: 0, total: 0 };
    for (const issue of issues) {
      if (issue && SEVERITIES.includes(issue.severity)) {
        counts[issue.severity] += 1;
      }
      counts.total += 1;
    }
    return counts;
  }

  function riskLabel(risk) {
    if (risk === "high") return "高风险";
    if (risk === "medium") return "中风险";
    if (risk === "low") return "低风险";
    return "待核验";
  }

  function oldLawStatusLabel(status) {
    if (status === "repealed") return "已废止";
    if (status === "amended") return "已修订";
    return "需复核";
  }

  function sourceStatusLabel(status) {
    if (status === "ok") return "已提供";
    if (status === "empty") return "空记录";
    if (status === "error") return "查询失败";
    if (status === "not_configured") return "未配置";
    if (status === "not_evaluated") return "未校验";
    if (status === "not_acquired") return "未获取";
    return "状态未知";
  }

  function issueMarkdown(issue, index) {
    const lines = [];
    const severity = SEVERITIES.includes(issue.severity) ? issue.severity : "medium";
    lines.push(
      `### ${index + 1}. [${SEVERITY_LABEL[severity]}] ${safeText(issue.title) || "条款风险"}（${safeText(issue.clause_ref) || "—"}）`,
    );
    lines.push("");
    if (safeText(issue.quote).trim()) {
      const quoteLines = safeText(issue.quote)
        .replace(/\r\n/g, "\n")
        .split("\n");
      for (const line of quoteLines) lines.push(`> ${line}`);
      lines.push("");
    } else {
      lines.push("> 未提供可核验的原文引用。");
      lines.push("");
    }
    lines.push(
      `- 引用核验：${issue.quote_verified ? "已逐字匹配原文" : "引用待核验（未在原文中逐字匹配）"}`,
    );
    const confidence =
      typeof issue.confidence === "number" && Number.isFinite(issue.confidence)
        ? issue.confidence
        : 0;
    lines.push(`- 置信度：${Math.round(confidence * 100)}%`);
    lines.push(
      `- 人工复核：${issue.needs_human_review ? "需要" : "未强制，仍建议复核"}`,
    );
    lines.push("");
    lines.push(`**分析**：${safeText(issue.analysis) || "—"}`);
    lines.push("");
    lines.push(`**修改建议**：${safeText(issue.suggestion) || "—"}`);
    lines.push("");
    return lines;
  }

  function dimensionText(kind, status, records, reason, note, value) {
    if (status === "records") {
      const items = Array.isArray(records) ? records : [];
      if (items.length) {
        return items
          .map((item) => {
            const parts = [];
            if (item.reason) parts.push(item.reason);
            if (item.date) parts.push(`日期：${item.date}`);
            if (item.authority) parts.push(`机关：${item.authority}`);
            if (item.status) parts.push(`状态：${item.status}`);
            return parts.join(" · ");
          })
          .join("；");
      }
      return "已返回记录，待人工核对。";
    }
    if (status === "empty") {
      return "来源返回空记录；空记录不等于无记录，也不等于无风险。";
    }
    if (status === "not_acquired") {
      return `未获取${reason ? `（${reason}）` : ""}；不得推断为无记录。`;
    }
    if (status === "not_configured") {
      return `未配置来源，本次未获取${reason ? `（${reason}）` : ""}；不得推断为无记录。`;
    }
    if (status === "error") {
      return `来源查询失败${reason ? `（${reason}）` : ""}；失败不等于无风险。`;
    }
    if (status === "available") {
      if (kind === "tax_credit") {
        return `${safeText(value) || "已提供，待人工核对"}；未独立核验真实性。`;
      }
      return note || "已提供，待人工核对。";
    }
    return note || "状态未知，待人工核验；不得推断为无记录。";
  }

  function renderMarkdown(data) {
    try {
      const result = isPlainObject(data) ? data : {};
      const issues = Array.isArray(result.issues) ? result.issues : [];
      const counts = countIssues(issues);
      const summary = isPlainObject(result.summary) ? result.summary : {};
      const meta = isPlainObject(result.meta) ? result.meta : {};
      const partial = meta.partial === true;
      const hasResultShape =
        isPlainObject(data) &&
        isPlainObject(result.summary) &&
        isPlainObject(result.meta);
      let risk = "unknown";
      if (!hasResultShape) risk = "unknown";
      else if (counts.high > 0) risk = "high";
      else if (partial) risk = "unknown";
      else if (counts.medium > 0) risk = "medium";
      else if (summary.risk_level === "low") risk = "low";
      else if (summary.risk_level === "high") risk = "high";
      else if (summary.risk_level === "medium") risk = "medium";
      else risk = "unknown";

      const lines = [];
      const title =
        firstText(
          isPlainObject(result.contract) ? result.contract.title : "",
          isPlainObject(result.contract) ? result.contract.name : "",
        ) || "合同";
      lines.push(`# ${title} · 审查报告`);
      lines.push("");
      const taskId = firstText(result.task_id);
      if (taskId) lines.push(`审查编号：${taskId}`);
      lines.push(`风险等级：${riskLabel(risk)}`);
      if (partial) lines.push("结果状态：部分数据待核验");
      if (isPlainObject(result.error)) {
        lines.push(
          `审查未完成：${safeText(result.error.message) || "处理失败，未生成审查结果。"}`,
        );
      }
      lines.push("");
      lines.push("## 一、审查摘要");
      lines.push(`- 风险等级：${riskLabel(risk)}`);
      lines.push(
        `- 问题数量：${issues.length}（高 ${counts.high} / 中 ${counts.medium} / 低 ${counts.low}）`,
      );
      lines.push(`- 摘要：${safeText(summary.one_liner) || "—"}`);
      lines.push("");
      lines.push("## 二、问题清单");
      if (!issues.length) {
        if (safeText(result.raw_text).trim() || partial || risk === "unknown") {
          lines.push("未获得可用的结构化问题清单，风险待核验；这不等于合同没有风险。");
        } else {
          lines.push("未发现可明确判断的问题；这不等于合同没有风险，仍需人工复核。");
        }
        lines.push("");
      } else {
        issues.forEach((issue, index) => {
          lines.push(...issueMarkdown(isPlainObject(issue) ? issue : {}, index));
        });
      }
      lines.push("## 三、旧法引用");
      const oldLaw = Array.isArray(result.old_law) ? result.old_law : [];
      if (!oldLaw.length) {
        lines.push("未发现预设清单中的旧法名称；这不代表合同引用的法律均有效，仍需人工复核。");
      } else {
        for (const item of oldLaw) {
          if (!isPlainObject(item)) continue;
          lines.push(
            `- ${safeText(item.law) || "未命名法律"}：原文「${safeText(item.quote) || "—"}」；状态：${oldLawStatusLabel(item.status)}；说明：${safeText(item.note) || "建议人工复核该法律名称的效力。"}`,
          );
        }
      }
      lines.push("");
      lines.push("## 四、合作方信息");
      const counterparty = isPlainObject(result.counterparty)
        ? result.counterparty
        : null;
      if (!counterparty) {
        lines.push("未进行企业信息查询，或未识别到可查询的合作方名称；未获取不等于无记录。");
      } else {
        lines.push(`- 企业名称：${safeText(counterparty.name) || "—"}`);
        lines.push(
          `- 统一社会信用代码：${safeText(counterparty.credit_code) || "—"}`,
        );
        lines.push(
          `- 登记状态：${safeText(counterparty.registration_status) || "—"}`,
        );
        lines.push(
          `- 法定代表人：${safeText(counterparty.legal_rep) || "—"}`,
        );
        lines.push(
          `- 注册资本：${safeText(counterparty.registered_capital) || "—"}`,
        );
        lines.push(
          `- 成立日期：${safeText(counterparty.established_date) || "—"}`,
        );
        lines.push(`- 注册地址：${safeText(counterparty.address) || "—"}`);
        lines.push(
          `- 经营异常：${dimensionText(
            "abnormal",
            counterparty.abnormal_status,
            counterparty.abnormal,
            counterparty.abnormal_reason,
            counterparty.abnormal_note,
          )}`,
        );
        lines.push(
          `- 纳税信用：${dimensionText(
            "tax_credit",
            counterparty.tax_credit_status,
            [],
            counterparty.tax_credit_reason,
            "",
            counterparty.tax_credit,
          )}`,
        );
        lines.push(
          `- 年度报告：${dimensionText(
            "annual_reports",
            counterparty.annual_reports_status,
            counterparty.annual_reports,
            counterparty.annual_reports_reason,
            counterparty.annual_reports_summary,
          )}`,
        );
        const sources = Array.isArray(counterparty.sources)
          ? counterparty.sources
          : [];
        if (sources.length) {
          lines.push(
            `- 数据来源：${sources
              .filter((item) => isPlainObject(item))
              .map(
                (item) =>
                  `${safeText(item.name) || "未命名来源"}（${sourceStatusLabel(item.status)}${item.source ? ` · ${safeText(item.source)}` : ""}）`,
              )
              .join("；")}`,
          );
        }
        lines.push(
          `- 数据边界：${safeText(counterparty.boundary_note) || "以上信息仅来自本次查询的数据源；未获取的维度不得视为无记录。"}`,
        );
      }
      lines.push("");
      const rawText = safeText(result.raw_text);
      if (rawText.trim()) {
        lines.push("## 五、原始输出（降级保留）");
        lines.push("");
        lines.push("> 以下为未能结构化的原始输出；引用、置信度、企业事实与风险结论均待核验。");
        lines.push("");
        for (const rawLine of rawText.replace(/\r\n/g, "\n").split("\n")) {
          lines.push(`> ${rawLine}`);
        }
        lines.push("");
        lines.push("## 六、声明");
      } else {
        lines.push("## 五、声明");
      }
      lines.push("");
      lines.push(STANDARD_DISCLAIMER);
      return lines.join("\n");
    } catch {
      return [
        "# 审查报告",
        "",
        "未生成可用报告；请人工复核输入与结果。",
        "",
        "## 声明",
        "",
        STANDARD_DISCLAIMER,
      ].join("\n");
    }
  }

  function normalizeIssueItem(item, index, contractText, warnings, seen) {
    if (!isPlainObject(item)) {
      warnings.add("INVALID_ISSUE_ITEM");
      return null;
    }
    const title = safeTrimmed(item.title);
    const rawQuote = typeof item.quote === "string" ? item.quote : "";
    const quote = rawQuote.trim() ? rawQuote : "";
    const analysis = safeTrimmed(item.analysis);
    const suggestion = safeTrimmed(item.suggestion);
    if (!title && !quote && !analysis && !suggestion) {
      warnings.add("EMPTY_ISSUE_ITEM");
      return null;
    }
    if (!title) warnings.add("MISSING_TITLE");
    if (!analysis) warnings.add("MISSING_ANALYSIS");
    if (hasOwn(item, "quote") && typeof item.quote !== "string") {
      warnings.add("INVALID_QUOTE");
    }
    if (!hasOwn(item, "confidence") || item.confidence === undefined) {
      warnings.add("MISSING_CONFIDENCE");
    }
    let severity = safeTrimmed(item.severity).toLowerCase();
    const severityValid = SEVERITIES.includes(severity);
    if (!severityValid) {
      if (severity) warnings.add("INVALID_SEVERITY");
      severity = "medium";
    }
    const id = makeIssueId(item.id, index, seen, warnings);
    const verification = verifyQuote(quote, contractText);
    if (!quote) {
      warnings.add("MISSING_QUOTE");
    } else if (!verification.verified) {
      warnings.add("QUOTE_NOT_VERIFIED");
    }
    if (item.quote_verified === true && !verification.verified) {
      warnings.add("QUOTE_VERIFICATION_RECOMPUTED");
    }
    let confidence = normalizeConfidence(item.confidence, warnings);
    const confidenceValid =
      typeof item.confidence === "number" &&
      Number.isFinite(item.confidence) &&
      item.confidence >= 0 &&
      item.confidence <= 1;
    if (!verification.verified && confidence > 0.49) {
      confidence = 0.49;
      warnings.add("CONFIDENCE_CAPPED");
    }
    const inputNeedsReview =
      item.needs_human_review === true || item.needsHumanReview === true;
    const needsHumanReview =
      inputNeedsReview ||
      severity === "high" ||
      !verification.verified ||
      !severityValid ||
      !confidenceValid;
    if (severity === "high" && !inputNeedsReview) {
      warnings.add("HIGH_FORCED_HUMAN_REVIEW");
    }
    return {
      id,
      severity,
      title: title || "条款风险",
      category: safeTrimmed(item.category) || "other",
      clause_ref: firstText(item.clause_ref, item.clauseRef) || "—",
      quote,
      analysis,
      suggestion: suggestion || "建议人工复核并补充具体修改方式。",
      confidence,
      quote_verified: verification.verified,
      needs_human_review: needsHumanReview,
      quote_start: verification.start,
      quote_end: verification.end,
    };
  }

  function normalizeIssues(rawIssues, contractText, warnings) {
    if (rawIssues === undefined) {
      warnings.add("MISSING_ISSUES");
      return [];
    }
    if (!Array.isArray(rawIssues)) {
      warnings.add("INVALID_ISSUES");
      return [];
    }
    const seen = new Set();
    const decorated = [];
    rawIssues.forEach((item, index) => {
      const issue = normalizeIssueItem(
        item,
        index,
        contractText,
        warnings,
        seen,
      );
      if (issue) decorated.push({ issue, order: index });
    });
    decorated.sort((a, b) => {
      const weight =
        (SEVERITY_WEIGHT[a.issue.severity] ?? 9) -
        (SEVERITY_WEIGHT[b.issue.severity] ?? 9);
      return weight !== 0 ? weight : a.order - b.order;
    });
    return decorated.map((entry) => entry.issue);
  }

  function normalizeOldLaw(rawOldLaw, warnings) {
    if (rawOldLaw === undefined) {
      warnings.add("MISSING_OLD_LAW");
      return [];
    }
    if (!Array.isArray(rawOldLaw)) {
      warnings.add("INVALID_OLD_LAW");
      return [];
    }
    const result = [];
    for (const item of rawOldLaw) {
      if (!isPlainObject(item)) {
        warnings.add("INVALID_OLD_LAW_ITEM");
        continue;
      }
      const law = firstText(item.law, item.name);
      if (!law) {
        warnings.add("INVALID_OLD_LAW_ITEM");
        continue;
      }
      let status = safeTrimmed(item.status).toLowerCase();
      if (!OLD_LAW_STATUSES.includes(status)) {
        if (status) warnings.add("INVALID_OLD_LAW_STATUS");
        status = "needs_review";
      }
      result.push({
        law,
        quote: safeTrimmed(item.quote),
        note: firstText(item.note, item.analysis) || "建议人工复核该法律名称的效力。",
        status,
      });
    }
    return result;
  }

  function mapDimensionStatus(value) {
    const status = safeTrimmed(value).toLowerCase();
    if (status === "ok") return "available";
    if (status === "empty") return "empty";
    if (status === "error") return "error";
    if (status === "not_configured") return "not_configured";
    if (status === "not_evaluated") return "unknown";
    if (status === "not_acquired") return "not_acquired";
    if (DIMENSION_STATUSES.includes(status)) return status;
    return "";
  }

  function normalizeAbnormal(raw, notAcquired, warnings) {
    const naStatus = notAcquired
      ? mapDimensionStatus(notAcquired.status)
      : "";
    const naReason = notAcquired ? firstText(notAcquired.reason) : "";
    if (Array.isArray(raw)) {
      const records = [];
      for (const item of raw) {
        if (!isPlainObject(item)) {
          warnings.add("INVALID_ABNORMAL_RECORD");
          continue;
        }
        const record = {
          reason: firstText(item.reason, item.description, item.note),
          date: firstText(item.date, item.listed_date),
          authority: firstText(item.authority, item.department),
          status: firstText(item.status, item.state),
        };
        if (record.reason || record.date || record.authority || record.status) {
          records.push(record);
        } else {
          warnings.add("INVALID_ABNORMAL_RECORD");
        }
      }
      if (records.length) {
        return { status: "records", records, reason: naReason, note: "" };
      }
      if (naStatus) {
        return { status: naStatus, records, reason: naReason, note: "" };
      }
      return { status: "empty", records, reason: "", note: "" };
    }
    if (typeof raw === "string" && raw.trim()) {
      if (naStatus) {
        return { status: naStatus, records: [], reason: naReason, note: raw.trim() };
      }
      return {
        status: "available",
        records: [],
        reason: "",
        note: raw.trim(),
      };
    }
    if (naStatus) {
      return { status: naStatus, records: [], reason: naReason, note: "" };
    }
    return { status: "unknown", records: [], reason: "", note: "" };
  }

  function normalizeTaxCredit(raw, notAcquired) {
    const naStatus = notAcquired
      ? mapDimensionStatus(notAcquired.status)
      : "";
    const naReason = notAcquired ? firstText(notAcquired.reason) : "";
    if (typeof raw === "string" && raw.trim()) {
      return { status: "available", value: raw.trim(), reason: "" };
    }
    if (isPlainObject(raw)) {
      const value = firstText(raw.value, raw.level, raw.grade, raw.note);
      const status = mapDimensionStatus(raw.status);
      const reason = firstText(raw.reason, naReason);
      if (value) {
        return {
          status: status === "not_acquired" ? "not_acquired" : "available",
          value,
          reason,
        };
      }
      if (status) {
        return { status, value: "", reason };
      }
    }
    if (naStatus) {
      return { status: naStatus, value: "", reason: naReason };
    }
    return { status: "unknown", value: "", reason: "" };
  }

  function normalizeAnnualReportRecords(raw, warnings) {
    if (!Array.isArray(raw)) {
      warnings.add("INVALID_ANNUAL_REPORT_RECORD");
      return [];
    }
    const records = [];
    for (const item of raw) {
      if (!isPlainObject(item)) {
        warnings.add("INVALID_ANNUAL_REPORT_RECORD");
        continue;
      }
      const year =
        typeof item.year === "number" &&
        Number.isInteger(item.year) &&
        item.year >= 1900 &&
        item.year <= 2100
          ? item.year
          : null;
      if (year === null) {
        warnings.add("INVALID_ANNUAL_REPORT_RECORD");
        continue;
      }
      records.push({
        year,
        note: safeTrimmed(item.note),
        source: safeTrimmed(item.source),
      });
    }
    return records;
  }

  function normalizeAnnualReports(raw, warnings) {
    if (Array.isArray(raw)) {
      const records = normalizeAnnualReportRecords(raw, warnings);
      return {
        status: records.length ? "records" : "empty",
        records,
        summary: "",
        reason: "",
      };
    }
    if (isPlainObject(raw)) {
      const status = mapDimensionStatus(raw.status);
      const summary = firstText(raw.summary, raw.note, raw.value);
      if (hasOwn(raw, "data")) {
        if (Array.isArray(raw.data)) {
          const records = normalizeAnnualReportRecords(raw.data, warnings);
          if (records.length) {
            return { status: "records", records, summary, reason: "" };
          }
          if (status) {
            return {
              status,
              records: [],
              summary,
              reason: firstText(raw.reason),
            };
          }
          return { status: "empty", records: [], summary, reason: "" };
        }
        if (raw.data === null && status) {
          return {
            status,
            records: [],
            summary,
            reason: firstText(raw.reason),
          };
        }
        warnings.add("INVALID_ANNUAL_REPORT_RECORD");
      }
      if (status) {
        return {
          status,
          records: [],
          summary,
          reason: firstText(raw.reason),
        };
      }
      if (summary) {
        return { status: "available", records: [], summary, reason: "" };
      }
    }
    if (typeof raw === "string" && raw.trim()) {
      return { status: "available", records: [], summary: raw.trim(), reason: "" };
    }
    return { status: "unknown", records: [], summary: "", reason: "" };
  }

  function normalizeSources(rawSources, warnings) {
    const result = [];
    if (Array.isArray(rawSources)) {
      for (const item of rawSources) {
        if (!isPlainObject(item)) {
          warnings.add("INVALID_SOURCE");
          continue;
        }
        const name = firstText(item.name, item.label);
        if (!name) {
          warnings.add("INVALID_SOURCE");
          continue;
        }
        result.push({
          name,
          status: safeTrimmed(item.status) || "unknown",
          source: firstText(item.source),
          queried_at: firstText(item.queried_at, item.queriedAt),
          reason: firstText(item.reason),
        });
      }
      return result;
    }
    if (isPlainObject(rawSources)) {
      const labels = {
        registration: "工商登记",
        annual_reports: "年报",
        abnormal: "经营异常",
        tax_credit: "纳税信用",
      };
      for (const key of Object.keys(rawSources)) {
        const item = rawSources[key];
        if (!isPlainObject(item)) {
          warnings.add("INVALID_SOURCE");
          continue;
        }
        result.push({
          name: labels[key] || key,
          status: safeTrimmed(item.status) || "unknown",
          source: firstText(item.source),
          queried_at: firstText(item.queried_at, item.queriedAt),
          reason: firstText(item.reason),
        });
      }
    }
    return result;
  }

  function pickRegistrationData(raw) {
    if (isPlainObject(raw.sources)) {
      const source = raw.sources.registration;
      if (isPlainObject(source) && isPlainObject(source.data)) {
        return source.data;
      }
    }
    if (isPlainObject(raw.registration)) {
      if (isPlainObject(raw.registration.data)) return raw.registration.data;
      if (
        !hasOwn(raw.registration, "status") &&
        !hasOwn(raw.registration, "data")
      ) {
        return raw.registration;
      }
    }
    if (isPlainObject(raw.registration_data)) return raw.registration_data;
    return {};
  }

  function normalizeCounterparty(raw, warnings) {
    if (raw === undefined || raw === null) return null;
    if (!isPlainObject(raw)) {
      warnings.add("INVALID_COUNTERPARTY");
      return null;
    }
    if (Object.keys(raw).length === 0) {
      warnings.add("INVALID_COUNTERPARTY");
      return null;
    }
    if (
      hasOwn(raw, "not_acquired") &&
      raw.not_acquired !== null &&
      !isPlainObject(raw.not_acquired)
    ) {
      warnings.add("INVALID_NOT_ACQUIRED");
    }
    if (
      hasOwn(raw, "notAcquired") &&
      raw.notAcquired !== null &&
      !isPlainObject(raw.notAcquired)
    ) {
      warnings.add("INVALID_NOT_ACQUIRED");
    }
    if (
      hasOwn(raw, "sources") &&
      raw.sources !== null &&
      !Array.isArray(raw.sources) &&
      !isPlainObject(raw.sources)
    ) {
      warnings.add("INVALID_SOURCES");
    }
    const registrationData = pickRegistrationData(raw);
    const registrationJson = {};
    for (const key of Object.keys(registrationData)) {
      if (typeof registrationData[key] === "string") {
        registrationJson[key] = registrationData[key];
      }
    }
    const notAcquiredRaw = isPlainObject(raw.not_acquired)
      ? raw.not_acquired
      : isPlainObject(raw.notAcquired)
        ? raw.notAcquired
        : null;
    const abnormalNa = isPlainObject(notAcquiredRaw?.abnormal)
      ? notAcquiredRaw.abnormal
      : null;
    const taxNa = isPlainObject(notAcquiredRaw?.tax_credit)
      ? notAcquiredRaw.tax_credit
      : isPlainObject(notAcquiredRaw?.taxCredit)
        ? notAcquiredRaw.taxCredit
        : null;
    const abnormal = normalizeAbnormal(raw.abnormal, abnormalNa, warnings);
    const taxCredit = normalizeTaxCredit(
      hasOwn(raw, "tax_credit") ? raw.tax_credit : raw.taxCredit,
      taxNa,
    );
    const annualRaw = isPlainObject(raw.sources)
      ? raw.sources.annual_reports
      : hasOwn(raw, "annual_reports")
        ? raw.annual_reports
        : raw.annualReports;
    const annualReports = normalizeAnnualReports(annualRaw, warnings);
    const sources = normalizeSources(raw.sources, warnings);
    const abnormalMetaStatus = DIMENSION_STATUSES.includes(abnormal.status)
      ? abnormal.status
      : "unknown";
    const taxMetaStatus = DIMENSION_STATUSES.includes(taxCredit.status)
      ? taxCredit.status
      : "unknown";
    return {
      name:
        firstText(raw.name, raw.company) ||
        firstText(registrationData.legal_name),
      credit_code:
        firstText(raw.credit_code, raw.creditCode) ||
        firstText(registrationData.credit_code),
      registration_status:
        firstText(raw.registration_status, raw.registrationStatus) ||
        firstText(registrationData.registration_status),
      legal_rep:
        firstText(raw.legal_rep, raw.legalRep) ||
        firstText(registrationData.legal_rep),
      registered_capital:
        firstText(raw.registered_capital, raw.capital) ||
        firstText(registrationData.registered_capital),
      established_date:
        firstText(raw.established_date, raw.founded) ||
        firstText(registrationData.established_date),
      address: firstText(raw.address) || firstText(registrationData.address),
      registration_data: registrationJson,
      abnormal: abnormal.records,
      abnormal_status: abnormalMetaStatus,
      abnormal_reason: abnormal.reason,
      abnormal_note: abnormal.note,
      tax_credit: taxCredit.value,
      tax_credit_status: taxMetaStatus,
      tax_credit_reason: taxCredit.reason,
      annual_reports: annualReports.records,
      annual_reports_status: annualReports.status,
      annual_reports_summary: annualReports.summary,
      annual_reports_reason: annualReports.reason,
      sources,
      not_acquired: {
        abnormal: {
          status: abnormalMetaStatus,
          reason: abnormal.reason,
        },
        tax_credit: {
          status: taxMetaStatus,
          reason: taxCredit.reason,
        },
      },
      boundary_note:
        firstText(raw.boundary_note, raw.boundary, raw.purpose_boundary) ||
        "以上信息仅来自本次查询的数据源；未获取的维度不得视为无记录，未查询到记录不等于没有风险。",
      ...(firstText(raw.status) ? { status: firstText(raw.status) } : {}),
      ...(firstText(raw.company) ? { company: firstText(raw.company) } : {}),
    };
  }

  function normalizeContract(raw, context) {
    const value = isPlainObject(raw) ? raw : {};
    const contextValue = isPlainObject(context) ? context : {};
    const contract = {
      title: firstText(value.title, value.name, contextValue.contractTitle),
      party_a: firstText(value.party_a, value.partyA),
      party_b: firstText(value.party_b, value.partyB),
      stance: firstText(value.stance),
      type: firstText(value.type, value.contract_type, value.contractType),
    };
    const result = {};
    for (const key of Object.keys(contract)) {
      if (contract[key]) result[key] = contract[key];
    }
    return Object.keys(result).length ? result : undefined;
  }

  function looksStructured(value) {
    if (!isPlainObject(value)) return false;
    if (hasOwn(value, "issues")) return true;
    if (Array.isArray(value.old_law)) return true;
    if (isPlainObject(value.contract) && hasOwn(value, "summary")) return true;
    return false;
  }

  function captureMeta(source, captured, warnings) {
    if (!isPlainObject(source)) return;
    const meta = isPlainObject(source.meta) ? source.meta : source;
    if (meta.partial === true) captured.partial = true;
    const workflow = firstText(
      meta.workflow,
      meta.workflow_version,
      meta.workflowVersion,
      source.workflow,
      source.workflow_version,
      source.workflowVersion,
    );
    const prompt = firstText(
      meta.prompt,
      meta.prompt_version,
      meta.promptVersion,
      source.prompt,
      source.prompt_version,
      source.promptVersion,
    );
    const model = firstText(
      meta.model,
      meta.model_name,
      meta.modelName,
      source.model,
      source.model_name,
      source.modelName,
    );
    if (workflow) captured.meta.workflow = workflow;
    if (prompt) captured.meta.prompt = prompt;
    if (model) captured.meta.model = model;
    let duration = meta.duration_ms;
    if (duration === undefined) duration = source.duration_ms;
    if (
      typeof duration === "number" &&
      Number.isFinite(duration) &&
      duration >= 0
    ) {
      captured.meta.duration_ms = duration;
    }
    const mode = firstText(meta.mode, source.mode);
    if (mode === "demo" || mode === "api" || mode === "unknown") {
      captured.meta.mode = mode;
    }
  }

  function captureEnvelope(input, captured, warnings) {
    if (!isPlainObject(input)) return;
    captureMeta(input, captured, warnings);
    const urlCandidate = firstText(
      input.url,
      input.feishu_url,
      input.feishuUrl,
    );
    if (urlCandidate) {
      const safeUrl = sanitizeUrl(urlCandidate);
      if (safeUrl) captured.url = safeUrl;
      else warnings.add("INVALID_URL");
    }
    if (isPlainObject(input.contract)) {
      captured.contract = { ...(captured.contract || {}), ...input.contract };
    }
    const taskId = firstText(input.task_id, input.taskId);
    if (taskId) captured.taskId = taskId.slice(0, 200);
  }

  function extractPayload(input, captured, warnings, depth) {
    if (depth > MAX_UNWRAP_DEPTH) {
      warnings.add("DEPTH_LIMIT");
      return { kind: "raw", rawText: safeJson(input) };
    }
    if (input === null || input === undefined) {
      warnings.add("EMPTY_INPUT");
      return { kind: "empty", rawText: "" };
    }
    if (typeof input === "string") {
      const parsed = tryParseJson(input);
      if (parsed.ok) {
        return extractPayload(parsed.value, captured, warnings, depth + 1);
      }
      if (!input.trim()) {
        warnings.add("EMPTY_INPUT");
        return { kind: "empty", rawText: "" };
      }
      return { kind: "raw", rawText: input };
    }
    if (typeof input !== "object" || Array.isArray(input)) {
      warnings.add("INVALID_PAYLOAD");
      return { kind: "raw", rawText: safeJson(input) || safeText(input) };
    }
    if (Object.keys(input).length === 0) {
      warnings.add("EMPTY_INPUT");
      return { kind: "empty", rawText: "" };
    }

    captureEnvelope(input, captured, warnings);

    if (hasOwn(input, "result_json")) {
      return extractPayload(input.result_json, captured, warnings, depth + 1);
    }
    if (hasOwn(input, "result")) {
      return extractPayload(input.result, captured, warnings, depth + 1);
    }
    if (hasOwn(input, "data") && !looksStructured(input)) {
      const data = input.data;
      if (
        typeof data === "string" ||
        isPlainObject(data) ||
        Array.isArray(data)
      ) {
        return extractPayload(data, captured, warnings, depth + 1);
      }
    }
    if (looksStructured(input)) {
      return { kind: "structured", value: input };
    }
    const outputs = ["output", "output1", "output2"]
      .map((key) => [key, safeText(input[key])])
      .filter(([, value]) => value.trim());
    if (outputs.length === 1) {
      return extractPayload(outputs[0][1], captured, warnings, depth + 1);
    }
    if (outputs.length > 1) {
      warnings.add("MULTIPLE_OUTPUTS");
      return {
        kind: "raw",
        rawText: outputs.map(([, value]) => value).join("\n\n"),
      };
    }
    warnings.add("UNRECOGNIZED_PAYLOAD");
    return { kind: "raw", rawText: safeJson(input) };
  }

  function hasSummaryStats(summary) {
    if (!isPlainObject(summary)) return false;
    if (isPlainObject(summary.counts)) return true;
    return ["high", "medium", "low", "total"].some((key) =>
      hasOwn(summary, key),
    );
  }

  function statsEqual(summary, counts) {
    if (!isPlainObject(summary)) return true;
    const source = isPlainObject(summary.counts) ? summary.counts : summary;
    for (const key of ["high", "medium", "low", "total"]) {
      if (hasOwn(source, key) && source[key] !== counts[key]) return false;
    }
    return true;
  }

  function safeOneLiner(value, counts) {
    const text = firstText(value);
    if (!text) return "";
    if (
      counts.total > 0 &&
      /(未发现|无问题|无风险|风险较低|未查询到)/.test(text)
    ) {
      return "";
    }
    if (counts.high > 0 && /(低风险|中风险)/.test(text)) return "";
    if (counts.medium > 0 && /低风险/.test(text)) return "";
    return text;
  }

  function partialFromWarnings(warnings, captured) {
    if (captured.partial) return true;
    return warnings.some((code) => STRUCTURAL_WARNINGS.has(code));
  }

  function buildMeta(captured, warnings, partial) {
    const meta = {
      schema_version: SCHEMA_VERSION,
      partial: Boolean(partial),
      warnings: warnings,
    };
    if (captured.meta.workflow) meta.workflow = captured.meta.workflow;
    if (captured.meta.prompt) meta.prompt = captured.meta.prompt;
    if (captured.meta.model) meta.model = captured.meta.model;
    if (typeof captured.meta.duration_ms === "number") {
      meta.duration_ms = captured.meta.duration_ms;
    }
    if (captured.meta.mode) meta.mode = captured.meta.mode;
    return meta;
  }

  function normalizeStructured(value, contractText, captured, warnings, context) {
    const issues = normalizeIssues(value.issues, contractText, warnings);
    const oldLaw = normalizeOldLaw(value.old_law, warnings);
    const summaryInput = isPlainObject(value.summary) ? value.summary : null;
    if (summaryInput === null) {
      if (hasOwn(value, "summary")) warnings.add("INVALID_SUMMARY");
      else warnings.add("MISSING_SUMMARY");
    }
    const counts = countIssues(issues);
    if (summaryInput && hasSummaryStats(summaryInput)) {
      if (!statsEqual(summaryInput, counts)) {
        warnings.add("FAKE_STATS_IGNORED");
      }
    }
    const counterparty = normalizeCounterparty(value.counterparty, warnings);
    const contract = normalizeContract(
      isPlainObject(value.contract)
        ? { ...(captured.contract || {}), ...value.contract }
        : captured.contract,
      context,
    );

    if (issues.length > 0 && !contractText.trim()) {
      warnings.add("MISSING_CONTRACT_TEXT");
    }
    if (issues.length === 0 && !contractText.trim()) {
      warnings.add("MISSING_CONTRACT_TEXT");
    }

    const warningList = warnings.list();
    let partial = partialFromWarnings(warningList, captured);    if (issues.some((issue) => !issue.quote || !issue.quote_verified)) {
      partial = true;
    }
    if (issues.length === 0 && !contractText.trim()) partial = true;

    let risk = "unknown";
    if (counts.high > 0) {
      risk = "high";
    } else if (partial) {
      risk = "unknown";
    } else if (counts.medium > 0) {
      risk = "medium";
    } else {
      risk = "low";
    }

    const inputRisk = safeTrimmed(summaryInput?.risk_level).toLowerCase();
    if (
      inputRisk &&
      ["high", "medium", "low", "unknown"].includes(inputRisk) &&
      inputRisk !== risk
    ) {
      warnings.add("SUMMARY_RISK_RECOMPUTED");
    }

    let oneLiner = "";
    if (partial) {
      oneLiner =
        counts.high > 0
          ? `结果不完整，风险待核验；已识别 ${counts.total} 条问题，其中 ${counts.high} 条高风险。`
          : `结果不完整，风险待核验；已识别 ${counts.total} 条问题，缺失或未校验项需人工复核。`;
    } else if (counts.total > 0) {
      oneLiner =
        safeOneLiner(summaryInput?.one_liner, counts) ||
        `本次初审发现 ${counts.total} 条问题，其中 ${counts.high} 条高风险、${counts.medium} 条中风险、${counts.low} 条低风险。`;
    } else {
      oneLiner = "未发现可明确判断的问题；这不等于合同没有风险，仍需人工复核。";
    }

    const result = {
      issues,
      summary: {
        risk_level: risk,
        one_liner: oneLiner,
        counts,
      },
      old_law: oldLaw,
      counterparty,
      meta: null,
      disclaimer: STANDARD_DISCLAIMER,
    };
    if (contract) result.contract = contract;
    if (captured.taskId) result.task_id = captured.taskId;
    return { result, partial };
  }

  function normalizeDegraded(extracted, captured, warnings, context) {
    const rawText = safeText(extracted.rawText);
    if (rawText.trim()) warnings.add("RAW_TEXT_DEGRADED");
    const contract = normalizeContract(captured.contract, context);
    const result = {
      issues: [],
      summary: {
        risk_level: "unknown",
        one_liner: rawText.trim()
          ? "未获得可用的结构化审查结果，已保留原始输出；风险与引用均待核验。"
          : "未获得可用的审查结果，风险待核验。",
        counts: { high: 0, medium: 0, low: 0, total: 0 },
      },
      old_law: [],
      counterparty: null,
      meta: null,
      disclaimer: STANDARD_DISCLAIMER,
    };
    if (contract) result.contract = contract;
    if (captured.taskId) result.task_id = captured.taskId;
    if (rawText.trim()) result.raw_text = rawText;
    return { result, partial: true };
  }

  function createErrorEnvelope(code) {
    const messages = {
      INVALID_JSON: "输入不是有效的 JSON。",
      INVALID_INPUT: "输入必须是 JSON 对象，且格式符合工具约定。",
      INVALID_ARGUMENT: "命令行参数无效。",
      INPUT_READ_FAILED: "无法读取标准输入。",
      INTERNAL_ERROR: "处理失败，未生成审查结果。",
    };
    const safeCode =
      typeof code === "string" && WARNING_PATTERN.test(code)
        ? code
        : "INTERNAL_ERROR";
    const message = messages[safeCode] || messages.INTERNAL_ERROR;
    const meta = {
      schema_version: SCHEMA_VERSION,
      partial: true,
      warnings: [safeCode],
    };
    const result = {
      issues: [],
      summary: {
        risk_level: "unknown",
        one_liner: message,
        counts: { high: 0, medium: 0, low: 0, total: 0 },
      },
      old_law: [],
      counterparty: null,
      meta,
      disclaimer: STANDARD_DISCLAIMER,
      error: { code: safeCode, message },
    };
    return {
      result_json: result,
      markdown: renderMarkdown(result),
      url: "",
      meta,
    };
  }

  function normalizeContractReview(payload, contractText, context) {
    try {
      const warningsStore = createWarnings();
      const warnings = {
        add: warningsStore.add,
        list: warningsStore.list,
      };
      let text = "";
      if (typeof contractText === "string") {
        text = contractText;
      } else if (contractText !== undefined && contractText !== null) {
        warnings.add("INVALID_CONTRACT_TEXT");
      }
      const contextValue = isPlainObject(context) ? context : {};
      const captured = {
        meta: {},
        url: "",
        contract: null,
        taskId: "",
        partial: contextValue.partial === true,
      };
      if (
        contextValue.mode === "demo" ||
        contextValue.mode === "api" ||
        contextValue.mode === "unknown"
      ) {
        captured.meta.mode = contextValue.mode;
      }
      if (isPlainObject(contextValue.contract)) {
        captured.contract = { ...contextValue.contract };
      }
      const extracted = extractPayload(payload, captured, warnings, 0);
      let normalized;
      if (extracted.kind === "structured") {
        normalized = normalizeStructured(
          extracted.value,
          text,
          captured,
          warnings,
          contextValue,
        );
      } else {
        normalized = normalizeDegraded(
          extracted,
          captured,
          warnings,
          contextValue,
        );
      }
      const warningList = warnings.list();
      const partial = normalized.partial === true;
      const meta = buildMeta(captured, warningList, partial);
      normalized.result.meta = meta;
      normalized.result.disclaimer = STANDARD_DISCLAIMER;
      return {
        result_json: normalized.result,
        markdown: renderMarkdown(normalized.result),
        url: captured.url,
        meta,
      };
    } catch {
      return createErrorEnvelope("INTERNAL_ERROR");
    }
  }

  return {
    SCHEMA_VERSION,
    STANDARD_DISCLAIMER,
    MAX_UNWRAP_DEPTH,
    normalizeContractReview,
    renderMarkdown,
    createErrorEnvelope,
  };
});
