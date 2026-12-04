# hyperDENT Part Tracking ornek kayitlari - YALNIZ OKUR.
# Tek yazdigi: Masaustune hyperdent-PARCA.txt
# Calistirma:  powershell -ExecutionPolicy Bypass -File hyperdent-parca.ps1

$ErrorActionPreference = 'SilentlyContinue'
$base = 'C:\Users\Public\Documents\hyperDENT'
$out = Join-Path ([Environment]::GetFolderPath('Desktop')) 'hyperdent-PARCA.txt'
$lines = New-Object System.Collections.Generic.List[string]

function Dump($folder, $count) {
  $lines.Add('')
  $lines.Add('######## ' + $folder + ' ########')
  $files = Get-ChildItem (Join-Path $base $folder) -File | Sort-Object LastWriteTime -Descending
  $lines.Add('Toplam: ' + @($files).Count)
  foreach ($f in ($files | Select-Object -First $count)) {
    $lines.Add('')
    $lines.Add('--- ' + $f.Name + '   (' + $f.LastWriteTime.ToString('yyyy-MM-dd HH:mm') + ', ' + $f.Length + ' bayt)')
    foreach ($l in (Get-Content $f.FullName -TotalCount 60)) { $lines.Add('    ' + [string]$l) }
  }
}

Dump 'Part Tracking\machined' 4
Dump 'Part Tracking\nested' 2
Dump 'Part Tracking\new' 2
Dump 'Part Tracking\map' 3
Dump 'Project Manager\active' 2

$lines | Set-Content -Path $out -Encoding UTF8
Write-Host ('Bitti. Rapor: ' + $out) -ForegroundColor Green
