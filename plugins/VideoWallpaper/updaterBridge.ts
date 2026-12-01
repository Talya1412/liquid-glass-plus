/*
 * Equicord UserPlugin: VideoWallpaper (GitHub Releases Auto-Update Bridge)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setAudioSyncEnabled } from "./audioSidecar";
import type { UpdateCheckResult, UpdateInstallResult } from "./nativeTypes";

const REPO_LATEST_RELEASE_API = "https://api.github.com/repos/Talya1412/liquid-glass-plus/releases/latest";
const ALLOWED_RELEASE_HOSTS = new Set(["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"]);

let lastUpdateCheck: { at: number; key: string; result: UpdateCheckResult; } | null = null;
const updateCheckInFlight = new Map<string, Promise<UpdateCheckResult>>();
const updateCheckFailures = new Map<string, { at: number; result: UpdateCheckResult; }>();
const UPDATE_CHECK_FAILURE_COOLDOWN_MS = 20_000;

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
    const key = `${currentVersion.trim().toLowerCase()}|${explicitEquicordDir ? path.resolve(explicitEquicordDir).toLowerCase() : ""}`;
    const now = Date.now();
    const withCurrentDir = (result: UpdateCheckResult) => ({
        ...result,
        equicordDir: detectEquicordSourceDir(explicitEquicordDir)
    });
    if (!force && lastUpdateCheck?.key === key && now - lastUpdateCheck.at < 300_000) {
        return withCurrentDir(lastUpdateCheck.result);
    }

    const pending = updateCheckInFlight.get(key);
    if (pending) return pending;

    const failed = updateCheckFailures.get(key);
    if (!force && failed && now - failed.at < UPDATE_CHECK_FAILURE_COOLDOWN_MS) {
        return withCurrentDir(failed.result);
    }
    if (failed) updateCheckFailures.delete(key);

    const job = fetchLatestRelease(currentVersion, explicitEquicordDir)
        .then(result => {
            if (result.ok) {
                lastUpdateCheck = { at: Date.now(), key, result };
                updateCheckFailures.delete(key);
            } else {
                updateCheckFailures.set(key, { at: Date.now(), result });
            }
            return result;
        })
        .finally(() => updateCheckInFlight.delete(key));
    updateCheckInFlight.set(key, job);
    return job;
}

async function fetchLatestRelease(
    currentVersion: string,
    explicitEquicordDir?: string
): Promise<UpdateCheckResult> {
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

        return {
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
    if (!res.body) throw new Error("Release archive response has no body.");

    try {
        await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(outPath));
        const stat = await fs.promises.stat(outPath);
        const handle = await fs.promises.open(outPath, "r");
        try {
            const head = Buffer.allocUnsafe(2);
            const { bytesRead } = await handle.read(head, 0, head.length, 0);
            if (stat.size < 1024 || bytesRead !== 2 || head[0] !== 0x50 || head[1] !== 0x4b) {
                throw new Error("Downloaded release archive is invalid.");
            }
        } finally {
            await handle.close();
        }
    } catch (err) {
        await fs.promises.unlink(outPath).catch(() => undefined);
        throw err;
    }
}

function createArchiveExtractor(): {
    extract(zipPath: string, destination: string): Promise<void>;
    close(): Promise<void>;
} {
    const script = [
        "$ErrorActionPreference = 'Stop'",
        "[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()",
        "while (($line = [Console]::In.ReadLine()) -ne $null) {",
        "  if ($line -eq 'quit') { break }",
        "  try {",
        "    $req = ConvertFrom-Json -InputObject $line",
        "    Expand-Archive -LiteralPath $req.zip -DestinationPath $req.destination -Force",
        "    [Console]::Out.WriteLine(\"$($req.id)|ok\")",
        "  } catch { [Console]::Out.WriteLine(\"$($req.id)|error\") }",
        "  [Console]::Out.Flush()",
        "}"
    ].join("\n");

    let proc: ChildProcess | null = null;
    let lineBuffer = "";
    let requestId = 0;
    let startup: Promise<void> | null = null;
    let startupResolve: (() => void) | null = null;
    let startupReject: ((error: Error) => void) | null = null;
    let startupTimer: ReturnType<typeof setTimeout> | null = null;
    let pending: { id: number; resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>; } | null = null;

    const fail = (error: Error, child?: ChildProcess) => {
        if (child && proc !== child) return;
        proc = null;
        lineBuffer = "";
        if (startupTimer) clearTimeout(startupTimer);
        startupTimer = null;
        const rejectStartup = startupReject;
        startup = null;
        startupResolve = null;
        startupReject = null;
        rejectStartup?.(error);
        if (pending) {
            clearTimeout(pending.timer);
            const request = pending;
            pending = null;
            request.reject(error);
        }
    };

    const ensureStarted = (): Promise<void> => {
        if (proc) return startup || Promise.resolve();
        const startPromise = new Promise<void>((resolve, reject) => {
            startupResolve = resolve;
            startupReject = reject;
        });
        startup = startPromise;
        try {
            const encoded = Buffer.from(script, "utf16le").toString("base64");
            const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
                windowsHide: true,
                stdio: ["pipe", "pipe", "ignore"]
            });
            proc = child;
            child.stdout?.setEncoding("utf8");
            child.stdout?.on("data", chunk => {
                if (proc !== child) return;
                lineBuffer += chunk;
                let nl: number;
                while ((nl = lineBuffer.indexOf("\n")) !== -1) {
                    const line = lineBuffer.slice(0, nl).trim();
                    lineBuffer = lineBuffer.slice(nl + 1);
                    if (line === "ready") {
                        if (startupTimer) clearTimeout(startupTimer);
                        startupTimer = null;
                        const resolve = startupResolve;
                        startup = null;
                        startupResolve = null;
                        startupReject = null;
                        resolve?.();
                        continue;
                    }
                    const split = line.indexOf("|");
                    const id = Number(line.slice(0, split));
                    if (!pending || id !== pending.id || split < 0) continue;
                    const request = pending;
                    pending = null;
                    clearTimeout(request.timer);
                    if (line.slice(split + 1) === "ok") request.resolve();
                    else request.reject(new Error("Archive extraction failed."));
                }
            });
            child.on("error", err => fail(err, child));
            child.on("exit", (code, signal) => {
                fail(new Error(`Archive extractor exited (${code ?? signal ?? "unknown"}).`), child);
            });
            startupTimer = setTimeout(() => {
                child.kill();
                fail(new Error("Archive extractor startup timed out."), child);
            }, 5000);
        } catch (err) {
            fail(err instanceof Error ? err : new Error(String(err)));
        }
        return startPromise;
    };

    return {
        async extract(zipPath, destination) {
            await ensureStarted();
            const child = proc;
            if (!child?.stdin) throw new Error("Archive extractor is unavailable.");
            const id = ++requestId;
            await new Promise<void>((resolve, reject) => {
                const timer = setTimeout(() => {
                    const error = new Error("Archive extraction timed out.");
                    child.kill();
                    fail(error, child);
                }, 60_000);
                pending = { id, resolve, reject, timer };
                try {
                    child.stdin!.write(`${JSON.stringify({ id, zip: zipPath, destination })}\n`);
                } catch (err) {
                    fail(err instanceof Error ? err : new Error(String(err)), child);
                }
            });
        },
        async close() {
            const child = proc;
            proc = null;
            if (!child) return;
            if (startupTimer) clearTimeout(startupTimer);
            startupTimer = null;
            if (pending) {
                clearTimeout(pending.timer);
                const request = pending;
                pending = null;
                request.reject(new Error("Archive extractor closed."));
            }
            await new Promise<void>(resolve => {
                const timer = setTimeout(() => {
                    child.kill();
                    resolve();
                }, 1000);
                child.once("exit", () => {
                    clearTimeout(timer);
                    resolve();
                });
                try {
                    child.stdin?.write("quit\n");
                    child.stdin?.end();
                } catch {
                    clearTimeout(timer);
                    child.kill();
                    resolve();
                }
            });
        }
    };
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
    let archiveExtractor: ReturnType<typeof createArchiveExtractor> | null = null;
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
        archiveExtractor = createArchiveExtractor();
        await archiveExtractor.extract(zipPath, extractDir);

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
            await archiveExtractor.extract(winZipPath, winExtract);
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
    } finally {
        await archiveExtractor?.close();
    }
}
