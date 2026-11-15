import assert from "node:assert/strict";
import http from "node:http";
import { access, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import vm from "node:vm";

import {
  createLocalReviewServer,
  HOST,
} from "../../运行文件/tools/local_contract_review_server.mjs";

const TEST_ROOT = fileURLToPath(new URL("../", import.meta.url));
const CORE_PATH = fileURLToPath(
  new URL("../../运行文件/demo/contract-review-policy-core.js", import.meta.url),
);
const GUIDE_PATH = fileURLToPath(
  new URL("../../运行文件/demo/合同评审流程指引.html", import.meta.url),
);
const MAIN_PATH = fileURLToPath(
  new URL("../../运行文件/demo/合同审查工作台.html", import.meta.url),
);

const CORE_SOURCE = await readFile(CORE_PATH, "utf8");
const GUIDE_HTML = await readFile(GUIDE_PATH, "utf8");
const MAIN_HTML = await readFile(MAIN_PATH, "utf8");
const POLICY_DB_PATH = fileURLToPath(
  new URL("../../运行文件/data/合同评审制度库.js", import.meta.url),
);

const CLAUSE_IDS = [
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
];

function fixtureDb() {
  return {
    meta: {
      disclaimer: "虚构制度库声明：本指引不构成法律意见。",
    },
    responsibility_matrix: [
      {
        category_no: 0,
        category: "未列明",
        lead_role: "法律合规部门",
        review_default: "meeting_if_major",
        guarantee_default: false,
      },
      {
        category_no: 5,
        category: "项目投资协议",
        lead_role: "经营开发部门",
        review_default: "meeting_required",
        guarantee_default: false,
      },
      {
        category_no: 16,
        category: "融资租赁（虚构）",
        lead_role: "财务金融部门",
        review_default: "meeting_if_major",
        guarantee_default: true,
      },
      {
        category_no: 28,
        category: "工程物资采购",
        lead_role: "商务管理部门",
        review_default: "online",
        guarantee_default: false,
      },
    ],
    clauses: [
      {
        id: "CL-001",
        article: "第一条",
        topic: "未引用条款",
        text: "条款正文-CL-001",
        chapter: "总则",
      },
      ...CLAUSE_IDS.map((id, index) => ({
        id,
        article: `第${index + 12}条`,
        topic: `虚构评审条款 ${index + 1}`,
        text: `条款正文-${id}`,
        chapter: index < 7 ? "评审" : "归档与责任",
      })),
    ],
    review_checklist: Array.from({ length: 9 }, (_, index) => ({
      id: `CHECK-${index + 1}`,
      seq: index + 1,
      item: `虚构评审内容 ${index + 1}`,
      source_article: `第${index + 12}条`,
    })),
    process_steps: Array.from({ length: 9 }, (_, index) => ({
      step: index + 1,
      name: `流程${index + 1} 虚构步骤`,
      owner_role: `虚构责任角色 ${index + 1}`,
      output: `虚构输出 ${index + 1}`,
      source: `第十八条`,
    })),
    rules: {
      meeting: {
        host: "虚构会议主持",
        organizer: "虚构会议组织",
        materials_lead_time_working_days: 3,
        minutes_name: "虚构会议纪要",
        sequence: "虚构会议顺序",
        participants_rule: "虚构参评部门规则",
      },
      online: {
        signoff_working_days: 3,
        opinion_standard: "虚构线上意见标准",
        objection_rule: "虚构异议规则",
        prohibited_opinions: ["仅同意", "无意见"],
      },
      archival: {
        after_signing_working_days: 15,
        monthly_deadline: "虚构月度归档要求",
        quarterly_deadline: "虚构季度归档要求",
        stamp_tax: "虚构印花税要求",
      },
      escalation: {
        company_approval_conditions: ["虚构上报公司情形"],
        group_approval_note: "虚构集团名义说明",
        materials_required: "虚构随附材料",
      },
      accountability: {
        trigger: "虚构问责触发条件",
        consequence: "虚构问责后果",
        source_article: "第四十条",
      },
    },
  };
}

function loadCoreInVm() {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(CORE_SOURCE, sandbox, { filename: CORE_PATH });
  return sandbox.ContractReviewPolicyCore;
}

const CORE = loadCoreInVm();

function compute(overrides = {}) {
  return CORE.computePolicy(fixtureDb(), {
    categoryNo: "28",
    major: false,
    guarantee: false,
    report: "none",
    method: "auto",
    ...overrides,
  });
}

test("共享模块在 VM 中只依赖调用者传入的 DB，空类别不出结论", () => {
  assert.equal(typeof CORE.computePolicy, "function");
  assert.equal(typeof CORE.createGuidanceSession, "function");

  const empty = CORE.computePolicy(fixtureDb(), { categoryNo: "" });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, "CATEGORY_REQUIRED");
  assert.match(empty.message, /未选择不生成结论/);

  const noDb = CORE.computePolicy(null, { categoryNo: "5" });
  assert.equal(noDb.ok, false);
  assert.equal(noDb.code, "DATA_UNAVAILABLE");

  const brokenDb = CORE.computePolicy(
    { responsibility_matrix: [] },
    { categoryNo: "5" },
  );
  assert.equal(brokenDb.ok, false);
  assert.equal(brokenDb.code, "DATA_UNAVAILABLE");
});

