@echo off
rem Run on the CURRENT server PC. Stops the site here and collects everything into C:\avento-move
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0pack.ps1" %*
pause
