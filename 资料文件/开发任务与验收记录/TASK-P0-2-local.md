# DeepSeek 任务单：P0-2 本地结构化结果契约

> 历史记录：下文路径与命令按迁移前布局保留，未按新目录重跑。现行入口见根目录 `README.md`。

## 背景与目标

产品负责人已确认执行本轮。扣子路线已放弃。P0-1 已交付企业来源格式校验，不是完整审查。本轮统一本地结构化 JSON 契约，实现引用核对、类型错误降级、导出声明以及主 Demo 适配。一次只做本任务，负责人审查后最多退回两轮。

当前为独立 worktree，已带入完整主 Demo 和 P0-1 文件。不得探查工作目录以外的项目、凭据或内部数据。

## 允许修改或新增

以下路径相对作品集目录 `AI合同审查工作台_面试作品集/`：

1. `tools/contract_review_result.cjs`：新增 Node/browser 共用的纯规范化及 Markdown 渲染逻辑（UMD，无依赖、无网络）。
2. `tools/normalize_contract_review.mjs`：新增 stdin JSON/stdout JSON CLI。
3. `tools/contract_review_result.schema.json`：新增完整 JSON Schema，明确结构和约束。
4. `tests/contract_review_result.test.mjs`：新增契约、CLI、浏览器内嵌逻辑一致性测试。
5. `demo/合同审查工作台.html`：仅结果适配、样例结果接入契约、未知风险及待核验展示、报告导出相关最小修改。
6. `skills/contract-review-local/SKILL.md`：增补本轮工具调用和输出契约，保留 P0-1 的边界。

## 禁止修改

上述清单之外所有文件，包括 HANDOFF、任务单、README、04、05、原 P0-1 Tool/测试、制度指引页、数据、PDF、原始工作流包、文档生成物、zip、Git/桥接配置。不要提交/推送、安装依赖、读取凭据或调用外部 API。不做 P0-3、PDF/Word 解析、模型调用、HTTP 服务、第0步或其他P1/P2。不改演示视觉主题、示例立场或样例内容。

## 具体改动

### 1. 规范契约

外层固定 `{result_json, markdown, url, meta}`。result_json 必有 `issues[] / summary / old_law[] / counterparty / meta / disclaimer`，可含 `contract` 元数据。内外 meta 内容一致，由同一份规范化数据生成，至少含 schema_version、partial、warnings（安全代码，不含原始正文）；workflow/prompt/model 元数据仅保留输入实际提供的值，不伪造模型、版本或耗时。

schema 明确 issue 的 id、severity（high/medium/low）、title、category、clause_ref、quote、analysis、suggestion、confidence（0..1）、quote_verified、needs_human_review；summary 含 risk_level（high/medium/low/unknown）、one_liner、按严重度统计。counterparty 可为 null，非空时支持现有展示字段，并兼容 P0-1 返回的 sources/not_acquired，使未获取维度不误写成无记录。

规范化纯函数接受 payload、contractText 和最少上下文；支持外层 result_json、旧 result、裸结构对象、JSON 字符串、传统 output/output1/output2 原文，限制解包层数。不把任意有 summary 的对象当作合格完整结果。未知类型、缺字段、null、非法数组元素都不能导致未捕获异常。

CLI 输入 `{payload,contract_text}`，返回外层契约。有效 JSON 但结果结构异常时返回可读降级 envelope；非法 stdin JSON/参数安全 JSON 错误+非零退出，错误结果也有声明，不回显底层异常或原始输入。`--help` 说明边界。

### 2. 引用和风险

每条 issue 的非空 quote 必须在 contractText 中逐字匹配才能 quote_verified=true；不能因 clause_ref 存在就算通过。建议同时返回首次匹配 UTF-16 起止位置，未匹配为 null。缺原文或未命中：quote_verified=false、confidence<=0.49、needs_human_review=true，显示“引用待核验”。high 一律需要人工复核。confidence 限定有限数及范围，不能接受NaN或字符串伪造。

按严重度排序并从实际 issue 计算统计。忽略模型伪造的统计；不让输入 summary.risk_level 掩盖高危。部分数据、原文降级、非法 issues 时不能默认低风险：已知high可保留high，其余不完整结果用unknown并标partial=true。完整、验证通过的空issues可以为low，但仍保留声明。不要把没有审查结果写成“未发现问题”。

### 3. 错误降级和导出

损坏模块安全降级：保留可读原始文本或已经通过校验的条目，标partial和安全warnings，风险待核验，界面不白屏。数组/字符串/对象都做类型守卫。重复id要避免DOM冲突。原文降级报告必须追加标准声明，结构化报告同样保留；上游自定义disclaimer不能替换或弱化标准声明。Markdown由规范化结果生成，不盲信上游markdown来绕过引用和声明校验。url仅接受安全http(s)；丢弃javascript等链接。

### 4. Demo

保持单HTML双击离线、无CDN、无新增网络请求。把共用cjs源码完整内嵌到独立script区块，标记 `CONTRACT_REVIEW_RESULT_START/END`；测试比较内嵌逻辑与源文件（仅统一换行），避免两套规则漂移。只在浏览器环境设置明确的全局工具名，Node使用module.exports。

样例、规则模拟、API结果都经规范化逻辑后再适配到现有view model；样例不走rawResult。保留9条问题（4高4中1低）、9个原文高亮、9条页边注、旧法/企业信息/报告内容。未知风险在结果印章、报告及历史中正确显示“待核验”，不能落到默认低风险。原文降级展示警示，不显示“无问题”。问题卡片/批注/报告能看到引用待核验与人工复核标记。

企业维度未配置/未获取必须如实显示，不得因为P0-1的not_acquired被转换为空数组就显示“未查询到异常记录”。P0-1原始结构数据保留且安全渲染。

### 5. Skill

按skill-creator原则只补必要调用说明、schema路径、输入示例、降级与证据边界。Skill不得自行跳过工具编造置信度、引用核验状态、法律效力或企业事实。说明本轮仅契约/展示，真实模型/API尚未实现。不宣称已全局安装/MCP注册。

## 验收命令与步骤

从作品集目录：

```powershell
node --check tools/contract_review_result.cjs
node --check tools/normalize_contract_review.mjs
node --test tests/contract_review_local.test.mjs tests/contract_review_result.test.mjs
'{"payload":{"issues":{},"summary":{}},"contract_text":"虚构合同"}' | node tools/normalize_contract_review.mjs
```

测试至少覆盖：规范envelope、旧result/字符串、缺字段与错误类型、空输入、坏数组元素、引用命中/未命中/缺文本、high强制复核、置信度越界、伪统计、重复id、原文报告声明、恶意disclaimer、URL协议、P0-1企业未获取维度、嵌入一致性、CLI成功/失败。只用虚构材料，不为测试安装任何依赖。自行运行能跑的命令；spawn EPERM可用node --test --test-isolation=none，并如实列明，别耗时探查环境。浏览器移动端及console最终由负责人验证，不编造浏览器测试记录。

## 交付格式

文件清单；关键改动和实际diff范围；运行命令/退出码/结果；未验证事项/风险；明确真实API未运行、扣子已放弃。禁止声称只靠规范化旧Markdown就完成真实审查。完成后停止，不扩大范围。