test("会议、线上与牵头部门沿用原 compute 判断", () => {
  const meeting = compute({ categoryNo: "5" });
  assert.equal(meeting.ok, true);
  assert.equal(meeting.meeting, true);
  assert.equal(meeting.conflict, false);
  assert.equal(meeting.methodLabel, "会议评审 + 线上流程");
  assert.equal(meeting.lead, "经营开发部门");
  assert.equal(meeting.reportLabel, "无需上报");
  assert.match(meeting.reasons.join("\n"), /第十七条/);
  assert.equal(meeting.processSteps.length, 8);

  const online = compute({ categoryNo: "28" });
  assert.equal(online.ok, true);
  assert.equal(online.meeting, false);
  assert.equal(online.conflict, false);
  assert.equal(online.methodLabel, "线上评审");
  assert.equal(online.lead, "商务管理部门");
  assert.match(online.timeline, /3 个工作日/);
  assert.equal(online.processSteps.length, 8);
});

test("用户选线上但触发会议条件时给出冲突并按会议", () => {
  const conflict = compute({
    categoryNo: "16",
    guarantee: true,
    method: "online",
  });
  assert.equal(conflict.ok, true);
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.meeting, true);
  assert.match(conflict.reasons.join("\n"), /不能仅以线上评审替代/);
});

test("类别 16 的 guarantee_default 仅是默认值，显式同条件比较不把融资类一律视为担保", () => {
  const defaults = CORE.getCategoryDefaults(fixtureDb(), "16");
  assert.equal(defaults.ok, true);
  assert.equal(defaults.guaranteeDefault, true);

  const explicitFalse = compute({
    categoryNo: "16",
    guarantee: false,
    method: "auto",
  });
  assert.equal(explicitFalse.guarantee, false);
  assert.equal(explicitFalse.guaranteeDefault, true);
  assert.equal(explicitFalse.trigger, false);
  assert.doesNotMatch(explicitFalse.reasons.join("\n"), /担保或再担保/);

  const explicitTrue = compute({
    categoryNo: "16",
    guarantee: true,
    method: "auto",
  });
  assert.equal(explicitTrue.trigger, true);
  assert.match(explicitTrue.reasons.join("\n"), /担保或再担保/);
});

test("未列明只能显式选择，不回退到类别 0", () => {
  const unlisted = compute({ categoryNo: "0" });
  assert.equal(unlisted.ok, true);
  assert.equal(unlisted.categoryNo, "0");
  assert.equal(unlisted.categoryName, "未列明");
  assert.equal(unlisted.lead, "法律合规部门");

  const empty = compute({ categoryNo: "" });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, "CATEGORY_REQUIRED");
});

