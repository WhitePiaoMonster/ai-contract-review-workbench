# Skill 与 Tool：怎么分工

## 结论

**Skill 为主，Tool 为辅（混合架构）。**

- **Skill** 负责“听懂问题、补齐条件、解释结果、追问例外”：合同名称到类别的映射、重大/担保/上报三个条件的识别、多轮对话、按用户角色组织输出。
- **Tool** 负责“给确定答案”：37 类合同 → 牵头部门、会议/线上门槛、审批路径、3/5 个工作日时限、9 项清单、制度条款原文。Tool 直接读 `data/合同评审制度库.sqlite`，结果可审计、可版本化、可被其他工作流复用。

纯 Skill 的问题：制度条款写进提示词，更新一次要改提示词；模型可能记错条款号；37 类矩阵和 9 步流程占大量 token；无法留审计记录。

纯 Tool 的问题：用户不会一上来就给 `category_no` 和三个布尔值；Tool 也不会解释“为什么”、不会处理“我们是政府平台公司、还要成立项目公司”这种自然语言；更不会在类别不确定时追问。

所以：**Skill 做编排，Tool 做事实源。** 模型不得绕过 Tool 自行回答会议门槛和审批路径。

## 目录

| 文件 | 作用 |
|---|---|
| `../skills/合同评审流程指引/SKILL.md` | Skill 指令：槽位、工作流、输出模板、规则优先级、常见错误、示例 |
| `contract_review_policy_tool.json` | 两个工具的 schema：`get_contract_review_guidance`、`search_policy_clauses` |
| `contract_review_policy_tool.py` | 参考实现，Python 标准库，读 SQLite；可包成 HTTP/MCP/扣子插件 |
| `../data/合同评审制度库.sqlite` | 数据源（脱敏，16 条条款 / 9 项清单 / 9 步流程 / 38 行矩阵） |
| `../demo/合同评审流程指引.html` | 离线演示页：把同一套规则做成前端确定性引擎，不依赖大模型 |

## 在扣子/Claude 里怎么接

### 方案 A：扣子插件 + 工作流

1. 把 `contract_review_policy_tool.py` 的 `get_guidance()` 包一个 HTTP 接口（FastAPI/Flask 均可），入参/出参按 JSON schema。
2. 在扣子创建插件，导入 `contract_review_policy_tool.json` 的 schema；或者手动建两个工具。
3. 在工作流里加一个 LLM 节点做槽位抽取，再接插件节点；插件返回后再由 LLM 节点按 Skill 的输出模板组织语言。
4. 插件超时/失败时，LLM 节点不得编造结论，应回复“制度工具暂不可用，请联系法律合规部门”。

### 方案 B：Claude MCP

把 `get_guidance()` / `search_clauses()` 包成 MCP tool（stdio 或 HTTP），工具名和 schema 保持不变。Skill 文件放在项目的 `skills/` 下，Claude 读取后按其中的工作流调用。

### 方案 C：只用离线页面

`demo/合同评审流程指引.html` 已经用 `data/合同评审制度库.js` 实现同样的判断逻辑，适合面试现场演示、断网环境、或没有 LLM 运行时的场景。页面是“工具型”的确定性规则引擎，不调用大模型。

## 调用示例

```bash
# 会议评审 + 上报公司
python tools/contract_review_policy_tool.py guidance \
  '{"category_no":5,"category_name":"项目投资协议","is_major":true,"report_level":"company"}'

# 日常采购：线上评审
python tools/contract_review_policy_tool.py guidance \
  '{"category_no":28,"category_name":"工程物资采购"}'

# 用户想线上，但担保合同强制会议：返回 conflicts
python tools/contract_review_policy_tool.py guidance \
  '{"category_no":16,"involves_guarantee":true,"method_preference":"online"}'

# 检索原文
python tools/contract_review_policy_tool.py search '{"query":"担保","limit":3}'
```

`get_guidance()` 的关键返回：

```json
{
  "required": true,
  "method": "meeting+online",
  "method_label": "会议评审 + 线上流程",
  "meeting_reasons": ["该合同类别属于制度明确要求先召开评审会的重大经济合同（第十七条）"],
  "lead_role": "经营开发部门",
  "approval_path": ["承办部门", "参评部门", "法律合规部门", "首席合规官", "分管领导", "总经理", "法定代表人", "上报公司审批"],
  "timeline": {
    "meeting_materials_working_days": 3,
    "online_signoff_working_days": 3,
    "archive_working_days": 5
  },
  "conflicts": [],
  "checklist": ["…9 项…"],
  "process": ["…8–9 步…"],
  "citations": ["…条款原文…"],
  "disclaimer": "…"
}
```

## 设计取舍

1. **为什么不是把 37 类矩阵写进 Skill**：矩阵会随制度修订变化，写进提示词就会“两份真相”。Tool 读数据库，改数据即生效。
2. **为什么保留 `category_name` 又要求 `category_no`**：名称给人看，编号给机器算；两者不一致时以编号为准，避免模型用名称猜规则。
3. **为什么 `required` 恒为 true**：制度第十二条要求所有合同评审后方可签字盖章，没有“免评审”分支。Tool 不提供 `skip` 选项，是为了防止被误用。
4. **为什么 `conflicts` 不直接改用户选择**：先如实返回冲突，让 Skill 在回答里解释“制度要求会议，线上不能替代”；不是悄悄替用户做决定。
5. **为什么离线页面不接大模型**：评审门槛是确定性规则，用大模型反而增加不稳定性和成本；大模型适合做“解释和追问”，不适合做“37 类映射 + 条款号记忆”。

## 边界

- 数据是脱敏摘录，不替代正式制度；正式执行以公司发布文本为准。
- 涉及法律判断、争议解决、担保/投资结构，转法律合规部门或执业律师。
- 不要对外披露数据文件；不要把真实公司名、文号、金额写回 `_build_policy_db.py`。
- 修改制度后：改 `_build_policy_db.py` 的 `CLAUSES`/`MATRIX`/`RULES`，重新生成 SQLite/JSON/JS，再跑本目录的测试命令。
