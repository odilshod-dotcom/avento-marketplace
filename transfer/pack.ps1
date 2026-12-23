param([string]$Out = 'C:\avento-move', [switch]$DryRun)
$ErrorActionPreference = 'Stop'
$src = Split-Path $PSScriptRoot -Parent
$cf = Join-Path (Split-Path $src -Parent) 'cloudflared'
if (-not (Test-Path "$cf\config.yml")) { $cf = Join-Path $env:USERPROFILE 'cloudflared' }
if (-not (Test-Path "$cf\config.yml")) { throw 'Не найден config.yml туннеля. Запускайте на компьютере, где сейчас работает сайт.' }
if (Test-Path $Out) { throw "Папка $Out уже есть. Удалите или переименуйте её и запустите снова." }
$cred = ((Get-Content "$cf\config.yml" | Where-Object { $_ -match '^credentials-file:' }) -replace '^credentials-file:\s*', '').Trim()
if (-not (Test-Path $cred)) { throw "Не найден ключ туннеля: $cred" }

$vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'avento-site.vbs'
if (-not $DryRun) {
  Write-Host 'Сайт на ЭТОМ компьютере будет остановлен, автозапуск отключён.'
  if ((Read-Host 'Продолжить? (y/n)') -ne 'y') { exit }
  if (Test-Path $vbs) { Remove-Item $vbs }
  # сначала окна-перезапускатели, потом сами программы
  $procs = Get-CimInstance Win32_Process
  $procs | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'run-(site|tunnel)\.cmd' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  $procs | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'env\.production') -or ($_.Name -eq 'cloudflared.exe' -and $_.CommandLine -match 'config\.yml') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep 3
}

New-Item -ItemType Directory "$Out\cloudflared" | Out-Null
robocopy $src "$Out\avento" /E /XD pictures .git test /XF *.log /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Ошибка копирования сайта.' }
Copy-Item "$cf\cloudflared.exe" "$Out\cloudflared\"
Copy-Item $cred "$Out\cloudflared\tunnel.json"
$id = [IO.Path]::GetFileNameWithoutExtension($cred)
Set-Content "$Out\cloudflared\tunnel-id.txt" $id -Encoding ascii
Copy-Item "$PSScriptRoot\install.ps1" "$Out\"
Copy-Item "$PSScriptRoot\2-install-new-pc.bat" "$Out\"
Write-Host ''
Write-Host "Готово: $Out"
Write-Host 'Перенесите ВСЮ папку на новый компьютер (флешка) и запустите там 2-install-new-pc.bat.'
Write-Host 'В папке лежат ключ туннеля и база с данными: никому не передавайте и удалите после переноса.'
