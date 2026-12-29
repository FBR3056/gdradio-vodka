@echo off
setlocal DisableDelayedExpansion
set "ps=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if "%~1"=="" goto auto
"%ps%" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup.ps1" -Uninstall -ModsPath "%~1"
goto finish
:auto
"%ps%" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup.ps1" -Uninstall
:finish
set "result=%ERRORLEVEL%"
if not "%result%"=="0" pause
exit /b %result%
