# Cap nhat muc luc bang Word roi xuat PDF. Duong dan phai la chuoi thuong (khong dung ket qua Join-Path truc tiep), neu khong Word treo.
param([string]$ten = 'Bao_cao_Pixel_Pilot')
$docx = [string]::Concat($PSScriptRoot, '\', $ten, '.docx'); $pdf = [string]::Concat($PSScriptRoot, '\', $ten, '.pdf')
$w = New-Object -ComObject Word.Application; $w.DisplayAlerts = 0
try {
  $d = $w.Documents.Open($docx)
  foreach ($i in 1..2) { foreach ($t in $d.TablesOfContents) { $t.Update() }; $d.Repaginate() }
  $d.Save(); 'saved'
  $d.ExportAsFixedFormat($pdf, 17, $false, 0, 0, 1, 1, 0, $false, $true, 1, $false, $true, $false)
  "pages $($d.ComputeStatistics(2)) words $($d.ComputeStatistics(0))"
  $d.Close(0)
} finally { $w.Quit() }
