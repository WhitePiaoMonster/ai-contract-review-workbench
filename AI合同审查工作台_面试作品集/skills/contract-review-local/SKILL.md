---
name: contract-review-local
description: 本地合同初审中的企业信息与结果契约步骤：校验显式企业来源，规范化 result_json/markdown/url/meta，逐字核对引用并安全降级；不联网，不调用模型，不推断未获取的企业事实。
---

# contract-review-local

## 适用范围

本 Skill 处理本地合同初审中的两个确定性步骤：

1. 企业信息步骤：接收调用方显式提供的企业主体、工商登记（`registration`）和年报（`annual_reports`）来源，做格式校验与汇总。
2. 结果契约步骤：把模型或工作流产出的结果规范化为 `{result_json, markdown, url, meta}`，逐字核对引用、重算风险统计、追加标准声明并安全降级。

本 Skill 不负责常规合同审查、旧法初筛，也不调用真实企业 API 或模型 API。它不是完整合同审查
系统，不包含全局安装或 MCP 注册，不生成扣子工作流。本轮只做契约、展示与本地测试；真实模型/API
尚未实现。

## 在作品集目录调用

命令必须在 `AI合同审查工作台_面试作品集/` 目录执行：

```powershell
node tools/contract_review_local.mjs
node tools/contract_review_local.mjs --help
```

最小输入：

```powershell
'{"company":"虚构测试主体甲"}' | node tools/contract_review_local.mjs
```

带来源的输入示例（仅使用虚构材料）：

```powershell
@'
{
  "company": "虚构测试主体甲",
  "registration": {
    "company": "虚构测试主体甲",
    "status": "ok",
    "data": {
      "legal_name": "虚构测试主体甲",
      "registration_no": "虚构登记号甲",
      "registration_status": "虚构存续"
    },
    "source": "人工提供的虚构样例",
    "queried_at": "2026-11-08T00:00:00Z"
  },
  "annual_reports": {
    "company": "虚构测试主体甲",
    "status": "ok",
    "data": [
      { "year": 2025, "note": "虚构年报记录" }
    ]
  }
}
'@ | node tools/contract_review_local.mjs
```

CLI 从标准输入读取一个 JSON 对象，向标准输出写入一个 JSON。退出码 `0` 表示已
生成结果（包括 `not_identified`、`not_configured`、`degraded`）；退出码 `1`
表示参数、输入或处理失败，此时输出安全错误 JSON，不回显原输入。

## P0-2 结果契约工具

结果契约工具与 P0-1 企业信息工具分开调用。命令必须在
`AI合同审查工作台_面试作品集/` 目录执行：

```powershell
node tools/normalize_contract_review.mjs --help
'{"payload":{"issues":[],"old_law":[],"summary":{"one_liner":"未发现可明确判断的问题"}},"contract_text":"虚构合同正文"}' | node tools/normalize_contract_review.mjs
```

- 输入：`{payload, contract_text}`。`payload` 支持外层 `result_json`、旧 `result`、
  裸结构化对象、JSON 字符串，以及传统 `output` / `output1` / `output2` 原文。
- 输出：外层契约 `{result_json, markdown, url, meta}`。
- Schema：`tools/contract_review_result.schema.json`。
- 实现：`tools/contract_review_result.cjs`；Demo 内嵌同一份 UMD 源码，测试会比较
  内嵌逻辑与源文件，禁止维护第二套规则。

### 输出契约

`result_json` 必有：

- `issues[]`：`id`、`severity`（`high`/`medium`/`low`）、`title`、`category`、
  `clause_ref`、`quote`、`analysis`、`suggestion`、`confidence`（0..1）、
  `quote_verified`、`needs_human_review`，并附首次匹配的 `quote_start` /
  `quote_end`（UTF-16，未匹配为 `null`）。
- `summary`：`risk_level`（`high`/`medium`/`low`/`unknown`）、`one_liner`、
  按实际 issue 计算的 `counts`。
- `old_law[]`、`counterparty`、`meta`、`disclaimer`；可含 `contract`、
  `task_id`、`raw_text`。
- `meta` 至少含 `schema_version`、`partial`、安全警告代码 `warnings`；
  `workflow` / `prompt` / `model` / `duration_ms` 只在输入实际提供时保留，
  不得伪造模型、版本或耗时。外层 `meta` 与 `result_json.meta` 内容一致。

### 引用与风险规则

- 非空 `quote` 必须在 `contract_text` 中逐字匹配，才可 `quote_verified=true`；
  `clause_ref` 存在不能替代原文核对。
- 未匹配、缺原文、`quote` 为空：`quote_verified=false`、`confidence<=0.49`、
  `needs_human_review=true`，展示“引用待核验”。
- `high` 一律 `needs_human_review=true`。
- `confidence` 只接受有限数字且在 0..1；字符串、`NaN`、越界值安全降级，
  不能据此伪造高置信度。
- 忽略输入伪造的统计；`risk_level` 由实际 issue 重算，输入 `summary.risk_level`
  不得掩盖 `high`。不完整结果除已知 `high` 外使用 `unknown` 并标 `partial=true`；
  完整、验证通过的空 `issues` 可以为 `low`，但仍保留声明。
- 不得把“没有审查结果”写成“未发现问题”。

### 降级、声明与链接

- 未识别的对象、损坏数组、缺字段、原文 Markdown/文本都返回可读降级 envelope：
  保留 `raw_text` 或已通过校验的条目，`partial=true`，风险待核验，不白屏。
