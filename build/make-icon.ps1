Add-Type -AssemblyName System.Drawing

$size = 512
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)

$rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 166, 118, 255)), ([System.Drawing.Color]::FromArgb(255, 66, 18, 140)), 55

$r = 112
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddArc(0, 0, $r, $r, 180, 90)
$path.AddArc($size - $r, 0, $r, $r, 270, 90)
$path.AddArc($size - $r, $size - $r, $r, $r, 0, 90)
$path.AddArc(0, $size - $r, $r, $r, 90, 90)
$path.CloseFigure()
$g.FillPath($brush, $path)

$sheen = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(60, 255, 255, 255)), ([System.Drawing.Color]::FromArgb(0, 255, 255, 255)), 90
$g.FillPath($sheen, $path)

$cx = 256.0
$top = 118.0
$midY = 196.0
$halfW = 132.0
$faceH = 78.0

$topFace = @(
  [System.Drawing.PointF]::new($cx, $top),
  [System.Drawing.PointF]::new($cx + $halfW, $midY),
  [System.Drawing.PointF]::new($cx, $midY + $faceH),
  [System.Drawing.PointF]::new($cx - $halfW, $midY)
)
$leftFace = @(
  [System.Drawing.PointF]::new($cx - $halfW, $midY),
  [System.Drawing.PointF]::new($cx, $midY + $faceH),
  [System.Drawing.PointF]::new($cx, $midY + $faceH + 128),
  [System.Drawing.PointF]::new($cx - $halfW, $midY + 128)
)
$rightFace = @(
  [System.Drawing.PointF]::new($cx + $halfW, $midY),
  [System.Drawing.PointF]::new($cx, $midY + $faceH),
  [System.Drawing.PointF]::new($cx, $midY + $faceH + 128),
  [System.Drawing.PointF]::new($cx + $halfW, $midY + 128)
)

$b1 = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
$b2 = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(235, 240, 232, 255))
$b3 = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(200, 214, 198, 255))

$g.FillPolygon($b1, $topFace)
$g.FillPolygon($b2, $leftFace)
$g.FillPolygon($b3, $rightFace)

$bmp.Save('build/icon.png', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Output 'icon written'
