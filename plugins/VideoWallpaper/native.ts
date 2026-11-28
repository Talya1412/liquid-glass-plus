/*
 * Equicord UserPlugin: VideoWallpaper (Native Wallpaper Engine Bridge)
 * Copyright (c) 2026 talya1412 & contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { CspPolicies, ImageMediaAndCssSrc } from "@main/csp";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import type { IpcMainInvokeEvent } from "electron";

// Allow local loopback streaming for large Wallpaper Engine MP4/WebM/GIF assets with zero RAM bloat.
CspPolicies["http://127.0.0.1:*"] = ImageMediaAndCssSrc;

const execFileAsync = promisify(execFile);

const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".m4v", ".mkv", ".ogv"]);
const IMAGE_EXTS = new Set([".gif", ".webp", ".png", ".jpg", ".jpeg"]);

const MIME_TYPES: Record<string, string> = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".mkv": "video/x-matroska",
    ".ogv": "video/ogg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg"
};

export interface WallpaperEngineItem {
    id: string;
    title: string;
    weType: string;
    mediaKind: "video" | "image" | "unsupported";
    mediaPath: string;
    streamUrl: string;
    previewPath: string;
    previewUrl: string;
    fileSize: number;
    folderPath: string;
    isActive: boolean;
}

export interface WallpaperEngineActiveResult {
    ok: boolean;
    found: boolean;
    unchanged?: boolean;
    mtimeMs?: number;
    configPath?: string;
    installDir?: string;
    workshopDir?: string;
    monitors?: string[];
    selectedMonitor?: string;
    item?: WallpaperEngineItem | null;
    error?: string;
}

export interface WallpaperEngineLibraryResult {
    ok: boolean;
    found: boolean;
    configPath?: string;
    installDir?: string;
    workshopDir?: string;
    monitors?: string[];
    selectedMonitor?: string;
    items: WallpaperEngineItem[];
    error?: string;
}

interface DiscoveredPaths {
    installDir: string;
    configPath: string;
    workshopDir: string;
    projectDirs: string[];
    allowedRoots: string[];
}

const SERVER_TOKEN = randomBytes(24).toString("hex");
let serverPort: number | null = null;
let serverStartPromise: Promise<number> | null = null;
let cachedDiscovery: { key: string; at: number; paths: DiscoveredPaths | null; } | null = null;
const allowedRootsRegistry = new Set<string>();

function normalizeWinPath(p: string): string {
    return path.resolve(p.replace(/\\\\/g, "\\"));
}

function registerAllowedRoots(roots: string[]) {
    for (const root of roots) {
        if (!root) continue;
        try {
            allowedRootsRegistry.add(path.resolve(root).toLowerCase());
        } catch {
            // ignore invalid path
        }
    }
}

function isAllowedMediaFile(filePath: string): boolean {
    const resolved = path.resolve(filePath);
    const ext = path.extname(resolved).toLowerCase();
    if (!VIDEO_EXTS.has(ext) && !IMAGE_EXTS.has(ext)) return false;

    const lower = resolved.toLowerCase();
    for (const root of allowedRootsRegistry) {
        const prefix = root.endsWith(path.sep) ? root : root + path.sep;
        if (lower.startsWith(prefix) || lower === root) {
            return fs.existsSync(resolved);
        }
    }
    return false;
}

async function ensureStreamServer(): Promise<number> {
    if (serverPort !== null) return serverPort;
    if (serverStartPromise) return serverStartPromise;

    serverStartPromise = new Promise<number>((resolve, reject) => {
        const server = http.createServer((req, res) => {
            try {
                const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
                if (reqUrl.pathname !== "/media" || reqUrl.searchParams.get("token") !== SERVER_TOKEN) {
                    res.writeHead(403);
                    res.end("Forbidden");
                    return;
                }

                const rawPath = reqUrl.searchParams.get("path") || "";
                const targetPath = path.resolve(rawPath);
                if (!rawPath || !isAllowedMediaFile(targetPath)) {
                    res.writeHead(404);
                    res.end("Not found");
                    return;
                }

                const stat = fs.statSync(targetPath);
                if (!stat.isFile()) {
                    res.writeHead(404);
                    res.end("Not a file");
                    return;
                }

                const ext = path.extname(targetPath).toLowerCase();
                const contentType = MIME_TYPES[ext] || "application/octet-stream";
                const total = stat.size;
                const etag = `W/"${total.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
                const isImage = IMAGE_EXTS.has(ext);
                const cacheControl = isImage ? "public, max-age=600" : "private, max-age=60";

                if (req.headers["if-none-match"] === etag && !req.headers.range) {
                    res.writeHead(304, {
                        "ETag": etag,
                        "Cache-Control": cacheControl,
                        "Access-Control-Allow-Origin": "*"
                    });
                    res.end();
                    return;
                }

                const range = req.headers.range;

                if (range) {
                    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
                    if (!match) {
                        res.writeHead(416, { "Content-Range": `bytes */${total}` });
                        res.end();
                        return;
                    }
                    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
                    const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
                    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
                        res.writeHead(416, { "Content-Range": `bytes */${total}` });
                        res.end();
                        return;
                    }

                    res.writeHead(206, {
                        "Content-Range": `bytes ${start}-${end}/${total}`,
                        "Accept-Ranges": "bytes",
                        "Content-Length": end - start + 1,
                        "Content-Type": contentType,
                        "ETag": etag,
                        "Cache-Control": cacheControl,
                        "Access-Control-Allow-Origin": "*"
                    });
                    if (req.method === "HEAD") {
                        res.end();
                        return;
                    }
                    fs.createReadStream(targetPath, { start, end, highWaterMark: 256 * 1024 }).pipe(res);
                    return;
                }

                res.writeHead(200, {
                    "Accept-Ranges": "bytes",
                    "Content-Length": total,
                    "Content-Type": contentType,
                    "ETag": etag,
                    "Cache-Control": cacheControl,
                    "Access-Control-Allow-Origin": "*"
                });
                if (req.method === "HEAD") {
                    res.end();
                    return;
                }
                fs.createReadStream(targetPath, { highWaterMark: 256 * 1024 }).pipe(res);
            } catch {
                if (!res.headersSent) res.writeHead(500);
                res.end();
            }
        });

        server.on("error", err => {
            serverStartPromise = null;
            reject(err);
        });

        server.listen(0, "127.0.0.1", () => {
            const addr = server.address();
            if (!addr || typeof addr === "string") {
                reject(new Error("Failed to bind Wallpaper Engine loopback server"));
                return;
            }
            serverPort = addr.port;
            resolve(addr.port);
        });
    });

    return serverStartPromise;
}

function buildStreamUrl(port: number, filePath: string): string {
    if (!filePath) return "";
    return `http://127.0.0.1:${port}/media?token=${SERVER_TOKEN}&path=${encodeURIComponent(filePath)}`;
}

