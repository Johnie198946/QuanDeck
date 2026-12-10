param(
  [Parameter(Mandatory)][string]$Logo,
  [Parameter(Mandatory)][string]$Output
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$bitmap = [Drawing.Bitmap]::new(164, 314, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
try {
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  $logoImage = [Drawing.Image]::FromFile($Logo)
  try {
    $graphics.Clear([Drawing.Color]::FromArgb(245, 245, 242))
    $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.DrawImage($logoImage, 34, 80, 96, 96)
    $bitmap.Save($Output, [Drawing.Imaging.ImageFormat]::Bmp)
  } finally {
    $logoImage.Dispose()
    $graphics.Dispose()
  }
} finally {
  $bitmap.Dispose()
}
