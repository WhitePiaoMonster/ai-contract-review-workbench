# AI 合同审查工作台 · 总入口

> **2026-11-21 文档输入更新**。本地真实模式支持 PDF、JPG、PNG、Word .doc/.docx、UTF-8 TXT 和粘贴文本。扫描 PDF 与单张图片使用浏览器内的简体中文和英文 OCR。PDF 有文字层的页优先用文字层，扫描页识别后按原页序合并。DOCX 在浏览器内解析，旧版 .doc 只交给同源本机服务提取。核对全文并确认后进入第 0 步，再单独确认向 DeepSeek 发送正文、立场和审查重点。单文件最多 10 MiB，PDF 最多 300 页且最多 20 页本机 OCR，正文最多 20,000 个 UTF-16 码元。OCR 可能错字或漏字，请与原件逐页核对，发现错误可在粘贴文本入口使用纠正后的文字。表格、页眉页脚和 Word 内嵌图片请按原件核对。

> 2026-11-20 文档上传更新。 本地真实模式可上传带文字层的 PDF、Word DOCX 和 UTF-8 TXT，也可粘贴文本。PDF 和 DOCX 在浏览器本机解析，先核对全文并确认，再进入第 0 步；确认向 DeepSeek 发送后，才提交正文、立场和审查重点。单文件最多 10 MiB，PDF 最多 300 页，DOCX 声明解压总量最多 50 MiB、正文 XML 最多 2 MiB，正文最多 20,000 个 UTF-16 码元。扫描件需在本地先做 OCR，旧版 .doc 请另存为 .docx。复杂排版、图片文字、页眉页脚等请与原件逐项核对。

> **2026-11-19 交付更新**：独立指引页 POL-01、POL-02 已验收。当前本地包含 60 个文件和更新后的 00–05 Word/PDF。历史目录整理记录所述旧生成件为当时状态。详见[交付验收记录](资料文件/开发任务与验收记录/POL-02-DELIVERY-ACCEPTANCE.md)。

这是“面试展示 + 受控试用”版本的项目总入口，面向 D 盘正式项目根目录。运行代码、测试、SDLC/验收资料和交付包按用途分在四个目录；作品集文档保留在 `AI合同审查工作台_面试作品集/`，根目录另保留本说明、交接文档和 Git/本地配置。

## 四类目录

| 目录 | 用途 | 主要入口 |
|---|---|---|
| `运行文件/` | 离线页面、本机服务、模型适配器、Skill 和脱敏制度库 | `双击启动.cmd`、`双击查看演示.cmd` |
| `测试文件/` | 原 Node 工程测试与测试说明 | `测试说明.md`、`tests/` |
| `资料文件/` | SDLC、开发任务与验收记录、参考资料、迁移工具 | `资料文件/README.md` |
| `交付包/` | 面向交付对象的本地运行包（zip）与说明 | `交付包/README.md` |

## 目录

```text
AI合同审查工作台/
├─ 运行文件/
│  ├─ demo/                离线页面、规则模块
│  ├─ tools/               本地服务、模型适配器、契约、CLI 与运行说明
│  ├─ skills/              Agent 编排指令
│  ├─ data/                脱敏制度库与生成脚本
│  ├─ 双击启动.cmd         启动本机服务并打开页面
│  ├─ 双击查看演示.cmd     直接打开离线主页面
│  └─ start-local-review.ps1 / open-local-browser.ps1 / open-demo.ps1
├─ 测试文件/
│  ├─ tests/               原 Node 工程测试
│  └─ 测试说明.md
├─ 资料文件/
│  ├─ SDLC/                项目基线、意图、计划和审查记录
│  ├─ 开发任务与验收记录/  任务与验收记录
│  ├─ 参考资料/            参考截图与资料索引
│  ├─ 整理工具/            migrate_local_extras.py
│  └─ README.md            资料索引
├─ 交付包/                 本地运行包（zip）与交付说明
├─ AI合同审查工作台_面试作品集/
│  └─ README、01–05 文档、docs、assets
├─ HANDOFF.md
├─ .gitignore
├─ .local/                 本地桥接脚本与验证 fixture，不入 Git
└─ README.md
```

原始 `Workflow-law_check-draft-5848/` 和 `公司制度/` 不移动、不改、不读，只在资料索引中指向。内部数据、PDF 和 zip 不进入 Git。

运行代码统一存放在 `运行文件/`，测试代码在 `测试文件/`。旧版本和重复副本不在项目内，归档位置为 `D:\Ai-workspace\_归档\AI合同审查工作台\旧版本_2026-12-01`，仅在本机留存，不进入 Git 和交付包，说明见[归档 README](../_归档/AI合同审查工作台/旧版本_2026-12-01/README.md)。

## 双击使用

### 离线演示（无密钥、无网络、无服务）

双击 [`运行文件/双击查看演示.cmd`](运行文件/双击查看演示.cmd)，或直接打开 [`运行文件/demo/合同审查工作台.html`](运行文件/demo/合同审查工作台.html)。页面使用内置虚构样例和本地规则，不需要 Node.js、密钥或网络。

### 本机服务

双击 [`运行文件/双击启动.cmd`](运行文件/双击启动.cmd)。脚本会：

