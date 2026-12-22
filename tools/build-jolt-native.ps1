# Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
# SPDX-License-Identifier: Apache-2.0
# Fetches the pinned Jolt Physics source into artifacts/m13 (not committed) and builds gloaming_jolt.dll.
param(
    [string]$JoltCommit = "44fbfa7b3fa6727daf7b1200c8e238bbe99a71c8",
    [string]$WorkRoot = "",
    [string]$Cmake = "",
    [switch]$ForceRebuild
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
if (-not $WorkRoot) { $WorkRoot = Join-Path $repo "artifacts/m13" }
$WorkRoot = [IO.Path]::GetFullPath($WorkRoot)
$joltDir = Join-Path $WorkRoot "JoltPhysics"
$outDir = Join-Path $WorkRoot "native"
$dllPath = Join-Path $outDir "gloaming_jolt.dll"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

if ((Test-Path $dllPath) -and -not $ForceRebuild) {
    Write-Output "Jolt native up to date: $dllPath"
    exit 0
}

if (-not (Test-Path (Join-Path $joltDir "Build/CMakeLists.txt"))) {
    Write-Output "Fetching Jolt Physics $JoltCommit ..."
    New-Item -ItemType Directory -Force -Path $joltDir | Out-Null
    $gitSafe = $joltDir.Replace('\', '/')
    & git -c "safe.directory=$gitSafe" -C $joltDir init --quiet
    if ($LASTEXITCODE -ne 0) { throw "git init failed for Jolt checkout." }
    & git -c "safe.directory=$gitSafe" -C $joltDir remote add origin "https://github.com/jrouwe/JoltPhysics.git" 2>$null
    & git -c "safe.directory=$gitSafe" -C $joltDir fetch --depth 1 origin $JoltCommit
    if ($LASTEXITCODE -ne 0) { throw "git fetch failed for Jolt commit $JoltCommit." }
    & git -c "safe.directory=$gitSafe" -C $joltDir checkout --detach --quiet FETCH_HEAD
    if ($LASTEXITCODE -ne 0) { throw "git checkout failed for Jolt commit $JoltCommit." }
}

if (-not $Cmake) {
    $command = Get-Command cmake -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { $Cmake = $command.Source }
}
if (-not $Cmake) {
    $bundled = Join-Path $WorkRoot "cmake-3.31.6-windows-x86_64/bin/cmake.exe"
    if (Test-Path $bundled) { $Cmake = $bundled }
}
if (-not $Cmake) { throw "cmake was not found. Install CMake (with Ninja) or pass -Cmake <path>." }

$ninja = Get-Command ninja -ErrorAction SilentlyContinue | Select-Object -First 1
$vsPath = $null
$vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio/Installer/vswhere.exe"
if (Test-Path $vswhere) {
    $vsPath = (& $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null | Select-Object -First 1)
}
if (-not $vsPath) {
    foreach ($candidate in @(
        (Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio/2022/BuildTools"),
        (Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio/2022/Community"),
        (Join-Path $env:ProgramFiles "Microsoft Visual Studio/2022/Enterprise"),
        (Join-Path $env:ProgramFiles "Microsoft Visual Studio/2022/Professional")
    )) {
        if ($candidate -and (Test-Path (Join-Path $candidate "VC/Auxiliary/Build/vcvars64.bat"))) { $vsPath = $candidate; break }
    }
}
$vcvars = if ($vsPath) { Join-Path $vsPath "VC/Auxiliary/Build/vcvars64.bat" } else { $null }
$useMsvc = ($vcvars -and (Test-Path $vcvars) -and $ninja -and ($env:OS -eq "Windows_NT"))
$joltSource = $joltDir.Replace('\', '/')
$buildDir = Join-Path $WorkRoot $(if ($useMsvc) { "build-native-cl" } else { "build-native-gcc" })
Write-Output "Toolchain: vswhere=$(Test-Path $vswhere) vsPath=$vsPath ninja=$($ninja.Source) useMsvc=$useMsvc"

if ($useMsvc) {
    $link = Get-ChildItem (Join-Path $vsPath "VC/Tools/MSVC") -Directory -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        ForEach-Object { Join-Path $_.FullName "bin/Hostx64/x64/link.exe" } |
        Where-Object { Test-Path $_ } |
        Select-Object -First 1
    if (-not $link) { throw "MSVC link.exe was not found under $vsPath." }
    $ninjaDir = Split-Path -Parent $ninja.Source
    $bat = Join-Path $WorkRoot "build-native-msvc.cmd"
    $sourceDir = (Join-Path $repo "native/jolt").Replace('\', '/')
    $lines = @(
        "@echo off",
        "call `"$vcvars`" >nul",
        "set `"PATH=$ninjaDir;%PATH%`"",
        "set `"GJ_BUILD_DIR=$($buildDir.Replace('\', '/'))`"",
        "set `"GJ_SOURCE_DIR=$sourceDir`"",
        "set `"GJ_JOLT_SOURCE=$joltSource`"",
        "`"$Cmake`" -S `"%GJ_SOURCE_DIR%`" -B `"%GJ_BUILD_DIR%`" -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_COMPILER=cl -DCMAKE_C_COMPILER=cl `"-DCMAKE_LINKER=$link`" `"-DJOLT_SOURCE_DIR=%GJ_JOLT_SOURCE%`"",
        "if errorlevel 1 exit /b 1",
        "`"$Cmake`" --build `"%GJ_BUILD_DIR%`" --config Release --target gloaming_jolt -j 8",
        "exit /b %errorlevel%"
    )
    Set-Content -LiteralPath $bat -Value $lines -Encoding ASCII
    Write-Output "Building gloaming_jolt.dll with MSVC + Ninja ..."
    & cmd.exe /c $bat
    if ($LASTEXITCODE -ne 0) { throw "MSVC build of gloaming_jolt failed with exit code $LASTEXITCODE." }
} else {
    $generator = if ($ninja) { "Ninja" } else { "Unix Makefiles" }
    Write-Output "Building gloaming_jolt.dll with $generator (default compiler) ..."
    & $Cmake -S (Join-Path $repo "native/jolt") -B $buildDir -G $generator "-DCMAKE_BUILD_TYPE=Release" "-DJOLT_SOURCE_DIR=$joltSource"
    if ($LASTEXITCODE -ne 0) { throw "CMake configure failed with exit code $LASTEXITCODE." }
    & $Cmake --build $buildDir --config Release --target gloaming_jolt -j 8
    if ($LASTEXITCODE -ne 0) { throw "CMake build failed with exit code $LASTEXITCODE." }
}

$builtDll = Get-ChildItem -Path $buildDir -Recurse -File -Filter "*gloaming_jolt.dll" |
    Where-Object { $_.FullName -notmatch '[\\/]jolt[\\/]' } |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
if (-not $builtDll) { throw "Build finished but no gloaming_jolt.dll was produced under $buildDir." }
Copy-Item -LiteralPath $builtDll.FullName -Destination $dllPath -Force
$hash = (Get-FileHash -LiteralPath $dllPath -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Output "gloaming_jolt.dll -> $dllPath ($((Get-Item $dllPath).Length) bytes, sha256 $hash)"
