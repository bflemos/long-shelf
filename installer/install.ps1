# Installs or upgrades Longshelf for the current Windows user. No administrator rights needed.
#   irm https://github.com/bflemos/long-shelf/releases/latest/download/install.ps1 | iex
# To answer in advance, save this file and run, for example:
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Language en -Startup no -StartMenu yes -Desktop no -Open yes
param(
  [ValidateSet('ask', 'en', 'pt-BR', 'es')] [string]$Language = 'ask',
  [ValidateSet('ask', 'yes', 'no')] [string]$Startup = 'ask',
  [ValidateSet('ask', 'yes', 'no')] [string]$StartMenu = 'ask',
  [ValidateSet('ask', 'yes', 'no')] [string]$Desktop = 'ask',
  [ValidateSet('ask', 'yes', 'no')] [string]$Open = 'ask',
  # The web address port. 0 keeps the current one and asks only when another program uses it.
  [ValidateRange(0, 65535)] [int]$Port = 0,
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

  # Accents are written as codes: Windows PowerShell misreads them in a file that is piped or has no byte order mark.
  $texts = @{
    'pt-BR' = @{
      'Longshelf needs 64-bit Windows.' = 'O Longshelf precisa do Windows de 64 bits.'
      'Longshelf needs Windows 10 version 1803 or newer.' = 'O Longshelf precisa do Windows 10 vers\u00e3o 1803 ou mais recente.'
      'Longshelf is installed. This will install the latest version. Your library stays.' = 'O Longshelf j\u00e1 est\u00e1 instalado. A vers\u00e3o mais recente ser\u00e1 instalada. Sua biblioteca continua.'
      'Longshelf will be installed in {0}' = 'O Longshelf ser\u00e1 instalado em {0}'
      'Start Longshelf in the background when you sign in to Windows?' = 'Iniciar o Longshelf em segundo plano ao entrar no Windows?'
      'Add a Start menu shortcut?' = 'Adicionar um atalho no menu Iniciar?'
      'Add a desktop shortcut?' = 'Adicionar um atalho na \u00e1rea de trabalho?'
      'Open Longshelf when done?' = 'Abrir o Longshelf ao terminar?'
      'Every game you own, on one shelf' = 'Todos os seus jogos em uma s\u00f3 estante'
      'Downloading...' = 'Baixando...'
      'The download is damaged. Nothing was changed. Try again.' = 'O download est\u00e1 danificado. Nada foi alterado. Tente de novo.'
      'Installing...' = 'Instalando...'
      'The package could not be unpacked. Nothing was changed.' = 'N\u00e3o foi poss\u00edvel descompactar o pacote. Nada foi alterado.'
      'Port {0} is not available. Another program may be using it.' = 'A porta {0} n\u00e3o est\u00e1 dispon\u00edvel. Outro programa pode estar usando-a.'
      'Port to use instead' = 'Porta a usar no lugar'
      'Port {0} is not available. Nothing was changed. Choose another one with -Port.' = 'A porta {0} n\u00e3o est\u00e1 dispon\u00edvel. Nada foi alterado. Escolha outra com -Port.'
      'The running Longshelf did not stop. Close it, then try again.' = 'O Longshelf em execu\u00e7\u00e3o n\u00e3o parou. Feche-o e tente de novo.'
      'Starting...' = 'Iniciando...'
      'Longshelf {0} is installed but did not start. The previous version is in {1}.' = 'O Longshelf {0} foi instalado, mas n\u00e3o iniciou. A vers\u00e3o anterior est\u00e1 em {1}.'
      'No supported browser was found. The Sign in buttons for Steam, Epic, GOG and Humble will not work unless Chrome or Edge is installed.' = 'Nenhum navegador compat\u00edvel foi encontrado. Os bot\u00f5es para entrar em Steam, Epic, GOG e Humble s\u00f3 funcionam com o Chrome ou o Edge instalado.'
      'You can still connect those stores by hand: Longshelf shows the steps.' = 'Voc\u00ea ainda pode conectar essas lojas manualmente: o Longshelf mostra os passos.'
      'Longshelf {0} is installed. To remove it, use Windows Settings > Apps.' = 'O Longshelf {0} foi instalado. Para remov\u00ea-lo, use Configura\u00e7\u00f5es do Windows > Aplicativos.'
    }
    'es' = @{
      'Longshelf needs 64-bit Windows.' = 'Longshelf necesita Windows de 64 bits.'
      'Longshelf needs Windows 10 version 1803 or newer.' = 'Longshelf necesita Windows 10 versi\u00f3n 1803 o posterior.'
      'Longshelf is installed. This will install the latest version. Your library stays.' = 'Longshelf ya est\u00e1 instalado. Se instalar\u00e1 la \u00faltima versi\u00f3n. Tu biblioteca se conserva.'
      'Longshelf will be installed in {0}' = 'Longshelf se instalar\u00e1 en {0}'
      'Start Longshelf in the background when you sign in to Windows?' = '\u00bfIniciar Longshelf en segundo plano al iniciar sesi\u00f3n en Windows?'
      'Add a Start menu shortcut?' = '\u00bfA\u00f1adir un acceso directo en el men\u00fa Inicio?'
      'Add a desktop shortcut?' = '\u00bfA\u00f1adir un acceso directo en el escritorio?'
      'Open Longshelf when done?' = '\u00bfAbrir Longshelf al terminar?'
      'Every game you own, on one shelf' = 'Todos tus juegos en una sola estanter\u00eda'
      'Downloading...' = 'Descargando...'
      'The download is damaged. Nothing was changed. Try again.' = 'La descarga est\u00e1 da\u00f1ada. No se cambi\u00f3 nada. Int\u00e9ntalo de nuevo.'
      'Installing...' = 'Instalando...'
      'The package could not be unpacked. Nothing was changed.' = 'No se pudo descomprimir el paquete. No se cambi\u00f3 nada.'
      'Port {0} is not available. Another program may be using it.' = 'El puerto {0} no est\u00e1 disponible. Es posible que lo use otro programa.'
      'Port to use instead' = 'Puerto que se usar\u00e1 en su lugar'
      'Port {0} is not available. Nothing was changed. Choose another one with -Port.' = 'El puerto {0} no est\u00e1 disponible. No se cambi\u00f3 nada. Elige otro con -Port.'
      'The running Longshelf did not stop. Close it, then try again.' = 'Longshelf no se detuvo. Ci\u00e9rralo e int\u00e9ntalo de nuevo.'
      'Starting...' = 'Iniciando...'
      'Longshelf {0} is installed but did not start. The previous version is in {1}.' = 'Longshelf {0} se instal\u00f3, pero no se inici\u00f3. La versi\u00f3n anterior est\u00e1 en {1}.'
      'No supported browser was found. The Sign in buttons for Steam, Epic, GOG and Humble will not work unless Chrome or Edge is installed.' = 'No se encontr\u00f3 ning\u00fan navegador compatible. Los botones para iniciar sesi\u00f3n en Steam, Epic, GOG y Humble solo funcionan con Chrome o Edge instalado.'
      'You can still connect those stores by hand: Longshelf shows the steps.' = 'Aun as\u00ed puedes conectar esas tiendas a mano: Longshelf muestra los pasos.'
      'Longshelf {0} is installed. To remove it, use Windows Settings > Apps.' = 'Longshelf {0} se instal\u00f3. Para quitarlo, usa Configuraci\u00f3n de Windows > Aplicaciones.'
    }
  }
  function T([string]$Text) {
    $found = if ($texts[$Language]) { $texts[$Language][$Text] }
    $said = if ($found) { [regex]::Unescape($found) } else { $Text }
    for ($i = 0; $i -lt $args.Count; $i++) { $said = $said.Replace("{$i}", [string]$args[$i]) }
    $said
  }

  function Confirm-Choice([string]$Answer, [string]$Question, [bool]$Default) {
    if ($Answer -ne 'ask') { return $Answer -eq 'yes' }
    $yes = @{ en = 'y' }[$Language]; if (-not $yes) { $yes = 's' }
    $hint = if ($Default) { "$($yes.ToUpper())/n" } else { "$yes/N" }
    while ($true) {
      $reply = (Read-Host "$Question [$hint]").Trim()
      if ($reply -eq '') { return $Default }
      if ($reply -match '^(y|yes|s|sim|si|s\u00ed)$') { return $true }
      if ($reply -match '^(n|no|nao|n\u00e3o)$') { return $false }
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
    $link.Description = T 'Every game you own, on one shelf'
    $link.Save()
  }

  # The app reads the same file. A choice made in the app is the default here.
  $dataDir = if ($env:DATA_DIR) { $env:DATA_DIR } else { Join-Path $Root 'data' }
  if ($Language -eq 'ask') {
    $codes = 'en', 'pt-BR', 'es'
    $usual = try { (Get-Content -LiteralPath (Join-Path $dataDir 'settings.json') -Raw -ErrorAction Stop | ConvertFrom-Json).language } catch { '' }
    if ($codes -notcontains $usual) { $usual = switch ((Get-UICulture).TwoLetterISOLanguageName) { 'pt' { 'pt-BR' } 'es' { 'es' } default { 'en' } } }
    $number = [array]::IndexOf($codes, $usual) + 1
    Write-Host ''
    Write-Host ([regex]::Unescape('Language / Idioma:  1 = English   2 = Portugu\u00eas (Brasil)   3 = Espa\u00f1ol'))
    do { $reply = (Read-Host "1-3 [$number]").Trim(); if ($reply -eq '') { $reply = "$number" } } until ($reply -match '^[123]$')
    $Language = $codes[[int]$reply - 1]
  }

  if (-not [Environment]::Is64BitOperatingSystem) { throw (T 'Longshelf needs 64-bit Windows.') }
  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  if (-not (Test-Path -LiteralPath $tar)) { throw (T 'Longshelf needs Windows 10 version 1803 or newer.') }

  # An interrupted upgrade can leave only the previous version. Put it back before anything else.
  if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $app)) { Move-Folder $old $app }
  $upgrade = Test-Path -LiteralPath (Join-Path $app 'node.exe')

  Write-Host ''
  Write-Host $(if ($upgrade) { T 'Longshelf is installed. This will install the latest version. Your library stays.' } else { T 'Longshelf will be installed in {0}' $Root })
  Write-Host ''
  $has = { param($folder) Test-Path -LiteralPath (Join-Path $folder 'Longshelf.lnk') }
  $wantStartup = Confirm-Choice $Startup (T 'Start Longshelf in the background when you sign in to Windows?') $(if ($upgrade) { & $has $StartupFolder } else { $false })
  $wantStartMenu = Confirm-Choice $StartMenu (T 'Add a Start menu shortcut?') $(if ($upgrade) { & $has $StartMenuFolder } else { $true })
  $wantDesktop = Confirm-Choice $Desktop (T 'Add a desktop shortcut?') $(if ($upgrade) { & $has $DesktopFolder } else { $false })
  $wantOpen = Confirm-Choice $Open (T 'Open Longshelf when done?') $true

  $temp = Join-Path ([IO.Path]::GetTempPath()) "longshelf-$([Guid]::NewGuid().ToString('N'))"
  New-Item -ItemType Directory -Force $temp, $Root | Out-Null
  try {
    if ($Zip) {
      $file = (Resolve-Path -LiteralPath $Zip).Path
      $sum = Get-Content -LiteralPath "$file.sha256" -Raw
    } else {
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      $file = Join-Path $temp $package
      Write-Host (T 'Downloading...')
      Invoke-WebRequest -UseBasicParsing "$releaseUrl/$package" -OutFile $file
      Invoke-WebRequest -UseBasicParsing "$releaseUrl/$package.sha256" -OutFile "$file.sha256"
      $sum = Get-Content -LiteralPath "$file.sha256" -Raw
    }
    # Get-FileHash is missing when Windows PowerShell is started from PowerShell 7, so use .NET.
    $stream = [IO.File]::OpenRead($file)
    try { $hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream)) -replace '-' } finally { $stream.Dispose() }
    if ($hash -ne ($sum.Trim() -split '\s+')[0]) { throw (T 'The download is damaged. Nothing was changed. Try again.') }

    Write-Host (T 'Installing...')
    if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $new -Recurse -Force }
    New-Item -ItemType Directory $new | Out-Null
    & $tar -x -f $file -C $new
    if ($LASTEXITCODE -ne 0) { throw (T 'The package could not be unpacked. Nothing was changed.') }
    $version = (Get-Content -LiteralPath (Join-Path $new 'package.json') -Raw | ConvertFrom-Json).version

    # Checked while the old version still runs, so that stopping here changes nothing.
    # A PORT variable overrides the saved port, so then there is nothing to choose.
    $newPort = @()
    if ($Port -or -not $env:PORT) {
      $check = { param($number) "$(& (Join-Path $new 'node.exe') (Join-Path $new 'src\server\check-port.ts') $number)".Split(' ') }
      $state, $number, $free = & $check $(if ($Port) { $Port })
      if ($Port -and $state -ne 'free') { throw (T 'Port {0} is not available. Nothing was changed. Choose another one with -Port.' $Port) }
      if ($Port) { $newPort = @($Port) }
      while ($state -eq 'busy') {
        Write-Host (T 'Port {0} is not available. Another program may be using it.' $number) -ForegroundColor Yellow
        do { $reply = (Read-Host "$(T 'Port to use instead') [$free]").Trim(); if ($reply -eq '') { $reply = "$free" } } until ($reply -match '^\d{1,5}$')
        $newPort = @($reply)
        $state, $number, $free = & $check $reply
      }
    }

    # The new copy does the asking, so this also finds an app started some other way with the same data.
    $said = & (Join-Path $new 'node.exe') (Join-Path $new 'src\server\stop.ts')
    if ($LASTEXITCODE -ne 0) { throw (T 'The running Longshelf did not stop. Close it, then try again.') }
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

  & (Join-Path $app 'node.exe') (Join-Path $app 'src\server\save-choices.ts') $Language @newPort
  $browser = & (Join-Path $app 'node.exe') (Join-Path $app 'src\server\find-browser.ts')

  if ($wantOpen -or $wasRunning -or $wantStartup) {
    Write-Host (T 'Starting...')
    $flags = @(if (-not $wantOpen) { '--no-open' })
    & (Join-Path $app 'node.exe') (Join-Path $app 'src\server\launch.ts') --quiet @flags
    if ($LASTEXITCODE -ne 0) { throw (T 'Longshelf {0} is installed but did not start. The previous version is in {1}.' $version $old) }
  }
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue }
  Write-Host ''
  if ("$browser" -eq 'none') {
    Write-Host (T 'No supported browser was found. The Sign in buttons for Steam, Epic, GOG and Humble will not work unless Chrome or Edge is installed.') -ForegroundColor Yellow
    Write-Host (T 'You can still connect those stores by hand: Longshelf shows the steps.') -ForegroundColor Yellow
    Write-Host ''
  }
  Write-Host (T 'Longshelf {0} is installed. To remove it, use Windows Settings > Apps.' $version)
}