1. 检查 Node.js 是否可用；缺失时保留错误窗口，不静默退出。
2. 读取现有 `REVIEW_PORT`，默认只绑定 `127.0.0.1:8765`。
3. 探测端口：若已是本应用（`/healthz` 字段和主页面标题同时匹配），提示复用并打开页面；若被未知程序占用，明确拒绝，不冒充成功、不结束他人进程。
4. 服务在本终端前台启动，可就地按 Ctrl+C 停止；交互录入结束后才启动轻量浏览器辅助进程，90 秒就绪计时从此时开始。辅助进程只在后台等待就绪并打开一次浏览器，退出时只清理本脚本启动且仍存活的辅助进程。

脚本优先用 `pwsh`，没有则用系统 Windows PowerShell。`.cmd` 只对子进程使用 `-ExecutionPolicy Bypass`，不修改持久执行策略、不安装依赖。所有路径都从 `%~dp0` / `$PSScriptRoot` 推导，支持中文和空格路径，也支持从任意工作目录启动。

### 密钥生命周期

- 不输入密钥也能启动服务：页面演示与离线入口可用，真实模型调用会显示“未配置”。
- 需要真实模型时，启动脚本可选提示按 `Y`，再用 `Read-Host -AsSecureString` 隐藏录入；兼容 Windows PowerShell 5.1。
- 密钥只注入当前 PowerShell 进程环境，由同终端前台 Node 服务继承；不写文件、不回显、不进入命令行参数、不放进浏览器、不写入页面。
- 浏览器辅助进程在录入完成后启动；`Start-BrowserHelper` 在创建子进程前临时移除当前进程的 `DEEPSEEK_API_KEY`，并在 `finally` 恢复，因此不继承用户录入的密钥，也不继承启动前已存在的环境变量。复用已有服务时，打开浏览器的调用同样先临时移除密钥。
- 用户本次录入的密钥在主 launcher 退出后清理；启动前已由外部环境配置的密钥保持原状。
- 离线页面本身仍是原有同源确认机制；服务不会把“本地”描述成离线推理。

## 测试

原 86 项 Node 测试和独立 HTTP/浏览器 QA 已通过；本轮只改启动生命周期和入口文案，未重复全套。需要复核时，在项目根目录执行：

```powershell
node --check 运行文件/tools/local_contract_review_server.mjs
node --check 运行文件/tools/deepseek_review_provider.mjs
node --test --test-isolation=none 测试文件/tests/contract_review_local.test.mjs 测试文件/tests/contract_review_result.test.mjs 测试文件/tests/local_contract_review_server.test.mjs 测试文件/tests/contract_review_policy_integration.test.mjs
git diff --check
```

Git clone 默认只含受版本控制的文本和虚构 fixture，不含 `运行文件/data/` 等本地数据；D 盘正式项目或按内部边界制作的本地交付包才包含脱敏制度库。缺数据时，集成测试按原断言走安全 404/缺失分支；有数据时验证制度库静态路由。两种布局都不伪造数据、不从其他目录复制内部数据。测试不调用真实 API、不安装依赖。

## 迁移工具（仅缺本地数据的副本需要）

如果工作副本来自 Git clone 或稀疏执行副本，`运行文件/data/`、旧 SDLC 稿、任务记录、参考截图和交付 zip 可能不在仓库中。D 盘正式项目通常已包含这些文件，不需要迁移。需要时在 D 盘项目根目录（Python 3.9+）先跑 dry-run，确认计划后再显式 `--apply`：

```powershell
python 资料文件\整理工具\migrate_local_extras.py --root "D:\Ai-workspace\AI合同审查工作台"
python 资料文件\整理工具\migrate_local_extras.py --root "D:\Ai-workspace\AI合同审查工作台" --apply
```

脚本只处理明确的额外映射：`data/` 整目录、三个 Tool 文件、`合同评审流程指引` Skill、旧 SDLC/根 TASK 剩余稿、示例合同、根参考截图和旧 zip。它不读取文件内容，不删除、不覆盖、不递归删除，不触碰 `.git`、`.local`、原始工作流和 PDF；所有源/目标严格限制在给定根目录内，目标已存在会在移动前拒绝。数据 hash 由 Codex 独立核验，脚本不打包、不上传、不改生成件。

## 文档索引

- 资料索引：[`资料文件/README.md`](资料文件/README.md)
- 项目事实与六阶段：[`资料文件/SDLC/PROJECT-BASELINE.md`](资料文件/SDLC/PROJECT-BASELINE.md)
- 第一版意图：[`资料文件/SDLC/intent.md`](资料文件/SDLC/intent.md)
- 开发交接：[`HANDOFF.md`](HANDOFF.md)；历史段保留原路径和原验证边界，不伪造重跑。
- 面试作品集：[`AI合同审查工作台_面试作品集/README.md`](AI合同审查工作台_面试作品集/README.md)

## 当前验证边界（2026-11-15）

目录迁移已完成。Codex 独立验证原 86 项测试、HTTP/离线浏览器、390px、免责声明导出和 1,368 组规则对照；两个 .cmd 检查入口、实际无密钥启动、重复启动复用和离线打开命令通过。70 个原文件均保留对应位置，制度数据、旧 Word/PDF 和图片哈希保持不变；67 个 Markdown 相对链接检查通过。

本轮未运行真实 API、未用鼠标在资源管理器双击、未实际等待超过90秒输入密钥；Ctrl+C 停止仍待人工体验回归。未运行扣子。Word/PDF 为旧生成件，缺 Pandoc/LibreOffice，尚未刷新；本轮不是 v1.0 最终验收。交付包与解压测试结果见资料文件/开发任务与验收记录/REORG-ACCEPTANCE.md。
