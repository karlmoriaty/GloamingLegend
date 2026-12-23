# Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
# SPDX-License-Identifier: Apache-2.0
# Builds the Emscripten (WASM) version of the GloamingLegend Jolt C ABI shim and copies the
# generated ES module + wasm into packages/runtime/src/wasm.
# Prerequisites: Emscripten SDK checked out in artifacts/m13/emsdk (see docs/milestones/M13-Physics-Contract-v0.1.md).
# Usage: powershell -File tools/build-jolt-wasm.ps1 [-EmsdkDir <path>] [-Cmake <path>] [-SkipConfigure]
param(
    [string]$WorkRoot = "",
    [string]$EmsdkDir = "",
    [string]$Cmake = "",
    [switch]$SkipConfigure
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
if (-not $WorkRoot) { $WorkRoot = Join-Path $repo "artifacts/m13" }
$WorkRoot = [IO.Path]::GetFullPath($WorkRoot)
if (-not $EmsdkDir) { $EmsdkDir = Join-Path $WorkRoot "emsdk" }
if (-not $Cmake) {
    $bundled = Join-Path $WorkRoot "cmake-3.31.6-windows-x86_64/bin/cmake.exe"
    if (Test-Path $bundled) { $Cmake = $bundled } else { $Cmake = "cmake" }
}
$joltDir = Join-Path $WorkRoot "JoltPhysics"
$buildDir = Join-Path $WorkRoot "build-wasm"
$outDir = Join-Path $repo "packages/runtime/src/wasm"
$envFile = Join-Path $EmsdkDir "emsdk_env.bat"
if (-not (Test-Path $envFile)) { throw "emsdk_env.bat not found under $EmsdkDir. Install emsdk + 'emsdk install latest' + 'emsdk activate latest' first." }
if (-not (Test-Path (Join-Path $joltDir "Build/CMakeLists.txt"))) { throw "JoltPhysics checkout not found under $joltDir (run tools/build-jolt-native.ps1 first)." }
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$cmakeDir = Split-Path -Parent $Cmake

$script = @()
if (-not $SkipConfigure) {
    $joltPosix = $joltDir.Replace('\', '/')
    $script += "call `"$envFile`" >nul 2>&1"
    $script += "emcmake cmake -S native/jolt -B `"$buildDir`" -G Ninja -DCMAKE_BUILD_TYPE=Release -DJOLT_SOURCE_DIR=$joltPosix"
}
$script += "call `"$envFile`" >nul 2>&1"
$script += "cmake --build `"$buildDir`" --target gloaming_jolt -j 8"
$command = "cd /d `"$repo`" && set `"PATH=$cmakeDir;%PATH%`" && " + ($script -join " && ")
& cmd /c $command
if ($LASTEXITCODE -ne 0) { throw "Jolt WASM build failed with exit code $LASTEXITCODE" }
Copy-Item (Join-Path $buildDir "gloaming_jolt.js") (Join-Path $outDir "gloaming_jolt.js") -Force
Copy-Item (Join-Path $buildDir "gloaming_jolt.wasm") (Join-Path $outDir "gloaming_jolt.wasm") -Force
Get-Item (Join-Path $outDir "gloaming_jolt.js"), (Join-Path $outDir "gloaming_jolt.wasm") | ForEach-Object { Write-Output ("Jolt WASM copied: {0} ({1} bytes)" -f $_.FullName, $_.Length) }
