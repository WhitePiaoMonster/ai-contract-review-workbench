[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [switch]$ProbeOnly
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$RunRoot = $PSScriptRoot
$ServerPath = Join-Path $RunRoot 'tools\local_contract_review_server.mjs'
$ProviderPath = Join-Path $RunRoot 'tools\deepseek_review_provider.mjs'
$BrowserHelperPath = Join-Path $RunRoot 'open-local-browser.ps1'
$DemoPath = Join-Path $RunRoot 'demo\合同审查工作台.html'
$script:InjectedApiKey = $false

function Get-ReviewPort {
    $raw = $env:REVIEW_PORT
    if ($null -eq $raw -or [string]::IsNullOrWhiteSpace([string]$raw)) {
        return 8765
    }
    $text = ([string]$raw).Trim()
    if ($text -notmatch '^\d+$') {
        throw 'REVIEW_PORT 必须是 1-65535 的整数。'
    }
    $value = 0
    if (-not [int]::TryParse($text, [ref]$value)) {
        throw 'REVIEW_PORT 必须是 1-65535 的整数。'
    }
    if ($value -lt 1 -or $value -gt 65535) {
        throw 'REVIEW_PORT 必须是 1-65535 的整数。'
    }
    return $value
}

function Test-TcpPort {
    param(
        [string]$TargetHost,
        [int]$Port
    )
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect($TargetHost, $Port, $null, $null)
        if (-not $async.AsyncWaitHandle.WaitOne(700)) {
            return $false
        }
        $client.EndConnect($async)
        return $true
    }
    catch {
        return $false
    }
    finally {
        $client.Close()
    }
}

function Invoke-HttpProbe {
    param([string]$Uri)
    $response = $null
    $reader = $null
    try {
        $request = [System.Net.HttpWebRequest]::Create($Uri)
        $request.Proxy = $null
        $request.Timeout = 2000
        $request.ReadWriteTimeout = 2000
        $request.AllowAutoRedirect = $false
        $response = $request.GetResponse()
        $statusCode = [int]$response.StatusCode
        $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
        $content = $reader.ReadToEnd()
        return [pscustomobject]@{
            GotResponse = $true
            StatusCode = $statusCode
            Content = [string]$content
        }
    }
    catch {
        $webResponse = $null
        if ($_.Exception -is [System.Net.WebException]) {
            $webResponse = $_.Exception.Response
        }
        if ($null -eq $webResponse) {
            return [pscustomobject]@{
                GotResponse = $false
                StatusCode = 0
                Content = ''
            }
        }
        $response = $webResponse
        $content = ''
        try {
            $stream = $response.GetResponseStream()
            if ($null -ne $stream) {
                $reader = New-Object System.IO.StreamReader($stream)
                $content = $reader.ReadToEnd()
            }
        }
        catch {
            $content = ''
        }
        return [pscustomobject]@{
            GotResponse = $true
            StatusCode = [int]$response.StatusCode
            Content = [string]$content
        }
    }
    finally {
        if ($null -ne $reader) {
            $reader.Dispose()
        }
        if ($null -ne $response) {
            $response.Close()
        }
    }
}

function Get-AppPortState {
    param(
        [int]$Port,
        [string]$Url
    )
    if (-not (Test-TcpPort -TargetHost '127.0.0.1' -Port $Port)) {
        return 'Free'
    }

    $health = Invoke-HttpProbe -Uri ($Url + 'healthz')
    if (-not $health.GotResponse -or $health.StatusCode -ne 200) {
        return 'Unknown'
    }
    $json = $null
    try {
        $json = $health.Content | ConvertFrom-Json
    }
    catch {
        return 'Unknown'
    }
    if ($null -eq $json) {
        return 'Unknown'
    }
    $names = @($json.PSObject.Properties.Name | Sort-Object)
    if ($names.Count -ne 2 -or $names[0] -ne 'status' -or $names[1] -ne 'upstream_configured') {
        return 'Unknown'
    }
    if ([string]$json.status -ne 'ok') {
        return 'Unknown'
    }
    if ($json.upstream_configured -isnot [bool]) {
        return 'Unknown'
    }

    $page = Invoke-HttpProbe -Uri $Url
    if (-not $page.GotResponse -or $page.StatusCode -ne 200) {
        return 'Unknown'
    }
    if ($page.Content -notmatch '<title>\s*合同审查工作台 · AI 产品作品\s*</title>') {
        return 'Unknown'
    }
    return 'Ours'
}

