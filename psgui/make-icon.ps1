#requires -Version 5.1
<#
    make-icon.ps1 - draws the custom psgui icon and writes psgui.ico.

    Design: a "mini app window" on a deep navy rounded tile. The window has
    a dark title bar with three dots (red, green, blue - the dropdown
    choices) and a light body with a slate text bar and a blue button bar.
    Every frame is drawn from vector shapes at its own size, so the icon
    stays sharp at 16 px as well as 256 px.

    Frames: 16, 24, 32, 48, 64, 128, 256. Sizes up to 128 are 32-bit BMP
    (DIB) frames for maximum compatibility; the 256 frame is PNG-compressed
    inside the .ico, as Windows expects for large icons.

    Run:
      powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\make-icon.ps1
#>

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$iconPath  = Join-Path $scriptDir 'psgui.ico'

function New-RoundedRectPath([System.Drawing.RectangleF]$rect, [single]$radius) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = [single]($radius * 2)
    $path.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
    $path.AddArc($rect.Right - $d, $rect.Y, $d, $d, 270, 90)
    $path.AddArc($rect.Right - $d, $rect.Bottom - $d, $d, $d, 0, 90)
    $path.AddArc($rect.X, $rect.Bottom - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function New-IconBitmap([int]$size) {
    $s = [single]$size
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode      = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode    = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad    = [single]($s * 0.045)
    $rect   = New-Object System.Drawing.RectangleF($pad, $pad, [single]($s - 2 * $pad), [single]($s - 2 * $pad))
    $radius = [single]($s * 0.23)
    $tile   = New-RoundedRectPath $rect $radius

    # Tile fill: deep navy, slightly lighter at the top.
    $fill = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $rect,
        [System.Drawing.Color]::FromArgb(255, 0x2B, 0x45, 0x85),
        [System.Drawing.Color]::FromArgb(255, 0x0B, 0x16, 0x31),
        [single]90)
    $blend = New-Object System.Drawing.Drawing2D.ColorBlend(3)
    $blend.Colors = @(
        [System.Drawing.Color]::FromArgb(255, 0x2B, 0x45, 0x85),
        [System.Drawing.Color]::FromArgb(255, 0x18, 0x2B, 0x57),
        [System.Drawing.Color]::FromArgb(255, 0x0B, 0x16, 0x31))
    $blend.Positions = @([single]0, [single]0.5, [single]1)
    $fill.InterpolationColors = $blend
    $g.FillPath($fill, $tile)

    # Soft glossy dome at the top, clipped to the tile.
    $g.SetClip($tile)
    $domeRect = New-Object System.Drawing.RectangleF(
        [single]($rect.X - $rect.Width * 0.10),
        [single]($rect.Y - $rect.Height * 0.95),
        [single]($rect.Width * 1.2),
        [single]($rect.Height * 1.35))
    $dome = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $domeRect,
        [System.Drawing.Color]::FromArgb(42, 0xFF, 0xFF, 0xFF),
        [System.Drawing.Color]::FromArgb(0, 0xFF, 0xFF, 0xFF),
        [single]90)
    $g.FillEllipse($dome, $domeRect)
    $g.ResetClip()

    # --- Mini app window ---------------------------------------------------
    $wx = [single]($s * 0.13)
    $wy = [single]($s * 0.17)
    $ww = [single]($s * 0.74)
    $wh = [single]($s * 0.66)
    $wRect   = New-Object System.Drawing.RectangleF($wx, $wy, $ww, $wh)
    $wRadius = [single]($s * 0.085)
    $winPath = New-RoundedRectPath $wRect $wRadius

    # Drop shadow under the window.
    $shadowRect = New-Object System.Drawing.RectangleF($wx, [single]($wy + $s * 0.03), $ww, $wh)
    $shadowPath = New-RoundedRectPath $shadowRect $wRadius
    $shadow = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(85, 0, 0, 0))
    $g.SetClip($tile)
    $g.FillPath($shadow, $shadowPath)
    $g.ResetClip()

    # Window body: light gradient.
    $body = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $wRect,
        [System.Drawing.Color]::FromArgb(255, 0xFF, 0xFF, 0xFF),
        [System.Drawing.Color]::FromArgb(255, 0xD6, 0xE2, 0xF8),
        [single]90)
    $g.FillPath($body, $winPath)

    # Dark title bar, clipped to the window's rounded corners.
    $titleH    = [single]($s * 0.205)
    $titleRect = New-Object System.Drawing.RectangleF($wx, $wy, $ww, $titleH)
    $title = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $titleRect,
        [System.Drawing.Color]::FromArgb(255, 0x1D, 0x2F, 0x57),
        [System.Drawing.Color]::FromArgb(255, 0x0D, 0x1A, 0x36),
        [single]90)
    $g.SetClip($winPath)
    $g.FillRectangle($title, $titleRect)

    # Three title-bar dots: red, green, blue (the app's color choice).
    # Radius is clamped so they stay visible at 16 px.
    $dotR  = [single][Math]::Max($s * 0.043, 0.9)
    $dotY  = [single]($wy + $titleH / 2)
    $dotX0 = [single]($wx + $s * 0.115)
    $dotStep = [single]($s * 0.135)
    $dotColors = @(
        [System.Drawing.Color]::FromArgb(255, 0xFF, 0x5D, 0x62),   # red
        [System.Drawing.Color]::FromArgb(255, 0x3D, 0xD5, 0x82),   # green
        [System.Drawing.Color]::FromArgb(255, 0x55, 0xA3, 0xFF))   # blue
    for ($i = 0; $i -lt 3; $i++) {
        $dotX = $dotX0 + $i * $dotStep
        $dot = New-Object System.Drawing.SolidBrush($dotColors[$i])
        $g.FillEllipse($dot,
            [single]($dotX - $dotR), [single]($dotY - $dotR),
            [single]($dotR * 2), [single]($dotR * 2))
        $dot.Dispose()
    }
    $g.ResetClip()

    # Window body content: a slate "text" bar and a blue "button" bar.
    $barY = [single]($s * 0.55)
    $barH = [single]($s * 0.085)
    $barR = [single]($barH / 2)

    $bar1Rect = New-Object System.Drawing.RectangleF([single]($s * 0.205), $barY, [single]($s * 0.25), $barH)
    $bar1Path = New-RoundedRectPath $bar1Rect $barR
    $bar1 = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0x3B, 0x4C, 0x70))
    $g.FillPath($bar1, $bar1Path)

    $bar2Rect = New-Object System.Drawing.RectangleF([single]($s * 0.53), $barY, [single]($s * 0.285), $barH)
    $bar2Path = New-RoundedRectPath $bar2Rect $barR
    $bar2 = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0x2E, 0x7D, 0xF6))
    $g.FillPath($bar2, $bar2Path)

    # Light tile border on top of everything.
    $borderWidth = [single][Math]::Max(1.0, $s * 0.028)
    $border = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(180, 0x86, 0xA9, 0xF2), $borderWidth)
    $g.DrawPath($border, $tile)

    $border.Dispose(); $bar1.Dispose(); $bar2.Dispose(); $bar1Path.Dispose(); $bar2Path.Dispose()
    $title.Dispose(); $body.Dispose(); $shadow.Dispose(); $shadowPath.Dispose()
    $winPath.Dispose(); $fill.Dispose(); $dome.Dispose(); $tile.Dispose(); $g.Dispose()
    return $bmp
}

