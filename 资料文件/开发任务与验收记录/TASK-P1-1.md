# P1-1 制度评审指引接入主工作台

> 历史记录：下文路径与命令按迁移前布局保留，未按新目录重跑。现行入口见根目录 `README.md`。

状态：2026-11-13 产品负责人确认派单；DeepSeek 实现并修复一轮，Codex 独立验收通过。基线为 D 盘主项目和私有 main 的 P0-3 提交 ae0f8fd。DeepSeek 实现，Codex 审查 diff、运行验收和交付。

## 目标与交互

主工作台的审查前提供可选第 0 步。用户选择并确认制度类别和重大/复杂、担保、上报层级、评审方式，查看会议或线上、冲突提示、牵头部门、审批路径、时限及条款依据。未选择不出结论，“未列明”只能由用户明确选择。确认后继续原合同审查；跳过也继续。预览、确认和跳过阶段均不得发出模型请求；真实审查保留 P0-3 的单独发送确认。用户更改条件后，旧结论作废并要求重新确认。快速查看虚构示例保留直接展示路径。

## 实现约束

复用独立指引页现有 compute 中的规则，提取纯函数让两页共用。以现有 Python Tool 做负责人侧交叉核对，至少验证会议、线上、冲突、未列明和上报。先核对差异，遇到现有规则分歧请报告，禁止悄悄改动制度口径。制度数据未加载、解析错误或不适用时说明原因，允许跳过。主页面按包内相对路径在离线打开时工作；本机服务增加精确静态路径白名单，避免暴露目录、数据库及文档。

真实制度数据只在负责人本地使用，不复制到 DeepSeek 执行 worktree、不传模型、不进 Git。执行者只用人工构造的虚构 fixture。当前独立页自带规则，可读其已审阅源码，不读制度库、源 PDF、配置或凭据。类别自动推荐、报告格式扩展、真实企业查询、其他 P1/P2 均不在本单。

## 修改白名单

以下路径均相对作品集目录。

- demo/合同审查工作台.html
- demo/合同评审流程指引.html
- demo/contract-review-policy-core.js（新增）
- tools/local_contract_review_server.mjs（限精确静态资源路由，现有审查 API 契约不变）
- tests/contract_review_policy_integration.test.mjs（新增，仅虚构规则）

其他文件禁止修改，尤其原数据、原始导出、P0-2 结果契约、模型适配器和原验收测试。不得安装依赖、联网、提交或推送。Codex 先比对 worktree 与主项目的白名单基线，保留已有改动，不覆盖用户改动。

## 验收与交付

在作品集目录执行：

    node --check demo/contract-review-policy-core.js
    node --check tools/local_contract_review_server.mjs
    node --test --test-isolation=none tests/contract_review_local.test.mjs tests/contract_review_result.test.mjs tests/local_contract_review_server.test.mjs tests/contract_review_policy_integration.test.mjs

新增测试覆盖确认前无结论、会议、线上、冲突、未列明、上报及缺数据时跳过；静态路由只返回批准资源。执行者提交改动清单、规则复用说明、实际命令和退出码、未运行事项。若环境阻塞，如实记录。

负责人验收两种运行方式：离线双击与本机服务。独立复验实际本地规则库对照 Python Tool，第 0 步前无模型请求，真实发送仍需确认。390px 无横向溢出，原虚构示例保持 9 条问题、9 个高亮、9 条页边注，Markdown 仍有免责声明。通过后更新 HANDOFF、复验 zip 并推送已确认私有仓库。

## 实际验收记录（2026-11-13）

- 原 64 项与新增 22 项测试全部通过；51 文件交付包解压后复验 86 项通过。
- 共享 JS 与原 Python Tool 的 1,368 组输入对照一致；制度生成脚本在 D 盘隔离副本通过，生成文本与正式数据一致；Tool CLI 4 条路径通过。
- 无头 Edge 验证 HTTP 与离线 file 入口、390px、条件失效/返回重置/跳过、缺数据降级、12 引用、9 清单、8/9 流程及示例 9/9/9。控制台无错误，Markdown 免责声明保留。
- 第 0 步预览无模型请求；发送确认取消后零请求，确认后一次模拟上游请求。未重复真实模型调用。
- 本轮未运行扣子。文档构建已尝试，缺 Pandoc / LibreOffice，既有 Word/PDF 未刷新。
