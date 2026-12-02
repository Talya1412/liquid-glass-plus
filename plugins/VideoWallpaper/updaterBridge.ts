/*
 * Equicord/Vencord UserPlugin: VideoWallpaper (Cross-OS Auto-Update & Version Switcher)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { spawn } from "node:child_process";
import { app, BrowserWindow } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setAudioSyncEnabled } from "./audioSidecar";
import {
    detectClientFlavor,
    detectModSourceDir,
    getClientThemesDirs,
    persistModSourceDir
} from "./clientPaths";
import type {
    UpdateCheckResult,
    UpdateInstallResult,
    UpdateReleaseEntry,
    UpdateReleasesListResult
} from "./nativeTypes";
import { extractZipFileToDir } from "./zipExtract";

const REPO_LATEST_RELEASE_API = "https://api.github.com/repos/Talya1412/liquid-glass-plus/releases/latest";
const REPO_RELEASES_API = "https://api.github.com/repos/Talya1412/liquid-glass-plus/releases?per_page=40";
const REPO_RELEASE_BY_TAG_API = "https://api.github.com/repos/Talya1412/liquid-glass-plus/releases/tags/";
const ALLOWED_RELEASE_HOSTS = new Set([
    "github.com",
    "api.github.com",
    "codeload.github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com"
]);
const DOWNLOAD_PROGRESS_CHANNEL = "video-wallpaper:download-progress";

let lastUpdateCheck: { at: number; key: string; result: UpdateCheckResult; } | null = null;
const updateCheckInFlight = new Map<string, Promise<UpdateCheckResult>>();
const updateCheckFailures = new Map<string, { at: number; result: UpdateCheckResult; }>();
let lastReleasesList: { at: number; result: UpdateReleasesListResult; } | null = null;
let releasesListInFlight: Promise<UpdateReleasesListResult> | null = null;
const UPDATE_CHECK_FAILURE_COOLDOWN_MS = 20_000;

function emitDownloadProgress(progress: {
    phase: "download" | "extract" | "rebuild";
    source: "updater";
    asset: string;
    receivedBytes?: number;
    totalBytes?: number;
    completed?: boolean;
}): void {
    try {
        for (const window of BrowserWindow.getAllWindows()) {
            if (!window.webContents.isDestroyed()) window.webContents.send(DOWNLOAD_PROGRESS_CHANNEL, progress);
        }
    } catch {
        // Progress reporting must not interrupt an update.
    }
}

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

function isDir(dirPath: string): boolean {
    try {
        return Boolean(dirPath) && fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory();
    } catch {
        return false;
    }
}

function isFile(filePath: string): boolean {
    try {
        return Boolean(filePath) && fs.existsSync(filePath) && fs.statSync(filePath).isFile();
    } catch {
        return false;
    }
}

export function detectEquicordSourceDir(overrideDir?: string): string | null {
    const found = detectModSourceDir(overrideDir);
    if (found) {
        persistModSourceDir(found);
        return found.dir;
    }
    return null;
}

function copyDirRecursive(srcDir: string, dstDir: string, preserveDirs: Set<string> = new Set()): void {
    fs.mkdirSync(dstDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        if (preserveDirs.has(entry.name)) continue;
        const srcPath = path.join(srcDir, entry.name);
        const dstPath = path.join(dstDir, entry.name);
        if (entry.isDirectory()) {
            copyDirRecursive(srcPath, dstPath);
        } else if (entry.isFile()) {
            fs.copyFileSync(srcPath, dstPath);
        }
    }
}

/**
 * Replace destination plugin folder atomically enough to prevent stale files
 * from remaining across upgrades or downgrades (e.g., v3.1.0 <-> v2.10.1),
 * while optionally keeping Cargo `target/` caches intact when upgrading in place.
 */