test("上报时审批路径追加节点且流程含第 9 步，不上报时为基础 8 步", () => {
  const company = compute({ categoryNo: "28", report: "company" });
  assert.equal(company.processSteps.length, 9);
  assert.equal(company.processSteps.at(-1).step, 9);
  assert.equal(company.reportLabel, "上报公司审批");
  assert.match(company.approval, /上报公司审批$/);

  const group = compute({ categoryNo: "28", report: "group" });
  assert.equal(group.processSteps.length, 9);
  assert.equal(group.reportLabel, "上报集团公司/股份公司审批");
  assert.match(group.approval, /上报集团公司\/股份公司审批$/);

  const none = compute({ categoryNo: "28", report: "none" });
  assert.equal(none.processSteps.length, 8);
  assert.equal(none.processSteps.some((step) => step.step === 9), false);
  assert.doesNotMatch(none.approval, /上报/);
});

test("制度条款引用来自 DB，条款正文变化会反映到结果", () => {
  const db = fixtureDb();
  db.clauses.find((clause) => clause.id === "CL-012").text =
    "FIXTURE-CLAUSE-TEXT-CHANGED";
  const result = CORE.computePolicy(db, {
    categoryNo: "5",
    method: "auto",
  });
  assert.equal(result.ok, true);
  assert.equal(result.citations.length, 12);
  assert.ok(
    result.citations.some(
      (clause) =>
        clause.id === "CL-012" &&
        clause.text === "FIXTURE-CLAUSE-TEXT-CHANGED",
    ),
  );
  assert.equal(result.checklist.length, 9);
  assert.match(result.disclaimer, /不构成法律意见/);
});

test("第 0 步状态机：初始空类别、生成前不可确认、条件变更清空确认", () => {
  const session = CORE.createGuidanceSession(fixtureDb());
  let state = session.getState();
  assert.equal(state.categoryNo, "");
  assert.equal(state.preview, null);
  assert.equal(state.canConfirm, false);

  const emptyGenerate = session.generate();
  assert.equal(emptyGenerate.ok, false);
  assert.equal(emptyGenerate.code, "CATEGORY_REQUIRED");
  assert.equal(session.getState().preview, null);

  const beforePreview = session.confirm();
  assert.equal(beforePreview.ok, false);
  assert.equal(beforePreview.code, "PREVIEW_REQUIRED");

  session.setCategory("28");
  assert.equal(session.getState().categoryNo, "28");
  assert.equal(session.generate().ok, true);
  assert.equal(session.getState().canConfirm, true);
  assert.equal(session.confirm().ok, true);

  session.setMajor(true);
  state = session.getState();
  assert.equal(state.preview, null);
  assert.equal(state.canConfirm, false);
  assert.equal(session.confirm().ok, false);

  assert.equal(session.skip().ok, true);
  assert.equal(session.getState().categoryNo, "28");
});

test("第 0 步状态机：类别 16 默认担保、显式取消担保、显式未列明", () => {
  const session = CORE.createGuidanceSession(fixtureDb());
  session.setCategory("16");
  assert.equal(session.getState().guarantee, true);

  session.setGuarantee(false);
  assert.equal(session.generate().ok, true);
  assert.equal(session.getState().preview.guarantee, false);
  assert.equal(session.getState().preview.trigger, false);

  session.setCategory("0");
  assert.equal(session.generate().ok, true);
  assert.equal(session.getState().preview.categoryName, "未列明");

  session.reset();
  assert.equal(session.getState().categoryNo, "");
  assert.equal(session.getState().preview, null);
});

/* ---------------- minimal DOM stub for page scripts ---------------- */

class StubClassList {
  constructor(owner) {
    this.owner = owner;
    this.values = new Set();
  }
  add(name) {
    this.values.add(name);
  }
  remove(name) {
    this.values.delete(name);
  }
  contains(name) {
    return this.values.has(name);
  }
  toggle(name, force) {
    const next = force === undefined ? !this.values.has(name) : !!force;
    if (next) this.values.add(name);
    else this.values.delete(name);
    return next;
  }
  toString() {
    return [...this.values].join(" ");
  }
}

