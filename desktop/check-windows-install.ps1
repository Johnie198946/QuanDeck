param([string]$Installer, [ValidateSet('x64','ia32')][string]$Arch='x64')
$ErrorActionPreference = 'Stop'
# NSIS updates per-user uninstall registration and shortcuts: run only in a disposable CI VM.
if ($env:CI -ne 'true') { throw 'Run this installer test in a disposable CI Windows VM with CI=true.' }
$root = Split-Path $PSScriptRoot -Parent
$metadata = Get-Content (Join-Path $PSScriptRoot 'app/package.json') -Raw | ConvertFrom-Json
$version = $metadata.version
if (!$Installer) { $Installer = Join-Path $root "output/installers/QuanDeck-$version-win-$Arch-Setup.exe" }
$Installer = (Resolve-Path $Installer).Path
$temp = Join-Path ([IO.Path]::GetTempPath()) ("QuanDeck-InstallCheck-" + [guid]::NewGuid().ToString('N'))
$installDir = Join-Path $temp 'Application'
$smoke = Join-Path $temp 'smoke.json'
$profile = Join-Path $temp 'profile'
$userData = Join-Path $env:APPDATA 'QuanDeck'
$marker = Join-Path $userData 'installer-preserve-check.txt'
$logo = Join-Path $PSScriptRoot 'icons/QuanDeck.ico'
$uninstallRegistry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
Add-Type -AssemblyName System.Drawing

function Assert-QuanDeckIcon([string]$Path) {
  $actual = [Drawing.Icon]::ExtractAssociatedIcon($Path)
  if (!$actual) { throw "No icon resource in $Path" }
  $expected = [Drawing.Icon]::new($logo, $actual.Size)
  try {
    $actualImage = $actual.ToBitmap()
    $expectedImage = $expected.ToBitmap()
    try {
      $different = 0
      for ($y = 0; $y -lt $actualImage.Height; $y++) {
        for ($x = 0; $x -lt $actualImage.Width; $x++) {
          $a = $actualImage.GetPixel($x, $y)
          $b = $expectedImage.GetPixel($x, $y)
          # Ignore rounding in very translucent edges across Windows icon decoders.
          if (($a.A -gt 64 -or $b.A -gt 64) -and
              ([Math]::Abs($a.A - $b.A) -gt 64 -or [Math]::Abs($a.GetBrightness() - $b.GetBrightness()) -gt 0.25)) {
            $different++
          }
        }
      }
      if ($different -gt ($actualImage.Width * $actualImage.Height * 0.2)) { throw "Unexpected icon in $Path" }
    } finally {
      $actualImage.Dispose()
      $expectedImage.Dispose()
    }
  } finally {
    $actual.Dispose()
    $expected.Dispose()
  }
}

