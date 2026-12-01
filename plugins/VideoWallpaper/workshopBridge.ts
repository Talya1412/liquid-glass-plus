/*
 * Equicord UserPlugin: VideoWallpaper (Steam Workshop Browse & Download Bridge)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { BrowserWindow, net } from "electron";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import type {
    SteamCmdStatusResult,
    SteamWorkshopBrowseResult,
    SteamWorkshopDownloadResult,
    SteamWorkshopItem,
    SteamWorkshopSort
} from "./nativeTypes";
import { discoverPaths, invalidateDiscoveryCache, registerExternalRoot } from "./weDiscovery";

const execFileAsync = promisify(execFile);

const WORKSHOP_DETAILS_URL = "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/";
const STEAMCMD_ZIP_URL = "https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip";
const WORKSHOP_APP_ID = "431960";
const INSTALLED_FOLDER_CACHE_TTL_MS = 5000;
const SEARCH_CACHE_TTL_MS = 30_000;
const WORKSHOP_STATS_CACHE_TTL_MS = 10_000;
const DOWNLOAD_PROGRESS_CHANNEL = "video-wallpaper:download-progress";
const installedFolderMapCache = new Map<string, { at: number; map: Map<string, string>; }>();
const installedFolderMapInFlight = new Map<string, Promise<Map<string, string>>>();
const workshopSearchCache = new Map<string, { at: number; result: SteamWorkshopBrowseResult; }>();
const workshopSearchInFlight = new Map<string, Promise<SteamWorkshopBrowseResult>>();
const workshopDownloadInFlight = new Map<string, Promise<SteamWorkshopDownloadResult>>();
let workshopCacheGeneration = 0;
let managedWorkshopStatsCache: { at: number; value: { workshopCount: number; workshopBytes: number; }; } | null = null;
let managedWorkshopStatsInFlight: Promise<{ workshopCount: number; workshopBytes: number; }> | null = null;

function emitDownloadProgress(progress: {
    phase: "download" | "extract";
    source: "workshop";
    itemId: string;
    receivedBytes?: number;
    totalBytes?: number;
    completed?: boolean;
}): void {
    try {
        for (const window of BrowserWindow.getAllWindows()) {
            if (!window.webContents.isDestroyed()) window.webContents.send(DOWNLOAD_PROGRESS_CHANNEL, progress);
        }
    } catch {
        // Progress reporting must not interrupt a download.
    }
}

export function getManagedWorkshopDir(): string {
    const appData = process.env.APPDATA || process.env.HOME || process.cwd();
    return path.join(appData, "Equicord", "VideoWallpaper", "workshop");
}

function installedFolderMapKey(projectDirs: string[]): string {
    return projectDirs.map(root => path.resolve(root).toLowerCase()).join("|");
}

async function findInstalledFolderMap(projectDirs: string[]): Promise<Map<string, string>> {
    const cacheKey = installedFolderMapKey(projectDirs);
    const cached = installedFolderMapCache.get(cacheKey);
    if (cached && Date.now() - cached.at < INSTALLED_FOLDER_CACHE_TTL_MS) {
        installedFolderMapCache.delete(cacheKey);
        installedFolderMapCache.set(cacheKey, cached);
        return cached.map;
    }
    const pending = installedFolderMapInFlight.get(cacheKey);
    if (pending) return pending;

    const generation = workshopCacheGeneration;
    const job = (async () => {
        const out = new Map<string, string>();
        for (const root of projectDirs) {
            if (!root) continue;
            try {
                const entries = await fs.promises.readdir(root, { withFileTypes: true });
                for (const ent of entries) {
                    if (!ent.isDirectory() || out.has(ent.name)) continue;
                    out.set(ent.name, path.join(root, ent.name));
                }
            } catch {
                // Skip missing or unreadable roots.
            }
        }
        if (generation === workshopCacheGeneration) {
            installedFolderMapCache.delete(cacheKey);
            installedFolderMapCache.set(cacheKey, { at: Date.now(), map: out });
            while (installedFolderMapCache.size > 24) {
                const oldest = installedFolderMapCache.keys().next();
                if (oldest.done) break;
                installedFolderMapCache.delete(oldest.value);
            }
        }
        return out;
    })().finally(() => {
        if (installedFolderMapInFlight.get(cacheKey) === job) installedFolderMapInFlight.delete(cacheKey);
    });
    installedFolderMapInFlight.set(cacheKey, job);
    return job;
}

function invalidateWorkshopCaches(): void {
    workshopCacheGeneration++;
    installedFolderMapCache.clear();
    installedFolderMapInFlight.clear();
    managedWorkshopStatsCache = null;
    managedWorkshopStatsInFlight = null;
    void getManagedWorkshopStatsAsync();
}

function refreshCachedSearchLocalStatus(result: SteamWorkshopBrowseResult, installedMap: Map<string, string>): SteamWorkshopBrowseResult {
    if (!result.ok) return result;
    return {
        ...result,
        items: result.items.map(item => {
            const localFolder = installedMap.get(item.id);
            return { ...item, isInstalled: Boolean(localFolder), localFolder };
        })
    };
}

async function getManagedWorkshopStatsAsyncInternal(): Promise<{ workshopCount: number; workshopBytes: number; }> {
    const now = Date.now();
    if (managedWorkshopStatsCache && now - managedWorkshopStatsCache.at < WORKSHOP_STATS_CACHE_TTL_MS) {
        return managedWorkshopStatsCache.value;
    }
    if (managedWorkshopStatsInFlight) return managedWorkshopStatsInFlight;
    const generation = workshopCacheGeneration;
    let job: Promise<{ workshopCount: number; workshopBytes: number; }>;
    job = (async () => {
        const root = getManagedWorkshopDir();
        let workshopCount = 0;
        let workshopBytes = 0;
        const dirs: string[] = [];
        try {
            const entries = await fs.promises.readdir(root, { withFileTypes: true });
            for (const entry of entries) {
                if (!entry.isDirectory()) continue;
                workshopCount++;
                dirs.push(path.join(root, entry.name));
            }
        } catch {
            const value = { workshopCount: 0, workshopBytes: 0 };
            if (generation === workshopCacheGeneration) managedWorkshopStatsCache = { at: Date.now(), value };
            return value;
        }

        while (dirs.length > 0) {
            const dir = dirs.pop()!;
            let entries: fs.Dirent[];
            try {
                entries = await fs.promises.readdir(dir, { withFileTypes: true });
            } catch {
                continue;
            }
            for (const entry of entries) {
                const fullPath = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    dirs.push(fullPath);
                } else if (entry.isFile()) {
                    try {
                        workshopBytes += (await fs.promises.stat(fullPath)).size;
                    } catch {
                        // Ignore files removed during the scan.
                    }
                }
            }
        }
        const value = { workshopCount, workshopBytes };
        if (generation === workshopCacheGeneration) managedWorkshopStatsCache = { at: Date.now(), value };
        return value;
    })().finally(() => {
        if (managedWorkshopStatsInFlight === job) managedWorkshopStatsInFlight = null;
        if (generation !== workshopCacheGeneration) void getManagedWorkshopStatsAsync();
    });
    managedWorkshopStatsInFlight = job;
    return job;
}

function collectSteamDownloadDirs(projectDirs: string[]): string[] {
    const dirs: string[] = [];
    for (const root of projectDirs) {
        if (!root) continue;
        // .../steamapps/workshop/content/431960 -> .../steamapps/workshop/downloads/431960
        const norm = path.resolve(root);
        const parts = norm.split(path.sep);
        const len = parts.length;
        if (len >= 2 && parts[len - 1] === WORKSHOP_APP_ID && parts[len - 2].toLowerCase() === "content") {
            const dl = path.join(parts.slice(0, len - 2).join(path.sep), "downloads", WORKSHOP_APP_ID);
            if (!dirs.includes(dl)) dirs.push(dl);
        }
    }
    return dirs;
}

async function pathExists(targetPath: string): Promise<boolean> {
    try {
        await fs.promises.access(targetPath);
        return true;
    } catch {
        return false;
    }
}

function inferWeTypeFromTags(tags: string[]): string {
    const lower = tags.map(t => t.toLowerCase());
    if (lower.includes("video")) return "video";
    if (lower.includes("web")) return "web";
    if (lower.includes("scene")) return "scene";
    if (lower.includes("application")) return "application";
    return "scene";
}

function parseIdFromQuery(raw: string): string | null {
    const trimmed = raw.trim();
    if (/^\d{4,16}$/.test(trimmed)) return trimmed;
    const urlMatch = trimmed.match(/(?:sharedfiles\/filedetails\/?\?[^\s]*\bid=|CommunityFilePage\/)(\d{4,16})/i);
    return urlMatch?.[1] || null;
}

async function workshopFetch(url: string, init?: RequestInit): Promise<Response> {
    if (typeof net?.fetch === "function") {
        try {
            return await net.fetch(url, init as any);
        } catch {
            // Fall through to global fetch if Electron session net stack rejects.
        }
    }
    return fetch(url, init);
}

async function fetchPublishedFileDetails(ids: string[]): Promise<any[]> {
    if (ids.length === 0) return [];
    const form = new URLSearchParams({ itemcount: String(ids.length) });
    ids.forEach((id, i) => form.set(`publishedfileids[${i}]`, id));
    const res = await workshopFetch(WORKSHOP_DETAILS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) throw new Error(`Steam API HTTP ${res.status}`);
    const json = await res.json() as any;
    return Array.isArray(json?.response?.publishedfiledetails) ? json.response.publishedfiledetails : [];
}

function mapDetailToWorkshopItem(detail: any, installedMap: Map<string, string>): SteamWorkshopItem | null {
    const id = String(detail?.publishedfileid || "").trim();
    if (!id || Number(detail?.result) !== 1) return null;
    const tags: string[] = Array.isArray(detail?.tags)
        ? detail.tags.map((x: any) => String(x?.tag || "").trim()).filter(Boolean)
        : [];
    const localFolder = installedMap.get(id);
    return {
        id,
        title: String(detail?.title || `Workshop #${id}`).trim(),
        previewUrl: String(detail?.preview_url || "").trim(),
        fileUrl: String(detail?.file_url || "").trim(),
        filename: String(detail?.filename || "").trim(),
        fileSize: Number(detail?.file_size) || 0,
        subscriptions: Number(detail?.subscriptions || detail?.lifetime_subscriptions) || 0,
        favorited: Number(detail?.favorited || detail?.lifetime_favorited) || 0,
        views: Number(detail?.views) || 0,
        timeUpdated: Number(detail?.time_updated) || 0,
        tags,
        weType: inferWeTypeFromTags(tags),
        hasDirectFileUrl: Boolean(detail?.file_url),
        isInstalled: Boolean(localFolder),
        localFolder
    };
}

export async function searchSteamWorkshopOnline(
    query = "",
    sort: SteamWorkshopSort = "trend",
    page = 1,
    customPath?: string,
    tag = ""
): Promise<SteamWorkshopBrowseResult> {
    const normalizedSort = (["trend", "toprated", "mostrecent", "totaluniquesubscribers"] as const).includes(sort)
        ? sort
        : "trend";
    const normalizedPage = Math.max(1, Math.min(200, Math.floor(Number(page) || 1)));
    const normalizedQuery = query.trim();
    const normalizedTag = tag.trim();
    const cacheKey = JSON.stringify([normalizedQuery.toLowerCase(), normalizedSort, normalizedPage, normalizedTag.toLowerCase()]);
    try {
        const discovered = await discoverPaths(customPath);
        const managedRoot = getManagedWorkshopDir();
        const searchRoots = [...(discovered?.projectDirs || [])];
        if (!searchRoots.includes(managedRoot)) searchRoots.push(managedRoot);
        const installedMap = await findInstalledFolderMap(searchRoots);

        let remoteResult: SteamWorkshopBrowseResult | null = null;
        const cached = workshopSearchCache.get(cacheKey);
        if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL_MS) {
            workshopSearchCache.delete(cacheKey);
            workshopSearchCache.set(cacheKey, cached);
            remoteResult = cached.result;
        }
        if (!remoteResult) {
            const pending = workshopSearchInFlight.get(cacheKey);
            if (pending) {
                remoteResult = await pending;
            } else {
                const job = fetchSteamWorkshopSearch(normalizedQuery, normalizedSort, normalizedPage, normalizedTag)
                    .then(result => {
                        if (result.ok) {
                            workshopSearchCache.delete(cacheKey);
                            workshopSearchCache.set(cacheKey, { at: Date.now(), result });
                            while (workshopSearchCache.size > 64) {
                                const oldest = workshopSearchCache.keys().next();
                                if (oldest.done) break;
                                workshopSearchCache.delete(oldest.value);
                            }
                        }
                        return result;
                    })
                    .finally(() => workshopSearchInFlight.delete(cacheKey));
                workshopSearchInFlight.set(cacheKey, job);
                remoteResult = await job;
            }
        }
        return refreshCachedSearchLocalStatus(remoteResult, installedMap);
    } catch (err) {
        return {
            ok: false,
            page: normalizedPage,
            items: [],
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

async function fetchSteamWorkshopSearch(
    query: string,
    sort: SteamWorkshopSort,
    page: number,
    tag: string
): Promise<SteamWorkshopBrowseResult> {
    try {
        const directId = parseIdFromQuery(query);
        let ids: string[] = [];
        if (directId) {
            ids = [directId];
        } else {
            const url = new URL("https://steamcommunity.com/workshop/browse/");
            url.searchParams.set("appid", WORKSHOP_APP_ID);
            url.searchParams.set("searchtext", query);
            url.searchParams.set("browsesort", sort);
            url.searchParams.set("actualsort", sort);
            url.searchParams.set("section", "readytouseitems");
            if (tag) url.searchParams.append("requiredtags[]", tag);
            url.searchParams.set("p", String(page));
            const res = await workshopFetch(url.toString(), {
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                    "Accept-Language": "en-US,en;q=0.9"
                },
                signal: AbortSignal.timeout(15_000)
            });
            if (!res.ok) throw new Error(`Steam Workshop HTTP ${res.status}`);
            const html = await res.text();
            const seen = new Set<string>();
            for (const match of html.matchAll(/sharedfiles\/filedetails\/\?id=(\d{4,16})/g)) {
                if (seen.has(match[1])) continue;
                seen.add(match[1]);
                ids.push(match[1]);
                if (ids.length >= 24) break;
            }
        }
        const details = await fetchPublishedFileDetails(ids);
        const items = details
            .map(detail => mapDetailToWorkshopItem(detail, new Map<string, string>()))
            .filter((item): item is SteamWorkshopItem => Boolean(item));
        return { ok: true, page, items };
    } catch (err) {
        return { ok: false, page, items: [], error: err instanceof Error ? err.message : String(err) };
    }
}

async function downloadDirectWorkshopAsset(
    detail: any,
    targetDir: string,
    itemId: string
): Promise<string> {
    const fileUrl = String(detail?.file_url || "").trim();
    if (!fileUrl) throw new Error("Missing direct file URL");

    await fs.promises.mkdir(targetDir, { recursive: true });
    const res = await workshopFetch(fileUrl, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    if (!res.body) throw new Error("Downloaded payload has no body.");

    const rawName = path.basename(String(detail?.filename || "").trim()) || "wallpaper.bin";
    const stagingId = randomBytes(8).toString("hex");
    const tempPath = path.join(targetDir, `_download-${stagingId}.part`);
    const zipPath = path.join(targetDir, `_download-${stagingId}.zip`);
    const headerLength = Number(res.headers.get("content-length"));
    const detailLength = Number(detail?.file_size);
    const totalBytes = Number.isFinite(headerLength) && headerLength > 0
        ? headerLength
        : Number.isFinite(detailLength) && detailLength > 0
            ? detailLength
            : undefined;
    let receivedBytes = 0;
    let lastProgressAt = 0;
    const progressStream = new Transform({
        transform(chunk, encoding, callback) {
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding as BufferEncoding);
            receivedBytes += bytes.length;
            const now = Date.now();
            if (now - lastProgressAt >= 250 || (totalBytes !== undefined && receivedBytes >= totalBytes)) {
                lastProgressAt = now;
                emitDownloadProgress({ phase: "download", source: "workshop", itemId, receivedBytes, totalBytes });
            }
            callback(null, chunk);
        }
    });
    emitDownloadProgress({ phase: "download", source: "workshop", itemId, receivedBytes: 0, totalBytes });
    try {
        await pipeline(Readable.fromWeb(res.body as any), progressStream, fs.createWriteStream(tempPath));
        emitDownloadProgress({ phase: "download", source: "workshop", itemId, receivedBytes, totalBytes, completed: true });
        const stat = await fs.promises.stat(tempPath);
        if (stat.size < 32) throw new Error("Downloaded payload is empty.");
        const head = Buffer.allocUnsafe(12);
        const handle = await fs.promises.open(tempPath, "r");
        let bytesRead = 0;
        try {
            bytesRead = (await handle.read(head, 0, head.length, 0)).bytesRead;
        } finally {
            await handle.close();
        }
        const isZip = bytesRead >= 2 && head[0] === 0x50 && head[1] === 0x4b;

        if (isZip || rawName.toLowerCase().endsWith(".zip")) {
            await fs.promises.rename(tempPath, zipPath);
            try {
                emitDownloadProgress({ phase: "extract", source: "workshop", itemId, completed: false });
                await execFileAsync(
                    "powershell.exe",
                    [
                        "-NoProfile",
                        "-Command",
                        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${targetDir.replace(/'/g, "''")}' -Force`
                    ],
                    { windowsHide: true, timeout: 60_000 }
                );
                emitDownloadProgress({ phase: "extract", source: "workshop", itemId, completed: true });
            } finally {
                await fs.promises.rm(zipPath, { force: true });
            }
        } else {
            const ext = path.extname(rawName).toLowerCase()
                || (bytesRead >= 12 && head.subarray(4, 12).toString("ascii").includes("ftyp") ? ".mp4" : ".pkg");
            const safeName = `media${ext}`;
            const mediaPath = path.join(targetDir, safeName);
            await fs.promises.rm(mediaPath, { force: true });
            await fs.promises.rename(tempPath, mediaPath);
            const projectJsonPath = path.join(targetDir, "project.json");
            let hasProjectJson = false;
            try {
                await fs.promises.stat(projectJsonPath);
                hasProjectJson = true;
            } catch {
                // Create metadata when this is a new managed item.
            }
            if (!hasProjectJson) {
                const weType = ext === ".mp4" || ext === ".webm" || ext === ".mov"
                    ? "video"
                    : ext === ".pkg"
                        ? "scene"
                        : "image";
                await fs.promises.writeFile(
                    projectJsonPath,
                    JSON.stringify({
                        title: String(detail?.title || path.basename(targetDir)),
                        file: safeName,
                        type: weType
                    }, null, 2),
                    "utf8"
                );
            }
        }
    } catch (err) {
        await fs.promises.rm(tempPath, { force: true });
        await fs.promises.rm(zipPath, { force: true });
        throw err;
    }

    const previewPath = path.join(targetDir, "preview.jpg");
    let hasPreview = false;
    try {
        await fs.promises.stat(previewPath);
        hasPreview = true;
    } catch {
        // Download a preview when one is not already present.
    }
    if (detail?.preview_url && !hasPreview) {
        try {
            const pRes = await workshopFetch(String(detail.preview_url), { signal: AbortSignal.timeout(10_000) });
            if (pRes.ok) {
                await fs.promises.writeFile(previewPath, Buffer.from(await pRes.arrayBuffer()));
            }
        } catch {}
    }

    return targetDir;
}

export function getManagedSteamCmdDir(): string {
    const appData = process.env.APPDATA || process.env.HOME || process.cwd();
    return path.join(appData, "Equicord", "VideoWallpaper", "steamcmd");
}

function getSteamCmdMetaPath(): string {
    return path.join(getManagedSteamCmdDir(), "steamcmd-account.json");
}

function findSteamCmdExe(): string {
    const managed = path.join(getManagedSteamCmdDir(), "steamcmd.exe");
    const candidates = [
        managed,
        "C:\\steamcmd\\steamcmd.exe",
        "D:\\steamcmd\\steamcmd.exe"
    ];
    for (const c of candidates) {
        try {
            if (fs.existsSync(c)) return c;
        } catch {}
    }
    return "";
}

function readSavedSteamCmdUser(): string {
    try {
        const raw = fs.readFileSync(getSteamCmdMetaPath(), "utf8");
        const parsed = JSON.parse(raw) as { user?: string; };
        const user = String(parsed?.user || "").trim();
        return /^[a-z0-9._@-]{2,64}$/i.test(user) ? user : "";
    } catch {
        return "";
    }
}

function saveSteamCmdUser(user: string): void {
    const metaPath = getSteamCmdMetaPath();
    fs.mkdirSync(path.dirname(metaPath), { recursive: true });
    if (!user) {
        try { fs.rmSync(metaPath, { force: true }); } catch {}
        return;
    }
    // Never store passwords - Valve SteamCMD caches its encrypted session token inside config.vdf.
    fs.writeFileSync(metaPath, JSON.stringify({ user }, null, 2), "utf8");
}

function detectCachedSteamCmdToken(steamCmdDir: string): boolean {
    try {
        const vdf = path.join(steamCmdDir, "config", "config.vdf");
        if (!fs.existsSync(vdf)) return false;
        const txt = fs.readFileSync(vdf, "utf8");
        return /"ConnectCache"\s*\{[^}]*"[0-9a-f]+"/i.test(txt);
    } catch {
        return false;
    }
}

export async function getSteamCmdStatus(): Promise<SteamCmdStatusResult> {
    const exePath = findSteamCmdExe();
    const cachedUser = readSavedSteamCmdUser();
    const hasToken = exePath ? detectCachedSteamCmdToken(path.dirname(exePath)) : false;
    return {
        ok: true,
        installed: Boolean(exePath),
        exePath,
        cachedUser,
        hasCachedLogin: Boolean(cachedUser && hasToken)
    };
}

export async function setupHeadlessSteamCmd(): Promise<SteamCmdStatusResult> {
    const existing = findSteamCmdExe();
    if (existing) return getSteamCmdStatus();

    const dir = getManagedSteamCmdDir();
    const zipPath = path.join(dir, "steamcmd.zip");
    try {
        await fs.promises.mkdir(dir, { recursive: true });
        emitDownloadProgress({ phase: "download", source: "workshop", itemId: "steamcmd", receivedBytes: 0 });
        const res = await workshopFetch(STEAMCMD_ZIP_URL, { signal: AbortSignal.timeout(60_000) });
        if (!res.ok || !res.body) throw new Error(`SteamCMD download failed: HTTP ${res.status}`);
        await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(zipPath));

        const handle = await fs.promises.open(zipPath, "r");
        try {
            const head = Buffer.allocUnsafe(2);
            const { bytesRead } = await handle.read(head, 0, 2, 0);
            if (bytesRead !== 2 || head[0] !== 0x50 || head[1] !== 0x4b) {
                throw new Error("Downloaded steamcmd.zip is invalid.");
            }
        } finally {
            await handle.close();
        }

        emitDownloadProgress({ phase: "extract", source: "workshop", itemId: "steamcmd", completed: false });
        await execFileAsync(
            "powershell.exe",
            [
                "-NoProfile",
                "-Command",
                `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${dir.replace(/'/g, "''")}' -Force`
            ],
            { windowsHide: true, timeout: 60_000 }
        );
        await fs.promises.rm(zipPath, { force: true });

        const exePath = path.join(dir, "steamcmd.exe");
        if (!fs.existsSync(exePath)) {
            throw new Error("steamcmd.exe missing after extraction.");
        }
        // Self-update Valve steamcmd runtime once silently so future downloads start fast.
        await execFileAsync(exePath, ["+quit"], { cwd: dir, windowsHide: true, timeout: 90_000 }).catch(() => {});
        emitDownloadProgress({ phase: "extract", source: "workshop", itemId: "steamcmd", completed: true });
        return getSteamCmdStatus();
    } catch (err) {
        await fs.promises.rm(zipPath, { force: true }).catch(() => {});
        return {
            ok: false,
            installed: false,
            exePath: "",
            cachedUser: readSavedSteamCmdUser(),
            hasCachedLogin: false,
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

export async function loginSteamCmdAccount(
    rawUser: string,
    rawPassword?: string,
    rawGuardCode?: string
): Promise<SteamCmdStatusResult> {
    const user = String(rawUser || "").trim();
    const pass = String(rawPassword || "");
    const guard = String(rawGuardCode || "").trim();
    if (!/^[a-z0-9._@-]{2,64}$/i.test(user)) {
        return {
            ok: false,
            installed: Boolean(findSteamCmdExe()),
            exePath: findSteamCmdExe(),
            cachedUser: readSavedSteamCmdUser(),
            hasCachedLogin: false,
            error: "Invalid Steam username."
        };
    }
    if (/[\r\n\0]/.test(pass) || /[\r\n\0\s]/.test(guard)) {
        return {
            ok: false,
            installed: Boolean(findSteamCmdExe()),
            exePath: findSteamCmdExe(),
            cachedUser: readSavedSteamCmdUser(),
            hasCachedLogin: false,
            error: "Invalid characters in credentials."
        };
    }

    let exePath = findSteamCmdExe();
    if (!exePath) {
        const setup = await setupHeadlessSteamCmd();
        if (!setup.ok || !setup.exePath) return setup;
        exePath = setup.exePath;
    }

    const dir = path.dirname(exePath);
    const args: string[] = ["+@ShutdownOnFailedCommand", "1"];
    if (guard) args.push("+set_steam_guard_code", guard);
    if (pass) {
        args.push("+login", user, pass);
    } else {
        args.push("+@NoPromptForPassword", "1", "+login", user);
    }
    args.push("+quit");

    try {
        const { stdout, stderr } = await execFileAsync(exePath, args, {
            cwd: dir,
            windowsHide: true,
            timeout: 75_000
        });
        const out = `${stdout || ""}\n${stderr || ""}`;
        if (/Steam Guard|Two-factor code|EmailAuth|AccountLogonDenied/i.test(out)) {
            return {
                ok: false,
                installed: true,
                exePath,
                cachedUser: user,
                hasCachedLogin: false,
                needsSteamGuard: true,
                error: "Steam Guard code required (check Steam Mobile App or Email, then enter code)."
            };
        }
        if (/FAILED|Invalid Password|Rate Limit/i.test(out) && !/Waiting for client config\.\.\.OK/i.test(out)) {
            return {
                ok: false,
                installed: true,
                exePath,
                cachedUser: readSavedSteamCmdUser(),
                hasCachedLogin: false,
                error: "SteamCMD login failed. Check username, password, or Steam Guard code."
            };
        }
        saveSteamCmdUser(user);
        return getSteamCmdStatus();
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const needsGuard = /Steam Guard|Two-factor|AccountLogonDenied|63|85/i.test(msg);
        return {
            ok: false,
            installed: true,
            exePath,
            cachedUser: user,
            hasCachedLogin: false,
            needsSteamGuard: needsGuard,
            error: needsGuard
                ? "Steam Guard code required (check Steam Mobile App or Email)."
                : "SteamCMD login failed or timed out."
        };
    }
}

export async function logoutSteamCmdAccount(): Promise<SteamCmdStatusResult> {
    saveSteamCmdUser("");
    const exePath = findSteamCmdExe();
    if (exePath) {
        try {
            await fs.promises.rm(path.join(path.dirname(exePath), "config", "config.vdf"), { force: true });
        } catch {}
    }
    return getSteamCmdStatus();
}

async function copyOrMoveDir(srcDir: string, dstDir: string): Promise<void> {
    await fs.promises.mkdir(dstDir, { recursive: true });
    for (const ent of await fs.promises.readdir(srcDir, { withFileTypes: true })) {
        const src = path.join(srcDir, ent.name);
        const dst = path.join(dstDir, ent.name);
        if (ent.isDirectory()) {
            await copyOrMoveDir(src, dst);
        } else if (ent.isFile()) {
            await fs.promises.copyFile(src, dst);
        }
    }
}

async function downloadViaHeadlessSteamCmd(
    exePath: string,
    id: string,
    destDir: string
): Promise<SteamWorkshopDownloadResult> {
    const cmdDir = path.dirname(exePath);
    const savedUser = readSavedSteamCmdUser();
    const loginUser = savedUser || "anonymous";
    const stageOut = path.join(cmdDir, "steamapps", "workshop", "content", WORKSHOP_APP_ID, id);
    await fs.promises.rm(stageOut, { recursive: true, force: true }).catch(() => {});

    emitDownloadProgress({ phase: "download", source: "workshop", itemId: id, receivedBytes: 0 });
    try {
        const { stdout, stderr } = await execFileAsync(
            exePath,
            [
                "+@ShutdownOnFailedCommand", "1",
                "+@NoPromptForPassword", "1",
                "+login", loginUser,
                "+workshop_download_item", WORKSHOP_APP_ID, id,
                "+quit"
            ],
            { cwd: cmdDir, windowsHide: true, timeout: 180_000 }
        );
        const log = `${stdout || ""}\n${stderr || ""}`;
        if (await pathExists(stageOut)) {
            const entries = await fs.promises.readdir(stageOut);
            if (entries.length > 0) {
                await copyOrMoveDir(stageOut, destDir);
                await fs.promises.rm(stageOut, { recursive: true, force: true }).catch(() => {});
                emitDownloadProgress({ phase: "download", source: "workshop", itemId: id, completed: true });
                return { ok: true, status: "installed", method: "steamcmd", folderPath: destDir };
            }
        }
        const needsAuth = /Access Denied|No subscription|Cached credentials|Failure|Invalid Password|Logon/i.test(log);
        return {
            ok: false,
            status: needsAuth ? "needs_login" : "error",
            method: "steamcmd",
            message: needsAuth
                ? "Valve requires a Steam account owning Wallpaper Engine for this SteamPipe item."
                : undefined,
            error: needsAuth
                ? "Headless SteamCMD needs a signed-in Steam account owning App 431960 (or click Open in Steam)."
                : "SteamCMD did not produce item files."
        };
    } catch (err) {
        if (await pathExists(stageOut)) {
            const entries = await fs.promises.readdir(stageOut).catch(() => []);
            if (entries.length > 0) {
                await copyOrMoveDir(stageOut, destDir);
                await fs.promises.rm(stageOut, { recursive: true, force: true }).catch(() => {});
                emitDownloadProgress({ phase: "download", source: "workshop", itemId: id, completed: true });
                return { ok: true, status: "installed", method: "steamcmd", folderPath: destDir };
            }
        }
        return {
            ok: false,
            status: savedUser ? "error" : "needs_login",
            method: "steamcmd",
            error: savedUser
                ? (err instanceof Error ? err.message : String(err))
                : "Valve blocks anonymous SteamCMD on App 431960. Sign in once with SteamCMD (no Steam window needed) or use Open in Steam."
        };
    }
}

export function downloadSteamWorkshopItem(
    rawId: string,
    customPath?: string,
    mode: "auto" | "steamcmd" | "steam" = "auto"
): Promise<SteamWorkshopDownloadResult> {
    const id = parseIdFromQuery(rawId);
    const key = `${mode}:${id || rawId.trim().toLowerCase()}`;
    const pending = workshopDownloadInFlight.get(key);
    if (pending) return pending;
    const job = performDownloadSteamWorkshopItem(rawId, customPath, mode)
        .finally(() => workshopDownloadInFlight.delete(key));
    workshopDownloadInFlight.set(key, job);
    return job;
}

async function performDownloadSteamWorkshopItem(
    rawId: string,
    customPath?: string,
    mode: "auto" | "steamcmd" | "steam" = "auto"
): Promise<SteamWorkshopDownloadResult> {
    try {
        const id = parseIdFromQuery(rawId);
        if (!id) return { ok: false, status: "error", error: "Invalid Steam Workshop ID or URL." };

        const discovered = await discoverPaths(customPath);
        const managedRoot = getManagedWorkshopDir();
        await fs.promises.mkdir(managedRoot, { recursive: true });
        registerExternalRoot(managedRoot);

        const searchRoots = [...(discovered?.projectDirs || [])];
        if (!searchRoots.includes(managedRoot)) searchRoots.push(managedRoot);
        const installedMap = await findInstalledFolderMap(searchRoots);
        const existingDir = installedMap.get(id);
        if (existingDir && await pathExists(existingDir)) {
            return { ok: true, status: "installed", method: "direct", folderPath: existingDir };
        }

        const details = await fetchPublishedFileDetails([id]);
        const detail = details[0];
        if (!detail || Number(detail?.result) !== 1) {
            return { ok: false, status: "error", error: "Workshop item not found or private." };
        }

        const targetRoot = discovered?.workshopDir && await pathExists(discovered.workshopDir)
            ? discovered.workshopDir
            : managedRoot;
        const destDir = path.join(targetRoot, id);

        if (detail.file_url) {
            await downloadDirectWorkshopAsset(detail, destDir, id);
            registerExternalRoot(destDir);
            invalidateDiscoveryCache();
            invalidateWorkshopCaches();
            await getManagedWorkshopStatsAsync();
            return { ok: true, status: "installed", method: "direct", folderPath: destDir };
        }

        if (mode !== "steam") {
            let exePath = findSteamCmdExe();
            if (!exePath && mode === "steamcmd") {
                const setup = await setupHeadlessSteamCmd();
                if (!setup.ok || !setup.exePath) {
                    return { ok: false, status: "error", method: "steamcmd", error: setup.error || "Failed to setup SteamCMD." };
                }
                exePath = setup.exePath;
            }
            if (exePath) {
                const cmdRes = await downloadViaHeadlessSteamCmd(exePath, id, destDir);
                if (cmdRes.ok) {
                    registerExternalRoot(destDir);
                    invalidateDiscoveryCache();
                    invalidateWorkshopCaches();
                    await getManagedWorkshopStatsAsync();
                    return cmdRes;
                }
                if (mode === "steamcmd" || cmdRes.status === "needs_login") {
                    return cmdRes;
                }
            }
        }

        const { shell } = await import("electron");
        await shell.openExternal(`steam://url/CommunityFilePage/${id}`);
        return {
            ok: true,
            status: "waiting_steam",
            method: "steam",
            steamOpened: true
        };
    } catch (err) {
        return {
            ok: false,
            status: "error",
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

export async function checkSteamWorkshopDownloadStatus(
    rawId: string,
    customPath?: string
): Promise<SteamWorkshopDownloadResult> {
    try {
        const id = parseIdFromQuery(rawId);
        if (!id) return { ok: false, status: "error", error: "Invalid Workshop ID." };

        const discovered = await discoverPaths(customPath);
        const managedRoot = getManagedWorkshopDir();
        const searchRoots = [...(discovered?.projectDirs || [])];
        if (!searchRoots.includes(managedRoot)) searchRoots.push(managedRoot);

        const installedMap = await findInstalledFolderMap(searchRoots);
        const folder = installedMap.get(id);
        if (folder && await pathExists(folder)) {
            const files = (await fs.promises.readdir(folder)).filter(f => !f.startsWith("."));
            if (files.length > 0) {
                registerExternalRoot(folder);
                invalidateDiscoveryCache();
                return { ok: true, status: "installed", folderPath: folder };
            }
        }

        const dlDirs = collectSteamDownloadDirs(discovered?.projectDirs || []);
        for (const dlRoot of dlDirs) {
            if (await pathExists(path.join(dlRoot, id))) {
                return { ok: true, status: "downloading" };
            }
        }

        return { ok: true, status: "waiting_steam" };
    } catch (err) {
        return { ok: false, status: "error", error: err instanceof Error ? err.message : String(err) };
    }
}

export async function getManagedWorkshopStatsAsync(): Promise<{ workshopCount: number; workshopBytes: number; }> {
    return getManagedWorkshopStatsAsyncInternal();
}

/** Backward-compatible cached snapshot; async callers can await fresh stats. */
export function getManagedWorkshopStats(): { workshopCount: number; workshopBytes: number; } {
    if (!managedWorkshopStatsCache || Date.now() - managedWorkshopStatsCache.at >= WORKSHOP_STATS_CACHE_TTL_MS) {
        void getManagedWorkshopStatsAsync();
    }
    return managedWorkshopStatsCache?.value || { workshopCount: 0, workshopBytes: 0 };
}

export function deleteManagedWorkshopItem(rawId: string): { ok: boolean; error?: string; } {
    const id = parseIdFromQuery(rawId);
    if (!id) return { ok: false, error: "Invalid Workshop ID." };
    const root = path.resolve(getManagedWorkshopDir());
    const target = path.resolve(path.join(root, id));
    const rel = path.relative(root, target);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
        return { ok: false, error: "Refusing to delete outside managed workshop folder." };
    }
    if (!fs.existsSync(target)) {
        return { ok: false, error: "Item is not in managed download folder." };
    }
    try {
        fs.rmSync(target, { recursive: true, force: true });
        invalidateDiscoveryCache();
        invalidateWorkshopCaches();
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}
