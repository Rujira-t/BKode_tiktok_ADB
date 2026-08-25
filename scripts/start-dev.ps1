$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$npmPath = (Get-Command npm.cmd -ErrorAction Stop).Source
$bridgeProcess = $null
$adbBridgeProcess = $null

if (-not $env:FLOWBLUE_AUTH_MODE) {
  $env:FLOWBLUE_AUTH_MODE = "remote"
}
if (-not $env:FLOWBLUE_LICENSE_SERVER_URL) {
  $env:FLOWBLUE_LICENSE_SERVER_URL = "http://127.0.0.1:3100"
}

try {
  Write-Host "[Blue Viral] Starting Local Bridge..."
  $bridgeProcess = Start-Process `
    -FilePath $nodePath `
    -ArgumentList "bridge/server.mjs" `
    -WorkingDirectory $projectRoot `
    -WindowStyle Hidden `
    -PassThru

  Write-Host "[Blue Viral] Starting ADB Bridge..."
  $adbBridgeProcess = Start-Process `
    -FilePath $nodePath `
    -ArgumentList "bridge/adb-bridge.mjs" `
    -WorkingDirectory $projectRoot `
    -WindowStyle Hidden `
    -PassThru

  Write-Host "[Blue Viral] Starting web app..."
  & $npmPath run dev
  exit $LASTEXITCODE
}
finally {
  if ($null -ne $bridgeProcess -and -not $bridgeProcess.HasExited) {
    Stop-Process -Id $bridgeProcess.Id -ErrorAction SilentlyContinue
  }
  if ($null -ne $adbBridgeProcess -and -not $adbBridgeProcess.HasExited) {
    Stop-Process -Id $adbBridgeProcess.Id -ErrorAction SilentlyContinue
  }
}
