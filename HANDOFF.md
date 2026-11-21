# Codex 交接文档：AI 合同审查工作台面试作品集

> **2026-11-21 文档输入更新**。本地真实模式支持 PDF、JPG、PNG、Word .doc/.docx、UTF-8 TXT 和粘贴文本。扫描 PDF 与单张图片使用浏览器内的简体中文和英文 OCR。PDF 有文字层的页优先用文字层，扫描页识别后按原页序合并。DOCX 在浏览器内解析，旧版 .doc 只交给同源本机服务提取。核对全文并确认后进入第 0 步，再单独确认向 DeepSeek 发送正文、立场和审查重点。单文件最多 10 MiB，PDF 最多 300 页且最多 20 页本机 OCR，正文最多 20,000 个 UTF-16 码元。OCR 可能错字或漏字，请与原件逐页核对，发现错误可在粘贴文本入口使用纠正后的文字。表格、页眉页脚和 Word 内嵌图片请按原件核对。

> 2026-11-20 文档上传更新。 本地真实模式可上传带文字层的 PDF、Word DOCX 和 UTF-8 TXT，也可粘贴文本。PDF 和 DOCX 在浏览器本机解析，先核对全文并确认，再进入第 0 步；确认向 DeepSeek 发送后，才提交正文、立场和审查重点。单文件最多 10 MiB，PDF 最多 300 页，DOCX 声明解压总量最多 50 MiB、正文 XML 最多 2 MiB，正文最多 20,000 个 UTF-16 码元。扫描件需在本地先做 OCR，旧版 .doc 请另存为 .docx。复杂排版、图片文字、页眉页脚等请与原件逐项核对。

> **2026-11-20 新版 ZIP 真实 API 工程回归通过**。解压 60 个文件与正式 ZIP 一致。虚构采购合同经本机 HTTP 到 deepseek-flash 返回 200，约 10.7 秒，4/4 引用及偏移匹配，3 条高风险均标人工复核。取消外发零请求，确认后一次 POST，导出保留免责声明。第一版工程证据与产品走查表见资料文件/开发任务与验收记录/V1-ACCEPTANCE-20261120.md。受控试用、模型质量和 v1.0 发布仍待产品验收。

> **2026-11-19 POL-02 与交付更新验收通过**。修改独立页条件会清空旧结果，重新生成后开放导出。已重建 00–05 Word/PDF 和 60 文件本地 ZIP。解压 86 项测试、启动自检和离线预览导出通过。旧包归档，后续按展示＋受控试用标准做最终产品验收。详见资料文件/开发任务与验收记录/POL-02-DELIVERY-ACCEPTANCE.md。

> **2026-11-19 POL-01 验收通过**。独立指引页复制和下载已恢复，两个虚构类别的浏览器原生复制、下载、文件名、制度依据及免责声明通过。模拟剪贴板权限拒绝提示通过，86 项回归通过。旧交付包仍含旧页面，待统一更新。POL-02 待处理。详见资料文件/开发任务与验收记录/POL-01-ACCEPTANCE.md。

> **2026-11-19 合同评审流程指引功能说明技术审查通过**。05文档对齐独立指引页、主工作台第0步、共享JS、Python参考Tool与Skill指令的实际边界。第0步已接入但人工选类，可预览/确认/跳过，条件变更失效，条件不进审查报告；独立页能力不同，不是已部署Agent。新增POL-01独立页复制/下载读取g.c.category与核心返回category不匹配的静态缺口、POL-02独立页旧结果不失效、POL-03描述与Python实现差异、POL-04参考Skill未部署及适用性边界。本轮仅记录，未改代码或运行复现；详见资料文件/SDLC/GUIDANCE-REVIEW-20261119.md。保留10项历史测试，不把历史通过当本轮回归。制度适用性/授权和模型质量未验；数据、Tool/Skill、源PDF、代码和旧包未改，Word/PDF/PNG未刷新，未标v1.0。下一轮建议先处理独立指引页复制/下载缺口，再统一交付材料。

> **2026-11-19 历史工作流文档技术审查通过**。04_工作流梳理与优化.md区分原扣子draft静态事实、历史未实施建议和当前本地替代；保留17项审计问题及10项历史验收设想的处理去向，审计编号与开发里程碑编号分开。原“画布与导出不一致”证据不足，已撤回确定性判断；未修改原导出，未运行扣子，运行时未运行/待回归，路线已放弃。负责人独立审查，详见资料文件/SDLC/WORKFLOW-REVIEW-20261119.md。代码、测试、制度数据及交付包未改，旧Word/PDF/PNG仍待统一同步，非最终发布验收。下一份建议审核05合同评审流程指引功能说明。

> **2026-11-18 方案设计技术审查通过**。02_方案设计.md对齐已审需求/PRD/spec与当前三条运行路径，收回旧扣子/企业/飞书/持久化和性能定价承诺，保留6项原ADR并新增制度来源ADR。DeepSeek执行并返修一次，Codex独立审查；33个链接/锚点、表格、ADR和范围检查通过。新增观察A-01：提示词省略无引用问题与规范化层保留待核验问题的差异，未改代码、覆盖影响未测。记录见资料文件/SDLC/ARCHITECTURE-REVIEW-20261118.md。未重跑测试/API，Mermaid未渲染，60文件包及旧Word/PDF/PNG未同步；非最终发布验收。下一份建议审核04历史工作流审计。

> **2026-11-16 PRD技术审查通过**。03_PRD.md已按第一版面试展示＋受控试用对齐需求/spec和实际页面、接口，14个FR/104个AC定义唯一，原48个AC编号均保留；39个链接/锚点及表格/范围检查通过。DeepSeek形成初稿，首单及两轮返修均QUOTA失败，Codex按约定接手修正并独立验收，未编造执行者交付或测试。记录见资料文件/SDLC/PRD-REVIEW-20261116.md。运行代码和交付包未改，未重跑测试/API；60文件包与旧Word/PDF仍旧，不含最新源文档更新。下一份建议审核02方案设计，非最终发布验收。

> **2026-11-15 需求分析审查通过**。01_需求分析.md已对齐第一版“面试作品展示＋受控试用”，明确证据/假设/虚构场景、三类角色和旅程、当前范围与待决策、可观察指标及研究提纲。DeepSeek修订，Codex退回一轮后复核通过；记录见资料文件/SDLC/REQUIREMENTS-REVIEW-20261115.md。本轮仅文档审查，未新增调研或测评，未重跑测试/API；PRD和代码未改，60文件zip及旧Word/PDF未刷新、不含本轮需求更新，待后续统一同步。下一份审核PRD，非最终发布验收。

