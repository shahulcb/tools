# ==========================================================================
#  Scan Agent
#  A tiny local helper that lets the web app talk to a WIA scanner
#  (Canon, Epson, HP, Brother, etc.) plugged into THIS computer.
#
#  It listens ONLY on 127.0.0.1 (this machine cannot be reached from the
#  network) and only answers requests coming from an allowed website origin.
# ==========================================================================

$AgentVersion = "2.0.0"
$Port = 17654
$AgentDir = Join-Path $env:LOCALAPPDATA "ScanAgent"
if (-not (Test-Path $AgentDir)) { New-Item -ItemType Directory -Path $AgentDir -Force | Out-Null }
$LogPath = Join-Path $AgentDir "agent.log"

# Sites allowed to use the agent. Any port on localhost / 127.0.0.1 is always allowed (development).
# Production sites are listed one per line in origins.txt next to this script, e.g.  https://tools.example.com
$AllowedOrigins = @()
$OriginsFile = Join-Path $AgentDir "origins.txt"
if (Test-Path $OriginsFile) {
    $AllowedOrigins = @(Get-Content $OriginsFile | ForEach-Object { $_.Trim().TrimEnd('/') } | Where-Object { $_ -and -not $_.StartsWith("#") })
}

function Test-OriginAllowed($origin) {
    if (-not $origin) { return $false }
    if ($AllowedOrigins -contains $origin.TrimEnd('/')) { return $true }
    try {
        $u = [Uri]$origin
        if ($u.Host -eq "localhost" -or $u.Host -eq "127.0.0.1") { return $true }
    } catch {}
    return $false
}

