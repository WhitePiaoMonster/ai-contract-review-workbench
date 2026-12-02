import assert from "node:assert/strict";
import http from "node:http";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import vm from "node:vm";

import {
  createLocalReviewServer,
  HOST,
} from "../../运行文件/tools/local_contract_review_server.mjs";
import {
  MAX_DOCX_UNCOMPRESSED_BYTES,
  MAX_DOCX_XML_BYTES,
  MAX_FILE_BYTES,
  MAX_PDF_PAGES,
  PARSE_TIMEOUT_MS,
  extractDocxTextFromXml,
  finalizeParsedWorkerResult,
  inspectZipDirectory,
  layoutPdfTextItems,
  parseImageBuffer,
  parseLegacyDocViaLocalService,
  parsePdfBuffer,
  readDocxDocumentXml,
} from "../../运行文件/demo/contract-document-parser.mjs";
import {
  MAX_IMAGE_EDGE,
  MAX_IMAGE_PIXELS,
  OCR_MAX_PAGES,
  createTesseractOcrWorker,
  readJpegDimensions,
  readPngDimensions,
  recognizeOcrPages,
  validateImageForOcr,
} from "../../运行文件/demo/contract-document-ocr.mjs";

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

test("主页面真实模式：PDF/DOCX 必须完成本机解析并明确确认，演示占位不能冒充", () => {
  const { sandbox, hook } = setupMain();
  hook._setInputType("file");
  hook._setApiMode("local");
  sandbox.location.protocol = "http:";
  sandbox.location.hostname = "127.0.0.1";

  const baseFile = {
    name: "虚构合同.pdf",
    size: 1024,
    type: "pdf",
    text: "虚构合同正文。".repeat(10),
    parseState: "ready",
    confirmed: false,
    simulated: false,
  };
  hook._setFile({ ...baseFile, parseState: "parsing" });
  assert.match(hook.validate().message, /解析|读取/);

  hook._setFile({ ...baseFile, parseState: "ready", confirmed: false });
  assert.match(hook.validate().message, /核对|确认/);

  hook._setFile({ ...baseFile, parseState: "simulated", confirmed: true, simulated: true });
  assert.match(hook.validate().message, /占位|重新选择/);

  hook._setFile({ ...baseFile, parseState: "ready", confirmed: true });
  const valid = hook.validate();
  assert.equal(valid.ok, true);
  assert.equal(valid.rawText, baseFile.text);

  hook._setApiMode("demo");
  hook._setFile({
    ...baseFile,
    name: "虚构演示.doc",
    type: "doc",
    parseState: "simulated",
    confirmed: true,
    simulated: true,
  });
  assert.equal(hook.validate().ok, true);
  hook._setApiMode("local");

  hook._invalidateFile();
  assert.equal(hook._getFile(), null);
  assert.match(hook.validate().message, /选择/);

  assert.match(MAIN_HTML, /PDF 最多 300 页/);
  assert.match(MAIN_HTML, /解压后最多 50 MiB/);
  assert.match(MAIN_HTML, /单文件最多 10 MiB/);
  assert.match(MAIN_HTML, /正文最多 20,000 字/);
  assert.match(MAIN_HTML, /id="parse-preview-text"/);
  assert.match(MAIN_HTML, /id="parse-confirm"/);
  assert.match(MAIN_HTML, /text\.textContent = result\.text/);
  assert.match(MAIN_HTML, /result\.warnings/);
  assert.match(MAIN_HTML, /OCR 最多 20 页/);
  assert.match(MAIN_HTML, /JPG\/PNG/);
  assert.match(MAIN_HTML, /旧版 \.doc 只送同源本机服务/);
  assert.match(MAIN_HTML, /accept="\.pdf,\.doc,\.docx,\.txt,\.png,\.jpg,\.jpeg"/);
});

test("旧版 .doc 页面只在主动选择后 POST 原始 bytes 到同源本机服务", async () => {
  const bytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3]);
  const requests = [];
  const fakeFetch = async (url, options) => {
    requests.push({ url, options });
    return {
      ok: true,
      async json() {
        return { text: "旧版 Word 正文", warnings: ["旧版 Word 请核对版式"] };
      },
    };
  };
  const file = {
    name: "虚构旧版合同.doc",
    size: bytes.length,
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
  const parsed = await parseLegacyDocViaLocalService(file, { fetch: fakeFetch });

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "/api/document/doc-text");
  assert.equal(requests[0].options.method, "POST");
  assert.equal(requests[0].options.headers["Content-Type"], "application/octet-stream");
  assert.equal(requests[0].options.credentials, "same-origin");
  assert.deepEqual(new Uint8Array(requests[0].options.body), bytes);
  assert.equal(JSON.stringify(requests[0].options).includes("虚构旧版合同"), false);
  assert.equal(parsed.text, "旧版 Word 正文");
  assert.equal(parsed.format, "doc");
  assert.match(parsed.warnings.join("\n"), /版式/);

  await assert.rejects(
    () =>
      parseLegacyDocViaLocalService(
        { ...file, name: "伪装.docx" },
        { fetch: fakeFetch },
      ),
    (error) => error.code === "FILE_TYPE_UNSUPPORTED",
  );
});

function testCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeStoredZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.from(entry.content || "", "utf8");
    const declaredUncompressed = entry.declaredUncompressed ?? data.length;
    const crc32 = entry.crc32 ?? testCrc32(data);
    const flags = entry.flags ?? 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc32 >>> 0, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(declaredUncompressed, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc32 >>> 0, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(declaredUncompressed, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...localParts, centralDirectory, eocd]));
}

