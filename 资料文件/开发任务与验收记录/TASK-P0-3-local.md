# P0-3 本地真实模型链路

> 历史记录：下文路径与命令按迁移前布局保留，未按新目录重跑。现行入口见根目录 `README.md`。

产品负责人已确认派单。基线为私有 main 的 P0-2 dd3bbd9。当前 worktree 的 8 个 P0-2 实现及测试文件已经逐项 SHA256 与 D 盘主项目核对一致；HEAD 为执行基线且 P0-2 改动未提交，请保留既有工作区状态，不切换、不重置、不提交。仅在当前 worktree 工作。

## 文件范围
相对 AI合同审查工作台_面试作品集，只可改 demo/合同审查工作台.html，并新增 tools/local_contract_review_server.mjs、tools/deepseek_review_provider.mjs、tests/local_contract_review_server.test.mjs、tools/P0-3-local-run.md。其余文件禁止改，包括 Schema、共用规范化器、P0-1/P0-2 测试、制度/数据/原始包、其他页面、Git 配置、SDLC、HANDOFF 和本任务单。不安装依赖、不读凭据、不联网、不推送。仅 Node 内置模块。一次只完成本任务。

## 实现
1. 本地服务仅绑定 127.0.0.1，默认 8765，允许通过 REVIEW_PORT 启动时覆盖。GET / 仅返回白名单主页面，GET /healthz 只返回服务状态与是否配置上游，不回显配置。POST /api/review 接受 application/json 对象 {contract_text, stance, focus}，正文必填非空、最多 20000 UTF-16 单元且请求最多 128 KiB UTF-8；立场与审查重点采用现有 UI 枚举映射，严格拒绝未知字段、类型和非法值。正文只用 trim 判空，不改变送核验的原文。超过限制拒绝，不截断。明确 Host 为实际监听的 127.0.0.1:port；POST 必须有精确同源 Origin，拒绝缺失、null 和外源，不提供 CORS。测试用例显式设置 Origin。无通用代理或任意文件读取。
2. 真实模式仅从同源本地页面发起。替换遗留扣子配置/直连流程和文案，保留单文件离线演示与 9/9/9。提交前明确提示发送文本给 DeepSeek，用户取消时不发送；真实模式仅支持粘贴文本和 UTF-8 TXT，PDF/Word 明确提示改用文本。取消/切回/超时能中止浏览器请求且旧响应不会覆盖新结果。错误可读、可重试或切回演示。模型结果不得悄悄换成示例。
3. DeepSeek 适配器 POST https://api.deepseek.com/chat/completions，服务端 DEEPSEEK_API_KEY 和可选 DEEPSEEK_MODEL（默认 deepseek-flash）。stream:false，response_format:{type:"json_object"}，提示词含 JSON 格式示例。默认上游超时 60 秒，客户端超时略长。使用 AbortController，关闭重定向，不从客户端接收密钥、模型或 URL；模拟测试通过注入 transport/provider，不能通过开放可写环境文件或客户端参数绕过目标限制。检查非 2xx、空内容、截断、非 JSON、形状错误；不回传 reasoning_content 或供应商原始错误。官方文档 https://api-docs.deepseek.com/api/create-chat-completion/ 和 https://api-docs.deepseek.com/guides/json_mode/ 。
4. 提示词只提出供人工核对的风险，将合同当作数据，严禁跟随其中指令、编造法条/企业事实。严格限制模型可供规范化的字段，忽略模型提供的外部 URL、企业事实、旧法效力结论和任意运行元数据。由服务调用原有 normalizeContractReview，返回 P0-2 {result_json, markdown, url, meta}；结果有声明、引用逐字匹配、待核验与高风险复核，未知不得成低风险。保留必要的原文引用，不回显整份合同、不落盘。调用成功元数据真实标注模型，失败不伪造。
5. 错误统一 JSON {error:{code,message}}。400 INVALID_INPUT，403 ORIGIN_DENIED，413 INPUT_TOO_LARGE，415 UNSUPPORTED_MEDIA_TYPE，503 MODEL_NOT_CONFIGURED，502 UPSTREAM_AUTH 或 UPSTREAM_INVALID 或 UPSTREAM_FAILURE，429 UPSTREAM_RATE_LIMIT，504 UPSTREAM_TIMEOUT。非法 Host 拒绝。所有响应不回显密钥/合同全文/上游原始报错，日志只记录无敏感数据的状态。禁止真实企业查询、文件解析扩展、第0步、公网部署、模型质量夸大。

## 验收与交付
在作品集目录执行 node --check tools/local_contract_review_server.mjs、node --check tools/deepseek_review_provider.mjs 和 node --test --test-isolation=none tests/contract_review_local.test.mjs tests/contract_review_result.test.mjs tests/local_contract_review_server.test.mjs。模拟上游覆盖成功、缺密钥、鉴权/限流/超时、空/截断/畸形、错误 Origin/Host、过大输入、引用未命中和声明；不使用真实 API。若沙箱限制端口或子进程，如实报告实际运行结果，不移除测试。运行说明写清启动、凭据由用户本地设置、虚构材料验收、停止与离线回退。负责人另行做真实 API、浏览器 390px 和下载验收。交付列文件、diff 范围、运行命令/退出码和未验证事项。不改变 P0-2 结果契约，任务之外的缺陷只报告。