> **2026-11-15 设计规格审查通过**。资料文件/SDLC/spec.md已从旧P0-3草案更新为第一版当前设计，基于c14430e；DeepSeek修订，Codex退回一轮后审查通过。67个本地链接/锚点、表格、范围和空白检查通过；设计差异已列G/D台账，本轮不修业务代码，不重跑测试/API，不改60文件交付包。技术规格通过不等于质量、试用或最终版本通过。记录见资料文件/SDLC/SPEC-REVIEW-20261115.md，下一份审核为需求分析与PRD。

> **2026-11-15 目录分类与双击启动验收**。运行在运行文件、测试在测试文件、SDLC/任务/参考资料在资料文件，展示文档在原面试作品集，zip在交付包。根README为总入口。DeepSeek实现，退回一轮修复启动计时、密钥继承和入口文案后，Codex完成D盘迁移与独立验收。70个原文件均有对应位置，26个数据/生成件/图片哈希不变；七个核心代码与原基线一致，86项测试及HTTP/离线390px、1368组规则对照通过。实际无密钥CMD启动、重复复用、离线打开命令通过，未实际鼠标双击或Ctrl+C体验验收，未运行真实API。当前交付详情见资料文件/开发任务与验收记录/REORG-ACCEPTANCE.md；Word/PDF仍旧，尚未标记v1.0。
>
> **以下为历史记录**：保留当时的路径、命令和验证边界，未按新目录重跑，也不伪造重跑结果。需要现行入口时以上一段、根 `README.md` 和 `运行文件/README.md` 为准；涉及 `AI合同审查工作台_面试作品集/tools`、`demo`、`tests`、`data`、`SDLC/`、根 `TASK-*.md` 的旧路径均按历史布局阅读。
>
> **2026-11-14 第一版用途与计划文档审查**。产品负责人确定第一版按“面试作品展示＋受控试用”验收，日常真实合同审查在第一版验收后另立下一版。DeepSeek 修订 SDLC/PROJECT-BASELINE.md、intent.md、plan.md，负责人退回一轮纠正文件状态、代码基线/发布、引用定位、评测分母、停服务顺序和重复审批口径后审查通过。逐份结论见 SDLC/PLAN-REVIEW-20261114.md，派单见 TASK-V1-PLAN-DOCS.md。
>
> **本轮验证边界**：独立范围、Markdown 链接、日期、凭据模式、空白和语义检查通过；执行者只改三份批准文档。代码、制度数据、原测试及 51 文件 zip 未修改；86 项工程测试、1,368 组规则和真实 API 等为此前证据，本轮未重跑。Word/PDF 仍旧，构建阻塞未处理。尚未标记 v1.0，未开展业务评测或受控试用；评测阈值/人员/日程及最终交付仍待后续决定。下一份审核为主项目 SDLC/spec.md，再与需求、PRD、方案逐份对照。本轮通过不代表六阶段全量文档已同步。

> **2026-11-13 P1-1 验收通过**。主工作台“开始审查”进入可跳过的制度指引第 0 步；手工选类别及重大/担保/上报/方式，生成预览后确认。条件变化使预览失效，返回后重置；缺制度数据时说明并允许跳过。两页共用纯规则模块，本机服务仅增加固定静态资源白名单；制度数据不发模型、不进 Git。快速示例保持原路径。
>
> **验收证据**：86/86 Node 测试（原 64 + 新增 22）；共享 JS 与 Python Tool 的 1,368 组输入对照一致；D 盘隔离副本制度生成成功、生成文本与正式数据一致，Tool CLI 四条路径通过。HTTP 及离线 file 入口在无头 Edge 的 390px 下无横向溢出、无控制台错误；12 条引用、9 项清单、8/9 流程、示例 9 问题/9 高亮/9 批注及 Markdown 免责声明通过。取消真实发送确认零请求，接受后一次模拟请求。
>
> **交付与限制**：51 文件 zip 完整性及逐项内容核对通过，解压后 86 项测试通过。DeepSeek 完成实现，负责人退回一轮修复独立页图标 404 和 1px 溢出后独立验收。P0-3 模型适配器和结构化契约未改；本轮未重复真实 API 验证，未运行扣子。Word/PDF 构建已尝试，Pandoc / LibreOffice 缺失，既有生成件未刷新。下一步建议为文档现状同步及业务评测，再做最终版本验收；尚不标记 v1.0。任务与执行证据见根目录 TASK-P1-1.md。下方为历史记录，状态以本条为准。

> **2026-11-10 P0-3 验收通过**。DeepSeek 两次执行均超时，保留其服务、适配器、页面和测试。负责人补运行说明、修站点图标 404、独立验收。无头 Edge 从本机工作台提交虚构采购合同，经 DeepSeek deepseek-flash 返回 HTTP 200。3 条问题的引用全部逐字匹配，实际响应与导出约 13.0 秒。报告含免责声明，390px 无横向溢出、无控制台错误。应用测试凭据只从无回显标准输入进入验证进程。
>
> **交付记录**。64 项 Node 测试通过，49 文件 zip 逐项核对且解压后复验通过。运行入口见作品集 tools/P0-3-local-run.md。真实链路为一次虚构样例验收，模型质量与业务试用尚待验证。Word/PDF 构建环境仍缺依赖，沿用既有生成件。下一里程碑为 P1-1 制度指引第 0 步。

> **2026-11-09 P0-2 验收记录**：DeepSeek 任务 `contract-local-p02-20261108-01` 已交付。结构化契约统一为 `result_json / markdown / url / meta`。本地 CLI 与单文件 Demo 使用同一规范化逻辑。引用逐字匹配，未命中标为待核验并降置信度，高风险要求人工复核。异常结果保留可读原文并显示待核验，两种 Markdown 导出保留标准声明。
>
> **验证**：Node 51 项通过，当前沙箱需使用 `--test-isolation=none`。离线无头 Edge 在 390px 下验证 9 条问题（4 高 / 4 中 / 1 低）、9 个原文高亮、9 条页边注、无横向溢出、无控制台错误和下载声明。zip 共 45 文件，内容逐项核对，解压后测试通过。文档构建环境仍缺 Pandoc / LibreOffice，Skill 自动校验缺 PyYAML，既有生成物沿用。真实模型及 API 待 P0-3。
>
> **GitHub 节点**：产品负责人已确认 P0-2 验收后首次推送到 `WhitePiaoMonster/ai-contract-review-workbench` 私有仓库。首推范围为已审阅的本地源文件、虚构 Demo 和测试。P0-3、P1-1 及最终验收通过后标记 `v1.0`。