function Write-Log($msg) {
    try {
        $line = (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + "  " + $msg
        Add-Content -Path $LogPath -Value $line -ErrorAction SilentlyContinue
    } catch {}
}

function Write-Json($response, $obj, [int]$statusCode = 200) {
    $response.StatusCode = $statusCode
    $response.ContentType = "application/json; charset=utf-8"
    $json = $obj | ConvertTo-Json -Compress -Depth 5
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $response.ContentLength64 = $bytes.Length
    $response.OutputStream.Write($bytes, 0, $bytes.Length)
    $response.OutputStream.Close()
}

# WIA properties must be found by walking the list and comparing PropertyID.
# Properties.Item(6147) does NOT mean "property id 6147" - a number there is a position in the list ("Index out of range").
function Find-WiaProp($holder, [int]$propId) {
    try {
        foreach ($p in $holder.Properties) {
            if ([int]$p.PropertyID -eq $propId) { return $p }
        }
    } catch {}
    return $null
}

function Set-WiaProp($item, $propId, $value) {
    $p = Find-WiaProp $item $propId
    if ($null -eq $p) { Write-Log ("  (this scanner does not offer WIA property " + $propId + ")"); return }
    try { $p.Value = $value }
    catch { Write-Log ("  (could not set WIA property " + $propId + " = " + $value + ": " + $_.Exception.Message + ")") }
}

function Get-WiaInt($item, $propId) {
    $p = Find-WiaProp $item $propId
    if ($null -eq $p) { return -1 }
    try { return [int]$p.Value } catch { return -1 }
}

# largest value the driver accepts for a property (e.g. the extent in pixels at the current resolution)
function Get-WiaMax($item, $propId) {
    $p = Find-WiaProp $item $propId
    if ($null -eq $p) { return 0 }
    try { return [int]$p.SubTypeMax } catch { return 0 }
}

# Brightness / contrast: the page sends -100..100, scanners use their own range (read from the property itself)
function Set-WiaPercent($item, $propId, [int]$pct) {
    if ($pct -eq 0) { return }
    $p = Find-WiaProp $item $propId
    if ($null -eq $p) { Write-Log ("  (this scanner does not offer WIA property " + $propId + ")"); return }
    try {
        $min = [double]$p.SubTypeMin
        $max = [double]$p.SubTypeMax
        if ($max -gt $min) {
            $mid = ($min + $max) / 2
            $v = [int][math]::Round($mid + ($pct / 100.0) * ($max - $min) / 2)
            if ($v -lt $min) { $v = [int]$min }
            if ($v -gt $max) { $v = [int]$max }
            $p.Value = $v
        }
    } catch {
        Write-Log ("  (could not set WIA property " + $propId + " to " + $pct + "%: " + $_.Exception.Message + ")")
    }
}

# size of the glass in 1/1000 inch (device properties 3074 / 3075); A4 if the driver does not say
function Get-WiaBed($device, $propId, [int]$fallback) {
    $v = Get-WiaInt $device $propId
    if ($v -gt 1000) { return $v }
    return $fallback
}

# Sets the scan window and checks that the driver really took it. Some drivers only accept one order, so try both.
function Set-WiaArea($item, [int]$sx, [int]$sy, [int]$sw, [int]$sh) {
    for ($attempt = 1; $attempt -le 2; $attempt++) {
        if ($attempt -eq 2) {
            Set-WiaProp $item 6149 0
            Set-WiaProp $item 6150 0
        }
        Set-WiaProp $item 6151 $sw
        Set-WiaProp $item 6152 $sh
        Set-WiaProp $item 6149 $sx
        Set-WiaProp $item 6150 $sy
        $rx = Get-WiaInt $item 6149
        $ry = Get-WiaInt $item 6150
        $rw = Get-WiaInt $item 6151
        $rh = Get-WiaInt $item 6152
        Write-Log ("  area read back (attempt " + $attempt + "): x=" + $rx + " y=" + $ry + " w=" + $rw + " h=" + $rh)
        $tolW = [math]::Max(4, [int]($sw * 0.02))
        $tolH = [math]::Max(4, [int]($sh * 0.02))
        if (([math]::Abs($rw - $sw) -le $tolW) -and ([math]::Abs($rh - $sh) -le $tolH) -and ([math]::Abs($rx - $sx) -le $tolW) -and ([math]::Abs($ry - $sy) -le $tolH)) { return $true }
    }
    return $false
}

function Get-FloatParam($query, $name, [double]$def) {
    $v = 0.0
    $raw = $query[$name]
    if ($raw -and [double]::TryParse($raw, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$v)) { return $v }
    return $def
}

function Get-WiaDeviceName($di) {
    # "Name" is the actual model name (e.g. "CanoScan LiDE 120") and is
    # reliable as long as it's read immediately during the first pass over
    # DeviceInfos (see Get-ScannerInfos). Numeric ID 7 turned out to resolve
    # to the PORT name on some drivers (returns the literal string "local"
    # for USB-connected scanners) rather than the device name, so it's kept
    # only as a last-resort fallback, and rejected if it's just "local".
    try {
        $n = $di.Properties.Item("Name").Value
        if ($n) { return $n }
    } catch {}
    try {
        $n = $di.Properties.Item(7).Value
        if ($n -and $n -ne "local") { return $n }
    } catch {}
    return "Unknown scanner"
}

function Get-ScannerInfos($deviceManager, [bool]$probe = $true) {
    $list = @()
    # Explicit 1-based indexer access instead of "foreach ($di in
    # $deviceManager.DeviceInfos)". With more than one scanner attached, the
    # raw COM enumerator was observed handing back a Name value that looked
    # like multiple device names concatenated together ("Scaner1, Scaner 2")
    # rather than one name per device - re-fetching each DeviceInfo fresh by
    # index avoids relying on the enumerator's internal state.
    $count = $deviceManager.DeviceInfos.Count
    for ($i = 1; $i -le $count; $i++) {
        $di = $deviceManager.DeviceInfos.Item($i)
        if ($di.Type -eq 1) {
            # Read the name RIGHT HERE, in the same pass - this is the only
            # place it has been reliable. Reading it later from an object
            # pulled back out of an array intermittently returns empty.
            $name = Get-WiaDeviceName $di
            # Windows keeps scanners that were installed once but are unplugged / switched off in this list.
            # Try to connect: a scanner that is really there answers, a ghost entry does not - and is left out.
            $alive = $false
            if ($probe) {
                try { $conn = $di.Connect(); if ($conn) { $alive = $true } } catch { $alive = $false }
            } else { $alive = $true }
            if (-not $alive) {
                Write-Log ("  skipping '" + $name + "' - listed by Windows but not reachable (not connected / switched off)")
                continue
            }
            $list += [PSCustomObject]@{ Name = $name; DeviceInfo = $di }
        }
    }
    # NOTE: do NOT comma-wrap this return value. Every caller already wraps
    # the call itself as "@(Get-ScannerInfos $dm)", which is what correctly
    # protects against PowerShell collapsing a 0/1-element array. Adding a
    # second layer of wrapping here as well ("return ,$list") double-wraps
    # the array: PowerShell then hands the whole $list back as a SINGLE
    # object, so $scanners.Count becomes 1 and the one $entry IS the full
    # list. Accessing $entry.Name on that then triggers PowerShell's
    # collection member-enumeration, silently returning every device's name
    # as one space-joined string ("CanoScan LiDE 120 EPSONFB8395 (L6460
    # Series)") instead of a real per-scanner list. With a single scanner
    # this was invisible (joining one item looks identical to that one
    # item) which is exactly why it went unnoticed until a second scanner
    # was connected.
    return $list
}

function Handle-Ping($response) {
    $scannerFound = $false

    # Log the WIA background service state - if it's not Running, no scanner
    # will ever be found no matter how the hardware is connected.
    try {
        $svc = Get-Service -Name "stisvc" -ErrorAction SilentlyContinue
        if ($svc) {
            Write-Log ("WIA service (stisvc) status: " + $svc.Status + " / StartType: " + $svc.StartType)
        } else {
            Write-Log "WIA service (stisvc) not found on this system."
        }
    } catch {
        Write-Log "Could not query stisvc: $_"
    }

    try {
        $dm = New-Object -ComObject WIA.DeviceManager
        $allCount = $dm.DeviceInfos.Count
        Write-Log ("WIA DeviceInfos count: " + $allCount)
        for ($pi = 1; $pi -le $allCount; $pi++) {
            $di = $dm.DeviceInfos.Item($pi)
            $devName = Get-WiaDeviceName $di
            Write-Log ("  - Device #" + $pi + ": '" + $devName + "'  Type=" + $di.Type + "  (Type 1 = Scanner)")
        }
        $scanners = @(Get-ScannerInfos $dm $false)   # ping stays fast: no connection test here
        $scannerFound = ($scanners.Count -gt 0)
    } catch {
        Write-Log "Ping WIA enumeration error: $_"
    }
    Write-Log ("Ping received. scannerDetected=" + $scannerFound)
    Write-Json $response @{ status = "ok"; agent = "ScanAgent"; version = $AgentVersion; scannerDetected = $scannerFound }
}

function Handle-Devices($response) {
    try {
        $dm = New-Object -ComObject WIA.DeviceManager
        $scanners = @(Get-ScannerInfos $dm)
        Write-Log ("Devices requested. Found " + $scanners.Count + " scanner(s).")
        $out = @()
        $i = 0
        foreach ($entry in $scanners) {
            Write-Log ("  -> index=" + $i + " name='" + $entry.Name + "'")
            $out += @{ index = $i; name = $entry.Name }
            $i++
        }
        Write-Json $response @{ status = "ok"; devices = $out }
    } catch {
        Write-Log "Devices ERROR: $_"
        Write-Json $response @{ error = "Could not list scanners: $($_.Exception.Message)" } 500
    }
}

function Handle-Scan($response, $query) {
    $dpi = 0
    [int]::TryParse($query["dpi"], [ref]$dpi) | Out-Null
    if ($dpi -le 0) { $dpi = 200 }

    $colorParam = $query["color"]
    $intent = 1
    if ($colorParam -eq "gray")     { $intent = 2 }
    elseif ($colorParam -eq "bw")   { $intent = 4 }
    else                             { $intent = 1 }

    $deviceIndex = 0
    [int]::TryParse($query["deviceIndex"], [ref]$deviceIndex) | Out-Null

    # scan area as fractions (0..1) of the glass, brightness / contrast as -100..100
    $fx = Get-FloatParam $query "x" 0.0
    $fy = Get-FloatParam $query "y" 0.0
    $fw = Get-FloatParam $query "w" 1.0
    $fh = Get-FloatParam $query "h" 1.0
    $bright = [int](Get-FloatParam $query "bright" 0.0)
    $contrast = [int](Get-FloatParam $query "contrast" 0.0)
    if ($fx -lt 0) { $fx = 0 }; if ($fy -lt 0) { $fy = 0 }
    if ($fx -gt 0.98) { $fx = 0.98 }; if ($fy -gt 0.98) { $fy = 0.98 }
    if ($fw -gt 1 - $fx) { $fw = 1 - $fx }; if ($fh -gt 1 - $fy) { $fh = 1 - $fy }
    if ($fw -lt 0.02) { $fw = 0.02 }; if ($fh -lt 0.02) { $fh = 0.02 }

    try {
        $dm = New-Object -ComObject WIA.DeviceManager
        $scanners = @(Get-ScannerInfos $dm)
        Write-Log ("Handle-Scan: scanner count = " + $scanners.Count)

        if ($scanners.Count -eq 0) {
            Write-Json $response @{ error = "No scanner detected. Check that it is powered on and connected, then try again." } 503
            return
        }
        if ($deviceIndex -lt 0 -or $deviceIndex -ge $scanners.Count) { $deviceIndex = 0 }

        try {
            $device = $scanners[$deviceIndex].DeviceInfo.Connect()
            Write-Log "Handle-Scan: Connect() ok"
        } catch {
            Write-Log "Handle-Scan: Connect() FAILED: $_"
            throw
        }

        try {
            $item = $device.Items.Item(1)
            Write-Log "Handle-Scan: Items.Item(1) ok"
        } catch {
            Write-Log "Handle-Scan: Items.Item(1) FAILED: $_"
            throw
        }

        Set-WiaProp $item 6146 $intent   # Current Intent (1=Color, 2=Grayscale, 4=Text/B&W)
        Set-WiaProp $item 6147 $dpi       # Horizontal resolution
        Set-WiaProp $item 6148 $dpi       # Vertical resolution
        Write-Log ("Handle-Scan: resolution now " + (Get-WiaInt $item 6147) + " x " + (Get-WiaInt $item 6148) + " DPI (asked " + $dpi + "), intent " + (Get-WiaInt $item 6146))
        Set-WiaPercent $item 6154 $bright   # Brightness
        Set-WiaPercent $item 6155 $contrast # Contrast

        # scan area: only this part of the glass is scanned (saves time). Pixel limits come from the driver itself.
        $bedW = Get-WiaBed $device 3074 8268
        $bedH = Get-WiaBed $device 3075 11693
        $pxW = [int][math]::Floor($bedW / 1000.0 * $dpi)
        $pxH = [int][math]::Floor($bedH / 1000.0 * $dpi)
        $dw = Get-WiaMax $item 6151
        $dh = Get-WiaMax $item 6152
        if ($dw -gt 100) { $pxW = $dw }
        if ($dh -gt 100) { $pxH = $dh }
        $sx = [int][math]::Round($fx * $pxW)
        $sy = [int][math]::Round($fy * $pxH)
        $sw = [int][math]::Round($fw * $pxW)
        $sh = [int][math]::Round($fh * $pxH)
        if ($sw -gt $pxW - $sx) { $sw = $pxW - $sx }
        if ($sh -gt $pxH - $sy) { $sh = $pxH - $sy }
        if ($sw -lt 8) { $sw = 8 }
        if ($sh -lt 8) { $sh = 8 }
        Write-Log ("Handle-Scan: area x=" + $sx + " y=" + $sy + " w=" + $sw + " h=" + $sh + " of " + $pxW + "x" + $pxH + " px")
        $applied = [bool](Set-WiaArea $item $sx $sy $sw $sh)
        Write-Log ("Handle-Scan: scan area applied by the driver = " + $applied)

        $wiaFormatJPEG = "{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}"
        try {
            $imgFile = $item.Transfer($wiaFormatJPEG)
            Write-Log "Handle-Scan: Transfer() ok"
        } catch {
            Write-Log "Handle-Scan: Transfer() FAILED: $_"
            throw
        }

        $tempPath = Join-Path $env:TEMP ("scan-agent-" + [Guid]::NewGuid().ToString() + ".jpg")
        if (Test-Path $tempPath) { Remove-Item $tempPath -Force }
        $imgFile.SaveFile($tempPath)

        $bytes = [System.IO.File]::ReadAllBytes($tempPath)
        Remove-Item $tempPath -Force -ErrorAction SilentlyContinue

        # Optionally keep a permanent copy in Pictures\ScanAgent\<date_time>\scan.jpg
        $savedPath = $null
        $saveLocal = $query["save"]
        if ($saveLocal -eq "1" -or $saveLocal -eq "true") {
            try {
                $picturesPath = [Environment]::GetFolderPath("MyPictures")
                $stamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
                $saveDir = Join-Path (Join-Path $picturesPath "ScanAgent") $stamp
                if (-not (Test-Path $saveDir)) { New-Item -ItemType Directory -Path $saveDir -Force | Out-Null }
                $savedPath = Join-Path $saveDir "scan.jpg"
                [System.IO.File]::WriteAllBytes($savedPath, $bytes)
                Write-Log ("Saved local copy: " + $savedPath)
            } catch {
                Write-Log ("Could not save local copy: " + $_)
                $savedPath = $null
            }
        }

        $response.StatusCode = 200
        $response.ContentType = "image/jpeg"
        try { $response.Headers.Add("X-Area-Applied", $(if ($applied) { "1" } else { "0" })) } catch {}
        try { $response.Headers.Add("X-Agent-Version", $AgentVersion) } catch {}
        if ($savedPath) {
            try { $response.Headers.Add("X-Saved-Path", [Uri]::EscapeDataString($savedPath)) } catch {}
        }
        $response.ContentLength64 = $bytes.Length
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
        $response.OutputStream.Close()
        Write-Log ("Scan OK: " + $bytes.Length + " bytes @ " + $dpi + " DPI" + $(if ($savedPath) { " (saved to " + $savedPath + ")" } else { "" }))
    } catch {
        Write-Log "Scan ERROR: $_"
        try {
            Write-Json $response @{ error = "Scan failed: $($_.Exception.Message)" } 500
        } catch {}
    }
}

# ---------------------------------------------------------------------
#  Library: the scans kept in  Pictures\ScanAgent\<date_time>\scan.jpg
#  /library            -> list of every picture below that folder
#  /library/file?path= -> the picture itself (thumb=1: small cached preview)
# ---------------------------------------------------------------------
$LibraryExts = @(".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff")

function Get-LibraryRoot {
    return (Join-Path ([Environment]::GetFolderPath("MyPictures")) "ScanAgent")
}

function Write-Bytes($response, [byte[]]$bytes, $contentType) {
    $response.StatusCode = 200
    $response.ContentType = $contentType
    try { $response.Headers.Add("Cache-Control", "private, max-age=3600") } catch {}
    $response.ContentLength64 = $bytes.Length
    $response.OutputStream.Write($bytes, 0, $bytes.Length)
    $response.OutputStream.Close()
}

function Handle-Library($response) {
    try {
        $root = Get-LibraryRoot
        $items = @()
        $exists = Test-Path -LiteralPath $root
        if ($exists) {
            $rootFull = (Resolve-Path -LiteralPath $root).Path.TrimEnd('\')
            $files = Get-ChildItem -LiteralPath $rootFull -Recurse -File -ErrorAction SilentlyContinue |
                Where-Object { $LibraryExts -contains $_.Extension.ToLower() } |
                Sort-Object LastWriteTime -Descending |
                Select-Object -First 5000
            foreach ($f in $files) {
                $rel = $f.FullName.Substring($rootFull.Length + 1)
                $folder = ""
                if ($rel.Contains("\")) { $folder = $rel.Substring(0, $rel.LastIndexOf("\")) }
                $items += @{ path = $rel; name = $f.Name; folder = $folder; size = $f.Length; modified = $f.LastWriteTime.ToString("yyyy-MM-ddTHH:mm:ss") }
            }
        }
        Write-Log ("Library requested: " + $items.Count + " picture(s) in " + $root)
        Write-Json $response @{ status = "ok"; exists = $exists; root = $root; items = $items }
    } catch {
        Write-Log "Library ERROR: $_"
        Write-Json $response @{ error = "Could not read the library: $($_.Exception.Message)" } 500
    }
}

function New-Thumbnail($srcPath, $dstPath, [int]$maxSide) {
    Add-Type -AssemblyName System.Drawing
    $img = [System.Drawing.Image]::FromFile($srcPath)
    try {
        $k = [math]::Min(1.0, $maxSide / [double][math]::Max($img.Width, $img.Height))
        $w = [math]::Max(1, [int][math]::Round($img.Width * $k))
        $h = [math]::Max(1, [int][math]::Round($img.Height * $k))
        $bmp = New-Object System.Drawing.Bitmap $w, $h
        try {
            $g = [System.Drawing.Graphics]::FromImage($bmp)
            try {
                $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
                $g.DrawImage($img, 0, 0, $w, $h)
            } finally { $g.Dispose() }
            $bmp.Save($dstPath, [System.Drawing.Imaging.ImageFormat]::Jpeg)
        } finally { $bmp.Dispose() }
    } finally { $img.Dispose() }
}

function Handle-LibraryFile($response, $query) {
    try {
        $rel = $query["path"]
        if (-not $rel) { Write-Json $response @{ error = "path is missing" } 400; return }
        $root = Get-LibraryRoot
        if (-not (Test-Path -LiteralPath $root)) { Write-Json $response @{ error = "Library folder not found" } 404; return }
        $rootFull = (Resolve-Path -LiteralPath $root).Path.TrimEnd('\')
        $full = [System.IO.Path]::GetFullPath((Join-Path $rootFull $rel))
        # only pictures that really are inside Pictures\ScanAgent
        if (-not $full.StartsWith($rootFull + "\", [System.StringComparison]::OrdinalIgnoreCase)) { Write-Json $response @{ error = "Not allowed" } 403; return }
        $ext = [System.IO.Path]::GetExtension($full).ToLower()
        if ($LibraryExts -notcontains $ext) { Write-Json $response @{ error = "Not allowed" } 403; return }
        if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { Write-Json $response @{ error = "File not found" } 404; return }

        if ($query["thumb"] -eq "1") {
            $fi = Get-Item -LiteralPath $full
            $thumbDir = Join-Path $AgentDir "thumbs"
            if (-not (Test-Path $thumbDir)) { New-Item -ItemType Directory -Path $thumbDir -Force | Out-Null }
            $sha = [System.Security.Cryptography.SHA1]::Create()
            $keyBytes = [System.Text.Encoding]::UTF8.GetBytes($full.ToLower() + "|" + $fi.Length + "|" + $fi.LastWriteTimeUtc.Ticks)
            $key = ([System.BitConverter]::ToString($sha.ComputeHash($keyBytes))).Replace("-", "")
            $thumbPath = Join-Path $thumbDir ($key + ".jpg")
            if (-not (Test-Path -LiteralPath $thumbPath)) { New-Thumbnail $full $thumbPath 360 }
            Write-Bytes $response ([System.IO.File]::ReadAllBytes($thumbPath)) "image/jpeg"
            return
        }

        $ctype = "application/octet-stream"
        if ($ext -eq ".jpg" -or $ext -eq ".jpeg") { $ctype = "image/jpeg" }
        elseif ($ext -eq ".png") { $ctype = "image/png" }
        elseif ($ext -eq ".bmp") { $ctype = "image/bmp" }
        elseif ($ext -eq ".tif" -or $ext -eq ".tiff") { $ctype = "image/tiff" }
        Write-Bytes $response ([System.IO.File]::ReadAllBytes($full)) $ctype
    } catch {
        Write-Log "LibraryFile ERROR: $_"
        try { Write-Json $response @{ error = "Could not read the picture: $($_.Exception.Message)" } 500 } catch {}
    }
}

# ---------------------------------------------------------------------
# HTTP listener (loopback only - no admin rights and no firewall rule
# are needed because 127.0.0.1 traffic never leaves this computer)
# ---------------------------------------------------------------------
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")

try {
    $listener.Start()
} catch {
    Write-Log "STARTUP FAILED: port $Port is already in use - a previous copy of this agent is still running. End the old powershell.exe process in Task Manager, then reinstall. ($_)"
    exit
}

Write-Log "Scan Agent v$AgentVersion started, listening on http://127.0.0.1:$Port/"

while ($listener.IsListening) {
    $context = $null
    try {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        $origin = $request.Headers["Origin"]
        $allowOrigin = $null
        if (Test-OriginAllowed $origin) { $allowOrigin = $origin }

        if ($allowOrigin) {
            $response.Headers.Add("Access-Control-Allow-Origin", $allowOrigin)
            $response.Headers.Add("Vary", "Origin")
            # Chrome asks for this when a public website calls a service on this computer.
            $response.Headers.Add("Access-Control-Allow-Private-Network", "true")
            $response.Headers.Add("Access-Control-Max-Age", "600")
        }
        $response.Headers.Add("Access-Control-Allow-Methods", "GET, OPTIONS")
        $response.Headers.Add("Access-Control-Allow-Headers", "X-Scan-Client")
        $response.Headers.Add("Access-Control-Expose-Headers", "X-Saved-Path, X-Area-Applied, X-Agent-Version")

        if ($request.HttpMethod -eq "OPTIONS") {
            $response.StatusCode = 204
            $response.OutputStream.Close()
            continue
        }

        if ($origin -and -not $allowOrigin) {
            Write-Json $response @{ error = "Origin not allowed" } 403
            continue
        }

        # A custom header can't be sent by a plain <img> or no-cors request, so this stops other
        # websites from triggering scans (or /shutdown) blindly. The web app and Stop-ScanAgent.ps1 send it.
        if ($request.Headers["X-Scan-Client"] -ne "web") {
            Write-Json $response @{ error = "Missing client header" } 403
            continue
        }

        $path = $request.Url.AbsolutePath
        $query = $request.QueryString

        Write-Log ("Request: " + $request.HttpMethod + " " + $path + "  Origin=" + $origin + "  Allowed=" + [bool]$allowOrigin)

        if ($path -eq "/ping") { Handle-Ping $response }
        elseif ($path -eq "/devices") { Handle-Devices $response }
        elseif ($path -eq "/scan") { Handle-Scan $response $query }
        elseif ($path -eq "/library") { Handle-Library $response }
        elseif ($path -eq "/library/file") { Handle-LibraryFile $response $query }
        elseif ($path -eq "/shutdown") {
            Write-Log "Shutdown requested (upgrade in progress)."
            Write-Json $response @{ status = "ok"; message = "shutting down" }
            try { $listener.Stop() } catch {}
            exit
        }
        else { Write-Json $response @{ error = "Not found" } 404 }

    } catch {
        Write-Log "Loop ERROR: $_"
        try { if ($context) { $context.Response.StatusCode = 500; $context.Response.OutputStream.Close() } } catch {}
    }
}
