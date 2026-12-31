# Removes Longshelf. Your library stays unless you choose to delete it.
param(
  [ValidateSet('ask', 'yes', 'no')] [string]$DeleteData = 'ask',
  [string]$Root = (Split-Path -Parent $PSScriptRoot),
  [string]$StartupFolder = [Environment]::GetFolderPath('Startup'),
  [string]$StartMenuFolder = [Environment]::GetFolderPath('Programs'),
  [string]$DesktopFolder = [Environment]::GetFolderPath('Desktop'),
  [string]$RegistryKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Longshelf'
)
$ErrorActionPreference = 'Stop'
$app = Join-Path $Root 'app'
$data = Join-Path $Root 'data'
$Language = try { (Get-Content -LiteralPath (Join-Path $data 'settings.json') -Raw -ErrorAction Stop | ConvertFrom-Json).language } catch { 'en' }
# Accents are written as codes: Windows PowerShell misreads them in a file that is piped or has no byte order mark.
$texts = @{
  'pt-BR' = @{
    'Longshelf did not stop. Close it, then try again.' = 'O Longshelf n\u00e3o parou. Feche-o e tente de novo.'
    'Your library, notes and saved logins are in {0}' = 'Sua biblioteca, suas notas e seus logins salvos est\u00e3o em {0}'
    'DELETE' = 'EXCLUIR'
    'Type {0} to erase them for good, or press Enter to keep them' = 'Digite {0} para apag\u00e1-los para sempre, ou pressione Enter para mant\u00ea-los'
    'Longshelf and its data are removed.' = 'O Longshelf e os dados dele foram removidos.'
    'Longshelf is removed. Your data is still in {0}' = 'O Longshelf foi removido. Seus dados continuam em {0}'
    'Longshelf is removed.' = 'O Longshelf foi removido.'
  }
  'es' = @{
    'Longshelf did not stop. Close it, then try again.' = 'Longshelf no se detuvo. Ci\u00e9rralo e int\u00e9ntalo de nuevo.'
    'Your library, notes and saved logins are in {0}' = 'Tu biblioteca, tus notas y tus sesiones guardadas est\u00e1n en {0}'
    'DELETE' = 'ELIMINAR'
    'Type {0} to erase them for good, or press Enter to keep them' = 'Escribe {0} para borrarlos para siempre, o pulsa Intro para conservarlos'
    'Longshelf and its data are removed.' = 'Longshelf y sus datos se han eliminado.'
    'Longshelf is removed. Your data is still in {0}' = 'Longshelf se ha eliminado. Tus datos siguen en {0}'
    'Longshelf is removed.' = 'Longshelf se ha eliminado.'
  }
}
function T([string]$Text) {
  $found = if ($texts[$Language]) { $texts[$Language][$Text] }
  $said = if ($found) { [regex]::Unescape($found) } else { $Text }
  for ($i = 0; $i -lt $args.Count; $i++) { $said = $said.Replace("{$i}", [string]$args[$i]) }
  $said
}

# Guards against deleting a folder that is not an installation, such as a copy of the source code.
if ((Split-Path -Leaf $PSScriptRoot) -ne 'app' -or -not (Test-Path -LiteralPath (Join-Path $app 'node.exe'))) { throw "No Longshelf installation in $Root" }

& (Join-Path $app 'node.exe') (Join-Path $app 'src\server\stop.ts')
if ($LASTEXITCODE -ne 0) { throw (T 'Longshelf did not stop. Close it, then try again.') }

$delete = $DeleteData -eq 'yes'
if ($DeleteData -eq 'ask' -and (Test-Path -LiteralPath $data)) {
  Write-Host (T 'Your library, notes and saved logins are in {0}' $data)
  $word = T 'DELETE'
  $delete = (Read-Host (T 'Type {0} to erase them for good, or press Enter to keep them' $word)) -ceq $word
}
foreach ($folder in $StartupFolder, $StartMenuFolder, $DesktopFolder) {
  $link = Join-Path $folder 'Longshelf.lnk'
  if (Test-Path -LiteralPath $link) { Remove-Item -LiteralPath $link -Force }
}
Set-Location $env:SystemRoot
foreach ($name in 'app', 'app.old', 'app.new', 'app.failed', 'update', 'update.log') {
  $folder = Join-Path $Root $name
  for ($try = 1; Test-Path -LiteralPath $folder; $try++) {
    try { Remove-Item -LiteralPath $folder -Recurse -Force } catch { if ($try -ge 20) { throw }; Start-Sleep -Milliseconds 500 }
  }
}
if ($delete -and (Test-Path -LiteralPath $data)) { Remove-Item -LiteralPath $data -Recurse -Force }
if ((Test-Path -LiteralPath $Root) -and -not (Get-ChildItem -LiteralPath $Root -Force)) { Remove-Item -LiteralPath $Root }
if (Test-Path $RegistryKey) { Remove-Item $RegistryKey -Recurse }
Write-Host $(if ($delete) { T 'Longshelf and its data are removed.' } elseif (Test-Path -LiteralPath $data) { T 'Longshelf is removed. Your data is still in {0}' $data } else { T 'Longshelf is removed.' })
