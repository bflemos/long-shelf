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
# Guards against deleting a folder that is not an installation, such as a copy of the source code.
if ((Split-Path -Leaf $PSScriptRoot) -ne 'app' -or -not (Test-Path -LiteralPath (Join-Path $app 'node.exe'))) { throw "No Longshelf installation in $Root" }

& (Join-Path $app 'node.exe') (Join-Path $app 'src\server\stop.ts')
if ($LASTEXITCODE -ne 0) { throw 'Longshelf did not stop. Close it, then try again.' }

$delete = $DeleteData -eq 'yes'
if ($DeleteData -eq 'ask' -and (Test-Path -LiteralPath $data)) {
  Write-Host "Your library, notes and saved logins are in $data"
  $delete = (Read-Host 'Type DELETE to erase them for good, or press Enter to keep them') -ceq 'DELETE'
}
foreach ($folder in $StartupFolder, $StartMenuFolder, $DesktopFolder) {
  $link = Join-Path $folder 'Longshelf.lnk'
  if (Test-Path -LiteralPath $link) { Remove-Item -LiteralPath $link -Force }
}
Set-Location $env:SystemRoot
foreach ($name in 'app', 'app.old', 'app.new') {
  $folder = Join-Path $Root $name
  for ($try = 1; Test-Path -LiteralPath $folder; $try++) {
    try { Remove-Item -LiteralPath $folder -Recurse -Force } catch { if ($try -ge 20) { throw }; Start-Sleep -Milliseconds 500 }
  }
}
if ($delete -and (Test-Path -LiteralPath $data)) { Remove-Item -LiteralPath $data -Recurse -Force }
if ((Test-Path -LiteralPath $Root) -and -not (Get-ChildItem -LiteralPath $Root -Force)) { Remove-Item -LiteralPath $Root }
if (Test-Path $RegistryKey) { Remove-Item $RegistryKey -Recurse }
Write-Host $(if ($delete) { 'Longshelf and its data are removed.' } elseif (Test-Path -LiteralPath $data) { "Longshelf is removed. Your data is still in $data" } else { 'Longshelf is removed.' })
