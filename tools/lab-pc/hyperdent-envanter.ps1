# hyperDENT veri yapisi envanteri - YALNIZ OKUR.
# Hicbir dosyayi degistirmez, silmez, tasimaz. Tek yazdigi: Masaustune hyperdent-RAPOR.txt
# Calistirma:  powershell -ExecutionPolicy Bypass -File hyperdent-envanter.ps1

$ErrorActionPreference = 'SilentlyContinue'
trap { W ('HATA: ' + $_.Exception.Message); continue }
$out = Join-Path ([Environment]::GetFolderPath('Desktop')) 'hyperdent-RAPOR.txt'
$lines = New-Object System.Collections.Generic.List[string]
function W($s) { $lines.Add([string]$s) }
function H($s) { W ''; W ('=' * 70); W $s; W ('=' * 70) }

$roots = @(
  'C:\Users\Public\Documents\hyperDENT',
  'C:\Users\Public\Documents\hyperDENTDB',
  'C:\ZDM-E5',
  'C:\dentalshare'
)
# settings.xml icindeki yollari da ekle (proje / cikti klasorleri)
$settings = Get-ChildItem 'C:\Users' -Directory | ForEach-Object { Join-Path $_.FullName 'AppData\Roaming\FOLLOW ME\hyperDENT\settings.xml' } | Where-Object { Test-Path $_ }
foreach ($s in $settings) {
  Select-String -Path $s -Pattern '<([a-z_]*path[a-z_]*)>([^<]+)<' -AllMatches | ForEach-Object {
    foreach ($m in $_.Matches) { $roots += $m.Groups[2].Value.Trim() }
  }
}
$roots = $roots | Where-Object { $_ -and (Test-Path $_) } | ForEach-Object { $_.TrimEnd('\') } | Select-Object -Unique

H 'SISTEM'
W ("Bilgisayar: $env:COMPUTERNAME   Tarih: " + (Get-Date -Format 'yyyy-MM-dd HH:mm'))

H 'SETTINGS.XML ICINDEKI YOLLAR'
foreach ($s in $settings) {
  W "--- $s"
  Select-String -Path $s -Pattern '<([a-z_]*path[a-z_]*)>([^<]*)<' -AllMatches | ForEach-Object { foreach ($m in $_.Matches) { W ('    ' + $m.Groups[1].Value + ' = ' + $m.Groups[2].Value) } }
}

H 'KLASOR AGACI (derinlik 3, klasor basina dosya sayisi / boyut / en yeni)'
foreach ($r in $roots) {
  $dirs = @(Get-Item $r) + @(Get-ChildItem $r -Directory -Recurse -Depth 2)
  foreach ($d in $dirs) {
    $f = Get-ChildItem $d.FullName -File
    $sz = ($f | Measure-Object Length -Sum).Sum
    $new = ($f | Sort-Object LastWriteTime -Descending | Select-Object -First 1).LastWriteTime
    W ("{0,6} dosya {1,9:N1} MB  {2:yyyy-MM-dd}  {3}" -f @($f).Count, ($sz / 1MB), $new, $d.FullName)
  }
}

H 'UZANTI DAGILIMI'
$all = foreach ($r in $roots) { Get-ChildItem $r -File -Recurse }
$all | Group-Object { $_.Extension.ToLower() } | Sort-Object Count -Descending | Select-Object -First 30 |
  ForEach-Object { W ("{0,-12} {1,7} dosya  {2,10:N1} MB" -f $_.Name, $_.Count, (($_.Group | Measure-Object Length -Sum).Sum / 1MB)) }

H 'EN YENI 40 DOSYA'
$all | Sort-Object LastWriteTime -Descending | Select-Object -First 40 |
  ForEach-Object { W ("{0:yyyy-MM-dd HH:mm} {1,10:N0} KB  {2}" -f $_.LastWriteTime, ($_.Length / 1KB), $_.FullName) }

H 'VERITABANI DOSYALARI (.hddb) - her birinin ilk 30 satiri'
$all | Where-Object { $_.Extension -eq '.hddb' } | Sort-Object Length -Descending | Select-Object -First 15 | ForEach-Object {
  W ''
  W ("--- {0}  ({1:N0} KB, {2:yyyy-MM-dd})" -f $_.FullName, ($_.Length / 1KB), $_.LastWriteTime)
  Get-Content $_.FullName -TotalCount 30 | ForEach-Object { $t = [string]$_; if ($t.Length -gt 200) { $t = $t.Substring(0, 200) }; W ('    ' + $t) }
}

H 'EN YENI 3 IS/PROJE DOSYASININ ILK 40 SATIRI (metin olanlar)'
$all | Where-Object { $_.Extension -notin '.hddb','.dll','.exe','.png','.bmp','.jpg','.stl','.nc','.zip' -and $_.Length -lt 20MB } |
  Sort-Object LastWriteTime -Descending | Select-Object -First 3 | ForEach-Object {
    W ''
    W ('--- ' + $_.FullName)
    Get-Content $_.FullName -TotalCount 40 | ForEach-Object { $t = [string]$_; if ($t.Length -gt 200) { $t = $t.Substring(0, 200) }; W ('    ' + $t) }
  }

$lines | Set-Content -Path $out -Encoding UTF8
Write-Host "Bitti. Rapor: $out" -ForegroundColor Green
Write-Host 'Gondermeden once goz atin: hasta adlari gecebilir.'
