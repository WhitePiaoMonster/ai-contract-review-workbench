# P0-3 本地运行与验收

推荐从资源管理器双击 `运行文件/双击启动.cmd`。脚本会检查 Node.js、探测端口、在本终端前台启动服务，并在服务就绪后打开 `http://127.0.0.1:8765/`。默认只监听 `127.0.0.1`；可用现有 `REVIEW_PORT` 环境变量改端口。

也可以手工启动。密钥只放在当前 PowerShell 进程环境，不写文件、不回显、不进入命令行。以下代码兼容 Windows PowerShell 5.1：

```powershell
cd "D:\Ai-workspace\AI合同审查工作台\运行文件"
$secure = Read-Host 'DeepSeek API Key' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $env:DEEPSEEK_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    $secure.Dispose()
}
node tools/local_contract_review_server.mjs
```

不输入密钥也可以启动：页面演示、离线评审指引和同源服务检查可用，真实模型调用会提示未配置。`双击查看演示.cmd` 直接打开 `运行文件/demo/合同审查工作台.html`，不启动服务、不读取密钥、不联网。

## 使用与边界

打开 [本地工作台](http://127.0.0.1:8765/) 后，在右上角选择「本地真实模式」，用「检查本地服务」确认配置，再保存。粘贴虚构合同或选择 UTF-8 TXT，选好立场和审查重点，点击开始审查并确认发送。服务默认使用 deepseek-flash，可从服务端设置 `DEEPSEEK_MODEL`。修改 `REVIEW_PORT` 后，用实际端口打开页面。

真实模式会把本次文本发往 DeepSeek。浏览器只调用本机同源服务，凭据在服务端进程内。正文上限为 20000 个 UTF-16 单元，请求上限 128 KiB。PDF 或 Word 请先转为文本。模型输出是供人工核查的线索，逐字匹配只核对原文，报告保留免责声明。

服务只监听 127.0.0.1。`GET /healthz` 返回状态与是否配置上游；`POST /api/review` 接收 `application/json` 的 `contract_text`、`stance` 和 `focus`，需与页面同源。结果沿用 P0-2 的 `result_json`、`markdown`、`url`、`meta`。缺凭据、限流、鉴权、格式错误或超时时可按页面提示重试或切回演示。

在服务终端按 Ctrl+C 停止。关闭终端即可清除本次设置的环境变量，也可以执行 `Remove-Item Env:DEEPSEEK_API_KEY`。

## 测试

在项目根目录执行：

```powershell
node --check 运行文件/tools/local_contract_review_server.mjs
node --check 运行文件/tools/deepseek_review_provider.mjs
node --test --test-isolation=none 测试文件/tests/contract_review_local.test.mjs 测试文件/tests/contract_review_result.test.mjs 测试文件/tests/local_contract_review_server.test.mjs 测试文件/tests/contract_review_policy_integration.test.mjs
```

上述测试使用注入的模拟上游。真实链路需独立使用虚构合同验收，核对返回的问题、逐字匹配引用及导出声明。
