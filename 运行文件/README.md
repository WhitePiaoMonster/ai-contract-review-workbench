# 运行文件

运行文件内部沿用英文目录，避免启动路径和静态资源匹配出错：

```text
运行文件/
├─ demo/
│  ├─ 合同审查工作台.html
│  ├─ 合同评审流程指引.html
│  └─ contract-review-policy-core.js
├─ tools/
│  ├─ local_contract_review_server.mjs
│  ├─ deepseek_review_provider.mjs
│  ├─ contract_review_local.mjs
│  ├─ contract_review_result.cjs
│  ├─ contract_review_result.schema.json
│  ├─ normalize_contract_review.mjs
│  └─ P0-3-local-run.md
├─ skills/
│  └─ contract-review-local/SKILL.md
├─ data/                    脱敏制度库与生成脚本
├─ 双击启动.cmd
├─ 双击查看演示.cmd
├─ start-local-review.ps1
├─ open-local-browser.ps1
└─ open-demo.ps1
```

## 双击启动

- `双击启动.cmd`：检查 Node.js，优先 `pwsh`、否则系统 Windows PowerShell，以子进程级 `-ExecutionPolicy Bypass` 运行 `start-local-review.ps1`。服务在同一个终端前台运行，Ctrl+C 停止；URL 默认 `http://127.0.0.1:8765/`，支持 `REVIEW_PORT`。
- `双击查看演示.cmd`：运行 `open-demo.ps1`，直接打开 `demo/合同审查工作台.html`。它不启动服务、不读密钥、不联网。

路径全部由脚本自身位置推导，可与工作目录无关，支持中文和空格。脚本不安装依赖、不改持久执行策略。启动前用 `/healthz` 的精确字段和主页面标题双重确认是否已有本应用；未知占用拒绝继续，不结束他人进程。重复启动只提示复用并打开页面。

密钥交互完成后才启动浏览器辅助进程，90 秒就绪计时从交互结束开始；用户录入耗时超过 90 秒不会让辅助进程提前退出。辅助进程创建时临时移除当前进程的 `DEEPSEEK_API_KEY`，`finally` 恢复后再启动 Node，因此不继承用户录入或启动前已存在的密钥；复用已有服务时，打开浏览器的调用同样先临时移除密钥。

非浏览器自检：`双击启动.cmd --check`、`双击查看演示.cmd --check` 只检查 Node/路径；`start-local-review.ps1 -ProbeOnly` 只探测端口。这些参数不会启动服务或打开浏览器。

## 上传扫描件、PDF 和 Word

本地真实模式支持 PDF、JPG、PNG、Word .doc/.docx、UTF-8 TXT 和粘贴文本。扫描 PDF 与单张图片使用浏览器内的简体中文和英文 OCR。PDF 有文字层的页优先用文字层，扫描页识别后按原页序合并。DOCX 在浏览器内解析，旧版 .doc 只交给同源本机服务提取。核对全文并确认后进入第 0 步，再单独确认向 DeepSeek 发送正文、立场和审查重点。

单文件最多 10 MiB，PDF 最多 300 页且最多 20 页本机 OCR，正文最多 20,000 个 UTF-16 码元。OCR 可能错字或漏字，请与原件逐页核对，发现错误可在粘贴文本入口使用纠正后的文字。表格、页眉页脚和 Word 内嵌图片请按原件核对。页面解析资源随包提供，打开离线演示时继续使用虚构示例。

## 密钥

没有 `DEEPSEEK_API_KEY` 时可直接启动演示/受限服务。启动脚本可选提示隐藏输入（`Read-Host -AsSecureString`，兼容 PowerShell 5.1），密钥只进入当前进程环境供同终端 Node 服务继承，不写文件、不回显、不进命令行、不放浏览器。用户本次录入的密钥在主 launcher 退出后清理；启动前已由外部环境配置的密钥保持不变。完整操作见 [`tools/P0-3-local-run.md`](tools/P0-3-local-run.md)。

## 测试

从项目根目录执行：

```powershell
node --check 运行文件/tools/local_contract_review_server.mjs
node --check 运行文件/tools/deepseek_review_provider.mjs
node --test --test-isolation=none 测试文件/tests/contract_review_local.test.mjs 测试文件/tests/contract_review_result.test.mjs 测试文件/tests/local_contract_review_server.test.mjs 测试文件/tests/contract_review_policy_integration.test.mjs
```

## 从 Git 工作区准备 Word 提取依赖

正式 ZIP 已随包提供依赖。直接从 GitHub 检出源码时，在项目根目录执行下列命令准备锁定的 Word 提取依赖。

```powershell
npm ci --prefix 运行文件/tools/vendor/word-extractor --ignore-scripts --omit=dev
```
