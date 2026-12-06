# 本地静态服务器（零依赖，用 PowerShell 自带能力）
#
# 为什么需要它：浏览器不允许 file:// 页面加载 ES Module，
# 所以必须用 http 打开 index.html。
#
# 更省事的办法：直接双击同目录的「圣诞树.html」，那是打包好的单文件版，不用服务器。
#
# 用法：双击 启动.bat，或者
#   powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1

param([int]$Port = 8123, [switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# 端口被占用就往后顺延
$listener = $null
for ($p = $Port; $p -lt $Port + 40; $p++) {
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $p)
        $listener.Start()
        $Port = $p
        break
    } catch {
        $listener = $null
    }
}

if (-not $listener) {
    Write-Host "no free port found (tried $Port .. $($Port + 40))" -ForegroundColor Red
    exit 1
}

$url = "http://127.0.0.1:$Port/"

$mime = @{
    '.html' = 'text/html; charset=utf-8'
    '.htm'  = 'text/html; charset=utf-8'
    '.js'   = 'text/javascript; charset=utf-8'
    '.mjs'  = 'text/javascript; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.png'  = 'image/png'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.webp' = 'image/webp'
    '.gif'  = 'image/gif'
    '.svg'  = 'image/svg+xml'
    '.ico'  = 'image/x-icon'
    '.wasm' = 'application/wasm'
    '.txt'  = 'text/plain; charset=utf-8'
    '.md'   = 'text/plain; charset=utf-8'
}

Write-Host ""
Write-Host "  christmas tree  ->  $url" -ForegroundColor Yellow
Write-Host "  folder: $root" -ForegroundColor DarkGray
Write-Host "  close this window (or Ctrl+C) to stop the server" -ForegroundColor DarkGray
Write-Host ""

if (-not $NoBrowser) { Start-Process $url }

while ($true) {
    $client = $listener.AcceptTcpClient()

    try {
        $stream = $client.GetStream()
        $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)

        $requestLine = $reader.ReadLine()
        if ([string]::IsNullOrWhiteSpace($requestLine)) { $client.Close(); continue }

        # 把请求头读完（不读完客户端会一直等）
        while (($line = $reader.ReadLine()) -ne $null -and $line -ne '') { }

        $parts = $requestLine.Split(' ')
        $path = if ($parts.Length -ge 2) { $parts[1] } else { '/' }
        $path = $path.Split('?')[0]
        $path = [System.Uri]::UnescapeDataString($path)

        if ($path -eq '/') { $path = '/index.html' }

        $relative = $path.TrimStart('/') -replace '/', '\'
        $full = Join-Path $root $relative

        # 只允许访问本目录内的文件
        $fullPath = [System.IO.Path]::GetFullPath($full)
        $rootPath = [System.IO.Path]::GetFullPath($root)
        if (-not $fullPath.StartsWith($rootPath, [System.StringComparison]::OrdinalIgnoreCase)) {
            $body = [System.Text.Encoding]::UTF8.GetBytes('403 Forbidden')
            $header = "HTTP/1.1 403 Forbidden`r`nContent-Type: text/plain`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n"
            $hb = [System.Text.Encoding]::ASCII.GetBytes($header)
            $stream.Write($hb, 0, $hb.Length)
            $stream.Write($body, 0, $body.Length)
            $client.Close()
            continue
        }

        if (Test-Path -LiteralPath $fullPath -PathType Leaf) {
            $bytes = [System.IO.File]::ReadAllBytes($fullPath)
            $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()
            $ct = $mime[$ext]
            if (-not $ct) { $ct = 'application/octet-stream' }

            $header = "HTTP/1.1 200 OK`r`nContent-Type: $ct`r`nContent-Length: $($bytes.Length)`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n"
        } else {
            $bytes = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $path")
            $header = "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain; charset=utf-8`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n"
        }

        $hb = [System.Text.Encoding]::ASCII.GetBytes($header)
        $stream.Write($hb, 0, $hb.Length)
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Flush()
    } catch {
        # 单个请求出错不影响整体服务
    } finally {
        try { $client.Close() } catch { }
    }
}