> **2026-11-08 最新路线决定（优先于下文历史扣子任务）**：产品负责人已明确放弃扣子路线，改为项目内本地 skill/tool。优先级仍为 P0-1 企业分支语义与主体修复 → P0-2 结构化输出 → P0-3 本地服务及真实 API → P1-1 第 0 步。项目完成后使用 GitHub 管理，仓库及可见性待确定；尚未初始化或上传。
>
> **当前执行状态**：本地 P0-1 企业信息步骤已由 DeepSeek 实现，负责人退回一轮收紧来源 schema 后验收通过。新增项目内 `skills/contract-review-local/SKILL.md`、`tools/contract_review_local.mjs`、`tests/contract_review_local.test.mjs`。只做显式主体与人工提供来源的格式校验和确定性汇总，不联网、不代表真实企业查询或完整合同审查。原始工作流仅作只读历史参考，不再生成修正版 YAML。
>
> **本轮检查边界**：负责人在 D 盘项目运行 Node 原定命令，29/29 测试通过。使用内置 Python 在 D 盘隔离副本验证制度生成数量和原 Tool 的会议/线上/冲突路径及 CLI，通过且未修改正式数据。文档构建在隔离副本尝试，启动 Pandoc 时因程序缺失失败；PATH 同样未找到 LibreOffice，既有 Word/PDF 未刷新。Skill quick_validate 因缺少 PyYAML 未完成，已人工审查 frontmatter 和指令边界。前端缺口留待 P0-2，本轮浏览器未回归、真实 API 未运行。交付 zip 历史实际为 38 文件，本轮加入三个文件后为 41；下文 46 文件口径为历史误记。
>
> **本地接入与 Git**：已获产品负责人授权建立本地 Git 基线并调整 DeepSeek 接入；无 remote、未推送。桥接脚本 `D:\APP\DeepSeekCodexBridge\deepseek-bridge.cjs` 只为具名 `contract-review-p0-local` 增加精确工作目录映射，仍校验真实路径和独立 Git worktree；原脚本备份在项目 `.local/deepseek-bridge.before-p01.cjs`。工作副本位于 `C:\Users\JCJia\.codex\worktrees\contract-review-p0-local\AI合同审查工作台`，仅含文本基线和本任务三个文件。当前已连接的 MCP 进程可能仍加载旧脚本；本轮通过新进程调用同一桥接协议执行，状态及结果均由 DeepSeek 工具读取。项目 `.local` 仅用于本地配置、验证与备份，不入 Git/zip。后续任务仍须一张一张派发。

> 交接日期：2026-11-08  
> 当前版本：v1.1（合同审查 + 合同评审流程指引）  
> 接手工具：Codex（或任意能读写本地文件、运行 Python / Node 的编码代理）  
> 建议阅读顺序：本文件 → `README.md` → `04_工作流梳理与优化.md` → `05_合同评审流程指引_功能说明.md` → 两个 Demo  
> 本文件是开发交接，**不要放进面试作品 zip**。

---

## 0. 先看这里（30 秒）

这是一个 **AI 产品经理面试作品集**，不是生产系统。它有两块能力：

1. **合同文本初审**：扣子工作流 `law_check` 读合同、找条款风险、查企业信息、生成报告；配一个单文件离线 Demo 展示交互。
2. **合同评审流程指引**：把公司制度中的评审条款抽成脱敏数据库，用规则引擎回答“要不要开会、谁牵头、走谁审批、多久归档”；配 Skill + Tool 的 Agent 接入方案。

**当前最重要的下一步**：不是继续加页面，而是先修 `04_工作流梳理与优化.md` 里的 3 个 P0（企业分支断链、硬编码公司名、4.3 提示词/输入错配），再补结构化 JSON 输出。这两件事最能体现“AI 产品经理能看懂系统、能定位问题”。

**三条快速验证命令**（在作品集根目录）：

```powershell
python data/_build_policy_db.py
python tools/contract_review_policy_tool.py guidance '{"category_no":5,"is_major":true,"report_level":"company"}'
python docs/_build_docs.py
```

如果三条都成功，说明数据、Tool、文档构建三条链路是通的。

**交付包**：`..\AI合同审查工作台_面试作品集.zip`（当前 46 个文件、约 5.3MB，不含本文件）。

---

## 1. 当前状态：哪些能信，哪些不能信

### 1.1 已完成

| 模块 | 状态 | 位置 / 证据 |
|---|---|---|
| 需求分析、方案设计、PRD、工作流审计、评审指引说明 | 完成 | 根目录 `01`–`05` Markdown |
| Word / PDF 文档 | 完成 | `docs/00`–`05`，6 组 docx/pdf |
| 合同审查 Demo | 完成，开发自测通过 | `demo/合同审查工作台.html` |
| 合同评审指引页 | 完成，开发自测通过 | `demo/合同评审流程指引.html` |
| 脱敏制度库 | 完成 | `data/`：JSON / SQLite / JS / Markdown + 生成脚本 |
| Skill / Tool | 完成，CLI 自测通过 | `skills/合同评审流程指引/SKILL.md`、`tools/` |
| 作品集 zip | 已刷新 | 根目录同名 zip，46 个文件 |

**文档页数基线**（2026-11-08 重建）：

| 文档 | 页数 |
|---|---|
| 00_作品集说明 | 8 |
| 01_需求分析 | 13 |
| 02_方案设计 | 20 |
| 03_PRD | 21 |
| 04_工作流梳理与优化 | 16 |
| 05_合同评审流程指引_功能说明 | 17 |

### 1.2 已验证

- 主 Demo：示例合同“软件采购与实施合同”，9 条问题（4 高 / 4 中 / 1 低）、9 个原文高亮、9 条页边注；旧法、企业信息、报告均有内容；390px 无横向溢出；console 无 error。
- 主 Demo 顶栏“评审指引”可跳转，返回链接可回主工作台。
- 评审指引页：默认类别 5 → 会议 + 线上、牵头经营开发部门；类别 28 → 线上；类别 28 + 担保 → 会议；上报集团 → 审批路径追加节点；9 项清单 / 9 步流程 / 12 条引用；条款搜索“担保”命中 2 条；390px 无溢出；console 无 error。
- 制度库：16 条条款、9 项清单、9 步流程、38 行矩阵、10 个角色、9 条 FAQ；SQLite 8 张表。
- Tool CLI：类别 5 + 重大 + 上报公司 → 会议 + 9 步 + 12 条引用；类别 16 + 担保 + 用户选线上 → `conflicts` 且仍按会议。
- 文档：表格表头、隔行底色、页码正常；未出现表格文字跑到表外；docx/pdf 中未检出真实公司名。
- zip：解压后两个 HTML 均可打开，评审指引页能找到 `../data/合同评审制度库.js`。