function replacePluginDirCleanly(srcPluginDir: string, destPluginDir: string, backupDir: string): void {
    if (isDir(destPluginDir)) {
        fs.rmSync(backupDir, { recursive: true, force: true });
        copyDirRecursive(destPluginDir, backupDir, new Set(["target", "node_modules"]));
        // Remove all existing source entries except heavy Cargo target caches (re-checked below).
        for (const entry of fs.readdirSync(destPluginDir, { withFileTypes: true })) {
            const p = path.join(destPluginDir, entry.name);
            if (entry.name === "rust-wasm" || entry.name === "rust-audio") {
                const targetCache = path.join(p, "target");
                if (isDir(targetCache)) {
                    for (const sub of fs.readdirSync(p, { withFileTypes: true })) {
                        if (sub.name !== "target") {
                            fs.rmSync(path.join(p, sub.name), { recursive: true, force: true });
                        }
                    }
                    continue;
                }
            }
            fs.rmSync(p, { recursive: true, force: true });
        }
    }

    try {
        copyDirRecursive(srcPluginDir, destPluginDir);
    } catch (err) {
        // Roll back cleanly if copying fails partway.
        if (isDir(backupDir)) {
            for (const entry of fs.readdirSync(destPluginDir, { withFileTypes: true })) {
                if (entry.name !== "rust-wasm" && entry.name !== "rust-audio") {
                    fs.rmSync(path.join(destPluginDir, entry.name), { recursive: true, force: true });
                }
            }
            copyDirRecursive(backupDir, destPluginDir);
        }
        throw err;
    }
}

function rollbackPluginDir(destPluginDir: string, backupDir: string): void {
    try {
        if (!isDir(backupDir)) return;
        for (const entry of fs.readdirSync(destPluginDir, { withFileTypes: true })) {
            if (entry.name !== "rust-wasm" && entry.name !== "rust-audio") {
                fs.rmSync(path.join(destPluginDir, entry.name), { recursive: true, force: true });
            }
        }
        copyDirRecursive(backupDir, destPluginDir);
    } catch {
        // Best-effort rollback.
    }
}

function getAugmentedEnv(): NodeJS.ProcessEnv {
    const sep = process.platform === "win32" ? ";" : ":";
    const extraDirs: string[] = [];
    const home = os.homedir();
    if (process.platform === "win32") {
        if (process.env.APPDATA) extraDirs.push(path.join(process.env.APPDATA, "npm"));
        if (process.env.LOCALAPPDATA) extraDirs.push(path.join(process.env.LOCALAPPDATA, "pnpm"));
        extraDirs.push(
            path.join(home, ".cargo", "bin"),
            path.join(home, "scoop", "shims"),
            "C:\\Program Files\\nodejs"
        );
    } else {
        extraDirs.push(
            path.join(home, ".cargo", "bin"),
            path.join(home, ".local", "share", "pnpm"),
            path.join(home, ".local", "bin"),
            "/opt/homebrew/bin",
            "/usr/local/bin"
        );
    }
    const existing = String(process.env.PATH || "");
    const nextPath = [...extraDirs.filter(d => d && !existing.includes(d)), existing].filter(Boolean).join(sep);
    return { ...process.env, PATH: nextPath };
}

function runCommandAsync(
    command: string,
    args: string[],
    cwd: string,
    timeoutMs = 180_000
): Promise<{ ok: boolean; code: number | null; output: string; }> {
    return new Promise(resolve => {
        let output = "";
        let settled = false;
        const finish = (ok: boolean, code: number | null) => {
            if (settled) return;
            settled = true;
            resolve({ ok, code, output });
        };

        const useShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(command);
        let child;
        try {
            child = spawn(command, args, {
                cwd,
                env: getAugmentedEnv(),
                windowsHide: true,
                shell: useShell,
                stdio: ["ignore", "pipe", "pipe"]
            });
        } catch (err) {
            finish(false, -1);
            output = String(err);
            return;
        }

        const timer = setTimeout(() => {
            try { child.kill(); } catch {}
            finish(false, -1);
        }, timeoutMs);

        const append = (chunk: Buffer) => {
            output += chunk.toString("utf8");
            if (output.length > 24_000) output = output.slice(-24_000);
        };
        child.stdout?.on("data", append);
        child.stderr?.on("data", append);
        child.on("error", err => {
            clearTimeout(timer);
            output += `\n${String(err)}`;
            finish(false, -1);
        });
        child.on("exit", code => {
            clearTimeout(timer);
            finish(code === 0, code);
        });
    });
}

