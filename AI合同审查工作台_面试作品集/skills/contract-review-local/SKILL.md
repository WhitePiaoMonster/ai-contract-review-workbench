---
name: contract-review-local
description: 本地合同初审中的企业信息步骤，校验显式企业主体与工商登记、年报来源的最小数据结构并输出确定性汇总；不联网，不推断经营异常或纳税信用。
---

# contract-review-local

## 适用范围

本 Skill 只处理本地合同初审中的企业信息步骤：接收调用方显式提供的企业主体、
工商登记（`registration`）和年报（`annual_reports`）来源，做确定性格式校验与汇总。

本步骤不负责常规合同审查、旧法初筛，也不调用真实企业 API。它不是完整合同审查
系统，不包含全局安装或 MCP 注册，不生成扣子工作流。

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

每个成功、降级和错误结果都保留 `AI 初审辅助，不构成法律意见`。向用户汇报时
必须保留该声明，不得删除或改写成法律意见。

## 未实现范围

常规合同审查模型调用、旧法初筛、真实企业 API、HTTP 服务、前端接入、完整
`result_json` 契约、第 0 步、GitHub 发布和完整 P0 系统均未由本 Skill 实现。
真实企业 API 未运行。扣子路线已放弃，本 Skill 不修改或生成扣子 YAML。