class StubElement {
  constructor(id = "", tag = "div") {
    this.id = id;
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.classList = new StubClassList(this);
    this.dataset = {};
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.textContent = "";
    this._value = "";
    this._innerHTML = "";
    this._listeners = new Map();
  }
  get value() {
    return this._value;
  }
  set value(next) {
    this._value = String(next);
  }
  get innerHTML() {
    return this._innerHTML;
  }
  set innerHTML(next) {
    this._innerHTML = String(next);
    this.children = [];
  }
  appendChild(child) {
    this.children.push(child);
    return child;
  }
  addEventListener(type, listener) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(listener);
  }
  fire(type, event = {}) {
    for (const listener of this._listeners.get(type) || []) {
      listener({ target: this, ...event });
    }
  }
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  scrollIntoView() {}
  focus() {}
  remove() {}
  click() {
    this.fire("click");
  }
}

function makeDocument({ elements, screens = [], focusInputs = [], quick = [] }) {
  const byId = new Map();
  for (const [id, tag] of Object.entries(elements)) {
    byId.set(id, new StubElement(id, tag));
  }
  const listeners = new Map();
  const document = {
    body: new StubElement("body", "body"),
    getElementById(id) {
      return byId.get(id) || null;
    },
    querySelector(selector) {
      if (selector.startsWith("#") && !selector.includes(" ")) {
        return byId.get(selector.slice(1)) || null;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === ".screen") return screens;
      if (selector === "#focus-chips input:checked") {
        return focusInputs.filter((input) => input.checked);
      }
      if (selector === ".quick") return quick;
      if (selector.startsWith("#result input")) return [];
      return [];
    },
    createElement(tag) {
      return new StubElement("", tag);
    },
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(listener);
    },
    fire(type, event = {}) {
      for (const listener of listeners.get(type) || []) {
        listener({ target: document, ...event });
      }
    },
  };
  return document;
}

function extractInlineScript(html, needle) {
  const matches = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
  const match = matches.find((item) => item[1].includes(needle));
  assert.ok(match, `找不到包含 ${needle} 的内联脚本`);
  return match[1];
}

function makeSandbox({ document, db, core }) {
  const window = {
    CONTRACT_REVIEW_POLICY: db,
    ContractReviewPolicyCore: core,
    print() {},
    scrollTo() {},
    confirm() {
      return true;
    },
    matchMedia() {
      return { matches: false };
    },
  };
  const sandbox = {
    window,
    document,
    console,
    // 页面脚本只用定时器做 toast 自动隐藏；测试中不保留活动计时器。
    setTimeout: () => 0,
    clearTimeout: () => {},
    navigator: { clipboard: { writeText: async () => {} } },
    location: { protocol: "file:", hostname: "" },
    URL: { createObjectURL: () => "blob:fixture", revokeObjectURL() {} },
    Blob: class Blob {},
  };
  vm.createContext(sandbox);
  return sandbox;
}

function setupGuide() {
  const elements = {
    category: "select",
    "category-meta": "div",
    major: "input",
    guarantee: "input",
    report: "select",
    method: "select",
    result: "section",
    "clause-search": "input",
    "clause-list": "div",
    "btn-generate": "button",
    "btn-reset": "button",
    "btn-about": "button",
    "btn-close-about": "button",
    "modal-about": "div",
    toast: "div",
  };
  const document = makeDocument({
    elements,
    quick: ["5", "6", "28"].map((value) => {
      const button = new StubElement("", "button");
      button.dataset.quick = value;
      return button;
    }),
  });
  document.getElementById("category").value = "5";
  document.getElementById("report").value = "none";
  document.getElementById("method").value = "auto";
  document.getElementById("clause-search").value = "";
  const sandbox = makeSandbox({ document, db: fixtureDb(), core: CORE });
  return { sandbox, document };
}

function initGuide() {
  const { sandbox, document } = setupGuide();
  vm.runInContext(
    extractInlineScript(GUIDE_HTML, "const CORE = window.ContractReviewPolicyCore"),
    sandbox,
    { filename: GUIDE_PATH },
  );
  document.fire("DOMContentLoaded");
  return { sandbox, document };
}