function Read-OptionalApiKey {
    if (-not [string]::IsNullOrWhiteSpace($env:DEEPSEEK_API_KEY)) {
        Write-Host '已检测到 DEEPSEEK_API_KEY：仅本次服务进程使用。'
        return
    }
    if ([Console]::IsInputRedirected) {
        Write-Host '当前不是交互终端，跳过密钥输入；将以未配置上游的方式启动。'
        return
    }

    $answer = Read-Host '未配置 DEEPSEEK_API_KEY。输入 Y 以隐藏方式录入本次密钥；直接回车跳过并以未配置上游的方式启动服务'
    if ($answer -notmatch '^(?i:y|yes)$') {
        Write-Host '未录入密钥：服务可启动，页面演示与离线入口可用，真实模型调用会提示未配置。'
        return
    }

    $secure = Read-Host '请输入 DeepSeek API Key（输入不回显，仅注入本次服务进程）' -AsSecureString
    $bstr = [IntPtr]::Zero
    $plain = $null
    try {
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
        if ([string]::IsNullOrWhiteSpace($plain)) {
            Write-Host '未录入有效密钥，继续以未配置上游的方式启动。'
            return
        }
        $env:DEEPSEEK_API_KEY = $plain
        $script:InjectedApiKey = $true
        Write-Host '密钥已注入当前服务进程环境；不写文件、不回显、不进入命令行或浏览器。'
    }
    finally {
        if ($bstr -ne [IntPtr]::Zero) {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
        $plain = $null
        $secure.Dispose()
    }
}

function Start-BrowserHelper {
    param([int]$Port)
    $psExecutable = (Get-Process -Id $PID).Path
    $argumentLine = '-NoLogo -NoProfile -ExecutionPolicy Bypass -File "' + $BrowserHelperPath + '" -Port ' + $Port
    # 子进程在创建瞬间继承环境；先临时移除密钥，finally 再恢复，避免辅助进程拿到 key。
    $savedKey = $env:DEEPSEEK_API_KEY
    $hadKey = $null -ne $savedKey
    Remove-Item Env:DEEPSEEK_API_KEY -ErrorAction SilentlyContinue
    try {
        return Start-Process -FilePath $psExecutable -ArgumentList $argumentLine -WindowStyle Hidden -PassThru
    }
    finally {
        if ($hadKey) {
            $env:DEEPSEEK_API_KEY = $savedKey
        }
    }
}

function Start-BrowserWithoutKey {
    param([string]$Url)
    # 复用已有服务时，浏览器进程同样不应继承当前 launcher 环境中的密钥。
    $savedKey = $env:DEEPSEEK_API_KEY
    $hadKey = $null -ne $savedKey
    Remove-Item Env:DEEPSEEK_API_KEY -ErrorAction SilentlyContinue
    try {
        Start-Process -FilePath $Url
    }
    finally {
        if ($hadKey) {
            $env:DEEPSEEK_API_KEY = $savedKey
        }
    }
}

try {
    $port = Get-ReviewPort
    $url = 'http://127.0.0.1:' + $port + '/'

    $requiredFiles = @($ServerPath, $ProviderPath, $BrowserHelperPath, $DemoPath)
    foreach ($path in $requiredFiles) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            throw ('缺少运行文件：' + $path)
        }
    }
    $node = Get-Command node -ErrorAction SilentlyContinue
    if ($null -eq $node) {
        throw '未找到 Node.js。请先安装 Node.js，或把它加入 PATH 后重试。'
    }

    if ($CheckOnly) {
        Write-Host '启动检查通过。'
        Write-Host ('运行目录：' + $RunRoot)
        Write-Host ('Node.js：' + $node.Source)
        Write-Host ('服务：' + $ServerPath)
        Write-Host ('端口：' + $port)
        exit 0
    }

    $state = Get-AppPortState -Port $port -Url $url
    if ($ProbeOnly) {
        Write-Host ('端口状态：' + $state)
        if ($state -eq 'Unknown') {
            exit 1
        }
        exit 0
    }

    if ($state -eq 'Ours') {
        Write-Host ('检测到本应用已在运行：' + $url)
        Write-Host '直接复用，不重复启动服务，也不会停止已有进程。'
        Start-BrowserWithoutKey -Url $url
        exit 0
    }
    if ($state -eq 'Unknown') {
        Write-Host ('[错误] 端口 ' + $port + ' 已被其他程序占用，且不匹配本应用的 /healthz 与页面特征。')
        Write-Host '为避免误杀或冒充成功，本脚本拒绝继续。请改用 REVIEW_PORT 指定其他端口。'
        exit 1
    }

    Write-Host ('准备启动：' + $url)
    Write-Host '服务将在本终端前台运行，按 Ctrl+C 停止。'
    $browserHelper = $null
    try {
        # 先完成交互录入，再启动浏览器辅助进程：90 秒就绪计时从交互结束后开始。
        # Start-BrowserHelper 在创建子进程时临时清除密钥，避免辅助进程继承。
        Read-OptionalApiKey
        $browserHelper = Start-BrowserHelper -Port $port
        & $node.Source $ServerPath
        $nodeExit = $LASTEXITCODE
        if ($nodeExit -ne 0) {
            throw ('本地服务退出，退出码 ' + $nodeExit + '。请查看上方错误。')
        }
    }
    finally {
        if ($null -ne $browserHelper) {
            try {
                if (-not $browserHelper.HasExited) {
                    Stop-Process -Id $browserHelper.Id -Force -ErrorAction SilentlyContinue
                }
            }
            catch {
                # 只清理本脚本启动并仍存活的辅助进程；失败不覆盖主错误。
            }
        }
    }
    exit 0
}
catch {
    Write-Host ''
    Write-Host ('[错误] ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
finally {
    if ($script:InjectedApiKey) {
        Remove-Item Env:DEEPSEEK_API_KEY -ErrorAction SilentlyContinue
    }
}
