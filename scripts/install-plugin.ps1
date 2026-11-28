<#
.SYNOPSIS
    Installs the VideoWallpaper userplugin into a local Equicord source clone and rebuilds Equicord.

.PARAMETER EquicordDir
    Path to your local Equicord repository clone.

.PARAMETER SkipBuild
    Copy plugin files without running `pnpm build`.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$EquicordDir,

    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$srcPluginDir = Join-Path $repoRoot 'plugins\VideoWallpaper'

if (-not (Test-Path (Join-Path $EquicordDir 'package.json'))) {
    throw "Equicord directory does not look valid (package.json not found): $EquicordDir"
}

$destPluginDir = Join-Path $EquicordDir 'src\userplugins\VideoWallpaper'
New-Item -ItemType Directory -Force -Path $destPluginDir | Out-Null

Copy-Item -Force (Join-Path $srcPluginDir 'index.tsx') (Join-Path $destPluginDir 'index.tsx')
Copy-Item -Force (Join-Path $srcPluginDir 'native.ts') (Join-Path $destPluginDir 'native.ts')
Copy-Item -Force (Join-Path $srcPluginDir 'styles.css') (Join-Path $destPluginDir 'styles.css')

Write-Host "Installed VideoWallpaper to: $destPluginDir" -ForegroundColor Green

if (-not $SkipBuild) {
    $pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue
    if (-not $pnpmCmd) {
        throw 'pnpm was not found in PATH. Install pnpm or re-run with -SkipBuild and run `pnpm build` manually.'
    }

    Push-Location $EquicordDir
    try {
        & $pnpmCmd.Source build
        if ($LASTEXITCODE -ne 0) {
            throw "pnpm build failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }

    Write-Host 'Equicord build completed cleanly. Restart Discord / Equicord and enable VideoWallpaper in Plugins.' -ForegroundColor Cyan
}