async function querySteamPathFromRegistry(): Promise<string[]> {
    if (process.platform !== "win32") return [];
    const results: string[] = [];
    const queries: Array<[string, string]> = [
        ["HKCU\\Software\\Valve\\Steam", "SteamPath"],
        ["HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam", "InstallPath"],
        ["HKLM\\SOFTWARE\\Valve\\Steam", "InstallPath"]
    ];

    for (const [key, val] of queries) {
        try {
            const { stdout } = await execFileAsync("reg", ["query", key, "/v", val], { windowsHide: true });
            const match = stdout.match(/REG_SZ\s+(.+)/i);
            if (match?.[1]) results.push(normalizeWinPath(match[1].trim()));
        } catch {
            // registry key absent
        }
    }
    return results;
}

function collectSteamLibraries(steamRoots: string[]): string[] {
    const libs = new Set<string>();
    for (const root of steamRoots) {
        if (!root || !fs.existsSync(root)) continue;
        libs.add(normalizeWinPath(root));
        const vdfPath = path.join(root, "steamapps", "libraryfolders.vdf");
        if (!fs.existsSync(vdfPath)) continue;
        try {
            const text = fs.readFileSync(vdfPath, "utf8");
            for (const m of text.matchAll(/"path"\s+"([^"]+)"/gi)) {
                const candidate = normalizeWinPath(m[1]);
                if (fs.existsSync(candidate)) libs.add(candidate);
            }
        } catch {
            // ignore malformed vdf
        }
    }
    return [...libs];
}