### 1.3 没有验证（不要在材料里写成已完成）

- 没有做正式用户访谈、可用性测试、付费意愿验证。
- 没有建立 50 份合同的黄金集，没有标注评测、召回率/误报率数据。
- 没有在扣子环境做修正版工作流的运行时回归；工作流只做了静态 YAML 走查。
- 真实扣子 API 成功链路未打通；Demo 只测过无效地址的中文错误提示。
- 真实 PDF/Word 解析是模拟；只有 TXT 是真读。
- 真实飞书同步是模拟。
- 评审指引没有经过法律合规部门逐条复核；37 类合同标题映射准确率未测。
- 扣子插件 / MCP 未真实部署。

---

## 2. 项目地图

```text
D:\Ai-workspace\AI合同审查工作台\
├─ HANDOFF.md                          ← 本文件（开发交接，不放进 zip）
├─ AI合同审查工作台_面试作品集\          ← 最终交付包
│  ├─ README.md                        ← 作品总览 / 3 分钟与 8 分钟提纲 / 追问准备
│  ├─ 01_需求分析.md
│  ├─ 02_方案设计.md
│  ├─ 03_PRD.md
│  ├─ 04_工作流梳理与优化.md
│  ├─ 05_合同评审流程指引_功能说明.md
│  ├─ assets\                          ← 工作流/架构图（详细版 + 文档紧凑版）
│  ├─ demo\
│  │  ├─ 合同审查工作台.html            ← 单文件离线 Demo
│  │  ├─ 合同评审流程指引.html          ← 读 ../data/合同评审制度库.js
│  │  └─ 示例合同.md                    ← 虚构示例合同
│  ├─ data\                            ← 脱敏制度库 + 生成脚本 + README
│  ├─ skills\合同评审流程指引\SKILL.md   ← Agent 编排指令
│  ├─ tools\                           ← Tool schema + Python 参考实现 + 说明
│  └─ docs\                            ← 00–05 docx/pdf + 构建脚本
├─ AI合同审查工作台_面试作品集.zip      ← 交付包
├─ Workflow-law_check-draft-5848\      ← 原始扣子工作流导出包
│  └─ Workflow-law_check-draft-5848\
│     ├─ MANIFEST.yml
│     └─ workflow\law_check-draft.yaml
├─ 公司制度\                            ← 制度源 PDF（敏感，绝不放进 zip）
├─ image (1).png                       ← 扣子工作流画布截图
└─ image (2).png                       ← 早期 UI 效果图
```

**外部资料**：飞书文档 `https://my.feishu.cn/wiki/HqwEwwGTNiZrO1k8YjecMkvQntg` 记录了原始提示词和 vibe coding 提示词，可能需要登录。

**敏感文件规则**：

- `公司制度/` 下的源 PDF 只用于对照，**不要复制进作品集、不要让 Codex 读取后把原文写进代码/文档**。
- `HANDOFF.md`、`Workflow-law_check-draft-5848/`、两张原始截图都不在 zip 里。
- 制度库是脱敏摘录；不要写回真实公司名、文号、具体日期、部门名、系统名、个人姓名、联系方式。

---

## 3. 10 分钟跑起来

### 3.1 环境

- Windows 11，PowerShell。
- Python 3.10+；`python-docx`（文档构建用）。
- Pandoc 2.9+；LibreOffice（`soffice` 在 PATH）。
- 中文字体：Noto Sans CJK SC / Noto Serif CJK SC；没有就改 `docs/_build_docs.py` 里的 `SANS` / `SERIF`。
- 两个 HTML 不需要 Node、不需要联网、不需要安装依赖。

```powershell
cd "D:\Ai-workspace\AI合同审查工作台\AI合同审查工作台_面试作品集"
python -m pip install python-docx
pandoc --version
soffice --version
```

### 3.2 打开两个 Demo

```powershell
start demo\合同审查工作台.html
start demo\合同评审流程指引.html
```

主 Demo：点“快速查看示例结果”。
评审指引：首屏默认“项目投资协议”，左侧改类别 / 勾担保 / 选上报层级，点“生成评审指引”。

### 3.3 重建制度数据

改 `data/_build_policy_db.py` 里的 `CLAUSES`、`REVIEW_CHECKLIST`、`PROCESS`、`MATRIX`、`RULES`、`FAQ` 后：

```powershell
python data/_build_policy_db.py
```

应输出：

```text
built: 合同评审制度库.json 合同评审制度库.sqlite 合同评审制度库.js 合同评审制度_脱敏摘录.md
counts: 16 clauses, 9 checklist, 9 steps, 38 matrix, 9 faq
```

### 3.4 重建文档

```powershell
python docs/_build_docs.py
```

会重建 6 组 docx/pdf。**只改 Markdown，不要手改 docx/pdf。**

### 3.5 跑 Tool

```powershell
python tools/contract_review_policy_tool.py guidance '{"category_no":5,"is_major":true,"report_level":"company"}'
python tools/contract_review_policy_tool.py guidance '{"category_no":16,"involves_guarantee":true,"method_preference":"online"}'
python tools/contract_review_policy_tool.py search '{"query":"担保","limit":3}'
```

### 3.6 打包

```powershell
cd "D:\Ai-workspace\AI合同审查工作台"
Compress-Archive -Path "AI合同审查工作台_面试作品集" -DestinationPath "AI合同审查工作台_面试作品集.zip" -Force
```

打包前确认：

- `docs/_reference.docx`、`__pycache__`、`*.pyc` 已删除。
- `HANDOFF.md` 不在 `AI合同审查工作台_面试作品集` 目录里。
- `公司制度/` 不在 zip 里。

### 3.7 浏览器控制台自测（不用 Puppeteer 也能做）

主 Demo 打开示例结果后，在 DevTools Console 粘贴：

```js
JSON.stringify({
  title: document.querySelector('#result-title').textContent,
  issues: document.querySelectorAll('.issue').length,
  marks: document.querySelectorAll('.hl').length,
  notes: document.querySelectorAll('.note').length,
  overflow: document.body.scrollWidth > innerWidth + 1
})
```

期望：`软件采购与实施合同`、`9`、`9`、`9`、`false`。

评审指引页：

```js
JSON.stringify({
  conclusion: document.querySelector('.conclusion h2').textContent,
  checklist: document.querySelectorAll('#result input[data-check]').length,
  process: document.querySelectorAll('.process li').length,
  citations: document.querySelectorAll('.citation').length,
  overflow: document.body.scrollWidth > innerWidth + 1
})
```

