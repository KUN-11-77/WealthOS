# WealthOS for Windows — self-contained folder + zip (untested on this machine).
# Usage:  $env:NODE_EXE="C:\path\to\node.exe"; .\scripts\bundle-windows.ps1
param(
  [string]$Version = "2.30.0",
  [string]$OutDir = "dist\windows"
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$App = Join-Path $OutDir "WealthOS"
$AppRes = Join-Path $App "app"

if (Test-Path $OutDir) { Remove-Item -Recurse -Force $OutDir }
New-Item -ItemType Directory -Force -Path (Join-Path $AppRes "frontend") | Out-Null

$NodeExe = $env:NODE_EXE
if (-not $NodeExe) {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) { throw "Node.js not found. Set NODE_EXE to a node.exe path (>=22)." }
  $NodeExe = $cmd.Source
}
Copy-Item $NodeExe (Join-Path $App "node.exe")

Copy-Item -Recurse (Join-Path $Root "core\src") (Join-Path $AppRes "core")
Copy-Item -Recurse (Join-Path $Root "migrations") $AppRes
Copy-Item -Recurse (Join-Path $Root "seeds") $AppRes
Copy-Item -Recurse (Join-Path $Root "frontend\dist") (Join-Path $AppRes "frontend")
Copy-Item (Join-Path $Root "package.json") $AppRes

@"
@echo off
setlocal
set APPRES=%~dp0app
set WEALTHOS_DATA_DIR=%LOCALAPPDATA%\WealthOS\data
set WEALTHOS_PORT=8765
if not exist "%WEALTHOS_DATA_DIR%" mkdir "%WEALTHOS_DATA_DIR%"
cd /d "%APPRES%"
start "" /b "%~dp0node.exe" "core\src\main.ts" >> "%WEALTHOS_DATA_DIR%\app.log" 2>&1
timeout /t 3 /nobreak >nul
start "" http://127.0.0.1:8765/
"@ | Set-Content -Encoding ASCII (Join-Path $App "WealthOS.bat")

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = Join-Path $OutDir "WealthOS-$Version-win.zip"
[System.IO.Compression.ZipFile]::CreateFromDirectory($App, $zip)
Write-Output "built $zip"