# 32-bit DIB frame: BITMAPINFOHEADER + bottom-up BGRA XOR bitmap + AND mask.
function Get-DibBytes([System.Drawing.Bitmap]$bmp) {
    $w = $bmp.Width
    $h = $bmp.Height
    $rect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
    $data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try {
        $stride = $data.Stride
        $pixels = New-Object byte[] ($stride * $h)
        for ($y = 0; $y -lt $h; $y++) {
            [System.Runtime.InteropServices.Marshal]::Copy(
                [IntPtr]::Add($data.Scan0, $y * $stride), $pixels, $y * $stride, $stride)
        }
    } finally {
        $bmp.UnlockBits($data)
    }

    $maskRow  = [int]([Math]::Floor(($w + 31) / 32) * 4)
    $maskSize = $maskRow * $h

    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)
    $bw.Write([uint32]40)                    # biSize
    $bw.Write([int32]$w)                     # biWidth
    $bw.Write([int32]($h * 2))               # biHeight (XOR + AND)
    $bw.Write([uint16]1)                     # biPlanes
    $bw.Write([uint16]32)                    # biBitCount
    $bw.Write([uint32]0)                     # biCompression = BI_RGB
    $bw.Write([uint32]($w * $h * 4 + $maskSize))
    $bw.Write([int32]0)                      # biXPelsPerMeter
    $bw.Write([int32]0)                      # biYPelsPerMeter
    $bw.Write([uint32]0)                     # biClrUsed
    $bw.Write([uint32]0)                     # biClrImportant

    # XOR bitmap, bottom-up rows.
    for ($y = $h - 1; $y -ge 0; $y--) {
        $bw.Write($pixels, $y * $stride, $w * 4)
    }

    # AND mask, bottom-up rows: 1 where the pixel is fully transparent.
    $mask = New-Object byte[] $maskRow
    for ($y = $h - 1; $y -ge 0; $y--) {
        [Array]::Clear($mask, 0, $maskRow)
        for ($x = 0; $x -lt $w; $x++) {
            $alpha = $pixels[$y * $stride + $x * 4 + 3]
            if ($alpha -eq 0) {
                $mask[$x -shr 3] = $mask[$x -shr 3] -bor (0x80 -shr ($x -band 7))
            }
        }
        $bw.Write($mask, 0, $maskRow)
    }

    $bw.Flush()
    $bytes = $ms.ToArray()
    $bw.Dispose(); $ms.Dispose()
    return $bytes
}

