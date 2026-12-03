# Genera los iconos de la PWA sin dependencias externas.
# Uso: npm run icons  (o powershell -File scripts/generate-icons.ps1)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$iconsDir = Join-Path $root 'public\icons'
$publicDir = Join-Path $root 'public'
New-Item -ItemType Directory -Force -Path $iconsDir | Out-Null

function New-RoundedPath {
  param(
    [float]$X,
    [float]$Y,
    [float]$Width,
    [float]$Height,
    [float]$Radius
  )
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = $Radius * 2
  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-Icon {
  param(
    [int]$Size,
    [string]$OutputPath,
    [bool]$Maskable = $false
  )

  $bitmap = New-Object System.Drawing.Bitmap($Size, $Size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

  # Fondo: gradiente verde profundo, igual al tema de la app.
  $rect = New-Object System.Drawing.Rectangle(0, 0, $Size, $Size)
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 7, 39, 28),
    [System.Drawing.Color]::FromArgb(255, 14, 122, 88),
    45.0
  )
  $graphics.FillRectangle($brush, $rect)

  # Halo suave.
  $haloPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $haloPath.AddEllipse(-0.15 * $Size, -0.25 * $Size, 1.1 * $Size, 1.1 * $Size)
  $haloBrush = New-Object System.Drawing.Drawing2D.PathGradientBrush($haloPath)
  $haloBrush.CenterColor = [System.Drawing.Color]::FromArgb(70, 84, 220, 165)
  $haloBrush.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 84, 220, 165))
  $graphics.FillPath($haloBrush, $haloPath)

  # El contenido se mantiene dentro de la zona segura si es maskable.
  $scale = if ($Maskable) { 0.62 } else { 0.74 }
  $side = [float]($Size * $scale)
  $left = [float](($Size - $side) / 2)
  $top = [float](($Size - $side) / 2)
  $radius = [float]($side * 0.28)

  $card = New-RoundedPath -X $left -Y $top -Width $side -Height $side -Radius $radius
  $cardBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
  $graphics.FillPath($cardBrush, $card)

  # Letra C central, con el verde de la marca.
  $fontSize = [float]($side * 0.58)
  $font = New-Object System.Drawing.Font('Segoe UI', $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 15, 122, 90))
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $textRect = New-Object System.Drawing.RectangleF(0, [float]($Size * 0.01), $Size, $Size)
  $graphics.DrawString('C', $font, $textBrush, $textRect, $format)

  # Punto ámbar de acento.
  $dotSize = [float]($side * 0.14)
  $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 240, 180, 92))
  $graphics.FillEllipse(
    $dotBrush,
    [float]($left + $side - $dotSize * 1.15),
    [float]($top + $side - $dotSize * 1.15),
    $dotSize,
    $dotSize
  )

  $bitmap.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)

  $graphics.Dispose()
  $bitmap.Dispose()
  $brush.Dispose()
  $haloBrush.Dispose()
  $haloPath.Dispose()
  $cardBrush.Dispose()
  $card.Dispose()
  $font.Dispose()
  $textBrush.Dispose()
  $format.Dispose()
  $dotBrush.Dispose()

  Write-Host "Icono generado: $OutputPath"
}

New-Icon -Size 192 -OutputPath (Join-Path $iconsDir 'icon-192.png')
New-Icon -Size 512 -OutputPath (Join-Path $iconsDir 'icon-512.png')
New-Icon -Size 512 -OutputPath (Join-Path $iconsDir 'maskable-512.png') -Maskable $true
New-Icon -Size 180 -OutputPath (Join-Path $iconsDir 'apple-touch-icon.png')

$favicon = @'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Colmado">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#07271c"/>
      <stop offset="1" stop-color="#0e7a58"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="16" fill="url(#g)"/>
  <rect x="14" y="14" width="36" height="36" rx="11" fill="#ffffff"/>
  <text x="32" y="41" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="26" font-weight="700" fill="#0f7a5a">C</text>
  <circle cx="46" cy="46" r="4" fill="#f0b45c"/>
</svg>
'@
[System.IO.File]::WriteAllText((Join-Path $publicDir 'favicon.svg'), $favicon, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ''
Write-Host 'Listo. Iconos y favicon generados en public/.'
