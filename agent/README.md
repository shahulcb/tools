# Scan Agent

A small PowerShell helper that lets the web app scan from any scanner connected to this Windows
PC (Canon, Epson, HP, Brother and others, through Windows' built-in WIA driver). Nothing needs
installing besides the agent itself — PowerShell is part of Windows.

## Install (once per scanner PC)

1. Make sure the scanner works in the Windows **Scan** app.
2. Download the agent from the web app (**Download agent**), unzip it and double-click **Install-ScanAgent.bat**.
3. That's it — nothing to type. The web app's address is already inside the download.
4. Open the web app. The badge next to **Scan from device** turns green.
5. The first time, the browser asks to allow access to devices on your network — click Allow.

It starts by itself at every Windows login (hidden, no admin rights needed).
Update: run Install-ScanAgent.bat again. Remove: Uninstall-ScanAgent.bat.

## Files that matter after install (`%LOCALAPPDATA%\ScanAgent`)

- `agent.log` — what the agent did, first place to look when something fails.
- `origins.txt` — websites allowed to use the agent, one per line (filled in by the download). localhost is always allowed.

## Security

- Listens on `127.0.0.1:17654` only; other computers can't reach it.
- Refuses any website not in `origins.txt`, and any request without the `X-Scan-Client` header
  (so a page can't trigger scans blindly with an `<img>`).
- Scans go straight to the browser. A local copy is kept only when the "save a copy" option is on
  (`Pictures\ScanAgent\<date_time>\scan.jpg`).

## Endpoints

| Request | Returns |
|---|---|
| `GET /ping` | `{ status, agent, version, scannerDetected }` |
| `GET /devices` | `{ devices: [{ index, name }] }` (unplugged scanners are left out) |
| `GET /scan?dpi=&color=color\|gray\|bw&deviceIndex=&x=&y=&w=&h=&bright=&contrast=&save=1` | the JPEG |
| `GET /library`, `GET /library/file?path=` | saved scans in `Pictures\ScanAgent` |
| `GET /shutdown` | stops the agent (used by the installer) |

Flatbed scanners only; automatic document feeders are not supported.

## Developing without a scanner

`node dev-mock.cjs` serves the same endpoints on 17654 with a fake scanner.
