# Version 0.1.0 made shortcuts to conhost.exe, and Task Manager then showed every console program as "Longshelf".
# An update runs this to point them to launch.js. Shortcuts that are missing or already right are left alone.
param(
  [string[]]$Folders = @([Environment]::GetFolderPath('Startup'), [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))
)
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$before = "--headless `"$PSScriptRoot\node.exe`" `"$PSScriptRoot\src\server\launch.ts`""
foreach ($folder in $Folders) {
  $path = Join-Path $folder 'Longshelf.lnk'
  if (-not (Test-Path -LiteralPath $path)) { continue }
  $link = $shell.CreateShortcut($path)
  if ((Split-Path -Leaf $link.TargetPath) -ne 'conhost.exe' -or -not $link.Arguments.StartsWith($before, [StringComparison]::OrdinalIgnoreCase)) { continue }
  $link.Arguments = "//E:JScript //B `"$PSScriptRoot\launch.js`"" + $link.Arguments.Substring($before.Length)
  $link.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $link.Save()
}
