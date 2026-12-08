Set objShell = CreateObject("WScript.Shell")
strPath = objShell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\ScanAgent\ScanAgent.ps1"
objShell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & strPath & """", 0, False