test("独立指引页通过适配层保持原输出：9 项清单、12 条引用、基础 8 步", () => {
  const { document } = initGuide();
  const result = document.getElementById("result");

  assert.equal(document.getElementById("category").value, "5");
  assert.match(result.innerHTML, /必须评审 · 会议评审 \+ 线上流程/);
  assert.match(result.innerHTML, /经营开发部门/);
  assert.match(result.innerHTML, /条款正文-CL-012/);
  assert.match(result.innerHTML, /不构成法律意见/);
  assert.equal((result.innerHTML.match(/data-check=/g) || []).length, 9);
  assert.equal((result.innerHTML.match(/class="citation"/g) || []).length, 12);
  assert.equal((result.innerHTML.match(/责任：/g) || []).length, 8);
});

test("独立页：线上、冲突、未列明与上报第 9 步均走共享规则", () => {
  const { document } = initGuide();
  const category = document.getElementById("category");
  const method = document.getElementById("method");
  const report = document.getElementById("report");
  const generate = document.getElementById("btn-generate");
  const result = document.getElementById("result");

  category.value = "28";
  category.fire("change");
  generate.fire("click");
  assert.match(result.innerHTML, /线上评审/);
  assert.doesNotMatch(result.innerHTML, /方式冲突/);
  assert.equal((result.innerHTML.match(/责任：/g) || []).length, 8);

  category.value = "16";
  category.fire("change");
  assert.equal(document.getElementById("guarantee").checked, true);
  method.value = "online";
  generate.fire("click");
  assert.match(result.innerHTML, /方式冲突/);
  assert.match(result.innerHTML, /会议评审 \+ 线上流程/);

  category.value = "0";
  category.fire("change");
  generate.fire("click");
  assert.equal(category.value, "0");
  assert.match(result.innerHTML, /法律合规部门/);

  category.value = "28";
  category.fire("change");
  report.value = "group";
  generate.fire("click");
  assert.match(result.innerHTML, /上报集团公司\/股份公司审批/);
  assert.match(result.innerHTML, /流程9 虚构步骤/);
  assert.equal((result.innerHTML.match(/责任：/g) || []).length, 9);
});

test("独立页缺 DB 或共享模块时给出可理解提示", () => {
  {
    const { document } = setupGuide();
    const sandbox = makeSandbox({ document, db: undefined, core: CORE });
    vm.runInContext(
      extractInlineScript(GUIDE_HTML, "const CORE = window.ContractReviewPolicyCore"),
      sandbox,
      { filename: GUIDE_PATH },
    );
    assert.match(document.body.innerHTML, /数据未加载/);
  }
  {
    const { document } = setupGuide();
    const sandbox = makeSandbox({ document, db: fixtureDb(), core: undefined });
    vm.runInContext(
      extractInlineScript(GUIDE_HTML, "const CORE = window.ContractReviewPolicyCore"),
      sandbox,
      { filename: GUIDE_PATH },
    );
    assert.match(document.body.innerHTML, /规则模块未加载/);
  }
});

/* ---------------- main page step 0 ---------------- */

function setupMain(options = {}) {
  const db = Object.hasOwn(options, "db") ? options.db : fixtureDb();
  const core = Object.hasOwn(options, "core") ? options.core : CORE;
  const screenIds = ["intake", "step0", "progress", "result"];
  const screens = screenIds.map((id) => {
    const element = new StubElement(`screen-${id}`, "section");
    if (id === "intake") element.classList.add("active");
    return element;
  });
  const focusInput = new StubElement("", "input");
  focusInput.value = "payment";
  focusInput.checked = true;
  const elements = {
    "contract-text": "textarea",
    "contract-type": "select",
    stance: "select",
    extra: "textarea",
    "form-error": "div",
    toast: "div",
    "step0-category": "select",
    "step0-category-meta": "div",
    "step0-major": "input",
    "step0-guarantee": "input",
    "step0-report": "select",
    "step0-method": "select",
    "step0-generate": "button",
    "step0-confirm": "button",
    "step0-skip": "button",
    "step0-back": "button",
    "step0-preview": "section",
    "step0-error": "div",
  };
  const document = makeDocument({
    elements,
    screens,
    focusInputs: [focusInput],
  });
  document.getElementById("contract-text").value =
    "虚构合同正文。".repeat(20) + "当前合同 A";
  document.getElementById("contract-type").value = "purchase";
  document.getElementById("stance").value = "party_a";
  document.getElementById("step0-report").value = "none";
  document.getElementById("step0-method").value = "auto";
  const sandbox = makeSandbox({ document, db, core });
  vm.runInContext(
    extractInlineScript(MAIN_HTML, "const POLICY_CORE ="),
    sandbox,
    { filename: MAIN_PATH },
  );
  const hook = sandbox.window.__contractReviewStep0;
  assert.ok(hook, "主页面应暴露第 0 步测试钩子");
  hook._setInputType("text");
  return { sandbox, document, hook, screens };
}

