@echo off
setlocal
set "DEST=%LOCALAPPDATA%\ScanAgent"
if not exist "%DEST%" mkdir "%DEST%"

copy /Y "%~dp0ScanAgent.ps1" "%DEST%\ScanAgent.ps1" >nul
copy /Y "%~dp0RunHidden.vbs" "%DEST%\RunHidden.vbs" >nul
copy /Y "%~dp0Stop-ScanAgent.ps1" "%DEST%\Stop-ScanAgent.ps1" >nul

rem origins.txt (the website allowed to use the agent) comes inside the downloaded zip, so there is nothing to type.
if exist "%~dp0origins.txt" copy /Y "%~dp0origins.txt" "%DEST%\origins.txt" >nul

set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
copy /Y "%DEST%\RunHidden.vbs" "%STARTUP%\ScanAgent.vbs" >nul

echo Stopping any previous copy of the agent...
powershell -NoProfile -ExecutionPolicy Bypass -File "%DEST%\Stop-ScanAgent.ps1"

echo Starting Scan Agent...
wscript.exe "%DEST%\RunHidden.vbs"

echo.
echo ============================================
echo  Scan Agent installed successfully!
echo  It will start automatically every time you
echo  log in to Windows, and is already running now.
echo.
echo  Log file:   %DEST%\agent.log
echo  Allowed:    %DEST%\origins.txt
echo  Open the web app and click "Scan from device".
echo ============================================
echo.
pause
exit /b 0