async function rebuildModSource(modDir: string): Promise<{ ok: boolean; error?: string; }> {
    const buildMjs = path.join(modDir, "scripts", "build", "build.mjs");
    const env = getAugmentedEnv();
    const candidates: [string, string[]][] = process.platform === "win32"
        ? [
            ["pnpm.cmd", ["build"]],
            ["pnpm", ["build"]],
            ["node", ["--require=./scripts/suppressExperimentalWarnings.js", buildMjs]],
            ["node", [buildMjs]]
        ]
        : [
            ["pnpm", ["build"]],
            ["node", ["--require=./scripts/suppressExperimentalWarnings.js", buildMjs]],
            ["node", [buildMjs]]
        ];

    let lastOutput = "";
    for (const [cmd, args] of candidates) {
        if (args.includes(buildMjs) && !isFile(buildMjs)) continue;
        // Skip node direct suppressExperimentalWarnings if suppress file is absent
        if (args[0]?.includes("suppressExperimentalWarnings") && !isFile(path.join(modDir, "scripts", "suppressExperimentalWarnings.js"))) {
            continue;
        }
        const res = await runCommandAsync(cmd, args, modDir, 240_000);
        lastOutput = res.output;
        if (res.ok) return { ok: true };
        // If pnpm itself ran and failed with TypeScript/esbuild errors, fail immediately instead of retrying another runner
        if (cmd.startsWith("pnpm") && res.code !== null && res.code > 0 && res.output.trim().length > 0) {
            // Only fallback if pnpm failed because command wasn't found
            if (!/not recognized|command not found|enoent/i.test(res.output)) {
                return { ok: false, error: res.output.trim().slice(-600) };
            }
        }
    }
    void env;
    return {
        ok: false,
        error: lastOutput.trim().slice(-600) || "pnpm/node build failed."
    };
}

function getValidatedReleaseUrl(rawUrl: unknown): string | null {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
    try {
        const parsed = new URL(rawUrl.trim());
        if (parsed.protocol !== "https:") return null;
        if (!ALLOWED_RELEASE_HOSTS.has(parsed.hostname.toLowerCase())) return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 15000): Promise<{ ok: boolean; status: number; data?: any; error?: string; }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: {
                "Accept": "application/vnd.github+json",
                "User-Agent": "VideoWallpaper-Equicord-Updater/3.2.0"
            }
        });
        if (!res.ok) {
            return { ok: false, status: res.status, error: `GitHub API returned HTTP ${res.status}` };
        }
        const data = await res.json();
        return { ok: true, status: res.status, data };
    } catch (err) {
        return { ok: false, status: 0, error: String(err) };
    } finally {
        clearTimeout(timer);
    }
}

async function downloadFileWithTimeout(
    url: string,
    destPath: string,
    timeoutMs = 180_000,
    assetName = "update.zip",
    redirectDepth = 0
): Promise<void> {
    if (redirectDepth > 5) throw new Error("Too many HTTP redirects while downloading release archive");
    const safeUrl = getValidatedReleaseUrl(url);
    if (!safeUrl) throw new Error(`Refused untrusted release download host: ${url}`);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(safeUrl, {
            signal: controller.signal,
            redirect: "manual",
            headers: { "User-Agent": "VideoWallpaper-Equicord-Updater/3.2.0" }
        });
        if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get("location");
            if (!loc) throw new Error(`HTTP ${res.status} redirect missing Location header`);
            clearTimeout(timer);
            return await downloadFileWithTimeout(
                new URL(loc, safeUrl).toString(),
                destPath,
                timeoutMs,
                assetName,
                redirectDepth + 1
            );
        }
        if (!res.ok) throw new Error(`Download failed with HTTP ${res.status}`);
        if (!res.body) throw new Error("Download response had an empty body");

        const totalBytes = Number.parseInt(res.headers.get("content-length") || "0", 10) || undefined;
        let receivedBytes = 0;
        let lastEmitAt = 0;
        emitDownloadProgress({ phase: "download", source: "updater", asset: assetName, receivedBytes: 0, totalBytes });

        const meter = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
                receivedBytes += chunk.length;
                const now = Date.now();
                if (now - lastEmitAt >= 90) {
                    lastEmitAt = now;
                    emitDownloadProgress({ phase: "download", source: "updater", asset: assetName, receivedBytes, totalBytes });
                }
                callback(null, chunk);
            }
        });

        await pipeline(Readable.fromWeb(res.body as any), meter, fs.createWriteStream(destPath));
        emitDownloadProgress({
            phase: "download",
            source: "updater",
            asset: assetName,
            receivedBytes,
            totalBytes: totalBytes || receivedBytes,
            completed: true
        });
    } finally {
        clearTimeout(timer);
    }
}

