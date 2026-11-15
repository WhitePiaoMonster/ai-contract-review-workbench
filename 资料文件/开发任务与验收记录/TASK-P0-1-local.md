# P0-1：本地企业信息分支（局部交付已验收）

> 历史记录：下文路径与命令按迁移前布局保留，未按新目录重跑。现行入口见根目录 `README.md`。

日期：2026-11-08。用户已决定放弃扣子，采用本地 skill/tool。
状态：接入阻塞已按产品负责人授权解除。DeepSeek 执行任务 `contract-local-p01-20261108-02`，经负责人第一轮退回，修正任务 `contract-local-p01-20261108-03` 完成；负责人在主目录独立运行 29 项测试全部通过。本任务仅局部企业步骤验收，不代表真实企业查询、完整合同初审、P0-2 或 P0-3 完成。详细记录见 HANDOFF 最新说明。

## 背景与目标

原工作流存在企业查询孤立节点、固定公司名，以及工商/年报输入被当成经营异常/纳税信用总结的问题。不再修复或生成扣子 YAML。本任务将企业分支的动态主体输入、来源校验、确定性汇总落为本地可执行工具，并提供项目内 Skill 指令。

本轮仅交付企业步骤，不交付完整合同初审，不宣称真实企业查询成功。

## 允许新增的文件

以下路径均相对 `AI合同审查工作台_面试作品集/`：

- `skills/contract-review-local/SKILL.md`
- `tools/contract_review_local.mjs`
- `tests/contract_review_local.test.mjs`

## 禁止修改的文件及行为

除上述三个文件外均不得修改。尤其禁止修改制度源 PDF、原始导出包、Demo、data、现有 Skill/Tool、Markdown 文档、生成文档及 zip；HANDOFF 由负责人维护。禁止安装依赖、修改桥接配置、提交或推送 Git、读取凭据、写入 Token、加入真实主体数据、删除免责声明。

## 具体改动

1. 使用 Node 内置模块实现导出纯函数及 stdin JSON → stdout 单一 JSON 的 CLI，提供 `--help`。错误返回安全错误码、通用说明、非零退出码，不回显原输入或底层异常。
2. 接受显式 `company` 及可选 `registration`、`annual_reports` 来源。没有公司时返回 `not_identified`；没有来源时标记 `not_configured` 或 `unavailable`。不联网，不假装完成查询，不使用固定公司名。
3. 每个来源包含 `company`、`status`（ok/empty/error）、`data`，可选 `source/queried_at`。主体首尾去空白后必须严格一致；来源类型、状态及 data 形状须有明确校验，拒绝无效来源和主体错配。明确 ok/empty/error 各自允许的 data 形状，不能把空对象当作有效查询结果。
4. 字段语义固定为工商登记 registration、年报 annual_reports。经营异常 abnormal、纳税信用 tax_credit 明确标为未获取；不能据工商/年报推断其他维度。确定性摘要只说明已提供、空记录、失败或未配置的来源，不生成未经证实的企业风险结论。保留通过校验的原始数据供人工核对。
5. 每个成功及降级结果保留“AI 初审辅助，不构成法律意见”的声明。错误结果也应保留用途边界。
6. Skill frontmatter：name 为 contract-review-local，description 限定本地合同初审企业信息步骤。说明从作品集目录调用 CLI 的命令、输入例子、来源边界、主体未识别时追问、未获取不等于无风险。说明常规审查、旧法初筛、真实 API 尚未实现，不声称完整系统、全局安装或 MCP 注册完成。不要复制制度内容。
7. 测试覆盖空主体、未配置来源、两源有效、empty/error、主体错配、非法类型、错误字段、免责声明及 CLI 成功/失败退出码。只使用“虚构测试主体甲”等虚构材料，无网络。

## 明确不做

P0-2 全量 result_json 契约、常规审查模型调用、旧法初筛、HTTP 服务、真实企业 API、前端接入、第 0 步、GitHub 发布。不得把局部企业结果称为完整 P0 系统完成。

## 验收命令

在作品集目录执行：

```powershell
node --check tools/contract_review_local.mjs
node --test tests/contract_review_local.test.mjs
'{"company":"虚构测试主体甲"}' | node tools/contract_review_local.mjs
'{"company":""}' | node tools/contract_review_local.mjs
```

负责人另行比较全目录文件 SHA256、审查代码和关键边界输入，不仅依赖执行者编写的测试。
Skill 应运行 skill-creator 的 quick_validate.py；若没有可用 Python，记录未运行及原因，不声称验证成功，不自行安装。

## 交付格式

1. 文件清单及三项历史 P0 的本地对应关系。
2. 实现差异说明；项目无 Git 时不得编造 git diff。
3. 实际执行的命令、退出码和结果。
4. 本地确定性验证、真实 API 验证分别列明。
5. 未解决问题及风险；所有真实 API 标为未运行，扣子路线标为已放弃。

一次只执行本任务；不自行扩展。负责人审查后最多打回两轮。