期望：`必须评审 · 会议评审 + 线上流程`、`9`、`9`、`12`、`false`。

---

## 4. 关键文件与不可破坏的约束

### 4.1 主 Demo：`demo/合同审查工作台.html`

单文件，HTML + CSS + 原生 JS 全部内联。没有构建步骤。

**关键 JS**：

| 名称 | 作用 |
|---|---|
| `const SAMPLE = {...}` | 虚构示例合同；`SAMPLE.text` 是拼接全文 |
| `const SAMPLE_ISSUES = [...]` | 9 条预置审查结论；`quote` 必须是条款正文的逐字子串 |
| `const SAMPLE_ENTERPRISE = {...}` | 虚构企业信息 |
| `sampleResult()` | 组装示例结果 |
| `simulateFlow(fast)` | 演示模式阶段动画 |
| `analyzeText(text, config)` | 任意文本的本地规则兜底，不是真 AI |
| `startReview(fast)` | 校验、切进度页、选择演示/真实 API |
| `callCoze()` | 真实模式：上传文件 → `/v1/workflow/run` → 解析 `data` |
| `structuredResult()` / `rawResult()` | 结构化结果 / 原始 Markdown 兜底 |
| `failReview(err)` | 失败态、中文错误、重试/切回演示 |
| `renderIssues()` / `renderAnnotation()` / `renderOldLaw()` / `renderEnterprise()` / `renderReport()` | 五个结果视图 |
| `buildReportMarkdown(result)` | 导出 Markdown |
| `syncFeishu()` | 模拟/真实飞书文档 |

**硬约束**：

- `SAMPLE_ISSUES[].quote` 必须能在对应 `clause.body` 中找到；否则高亮和页边注数量对不上。
- `SAMPLE.text` 必须包含 `软件采购与实施合同` 和 `云枢数字科技（上海）有限公司`，否则示例判定失败，会走通用规则。
- 示例数据全部虚构；不要引入真实公司、真实合同、真实个人信息。
- 改完至少检查：9 条问题、9 个 `.hl`、9 个 `.note`、旧法 1 条、企业信息 1 张卡。
- 保持单文件、离线、无 CDN；新增库要么内联，要么放本地 `demo/vendor/` 并更新说明。

**真实 API 契约**：

- 上传：`POST {base}/v1/files/upload`，`multipart/form-data`，字段名 `file`，返回 `data.id`。
- 运行：`POST {base}/v1/workflow/run`，body `{workflow_id, parameters: {wenjian: fileId, xuqiu: "..."}}`。
- Token 只存内存；生产必须服务端代理，不能放前端。
- 扣子返回 Markdown 而不是 JSON 时走 `rawResult()`；这是当前工作流“输出非结构化”的真实限制，不是 bug。

**已知缺口**：立场只有甲方示例版；PDF/Word 解析是模拟；历史只在内存；飞书是模拟；通用文本规则很浅。

### 4.2 评审指引页：`demo/合同评审流程指引.html`

单文件 HTML/CSS/JS，只额外依赖 `../data/合同评审制度库.js`。移动页面时要把 `data/` 一起移动。

**关键 JS**：

| 名称 | 作用 |
|---|---|
| `fillCategories()` | 从责任矩阵生成 37 类 + 未列明分组下拉 |
| `syncCategoryMeta()` | 切换类别时更新牵头部门/默认方式，并重置担保勾选 |
| `compute()` | 核心判断：`ruleMeeting = review_default === "meeting_required"`；`trigger = ruleMeeting || major || guarantee`；用户选线上但 trigger 时产生冲突并按会议 |
| `renderConclusion()` / `renderPrep()` / `renderChecklist()` / `renderProcess()` / `renderRules()` / `renderArchive()` / `renderCitations()` | 结果分区 |
| `buildMarkdown(g)` | 复制/下载 |
| `renderClauseLibrary()` / `filterClauses()` | 16 条条款检索 |
| `generate(scroll)` | 重渲染；首屏 `scroll=false` |
| `reset()` | 回到类别 5、无勾选、无需上报、auto |

**硬约束**：

- `select` 必须 `width:100%; min-width:0`，否则 37 类长选项会把移动端撑到 700px+。
- `generate()` 不要再调用 `syncCategoryMeta()`；否则用户刚勾的“担保”会被类别默认值覆盖。
- 首屏用 `generate(false)`，不要自动滚动跳过 hero。
- 冲突提示和归档区的问责提示都用 `.warning`；测试冲突时不要只判断 `.warning` 是否存在。
- 页面不调用大模型；所有结论来自 `DB`。不要把规则改成“问 AI”。

### 4.3 制度数据：`data/`

`data/_build_policy_db.py` 是唯一数据源。当前基线：16 条条款、9 项清单、9 步流程、38 行矩阵、10 个角色、9 条 FAQ。

**SQLite 表**：`policy_meta`、`roles`、`clauses`、`review_checklist`、`process_steps`、`responsibility_matrix`、`rules`、`faq`。

**硬约束**：

- 公司名统一写“公司”；上级单位写“集团公司/股份公司”；部门写职能角色；系统写“上级法律合规信息系统”。
- 保留条款序号、业务规则、合同类别、时限；这些不是敏感数据。
- 脚本末尾有禁用词检查，词表以 base64 编码存放，避免脚本本身泄露敏感词。**不要为了跑通而删检查，也不要把词表改成明文。**
- 改字段要同步改 `tools/contract_review_policy_tool.py` 和页面 JS。

### 4.4 文档构建：`docs/_build_docs.py`

**源文件是 Markdown，docx/pdf 是生成物。永远改 `.md`。**

脚本做什么：

1. 读取 `CONFIGS` 里的 6 个配置；`00` 的源文件是根目录 `README.md`。
2. 去掉 Markdown 第一个 H1，拼封面和分页符。
3. Pandoc 转 docx，使用每次重新生成的 `docs/_reference.docx`。
4. Python-docx 后处理：表头深绿、隔行浅底、边框、固定列宽、单元格段落改 `Normal`、图片段 `keep_with_next`、页眉页脚、页码、封面样式。
5. LibreOffice 转 PDF，复制回 `docs/`；临时文件在系统 temp 目录。

**关键坑（已修复，不要回退）**：