async function discoverPaths(customPath?: string): Promise<DiscoveredPaths | null> {
    const cleanCustom = (customPath || "").trim();
    const cacheKey = cleanCustom.toLowerCase();
    if (cachedDiscovery && cachedDiscovery.key === cacheKey && Date.now() - cachedDiscovery.at < 10_000) {
        return cachedDiscovery.paths;
    }

    const regPaths = await querySteamPathFromRegistry();
    const staticFallbacks = process.platform === "win32"
        ? [
            "C:\\Program Files (x86)\\Steam",
            "C:\\Program Files\\Steam",
            "D:\\Steam",
            "D:\\SteamLibrary",
            "E:\\Steam",
            "E:\\SteamLibrary"
        ]
        : [
            path.join(process.env.HOME || "", ".local/share/Steam"),
            path.join(process.env.HOME || "", ".steam/steam")
        ];

    const steamLibs = collectSteamLibraries([...regPaths, ...staticFallbacks]);

    let installDir = "";
    let configPath = "";
    let workshopDir = "";

    if (cleanCustom) {
        const resolved = path.resolve(cleanCustom);
        if (fs.existsSync(resolved)) {
            const stat = fs.statSync(resolved);
            if (stat.isFile() && path.basename(resolved).toLowerCase() === "config.json") {
                configPath = resolved;
                installDir = path.dirname(resolved);
            } else if (stat.isDirectory()) {
                if (fs.existsSync(path.join(resolved, "config.json"))) {
                    installDir = resolved;
                    configPath = path.join(resolved, "config.json");
                } else {
                    workshopDir = resolved;
                }
            }
        }
    }

    for (const lib of steamLibs) {
        if (!installDir) {
            const candidateWe = path.join(lib, "steamapps", "common", "wallpaper_engine");
            const candidateCfg = path.join(candidateWe, "config.json");
            if (fs.existsSync(candidateCfg)) {
                installDir = candidateWe;
                configPath = candidateCfg;
            }
        }
        if (!workshopDir) {
            const candidateWs = path.join(lib, "steamapps", "workshop", "content", "431960");
            if (fs.existsSync(candidateWs)) {
                workshopDir = candidateWs;
            }
        }
    }

    if (!configPath && !workshopDir) {
        cachedDiscovery = { key: cacheKey, at: Date.now(), paths: null };
        return null;
    }

    const projectDirs: string[] = [];
    if (workshopDir && fs.existsSync(workshopDir)) projectDirs.push(workshopDir);
    if (installDir) {
        for (const sub of ["projects/myprojects", "projects/defaultprojects"]) {
            const p = path.join(installDir, sub);
            if (fs.existsSync(p)) projectDirs.push(p);
        }
    }

    const allowedRoots = [...projectDirs];
    if (installDir) allowedRoots.push(installDir);
    if (workshopDir) allowedRoots.push(workshopDir);
    registerAllowedRoots(allowedRoots);

    const result: DiscoveredPaths = { installDir, configPath, workshopDir, projectDirs, allowedRoots };
    cachedDiscovery = { key: cacheKey, at: Date.now(), paths: result };
    return result;
}

function readConfigMonitors(configPath: string): {
    monitors: string[];
    selected: Record<string, string>;
} {
    const raw = fs.readFileSync(configPath, "utf8");
    const cfg = JSON.parse(raw) as Record<string, any>;
    const envUser = process.env.USERNAME || process.env.USER || "";
    const userKey = (envUser && cfg[envUser]?.general ? envUser : null)
        || Object.keys(cfg).find(k => !k.startsWith("?") && cfg[k]?.general);

    if (!userKey) return { monitors: [], selected: {} };

    const selectedObj = cfg[userKey]?.general?.wallpaperconfig?.selectedwallpapers;
    if (!selectedObj || typeof selectedObj !== "object") {
        return { monitors: [], selected: {} };
    }

    const selected: Record<string, string> = {};
    for (const [mon, entry] of Object.entries<any>(selectedObj)) {
        const f = entry?.file;
        if (typeof f === "string" && f.trim()) {
            selected[mon] = path.resolve(f.trim());
        }
    }
    return { monitors: Object.keys(selected), selected };
}