test("PDF 文本按页顺序组合，空文字页与页数上限整体拒绝", async () => {
  const pdfBytes = new TextEncoder().encode("%PDF-1.7\n");

  const fakePdf = (numPages, pageItems) => ({
    getDocument: () => ({
      promise: Promise.resolve({
        numPages,
        getPage: async (pageNumber) => ({
          getTextContent: async () => ({ items: pageItems[pageNumber - 1] || [] }),
          cleanup() {},
        }),
      }),
      onPassword: null,
      destroy() {},
    }),
  });

  const parsed = await parsePdfBuffer(pdfBytes, {
    loadPdfJs: async () => fakePdf(2, [
      [{ str: "第一页第一行", transform: [0, 0, 0, 12, 20, 100], width: 72, hasEOL: true }],
      [{ str: "第二页", transform: [0, 0, 0, 12, 20, 100], width: 36, hasEOL: true }],
    ]),
  });
  assert.equal(parsed.pageCount, 2);
  assert.equal(parsed.text, "第一页第一行\n\n第二页");
  assert.match(parsed.warnings.join("\n"), /双栏|表格/);

  await assert.rejects(
    parsePdfBuffer(pdfBytes, {
      loadPdfJs: async () => fakePdf(2, [
        [{ str: "有文字", transform: [0, 0, 0, 12, 20, 100], width: 36, hasEOL: true }],
        [],
      ]),
    }),
    (error) => error.code === "PDF_NO_TEXT_PAGES" && error.pages.includes(2),
  );

  await assert.rejects(
    parsePdfBuffer(pdfBytes, {
      loadPdfJs: async () => fakePdf(MAX_PDF_PAGES + 1, []),
    }),
    (error) => error.code === "PDF_PAGE_LIMIT",
  );

  await assert.rejects(
    parsePdfBuffer(new TextEncoder().encode("not a pdf"), {
      loadPdfJs: async () => fakePdf(1, []),
    }),
    (error) => error.code === "PDF_SIGNATURE",
  );

  await assert.rejects(
    parsePdfBuffer(pdfBytes, {
      loadPdfJs: async () => ({
        getDocument: () => {
          let task;
          const promise = new Promise((_, reject) => {
            setTimeout(() => {
              if (task.onPassword) task.onPassword(() => {}, 1);
              else reject(new Error("未收到密码回调"));
            }, 0);
          });
          task = { promise, onPassword: null, destroy() {} };
          return task;
        },
      }),
    }),
    (error) => error.code === "PDF_PASSWORD" && /密码/.test(error.message),
  );

  const lines = layoutPdfTextItems([
    { str: "左栏", transform: [0, 0, 0, 10, 10, 100], width: 20, hasEOL: false },
    { str: "右栏", transform: [0, 0, 0, 10, 200, 100], width: 20, hasEOL: true },
    { str: "下一行", transform: [0, 0, 0, 10, 10, 84], width: 30, hasEOL: true },
  ]);
  assert.match(lines, /右栏/);
  assert.match(lines, /下一行/);
});

function makePngBytes(width, height) {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return new Uint8Array(bytes);
}

function makeJpegBytes(width, height) {
  const bytes = Buffer.alloc(30);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xc0;
  bytes.writeUInt16BE(17, 4);
  bytes[6] = 8;
  bytes.writeUInt16BE(height, 7);
  bytes.writeUInt16BE(width, 9);
  bytes[bytes.length - 2] = 0xff;
  bytes[bytes.length - 1] = 0xd9;
  return new Uint8Array(bytes);
}

function fakePdfWithPages(pageItems) {
  return {
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: pageItems.length,
        getPage: async (pageNumber) => ({
          pageNumber,
          getTextContent: async () => ({ items: pageItems[pageNumber - 1] || [] }),
          cleanup() {},
        }),
      }),
      onPassword: null,
      destroy() {},
    }),
  };
}

function ocrResultText(text, confidence = 88) {
  return { data: { text, confidence } };
}

test("PDF 混合页：文字层优先，扫描页 OCR 后按原页序合并并提示核对", async () => {
  const pdfBytes = new TextEncoder().encode("%PDF-1.7\n");
  const rendered = [];
  const terminated = [];
  const worker = {
    recognize: async () => ocrResultText("第二页 OCR 正文", 82),
    terminate: async () => terminated.push(1),
  };
  const parsed = await parsePdfBuffer(pdfBytes, {
    ocr: true,
    loadOcrWorker: async () => worker,
    renderPdfPage: async (page) => {
      rendered.push(page.pageNumber);
      return new Uint8Array([1, 2, 3]);
    },
    loadPdfJs: async () =>
      fakePdfWithPages([
        [{ str: "第一页文字", transform: [0, 0, 0, 12, 20, 100], width: 72, hasEOL: true }],
        [],
        [{ str: "第三页文字", transform: [0, 0, 0, 12, 20, 100], width: 72, hasEOL: true }],
      ]),
  });

  assert.deepEqual(rendered, [2]);
  assert.equal(terminated.length, 1);
  assert.equal(parsed.text, "第一页文字\n\n第二页 OCR 正文\n\n第三页文字");
  assert.equal(parsed.pageCount, 3);
  assert.deepEqual(parsed.ocrPages.map((item) => item.pageNumber), [2]);
  const warnings = parsed.warnings.join("\n");
  assert.match(warnings, /第 2 页使用本机 OCR/);
  assert.match(warnings, /页眉页脚/);
  assert.match(warnings, /人工/);
});

