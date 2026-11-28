<#
.SYNOPSIS
    Installs Apple SF Pro & SF Mono (.otf) fonts per-user on Windows (no Administrator privileges required).

.DESCRIPTION
    Downloads the SF Pro and SF Mono font files from the pinned bradleyhodges/SFWindows commit,
    places them in %LOCALAPPDATA%\Microsoft\Windows\Fonts, and registers each font in
    HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts.
#>
[CmdletBinding()]
param(
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

$commitSha = '53cbc77150baa6222342aca231e4f55137b948af'
$treeApi   = "https://api.github.com/repos/bradleyhodges/SFWindows/git/trees/${commitSha}?recursive=1"
$rawBase   = "https://raw.githubusercontent.com/bradleyhodges/SFWindows/$commitSha"

$fontDir = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Fonts'
$regPath = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts'

New-Item -ItemType Directory -Force -Path $fontDir | Out-Null
if (-not (Test-Path $regPath)) {
    New-Item -Path $regPath -Force | Out-Null
}

Write-Host "Fetching font manifest from SFWindows ($($commitSha.Substring(0, 7)))..." -ForegroundColor Cyan
$tree = Invoke-RestMethod -Uri $treeApi -Headers @{ 'User-Agent' = 'dapple-liquid-glass-plus' }
$otfEntries = $tree.tree | Where-Object { $_.type -eq 'blob' -and $_.path -match '\.otf$' }

if (-not $otfEntries -or $otfEntries.Count -eq 0) {
    throw 'No .otf font files were returned by the SFWindows manifest.'
}

$installed = 0
$skipped = 0

foreach ($entry in $otfEntries) {
    $fileName = [System.IO.Path]::GetFileName($entry.path)
    $destPath = Join-Path $fontDir $fileName
    $escapedPath = ($entry.path -split '/' | ForEach-Object { [System.Uri]::EscapeDataString($_) }) -join '/'
    $url = "$rawBase/$escapedPath"

    if ((Test-Path $destPath) -and -not $Force) {
        $skipped++
    } else {
        Write-Host "  Downloading $fileName..." -ForegroundColor DarkGray
        Invoke-WebRequest -Uri $url -OutFile $destPath -UseBasicParsing
        $installed++
    }

    $regName = "$([System.IO.Path]::GetFileNameWithoutExtension($fileName)) (OpenType)"
    Set-ItemProperty -Path $regPath -Name $regName -Value $destPath -Type String
}

Write-Host ""
Write-Host "Done! Newly downloaded: $installed | Already present: $skipped | Total registered: $($otfEntries.Count)" -ForegroundColor Green
Write-Host 'Restart Discord / Equicord to pick up SF Pro & SF Mono typography.' -ForegroundColor Yellow
