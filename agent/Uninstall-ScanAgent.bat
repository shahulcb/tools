@echo off
setlocal
set "DEST=%LOCALAPPDATA%\ScanAgent"
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"

echo Stopping Scan Agent (if running)...
if exist "%DEST%\Stop-ScanAgent.ps1" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%DEST%\Stop-ScanAgent.ps1"
)

del /Q "%STARTUP%\ScanAgent.vbs" 2>nul
rd /S /Q "%DEST%" 2>nul

echo Scan Agent has been removed from this computer.
pause
