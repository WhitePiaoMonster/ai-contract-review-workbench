[CmdletBinding()]
param(
    [switch]$CheckOnly
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
Remove-Item Env:DEEPSEEK_API_KEY -ErrorAction SilentlyContinue

$demoPath = Join-Path $PSScriptRoot 'demo\合同审查工作台.html'
if (-not (Test-Path -LiteralPath $demoPath -PathType Leaf)) {
    Write-Host ('[错误] 未找到离线演示页：' + $demoPath)
    exit 1
}

if ($CheckOnly) {
    Write-Host ('离线演示检查通过：' + $demoPath)
    exit 0
}

try {
    Start-Process -FilePath $demoPath
    exit 0
}
catch {
    Write-Host ('[错误] 无法打开离线演示页：' + $_.Exception.Message)
    exit 1
}
