/*
 * contract-review-policy-core.js
 *
 * 合同评审第 0 步的共享纯规则模块。
 *
 * 约束：
 * - 只读取调用者传入的制度 DB，不写制度数据、不访问网络、不读全局变量。
 * - 责任矩阵、条款、流程和清单均来自 DB；本文件不内置完整矩阵或条款正文。
 * - 判断顺序沿用独立指引页原 compute：review_default + 重大/担保 + 用户选择。
 * - 类别必须由调用者显式传入；空类别不生成结论，“未列明”也必须显式选择。
 * - guarantee 只使用调用者显式传入的布尔值；类别 guarantee_default 仅通过
 *   getCategoryDefaults / createGuidanceSession 作为 UI 初始默认，不在此处推断。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ContractReviewPolicyCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const REPORT_LABELS = Object.freeze({
    none: "无需上报",
    company: "上报公司审批",
    group: "上报集团公司/股份公司审批",
  });
  const METHOD_LABELS = Object.freeze({
    auto: "自动判断",
    online: "线上评审",
    meeting: "会议评审",
  });
  const APPROVAL_SEQUENCE = Object.freeze([
    "承办部门",
    "参评部门",
    "法律合规部门",
    "首席合规官",
    "分管领导",
    "总经理",
    "法定代表人",
  ]);
  // 与独立指引页保持一致的制度条款索引；具体条款正文仍从 DB.clauses 读取。
  const DEFAULT_RELATED_CLAUSE_IDS = Object.freeze([
    "CL-012",
    "CL-013",
    "CL-014",
    "CL-015",
    "CL-016",
    "CL-017",
    "CL-018",
    "CL-026",
    "CL-033",
    "CL-034",
    "CL-036",
    "CL-040",
  ]);
  const DEFAULT_DISCLAIMER =
    "本页只做流程指引，不替代正式制度，也不构成法律意见；涉及重大、担保、投资等事项，请由法律合规部门和执业律师复核。";
  const PROCESS_ESCALATION_STEP = 9;

  function isPlainObject(value) {
    return (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.prototype.toString.call(value) === "[object Object]"
    );
  }

  function asArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function stringValue(value, fallback = "") {
    return typeof value === "string" ? value : fallback;
  }

  function categoryKey(value) {
    if (value === null || value === undefined) return "";
    return String(value).trim();
  }

  function isDbUsable(db) {
    return (
      isPlainObject(db) &&
      Array.isArray(db.responsibility_matrix) &&
      db.responsibility_matrix.some(
        (row) => isPlainObject(row) && categoryKey(row.category_no) !== "",
      )
    );
  }

  function getCategory(db, categoryNo) {
    const key = categoryKey(categoryNo);
    if (!key || !isDbUsable(db)) return null;
    return (
      db.responsibility_matrix.find(
        (row) => isPlainObject(row) && categoryKey(row.category_no) === key,
      ) || null
    );
  }

  function categoryLabel(category) {
    if (!isPlainObject(category)) return "";
    const name = stringValue(category.category, "未命名类别");
    return categoryKey(category.category_no) === "0"
      ? name
      : `${categoryKey(category.category_no)}. ${name}`;
  }

  function listCategories(db) {
    if (!isDbUsable(db)) return [];
    const groups = [];
    const byLead = new Map();
    for (const row of db.responsibility_matrix) {
      if (!isPlainObject(row)) continue;
      const key = categoryKey(row.category_no);
      if (key === "") continue;
      const lead = stringValue(row.lead_role, "未列明牵头部门");
      if (!byLead.has(lead)) {
        byLead.set(lead, []);
        groups.push(lead);
      }
      byLead.get(lead).push({
        categoryNo: key,
        label: categoryLabel(row),
        category: stringValue(row.category),
        leadRole: lead,
        reviewDefault: stringValue(row.review_default),
        guaranteeDefault: row.guarantee_default === true,
      });
    }
    return groups.map((lead) => ({ lead, items: byLead.get(lead) }));
  }

  function defaultMethodLabel(category) {
    const value = stringValue(category?.review_default);
    if (value === "meeting_required") return "默认：必须召开评审会";
    if (value === "meeting_if_major") return "默认：按重大/复杂程度判断";
    return "默认：线上评审";
  }

  function getCategoryDefaults(db, categoryNo) {
    const category = getCategory(db, categoryNo);
    if (!category) {
      return {
        ok: false,
        code: categoryKey(categoryNo) ? "CATEGORY_NOT_FOUND" : "CATEGORY_REQUIRED",
        message: categoryKey(categoryNo)
          ? "所选类别未在制度库中列明。"
          : "请选择合同类别。",
      };
    }
    return {
      ok: true,
      categoryNo: categoryKey(category.category_no),
      category,
      categoryLabel: categoryLabel(category),
      leadRole: stringValue(category.lead_role),
      reviewDefault: stringValue(category.review_default),
      methodLabel: defaultMethodLabel(category),
      guaranteeDefault: category.guarantee_default === true,
    };
  }

  function positiveNumber(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : fallback;
  }

  function buildProcessSteps(db, report) {
    const steps = asArray(db?.process_steps).filter(isPlainObject);
    if (report === "none") {
      return steps.filter(
        (step) => Number(step.step) !== PROCESS_ESCALATION_STEP,
      );
    }
    return steps.slice();
  }

  function buildCitations(db, clauseIds) {
    const clauses = asArray(db?.clauses).filter(isPlainObject);
    const configuredIds =
      (Array.isArray(clauseIds) && clauseIds.length ? clauseIds : null) ||
      (Array.isArray(db?.reference_clause_ids) && db.reference_clause_ids.length
        ? db.reference_clause_ids
        : null) ||
      (Array.isArray(db?.meta?.reference_clause_ids) &&
      db.meta.reference_clause_ids.length
        ? db.meta.reference_clause_ids
        : null) ||
      DEFAULT_RELATED_CLAUSE_IDS;
    const byId = new Map(clauses.map((clause) => [String(clause.id), clause]));
    const seen = new Set();
    const result = [];
    for (const id of configuredIds) {
      const key = String(id);
      if (seen.has(key)) continue;
      seen.add(key);
      const clause = byId.get(key);
      if (!clause) continue;
      result.push({
        id: key,
        article: stringValue(clause.article),
        topic: stringValue(clause.topic),
        text: stringValue(clause.text),
        chapter: stringValue(clause.chapter),
      });
    }
    return result;
  }

  function buildChecklist(db) {
    return asArray(db?.review_checklist)
      .filter(isPlainObject)
      .map((item) => ({
        id: stringValue(item.id),
        seq: item.seq,
        item: stringValue(item.item),
        sourceArticle: stringValue(item.source_article),
      }));
  }

  function computePolicy(db, input = {}) {
    if (!isDbUsable(db)) {
      return {
        ok: false,
        code: "DATA_UNAVAILABLE",
        message: "制度数据未加载或格式不完整，可跳过第 0 步继续审查。",
      };
    }
    const requestedCategory = categoryKey(input?.categoryNo);
    if (!requestedCategory) {
      return {
        ok: false,
        code: "CATEGORY_REQUIRED",
        message: "请选择合同类别；未选择不生成结论。",
      };
    }
    const category = getCategory(db, requestedCategory);
    if (!category) {
      return {
        ok: false,
        code: "CATEGORY_NOT_FOUND",
        message: "所选类别未在制度库中列明；请重新选择，或跳过第 0 步。",
      };
    }
    const report = Object.hasOwn(REPORT_LABELS, input?.report)
      ? input.report
      : "none";
    const method = Object.hasOwn(METHOD_LABELS, input?.method)
      ? input.method
      : "auto";
    const major = input?.major === true;
    // 只使用显式输入，不读取 category.guarantee_default 推断担保。
    const guarantee = input?.guarantee === true;

    const ruleMeeting = stringValue(category.review_default) === "meeting_required";
    const trigger = ruleMeeting || major || guarantee;
    const conflict = method === "online" && trigger;
    const meeting =
      method === "meeting" || (method === "auto" && trigger) || conflict;

    const reasons = [];
    if (ruleMeeting) {
      reasons.push(
        "该合同类别属于制度明确要求先召开评审会的重大经济合同（第十七条）",
      );
    }
    if (guarantee) {
      reasons.push(
        "涉及资产抵押、质押、担保或再担保，属于应先召开评审会的重大经济合同（第十七条）",
      );
    }
    if (major) {
      reasons.push(
        "你标记为重大、复杂、存在争议或潜在违约风险，应先召开评审会研究（第十七条）",
      );
    }
    if (method === "meeting" && !trigger) {
      reasons.push(
        "你选择主动召开评审会；制度允许分管领导或首席合规官决定增加评审安排",
      );
    }
    if (method === "online" && trigger) {
      reasons.push(
        "注意：制度要求先召开评审会，不能仅以线上评审替代（第十七条）",
      );
    }

    const reportLabel = REPORT_LABELS[report];
    const approval = APPROVAL_SEQUENCE.slice();
    if (report === "company") approval.push(REPORT_LABELS.company);
    if (report === "group") approval.push(REPORT_LABELS.group);

    const meetingLeadDays = positiveNumber(
      db?.rules?.meeting?.materials_lead_time_working_days,
      3,
    );
    const onlineDays = positiveNumber(
      db?.rules?.online?.signoff_working_days,
      3,
    );
    const timeline = meeting
      ? `会议材料提前 ${meetingLeadDays} 个工作日分发；线上意见 ${onlineDays} 个工作日内签署`
      : `参评部门 ${onlineDays} 个工作日内签署线上评审意见`;

    const processSteps = buildProcessSteps(db, report);
    const citations = buildCitations(db, input?.clauseIds);
    const checklist = buildChecklist(db);
    const warnings = [];
    if (!citations.length) warnings.push("制度条款引用未在 DB 中找到。");
    if (!processSteps.length) warnings.push("评审流程未在 DB 中找到。");
    if (!checklist.length) warnings.push("评审清单未在 DB 中找到。");

    return {
      ok: true,
      dbLoaded: true,
      category,
      categoryNo: categoryKey(category.category_no),
      categoryLabel: categoryLabel(category),
      categoryName: stringValue(category.category),
      major,
      guarantee,
      guaranteeDefault: category.guarantee_default === true,
      report,
      method,
      reportLabel,
      methodLabel: meeting ? "会议评审 + 线上流程" : "线上评审",
      ruleMeeting,
      trigger,
      conflict,
      meeting,
      reasons,
      lead: stringValue(category.lead_role),
      approval: approval.join(" → "),
      approvalSteps: approval,
      timeline,
      meetingLeadDays,
      onlineDays,
      processSteps,
      citations,
      checklist,
      disclaimer: stringValue(db?.meta?.disclaimer, DEFAULT_DISCLAIMER),
      warnings,
    };
  }

  /*
   * 第 0 步的纯状态机。初始类别为空；条件变更会清空预览与确认状态；
   * 生成预览前不可确认；跳过不依赖预览。
   */
  function createGuidanceSession(db) {
    let state = {
      categoryNo: "",
      major: false,
      guarantee: false,
      report: "none",
      method: "auto",
      preview: null,
      confirmed: false,
      message: "",
    };

    function invalidate(message) {
      state.preview = null;
      state.confirmed = false;
      state.message = message || "条件已变更，请重新生成预览。";
    }

    function setCategory(value) {
      const key = categoryKey(value);
      state.categoryNo = key;
      const category = key ? getCategory(db, key) : null;
      state.guarantee = category ? category.guarantee_default === true : false;
      invalidate(key ? "条件已变更，请重新生成预览。" : "请选择合同类别。");
    }

    function setMajor(value) {
      state.major = value === true;
      invalidate();
    }

    function setGuarantee(value) {
      state.guarantee = value === true;
      invalidate();
    }

    function setReport(value) {
      state.report = Object.hasOwn(REPORT_LABELS, value) ? value : "none";
      invalidate();
    }

    function setMethod(value) {
      state.method = Object.hasOwn(METHOD_LABELS, value) ? value : "auto";
      invalidate();
    }

    function generate() {
      const result = computePolicy(db, {
        categoryNo: state.categoryNo,
        major: state.major,
        guarantee: state.guarantee,
        report: state.report,
        method: state.method,
      });
      state.confirmed = false;
      if (result.ok) {
        state.preview = result;
        state.message = "";
      } else {
        state.preview = null;
        state.message = result.message;
      }
      return result;
    }

    function confirm() {
      if (!state.preview) {
        return {
          ok: false,
          code: "PREVIEW_REQUIRED",
          message: "请先选择类别并生成预览，再确认继续。",
        };
      }
      state.confirmed = true;
      return { ok: true, preview: state.preview };
    }

    function skip() {
      state.confirmed = false;
      return { ok: true, skipped: true };
    }

    function reset() {
      state = {
        categoryNo: "",
        major: false,
        guarantee: false,
        report: "none",
        method: "auto",
        preview: null,
        confirmed: false,
        message: "",
      };
    }

    function getState() {
      return {
        categoryNo: state.categoryNo,
        major: state.major,
        guarantee: state.guarantee,
        report: state.report,
        method: state.method,
        preview: state.preview,
        confirmed: state.confirmed,
        canConfirm: !!state.preview,
        message: state.message,
      };
    }

    return {
      setCategory,
      setMajor,
      setGuarantee,
      setReport,
      setMethod,
      generate,
      confirm,
      skip,
      reset,
      getState,
    };
  }

  return {
    REPORT_LABELS,
    METHOD_LABELS,
    DEFAULT_RELATED_CLAUSE_IDS,
    DEFAULT_DISCLAIMER,
    isDbUsable,
    categoryLabel,
    listCategories,
    getCategory,
    getCategoryDefaults,
    defaultMethodLabel,
    buildProcessSteps,
    buildCitations,
    buildChecklist,
    computePolicy,
    createGuidanceSession,
  };
});
