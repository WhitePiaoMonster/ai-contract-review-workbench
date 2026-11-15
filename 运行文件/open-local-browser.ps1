[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [int]$Port
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'SilentlyContinue'
Remove-Item Env:DEEPSEEK_API_KEY -ErrorAction SilentlyContinue

$url = 'http://127.0.0.1:' + $Port + '/'
$healthUrl = $url + 'healthz'
$deadline = (Get-Date).AddSeconds(90)

while ((Get-Date) -lt $deadline) {
    try {
        $health = Invoke-RestMethod -Uri $healthUrl -UseBasicParsing -TimeoutSec 2
        if ($health.status -eq 'ok' -and $health.upstream_configured -is [bool]) {
            $page = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
            if ($page.Content -match '<title>\s*合同审查工作台 · AI 产品作品\s*</title>') {
                Start-Process -FilePath $url
                exit 0
            }
        }
    }
    catch {
        # 服务尚未就绪或身份不匹配；继续等待，不打开未知页面。
    }
    Start-Sleep -Milliseconds 300
}

exit 1
