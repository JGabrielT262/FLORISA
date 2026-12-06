# Genera todos los íconos y splash de Android a partir de render.html (Edge headless + System.Drawing).
# Uso:  powershell -File resources\icon\build-icons.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$res = Join-Path $root 'android\app\src\main\res'
$tmp = Join-Path $env:TEMP 'florisa-icon-render'
New-Item -ItemType Directory -Force $tmp | Out-Null

$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$html = 'file:///' + ((Join-Path $PSScriptRoot 'render.html') -replace '\\', '/' -replace ' ', '%20')

foreach ($m in 'legacy', 'round', 'fg', 'bg', 'mono') {
  $png = Join-Path $tmp "$m.png"
  if (Test-Path $png) { Remove-Item $png }
  $ErrorActionPreference = 'Continue'
  & $edge --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 `
    --user-data-dir="$tmp\prof" --window-size=1024,1024 --screenshot="$png" "$html`?mode=$m" 2>$null | Out-Null
  $ErrorActionPreference = 'Stop'
  if (-not (Test-Path $png)) { throw "No se pudo renderizar $m" }
}

function Save-Resized($srcPath, $dest, $size) {
  $src = [Drawing.Image]::FromFile($srcPath)
  $bmp = New-Object Drawing.Bitmap $size, $size, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'
  $g.CompositingQuality = 'HighQuality'
  $g.DrawImage($src, 0, 0, $size, $size)
  $g.Dispose(); $src.Dispose()
  $bmp.Save($dest, [Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
}

$densities = @{ mdpi = 1; hdpi = 1.5; xhdpi = 2; xxhdpi = 3; xxxhdpi = 4 }
foreach ($d in $densities.Keys) {
  $dir = Join-Path $res "mipmap-$d"
  $k = $densities[$d]
  Save-Resized "$tmp\legacy.png" "$dir\ic_launcher.png" ([int](48 * $k))
  Save-Resized "$tmp\round.png" "$dir\ic_launcher_round.png" ([int](48 * $k))
  Save-Resized "$tmp\fg.png" "$dir\ic_launcher_foreground.png" ([int](108 * $k))
  Save-Resized "$tmp\bg.png" "$dir\ic_launcher_background.png" ([int](108 * $k))
  Save-Resized "$tmp\mono.png" "$dir\ic_launcher_monochrome.png" ([int](108 * $k))
}

# Splash: fondo claro de la app con el ícono centrado
$logo = [Drawing.Image]::FromFile("$tmp\legacy.png")
Get-ChildItem $res -Recurse -Filter splash.png | ForEach-Object {
  $old = [Drawing.Image]::FromFile($_.FullName); $w = $old.Width; $h = $old.Height; $old.Dispose()
  $bmp = New-Object Drawing.Bitmap $w, $h
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'
  $g.Clear([Drawing.ColorTranslator]::FromHtml('#fbf3fa'))
  $s = [int]([Math]::Min($w, $h) * 0.3)
  $g.DrawImage($logo, [int](($w - $s) / 2), [int](($h - $s) / 2), $s, $s)
  $g.Dispose()
  $bmp.Save($_.FullName, [Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
}
$logo.Dispose()

$adaptive = @'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
'@
foreach ($f in 'ic_launcher.xml', 'ic_launcher_round.xml') {
  [IO.File]::WriteAllText((Join-Path $res "mipmap-anydpi-v26\$f"), $adaptive)
}

Write-Output 'Íconos generados.'