test("PDF 扫描页按需逐页渲染：第 2 页在第 1 页 OCR 完成后才读取", async () => {
  const pdfBytes = new TextEncoder().encode("%PDF-1.7\n");
  const events = [];
  let firstRecognizeDone = false;
  let renderedSecondPageEarly = false;
  const worker = {
    recognize: async (bytes) => {
      const pageNumber = bytes[0];
      events.push(`recognize-start-${pageNumber}`);
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (pageNumber === 1) firstRecognizeDone = true;
      events.push(`recognize-end-${pageNumber}`);
      return ocrResultText(`第 ${pageNumber} 页 OCR 正文`, 90);
    },
    terminate: async () => events.push("terminate-worker"),
  };
  const loadingTask = {
    promise: Promise.resolve({
      numPages: 2,
      getPage: async (pageNumber) => ({
        pageNumber,
        getTextContent: async () => ({ items: [] }),
        cleanup() {
          events.push(`cleanup-${pageNumber}`);
        },
      }),
    }),
    onPassword: null,
    destroy() {
      events.push("destroy-loading-task");
    },
  };
  const parsed = await parsePdfBuffer(pdfBytes, {
    ocr: true,
    loadOcrWorker: async () => worker,
    renderPdfPage: async (page) => {
      events.push(`render-${page.pageNumber}`);
      if (page.pageNumber === 2 && !firstRecognizeDone) {
        renderedSecondPageEarly = true;
      }
      return new Uint8Array([page.pageNumber]);
    },
    loadPdfJs: async () => ({
      getDocument: () => loadingTask,
    }),
  });

  assert.equal(renderedSecondPageEarly, false);
  assert.deepEqual(
    events.filter((event) => event.startsWith("render-")),
    ["render-1", "render-2"],
  );
  assert.ok(events.indexOf("render-2") > events.indexOf("recognize-end-1"));
  assert.equal(events[events.length - 1], "destroy-loading-task");
  assert.equal(parsed.text, "第 1 页 OCR 正文\n\n第 2 页 OCR 正文");
  assert.deepEqual(
    parsed.ocrPages.map((item) => item.pageNumber),
    [1, 2],
  );
});

