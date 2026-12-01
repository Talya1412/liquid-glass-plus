<#
.SYNOPSIS
    Installs the VideoWallpaper userplugin into a local Equicord source clone and rebuilds Equicord.

.PARAMETER EquicordDir
    Path to your local Equicord repository clone.

.PARAMETER SkipBuild
    Copy plugin files without running `pnpm build`.

.PARAMETER SkipRestart
    Skip automatically restarting Discord / Equicord after `pnpm build`.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$EquicordDir,

    [switch]$SkipBuild,

    [switch]$SkipRestart
)

$ErrorActionPreference = 'Stop'

$rustupCargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if ((Test-Path $rustupCargoBin) -and -not ($env:PATH -split ';' | Where-Object { $_ -eq $rustupCargoBin })) {
    $env:PATH = "$rustupCargoBin;$env:PATH"
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$srcPluginDir = Join-Path $repoRoot 'plugins\VideoWallpaper'

if (-not (Test-Path (Join-Path $EquicordDir 'package.json'))) {
    throw "Equicord directory does not look valid (package.json not found): $EquicordDir"
}

$destPluginDir = Join-Path $EquicordDir 'src\userplugins\VideoWallpaper'
New-Item -ItemType Directory -Force -Path $destPluginDir | Out-Null

$markerDir = Join-Path $env:APPDATA 'Equicord\VideoWallpaper'
New-Item -ItemType Directory -Force -Path $markerDir | Out-Null
Set-Content -Path (Join-Path $markerDir 'equicord-dir.txt') -Value (Resolve-Path $EquicordDir).Path -Encoding UTF8

# Sync LiquidGlass-Plus theme / QuickCSS when already installed on user's machine
$srcTheme = Join-Path $repoRoot 'themes\LiquidGlass-Plus.theme.css'
$dstTheme = Join-Path $env:APPDATA 'Equicord\themes\LiquidGlass-Plus.theme.css'
if ((Test-Path $srcTheme) -and (Test-Path $dstTheme)) {
    Copy-Item -Force $srcTheme $dstTheme
    Write-Host "Updated installed theme: $dstTheme"
}
$srcQuick = Join-Path $repoRoot 'themes\QuickCSS-Snippet.css'
$dstQuick = Join-Path $env:APPDATA 'Equicord\settings\quickCss.css'
if ((Test-Path $srcQuick) -and (Test-Path $dstQuick)) {
    $qHead = (Get-Content -Path $dstQuick -TotalCount 10 -ErrorAction SilentlyContinue) -join "`n"
    if ($qHead -match '@name\s+Liquid Glass\+') {
        Copy-Item -Force $srcQuick $dstQuick
        Write-Host "Updated Liquid Glass+ QuickCSS: $dstQuick"
    }
}

Get-ChildItem -File $srcPluginDir | ForEach-Object {
    Copy-Item -Force $_.FullName (Join-Path $destPluginDir $_.Name)
}

foreach ($sub in @('rust-wasm', 'rust-audio')) {
    $subSrc = Join-Path $srcPluginDir $sub
    if (Test-Path $subSrc) {
        $subDest = Join-Path $destPluginDir $sub
        New-Item -ItemType Directory -Force -Path $subDest | Out-Null
        Get-ChildItem -File $subSrc | ForEach-Object { Copy-Item -Force $_.FullName (Join-Path $subDest $_.Name) }
        $srcCode = Join-Path $subSrc 'src'
        if (Test-Path $srcCode) {
            $srcCodeDest = Join-Path $subDest 'src'
            New-Item -ItemType Directory -Force -Path $srcCodeDest | Out-Null
            Get-ChildItem -File $srcCode | ForEach-Object { Copy-Item -Force $_.FullName (Join-Path $srcCodeDest $_.Name) }
        }
    }
}

Write-Host "Installed VideoWallpaper to: $destPluginDir" -ForegroundColor Green

$cargoDir = Join-Path $env:USERPROFILE '.cargo\bin'
$wingetPkgDir = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
$extraPaths = @()
if (Test-Path $cargoDir) { $extraPaths += $cargoDir }
if (Test-Path $wingetPkgDir) {
    Get-ChildItem -Directory $wingetPkgDir -Filter 'BrechtSanders.WinLibs*' -ErrorAction SilentlyContinue | ForEach-Object {
        $mg = Join-Path $_.FullName 'mingw64\bin'
        if (Test-Path $mg) { $extraPaths += $mg }
    }
}
if ($extraPaths.Count -gt 0) {
    $env:PATH = ($extraPaths -join ';') + ';' + $env:PATH
}

$cargoCmd = Get-Command cargo -ErrorAction SilentlyContinue
if ($cargoCmd -and $IsWindows -ne $false) {
    $wasmCrate = Join-Path $srcPluginDir 'rust-wasm'
    if (Test-Path (Join-Path $wasmCrate 'Cargo.toml')) {
        Write-Host 'Building Rust WASM texture & color analyzer...' -ForegroundColor DarkCyan
        Push-Location $wasmCrate
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            & $cargoCmd.Source build --target wasm32-unknown-unknown --release --quiet
            $builtWasm = Join-Path $wasmCrate 'target\wasm32-unknown-unknown\release\vw_tex_wasm.wasm'
            if ($LASTEXITCODE -eq 0 -and (Test-Path $builtWasm)) {
                Copy-Item -Force $builtWasm (Join-Path $srcPluginDir 'texDecoder.wasm')
                Copy-Item -Force $builtWasm (Join-Path $destPluginDir 'texDecoder.wasm')
                Write-Host "Built and deployed texDecoder.wasm" -ForegroundColor Green
            }
        } catch {
            Write-Host 'Skipping WASM build (wasm32-unknown-unknown target unavailable).' -ForegroundColor Yellow
        } finally {
            $ErrorActionPreference = $prevPref
            Pop-Location
        }
    }

    $audioCrate = Join-Path $destPluginDir 'rust-audio'
    if (Test-Path (Join-Path $audioCrate 'Cargo.toml')) {
        Write-Host 'Building optional Rust WASAPI audio sidecar...' -ForegroundColor DarkCyan
        Push-Location $audioCrate
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            & $cargoCmd.Source build --release --quiet
            $builtExe = Join-Path $audioCrate 'target\release\vw-audio-sidecar.exe'
            if ($LASTEXITCODE -eq 0 -and (Test-Path $builtExe)) {
                $binDir = Join-Path $env:APPDATA 'Equicord\bin'
                New-Item -ItemType Directory -Force -Path $binDir | Out-Null
                Copy-Item -Force $builtExe (Join-Path $binDir 'vw-audio-sidecar.exe')
                Write-Host "Installed WASAPI sidecar to: $binDir\vw-audio-sidecar.exe" -ForegroundColor Green
            }
        } catch {
            Write-Host 'Skipping WASAPI sidecar build (toolchain linker unavailable; simulated audio fallback stays active).' -ForegroundColor Yellow
        } finally {
            $ErrorActionPreference = $prevPref
            Pop-Location
        }
    }
}