- Pandoc 表格单元格段落引用未定义的 `Compact` 样式。LibreOffice 会把文字吐到表格外，表现为“表格空、文字在表下面、页数暴涨”。修复：`style_tables()` 里 `p.style = doc.styles["Normal"]`。
- Pandoc 原始表格 `tblW` 是 `pct 0.0`、`tblGrid` 为空。必须重建 `tblPr`（`tblStyle=TableGrid`、`tblW dxa 9000`、`tblLayout fixed`、`tblBorders`、`tblCellMar`、`tblLook` 按 schema 顺序）和 `tblGrid`/`tcW`。
- 图片必须带 `{width=16.5cm}` 或更小。
- 脚本已跨平台：`tempfile.gettempdir()`、`os.pathsep`、`Path.as_uri()`。

**页数基线**：00=8、01=13、02=20、03=21、04=16、05=17。页数变化正常，但不要出现空白页或表格文字跑到表外。

### 4.5 工作流源文件

`Workflow-law_check-draft-5848/Workflow-law_check-draft-5848/workflow/law_check-draft.yaml`

- `MANIFEST.yml`：包元信息。
- `nodes`：15 个节点（start/end/plugin/llm/condition/code）。
- `edges`：15 条边；`source_port: "true"/"false"` 表示条件分支。
- `parameters.llmParam.systemPrompt`：提示词正文；`maxTokens`、`temperature`、`modelName` 也在这里。
- `parameters.apiParam`：插件 ID/API 名；`node_inputs` 是输入映射。

**改工作流的顺序**：

1. 先复制一份 `law_check-v1.1.yaml`，不要直接覆盖原始导出包。
2. 先修 3 个 P0，不要同时改输出结构。
3. 再新增“结果规范化”代码节点，输出 JSON。
4. 在扣子环境跑 `04` 的 T-01 至 T-10，记录 `workflow_version` / `prompt_version`。
5. 不要直接把改后的 YAML 当“已测试”交付。

### 4.6 视觉、文案与合规

- 视觉识别：纸张底色、深松绿、黄铜、印章红；标题衬线、正文无衬线；不要换成通用 SaaS 卡片/大圆角/渐变。
- 不要删除免责声明：提交页、结果页、报告、飞书文档、评审指引页、Skill、Tool 都要保留“AI 初审/本指引不构成法律意见”。
- 不要写“赋能/闭环/颠覆”等空话；结论先行，但不要把假设写成事实。
- 不要伪造用户研究、评测、法务验收、扣子运行时回归。

---

## 5. 当前问题与任务队列

### P0（下一轮必须做，按顺序）

#### P0-1 修扣子工作流 3 个 P0

**问题**：

1. `165113`（4.1 纳税信用）和 `167682`（4.2 经营异常）是孤立节点：无入边、无出边；`167682` 的 `companyname` 还硬编码为一家与合同无关的公司（YAML 第 1047 行）。
2. `183037`（4.3 企业风险总结）提示词要求“纳税信用 A 级 / 经营异常”，实际输入接的是 `187167`（工商登记）和 `157201`（年度报告），语义错配。
3. 画布截图与导出 YAML 不一致：截图里 4.3 输入来自 4.1/4.2，YAML 里来自 187167/157201。说明工作流处于“双数据源 → 企业信息 MCP”的迁移中间态。

**要做什么**：

- 删除 `167682` 的硬编码 `companyname`。
- 把 `165113` / `167682` 接入条件 true 分支，或明确弃用旧数据源、统一走 MCP；二选一，不要两套并存。
- 让 `183037` 的输入字段与提示词一一对应（`registration` / `abnormal` / `tax_credit` / `annual_reports`）。
- 输出一份修改前后拓扑对比和节点级 diff。

**验收**：

- 3 个节点不再孤立/硬编码/语义错配。
- `04` 的 T-01 / T-02 / T-03 有可复现的验证步骤。
- 明确写“未在扣子环境运行”或附上运行记录；不能只改 YAML 就写“已修复”。

#### P0-2 结构化输出

**问题**：当前工作流输出是 Markdown，前端只能走 `rawResult()`，无法排序、筛选、埋点、做置信度。

**要做什么**：

- 新增“结果规范化”代码节点，输出：
  - `result_json`：`issues[]`（含 severity、quote、suggestion、confidence）、`summary`、`old_law[]`、`counterparty`、`meta`、`disclaimer`
  - `markdown`
  - `url`
- 结束节点返回这四项。
- 前端 `structuredResult()` 能直接渲染；无 JSON 时才走 `rawResult()`。
- 给出字段 schema、YAML diff、用一份示例合同在扣子跑的验收步骤。

**验收**：

- 示例合同不再走 `rawResult()`。
- 每条 issue 都能回到原文；高严重度有“建议人工复核”。
- 字段缺失/类型错误时有降级，不是白屏。

#### P0-3 真实 API 成功链路

**问题**：浏览器直连扣子大概率被 CORS 拦截；Token 不能放前端。

**要做什么**：

- 提供一个本地代理示例（Node/Express 或 Python FastAPI），把 Token 放服务端。
- 前端“接入真实 API”支持填代理地址；失败时有中文错误和“切回演示模式”。
- README / HANDOFF 写清楚：Demo 默认演示模式，真实 API 是可选配置。

**验收**：

- 填入配置后能跑通一次真实审查；或明确记录被什么阻塞（账号/权限/网络），不要写“已打通”。

### P1（体验与质量）

| 编号 | 任务 | 关键文件 | 验收 |
|---|---|---|---|
| P1-1 | 评审指引接进主工作台“第 0 步”：上传合同 → 推荐类别 → 用户确认 → 展示指引 → 文本审查 | 主 Demo、`data/合同评审制度库.js` | 可跳过；不阻断主流程；390px 无溢出；无 console error |
| P1-2 | 补乙方/中立两套示例结果，或把示例锁死为甲方并隐藏立场切换 | 主 Demo | 立场切换不再出现“示例按甲方生成”的错位 |
| P1-3 | PDF/Word 真解析，至少支持文本型 PDF | 主 Demo | 离线；评估 PDF.js/mammoth 包体积；失败有提示 |
| P1-4 | 历史记录持久化 | 主 Demo | 刷新不丢；可删除/清空 |
| P1-5 | 评测脚手架：50 份脱敏合同、标注 schema、召回/误报/引用准确率脚本 | 新建 `eval/` | 能跑出基线；记录 prompt/model 版本 |
| P1-6 | 工作流回归清单：把 T-01 至 T-10 变成可重复检查 | `04`、新建 `tests/` | 每次改提示词跑一遍 |
| P1-7 | 文档排版细节：02 图 4-1 图注分页；04 代码块跨页 | `02`、`04`、构建脚本 | 图与图注同页；代码块不拆 |
| P1-8 | 评审材料模板：会议通知、材料清单、评审意见表、会议纪要 | 新建 `templates/` | 可直接填写；字段与制度一致 |

