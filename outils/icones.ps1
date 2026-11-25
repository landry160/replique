# Icônes de l'extension : carré au dégradé cuivre de Verbe (#E9A35F → #A3501C), deux lignes de sous-titres blanches, un petit triangle de lecture.
# Chaque taille est dessinée à part (pas de réduction floue).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$dossier = Join-Path $PSScriptRoot '..\extension\icones'
New-Item -ItemType Directory -Force $dossier | Out-Null

function Nouvelle-Pilule([single]$x, [single]$y, [single]$l, [single]$h) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc($x, $y, $h, $h, 90, 180)
  $p.AddArc($x + $l - $h, $y, $h, $h, 270, 180)
  $p.CloseFigure()
  return $p
}

foreach ($n in 16, 32, 48, 128) {
  $bmp = New-Object System.Drawing.Bitmap $n, $n
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $w = [single]$n
  $r = [single]([math]::Max(3, $n * 0.24))
  $cadre = New-Object System.Drawing.Drawing2D.GraphicsPath
  $cadre.AddArc(0, 0, 2 * $r, 2 * $r, 180, 90)
  $cadre.AddArc($w - 2 * $r, 0, 2 * $r, 2 * $r, 270, 90)
  $cadre.AddArc($w - 2 * $r, $w - 2 * $r, 2 * $r, 2 * $r, 0, 90)
  $cadre.AddArc(0, $w - 2 * $r, 2 * $r, 2 * $r, 90, 90)
  $cadre.CloseFigure()
  $degrade = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.PointF 0, 0), (New-Object System.Drawing.PointF $w, $w), [System.Drawing.Color]::FromArgb(255, 233, 163, 95), [System.Drawing.Color]::FromArgb(255, 163, 80, 28))
  $g.FillPath($degrade, $cadre)

  $blanc = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $h = [single]([math]::Max(2, [math]::Round($n * 0.12)))
  $g.FillPath($blanc, (Nouvelle-Pilule ([single]($n * 0.17)) ([single]($n * 0.56)) ([single]($n * 0.66)) $h))
  $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(225, 255, 255, 255))), (Nouvelle-Pilule ([single]($n * 0.29)) ([single]($n * 0.74)) ([single]($n * 0.42)) $h))
  if ($n -ge 32) {
    $t = [single]($n * 0.2); $cx = [single]($n * 0.5); $cy = [single]($n * 0.3)
    $tri = @((New-Object System.Drawing.PointF ($cx - $t * 0.42), ($cy - $t / 2)), (New-Object System.Drawing.PointF ($cx - $t * 0.42), ($cy + $t / 2)), (New-Object System.Drawing.PointF ($cx + $t * 0.5), $cy))
    $g.FillPolygon((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(235, 255, 255, 255))), $tri)
  }
  $g.Dispose()
  $bmp.Save((Join-Path $dossier "icone-$n.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
"Icônes écrites dans $dossier"