test("主页面第 0 步：类别初始为空，生成前不展示结论且不可确认", () => {
  const { document, hook } = setupMain();
  hook.open();

  const state = hook.getState();
  const sessionState = state.session.getState();
  assert.equal(sessionState.categoryNo, "");
  assert.equal(sessionState.preview, null);
  assert.equal(sessionState.canConfirm, false);
  assert.equal(document.getElementById("step0-category").value, "");
  assert.match(document.getElementById("step0-preview").innerHTML, /不会生成结论/);
  assert.equal(document.getElementById("step0-generate").disabled, true);
  assert.equal(document.getElementById("step0-confirm").disabled, true);
  assert.equal(document.getElementById("step0-category").children.length >= 2, true);
});

test("主页面第 0 步：生成预览后展示会议、审批路径与条款依据，条件变更清空确认", () => {
  const { document, hook } = setupMain();
  hook.open();
  const category = document.getElementById("step0-category");
  category.value = "5";
  hook.getSession().setCategory("5");
  hook.generate();

  const state = hook.getState();
  const sessionState = state.session.getState();
  assert.equal(sessionState.preview.ok, true);
  assert.equal(sessionState.preview.meeting, true);
  assert.equal(sessionState.canConfirm, true);
  assert.equal(document.getElementById("step0-confirm").disabled, false);
  const preview = document.getElementById("step0-preview").innerHTML;
  assert.match(preview, /项目投资协议/);
  assert.match(preview, /会议评审 \+ 线上流程/);
  assert.match(preview, /经营开发部门/);
  assert.match(preview, /承办部门 → 参评部门/);
  assert.match(preview, /条款正文-CL-012/);
  assert.match(preview, /流程8 虚构步骤/);
  assert.doesNotMatch(preview, /流程9 虚构步骤/);

  hook.getSession().setMethod("online");
  const changed = hook.getState().session.getState();
  assert.equal(changed.preview, null);
  assert.equal(changed.canConfirm, false);

  hook.confirm();
  const error = document.getElementById("step0-error");
  assert.equal(error.hidden, false);
  assert.match(error.textContent, /生成预览/);
});

test("主页面第 0 步：继续时读取当前合同文本，返回清理待继续状态", () => {
  const { document, hook, screens } = setupMain();
  hook.open();

  const changedText = "更新后的合同正文。".repeat(10) + "当前合同 B";
  document.getElementById("contract-text").value = changedText;
  const validation = hook.validate();
  assert.equal(validation.ok, true);
  assert.equal(validation.rawText, changedText);

  hook.back();
  assert.equal(hook.getState(), null);
  assert.equal(document.getElementById("step0-category").value, "");
  assert.equal(screens.find((screen) => screen.id === "screen-intake").classList.contains("active"), true);
});

