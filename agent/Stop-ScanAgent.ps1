# Stops a running ScanAgent two ways:
#  1) Ask it to shut itself down over HTTP (reliable, works whenever the
#     currently-running copy understands /shutdown).
#  2) Fall back to matching+killing by command line, for older copies that
#     predate the /shutdown endpoint, or if the HTTP call didn't land.
try {
    Invoke-WebRequest -Uri "http://127.0.0.1:17654/shutdown" -Headers @{ "X-Scan-Client" = "web" } -TimeoutSec 3 -UseBasicParsing -ErrorAction Stop | Out-Null
    Start-Sleep -Milliseconds 700
} catch {}

try {
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
        Where-Object { $_.CommandLine -like '*ScanAgent.ps1*' } |
        ForEach-Object {
            try { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
        }
} catch {}