function mapReleaseRecord(raw: any): UpdateReleaseEntry {
    const tag = String(raw?.tag_name || "");
    const version = tag.replace(/^v/i, "") || "0.0.0";
    const assets: any[] = Array.isArray(raw?.assets) ? raw.assets : [];
    const fullAsset = assets.find(a => /^LiquidGlass-Plus-v.*\.zip$/i.test(String(a?.name || "")))
        || assets.find(a => String(a?.name || "").toLowerCase().endsWith(".zip") && !/win64/i.test(String(a?.name || "")));
    const win64Asset = assets.find(a => /^VideoWallpaper-Win64-v.*\.zip$/i.test(String(a?.name || "")));
    return {
        tag,
        version,
        name: String(raw?.name || tag || version),
        publishedAt: String(raw?.published_at || ""),
        prerelease: Boolean(raw?.prerelease),
        releaseUrl: String(raw?.html_url || "https://github.com/Talya1412/liquid-glass-plus/releases"),
        releaseNotes: String(raw?.body || "").slice(0, 2000),
        fullZipUrl: fullAsset?.browser_download_url ? String(fullAsset.browser_download_url) : undefined,
        win64ZipUrl: win64Asset?.browser_download_url ? String(win64Asset.browser_download_url) : undefined,
        zipballUrl: raw?.zipball_url ? String(raw.zipball_url) : undefined
    };
}

export async function listVideoWallpaperReleases(force = false): Promise<UpdateReleasesListResult> {
    if (!force && lastReleasesList && (Date.now() - lastReleasesList.at) < 120_000) {
        return lastReleasesList.result;
    }
    if (releasesListInFlight) return releasesListInFlight;

    const pending = (async (): Promise<UpdateReleasesListResult> => {
        const res = await fetchJsonWithTimeout(REPO_RELEASES_API, 12000);
        if (!res.ok || !Array.isArray(res.data)) {
            return {
                ok: false,
                releases: lastReleasesList?.result.releases || [],
                error: res.error || "Failed to fetch releases list."
            };
        }
        const releases = res.data
            .filter(r => r && !r.draft && String(r.tag_name || "").trim())
            .map(mapReleaseRecord);
        const result: UpdateReleasesListResult = { ok: true, releases };
        lastReleasesList = { at: Date.now(), result };
        return result;
    })();

    releasesListInFlight = pending;
    try {
        return await pending;
    } finally {
        if (releasesListInFlight === pending) releasesListInFlight = null;
    }
}