New-Item -ItemType Directory -Force -Path $temp,$userData | Out-Null
Set-Content $marker 'Keep task data when uninstalling'
try {
  $setup = Start-Process -FilePath $Installer -ArgumentList @('/S', '/currentuser', "/D=$installDir") -Wait -PassThru
  if ($setup.ExitCode -ne 0) { throw "Installer exited with $($setup.ExitCode)" }
  $executable = Join-Path $installDir 'QuanDeck.exe'
  if (!(Test-Path $executable)) { throw 'Installed executable missing' }
  # The installer stub is a 32-bit PE even for x64. Inspect the actual app.
  $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($executable))
  try {
    $reader.BaseStream.Position = 0x3c
    $reader.BaseStream.Position = $reader.ReadUInt32()
    if ($reader.ReadUInt32() -ne 0x4550) { throw 'Invalid PE header' }
    $machine = $reader.ReadUInt16()
    if ($machine -ne (@{ia32=0x014c; x64=0x8664}[$Arch])) { throw "Incorrect installed PE architecture $machine for $Arch" }
  } finally { $reader.Dispose() }
  $uninstaller = Join-Path $installDir 'Uninstall QuanDeck.exe'
  if (!(Test-Path $uninstaller -PathType Leaf)) { throw 'Uninstall QuanDeck.exe missing' }
  foreach ($file in @($Installer, $executable, $uninstaller)) { Assert-QuanDeckIcon $file }
  if ((Get-Item $Installer).VersionInfo.FileDescription -ne $metadata.description -or
      (Get-Item $executable).VersionInfo.FileDescription -ne $metadata.description) {
    throw 'Windows product description missing'
  }
  $registration = Get-ChildItem -LiteralPath $uninstallRegistry | ForEach-Object {
    Get-ItemProperty -LiteralPath $_.PSPath
  } | Where-Object { $_.UninstallString -like ('"' + $uninstaller + '" *') } | Select-Object -First 1
  if (!$registration -or $registration.DisplayName -ne 'QuanDeck' -or
      $registration.Comments -ne $metadata.description -or !(Test-Path -LiteralPath $registration.DisplayIcon)) {
    throw 'Windows uninstall registration missing QuanDeck branding or executable'
  }
  if ((Get-FileHash -LiteralPath $registration.DisplayIcon).Hash -ne (Get-FileHash -LiteralPath $logo).Hash) {
    throw 'Windows Settings registered the wrong QuanDeck icon'
  }
  $env:QUANDECK_SMOKE_OUTPUT = $smoke
  $env:QUANDECK_SMOKE_DATA = $profile
  $flags = @('--smoke-test', '--use-mock-keychain', '--password-store=basic', ('--user-data-dir="' + $profile + '"'))
  $app = Start-Process -FilePath $executable -ArgumentList $flags -PassThru
  if (!$app.WaitForExit(90000)) { $app.Kill(); throw 'Application startup timed out' }
  if ($app.ExitCode -ne 0) {
    # The GUI process has no inherited console; retain its isolated smoke failure in CI logs.
    $detail = if (Test-Path $smoke) { (Get-Content $smoke -Raw | ConvertFrom-Json).error } else { 'No smoke result was written' }
    throw "Application exited with $($app.ExitCode): $detail"
  }
  $launch = Get-Content $smoke -Raw | ConvertFrom-Json
  if ($launch.arch -ne $Arch -or $launch.platform -ne 'win32') { throw "Unexpected runtime architecture for $Arch" }
  if (!$launch.ok -or $launch.version -ne $version -or !$launch.knowledge.externalCollection) { throw 'Installed application smoke test failed' }
  $uninstall = Start-Process -FilePath $uninstaller -ArgumentList @('/S', '/currentuser') -Wait -PassThru
  if ($uninstall.ExitCode -ne 0) { throw "Uninstaller exited with $($uninstall.ExitCode)" }
  $deadline = [DateTime]::UtcNow.AddSeconds(60)
  while ((Test-Path $executable) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 500 }
  if (Test-Path $executable) { throw 'Uninstaller did not remove the application' }
  if (Test-Path -LiteralPath $registration.PSPath) { throw 'Uninstaller did not remove Windows Settings entry' }
  if (!(Test-Path $marker)) { throw 'Uninstaller removed user task data' }
  $result = @{ ok=$true; installer=(Split-Path $Installer -Leaf); installed=$true; launch=$launch; uninstalled=$true; userDataPreserved=$true
    installerBranding=$true; uninstallRegistration=$true; productDescription=$true; peMachine=$machine }
  $result | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $root 'output/windows-install-check.json')
  $result | ConvertTo-Json -Depth 8 | Write-Output
} finally {
  Remove-Item Env:QUANDECK_SMOKE_OUTPUT -ErrorAction SilentlyContinue
  Remove-Item Env:QUANDECK_SMOKE_DATA -ErrorAction SilentlyContinue
  Remove-Item $marker -Force -ErrorAction SilentlyContinue
  Remove-Item $temp -Recurse -Force -ErrorAction SilentlyContinue
}