function findPreviewFile(itemDir: string, explicitPreview?: string): string {
    const candidates: string[] = [];
    if (explicitPreview) candidates.push(path.resolve(itemDir, explicitPreview));
    for (const fallback of ["preview.gif", "preview.webp", "preview.jpg", "preview.png", "preview.jpeg"]) {
        candidates.push(path.join(itemDir, fallback));
    }
    for (const c of candidates) {
        if (fs.existsSync(c)) {
            const ext = path.extname(c).toLowerCase();
            if (IMAGE_EXTS.has(ext) && fs.statSync(c).isFile()) return c;
        }
    }
    return "";
}

function resolveWallpaperItem(
    port: number,
    entryOrDirPath: string,
    activeDirSet: Set<string>,
    explicitId?: string
): WallpaperEngineItem | null {
    if (!entryOrDirPath || !fs.existsSync(entryOrDirPath)) return null;

    let itemDir = entryOrDirPath;
    let directFile = "";
    const stat = fs.statSync(entryOrDirPath);
    if (stat.isFile()) {
        itemDir = path.dirname(entryOrDirPath);
        directFile = entryOrDirPath;
    }

    const projectJsonPath = path.join(itemDir, "project.json");
    let proj: Record<string, any> = {};
    if (fs.existsSync(projectJsonPath)) {
        try {
            proj = JSON.parse(fs.readFileSync(projectJsonPath, "utf8")) as Record<string, any>;
        } catch {
            // fallback to folder metadata
        }
    }

    const id = explicitId || path.basename(itemDir);
    const weType = String(proj.type || (VIDEO_EXTS.has(path.extname(directFile).toLowerCase()) ? "video" : "unknown")).toLowerCase();
    const title = String(proj.title || id).trim();
    const previewPath = findPreviewFile(itemDir, typeof proj.preview === "string" ? proj.preview : undefined);

    let videoPath = "";
    if (weType === "video") {
        const candidateFromProj = typeof proj.file === "string" ? path.resolve(itemDir, proj.file) : "";
        if (candidateFromProj && fs.existsSync(candidateFromProj) && VIDEO_EXTS.has(path.extname(candidateFromProj).toLowerCase())) {
            videoPath = candidateFromProj;
        } else if (directFile && VIDEO_EXTS.has(path.extname(directFile).toLowerCase())) {
            videoPath = directFile;
        } else {
            for (const fname of fs.readdirSync(itemDir)) {
                if (VIDEO_EXTS.has(path.extname(fname).toLowerCase())) {
                    videoPath = path.join(itemDir, fname);
                    break;
                }
            }
        }
    }

    let mediaKind: "video" | "image" | "unsupported" = "unsupported";
    let mediaPath = "";
    let fileSize = 0;

    if (videoPath && fs.existsSync(videoPath)) {
        mediaKind = "video";
        mediaPath = videoPath;
        fileSize = fs.statSync(videoPath).size;
    } else if (previewPath && fs.existsSync(previewPath)) {
        mediaKind = "image";
        mediaPath = previewPath;
        fileSize = fs.statSync(previewPath).size;
    }

    if (mediaPath) {
        registerAllowedRoots([itemDir]);
    }

    return {
        id,
        title,
        weType,
        mediaKind,
        mediaPath,
        streamUrl: mediaPath ? buildStreamUrl(port, mediaPath) : "",
        previewPath,
        previewUrl: previewPath ? buildStreamUrl(port, previewPath) : "",
        fileSize,
        folderPath: itemDir,
        isActive: activeDirSet.has(path.resolve(itemDir).toLowerCase())
    };
}

