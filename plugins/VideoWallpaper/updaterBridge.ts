/*
 * Equicord UserPlugin: VideoWallpaper (GitHub Releases Auto-Update Bridge)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { setAudioSyncEnabled } from "./audioSidecar";
import type { UpdateCheckResult, UpdateInstallResult } from "./nativeTypes";

const execFileAsync = promisify(execFile);

const REPO_LATEST_RELEASE_API = "https://api.github.com/repos/Talya1412/liquid-glass-plus/releases/latest";
const ALLOWED_RELEASE_HOSTS = new Set(["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"]);

let lastUpdateCheck: { at: number; result: UpdateCheckResult; } | null = null;

function parseSemver(v: string): [number, number, number] {
    const clean = v.trim().replace(/^v/i, "").split("-")[0];
    const parts = clean.split(".").map(x => Number.parseInt(x, 10) || 0);
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function compareSemver(a: string, b: string): number {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
}

function isAllowedDownloadUrl(rawUrl?: string): boolean {
    if (!rawUrl) return false;
    try {
        const u = new URL(rawUrl);
        return u.protocol === "https:" && ALLOWED_RELEASE_HOSTS.has(u.hostname.toLowerCase());
    } catch {
        return false;
    }
}

export function getEquicordMarkerFile(): string {
    const appData = process.env.APPDATA || process.env.HOME || os.homedir();
    return path.join(appData, "Equicord", "VideoWallpaper", "equicord-dir.txt");
}

function isValidEquicordDir(dirPath?: string): boolean {
    if (!dirPath) return false;
    try {
        const resolved = path.resolve(dirPath);
        return fs.existsSync(path.join(resolved, "package.json"))
            && fs.existsSync(path.join(resolved, "scripts", "build", "build.mjs"));
    } catch {
        return false;
    }
}

export function detectEquicordSourceDir(explicitDir?: string): string | null {
    const candidates: string[] = [];
    if (explicitDir && explicitDir.trim()) candidates.push(explicitDir.trim());

    const marker = getEquicordMarkerFile();
    if (fs.existsSync(marker)) {
        try {
            const saved = fs.readFileSync(marker, "utf8").trim();
            if (saved) candidates.push(saved);
        } catch {}
    }

    const home = os.homedir();
    candidates.push(
        path.join(home, "OneDrive", "Documents", "Default Project", "Equicord"),
        path.join(home, "Documents", "Equicord"),
        path.join(home, "Equicord"),
        "C:\\Equicord"
    );

    for (const c of candidates) {
        if (isValidEquicordDir(c)) return path.resolve(c);
    }
    return null;
}

export async function checkLatestRelease(
    currentVersion: string,
    explicitEquicordDir?: string,
    force = false
): Promise<UpdateCheckResult> {
    if (!force && lastUpdateCheck && Date.now() - lastUpdateCheck.at < 300_000) {
        return {
            ...lastUpdateCheck.result,
            equicordDir: detectEquicordSourceDir(explicitEquicordDir)
        };
    }

    const equicordDir = detectEquicordSourceDir(explicitEquicordDir);
    const themePath = path.join(process.env.APPDATA || os.homedir(), "Equicord", "themes", "LiquidGlass-Plus.theme.css");
    const themeInstalled = fs.existsSync(themePath);

    try {
        const res = await fetch(REPO_LATEST_RELEASE_API, {
            headers: {
                "User-Agent": "VideoWallpaper-Updater",
                "Accept": "application/vnd.github+json"
            },
            signal: AbortSignal.timeout(10_000)
        });
        if (!res.ok) {
            throw new Error(`GitHub API HTTP ${res.status}`);
        }
        const rel = await res.json() as any;
        const tag = String(rel?.tag_name || "").trim();
        const latestVersion = tag.replace(/^v/i, "");
        if (!latestVersion) throw new Error("Release tag missing");

        const assets: any[] = Array.isArray(rel?.assets) ? rel.assets : [];
        const fullAsset = assets.find(a => /^LiquidGlass-Plus-v.*\.zip$/i.test(String(a?.name || "")));
        const winAsset = assets.find(a => /^VideoWallpaper-Win64-v.*\.zip$/i.test(String(a?.name || "")));

        const result: UpdateCheckResult = {
            ok: true,
            currentVersion: currentVersion.replace(/^v/i, ""),
            latestVersion,
            hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
            releaseUrl: String(rel?.html_url || "https://github.com/Talya1412/liquid-glass-plus/releases/latest"),
            releaseNotes: String(rel?.body || "").slice(0, 1200),
            publishedAt: String(rel?.published_at || ""),
            fullZipUrl: isAllowedDownloadUrl(fullAsset?.browser_download_url) ? fullAsset.browser_download_url : undefined,
            win64ZipUrl: isAllowedDownloadUrl(winAsset?.browser_download_url) ? winAsset.browser_download_url : undefined,
            equicordDir,
            themeInstalled
        };
        lastUpdateCheck = { at: Date.now(), result };
        return result;
    } catch (err) {
        return {
            ok: false,
            currentVersion: currentVersion.replace(/^v/i, ""),
            latestVersion: currentVersion.replace(/^v/i, ""),
            hasUpdate: false,
            equicordDir,
            themeInstalled,
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

async function downloadZipToPath(url: string, outPath: string): Promise<void> {
    if (!isAllowedDownloadUrl(url)) throw new Error("Untrusted release download URL.");
    const res = await fetch(url, {
        headers: { "User-Agent": "VideoWallpaper-Updater" },
        signal: AbortSignal.timeout(90_000)
    });
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
        throw new Error("Downloaded release archive is invalid.");
    }
    fs.writeFileSync(outPath, buf);
}

function copyDirRecursive(srcDir: string, dstDir: string) {
    fs.mkdirSync(dstDir, { recursive: true });
    for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
        const src = path.join(srcDir, ent.name);
        const dst = path.join(dstDir, ent.name);
        if (ent.isDirectory()) {
            if (ent.name === "target") continue;
            copyDirRecursive(src, dst);
        } else if (ent.isFile()) {
            fs.copyFileSync(src, dst);
        }
    }
}

export async function installReleaseUpdate(
    currentVersion: string,
    explicitEquicordDir?: string
): Promise<UpdateInstallResult> {
    try {
        const check = await checkLatestRelease(currentVersion, explicitEquicordDir, true);
        if (!check.ok) {
            return { ok: false, error: check.error || "Failed to check release metadata." };
        }
        const zipUrl = check.fullZipUrl || check.win64ZipUrl;
        if (!zipUrl) {
            return { ok: false, error: "No compatible ZIP asset found on GitHub Release." };
        }

        const stageDir = path.join(os.tmpdir(), `vw-autoupdate-${Date.now()}`);
        const zipPath = path.join(stageDir, "release.zip");
        const extractDir = path.join(stageDir, "extracted");
        fs.mkdirSync(extractDir, { recursive: true });

        await downloadZipToPath(zipUrl, zipPath);
        await execFileAsync(
            "powershell.exe",
            [
                "-NoProfile",
                "-Command",
                `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`
            ],
            { windowsHide: true, timeout: 60_000 }
        );

        let updatedTheme = false;
        let updatedSidecar = false;
        const appData = process.env.APPDATA || os.homedir();

        // 1. Update Theme in AppData\Equicord\themes and Liquid Glass+ QuickCSS if present
        const srcTheme = path.join(extractDir, "themes", "LiquidGlass-Plus.theme.css");
        const dstThemeDir = path.join(appData, "Equicord", "themes");
        const dstTheme = path.join(dstThemeDir, "LiquidGlass-Plus.theme.css");
        if (fs.existsSync(srcTheme) && fs.existsSync(dstTheme)) {
            fs.copyFileSync(srcTheme, dstTheme);
            updatedTheme = true;
        }
        const srcQuick = path.join(extractDir, "themes", "QuickCSS-Snippet.css");
        const dstQuick = path.join(appData, "Equicord", "settings", "quickCss.css");
        if (fs.existsSync(srcQuick) && fs.existsSync(dstQuick)) {
            try {
                const head = fs.readFileSync(dstQuick, "utf8").slice(0, 600);
                if (/@name\s+Liquid Glass\+/.test(head)) {
                    fs.copyFileSync(srcQuick, dstQuick);
                    updatedTheme = true;
                }
            } catch {}
        }

        // 2. Update WASAPI sidecar binary if Win64 zip provided or extract includes binary
        let sidecarSrc = path.join(extractDir, "VideoWallpaper", "vw-audio-sidecar.exe");
        if (!fs.existsSync(sidecarSrc) && check.win64ZipUrl && check.win64ZipUrl !== zipUrl) {
            const winZipPath = path.join(stageDir, "win64.zip");
            const winExtract = path.join(stageDir, "win64");
            fs.mkdirSync(winExtract, { recursive: true });
            await downloadZipToPath(check.win64ZipUrl, winZipPath);
            await execFileAsync(
                "powershell.exe",
                [
                    "-NoProfile",
                    "-Command",
                    `Expand-Archive -LiteralPath '${winZipPath.replace(/'/g, "''")}' -DestinationPath '${winExtract.replace(/'/g, "''")}' -Force`
                ],
                { windowsHide: true, timeout: 60_000 }
            );
            sidecarSrc = path.join(winExtract, "VideoWallpaper", "vw-audio-sidecar.exe");
        }
        if (fs.existsSync(sidecarSrc)) {
            await setAudioSyncEnabled(false);
            const binDir = path.join(appData, "Equicord", "bin");
            fs.mkdirSync(binDir, { recursive: true });
            try {
                fs.copyFileSync(sidecarSrc, path.join(binDir, "vw-audio-sidecar.exe"));
                updatedSidecar = true;
            } catch {
                // sidecar will be replaced or kept cleanly
            }
        }

        // 3. Locate updated plugin source folder inside extracted release archive
        const pluginSrc = fs.existsSync(path.join(extractDir, "plugins", "VideoWallpaper"))
            ? path.join(extractDir, "plugins", "VideoWallpaper")
            : path.join(extractDir, "VideoWallpaper");

        const equicordDir = detectEquicordSourceDir(explicitEquicordDir);
        if (equicordDir && fs.existsSync(pluginSrc)) {
            const destPlugin = path.join(equicordDir, "src", "userplugins", "VideoWallpaper");
            copyDirRecursive(pluginSrc, destPlugin);
            try {
                fs.mkdirSync(path.dirname(getEquicordMarkerFile()), { recursive: true });
                fs.writeFileSync(getEquicordMarkerFile(), equicordDir, "utf8");
            } catch {}

            const runnerPath = path.join(stageDir, "apply-update.ps1");
            const cargoBin = path.join(os.homedir(), ".cargo", "bin").replace(/'/g, "''");
            const eqEsc = equicordDir.replace(/'/g, "''");
            const stageEsc = stageDir.replace(/'/g, "''");
            const scriptLines = [
                "$ErrorActionPreference = 'Continue'",
                `if (Test-Path '${cargoBin}') { $env:PATH = '${cargoBin};' + $env:PATH }`,
                `Push-Location '${eqEsc}'`,
                "& pnpm --config.verify-deps-before-run=false build",
                "$buildCode = $LASTEXITCODE",
                "Pop-Location",
                "if ($buildCode -eq 0) {",
                "  $targets = @('Discord', 'DiscordPTB', 'DiscordCanary', 'Equibop')",
                "  $relaunch = @()",
                "  foreach ($name in $targets) {",
                "    $procs = Get-Process -Name $name -ErrorAction SilentlyContinue",
                "    if ($procs) {",
                "      $p = $procs | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path",
                "      $relaunch += [PSCustomObject]@{ Name = $name; Path = $p }",
                "      $procs | Stop-Process -Force -ErrorAction SilentlyContinue",
                "    }",
                "  }",
                "  Start-Sleep -Milliseconds 1000",
                "  foreach ($item in $relaunch) {",
                "    if ($item.Name -like 'Discord*') {",
                "      $u = Join-Path (Join-Path $env:LOCALAPPDATA $item.Name) 'Update.exe'",
                "      if (Test-Path $u) { Start-Process -FilePath $u -ArgumentList @('--processStart', ($item.Name + '.exe')); continue }",
                "    }",
                "    if ($item.Path -and (Test-Path $item.Path)) { Start-Process -FilePath $item.Path }",
                "  }",
                "}",
                `Remove-Item -Recurse -Force -ErrorAction SilentlyContinue '${stageEsc}'`
            ].join("\r\n");

            fs.writeFileSync(runnerPath, scriptLines, "utf8");
            const child = spawn(
                "powershell.exe",
                ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", runnerPath],
                { detached: true, stdio: "ignore", windowsHide: true }
            );
            child.unref();

            return {
                ok: true,
                updatedTheme,
                updatedSidecar,
                rebuildingEquicord: true,
                restartingDiscord: true,
                message: `Downloading & building v${check.latestVersion}... Discord will restart automatically.`
            };
        }

        // No local Equicord repo clone detected (standalone user): clean stage + open release page if needed
        try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
        if (check.releaseUrl) {
            const { shell } = await import("electron");
            await shell.openExternal(check.releaseUrl);
        }
        return {
            ok: true,
            updatedTheme,
            updatedSidecar,
            rebuildingEquicord: false,
            restartingDiscord: false,
            message: `Updated Theme/Sidecar for v${check.latestVersion}. Set Equicord Folder in Settings to enable auto-rebuild.`
        };
    } catch (err) {
        return {
            ok: false,
            error: err instanceof Error ? err.message : String(err)
        };
    }
}