test("主页面第 0 步：未列明需显式选择，类别 16 显式取消担保后不按担保处理", () => {
  const { document, hook } = setupMain();
  hook.open();
  const category = document.getElementById("step0-category");

  category.value = "0";
  hook.getSession().setCategory("0");
  hook.generate();
  assert.equal(hook.getState().session.getState().preview.categoryName, "未列明");
  assert.match(document.getElementById("step0-preview").innerHTML, /未列明/);

  hook.back();
  hook.open();
  category.value = "16";
  hook.getSession().setCategory("16");
  assert.equal(hook.getSession().getState().guarantee, true);
  document.getElementById("step0-guarantee").checked = false;
  hook.getSession().setGuarantee(false);
  hook.generate();
  const explicitFalse = hook.getState().session.getState().preview;
  assert.equal(explicitFalse.guarantee, false);
  assert.equal(explicitFalse.trigger, false);
  assert.doesNotMatch(explicitFalse.reasons.join("\n"), /担保或再担保/);

  hook.getSession().setMethod("online");
  document.getElementById("step0-method").value = "online";
  document.getElementById("step0-guarantee").checked = true;
  hook.getSession().setGuarantee(true);
  hook.generate();
  const conflict = hook.getState().session.getState().preview;
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.meeting, true);
});

test("主页面缺制度库时第 0 步说明原因并保留跳过入口", () => {
  const { document, hook } = setupMain({ db: undefined });
  hook.open();
  assert.equal(hook.getState().session, null);
  assert.equal(document.getElementById("step0-category").disabled, true);
  assert.equal(document.getElementById("step0-skip").disabled, false);
  assert.match(document.getElementById("step0-category-meta").textContent, /未加载/);
  hook.generate();
  const error = document.getElementById("step0-error");
  assert.equal(error.hidden, false);
  assert.match(error.textContent, /跳过/);
});

test("主页面缺数据跳过时仍进入原 P0-3 发送确认，不越过确认", () => {
  const { sandbox, document, hook } = setupMain({ db: undefined });
  hook.open();
  hook._setApiMode("local");
  sandbox.location.protocol = "http:";
  sandbox.location.hostname = "127.0.0.1";
  let confirmCalls = 0;
  sandbox.window.confirm = () => {
    confirmCalls += 1;
    return false;
  };

  hook.skip();

  assert.equal(confirmCalls, 1);
  assert.match(document.getElementById("toast").textContent, /已取消发送/);
  assert.notEqual(hook.getState(), null);
  assert.equal(
    document.querySelectorAll(".screen").find((screen) => screen.id === "screen-step0").classList.contains("active"),
    true,
  );
});

/* ---------------- static server whitelist ---------------- */

function startServer(options, callback) {
  const logs = [];
  const server = createLocalReviewServer({
    provider: {
      configured: false,
      review: async () => {
        throw new Error("静态路由测试不应调用模型");
      },
    },
    logger: { log: (line) => logs.push(line) },
    ...options,
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("服务端口监听超时"));
    }, 2000);
    server.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.listen(0, HOST, async () => {
      clearTimeout(timer);
      try {
        const port = server.address().port;
        resolve(await callback({ server, port, logs }));
      } catch (error) {
        reject(error);
      } finally {
        await new Promise((done) => {
          const closeTimer = setTimeout(done, 1000);
          server.close(() => {
            clearTimeout(closeTimer);
            done();
          });
          server.closeAllConnections?.();
        });
      }
    });
  });
}

function request(port, { method = "GET", path = "/", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: HOST, port, path: encodeURI(path), method, headers, agent: false },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      },
    );
    req.setTimeout(2000, () => req.destroy(new Error("客户端请求超时")));
    req.on("error", reject);
    req.end();
  });
}

async function withStaticServer(options, fn) {
  return startServer(
    {
      dataPath: CORE_PATH,
      ...options,
    },
    fn,
  );
}