export async function getActiveWallpaperEngine(
    _: IpcMainInvokeEvent,
    customPath?: string,
    preferredMonitor?: string,
    lastMtime?: number
): Promise<WallpaperEngineActiveResult> {
    try {
        const discovered = await discoverPaths(customPath);
        if (!discovered || !discovered.configPath || !fs.existsSync(discovered.configPath)) {
            return { ok: true, found: false, error: "Wallpaper Engine installation or config.json not found." };
        }

        const stat = fs.statSync(discovered.configPath);
        if (typeof lastMtime === "number" && lastMtime > 0 && Math.abs(stat.mtimeMs - lastMtime) < 1) {
            return {
                ok: true,
                found: true,
                unchanged: true,
                mtimeMs: stat.mtimeMs,
                configPath: discovered.configPath
            };
        }

        const port = await ensureStreamServer();
        const { monitors, selected } = readConfigMonitors(discovered.configPath);
        const chosenMonitor = preferredMonitor && preferredMonitor !== "auto" && selected[preferredMonitor]
            ? preferredMonitor
            : monitors[0] || "";

        const activeEntry = chosenMonitor ? selected[chosenMonitor] : "";
        const activeDirs = new Set(
            Object.values(selected).map(f => path.resolve(fs.existsSync(f) && fs.statSync(f).isDirectory() ? f : path.dirname(f)).toLowerCase())
        );

        const item = activeEntry ? resolveWallpaperItem(port, activeEntry, activeDirs) : null;

        return {
            ok: true,
            found: true,
            unchanged: false,
            mtimeMs: stat.mtimeMs,
            configPath: discovered.configPath,
            installDir: discovered.installDir,
            workshopDir: discovered.workshopDir,
            monitors,
            selectedMonitor: chosenMonitor,
            item
        };
    } catch (err) {
        return {
            ok: false,
            found: false,
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

export async function listWallpaperEngineLibrary(
    _: IpcMainInvokeEvent,
    customPath?: string,
    preferredMonitor?: string
): Promise<WallpaperEngineLibraryResult> {
    try {
        const discovered = await discoverPaths(customPath);
        if (!discovered) {
            return { ok: true, found: false, items: [], error: "Wallpaper Engine folder not found." };
        }

        const port = await ensureStreamServer();
        let monitors: string[] = [];
        let selected: Record<string, string> = {};
        if (discovered.configPath && fs.existsSync(discovered.configPath)) {
            ({ monitors, selected } = readConfigMonitors(discovered.configPath));
        }

        const chosenMonitor = preferredMonitor && preferredMonitor !== "auto" && selected[preferredMonitor]
            ? preferredMonitor
            : monitors[0] || "";

        const activeDirs = new Set(
            Object.values(selected).map(f => path.resolve(fs.existsSync(f) && fs.statSync(f).isDirectory() ? f : path.dirname(f)).toLowerCase())
        );

        const seenFolders = new Set<string>();
        const candidateFolders: Array<{ folder: string; id: string; }> = [];

        for (const root of discovered.projectDirs) {
            if (!fs.existsSync(root)) continue;
            const entries = await fs.promises.readdir(root, { withFileTypes: true });
            for (const entry of entries) {
                if (!entry.isDirectory()) continue;
                const folder = path.join(root, entry.name);
                const key = path.resolve(folder).toLowerCase();
                if (seenFolders.has(key)) continue;
                seenFolders.add(key);
                candidateFolders.push({ folder, id: entry.name });
            }
        }

        const resolved = await Promise.all(
            candidateFolders.map(async ({ folder, id }) => resolveWallpaperItem(port, folder, activeDirs, id))
        );
        const items = resolved.filter((item): item is WallpaperEngineItem => Boolean(item && item.mediaKind !== "unsupported"));

        items.sort((a, b) => {
            if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
            if ((a.mediaKind === "video") !== (b.mediaKind === "video")) {
                return a.mediaKind === "video" ? -1 : 1;
            }
            return a.title.localeCompare(b.title);
        });

        return {
            ok: true,
            found: true,
            configPath: discovered.configPath,
            installDir: discovered.installDir,
            workshopDir: discovered.workshopDir,
            monitors,
            selectedMonitor: chosenMonitor,
            items
        };
    } catch (err) {
        return {
            ok: false,
            found: false,
            items: [],
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

export async function resolveWallpaperEngineMediaUrl(
    _: IpcMainInvokeEvent,
    filePath: string,
    customPath?: string
): Promise<{ ok: boolean; streamUrl?: string; error?: string; }> {
    try {
        await discoverPaths(customPath);
        if (!filePath || !fs.existsSync(filePath)) {
            return { ok: false, error: "Synced Wallpaper Engine media file no longer exists on disk." };
        }
        registerAllowedRoots([path.dirname(filePath)]);
        if (!isAllowedMediaFile(filePath)) {
            return { ok: false, error: "File is not an allowed Wallpaper Engine video or image asset." };
        }
        const port = await ensureStreamServer();
        return { ok: true, streamUrl: buildStreamUrl(port, path.resolve(filePath)) };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}