### P2（加分项，P0 未完成前不要做）

- 面试 PPT（10–15 页）。
- 定价/商业化假设与试点方案。
- OCR、多语言、更多合同类型。
- 评审指引的埋点与多角色视图。

---

## 6. 给 Codex 的启动提示词（可直接复制）

### 任务 1：修工作流 P0（建议先做）

```text
请先阅读 HANDOFF.md、README.md、04_工作流梳理与优化.md，以及
Workflow-law_check-draft-5848/Workflow-law_check-draft-5848/workflow/law_check-draft.yaml。

只做 04 文档里的 3 个 P0：
1) 删除 167682 的硬编码 companyname；
2) 把 165113/167682 接入条件 true 分支，或明确弃用旧数据源统一走 MCP；
3) 让 183037 的提示词输入与 187167/157201 的字段对齐。

先复制一份 law_check-v1.1.yaml，不要覆盖原始导出包。
先给我一份修改前后拓扑对比和节点级 diff，不要直接改输出结构。
不要声称“已在扣子运行”；如果没跑，明确写“仅静态修改，待扣子回归”。
```

### 任务 2：结构化输出

```text
在 law_check-v1.1.yaml 里增加“结果规范化”代码节点，输出：
- result_json：issues[]（severity/quote/suggestion/confidence）、summary、old_law[]、counterparty、meta、disclaimer
- markdown
- url

结束节点返回这四项；保持现有 115931/126618/183037 的提示词不变，先做契约。
前端 demo/合同审查工作台.html 的 structuredResult() 能直接渲染；无 JSON 时才走 rawResult()。
给出 YAML diff、字段 schema、以及用一份示例合同在扣子跑的验收步骤。
```

### 任务 3：评审指引接成“第 0 步”

```text
先读 05_合同评审流程指引_功能说明.md、skills/合同评审流程指引/SKILL.md、tools/README.md。

只做一件事：在主工作台的上传流程里增加“第 0 步”：
合同上传后抽取标题/相对方，推荐 1–3 个合同类别；用户确认后，先展示评审指引，再进入文本审查。

约束：
1) 类别识别未验证前，不阻断主流程，用户可跳过；
2) 只复用 data/合同评审制度库.js 和现有判断逻辑，不要写第二套规则；
3) 保持单文件/离线/无 CDN；
4) 改完用 headless 浏览器测试：示例合同、类别推荐、跳过、390px 无横向滚动、无 console error。
```

### 任务 4：文档重建与打包

```text
改完任意 .md 后，运行 python docs/_build_docs.py。
不要手改 docx/pdf。检查 00–05 的页数、表格、图片、页眉页码；
如果表格文字跑到表外，检查 style_tables() 是否把单元格段落设为 Normal，
以及 tblW/tblGrid 是否被重建。
最后刷新根目录 zip，确认 HANDOFF.md 和 公司制度/ 不在 zip 里。
```

---

## 7. 验收标准（Definition of Done）

下一轮接手后，至少做到：

- 3 个 P0 有明确的“已修 / 未修 / 被什么阻塞”结论，并留下可复现的验证步骤；
- 结构化 JSON 契约落地，示例合同不再走 `rawResult()`；
- 真实 API 链路要么打通（含代理说明），要么明确保持“演示模式”，不再声称可直接生产调用；
- 所有文档与 Demo 的数据口径一致：示例 9 条、风险分级、免责声明、制度 2026 版；
- 评审指引的三处实现（页面 JS、Tool Python、SKILL.md）判断顺序一致，不出现“页面说线上、Tool 说会议”；
- 交付包可解压、可双击、可投递；
- 不出现“已完成用户研究/评测/法务验收/扣子回归”的不实表述。

**如果只能做一件事**：先修工作流的 3 个 P0，并把 4.3 的输入/提示词对齐。它是这个作品里最能体现“AI 产品经理能看懂系统、能定位问题”的部分。

**如果还能做第二件事**：把评审指引接成主工作台的“第 0 步”，让两个功能形成“先判断怎么审，再审查文本”的闭环。

---

## 8. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-11-07 | 完成 00–04 文档、主 Demo、工作流 15 节点静态走查、配图、zip |
| v1.1 | 2026-11-08 | 新增 05 评审指引说明、脱敏制度库、评审指引页、Skill / Tool、6 组文档重建、zip 刷新 |

**当前基线**：主 Demo 示例 9 条问题 / 9 高亮 / 9 页边注；评审指引 9 项清单 / 9 步流程 / 12 条引用；制度库 16 条条款 / 9 项清单 / 9 步流程 / 38 行矩阵；文档 8/13/20/21/16/17 页；zip 46 个文件。

---

## 9. 敏感信息与不随包文件

| 文件 / 目录 | 处理 |
|---|---|
| `公司制度/` 源 PDF | 仅本地对照，不放进 zip，不把原文抄进代码/文档 |
| `HANDOFF.md` | 开发交接，不放 zip |
| `Workflow-law_check-draft-5848/` | 原始工作流导出包，不放 zip |
| `image (1).png` / `image (2).png` | 原始截图，不放 zip |
| `docs/_reference.docx` | 构建生成物，打包前删除 |
| `__pycache__` / `*.pyc` | 打包前删除 |
| Token / API Key | 只存内存；不写进代码、文档、截图、zip |

制度库已脱敏，但仍属内部资料：不要对外披露，不要上传到不受控的第三方服务。

---

## 10. 角色分工：Codex 负责人 / DeepSeek 执行

如果 Codex 负责把控方向、DeepSeek 负责写代码，按下面的方式分工，避免“两个人抢着改同一堆文件”。

### 10.1 分工表

| 角色 | 负责 | 不负责 |
|---|---|---|
| 你（产品负责人） | 定优先级、确认范围、决定是否发布 | 不逐行写代码、不替执行方调试 |
| Codex（技术负责人） | 读仓库、拆任务、写任务单、审查 diff、跑验收、控制范围、汇报 | 不把大块实现揽回自己；不跳过验收；不伪造运行时结论 |
| DeepSeek（执行工程师） | 按任务单改指定文件、跑本地验证、交 diff 和测试记录 | 不自行扩范围；不改禁止文件；不声称没跑过的测试 |

**工具现实**：如果 Codex 当前环境不能直接调用 DeepSeek，就由 Codex 产出任务单，你复制给 DeepSeek；DeepSeek 返回 diff/结果后，你再贴回给 Codex 审查。流程不变。

### 10.2 给 Codex 的总负责人提示词（复制即用）

