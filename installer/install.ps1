# Installs or upgrades Longshelf for the current Windows user. No administrator rights needed.
#   irm https://github.com/bflemos/long-shelf/releases/latest/download/install.ps1 | iex
# To answer in advance, save this file and run, for example:
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Startup no -StartMenu yes -Desktop no -Open yes
param(
  [ValidateSet('ask', 'yes', 'no')] [string]$Startup = 'ask',
  [ValidateSet('ask', 'yes', 'no')] [string]$StartMenu = 'ask',
  [ValidateSet('ask', 'yes', 'no')] [string]$Desktop = 'ask',
  [ValidateSet('ask', 'yes', 'no')] [string]$Open = 'ask',
  # A package on this computer to use instead of the latest release. Its .sha256 file must be next to it.
  [string]$Zip = '',
  [string]$Root = (Join-Path $env:LOCALAPPDATA 'Longshelf'),
  [string]$StartupFolder = [Environment]::GetFolderPath('Startup'),
  [string]$StartMenuFolder = [Environment]::GetFolderPath('Programs'),
  [string]$DesktopFolder = [Environment]::GetFolderPath('Desktop'),
  [string]$RegistryKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Longshelf'
)

# A child scope, so that piping this into iex leaves the user's PowerShell settings alone.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # The progress bar makes Windows PowerShell downloads very slow.
  $releaseUrl = 'https://github.com/bflemos/long-shelf/releases/latest/download'
  $package = 'longshelf-windows-x64.zip'
  $app = Join-Path $Root 'app'
  $new = Join-Path $Root 'app.new'
  $old = Join-Path $Root 'app.old'

  function Confirm-Choice([string]$Answer, [string]$Question, [bool]$Default) {
    if ($Answer -ne 'ask') { return $Answer -eq 'yes' }
    $hint = if ($Default) { 'Y/n' } else { 'y/N' }
    while ($true) {
      $reply = (Read-Host "$Question [$hint]").Trim()
      if ($reply -eq '') { return $Default }
      if ($reply -match '^(y|yes)$') { return $true }
      if ($reply -match '^(n|no)$') { return $false }
    }
  }

  # Antivirus programs often hold new files open for a moment.
  function Move-Folder([string]$From, [string]$To) {
    for ($try = 1; ; $try++) {
      try { [IO.Directory]::Move($From, $To); return }
      catch { if ($try -ge 20) { throw }; Start-Sleep -Milliseconds 500 }
    }
  }

  function Set-Shortcut([bool]$Wanted, [string]$Folder, [string]$Arguments) {
    $path = Join-Path $Folder 'Longshelf.lnk'
    if (-not $Wanted) { if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }; return }
    New-Item -ItemType Directory -Force $Folder | Out-Null
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($path)
    # conhost --headless runs a console program without showing a window.
    $link.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
    $link.Arguments = "--headless `"$app\node.exe`" `"$app\src\server\launch.ts`"$Arguments"
    $link.WorkingDirectory = $Root
    $link.IconLocation = "$app\icon.ico"
    $link.Description = 'Every game you own, on one shelf'
    $link.Save()
  }

  if (-not [Environment]::Is64BitOperatingSystem) { throw 'Longshelf needs 64-bit Windows.' }
  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  if (-not (Test-Path -LiteralPath $tar)) { throw 'Longshelf needs Windows 10 version 1803 or newer.' }

  # An interrupted upgrade can leave only the previous version. Put it back before anything else.
  if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $app)) { Move-Folder $old $app }
  $upgrade = Test-Path -LiteralPath (Join-Path $app 'node.exe')

  Write-Host ''
  Write-Host $(if ($upgrade) { 'Longshelf is installed. This will install the latest version. Your library stays.' } else { "Longshelf will be installed in $Root" })
  Write-Host ''
  $has = { param($folder) Test-Path -LiteralPath (Join-Path $folder 'Longshelf.lnk') }
  $wantStartup = Confirm-Choice $Startup 'Start Longshelf in the background when you sign in to Windows?' $(if ($upgrade) { & $has $StartupFolder } else { $false })
  $wantStartMenu = Confirm-Choice $StartMenu 'Add a Start menu shortcut?' $(if ($upgrade) { & $has $StartMenuFolder } else { $true })
  $wantDesktop = Confirm-Choice $Desktop 'Add a desktop shortcut?' $(if ($upgrade) { & $has $DesktopFolder } else { $false })
  $wantOpen = Confirm-Choice $Open 'Open Longshelf when done?' $true

  $temp = Join-Path ([IO.Path]::GetTempPath()) "longshelf-$([Guid]::NewGuid().ToString('N'))"
  New-Item -ItemType Directory -Force $temp, $Root | Out-Null
  try {
    if ($Zip) {
      $file = (Resolve-Path -LiteralPath $Zip).Path
      $sum = Get-Content -LiteralPath "$file.sha256" -Raw
    } else {
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      $file = Join-Path $temp $package
      Write-Host 'Downloading...'
      Invoke-WebRequest -UseBasicParsing "$releaseUrl/$package" -OutFile $file
      Invoke-WebRequest -UseBasicParsing "$releaseUrl/$package.sha256" -OutFile "$file.sha256"
      $sum = Get-Content -LiteralPath "$file.sha256" -Raw
    }
    # Get-FileHash is missing when Windows PowerShell is started from PowerShell 7, so use .NET.
    $stream = [IO.File]::OpenRead($file)
    try { $hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream)) -replace '-' } finally { $stream.Dispose() }
    if ($hash -ne ($sum.Trim() -split '\s+')[0]) { throw 'The download is damaged. Nothing was changed. Try again.' }

    Write-Host 'Installing...'
    if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $new -Recurse -Force }
    New-Item -ItemType Directory $new | Out-Null
    & $tar -x -f $file -C $new
    if ($LASTEXITCODE -ne 0) { throw 'The package could not be unpacked. Nothing was changed.' }
    $version = (Get-Content -LiteralPath (Join-Path $new 'package.json') -Raw | ConvertFrom-Json).version

    # The new copy does the asking, so this also finds an app started some other way with the same data.
    $said = & (Join-Path $new 'node.exe') (Join-Path $new 'src\server\stop.ts')
    if ($LASTEXITCODE -ne 0) { throw 'The running Longshelf did not stop. Close it, then try again.' }
    $wasRunning = "$said" -match 'stopped'

    if (Test-Path -LiteralPath $app) {
      if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
      Move-Folder $app $old
    }
    try { Move-Folder $new $app }
    catch { if (Test-Path -LiteralPath $old) { Move-Folder $old $app }; throw }
  } finally {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $new -Recurse -Force -ErrorAction SilentlyContinue
  }

  Set-Shortcut $wantStartup $StartupFolder ' --no-open'
  Set-Shortcut $wantStartMenu $StartMenuFolder ''
  Set-Shortcut $wantDesktop $DesktopFolder ''

  New-Item -Path $RegistryKey -Force | Out-Null
  $values = @{
    DisplayName = 'Longshelf'; DisplayVersion = $version; Publisher = 'Bruno'; DisplayIcon = "$app\icon.ico"; InstallLocation = $Root
    UninstallString = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$app\uninstall.ps1`""
  }
  foreach ($name in $values.Keys) { Set-ItemProperty -Path $RegistryKey -Name $name -Value $values[$name] }
  foreach ($name in 'NoModify', 'NoRepair') { Set-ItemProperty -Path $RegistryKey -Name $name -Value 1 -Type DWord }

  if ($wantOpen -or $wasRunning -or $wantStartup) {
    Write-Host 'Starting...'
    $flags = @(if (-not $wantOpen) { '--no-open' })
    & (Join-Path $app 'node.exe') (Join-Path $app 'src\server\launch.ts') --quiet @flags
    if ($LASTEXITCODE -ne 0) { throw "Longshelf $version is installed but did not start. The previous version is in $old." }
  }
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue }
  Write-Host ''
  Write-Host "Longshelf $version is installed. To remove it, use Windows Settings > Apps."
}
