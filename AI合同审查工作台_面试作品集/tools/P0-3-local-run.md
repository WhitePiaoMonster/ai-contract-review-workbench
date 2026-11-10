# P0-3 本地运行与验收

使用 Node.js 运行本地服务。从作品集目录打开 PowerShell 7，先在当前进程设置应用凭据，再启动服务。

```powershell
$env:DEEPSEEK_API_KEY = Read-Host 'DeepSeek API Key' -MaskInput
node tools/local_contract_review_server.mjs
```

打开 [本地工作台](http://127.0.0.1:8765/)。在右上角选择「本地真实模式」，用「检查本地服务」确认配置，再保存。粘贴虚构合同或选择 UTF-8 TXT，选好立场和审查重点，点击开始审查并确认发送。结果可查看问题、原文批注和 Markdown 报告。服务默认使用 deepseek-flash，可从服务端设置 DEEPSEEK_MODEL。REVIEW_PORT 可修改监听端口，修改后用实际端口打开页面。

真实模式会把本次文本发往 DeepSeek。浏览器只调用本机同源服务，凭据在服务端进程内。正文上限为 20000 个 UTF-16 单元，请求上限 128 KiB。PDF 或 Word 请先转为文本。模型输出是供人工核查的线索，逐字匹配只核对原文，报告保留免责声明。

服务只监听 127.0.0.1。GET /healthz 返回状态与是否配置上游，POST /api/review 接收 application/json 的 contract_text、stance 和 focus，需与页面同源。结果沿用 P0-2 的 result_json、markdown、url、meta。缺凭据、限流、鉴权、格式错误或超时时可按页面提示重试或切回演示。离线演示也可通过双击主 HTML 打开。

在服务终端按 Ctrl+C 停止。关闭终端即可清除本次设置的环境变量，也可以执行 `Remove-Item Env:DEEPSEEK_API_KEY`。

```powershell
node --check tools/local_contract_review_server.mjs
node --check tools/deepseek_review_provider.mjs
node --test --test-isolation=none tests/contract_review_local.test.mjs tests/contract_review_result.test.mjs tests/local_contract_review_server.test.mjs
```

上述测试使用注入的模拟上游。真实链路需独立使用虚构合同验收，核对返回的问题、逐字匹配引用及导出声明。
