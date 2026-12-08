# Essai de l'installateur Windows (CI) : installation silencieuse, puis mise à jour par-dessus
# alors que l'icône des fichiers .ass est verrouillée, comme le fait l'Explorateur de Windows.
# Vérifie aussi que l'app va dans « Program Files » et pas dans « Program Files (x86) ».
$ErrorActionPreference = 'Stop'
$installer = Get-ChildItem release\Kumolys-Substation-*-win-*.exe | Select-Object -First 1
if (-not $installer) { throw 'Aucun installateur dans release\' }
$dir = Join-Path $env:ProgramW6432 'Kumolys\Kumolys Substation'
$x86 = Join-Path ${env:ProgramFiles(x86)} 'Kumolys\Kumolys Substation'

function Install([string]$what) {
  $p = Start-Process -FilePath $installer.FullName -ArgumentList '/S' -PassThru
  # Une boîte de dialogue en mode silencieux bloquerait l'installateur : 5 minutes au plus.
  if (-not $p.WaitForExit(300000)) {
    Stop-Process -Id $p.Id -Force
    throw "$what : installateur bloqué (boîte de dialogue ?)"
  }
  if ($p.ExitCode -ne 0) { throw "$what : code de sortie $($p.ExitCode)" }
  if (-not (Test-Path (Join-Path $dir 'Kumolys Substation.exe'))) { throw "$what : app absente de $dir" }
  if (Test-Path $x86) { throw "$what : copie dans $x86" }
  Write-Host "$what : OK ($dir)"
}

Install 'Installation'
$ico = Join-Path $dir 'resources\ass.ico'
if (-not (Test-Path $ico)) { throw "Icône absente : $ico" }

# Verrou sans partage en écriture ni en suppression : ni Delete ni Rename ne passent.
$lock = [System.IO.File]::Open($ico, 'Open', 'Read', 'Read')
try { Install 'Mise à jour avec ass.ico verrouillée' } finally { $lock.Dispose() }
Install 'Mise à jour'