test("PDF OCR 失败页、无文字页、中止与 20 页上限均整体拒绝", async () => {
  const pdfBytes = new TextEncoder().encode("%PDF-1.7\n");
  const twoPages = () =>
    fakePdfWithPages([
      [{ str: "有文字", transform: [0, 0, 0, 12, 20, 100], width: 36, hasEOL: true }],
      [],
    ]);

  await assert.rejects(
    () =>
      parsePdfBuffer(pdfBytes, {
        ocr: true,
        loadPdfJs: async () => twoPages(),
        renderPdfPage: async (page) => {
          if (page.pageNumber === 2) throw new Error("render failed");
          return new Uint8Array([1]);
        },
        loadOcrWorker: async () => ({
          recognize: async () => {
            throw new Error("渲染失败时不应进入 OCR 识别");
          },
          terminate: async () => {},
        }),
      }),
    (error) => error.code === "OCR_PAGE_FAILED" && error.pages.includes(2),
  );

  let terminateCalls = 0;
  await assert.rejects(
    () =>
      parsePdfBuffer(pdfBytes, {
        ocr: true,
        loadPdfJs: async () => twoPages(),
        renderPdfPage: async () => new Uint8Array([1]),
        loadOcrWorker: async () => ({
          recognize: async () => ocrResultText("   ", 90),
          terminate: async () => {
            terminateCalls += 1;
          },
        }),
      }),
    (error) => error.code === "OCR_NO_TEXT" && error.pages.includes(2),
  );
  assert.equal(terminateCalls, 1);

  const controller = new AbortController();
  let abortTerminateCalls = 0;
  const pending = parsePdfBuffer(pdfBytes, {
    ocr: true,
    signal: controller.signal,
    loadPdfJs: async () => twoPages(),
    renderPdfPage: async () => new Uint8Array([1]),
    loadOcrWorker: async () => ({
      recognize: async () => new Promise(() => {}),
      terminate: async () => {
        abortTerminateCalls += 1;
      },
    }),
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  controller.abort();
  await assert.rejects(pending, (error) => error.code === "PARSE_ABORTED");
  assert.equal(abortTerminateCalls, 1);

  await assert.rejects(
    () =>
      parsePdfBuffer(pdfBytes, {
        ocr: true,
        loadPdfJs: async () =>
          fakePdfWithPages(Array.from({ length: OCR_MAX_PAGES + 1 }, () => [])),
        renderPdfPage: async () => new Uint8Array([1]),
      }),
    (error) => error.code === "OCR_PAGE_LIMIT",
  );
});

test("PNG/JPEG 先校验实际签名和尺寸，超限/伪装在解码与 OCR 前拒绝", async () => {
  const png = makePngBytes(1200, 800);
  const jpeg = makeJpegBytes(640, 480);
  assert.deepEqual(readPngDimensions(png), { format: "png", width: 1200, height: 800 });
  assert.deepEqual(readJpegDimensions(jpeg), { format: "jpeg", width: 640, height: 480 });
  assert.equal(validateImageForOcr(png, "png").width, 1200);
  assert.equal(validateImageForOcr(jpeg, "jpg").height, 480);

  assert.throws(
    () => validateImageForOcr(jpeg, "png"),
    (error) => error.code === "IMAGE_SIGNATURE",
  );
  assert.throws(
    () => validateImageForOcr(new Uint8Array([1, 2, 3]), "png"),
    (error) => error.code === "IMAGE_SIGNATURE",
  );
  assert.throws(
    () => validateImageForOcr(makePngBytes(MAX_IMAGE_EDGE + 1, 1), "png"),
    (error) => error.code === "IMAGE_TOO_LARGE",
  );
  assert.throws(
    () => validateImageForOcr(makePngBytes(4001, 4000), "png"),
    (error) => error.code === "IMAGE_TOO_LARGE" && /MP/.test(error.message),
  );
  assert.equal(MAX_IMAGE_PIXELS, 16_000_000);

  const recognizeCalls = [];
  let terminated = 0;
  const parsed = await parseImageBuffer(png, {
    extension: "png",
    loadOcrWorker: async () => ({
      recognize: async (bytes) => {
        recognizeCalls.push(bytes.length);
        return ocrResultText("图片里的合同文字", 93);
      },
      terminate: async () => {
        terminated += 1;
      },
    }),
  });
  assert.equal(parsed.text, "图片里的合同文字");
  assert.equal(parsed.format, "png");
  assert.equal(parsed.pageCount, 1);
  assert.equal(parsed.ocr, true);
  assert.deepEqual(recognizeCalls, [png.length]);
  assert.equal(terminated, 1);

  let errorTerminated = 0;
  await assert.rejects(
    () =>
      parseImageBuffer(jpeg, {
        extension: "jpeg",
        loadOcrWorker: async () => ({
          recognize: async () => {
            throw new Error("bad image");
          },
          terminate: async () => {
            errorTerminated += 1;
          },
        }),
      }),
    (error) => error.code === "OCR_PAGE_FAILED" && error.pages.includes(1),
  );
  assert.equal(errorTerminated, 1);

  await assert.rejects(
    () =>
      recognizeOcrPages(
        Array.from({ length: OCR_MAX_PAGES + 1 }, (_, index) => ({
          pageNumber: index + 1,
          bytes: png,
        })),
      ),
    (error) => error.code === "OCR_PAGE_LIMIT",
  );
});

test("Tesseract.js 7 使用固定同源路径、bytes 和正确的缓存/legacy 选项", async () => {
  let seen = null;
  let terminated = 0;
  const worker = await createTesseractOcrWorker({
    tesseractModule: {
      createWorker: async (langs, oem, options) => {
        seen = { langs, oem, options };
        return {
          recognize: async (bytes) => ({
            data: { text: `识别 ${bytes.length}`, confidence: 90 },
          }),
          terminate: async () => {
            terminated += 1;
          },
        };
      },
    },
  });
  const result = await worker.recognize(new Uint8Array([1, 2, 3]));
  assert.equal(result.data.text, "识别 3");
  await worker.terminate();

  assert.equal(seen.langs, "chi_sim+eng");
  assert.equal(seen.oem, 1);
  assert.match(seen.options.workerPath, /\/document-parser\/ocr\/worker\.min\.js$/);
  assert.match(seen.options.corePath, /\/document-parser\/ocr\/tesseract-core-lstm\.wasm\.js$/);
  assert.match(seen.options.langPath, /\/document-parser\/ocr$/);
  assert.equal(seen.options.workerBlobURL, false);
  assert.equal(seen.options.cacheMethod, "none");
  assert.equal(seen.options.legacyCore, false);
  assert.equal(seen.options.legacyLang, false);
  assert.equal(seen.options.gzip, true);
  assert.doesNotMatch(JSON.stringify(seen), /cdn|unpkg|jsdelivr/i);
  assert.equal(terminated, 1);
});

test("PDF 使用 useWorkerFetch 获取 CMap/字体，资源失败时不可静默作为正文", async () => {
  const pdfBytes = new TextEncoder().encode("%PDF-1.7\n");
  let seenOptions = null;
  const fakePdf = (numPages, pageItems) => ({
    getDocument: (options) => {
      seenOptions = options;
      return {
        promise: Promise.resolve({
          numPages,
          getPage: async (pageNumber) => ({
            getTextContent: async () => ({ items: pageItems[pageNumber - 1] || [] }),
            cleanup() {},
          }),
        }),
        onPassword: null,
        destroy: async () => {},
      };
    },
  });

  await parsePdfBuffer(pdfBytes, {
    loadPdfJs: async () => fakePdf(1, [
      [{ str: "正文", transform: [0, 0, 0, 12, 20, 100], width: 24, hasEOL: true }],
    ]),
  });
  assert.equal(seenOptions.useWorkerFetch, true);
  assert.equal(seenOptions.cMapPacked, true);
  assert.match(seenOptions.cMapUrl, /\/document-parser\/cmaps\/$/);
  assert.match(seenOptions.standardFontDataUrl, /\/document-parser\/standard_fonts\/$/);
  assert.equal(seenOptions.useWasm, false);
  assert.equal(seenOptions.isEvalSupported, false);

  const originalFetch = globalThis.fetch;
  const cmapUrl = new URL(
    "../../运行文件/demo/document-parser/cmaps/Missing.bcmap",
    import.meta.url,
  ).href;
  let destroyCalls = 0;
  try {
    globalThis.fetch = async (url) => {
      assert.equal(String(url), cmapUrl);
      return { ok: false, status: 404 };
    };
    await assert.rejects(
      async () =>
        parsePdfBuffer(pdfBytes, {
          loadPdfJs: async () => ({
            getDocument: () => ({
              promise: Promise.resolve({
                numPages: 1,
                getPage: async () => ({
                  getTextContent: async () => {
                    // 模拟 PDF.js 内部吞掉 CMap 404 后仍返回文字的情况。
                    await globalThis.fetch(cmapUrl);
                    return {
                      items: [
                        {
                          str: "降级文字",
                          transform: [0, 0, 0, 12, 20, 100],
                          width: 48,
                          hasEOL: true,
                        },
                      ],
                    };
                  },
                  cleanup() {},
                }),
              }),
              onPassword: null,
              destroy: async () => {
                destroyCalls += 1;
                // 异步清理拒绝必须被吞掉，不能变成未处理拒绝。
                throw new Error("destroy should be swallowed");
              },
            }),
          }),
        }),
      (error) =>
        error.code === "PARSER_ASSETS_MISSING" && /字体|码表|资源/.test(error.message),
    );
    assert.equal(destroyCalls, 1);
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

function wordNode(localName, children = [], text = "") {
  return { namespaceURI: WORD_NS, localName, children, textContent: text };
}

function wRun(text) {
  return wordNode("r", [wordNode("t", [], text)]);
}

function wParagraph(children) {
  return wordNode("p", children);
}

function fakeWordDocument(body, { parserError = false } = {}) {
  if (parserError) {
    return {
      documentElement: { namespaceURI: "", localName: "parsererror", children: [] },
      getElementsByTagName: (name) => (name === "parsererror" ? [{}] : []),
    };
  }
  return {
    documentElement: wordNode("document", body ? [body] : []),
    getElementsByTagName: () => [],
  };
}

function makeFakeDOMParser(document) {
  return class {
    parseFromString(xml, type) {
      this.lastXml = xml;
      this.lastType = type;
      return document;
    }
  };
}

function makeMockJSZipArchive(entryContents, fileCalls, streams, chunkOverrides = {}) {
  return {
    loadAsync: async () => ({
      file(name) {
        fileCalls.push(name);
        if (!(name in entryContents)) return null;
        const chunks =
          chunkOverrides[name] || [new TextEncoder().encode(entryContents[name])];
        let paused = false;
        return {
          internalStream() {
            const handlers = {};
            const stream = {
              on(event, handler) {
                handlers[event] = handler;
                return stream;
              },
              pause() {
                paused = true;
              },
              resume() {
                queueMicrotask(() => {
                  for (const chunk of chunks) {
                    if (paused) return;
                    handlers.data?.(chunk);
                  }
                  if (!paused) handlers.end?.();
                });
              },
              isPaused: () => paused,
            };
            streams.push({ name, stream });
            return stream;
          },
          async() {
            throw new Error("正文 XML 必须走 internalStream 流式读取");
          },
        };
      },
    }),
  };
}

test("DOCX 通过 JSZip 只解压正文 XML，主线程按 w:p/w:tbl 顺序提取", async () => {
  const zipLike = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  const documentXml =
    "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body/></w:document>";
  const zipInfo = {
    names: new Set(["[Content_Types].xml", "word/document.xml"]),
    entries: [
      { name: "word/document.xml", compressionMethod: 8, uncompressedSize: 100 },
    ],
    mediaCount: 2,
    embeddedObjectCount: 0,
    headerFooterCount: 1,
    noteCount: 1,
    totalUncompressedBytes: 1024,
  };
  const fileCalls = [];
  const streams = [];
  const jsZip = makeMockJSZipArchive(
    {
      "word/document.xml": documentXml,
      "word/media/image1.png": "不应读取图片",
      "word/_rels/document.xml.rels": "不应读取外部关系",
    },
    fileCalls,
    streams,
  );
  const read = await readDocxDocumentXml(zipLike, {
    inspectZip: () => zipInfo,
    loadJSZip: async () => jsZip,
  });
  assert.equal(read.documentXml, documentXml);
  assert.deepEqual(fileCalls, ["word/document.xml"]);
  assert.equal(streams.length, 1);
  assert.equal(streams[0].name, "word/document.xml");

  const body = wordNode("body", [
    wParagraph([wRun("标题"), wordNode("br"), wRun("第二行")]),
    wParagraph([
      wRun("正文"),
      wordNode("tab"),
      wRun("值"),
      wordNode("drawing", [
        wordNode("txbxContent", [wParagraph([wRun("图中文字")])]),
      ]),
    ]),
    wordNode("tbl", [
      wordNode("tblPr", []),
      wordNode("tblGrid", []),
      wordNode("tr", [
        wordNode("trPr", []),
        wordNode("tc", [
          wordNode("tcPr", []),
          wParagraph([wRun("甲一")]),
          wParagraph([wRun("甲二")]),
        ]),
        wordNode("tc", [wordNode("tcPr", []), wParagraph([wRun("乙")])]),
      ]),
      wordNode("tr", [
        wordNode("trPr", []),
        wordNode("tc", [wordNode("tcPr", []), wParagraph([wRun("丙")])]),
        wordNode("tc", [wordNode("tcPr", []), wParagraph([wRun("丁")])]),
      ]),
    ]),
    wParagraph([wRun("尾注")]),
  ]);
  const parsed = extractDocxTextFromXml(read.documentXml, read.meta, {
    DOMParser: makeFakeDOMParser(fakeWordDocument(body)),
  });
  assert.equal(
    parsed.text,
    "标题\n第二行\n正文\t值\n甲一\n甲二 | 乙\n丙 | 丁\n尾注",
  );
  assert.equal(parsed.charCount, parsed.text.length);
  assert.match(parsed.warnings.join("\n"), /图片|绘图/);
  assert.match(parsed.warnings.join("\n"), /文本框/);
  assert.match(parsed.warnings.join("\n"), /页眉|页脚/);
  assert.match(parsed.warnings.join("\n"), /脚注|尾注|批注/);
  assert.match(parsed.warnings.join("\n"), /表格/);
  assert.doesNotMatch(parsed.warnings.join("\n"), /未支持的正文结构/);

  let parseType = "";
  class RecordingParser {
    parseFromString(_xml, type) {
      parseType = type;
      return fakeWordDocument(body);
    }
  }
  const finalized = finalizeParsedWorkerResult(
    { format: "docx", documentXml: read.documentXml, meta: read.meta },
    { DOMParser: RecordingParser },
  );
  assert.equal(parseType, "application/xml");
  assert.equal(finalized.text, parsed.text);
});

test("DOCX 正文拒绝内容控件、嵌入对象、DOCTYPE、解析错误与缺失 w:body", async () => {
  const documentXml = "<w:document/>";
  const rejectWith = async (body, code, pattern, options = {}) =>
    assert.rejects(
      async () =>
        extractDocxTextFromXml(documentXml, options.meta || {}, {
          DOMParser: makeFakeDOMParser(
            fakeWordDocument(body, { parserError: options.parserError === true }),
          ),
        }),
      (error) => error.code === code && pattern.test(error.message),
    );

  await rejectWith(
    wordNode("body", [
      wordNode("sdt", [wordNode("sdtContent", [wParagraph([wRun("控件正文")])])]),
    ]),
    "DOCX_UNSUPPORTED_STRUCTURE",
    /内容控件/,
  );
  await rejectWith(
    wordNode("body", [
      wParagraph([wRun("正文"), wordNode("object", [wParagraph([wRun("嵌入")])])]),
    ]),
    "DOCX_UNSUPPORTED_STRUCTURE",
    /嵌入对象|外部内容/,
  );
  await assert.rejects(
    async () =>
      extractDocxTextFromXml(
        "<!DOCTYPE w:document [<!ENTITY x \"y\">]><w:document/>",
        {},
        { DOMParser: makeFakeDOMParser(fakeWordDocument(wordNode("body", []))) },
      ),
    (error) => error.code === "DOCX_XML_UNSAFE" && /DOCTYPE|实体/.test(error.message),
  );
  await rejectWith(null, "DOCX_XML_INVALID", /解析失败|损坏/, {
    parserError: true,
  });
  await assert.rejects(
    async () =>
      extractDocxTextFromXml(
        "<w:document/>",
        {},
        { DOMParser: makeFakeDOMParser(fakeWordDocument(null)) },
      ),
    (error) => error.code === "DOCX_INVALID" && /w:body/.test(error.message),
  );
  await assert.rejects(
    async () =>
      extractDocxTextFromXml(
        "<w:document/>",
        {},
        {
          DOMParser: makeFakeDOMParser({
            documentElement: {
              namespaceURI: "urn:not-word",
              localName: "document",
              children: [],
            },
            getElementsByTagName: () => [],
          }),
        },
      ),
    (error) => error.code === "DOCX_INVALID" && /w:document/.test(error.message),
  );
});

test("DOCX 有图但含正文时给出缺失警告；只有图时阻断，并处理修订与超长", async () => {
  const documentXml = "<w:document/>";
  const imageOnlyBody = wordNode("body", [
    wParagraph([
      wordNode("drawing", [
        wordNode("txbxContent", [wParagraph([wRun("图中文字")])]),
      ]),
    ]),
  ]);
  await assert.rejects(
    async () =>
      extractDocxTextFromXml(documentXml, { mediaCount: 1 }, {
        DOMParser: makeFakeDOMParser(fakeWordDocument(imageOnlyBody)),
      }),
    (error) => error.code === "DOCX_NO_TEXT" && /图片/.test(error.message),
  );

  const revisionBody = wordNode("body", [
    wParagraph([
      wordNode("ins", [wRun("插入文字")]),
      wordNode("del", [
        wordNode("r", [wordNode("delText", [], "删除文字")]),
      ]),
    ]),
  ]);
  const revision = extractDocxTextFromXml(documentXml, {}, {
    DOMParser: makeFakeDOMParser(fakeWordDocument(revisionBody)),
  });
  assert.equal(revision.text, "插入文字");
  assert.doesNotMatch(revision.text, /删除文字/);
  assert.match(revision.warnings.join("\n"), /修订/);

  const longBody = wordNode("body", [
    wParagraph([wRun("虚".repeat(20001))]),
  ]);
  await assert.rejects(
    async () =>
      extractDocxTextFromXml(documentXml, {}, {
        DOMParser: makeFakeDOMParser(fakeWordDocument(longBody)),
      }),
    (error) => error.code === "CONTENT_TOO_LONG",
  );
});

test("DOCX JSZip 边界：声明/实际正文 XML 超限即拒绝，中央目录仍先校验", async () => {
  const zipLike = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  const baseInfo = {
    names: new Set(["[Content_Types].xml", "word/document.xml"]),
    entries: [
      { name: "word/document.xml", compressionMethod: 8, uncompressedSize: 64 },
    ],
    mediaCount: 0,
    embeddedObjectCount: 0,
    headerFooterCount: 0,
    noteCount: 0,
  };
  let loadCalls = 0;
  await assert.rejects(
    async () =>
      readDocxDocumentXml(zipLike, {
        inspectZip: () => ({
          ...baseInfo,
          entries: [
            {
              name: "word/document.xml",
              compressionMethod: 8,
              uncompressedSize: MAX_DOCX_XML_BYTES + 1,
            },
          ],
        }),
        loadJSZip: async () => {
          loadCalls += 1;
          throw new Error("不应加载 JSZip");
        },
      }),
    (error) => error.code === "DOCX_XML_TOO_LARGE",
  );
  assert.equal(loadCalls, 0);

  const fileCalls = [];
  const streams = [];
  const oversized = new Uint8Array(MAX_DOCX_XML_BYTES);
  const jsZip = makeMockJSZipArchive(
    { "word/document.xml": "<w:document/>" },
    fileCalls,
    streams,
    { "word/document.xml": [oversized, new Uint8Array([1])] },
  );
  await assert.rejects(
    async () =>
      readDocxDocumentXml(zipLike, {
        inspectZip: () => baseInfo,
        loadJSZip: async () => jsZip,
      }),
    (error) => error.code === "DOCX_XML_TOO_LARGE",
  );
  assert.deepEqual(fileCalls, ["word/document.xml"]);
  assert.equal(streams[0].stream.isPaused(), true);

  await assert.rejects(
    async () =>
      readDocxDocumentXml(zipLike, {
        inspectZip: () => baseInfo,
        loadJSZip: async () => ({ loadAsync: async () => ({ file: () => null }) }),
      }),
    (error) => error.code === "DOCX_INVALID",
  );
  const doctypeCalls = [];
  const doctypeStreams = [];
  await assert.rejects(
    async () =>
      readDocxDocumentXml(zipLike, {
        inspectZip: () => baseInfo,
        loadJSZip: async () =>
          makeMockJSZipArchive(
            { "word/document.xml": "<!DOCTYPE w:document><w:document/>" },
            doctypeCalls,
            doctypeStreams,
          ),
      }),
    (error) => error.code === "DOCX_XML_UNSAFE" && /DOCTYPE|实体/.test(error.message),
  );
  await assert.rejects(
    async () =>
      readDocxDocumentXml(zipLike, {
        inspectZip: () => baseInfo,
        loadJSZip: async () => ({}),
      }),
    (error) => error.code === "PARSER_ASSETS_MISSING",
  );
});

test("DOCX 压缩包签名、加密与中央目录上限在 JSZip 之前拒绝", async () => {
  assert.equal(MAX_FILE_BYTES, 10 * 1024 * 1024);
  assert.equal(MAX_DOCX_UNCOMPRESSED_BYTES, 50 * 1024 * 1024);
  assert.equal(MAX_DOCX_XML_BYTES, 2 * 1024 * 1024);
  assert.equal(PARSE_TIMEOUT_MS, 45000);
  assert.match(
    MAIN_HTML,
    /timeoutMs: record\.type === "doc" \? 15000 : 180000/,
  );
  assert.match(MAIN_HTML, /正文 XML 最多 2 MiB/);

  await assert.rejects(
    Promise.resolve().then(() => inspectZipDirectory(new Uint8Array([1, 2, 3]))),
    (error) => error.code === "DOCX_SIGNATURE",
  );
  await assert.rejects(
    async () =>
      readDocxDocumentXml(
        new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]),
        { loadJSZip: async () => ({}) },
      ),
    (error) => error.code === "DOCX_ENCRYPTED" && /密码|加密/.test(error.message),
  );

  const realZip = makeStoredZip([
    { name: "[Content_Types].xml", content: "<Types/>" },
    {
      name: "word/document.xml",
      content: "<w:document><w:body><w:p><w:r><w:t>标题</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>表格</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>",
    },
  ]);
  const zipInfoFromRealZip = inspectZipDirectory(realZip);
  assert.equal(zipInfoFromRealZip.totalEntries, 2);
  assert.equal(zipInfoFromRealZip.mediaCount, 0);
  assert.equal(zipInfoFromRealZip.totalUncompressedBytes > 0, true);

  await assert.rejects(
    Promise.resolve().then(() =>
      inspectZipDirectory(
        makeStoredZip([
          { name: "[Content_Types].xml", content: "<Types/>" },
          {
            name: "word/document.xml",
            content: "<w:document/>",
            declaredUncompressed: MAX_DOCX_UNCOMPRESSED_BYTES + 1,
          },
        ]),
      ),
    ),
    (error) => error.code === "DOCX_TOO_LARGE_UNCOMPRESSED",
  );

  await assert.rejects(
    Promise.resolve().then(() =>
      inspectZipDirectory(
        makeStoredZip([
          {
            name: "[Content_Types].xml",
            content: "<Types/>",
            flags: 1,
          },
        ]),
      ),
    ),
    (error) => error.code === "DOCX_ENCRYPTED",
  );
});

test("DOCX 正文按中央目录校验 CRC-32 与声明大小，损坏拒绝且正确样例成功", async () => {
  const documentXml =
    "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body/></w:document>";
  const contentBytes = new TextEncoder().encode(documentXml);
  const zipEntries = (overrides = {}) => [
    { name: "[Content_Types].xml", content: "<Types/>" },
    { name: "word/document.xml", content: documentXml, ...overrides },
  ];
  const readWith = (zipBytes) =>
    readDocxDocumentXml(zipBytes, {
      loadJSZip: async () =>
        makeMockJSZipArchive({ "word/document.xml": documentXml }, [], []),
    });

  const validZip = makeStoredZip(zipEntries());
  const documentEntry = inspectZipDirectory(validZip).entries.find(
    (entry) => entry.name === "word/document.xml",
  );
  assert.equal(typeof documentEntry.crc32, "number");
  assert.equal(documentEntry.uncompressedSize, contentBytes.byteLength);
  const read = await readWith(validZip);
  assert.equal(read.documentXml, documentXml);

  const badCrcZip = makeStoredZip(
    zipEntries({ crc32: (documentEntry.crc32 ^ 0xffffffff) >>> 0 }),
  );
  assert.equal(badCrcZip.length, validZip.length);
  await assert.rejects(
    () => readWith(badCrcZip),
    (error) => error.code === "DOCX_INVALID" && /CRC-32/.test(error.message),
  );

  const badSizeZip = makeStoredZip(
    zipEntries({ declaredUncompressed: contentBytes.byteLength + 1 }),
  );
  await assert.rejects(
    () => readWith(badSizeZip),
    (error) => error.code === "DOCX_INVALID" && /大小/.test(error.message),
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

test("文档解析资源只按固定文件与安全扩展名白名单提供，缺失安全 404", async () => {
  const root = await mkdtemp(join(tmpdir(), "contract-review-parser-assets-"));
  const assets = [
    ["pdf.mjs", "export const fixture = 'pdf';"],
    ["pdf.worker.mjs", "export const fixture = 'worker';"],
    ["jszip.min.js", "self.JSZip = { loadAsync() {} };"],
    ["cmaps/UniGB-UCS2-H.bcmap", "bcmap"],
    ["standard_fonts/FoxitSans.pfb", "pfb"],
    ["standard_fonts/FoxitSans.ttf", "ttf"],
    ["ocr/tesseract.mjs", "export const fixture = 'tesseract';"],
    ["ocr/worker.min.js", "self.Tesseract = {};"],
    ["ocr/tesseract-core-lstm.wasm.js", "self.TesseractCore = {};"],
    ["ocr/chi_sim.traineddata.gz", "chi"],
    ["ocr/eng.traineddata.gz", "eng"],
    ["wasm/openjpeg.wasm", "wasm"],
    ["icc/display.icc", "icc"],
  ];
  try {
    for (const [relativeName, content] of assets) {
      const target = join(root, relativeName);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    await withStaticServer({ documentParserRoot: root }, async ({ port, logs }) => {
      const parserModule = await request(port, { path: "/contract-document-parser.mjs" });
      assert.equal(parserModule.status, 200);
      assert.match(parserModule.headers["content-type"], /javascript/);
      assert.equal(parserModule.headers["cache-control"], "no-cache");
      assert.ok(parserModule.headers.etag);

      const parserModuleCached = await request(port, {
        path: "/contract-document-parser.mjs",
        headers: { "if-none-match": parserModule.headers.etag },
      });
      assert.equal(parserModuleCached.status, 304);
      assert.equal(parserModuleCached.text, "");

      const parserWorker = await request(port, {
        path: "/contract-document-parser.worker.mjs",
      });
      assert.equal(parserWorker.status, 200);
      assert.match(parserWorker.headers["content-type"], /javascript/);
      assert.equal(parserWorker.headers["cache-control"], "no-cache");

      const ocrModule = await request(port, { path: "/contract-document-ocr.mjs" });
      assert.equal(ocrModule.status, 200);
      assert.match(ocrModule.headers["content-type"], /javascript/);
      assert.equal(ocrModule.headers["cache-control"], "no-cache");

      const expected = [
        ["/document-parser/pdf.mjs", /javascript/],
        ["/document-parser/pdf.worker.mjs", /javascript/],
        ["/document-parser/jszip.min.js", /javascript/],
        ["/document-parser/ocr/tesseract.mjs", /javascript/],
        ["/document-parser/ocr/worker.min.js", /javascript/],
        ["/document-parser/ocr/tesseract-core-lstm.wasm.js", /javascript/],
        ["/document-parser/ocr/chi_sim.traineddata.gz", /application\/octet-stream/],
        ["/document-parser/ocr/eng.traineddata.gz", /application\/octet-stream/],
        ["/document-parser/cmaps/UniGB-UCS2-H.bcmap", /application\/octet-stream/],
        ["/document-parser/standard_fonts/FoxitSans.pfb", /application\/octet-stream/],
        ["/document-parser/standard_fonts/FoxitSans.ttf", /font\/ttf/],
      ];
      for (const [path, contentType] of expected) {
        const response = await request(port, { path });
        assert.equal(response.status, 200, path);
        assert.match(response.headers["content-type"], contentType, path);
        assert.equal(response.headers["cache-control"], "no-cache");
        assert.equal(response.headers["x-content-type-options"], "nosniff");
        assert.equal(response.headers["access-control-allow-origin"], undefined);
      }

      const rejected = [
        "/document-parser/",
        "/document-parser/pdf.js.map",
        "/document-parser/jszip.min.js.map",
        "/document-parser/cmaps/.hidden.bcmap",
        "/document-parser/cmaps/nested/UniGB.bcmap",
        "/document-parser/cmaps/UniGB.txt",
        "/document-parser/standard_fonts/FoxitSans.woff",
        "/document-parser/wasm/openjpeg.wasm",
        "/document-parser/icc/display.icc",
        "/document-parser/ocr/",
        "/document-parser/ocr/tesseract.esm.min.js",
        "/document-parser/ocr/nested/worker.min.js",
        "/document-parser/ocr/unknown.traineddata.gz",
        "/document-parser/ocr/tesseract-core-simd.wasm.js",
        "/document-parser/secret.txt",
        "/document-parser/../合同评审流程指引.html",
      ];
      for (const path of rejected) {
        const response = await request(port, { path });
        assert.equal(response.status, 404, path);
        assert.equal(response.json?.error?.code, "NOT_FOUND", path);
      }

      const missing = await request(port, {
        path: "/document-parser/cmaps/Missing.bcmap",
      });
      assert.equal(missing.status, 404);
      assert.equal(missing.json?.error?.code, "NOT_FOUND");

      const wrongMethod = await request(port, {
        method: "POST",
        path: "/document-parser/pdf.mjs",
      });
      assert.equal(wrongMethod.status, 405);
      assert.equal(wrongMethod.json?.error?.code, "METHOD_NOT_ALLOWED");

      await request(port, {
        path: "/document-parser/cmaps/UniGB-UCS2-H.bcmap?secret=TOPSECRET",
      });
      const joined = logs.join("\n");
      assert.doesNotMatch(joined, /TOPSECRET/);
      assert.match(joined, /GET document_asset 200/);
      assert.match(joined, /GET parser_module 200/);
      assert.match(joined, /GET ocr_module 200/);
      assert.match(joined, /GET ocr_asset 200/);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