test("静态白名单只返回批准的页面、共享规则、制度库及主页面别名", async () => {
  await withStaticServer({}, async ({ port }) => {
    const root = await request(port, { path: "/" });
    assert.equal(root.status, 200);
    assert.match(root.headers["content-type"], /text\/html/);
    assert.match(root.text, /contract-review-policy-core\.js/);
    assert.match(root.text, /\.\.\/data\/合同评审制度库\.js/);

    const mainAlias = await request(port, { path: "/合同审查工作台.html" });
    assert.equal(mainAlias.status, 200);
    assert.match(mainAlias.headers["content-type"], /text\/html/);

    const guide = await request(port, { path: "/合同评审流程指引.html" });
    assert.equal(guide.status, 200);
    assert.match(guide.text, /contract-review-policy-core\.js/);
    assert.match(guide.text, /\.\.\/data\/合同评审制度库\.js/);

    const core = await request(port, { path: "/contract-review-policy-core.js" });
    assert.equal(core.status, 200);
    assert.match(core.headers["content-type"], /javascript/);
    assert.match(core.text, /ContractReviewPolicyCore/);

    const db = await request(port, { path: "/data/合同评审制度库.js" });
    assert.equal(db.status, 200);
    assert.match(db.headers["content-type"], /javascript/);

    for (const response of [root, guide, core, db]) {
      assert.equal(response.headers["access-control-allow-origin"], undefined);
      assert.equal(response.headers["cache-control"], "no-store");
      assert.equal(response.headers["x-content-type-options"], "nosniff");
    }
  });
});

test("静态白名单拒绝目录穿越、其他文件、未知方法与查询串泄漏", async () => {
  await withStaticServer({}, async ({ port, logs }) => {
    const rejectedPaths = [
      "/../data/合同评审制度库.js",
      "/%2e%2e/data/合同评审制度库.js",
      "/data/../合同评审制度库.js",
      "/data/合同评审制度库.js/..",
      "/data/合同评审制度库.json",
      "/data/合同评审制度库.sqlite",
      "/data/",
      "/.env",
      "/tools/local_contract_review_server.mjs",
      "/tests/contract_review_local.test.mjs",
      "/contract-review-policy-core.js/../../.env",
    ];
    for (const path of rejectedPaths) {
      const response = await request(port, { path });
      assert.equal(response.status, 404, path);
    }

    const forbiddenMethods = [
      ["POST", "/contract-review-policy-core.js"],
      ["PUT", "/合同评审流程指引.html"],
      ["DELETE", "/data/合同评审制度库.js"],
      ["PATCH", "/合同审查工作台.html"],
      ["HEAD", "/"],
    ];
    for (const [method, path] of forbiddenMethods) {
      const response = await request(port, { method, path });
      assert.equal(response.status, 405, `${method} ${path}`);
      if (method !== "HEAD") {
        assert.equal(response.json?.error?.code, "METHOD_NOT_ALLOWED");
      }
    }

    await request(port, { path: "/合同评审流程指引.html" });
    await request(port, { path: "/data/合同评审制度库.js" });
    await request(port, {
      path: "/contract-review-policy-core.js?secret=TOPSECRET",
    });
    const joined = logs.join("\n");
    assert.doesNotMatch(joined, /TOPSECRET/);
    assert.match(joined, /GET policy_core 200/);
    assert.match(joined, /GET policy_db 200/);
    assert.match(joined, /GET guide 200/);
  });
});

test("制度库缺失时静态路由安全 404，服务不崩溃", async () => {
  const missingPath = `${TEST_ROOT}.missing-policy-db.js`;
  await startServer(
    {
      dataPath: missingPath,
      corePath: CORE_PATH,
    },
    async ({ port }) => {
      const missing = await request(port, { path: "/data/合同评审制度库.js" });
      assert.equal(missing.status, 404);
      assert.equal(missing.json?.error?.code, "NOT_FOUND");

      const page = await request(port, { path: "/" });
      assert.equal(page.status, 200);
    },
  );
});

test("默认运行包缺少真实制度库时，制度库路由也只是 404，不读取其他文件", async () => {
  // 该 worktree 按任务要求不含 data/；默认路径缺失时只返回安全 404。
  const responseExists = await access(POLICY_DB_PATH)
    .then(() => true)
    .catch(() => false);
  if (responseExists) return;
  await startServer({}, async ({ port }) => {
    const response = await request(port, {
      path: "/data/合同评审制度库.js",
    });
    assert.equal(response.status, 404);
    assert.equal(response.json?.error?.code, "NOT_FOUND");
  });
});
