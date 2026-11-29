[CmdletBinding()]
param(
  [string]$VsixPath,
  [string]$SmokeDirectory
)

$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if ([string]::IsNullOrWhiteSpace($VsixPath)) {
  $VsixPath = Join-Path $root 'dist\pixel-pilot-vscode-1.1.0.vsix'
}
if ([string]::IsNullOrWhiteSpace($SmokeDirectory)) {
  $SmokeDirectory = Join-Path $root 'scratch\vsix-smoke'
}
$VsixPath = [System.IO.Path]::GetFullPath($VsixPath)
$SmokeDirectory = [System.IO.Path]::GetFullPath($SmokeDirectory)
if (-not (Test-Path -LiteralPath $VsixPath)) {
  throw "VSIX not found: $VsixPath. Run npm run package:vsix first."
}
$codeCommand = 'code'
if (-not (Get-Command code -ErrorAction SilentlyContinue)) {
  # GitHub Windows runners do not install VS Code globally. The preceding E2E
  # step downloads a test build under .vscode-test; use its bundled CLI.
  $cacheRoot = Join-Path $root '.vscode-test'
  $cachedCli = Get-ChildItem -LiteralPath $cacheRoot -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^vscode-win32-' } |
    Sort-Object LastWriteTime -Descending |
    ForEach-Object { Join-Path $_.FullName 'bin\code.cmd' } |
    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
    Select-Object -First 1
  if (-not $cachedCli) {
    throw 'VS Code CLI was not found on PATH or in the .vscode-test download cache. Run test:e2e first.'
  }
  $codeCommand = $cachedCli
}

$userData = Join-Path $SmokeDirectory 'user-data'
$extensions = Join-Path $SmokeDirectory 'extensions'
New-Item -ItemType Directory -Force -Path $userData, $extensions | Out-Null

& $codeCommand --user-data-dir $userData --extensions-dir $extensions --install-extension $VsixPath --force
if ($LASTEXITCODE -ne 0) {
  throw "VS Code CLI could not install $VsixPath"
}

$expectedExtension = 'pixel-pilot-team.pixel-pilot-vscode'
$installed = & $codeCommand --user-data-dir $userData --extensions-dir $extensions --list-extensions
if ($LASTEXITCODE -ne 0 -or -not ($installed -contains $expectedExtension)) {
  throw "VSIX install smoke failed: $expectedExtension is not listed in the isolated extensions directory."
}

$installedExtension = Get-ChildItem -LiteralPath $extensions -Directory |
  Where-Object { $_.Name -like "$expectedExtension-*" } |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if ($null -eq $installedExtension) {
  throw "VSIX install smoke failed: unable to locate installed files for $expectedExtension."
}
& node (Join-Path $root 'scripts\verify-installed-vsix.cjs') $installedExtension.FullName
if ($LASTEXITCODE -ne 0) {
  throw 'VSIX install smoke failed: bundled Sharp runtime is not usable.'
}

Write-Output "Isolated VSIX install and Sharp runtime smoke passed: $expectedExtension"