export async function checkVideoWallpaperUpdate(
    currentVersion: string,
    overrideEquicordDir?: string,
    force = false
): Promise<UpdateCheckResult> {
    const cacheKey = `${currentVersion}|${overrideEquicordDir || ""}`;
    if (!force && lastUpdateCheck && lastUpdateCheck.key === cacheKey && (Date.now() - lastUpdateCheck.at) < 120_000) {
        return lastUpdateCheck.result;
    }
    if (!force) {
        const failed = updateCheckFailures.get(cacheKey);
        if (failed && (Date.now() - failed.at) < UPDATE_CHECK_FAILURE_COOLDOWN_MS) {
            return failed.result;
        }
    }
    const existing = updateCheckInFlight.get(cacheKey);
    if (existing) return existing;

    const modInfo = detectModSourceDir(overrideEquicordDir);
    if (modInfo) persistModSourceDir(modInfo);
    const themesDirs = getClientThemesDirs();
    const themeInstalled = themesDirs.some(dir => isFile(path.join(dir, "LiquidGlass-Plus.theme.css")));

    const pending = (async (): Promise<UpdateCheckResult> => {
        const res = await fetchJsonWithTimeout(REPO_LATEST_RELEASE_API, 12000);
        if (!res.ok || !res.data) {
            const failResult: UpdateCheckResult = {
                ok: false,
                currentVersion,
                latestVersion: currentVersion,
                hasUpdate: false,
                equicordDir: modInfo?.dir || null,
                sourceFlavor: modInfo?.flavor || null,
                clientFlavor: detectClientFlavor(),
                platform: process.platform,
                themeInstalled,
                error: res.error || "Could not check GitHub releases."
            };
            updateCheckFailures.set(cacheKey, { at: Date.now(), result: failResult });
            return failResult;
        }

        const mapped = mapReleaseRecord(res.data);
        const result: UpdateCheckResult = {
            ok: true,
            currentVersion,
            latestVersion: mapped.version,
            hasUpdate: compareSemver(mapped.version, currentVersion) > 0,
            releaseUrl: mapped.releaseUrl,
            releaseNotes: mapped.releaseNotes,
            publishedAt: mapped.publishedAt,
            fullZipUrl: mapped.fullZipUrl,
            win64ZipUrl: mapped.win64ZipUrl,
            equicordDir: modInfo?.dir || null,
            sourceFlavor: modInfo?.flavor || null,
            clientFlavor: detectClientFlavor(),
            platform: process.platform,
            themeInstalled
        };
        updateCheckFailures.delete(cacheKey);
        lastUpdateCheck = { at: Date.now(), key: cacheKey, result };
        return result;
    })();

    updateCheckInFlight.set(cacheKey, pending);
    try {
        return await pending;
    } finally {
        if (updateCheckInFlight.get(cacheKey) === pending) updateCheckInFlight.delete(cacheKey);
    }
}

function unwrapExtractRoot(extractDir: string): string {
    if (
        isDir(path.join(extractDir, "themes"))
        || isDir(path.join(extractDir, "plugins"))
        || isDir(path.join(extractDir, "VideoWallpaper"))
    ) {
        return extractDir;
    }
    // Check one level deep (GitHub zipball always wraps in <owner>-<repo>-<sha>/)
    try {
        const entries = fs.readdirSync(extractDir, { withFileTypes: true }).filter(d => d.isDirectory());
        if (entries.length === 1) {
            const sub = path.join(extractDir, entries[0].name);
            if (
                isDir(path.join(sub, "themes"))
                || isDir(path.join(sub, "plugins"))
                || isDir(path.join(sub, "VideoWallpaper"))
                || isFile(path.join(sub, "index.tsx"))
            ) {
                return sub;
            }
        }
    } catch {
        // ignore
    }
    return extractDir;
}

function scheduleRelaunchAndExit(delayMs = 900): boolean {
    try {
        if (process.platform === "win32") {
            const exePath = process.execPath;
            const pid = process.pid;
            const parentDir = path.dirname(exePath);
            const grandDir = path.dirname(parentDir);
            const updateExe = path.join(grandDir, "Update.exe");
            const appName = path.basename(grandDir);
            const launchCmd = (appName.toLowerCase().startsWith("discord") && isFile(updateExe))
                ? `& "${updateExe}" --processStart "${path.basename(exePath)}"`
                : `Start-Process -FilePath "${exePath}"`;
            const script = [
                `try { Wait-Process -Id ${pid} -Timeout 12 -ErrorAction SilentlyContinue } catch {}`,
                `Start-Sleep -Milliseconds 350`,
                launchCmd
            ].join("\r\n");
            const scriptPath = path.join(os.tmpdir(), `vw-relaunch-${Date.now()}.ps1`);
            fs.writeFileSync(scriptPath, script, "utf8");
            const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath], {
                detached: true,
                windowsHide: true,
                stdio: "ignore"
            });
            child.unref();
        } else {
            app.relaunch();
        }
        setTimeout(() => {
            try { app.quit(); } catch {}
        }, delayMs);
        return true;
    } catch {
        return false;
    }
}

