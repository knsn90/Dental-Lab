# Lab PC envanteri — YALNIZ OKUR.
# Hiçbir dosyayı, ayarı veya kayıt defteri değerini değiştirmez, silmez, oluşturmaz.
# Tek yazdığı şey: Masaüstüne bir rapor dosyası (lab-pc-envanter.txt).
#
# Çalıştırma (yönetici gerekmez):
#   powershell -ExecutionPolicy Bypass -File lab-pc-envanter.ps1

$ErrorActionPreference = 'SilentlyContinue'
$out = Join-Path ([Environment]::GetFolderPath('Desktop')) 'lab-pc-envanter.txt'
$keys = 'hyperDENT','hyperMILL','OPEN MIND','FOLLOW-ME','SprintRay','RayWare','Anycubic','Photon','Zahn','Haozhi','Sunlogin','Oray','AnyDesk','exocad','3Shape','Millbox','Dental'
$rx = ($keys | ForEach-Object { [regex]::Escape($_) }) -join '|'
$lines = New-Object System.Collections.Generic.List[string]
function W($s) { $lines.Add([string]$s) }
function H($s) { W ''; W ('=' * 70); W $s; W ('=' * 70) }

H 'SISTEM'
W ("Bilgisayar : " + $env:COMPUTERNAME)
W ("Kullanici  : " + $env:USERNAME)
W ("Windows    : " + (Get-CimInstance Win32_OperatingSystem).Caption)
W ("Tarih      : " + (Get-Date -Format 'yyyy-MM-dd HH:mm'))

H 'KURULU PROGRAMLAR (ilgili olanlar)'
$reg = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
       'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
       'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
Get-ItemProperty $reg | Where-Object { $_.DisplayName -match $rx } |
  Sort-Object DisplayName -Unique |
  ForEach-Object { W ("{0} | {1} | {2} | {3}" -f $_.DisplayName, $_.DisplayVersion, $_.Publisher, $_.InstallLocation) }

H 'CALISAN PROGRAMLAR (ilgili olanlar)'
Get-Process | Where-Object { $_.ProcessName -match $rx -or $_.Path -match $rx } |
  Sort-Object ProcessName -Unique |
  ForEach-Object { W ("{0} (PID {1}) | {2}" -f $_.ProcessName, $_.Id, $_.Path) }

H 'AG BAGLANTILARI (ilgili programlarin, yerel ag)'
$procs = @{}
Get-Process | ForEach-Object { $procs[$_.Id] = $_.ProcessName }
Get-NetTCPConnection | Where-Object { $procs[[int]$_.OwningProcess] -match $rx -or $_.RemoteAddress -like '192.168.*' } |
  Sort-Object RemoteAddress, RemotePort |
  ForEach-Object { W ("{0,-14} {1}:{2} -> {3}:{4} [{5}]" -f $procs[[int]$_.OwningProcess], $_.LocalAddress, $_.LocalPort, $_.RemoteAddress, $_.RemotePort, $_.State) }

H 'ILGILI KLASORLER'
$roots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:ProgramData, $env:PUBLIC, 'C:\')
$roots += Get-ChildItem 'C:\Users' -Directory | ForEach-Object { Join-Path $_.FullName 'AppData\Roaming'; Join-Path $_.FullName 'AppData\Local'; Join-Path $_.FullName 'Documents' }
$dirs = New-Object System.Collections.Generic.List[string]
foreach ($r in ($roots | Where-Object { $_ } | Select-Object -Unique)) {
  Get-ChildItem $r -Directory -Depth 1 | Where-Object { $_.Name -match $rx } | ForEach-Object { $dirs.Add($_.FullName) }
}
$dirs = $dirs | Select-Object -Unique
foreach ($d in $dirs) {
  $sz = (Get-ChildItem $d -Recurse -File | Measure-Object Length -Sum).Sum
  W ("{0}  ({1:N0} MB)" -f $d, ($sz / 1MB))
}

H 'LOG / VERI DOSYALARI (en yeni 60, bu klasorlerde)'
$ext = '.log','.txt','.xml','.json','.ini','.cfg','.csv','.db','.sqlite','.sqlite3','.mdb','.accdb','.dat'
$files = foreach ($d in $dirs) { Get-ChildItem $d -Recurse -File -Depth 6 | Where-Object { $ext -contains $_.Extension.ToLower() } }
$files = $files | Sort-Object LastWriteTime -Descending
$files | Select-Object -First 60 | ForEach-Object {
  W ("{0:yyyy-MM-dd HH:mm}  {1,10:N0} KB  {2}" -f $_.LastWriteTime, ($_.Length / 1KB), $_.FullName)
}
W ("Toplam eslesen dosya: " + @($files).Count)

H 'EN YENI 6 METIN LOGUNUN ILK 25 SATIRI'
$files | Where-Object { $_.Extension -in '.log','.txt','.xml','.json','.csv' -and $_.Length -lt 50MB } |
  Select-Object -First 6 | ForEach-Object {
    W ''
    W ('--- ' + $_.FullName)
    Get-Content $_.FullName -TotalCount 25 | ForEach-Object { W ('    ' + $_) }
  }

H 'ARAC / FREZ OMRU ICEREN DOSYALAR (dosya adinda tool/frez/werkzeug)'
foreach ($d in $dirs) {
  Get-ChildItem $d -Recurse -File -Depth 6 | Where-Object { $_.Name -match 'tool|frez|werkzeug|cutter|wear' } |
    Select-Object -First 30 | ForEach-Object { W ("{0:yyyy-MM-dd HH:mm}  {1}" -f $_.LastWriteTime, $_.FullName) }
}

$lines | Set-Content -Path $out -Encoding UTF8
Write-Host ''
Write-Host "Bitti. Rapor: $out" -ForegroundColor Green
Write-Host 'Gondermeden once acip goz atin: dosya adlarinda hasta adi olabilir.'
