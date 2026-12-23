$ErrorActionPreference = 'Stop'
$from = $PSScriptRoot
$root = 'C:\avento'
if (-not (Test-Path "$from\cloudflared\tunnel.json")) { throw 'Запускайте из папки avento-move, созданной первым батником.' }
if (Test-Path "$root\avento\data") { throw "В $root уже есть сайт с базой. Чтобы не затереть данные, переименуйте папку и запустите снова." }

$node = "$env:ProgramFiles\nodejs\node.exe"
function Test-Node { (Test-Path $node) -and ([version]((& $node -v).TrimStart('v')) -ge [version]'22.5.0') }
if (-not (Test-Node)) {
  Write-Host 'Устанавливаю Node.js (подтвердите запрос Windows)...'
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  if (-not (Test-Node)) { throw 'Node.js не установился. Поставьте версию LTS с https://nodejs.org и запустите снова.' }
}

robocopy "$from\avento" "$root\avento" /E /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Ошибка копирования сайта.' }
New-Item -ItemType Directory "$root\cloudflared" -Force | Out-Null
Copy-Item "$from\cloudflared\cloudflared.exe", "$from\cloudflared\tunnel.json" "$root\cloudflared\"
$id = (Get-Content "$from\cloudflared\tunnel-id.txt").Trim()

@"
tunnel: $id
credentials-file: $root\cloudflared\tunnel.json
ingress:
  - hostname: aventogroup.uz
    service: http://127.0.0.1:3100
  - hostname: www.aventogroup.uz
    service: http://127.0.0.1:3100
  - service: http_status:404
"@ | Set-Content "$root\cloudflared\config.yml" -Encoding ascii

@"
@echo off
cd /d "$root\avento"
:loop
"$node" --env-file=.env.production src\server.js >> data\prod.log 2>&1
ping -n 6 127.0.0.1 >nul
goto loop
"@ | Set-Content "$root\cloudflared\run-site.cmd" -Encoding ascii

@"
@echo off
cd /d "$root\cloudflared"
:loop
"$root\cloudflared\cloudflared.exe" --config config.yml --no-autoupdate tunnel run >> tunnel.log 2>&1
ping -n 6 127.0.0.1 >nul
goto loop
"@ | Set-Content "$root\cloudflared\run-tunnel.cmd" -Encoding ascii

$vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'avento-site.vbs'
@"
Set s = CreateObject("WScript.Shell")
s.Run """$root\cloudflared\run-site.cmd""", 0, False
s.Run """$root\cloudflared\run-tunnel.cmd""", 0, False
"@ | Set-Content $vbs -Encoding ascii
wscript.exe $vbs

Start-Sleep 15
try { Invoke-WebRequest 'http://127.0.0.1:3100/' -UseBasicParsing | Out-Null; Write-Host 'Сайт запущен.' }
catch { Write-Host "Сайт не отвечает, смотрите $root\avento\data\prod.log" }
if (Get-Process cloudflared -ErrorAction SilentlyContinue) { Write-Host 'Туннель запущен. Откройте https://aventogroup.uz' }
else { Write-Host "Туннель не запустился, смотрите $root\cloudflared\tunnel.log" }
Write-Host 'Отключите спящий режим в настройках питания. Папку avento-move можно удалить.'