- `markdown` 由规范化结果生成，始终追加标准声明：
  `AI 初审辅助，不构成法律意见。本结果仅用于合同初审和修改讨论，不替代执业律师审查或法律意见。`
  上游 `markdown` 和自定义 `disclaimer` 不能替换或弱化标准声明。
- `url` 只接受安全 `http(s)`；`javascript:`、`data:`、`file:` 等链接必须丢弃。
- 重复 `id` 会去重，Demo 仍应使用唯一 DOM id。

### 企业维度

`counterparty` 可为 `null`。非空时保留现有展示字段，并兼容 P0-1 的
`sources` / `not_acquired`。未获取或未配置的维度必须如实显示“未获取”或“未配置”，
不能转换为空数组后显示“未查询到记录”。`empty` 只表示来源返回空记录，不等于无记录、
无风险；`error` 不等于无风险。工商登记原始字段保留供人工核对。

## 输入边界

顶层只接受 `company`、`registration`、`annual_reports`。后两者为可选来源；
来源对象必须包含 `company`、`status`、`data`，可选 `source`、`queried_at`。
不接受未知字段。额外业务字段须由调用方先规范化或移除，本工具会拒绝而不会
静默丢弃。

- `company`：显式主体字符串；首尾去空白后，来源主体必须与它严格一致。
- 来源 `status`：只能是 `ok`、`empty`、`error`。
- `source`、`queried_at`：可选的、去空白后非空的字符串。

### 工商登记 registration

`ok` 的 `data` 必须是非空对象，且只允许以下工商字段：

`legal_name`、`registration_no`、`registration_status`、`credit_code`、
`legal_rep`、`registered_capital`、`established_date`、`address`。

每个出现的字段值必须是非空字符串。`legal_name` 存在时，去空白后必须与请求的
`company` 严格一致；否则拒绝。`{ "foo": "bar" }`、`{ "registration_no": null }`、
`{ "registration_no": "" }` 以及包含非工商字段的对象都不是有效输入。

### 年报 annual_reports

`ok` 的 `data` 必须是非空数组。每一项必须是对象，且只允许：

- `year`：必填，`1900..2100` 的整数。
- `note`：可选，非空字符串。
- `source`：可选，非空字符串。

缺少年份、年份越界或非整数、空字符串、无关字段以及空对象都会被拒绝。

### empty 与 error

- `empty` 的 `data`：`null`；`registration` 也接受 `{}`，`annual_reports` 也接受 `[]`。
- `error` 的 `data`：只能为 `null`。

`ok` 状态下的空对象、空数组、未知结构、类型错误、主体错配或字段缺失，都不会被
当作有效输入。

## 主体未识别时

如果用户没有给出明确的企业名称，或输入为空、空白、`null`，CLI 返回
`not_identified`。此时必须向用户追问具体企业主体，不能猜测、补全、沿用历史
固定公司名或伪造来源。

如果返回 `not_configured`，说明本次没有提供对应来源；如实告知“未获取”，
不要改写成“无异常”或“无风险”。

## 来源与解释边界

字段语义固定为：

- `registration`：工商登记。
- `annual_reports`：年报。
- `abnormal`：经营异常，本步骤固定标记为 `not_acquired`。
- `tax_credit`：纳税信用，本步骤固定标记为 `not_acquired`。

不得根据工商登记或年报推断经营异常、纳税信用或其他未经提供来源支持的企业风险
结论。`empty` 只表示空记录，`error` 只表示查询失败，二者都不等于“无风险”；
`not_configured` 也不等于“无风险”。

摘要只说明已提供、空记录、失败、未配置和未获取状态，并注明格式校验通过不等于真实性
核验；它不宣称查询成功或主体真实性已核验。通过校验的原始 `data` 会保留在输出中，
供人工核对，不应被改写或补造。

## 输出与声明

主要输出字段：

- `status`：`ok`、`degraded`、`not_identified` 或 `not_configured`。
- `sources`：两个来源的状态、原始数据及可选元数据。
- `not_acquired`：经营异常、纳税信用未获取。
- `summary`：确定性中文摘要，只描述提供与格式校验状态。
- `disclaimer`：`AI 初审辅助，不构成法律意见`。
- `purpose_boundary`：用途边界说明。

结果契约步骤的输出额外包含标准声明：
`AI 初审辅助，不构成法律意见。本结果仅用于合同初审和修改讨论，不替代执业律师审查或法律意见。`

每个成功、降级和错误结果都保留 `AI 初审辅助，不构成法律意见`。向用户汇报时
必须保留该声明，不得删除或改写成法律意见。

## 证据边界

- 不得跳过本工具自行编造 `confidence`、`quote_verified`、`needs_human_review`、
  `risk_level`、旧法状态或企业事实。
- 本工具只做本地规范化、逐字引用核对和展示，不是真实模型审查，也不判断条款法律效力。
  真实模型/API 未运行；不得把本地规则模拟或规范化旧 Markdown 说成“已完成真实审查”。
- 企业信息只来自调用方显式提供的数据；未获取、未配置、空记录和查询失败都必须如实说明，
  不得推断为“无异常”或“无风险”。
- `quote_verified=true` 只证明该字符串在本次 `contract_text` 中逐字出现，不证明条款真实、
  完整或法律上有效；仍需人工复核。
- 不得声称本 Skill 已全局安装、已注册 MCP 或已接入真实扣子工作流。

## 未实现范围

常规合同审查模型调用、真实企业 API、HTTP 服务、PDF/Word 解析、浏览器端最终验收、
第 0 步、GitHub 发布和完整 P0 系统均未由本 Skill 实现。真实模型/API 未运行。
扣子路线已放弃，本 Skill 不修改或生成扣子 YAML。