if (-not $SkipBuild) {
    $pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue
    if (-not $pnpmCmd) {
        throw 'pnpm was not found in PATH. Install pnpm or re-run with -SkipBuild and run `pnpm build` manually.'
    }

    Push-Location $EquicordDir
    try {
        & $pnpmCmd.Source --config.verify-deps-before-run=false build
        if ($LASTEXITCODE -ne 0) {
            throw "pnpm build failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }

    Write-Host 'Equicord build completed cleanly.' -ForegroundColor Cyan

    if (-not $SkipRestart) {
        $targets = @('Discord', 'DiscordPTB', 'DiscordCanary', 'Equibop')
        $relaunchList = @()

        foreach ($procName in $targets) {
            $procs = Get-Process -Name $procName -ErrorAction SilentlyContinue
            if ($procs) {
                $exePath = $procs | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path
                $relaunchList += [PSCustomObject]@{ Name = $procName; Path = $exePath }
                $procs | Stop-Process -Force -ErrorAction SilentlyContinue
            }
        }

        if ($relaunchList.Count -gt 0) {
            Start-Sleep -Milliseconds 900
            $launched = @{}
            foreach ($item in $relaunchList) {
                if ($item.Name -like 'Discord*') {
                    $rootDir = Join-Path $env:LOCALAPPDATA $item.Name
                    $updateExe = Join-Path $rootDir 'Update.exe'
                    $exeArg = "$($item.Name).exe"
                    if ((Test-Path $updateExe) -and -not $launched.ContainsKey($exeArg)) {
                        Start-Process -FilePath $updateExe -ArgumentList @('--processStart', $exeArg)
                        $launched[$exeArg] = $true
                        Write-Host "Restarted $($item.Name) via Update.exe" -ForegroundColor Green
                    } elseif ($item.Path -and (Test-Path $item.Path) -and -not $launched.ContainsKey($item.Path)) {
                        Start-Process -FilePath $item.Path
                        $launched[$item.Path] = $true
                        Write-Host "Restarted $($item.Name)" -ForegroundColor Green
                    }
                } elseif ($item.Path -and (Test-Path $item.Path) -and -not $launched.ContainsKey($item.Path)) {
                    Start-Process -FilePath $item.Path
                    $launched[$item.Path] = $true
                    Write-Host "Restarted $($item.Name)" -ForegroundColor Green
                }
            }
        } else {
            $defaultUpdateExe = Join-Path $env:LOCALAPPDATA 'Discord\Update.exe'
            if (Test-Path $defaultUpdateExe) {
                Start-Process -FilePath $defaultUpdateExe -ArgumentList @('--processStart', 'Discord.exe')
                Write-Host 'Launched Discord.exe via Update.exe' -ForegroundColor Green
            } else {
                Write-Host 'Restart Discord / Equicord manually (no running client detected).' -ForegroundColor Yellow
            }
        }
    }
}
