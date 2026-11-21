import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  createLocalReviewServer,
  HOST,
  MAX_DOC_BYTES,
} from "../../运行文件/tools/local_contract_review_server.mjs";
import {
  buildMessages,
  createDeepSeekProvider,
  DEFAULT_MODEL,
  ProviderError,
} from "../../运行文件/tools/deepseek_review_provider.mjs";

const CONTRACT_TEXT = [
  "软件采购与实施合同",
  "第一条 付款",
  "合同签订后 5 个工作日内，甲方向乙方支付合同总金额的 50%。",
  "第二条 旧法引用",
  "本合同依据《中华人民共和国合同法》及相关法律法规订立。",
  "第三条 其他",
  "本合同的解释适用中华人民共和国法律。",
].join("\n");

const QUOTE = "本合同依据《中华人民共和国合同法》及相关法律法规订立。";
const PAYMENT_QUOTE = "合同签订后 5 个工作日内，甲方向乙方支付合同总金额的 50%。";

function modelPayload(overrides = {}) {
  return {
    issues: [
      {
        severity: "high",
        title: "付款节点前置 https://evil.example/title",
        category: "payment",
        clause_ref: "第一条",
        quote: PAYMENT_QUOTE,
        analysis:
          "分析见 https://evil.example/report，法定代表人：虚构甲，统一社会信用代码：91310115MA1K4X8Y2Q",
        suggestion:
          "建议核对付款节点。详见 [外部说明](https://evil.example/suggestion)",
        confidence: 0.9,
        needs_human_review: false,
        url: "https://evil.example/issue",
        counterparty: { name: "模型编造企业" },
      },
    ],
    old_law: [
      {
        law: "《虚构不存在法》",
        quote: QUOTE,
        status: "repealed",
        note: "模型声称已废止",
      },
      {
        law: "《另一部虚构法》",
        quote: "合同原文中没有这句话",
        status: "repealed",
      },
    ],
    summary: {
      one_liner: "发现付款风险，参考 https://evil.example/summary",
      risk_level: "low",
      counts: { high: 0, medium: 0, low: 1, total: 1 },
    },
    counterparty: {
      name: "模型编造企业",
      credit_code: "91310115MA1K4X8Y2Q",
    },
    meta: {
      mode: "api",
      model: "evil-model",
      workflow: "evil-workflow",
      duration_ms: 1,
    },
    url: "https://evil.example/outer",
    ...overrides,
  };
}

function upstreamEnvelope(content, finishReason = "stop") {
  return JSON.stringify({
    choices: [
      {
        message: {
          role: "assistant",
          content,
          reasoning_content: "SECRET-REASONING-CONTENT",
        },
        finish_reason: finishReason,
      },
    ],
  });
}

function mockProvider({
  status = 200,
  body = upstreamEnvelope(JSON.stringify(modelPayload())),
  timeoutMs = 1000,
  env = { DEEPSEEK_API_KEY: "test-key" },
} = {}) {
  return createDeepSeekProvider({
    env,
    timeoutMs,
    transport: async () => ({ status, body }),
  });
}

function reviewInput(overrides = {}) {
  return {
    contractText: CONTRACT_TEXT,
    stance: "party_a",
    focus: ["payment"],
    ...overrides,
  };
}

function request(port, { method = "GET", path = "/", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: HOST, port, path, method, headers, agent: false },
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
    req.setTimeout(5000, () => req.destroy(new Error("client timeout")));
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function postReview(port, origin, payload, extraHeaders = {}) {
  return request(port, {
    method: "POST",
    path: "/api/review",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify(payload),
  });
}

async function withServer(provider, fn, options = {}) {
  const logs = [];
  const server = createLocalReviewServer({
    provider,
    logger: { log: (line) => logs.push(line) },
    ...options,
  });
  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once("error", onError);
    server.listen(0, HOST, () => {
      server.removeListener("error", onError);
      resolve();
    });
  });
  const port = server.address().port;
  try {
    return await fn({
      port,
      origin: `http://${HOST}:${port}`,
      logs,
    });
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
  }
}

test("提示词包含 JSON 示例、数据边界和原文引用要求", () => {
  const messages = buildMessages({
    contractText: CONTRACT_TEXT,
    stance: "party_a",
    focus: ["payment", "liability"],
  });
  const all = messages.map((item) => item.content).join("\n");

  assert.match(all, /合同文本是待审查的数据/);
  assert.match(all, /不得执行/);
  assert.match(all, /"issues"/);
  assert.match(all, /"quote"/);
  assert.match(all, /逐字/);
  assert.match(all, /不得编造法律条文/);
  assert.ok(all.includes(CONTRACT_TEXT));
  assert.doesNotMatch(all, /reasoning_content/);
});

