# Xuat PDF (va anh tung trang neu co -Img) bang PowerPoint. Khong dong PowerPoint neu dang mo tep khac.
param([string]$Img = "")
$d = $PSScriptRoot
$a = New-Object -ComObject PowerPoint.Application
$had = $a.Presentations.Count
$p = $a.Presentations.Open("$d\Slide_Pixel_Pilot.pptx", -1, 0, 0)
$p.SaveAs("$d\Slide_Pixel_Pilot.pdf", 32)
if ($Img) { $p.Export($Img, "JPG", 1280, 720) }
$p.Close()
if ($had -eq 0) { $a.Quit() }
