/*
 * Equicord UserPlugin: VideoWallpaper (Steam Workshop Browse & Download Bridge)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import type {
    SteamWorkshopBrowseResult,
    SteamWorkshopDownloadResult,
    SteamWorkshopItem,
    SteamWorkshopSort
} from "./nativeTypes";
import { discoverPaths, invalidateDiscoveryCache, registerExternalRoot } from "./weDiscovery";

const execFileAsync = promisify(execFile);

const WORKSHOP_DETAILS_URL = "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/";
const WORKSHOP_APP_ID = "431960";

export function getManagedWorkshopDir(): string {
    const appData = process.env.APPDATA || process.env.HOME || process.cwd();
    return path.join(appData, "Equicord", "VideoWallpaper", "workshop");
}

function findInstalledFolderMap(projectDirs: string[]): Map<string, string> {
    const out = new Map<string, string>();
    for (const root of projectDirs) {
        if (!root || !fs.existsSync(root)) continue;
        try {
            const entries = fs.readdirSync(root, { withFileTypes: true });
            for (const ent of entries) {
                if (!ent.isDirectory()) continue;
                if (!out.has(ent.name)) {
                    out.set(ent.name, path.join(root, ent.name));
                }
            }
        } catch {
            // skip unreadable root
        }
    }
    return out;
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

async function fetchPublishedFileDetails(ids: string[]): Promise<any[]> {
    if (ids.length === 0) return [];
    const form = new URLSearchParams({ itemcount: String(ids.length) });
    ids.forEach((id, i) => form.set(`publishedfileids[${i}]`, id));
    const res = await fetch(WORKSHOP_DETAILS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
        signal: AbortSignal.timeout(12_000)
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
    try {
        const discovered = await discoverPaths(customPath);
        const managedRoot = getManagedWorkshopDir();
        const searchRoots = [...(discovered?.projectDirs || [])];
        if (!searchRoots.includes(managedRoot)) searchRoots.push(managedRoot);
        const installedMap = findInstalledFolderMap(searchRoots);

        const directId = parseIdFromQuery(query);
        let ids: string[] = [];

        if (directId) {
            ids = [directId];
        } else {
            const safeSort = (["trend", "toprated", "mostrecent", "totaluniquesubscribers"] as const).includes(sort)
                ? sort
                : "trend";
            const safePage = Math.max(1, Math.min(200, Math.floor(Number(page) || 1)));
            const url = new URL("https://steamcommunity.com/workshop/browse/");
            url.searchParams.set("appid", WORKSHOP_APP_ID);
            url.searchParams.set("searchtext", query.trim());
            url.searchParams.set("browsesort", safeSort);
            url.searchParams.set("actualsort", safeSort);
            url.searchParams.set("section", "readytouseitems");
            if (tag && tag.trim()) {
                url.searchParams.append("requiredtags[]", tag.trim());
            }
            url.searchParams.set("p", String(safePage));

            const res = await fetch(url.toString(), {
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                    "Accept-Language": "en-US,en;q=0.9"
                },
                signal: AbortSignal.timeout(12_000)
            });
            if (!res.ok) throw new Error(`Steam Workshop HTTP ${res.status}`);
            const html = await res.text();
            const seen = new Set<string>();
            for (const m of html.matchAll(/sharedfiles\/filedetails\/\?id=(\d{4,16})/g)) {
                if (seen.has(m[1])) continue;
                seen.add(m[1]);
                ids.push(m[1]);
                if (ids.length >= 24) break;
            }
        }

        const details = await fetchPublishedFileDetails(ids);
        const items = details
            .map(d => mapDetailToWorkshopItem(d, installedMap))
            .filter((item): item is SteamWorkshopItem => Boolean(item));

        return {
            ok: true,
            page: Math.max(1, Math.floor(Number(page) || 1)),
            items
        };
    } catch (err) {
        return {
            ok: false,
            page: Math.max(1, Math.floor(Number(page) || 1)),
            items: [],
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

async function downloadDirectWorkshopAsset(
    detail: any,
    targetDir: string
): Promise<string> {
    const fileUrl = String(detail?.file_url || "").trim();
    if (!fileUrl) throw new Error("Missing direct file URL");

    await fs.promises.mkdir(targetDir, { recursive: true });
    const res = await fetch(fileUrl, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    if (!res.body) throw new Error("Downloaded payload has no body.");

    const rawName = path.basename(String(detail?.filename || "").trim()) || "wallpaper.bin";
    const tempPath = path.join(targetDir, "_download.part");
    try {
        await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(tempPath));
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
            const zipPath = path.join(targetDir, "_download.zip");
            await fs.promises.rm(zipPath, { force: true });
            await fs.promises.rename(tempPath, zipPath);
            try {
                await execFileAsync(
                    "powershell.exe",
                    [
                        "-NoProfile",
                        "-Command",
                        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${targetDir.replace(/'/g, "''")}' -Force`
                    ],
                    { windowsHide: true, timeout: 60_000 }
                );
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
            const pRes = await fetch(String(detail.preview_url), { signal: AbortSignal.timeout(10_000) });
            if (pRes.ok) {
                await fs.promises.writeFile(previewPath, Buffer.from(await pRes.arrayBuffer()));
            }
        } catch {}
    }

    return targetDir;
}

export async function downloadSteamWorkshopItem(
    rawId: string,
    customPath?: string
): Promise<SteamWorkshopDownloadResult> {
    try {
        const id = parseIdFromQuery(rawId);
        if (!id) return { ok: false, status: "error", error: "Invalid Steam Workshop ID or URL." };

        const discovered = await discoverPaths(customPath);
        const managedRoot = getManagedWorkshopDir();
        fs.mkdirSync(managedRoot, { recursive: true });
        registerExternalRoot(managedRoot);

        const searchRoots = [...(discovered?.projectDirs || [])];
        if (!searchRoots.includes(managedRoot)) searchRoots.push(managedRoot);
        const installedMap = findInstalledFolderMap(searchRoots);
        const existingDir = installedMap.get(id);
        if (existingDir && fs.existsSync(existingDir)) {
            return { ok: true, status: "installed", folderPath: existingDir };
        }

        const details = await fetchPublishedFileDetails([id]);
        const detail = details[0];
        if (!detail || Number(detail?.result) !== 1) {
            return { ok: false, status: "error", error: "Workshop item not found or private." };
        }

        if (detail.file_url) {
            const targetRoot = discovered?.workshopDir && fs.existsSync(discovered.workshopDir)
                ? discovered.workshopDir
                : managedRoot;
            const destDir = path.join(targetRoot, id);
            await downloadDirectWorkshopAsset(detail, destDir);
            registerExternalRoot(destDir);
            invalidateDiscoveryCache();
            return { ok: true, status: "installed", folderPath: destDir };
        }

        const { shell } = await import("electron");
        await shell.openExternal(`steam://url/CommunityFilePage/${id}`);
        return {
            ok: true,
            status: "waiting_steam",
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

        const installedMap = findInstalledFolderMap(searchRoots);
        const folder = installedMap.get(id);
        if (folder && fs.existsSync(folder)) {
            const files = fs.readdirSync(folder).filter(f => !f.startsWith("."));
            if (files.length > 0) {
                registerExternalRoot(folder);
                invalidateDiscoveryCache();
                return { ok: true, status: "installed", folderPath: folder };
            }
        }

        const dlDirs = collectSteamDownloadDirs(discovered?.projectDirs || []);
        for (const dlRoot of dlDirs) {
            if (fs.existsSync(path.join(dlRoot, id))) {
                return { ok: true, status: "downloading" };
            }
        }

        return { ok: true, status: "waiting_steam" };
    } catch (err) {
        return { ok: false, status: "error", error: err instanceof Error ? err.message : String(err) };
    }
}

export function getManagedWorkshopStats(): { workshopCount: number; workshopBytes: number; } {
    const root = getManagedWorkshopDir();
    if (!fs.existsSync(root)) return { workshopCount: 0, workshopBytes: 0 };
    let workshopCount = 0;
    let workshopBytes = 0;
    const sumDir = (dir: string) => {
        try {
            for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, ent.name);
                if (ent.isDirectory()) sumDir(full);
                else if (ent.isFile()) workshopBytes += fs.statSync(full).size;
            }
        } catch {
            // ignore unreadable path
        }
    };
    try {
        for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
            if (!ent.isDirectory()) continue;
            workshopCount++;
            sumDir(path.join(root, ent.name));
        }
    } catch {
        // ignore missing root
    }
    return { workshopCount, workshopBytes };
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
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}