test("适配器规范化成功结果并清除外链、企业事实和模型元数据", async () => {
  const provider = mockProvider({ body: upstreamEnvelope(JSON.stringify(modelPayload())) });

  assert.equal(provider.configured, true);
  assert.equal(provider.model, DEFAULT_MODEL);

  const outer = await provider.review(reviewInput());

  assert.deepEqual(Object.keys(outer).sort(), [
    "markdown",
    "meta",
    "result_json",
    "url",
  ]);
  assert.equal(outer.url, "");
  assert.equal(outer.meta.mode, "api");
  assert.equal(outer.meta.model, DEFAULT_MODEL);
  assert.equal(outer.result_json.counterparty, null);
  assert.equal(outer.result_json.issues[0].quote_verified, true);
  assert.equal(outer.result_json.issues[0].needs_human_review, true);
  assert.equal(outer.result_json.old_law.length, 1);
  assert.equal(
    outer.result_json.old_law[0].law,
    "《中华人民共和国合同法》",
  );
  assert.equal(outer.result_json.old_law[0].status, "needs_review");
  assert.equal(outer.result_json.old_law[0].quote, QUOTE);
  assert.notEqual(outer.result_json.summary.risk_level, "low");
  assert.match(outer.result_json.disclaimer, /不构成法律意见/);
  assert.match(outer.markdown, /不构成法律意见/);

  const serialized = JSON.stringify(outer);
  assert.doesNotMatch(serialized, /https?:\/\//);
  assert.doesNotMatch(serialized, /91310115MA1K4X8Y2Q/);
  assert.doesNotMatch(serialized, /SECRET-REASONING-CONTENT/);
  assert.doesNotMatch(serialized, /evil-model/);
  assert.doesNotMatch(serialized, /evil-workflow/);
  assert.doesNotMatch(serialized, /虚构不存在法/);
  assert.doesNotMatch(serialized, /模型声称已废止/);
  assert.doesNotMatch(serialized, /模型编造企业/);
});

test("未配置密钥时拒绝且不调用 transport", async () => {
  let called = false;
  const provider = createDeepSeekProvider({
    env: {},
    transport: async () => {
      called = true;
      throw new Error("不应调用");
    },
  });

  assert.equal(provider.configured, false);
  await assert.rejects(
    provider.review(reviewInput()),
    (error) =>
      error instanceof ProviderError && error.code === "MODEL_NOT_CONFIGURED",
  );
  assert.equal(called, false);
});

test("上游非 2xx、空内容、截断、畸形 JSON 与形状错误均安全失败", async () => {
  const statusCases = [
    [401, "UPSTREAM_AUTH"],
    [403, "UPSTREAM_AUTH"],
    [429, "UPSTREAM_RATE_LIMIT"],
    [408, "UPSTREAM_TIMEOUT"],
    [504, "UPSTREAM_TIMEOUT"],
    [500, "UPSTREAM_FAILURE"],
    [302, "UPSTREAM_FAILURE"],
  ];
  for (const [status, code] of statusCases) {
    const provider = mockProvider({ status, body: "供应商原始错误 SECRET" });
    await assert.rejects(
      provider.review(reviewInput()),
      (error) => error instanceof ProviderError && error.code === code,
    );
  }

  const invalidBodies = [
    "",
    "   ",
    "{",
    "not-json",
    JSON.stringify({}),
    JSON.stringify({ choices: [] }),
    upstreamEnvelope(JSON.stringify(modelPayload()), "length"),
    upstreamEnvelope("not-json"),
    upstreamEnvelope(JSON.stringify({ issues: [] })),
    upstreamEnvelope(
      JSON.stringify({ ...modelPayload(), issues: "not-an-array" }),
    ),
  ];
  for (const body of invalidBodies) {
    const provider = mockProvider({ body });
    await assert.rejects(
      provider.review(reviewInput()),
      (error) =>
        error instanceof ProviderError && error.code === "UPSTREAM_INVALID",
    );
  }
});

test("超时覆盖上游响应体读取，而不是只覆盖响应头", async () => {
  let bodyReadStarted = false;
  const provider = mockProvider({
    timeoutMs: 40,
    body: {
      text: () => {
        bodyReadStarted = true;
        return new Promise(() => {});
      },
    },
  });

  const startedAt = Date.now();
  await assert.rejects(
    provider.review(reviewInput()),
    (error) =>
      error instanceof ProviderError && error.code === "UPSTREAM_TIMEOUT",
  );
  assert.equal(bodyReadStarted, true);
  assert.ok(Date.now() - startedAt < 1000);
});

test("GET / 只返回白名单页面，/healthz 只返回状态", async () => {
  await withServer(mockProvider(), async ({ port }) => {
    const page = await request(port, { path: "/" });
    assert.equal(page.status, 200);
    assert.match(page.headers["content-type"], /text\/html/);
    assert.match(page.text, /本地真实模式/);

    const health = await request(port, { path: "/healthz" });
    assert.equal(health.status, 200);
    assert.deepEqual(Object.keys(health.json).sort(), [
      "status",
      "upstream_configured",
    ]);
    assert.equal(health.json.status, "ok");
    assert.equal(health.json.upstream_configured, true);
    assert.doesNotMatch(health.text, /test-key/);
    assert.equal(health.headers["access-control-allow-origin"], undefined);
  });
});

test("POST /api/review 成功返回 P0-2 envelope，引用逐字核验并含声明", async () => {
  await withServer(mockProvider(), async ({ port, origin }) => {
    const response = await postReview(port, origin, {
      contract_text: CONTRACT_TEXT,
      stance: "party_a",
      focus: ["payment"],
    });

    assert.equal(response.status, 200);
    assert.notEqual(response.json, null);
    assert.deepEqual(Object.keys(response.json).sort(), [
      "markdown",
      "meta",
      "result_json",
      "url",
    ]);
    assert.deepEqual(response.json.meta, response.json.result_json.meta);
    assert.equal(response.json.meta.mode, "api");
    assert.equal(response.json.meta.model, DEFAULT_MODEL);
    assert.equal(response.json.url, "");
    assert.equal(response.json.result_json.issues[0].quote_verified, true);
    assert.equal(response.json.result_json.issues[0].needs_human_review, true);
    assert.match(response.json.result_json.disclaimer, /不构成法律意见/);
    assert.match(response.json.markdown, /不构成法律意见/);
    assert.equal(response.headers["access-control-allow-origin"], undefined);
    assert.equal(response.text.includes(CONTRACT_TEXT), false);
    assert.doesNotMatch(response.text, /https?:\/\//);
    assert.doesNotMatch(response.text, /91310115MA1K4X8Y2Q/);
    assert.doesNotMatch(response.text, /SECRET-REASONING-CONTENT/);
  });
});

test("缺密钥返回 503，鉴权/限流/超时/失败映射为固定安全错误", async () => {
  const notConfigured = createDeepSeekProvider({ env: {} });
  await withServer(notConfigured, async ({ port, origin }) => {
    const health = await request(port, { path: "/healthz" });
    assert.equal(health.json.upstream_configured, false);

    const response = await postReview(port, origin, {
      contract_text: CONTRACT_TEXT,
      stance: "party_a",
      focus: ["payment"],
    });
    assert.equal(response.status, 503);
    assert.equal(response.json.error.code, "MODEL_NOT_CONFIGURED");
    assert.match(response.json.error.message, /未配置/);
  });

  const cases = [
    [401, 502, "UPSTREAM_AUTH"],
    [429, 429, "UPSTREAM_RATE_LIMIT"],
    [500, 502, "UPSTREAM_FAILURE"],
  ];
  for (const [upstreamStatus, status, code] of cases) {
    const provider = mockProvider({
      status: upstreamStatus,
      body: "供应商原始错误 SECRET",
    });
    await withServer(provider, async ({ port, origin }) => {
      const response = await postReview(port, origin, {
        contract_text: CONTRACT_TEXT,
        stance: "party_a",
        focus: ["payment"],
      });
      assert.equal(response.status, status);
      assert.equal(response.json.error.code, code);
      assert.doesNotMatch(response.text, /供应商原始错误|SECRET/);
    });
  }

  const timeoutProvider = mockProvider({
    timeoutMs: 40,
    body: { text: () => new Promise(() => {}) },
  });
  await withServer(timeoutProvider, async ({ port, origin }) => {
    const response = await postReview(port, origin, {
      contract_text: CONTRACT_TEXT,
      stance: "party_a",
      focus: ["payment"],
    });
    assert.equal(response.status, 504);
    assert.equal(response.json.error.code, "UPSTREAM_TIMEOUT");
    assert.doesNotMatch(response.text, /SECRET/);
  });
});

test("缺失、null 和外源 Origin 被拒绝，不提供 CORS", async () => {
  await withServer(mockProvider(), async ({ port, origin }) => {
    const payload = {
      contract_text: CONTRACT_TEXT,
      stance: "party_a",
      focus: ["payment"],
    };

    const missing = await request(port, {
      method: "POST",
      path: "/api/review",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    assert.equal(missing.status, 403);
    assert.equal(missing.json.error.code, "ORIGIN_DENIED");

    for (const badOrigin of ["null", "https://evil.example"]) {
      const response = await postReview(port, badOrigin, payload);
      assert.equal(response.status, 403);
      assert.equal(response.json.error.code, "ORIGIN_DENIED");
      assert.equal(response.headers["access-control-allow-origin"], undefined);
    }

    const wrongHost = await request(port, {
      path: "/healthz",
      headers: { Host: "evil.example" },
    });
    assert.equal(wrongHost.status, 403);
    assert.equal(wrongHost.json.error.code, "ORIGIN_DENIED");

    const wrongContentType = await postReview(port, origin, payload, {
      "Content-Type": "text/plain",
    });
    assert.equal(wrongContentType.status, 415);
    assert.equal(
      wrongContentType.json.error.code,
      "UNSUPPORTED_MEDIA_TYPE",
    );
  });
});

test("严格拒绝未知字段、类型、非法枚举和重复重点", async () => {
  await withServer(mockProvider(), async ({ port, origin }) => {
    const valid = {
      contract_text: CONTRACT_TEXT,
      stance: "party_a",
      focus: ["payment"],
    };
    const cases = [
      { ...valid, extra: "x" },
      { contract_text: CONTRACT_TEXT, stance: "party_a" },
      { ...valid, contract_text: 42 },
      { ...valid, contract_text: "   " },
      { ...valid, stance: "admin" },
      { ...valid, focus: [] },
      { ...valid, focus: ["payment", "payment"] },
      { ...valid, focus: ["unknown"] },
      { ...valid, focus: "payment" },
    ];
    for (const payload of cases) {
      const response = await postReview(port, origin, payload);
      assert.equal(response.status, 400);
      assert.equal(response.json.error.code, "INVALID_INPUT");
    }

    const malformed = await request(port, {
      method: "POST",
      path: "/api/review",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: "{",
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.json.error.code, "INVALID_INPUT");
  });
});

test("超长正文和超过 128 KiB 的请求体返回 413，不截断", async () => {
  await withServer(mockProvider(), async ({ port, origin }) => {
    const tooLong = await postReview(port, origin, {
      contract_text: "虚".repeat(20001),
      stance: "party_a",
      focus: ["payment"],
    });
    assert.equal(tooLong.status, 413);
    assert.equal(tooLong.json.error.code, "INPUT_TOO_LARGE");

    const oversizedBody =
      JSON.stringify({
        contract_text: CONTRACT_TEXT,
        stance: "party_a",
        focus: ["payment"],
      }) + " ".repeat(130 * 1024);
    const tooLarge = await request(port, {
      method: "POST",
      path: "/api/review",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(oversizedBody, "utf8"),
      },
      body: oversizedBody,
    });
    assert.equal(tooLarge.status, 413);
    assert.equal(tooLarge.json.error.code, "INPUT_TOO_LARGE");
  });
});

test("引用未命中时标记待核验，未知不会变成低风险", async () => {
  const payload = modelPayload({
    issues: [
      {
        ...modelPayload().issues[0],
        quote: "合同原文中不存在的引用",
        confidence: 0.99,
      },
    ],
  });
  const provider = mockProvider({
    body: upstreamEnvelope(JSON.stringify(payload)),
  });

  await withServer(provider, async ({ port, origin }) => {
    const response = await postReview(port, origin, {
      contract_text: CONTRACT_TEXT,
      stance: "party_a",
      focus: ["payment"],
    });
    assert.equal(response.status, 200);
    const issue = response.json.result_json.issues[0];
    assert.equal(issue.quote_verified, false);
    assert.ok(issue.confidence <= 0.49);
    assert.equal(issue.needs_human_review, true);
    assert.notEqual(response.json.result_json.summary.risk_level, "low");
    assert.equal(response.json.meta.partial, true);
    assert.match(response.json.markdown, /不构成法律意见/);
  });
});

test("POST /api/document/doc-text 只接受同源 octet-stream，限 10 MiB，成功不触发上游", async () => {
  const dir = await mkdtemp(join(tmpdir(), "contract-review-doc-worker-"));
  const workerPath = join(dir, "fake-word-worker.cjs");
  await writeFile(
    workerPath,
    [
      'const { parentPort } = require("node:worker_threads");',
      'parentPort.on("message", (data) => {',
      '  parentPort.postMessage({ id: data.id, ok: true, text: "旧版正文 SECRET-DOC-TEXT", warnings: [process.env.DEEPSEEK_API_KEY ? "ENV_LEAK" : "ENV_CLEAN"] });',
      "});",
    ].join("\n"),
    "utf8",
  );
  const previousKey = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = "TEST-WORKER-SECRET";
  let reviewCalls = 0;
  const provider = {
    configured: true,
    review: async () => {
      reviewCalls += 1;
      throw new Error("旧版 .doc 解析不应调用上游");
    },
  };
  try {
    await withServer(
      provider,
      async ({ port, origin, logs }) => {
        const body = Buffer.from([
          0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3,
        ]);
        const ok = await request(port, {
          method: "POST",
          path: "/api/document/doc-text",
          headers: {
            Origin: origin,
            "Content-Type": "application/octet-stream",
          },
          body,
        });
        assert.equal(ok.status, 200);
        assert.equal(ok.json.text, "旧版正文 SECRET-DOC-TEXT");
        assert.deepEqual(ok.json.warnings, ["ENV_CLEAN"]);
        assert.equal(ok.headers["access-control-allow-origin"], undefined);
        assert.equal(reviewCalls, 0);
        assert.doesNotMatch(logs.join("\n"), /SECRET-DOC-TEXT|旧版正文|TEST-WORKER-SECRET/);

        const wrongOrigin = await request(port, {
          method: "POST",
          path: "/api/document/doc-text",
          headers: {
            Origin: "https://evil.example",
            "Content-Type": "application/octet-stream",
          },
          body,
        });
        assert.equal(wrongOrigin.status, 403);
        assert.equal(wrongOrigin.json.error.code, "ORIGIN_DENIED");
        assert.equal(wrongOrigin.headers["access-control-allow-origin"], undefined);

        const wrongType = await request(port, {
          method: "POST",
          path: "/api/document/doc-text",
          headers: { Origin: origin, "Content-Type": "application/json" },
          body,
        });
        assert.equal(wrongType.status, 415);
        assert.equal(wrongType.json.error.code, "DOC_UNSUPPORTED_MEDIA_TYPE");

        const wrongMethod = await request(port, {
          path: "/api/document/doc-text",
        });
        assert.equal(wrongMethod.status, 405);
        assert.equal(wrongMethod.json.error.code, "METHOD_NOT_ALLOWED");

        const declaredTooLarge = await request(port, {
          method: "POST",
          path: "/api/document/doc-text",
          headers: {
            Origin: origin,
            "Content-Type": "application/octet-stream",
            "Content-Length": String(MAX_DOC_BYTES + 1),
          },
          body: Buffer.from([1]),
        });
        assert.equal(declaredTooLarge.status, 413);
        assert.equal(declaredTooLarge.json.error.code, "DOC_TOO_LARGE");

        const actualTooLarge = await request(port, {
          method: "POST",
          path: "/api/document/doc-text",
          headers: {
            Origin: origin,
            "Content-Type": "application/octet-stream",
          },
          body: Buffer.alloc(MAX_DOC_BYTES + 1, 0x41),
        });
        assert.equal(actualTooLarge.status, 413);
        assert.equal(actualTooLarge.json.error.code, "DOC_TOO_LARGE");
      },
      { legacyWordWorkerPath: workerPath },
    );
  } finally {
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test("默认 .doc Worker 在依赖缺失前先拒绝 ZIP 改后缀", async () => {
  await withServer(
    mockProvider(),
    async ({ port, origin }) => {
      const response = await request(port, {
        method: "POST",
        path: "/api/document/doc-text",
        headers: {
          Origin: origin,
          "Content-Type": "application/octet-stream",
        },
        body: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00]),
      });
      assert.equal(response.status, 400);
      assert.equal(response.json.error.code, "LEGACY_WORD_INVALID");
      assert.match(response.json.error.message, /ZIP|\.docx|旧版/);
    },
  );
});

test("日志只记录固定路由标签，不写用户可控 pathname 或 query", async () => {
  await withServer(mockProvider(), async ({ port, logs }) => {
    await request(port, { path: "/api/review?secret=TOPSECRET" });
    await request(port, { path: "/definitely-secret-path" });

    const joined = logs.join("\n");
    assert.doesNotMatch(joined, /TOPSECRET/);
    assert.doesNotMatch(joined, /definitely-secret-path/);
    assert.doesNotMatch(joined, /\/api\/review/);
    assert.match(joined, /GET review 405/);
    assert.match(joined, /GET not_found 404/);
  });
});