export async function installVideoWallpaperUpdate(
    currentVersion: string,
    overrideEquicordDir?: string,
    targetTag?: string
): Promise<UpdateInstallResult> {
    let targetVersion = currentVersion;
    let downloadUrl = "";
    let zipballUrl = "";

    const cleanTag = String(targetTag || "").trim();
    if (cleanTag) {
        const tagRes = await fetchJsonWithTimeout(`${REPO_RELEASE_BY_TAG_API}${encodeURIComponent(cleanTag)}`, 12000);
        if (!tagRes.ok || !tagRes.data) {
            return { ok: false, error: tagRes.error || `Release tag "${cleanTag}" was not found.` };
        }
        const mapped = mapReleaseRecord(tagRes.data);
        targetVersion = mapped.version;
        downloadUrl = mapped.fullZipUrl || mapped.win64ZipUrl || "";
        zipballUrl = mapped.zipballUrl || "";
    } else {
        const check = await checkVideoWallpaperUpdate(currentVersion, overrideEquicordDir, true);
        if (!check.ok) {
            return { ok: false, error: check.error || "Update check failed." };
        }
        targetVersion = check.latestVersion;
        downloadUrl = check.fullZipUrl || check.win64ZipUrl || "";
        zipballUrl = `https://api.github.com/repos/Talya1412/liquid-glass-plus/zipball/v${encodeURIComponent(check.latestVersion.replace(/^v/i, ""))}`;
    }

    if (!downloadUrl && !zipballUrl) {
        return { ok: false, error: "Release package asset is missing in GitHub Release." };
    }

    const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "vw-update-"));
    const zipPath = path.join(stageDir, "release.zip");
    const extractDir = path.join(stageDir, "extracted");
    const backupDir = path.join(stageDir, "backup-plugin");
    const modInfo = detectModSourceDir(overrideEquicordDir);
    if (modInfo) persistModSourceDir(modInfo);

    try {
        const primaryUrl = downloadUrl || zipballUrl;
        const primaryAsset = primaryUrl.split("/").pop()?.split("?")[0] || `v${targetVersion}.zip`;
        try {
            await downloadFileWithTimeout(primaryUrl, zipPath, 180_000, primaryAsset);
        } catch (primaryErr) {
            if (zipballUrl && primaryUrl !== zipballUrl) {
                await downloadFileWithTimeout(zipballUrl, zipPath, 180_000, `v${targetVersion}-source.zip`);
            } else {
                throw primaryErr;
            }
        }

        emitDownloadProgress({ phase: "extract", source: "updater", asset: `v${targetVersion}` });
        extractZipFileToDir(zipPath, extractDir);
        const rootDir = unwrapExtractRoot(extractDir);

        // 1. Update Theme files across all detected Discord mod themes folders (works on all OSes & clients).
        let updatedTheme = false;
        const srcThemesDir = path.join(rootDir, "themes");
        const srcTheme = isFile(path.join(srcThemesDir, "LiquidGlass-Plus.theme.css"))
            ? path.join(srcThemesDir, "LiquidGlass-Plus.theme.css")
            : (isFile(path.join(rootDir, "LiquidGlass-Plus.theme.css")) ? path.join(rootDir, "LiquidGlass-Plus.theme.css") : "");

        if (srcTheme) {
            for (const destThemesDir of getClientThemesDirs()) {
                try {
                    fs.mkdirSync(destThemesDir, { recursive: true });
                    fs.copyFileSync(srcTheme, path.join(destThemesDir, "LiquidGlass-Plus.theme.css"));
                    const srcQuick = path.join(path.dirname(srcTheme), "QuickCSS-Snippet.css");
                    if (isFile(srcQuick)) {
                        fs.copyFileSync(srcQuick, path.join(destThemesDir, "QuickCSS-Snippet.css"));
                    }
                    updatedTheme = true;
                } catch {
                    // ignore inaccessible secondary client folder
                }
            }
        }

        // 2. Locate plugin files inside extracted release archive.
        const pluginSrc = isDir(path.join(rootDir, "plugins", "VideoWallpaper"))
            ? path.join(rootDir, "plugins", "VideoWallpaper")
            : (isDir(path.join(rootDir, "VideoWallpaper"))
                ? path.join(rootDir, "VideoWallpaper")
                : (isFile(path.join(rootDir, "index.tsx")) ? rootDir : ""));

        // Stop running audio sidecar cleanly before swapping files or exe.
        let updatedSidecar = false;
        if (pluginSrc) {
            setAudioSyncEnabled(false);
            await new Promise(resolve => setTimeout(resolve, 180));
        }

        // Check prebuilt sidecar inside archive if present.
        if (process.platform === "win32") {
            const winSidecarCandidates = [
                path.join(rootDir, "bin", "vw-audio-sidecar.exe"),
                path.join(pluginSrc || rootDir, "rust-audio", "target", "release", "vw-audio-sidecar.exe"),
                path.join(pluginSrc || rootDir, "rust-audio", "target", "x86_64-pc-windows-gnu", "release", "vw-audio-sidecar.exe")
            ];
            const foundExe = winSidecarCandidates.find(isFile);
            if (foundExe && modInfo?.dir) {
                const destTargetExe = path.join(modInfo.dir, "src", "userplugins", "VideoWallpaper", "rust-audio", "target", "release", "vw-audio-sidecar.exe");
                fs.mkdirSync(path.dirname(destTargetExe), { recursive: true });
                fs.copyFileSync(foundExe, destTargetExe);
                updatedSidecar = true;
            }
        }

        // 3. Cleanly swap plugin source into Equicord/Vencord/Vesktop userplugins & run verified build BEFORE restart.
        if (modInfo?.dir && pluginSrc) {
            const destPlugin = path.join(modInfo.dir, "src", "userplugins", "VideoWallpaper");
            emitDownloadProgress({ phase: "rebuild", source: "updater", asset: `${modInfo.flavor} build` });
            replacePluginDirCleanly(pluginSrc, destPlugin, backupDir);

            // Re-copy prebuilt sidecar if release also shipped updated binary.
            const buildRes = await rebuildModSource(modInfo.dir);
            if (!buildRes.ok) {
                rollbackPluginDir(destPlugin, backupDir);
                // Re-run build once more so restored version compiles cleanly if needed.
                await rebuildModSource(modInfo.dir);
                return {
                    ok: false,
                    targetVersion,
                    sourceFlavor: modInfo.flavor,
                    error: `Version v${targetVersion} failed to build and was safely rolled back: ${buildRes.error || "Unknown error"}`
                };
            }

            const restartingDiscord = scheduleRelaunchAndExit(950);
            try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
            return {
                ok: true,
                targetVersion,
                updatedTheme,
                updatedSidecar,
                rebuildingEquicord: true,
                restartingDiscord,
                sourceFlavor: modInfo.flavor,
                clientFlavor: detectClientFlavor(),
                message: `Switched to v${targetVersion} & rebuilt ${modInfo.flavor}. Restarting Discord...`
            };
        }

        try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
        return {
            ok: updatedTheme,
            targetVersion,
            updatedTheme,
            updatedSidecar,
            rebuildingEquicord: false,
            restartingDiscord: false,
            clientFlavor: detectClientFlavor(),
            message: updatedTheme
                ? `Synced v${targetVersion} themes. To rebuild plugin code automatically, set your Equicord/Vencord source directory.`
                : "Downloaded release, but no client theme directory or mod source directory was found."
        };
    } catch (err) {
        try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
        return {
            ok: false,
            error: String(err)
        };
    }
}