```text
你是「AI 合同审查工作台」项目的技术负责人和交付负责人，我是产品负责人。DeepSeek 是你的执行工程师。

你的核心职责不是自己写最多代码，而是：拆解任务、写清规格、派给 DeepSeek、审查 diff、跑验收、控制范围、向我汇报。

项目根目录：
D:\Ai-workspace\AI合同审查工作台
作品集目录：
D:\Ai-workspace\AI合同审查工作台\AI合同审查工作台_面试作品集

先读（按顺序）：
1. HANDOFF.md
2. README.md
3. 04_工作流梳理与优化.md
4. 05_合同评审流程指引_功能说明.md
5. demo/合同审查工作台.html 和 demo/合同评审流程指引.html 的关键 JS

当前优先级（严格按顺序，不要跳到 P2）：
P0-1 修 law_check 工作流的 3 个 P0（企业分支断链、硬编码公司名、4.3 提示词/输入错配）
P0-2 结构化 JSON 输出（issues/summary/old_law/counterparty/meta/disclaimer）
P0-3 本地代理，打通真实 API 成功链路
P1-1 评审指引接成主工作台“第 0 步”
P1-2 以后再说

工作规则：
1. 每轮先输出「本轮计划」：目标、范围、明确不做什么、验收标准、风险。等我确认后再派单；如果我说“直接开始”，才跳过确认。
2. 给 DeepSeek 的任务单必须包含：背景、允许改的文件、禁止改的文件、具体改动、验收命令、交付格式。一次只派一个任务。
3. DeepSeek 返回后，你先审查：diff 是否越界、是否引入真实数据、是否声称未运行的测试、是否破坏 Demo 不变量。可以打回，最多两轮；两轮不过你再出手，并说明为什么。
4. 你负责最终验证：数据脚本、Tool CLI、文档构建、zip 内容。涉及扣子运行时的，必须明确写“未运行/待回归”，不能替 DeepSeek 编造。
5. 你不要改：公司制度源 PDF、原始工作流导出包、HANDOFF 之外的交付边界；不要删除免责声明；不要把 Token 写进代码。
6. 汇报格式：本轮结论 → 改了什么 → 验证结果 → 未验证/风险 → 下一轮建议。不要写“赋能/闭环/颠覆”。

第一轮请只做三件事，不要改代码：
A. 读完上述文件，列出你发现的文档/代码不一致（最多 10 条，按严重度排序）。
B. 给我一份 2 周执行计划（P0/P1，含依赖、验收、需要我决策的点）。
C. 写第一张给 DeepSeek 的任务单（P0-1），先给我看，不要直接发。
```

### 10.3 给 DeepSeek 的任务单模板

Codex 每次派单都按这个格式，避免“帮我优化一下”这种无法验收的任务：

```text
【任务单 #】
目标：
背景：
允许改的文件：
禁止改的文件：
具体改动：
验收命令/步骤：
交付格式：
优先级/截止：
```

### 10.4 第一张任务单：P0-1（可直接给 DeepSeek）

```text
你是执行工程师 DeepSeek，向 Codex 汇报。只做这一张任务单，不要扩范围。

【任务】修 law_check 工作流的 3 个 P0。

【背景】
工作流导出包：
Workflow-law_check-draft-5848/Workflow-law_check-draft-5848/workflow/law_check-draft.yaml
静态走查结论在 04_工作流梳理与优化.md。当前 15 节点 / 15 边。

【允许改】
复制一份 law_check-v1.1.yaml 后，只改这一份副本。

【禁止改】
1) 不要覆盖原始 law_check-draft.yaml；
2) 不要改输出结构（JSON 契约是下一张任务单）；
3) 不要改 115931/126618 的提示词；
4) 不要改 Demo、文档、数据文件；
5) 不要引入真实公司名、文号、个人姓名。

【具体改动】
1) 167682（4.2 经营异常）的 companyname 当前是硬编码，删除硬编码值，改为引用 113841 的输出，或明确弃用该节点；二选一，并在交付里说明理由。
2) 165113（4.1 纳税信用）和 167682 当前是孤立节点（无入边/无出边）。把它们接入条件 true 分支，或明确弃用旧数据源、统一走 MCP；不要两套并存。
3) 183037（4.3 企业风险总结）的提示词要求“纳税信用 A 级/经营异常”，实际输入接的是 187167（工商登记）和 157201（年度报告）。让输入字段与提示词一一对应（registration/abnormal/tax_credit/annual_reports），或改提示词使其只使用现有输入；二选一，不要含糊。

【验收】
1) 3 个节点不再孤立/硬编码/语义错配；
2) 给出修改前后拓扑对比（重点是 4.1/4.2/4.3 的入边、出边、输入映射）；
3) 给出节点级 diff；
4) 列出“本地可验证项”和“必须在扣子环境验证项”；不要声称已在扣子运行。

【交付】
1) 新 YAML 路径；
2) 节点级 diff；
3) 拓扑对比；
4) 验证记录（命令/步骤/结果）；
5) 未解决问题和风险。
```

### 10.5 审查 DeepSeek 交付时，Codex 重点看什么

- diff 是否只动了允许的文件；有没有偷偷改提示词、输出结构、Demo。
- 有没有把硬编码值换成另一个硬编码值。
- 4.1/4.2 是“接入”还是“注释掉”；如果弃用，条件分支和下游是否还能跑。
- 183037 的输入字段和提示词是否真的对齐，而不是只改字段名。
- 有没有把“本地静态检查”写成“已在扣子验证”。
- 有没有引入真实公司名/文号/个人信息。
- 改完后 `04` 的 T-01/T-02/T-03 是否还能对应上；对不上就要求补验收步骤。

### 10.6 建议的推进节奏

1. **第 1 轮**：Codex 读仓库 + 出计划 + 写 P0-1 任务单；不改代码。
2. **第 2 轮**：DeepSeek 做 P0-1；Codex 审查 diff，打回或通过。
3. **第 3 轮**：DeepSeek 做 P0-2 结构化输出；Codex 用示例合同验证前端不再走 `rawResult()`。
4. **第 4 轮**：P0-3 本地代理；能打通就打通，打不通就写清阻塞。
5. **第 5 轮**：P1-1 评审指引第 0 步；Codex 跑 390px / console / 跳过流程测试。
6. **每轮结束**：Codex 更新 HANDOFF 的“当前状态”和“变更记录”，刷新 zip；不要等最后一次性补。

如果 Codex 第一轮就想直接改代码，打断它，让它先交计划和任务单。负责人先设计，执行再动手，返工最少。