function Get-PngBytes([System.Drawing.Bitmap]$bmp) {
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()
    $ms.Dispose()
    return $bytes
}

# ---------------------------------------------------------------------------

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$frames = New-Object System.Collections.Generic.List[object]
foreach ($size in $sizes) {
    $bmp = New-IconBitmap $size
    try {
        if ($size -ge 256) { $bytes = Get-PngBytes $bmp } else { $bytes = Get-DibBytes $bmp }
    } finally {
        $bmp.Dispose()
    }
    $frames.Add([pscustomobject]@{ Size = $size; Bytes = $bytes })
}

# ICO container: ICONDIR + ICONDIRENTRY per frame + image data.
$out = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter($out)
$w.Write([uint16]0)                  # reserved
$w.Write([uint16]1)                  # type: icon
$w.Write([uint16]$frames.Count)

$offset = 6 + 16 * $frames.Count
foreach ($f in $frames) {
    $dim = if ($f.Size -ge 256) { [byte]0 } else { [byte]$f.Size }
    $w.Write($dim)                   # width (0 = 256)
    $w.Write($dim)                   # height (0 = 256)
    $w.Write([byte]0)                # palette count
    $w.Write([byte]0)                # reserved
    $w.Write([uint16]1)              # planes
    $w.Write([uint16]32)             # bits per pixel
    $w.Write([uint32]$f.Bytes.Length)
    $w.Write([uint32]$offset)
    $offset += $f.Bytes.Length
}
foreach ($f in $frames) {
    $w.Write([byte[]]$f.Bytes)
}
$w.Flush()
[System.IO.File]::WriteAllBytes($iconPath, $out.ToArray())
$w.Dispose(); $out.Dispose()

Write-Host "Wrote $iconPath ($($frames.Count) frames: $($sizes -join ', '))"
