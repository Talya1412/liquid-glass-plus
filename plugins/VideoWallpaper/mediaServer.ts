/*
 * Equicord UserPlugin: VideoWallpaper (127.0.0.1 Loopback Range/VFS/Web HTTP Server)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import sceneLiveHtml from "file://./sceneLive.html?minify";
import sceneRunnerJs from "file://./sceneRunner.js?minify";
import webwallglBundleJs from "file://./webwallgl.global.min.js";
import weFocusGuardJs from "file://./weFocusGuard.js?minify";
import weWebShimJs from "file://./weWebShim.js";
import { getCurrentAudioUrl } from "./audioSidecar";
import { getMp4FaststartLayoutAsync, type Mp4VfsLayout } from "./mp4Vfs";
import {
    IMAGE_EXTS,
    MIME_TYPES,
    setBoundedCache,
    VIDEO_EXTS,
    type SceneAudioAsset,
    type SceneFullAsset
} from "./nativeTypes";
import { getDecodedPngFromPkgAsync } from "./pkgReader";

const SERVER_TOKEN = randomBytes(24).toString("hex");
let serverPort: number | null = null;
let serverStartPromise: Promise<number> | null = null;

interface WebFolderEntry {
    baseDir: string;
    entryRel: string;
    rawProperties?: Record<string, boolean | number | string>;
}

const allowedRootsRegistry = new Set<string>();
const webFolderRegistry = new Map<string, WebFolderEntry>();
const sceneFolderRegistry = new Map<string, string>();
const webHtmlCache = new Map<string, { mtimeMs: number; propsSig: string; buf: Buffer; }>();
let activeWeAssetsDir: string | null = null;
let weAssetsNamesCache: { dir: string; at: number; names: string[]; } | null = null;

const SCENE_LIVE_HTML_BUF = Buffer.from(sceneLiveHtml, "utf8");
const SCENE_RUNNER_JS_BUF = Buffer.from(sceneRunnerJs, "utf8");
const WEBWALLGL_BUNDLE_BUF = Buffer.from(webwallglBundleJs, "utf8");
const SCENE_RUNNER_ETAG = `W/"vw-sr-${SCENE_RUNNER_JS_BUF.length.toString(16)}"`;
const WEBWALLGL_ETAG = `W/"vw-wwgl-${WEBWALLGL_BUNDLE_BUF.length.toString(16)}"`;

const WEB_MIME_TYPES: Record<string, string> = {
    ...MIME_TYPES,
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".wasm": "application/wasm",
    ".pkg": "application/octet-stream",
    ".tex": "application/octet-stream",
    ".glsl": "text/plain; charset=utf-8",
    ".frag": "text/plain; charset=utf-8",
    ".vert": "text/plain; charset=utf-8",
    ".h": "text/plain; charset=utf-8"
};

export function clearMediaServerCaches() {
    webHtmlCache.clear();
    weAssetsNamesCache = null;
}

export function registerAllowedRoots(roots: string[]) {
    for (const root of roots) {
        if (!root) continue;
        try {
            allowedRootsRegistry.add(path.resolve(root).toLowerCase());
        } catch {
            // ignore invalid path
        }
    }
}

export function isUnderAllowedRoots(targetPath: string): boolean {
    if (!isPathUnderAllowedRoots(targetPath)) return false;
    return fs.existsSync(targetPath);
}

function isPathUnderAllowedRoots(targetPath: string): boolean {
    const lower = path.resolve(targetPath).toLowerCase();
    for (const root of allowedRootsRegistry) {
        const prefix = root.endsWith(path.sep) ? root : root + path.sep;
        if (lower.startsWith(prefix) || lower === root) {
            return true;
        }
    }
    return false;
}

export function isAllowedMediaFile(filePath: string): boolean {
    const resolved = path.resolve(filePath);
    const ext = path.extname(resolved).toLowerCase();
    if (!VIDEO_EXTS.has(ext) && !IMAGE_EXTS.has(ext)) return false;
    return isUnderAllowedRoots(resolved);
}

export function adoptWeAssetsFromInstallDir(installDir?: string) {
    if (!installDir) return;
    const candidate = path.join(installDir, "assets");
    try {
        if (fs.statSync(path.join(candidate, "materials")).isDirectory()) setActiveWeAssetsDir(candidate);
    } catch {
        // ignore missing assets directory
    }
}

export async function adoptWeAssetsFromInstallDirAsync(installDir?: string): Promise<void> {
    if (!installDir) return;
    const candidate = path.join(installDir, "assets");
    try {
        if ((await fs.promises.stat(path.join(candidate, "materials"))).isDirectory()) setActiveWeAssetsDir(candidate);
    } catch {
        // ignore missing assets directory
    }
}

function setActiveWeAssetsDir(assetsDir: string): void {
    activeWeAssetsDir = path.resolve(assetsDir);
    if (weAssetsNamesCache && weAssetsNamesCache.dir !== activeWeAssetsDir) weAssetsNamesCache = null;
}

async function resolveActiveWeAssetsDir(): Promise<string | null> {
    if (!activeWeAssetsDir) return null;
    try {
        if ((await fs.promises.stat(path.join(activeWeAssetsDir, "materials"))).isDirectory()) {
            return activeWeAssetsDir;
        }
    } catch {
        // ignore fs error
    }
    return null;
}

async function listWeAssetNames(assetsDir: string): Promise<string[]> {
    const resolved = path.resolve(assetsDir);
    if (weAssetsNamesCache && weAssetsNamesCache.dir === resolved && Date.now() - weAssetsNamesCache.at < 60_000) {
        return weAssetsNamesCache.names;
    }
    const names: string[] = [];
    const walk = async (dir: string, prefix: string) => {
        let entries: fs.Dirent[];
        try {
            entries = await fs.promises.readdir(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (entry.isDirectory()) {
                await walk(path.join(dir, entry.name), rel);
            } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".tex")) {
                names.push(rel.slice(0, -4));
            }
        }
    };
    await walk(path.join(resolved, "materials"), "");
    names.sort();
    weAssetsNamesCache = { dir: resolved, at: Date.now(), names };
    return names;
}

function parseByteRangeHeader(
    rangeHeader: string | undefined,
    total: number
): { ok: true; start: number; end: number; partial: boolean; } | { ok: false; } {
    if (!rangeHeader) {
        return { ok: true, start: 0, end: total - 1, partial: false };
    }
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) return { ok: false };
    if (!Number.isSafeInteger(total) || total <= 0 || (!match[1] && !match[2])) return { ok: false };
    let start: number;
    let end: number;
    const totalBig = BigInt(total);
    if (!match[1]) {
        const suffixLength = BigInt(match[2]);
        if (suffixLength <= 0n) return { ok: false };
        start = suffixLength >= totalBig ? 0 : Number(totalBig - suffixLength);
        end = total - 1;
    } else {
        const startBig = BigInt(match[1]);
        const endBig = match[2] ? BigInt(match[2]) : totalBig - 1n;
        if (startBig >= totalBig || startBig > endBig) return { ok: false };
        start = Number(startBig);
        end = endBig >= totalBig ? total - 1 : Number(endBig);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
        return { ok: false };
    }
    return { ok: true, start, end, partial: true };
}

function pipeFileSlice(
    res: http.ServerResponse,
    filePath: string,
    start: number,
    end: number
) {
    const rs = fs.createReadStream(filePath, {
        start,
        end,
        highWaterMark: 512 * 1024
    });
    rs.on("error", () => {
        if (!res.writableEnded) res.destroy();
    });
    res.on("close", () => {
        if (!rs.destroyed) rs.destroy();
    });
    rs.pipe(res);
}

function matchesIfNoneMatch(value: string | string[] | undefined, currentEtag: string): boolean {
    if (!value || !currentEtag) return false;
    const current = currentEtag.replace(/^W\//, "");
    for (const headerValue of Array.isArray(value) ? value : [value]) {
        let index = 0;
        while (index < headerValue.length) {
            while (index < headerValue.length && (headerValue[index] === " " || headerValue[index] === "\t" || headerValue[index] === ",")) index++;
            if (index >= headerValue.length) break;
            if (headerValue[index] === "*") {
                let afterWildcard = index + 1;
                while (afterWildcard < headerValue.length && (headerValue[afterWildcard] === " " || headerValue[afterWildcard] === "\t")) afterWildcard++;
                if (afterWildcard === headerValue.length || headerValue[afterWildcard] === ",") return true;
                index = afterWildcard;
                continue;
            }

            const start = index;
            if (headerValue.slice(index, index + 2) === "W/") index += 2;
            if (headerValue[index] !== "\"") {
                while (index < headerValue.length && headerValue[index] !== ",") index++;
                continue;
            }
            index++;
            while (index < headerValue.length && headerValue[index] !== "\"") index++;
            if (index >= headerValue.length) break;
            const candidate = headerValue.slice(start, index + 1).replace(/^W\//, "");
            if (candidate === current) return true;
            index++;
            while (index < headerValue.length && (headerValue[index] === " " || headerValue[index] === "\t")) index++;
            if (headerValue[index] !== ",") break;
            index++;
        }
    }
    return false;
}

function sendNotModifiedIfMatched(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    etag: string,
    cacheControl: string
): boolean {
    if (!matchesIfNoneMatch(req.headers["if-none-match"], etag)) return false;
    res.writeHead(304, {
        "ETag": etag,
        "Cache-Control": cacheControl,
        "Access-Control-Allow-Origin": "*"
    });
    res.end();
    return true;
}

function serveByteRangeFromFile(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    filePath: string,
    sliceStart: number,
    sliceEnd: number,
    contentType: string,
    etag: string,
    cacheControl: string
) {
    if (sendNotModifiedIfMatched(req, res, etag, cacheControl)) return;

    const total = sliceEnd - sliceStart + 1;
    if (total <= 0) {
        if (req.headers.range) {
            res.writeHead(416, { "Content-Range": "bytes */0" });
        } else {
            res.writeHead(200, {
                "Accept-Ranges": "bytes",
                "Content-Length": 0,
                "Content-Type": contentType,
                "ETag": etag,
                "Cache-Control": cacheControl,
                "Access-Control-Allow-Origin": "*"
            });
        }
        res.end();
        return;
    }
    const parsed = parseByteRangeHeader(req.headers.range, total);
    if (!parsed.ok) {
        res.writeHead(416, { "Content-Range": `bytes */${total}` });
        res.end();
        return;
    }

    const headers: Record<string, string | number> = {
        "Accept-Ranges": "bytes",
        "Content-Length": parsed.end - parsed.start + 1,
        "Content-Type": contentType,
        "ETag": etag,
        "Cache-Control": cacheControl,
        "Access-Control-Allow-Origin": "*"
    };
    if (parsed.partial) {
        headers["Content-Range"] = `bytes ${parsed.start}-${parsed.end}/${total}`;
    }

    res.writeHead(parsed.partial ? 206 : 200, headers);
    if (req.method === "HEAD") {
        res.end();
        return;
    }
    pipeFileSlice(res, filePath, sliceStart + parsed.start, sliceStart + parsed.end);
}

function serveBufferAsset(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    buf: Buffer,
    contentType: string,
    etag: string | null,
    cacheControl: string
) {
    if (etag && sendNotModifiedIfMatched(req, res, etag, cacheControl)) return;
    const headers: Record<string, string | number> = {
        "Content-Length": buf.length,
        "Content-Type": contentType,
        "Cache-Control": cacheControl,
        "Access-Control-Allow-Origin": "*"
    };
    if (etag) headers.ETag = etag;
    res.writeHead(200, headers);
    if (req.method === "HEAD") res.end();
    else res.end(buf);
}

function injectWeWebHtml(html: string, slug: string, rawProps?: Record<string, boolean | number | string>): string {
    if (!html || html.includes("data-we-shim")) return html;
    const esc = (code: string) => code.replace(/<\/script/gi, "<\\/script");
    const siteRoot = `/web/${SERVER_TOKEN}/${encodeURIComponent(slug)}/`;
    const wire: Record<string, { value: boolean | number | string; }> = {};
    if (rawProps) {
        for (const [k, v] of Object.entries(rawProps)) {
            wire[k] = { value: v };
        }
    }
    const seedScript = Object.keys(wire).length > 0
        ? `<script data-we-seed="host">window.__weSeedProps(${JSON.stringify(wire)});</script>`
        : "";
    const tag = `<script data-we-site-root="host">window.__weSiteRoot=${JSON.stringify(siteRoot)};</script>`
        + `<script data-we-shim="host">${esc(weWebShimJs)}</script>`
        + `<script data-we-focus-guard="host">${esc(weFocusGuardJs)}</script>`
        + seedScript;
    const headMatch = /<head[^>]*>/i.exec(html);
    return headMatch
        ? html.slice(0, headMatch.index + headMatch[0].length) + tag + html.slice(headMatch.index + headMatch[0].length)
        : tag + html;
}

function serveMp4VirtualLayout(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    filePath: string,
    layout: Mp4VfsLayout,
    contentType: string,
    etag: string,
    cacheControl: string
) {
    const total = layout.size || 0;
    const segments = layout.segments || [];

    if (sendNotModifiedIfMatched(req, res, etag, cacheControl)) return;

    const parsed = parseByteRangeHeader(req.headers.range, total);
    if (!parsed.ok) {
        res.writeHead(416, { "Content-Range": `bytes */${total}` });
        res.end();
        return;
    }

    const { start, end, partial } = parsed;
    const headers: Record<string, string | number> = {
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "Content-Type": contentType,
        "ETag": etag,
        "Cache-Control": cacheControl,
        "Access-Control-Allow-Origin": "*"
    };
    if (partial) {
        headers["Content-Range"] = `bytes ${start}-${end}/${total}`;
    }

    res.writeHead(partial ? 206 : 200, headers);
    if (req.method === "HEAD") {
        res.end();
        return;
    }

    const parts: Array<{ seg: typeof segments[number]; from: number; to: number; }> = [];
    for (const seg of segments) {
        const segEnd = seg.vStart + seg.len - 1;
        if (segEnd < start || seg.vStart > end) continue;
        parts.push({
            seg,
            from: Math.max(start, seg.vStart) - seg.vStart,
            to: Math.min(end, segEnd) - seg.vStart
        });
    }

    if (parts.length === 0) {
        res.end();
        return;
    }

    if (parts.length === 1) {
        const only = parts[0];
        if (only.seg.buf) {
            res.end(only.seg.buf.subarray(only.from, only.to + 1));
            return;
        }
        pipeFileSlice(res, filePath, only.seg.srcStart + only.from, only.seg.srcStart + only.to);
        return;
    }

    const stream = Readable.from((async function* () {
        for (const part of parts) {
            if (part.seg.buf) {
                yield part.seg.buf.subarray(part.from, part.to + 1);
                continue;
            }
            const rs = fs.createReadStream(filePath, {
                start: part.seg.srcStart + part.from,
                end: part.seg.srcStart + part.to,
                highWaterMark: 512 * 1024
            });
            try {
                for await (const chunk of rs) {
                    yield chunk;
                }
            } finally {
                rs.destroy();
            }
        }
    })(), { objectMode: false });

    stream.on("error", () => {
        if (!res.writableEnded) res.destroy();
    });
    res.on("close", () => stream.destroy());
    stream.pipe(res);
}

async function serveFolderAsset(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    baseDir: string,
    relRaw: string,
    etagPrefix: string,
    cacheControl: string,
    webEntry?: { slug: string; rawProperties?: Record<string, boolean | number | string>; }
): Promise<void> {
    const baseResolved = path.resolve(baseDir);
    const cleanRel = relRaw.replace(/^\/+/, "");
    const fileResolved = path.resolve(baseResolved, cleanRel);
    const basePrefix = baseResolved.endsWith(path.sep) ? baseResolved : baseResolved + path.sep;
    if (!fileResolved.toLowerCase().startsWith(basePrefix.toLowerCase())) {
        res.writeHead(404, { "Access-Control-Allow-Origin": "*" });
        res.end("Asset not found");
        return;
    }
    let fStat: fs.Stats;
    try {
        fStat = await fs.promises.stat(fileResolved);
    } catch {
        res.writeHead(404, { "Access-Control-Allow-Origin": "*" });
        res.end("Asset not found");
        return;
    }
    if (!fStat.isFile()) {
        res.writeHead(404, { "Access-Control-Allow-Origin": "*" });
        res.end("Not a file");
        return;
    }
    const ext = path.extname(fileResolved).toLowerCase();
    const contentType = WEB_MIME_TYPES[ext] || "application/octet-stream";

    if (webEntry && (ext === ".html" || ext === ".htm")) {
        const htmlKey = fileResolved.toLowerCase();
        const propsSig = `${webEntry.slug}:${JSON.stringify(webEntry.rawProperties || {})}`;
        const cachedHtml = webHtmlCache.get(htmlKey);
        if (cachedHtml && cachedHtml.mtimeMs === fStat.mtimeMs && cachedHtml.propsSig === propsSig) {
            serveBufferAsset(req, res, cachedHtml.buf, contentType, null, "no-store");
            return;
        }
        const htmlRaw = await fs.promises.readFile(fileResolved, "utf8");
        const injected = injectWeWebHtml(htmlRaw, webEntry.slug, webEntry.rawProperties);
        const buf = Buffer.from(injected, "utf8");
        setBoundedCache(webHtmlCache, htmlKey, { mtimeMs: fStat.mtimeMs, propsSig, buf }, 24);
        serveBufferAsset(req, res, buf, contentType, null, "no-store");
        return;
    }

    const etag = `W/"${etagPrefix}-${fStat.size.toString(16)}-${Math.floor(fStat.mtimeMs).toString(16)}"`;
    if (fStat.size === 0) {
        res.writeHead(200, {
            "Content-Length": 0,
            "Content-Type": contentType,
            "ETag": etag,
            "Cache-Control": cacheControl,
            "Access-Control-Allow-Origin": "*"
        });
        res.end();
        return;
    }
    serveByteRangeFromFile(req, res, fileResolved, 0, fStat.size - 1, contentType, etag, cacheControl);
}

const PKG_MEDIA_MIME: Record<string, string> = {
    mp4: "video/mp4",
    mp3: "audio/mpeg",
    ogg: "audio/ogg",
    wav: "audio/wav",
    png: "image/png",
    jpg: "image/jpeg",
    webp: "image/webp"
};

async function handleStreamRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    try {
        const method = (req.method || "GET").toUpperCase();
        if (method === "OPTIONS") {
            res.writeHead(204, {
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
                "Access-Control-Allow-Headers": "*"
            });
            res.end();
            return;
        }
        if (method !== "GET" && method !== "HEAD") {
            res.writeHead(405, { "Allow": "GET, HEAD, OPTIONS" });
            res.end("Method not allowed");
            return;
        }

        const reqUrl = new URL(req.url || "/", "http://127.0.0.1");

        const sceneLivePrefix = `/scene-live/${SERVER_TOKEN}/`;
        if (reqUrl.pathname.startsWith(sceneLivePrefix)) {
            const assetName = decodeURIComponent(reqUrl.pathname.slice(sceneLivePrefix.length)).replace(/^\/+/, "") || "index.html";
            if (assetName === "index.html") {
                serveBufferAsset(req, res, SCENE_LIVE_HTML_BUF, "text/html; charset=utf-8", null, "no-store");
                return;
            }
            if (assetName === "sceneRunner.js") {
                serveBufferAsset(req, res, SCENE_RUNNER_JS_BUF, "application/javascript; charset=utf-8", SCENE_RUNNER_ETAG, "public, max-age=86400");
                return;
            }
            if (assetName === "webwallgl.global.min.js") {
                serveBufferAsset(req, res, WEBWALLGL_BUNDLE_BUF, "application/javascript; charset=utf-8", WEBWALLGL_ETAG, "public, max-age=86400");
                return;
            }
            res.writeHead(404);
            res.end("Not found");
            return;
        }

        const sceneFilesPrefix = `/scene-files/${SERVER_TOKEN}/`;
        if (reqUrl.pathname.startsWith(sceneFilesPrefix)) {
            const rest = reqUrl.pathname.slice(sceneFilesPrefix.length);
            const slashIdx = rest.indexOf("/");
            if (slashIdx === -1) {
                res.writeHead(404, { "Access-Control-Allow-Origin": "*" });
                res.end("Not found");
                return;
            }
            const slug = decodeURIComponent(rest.slice(0, slashIdx));
            const relRaw = decodeURIComponent(rest.slice(slashIdx + 1)) || "project.json";
            const baseDir = sceneFolderRegistry.get(slug);
            if (!baseDir) {
                res.writeHead(404, { "Access-Control-Allow-Origin": "*" });
                res.end("Unknown scene wallpaper");
                return;
            }
            await serveFolderAsset(req, res, baseDir, relRaw, "sc", "private, max-age=180");
            return;
        }

        if (reqUrl.pathname === "/api/local-assets" || reqUrl.pathname.startsWith("/api/local-assets/")) {
            const assetsDir = await resolveActiveWeAssetsDir();
            const rest = reqUrl.pathname.slice("/api/local-assets".length);
            if (rest === "" || rest === "/") {
                const body = JSON.stringify({
                    ok: Boolean(assetsDir),
                    roots: assetsDir ? [{ id: "local", dir: assetsDir }] : []
                });
                serveBufferAsset(req, res, Buffer.from(body, "utf8"), "application/json; charset=utf-8", null, "no-store");
                return;
            }
            if (!assetsDir) {
                res.writeHead(404, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*" });
                res.end(JSON.stringify({ ok: false, error: "assets-unavailable" }));
                return;
            }
            const segs = rest.replace(/^\/+/, "").split("/").filter(Boolean).map(decodeURIComponent);
            const rootId = segs.shift() || "";
            if (rootId !== "local" || segs.length === 0) {
                res.writeHead(404, { "Access-Control-Allow-Origin": "*" });
                res.end("Not found");
                return;
            }
            const rel = segs.join("/");
            if (rel === "materials/index.json") {
                const names = await listWeAssetNames(assetsDir);
                serveBufferAsset(req, res, Buffer.from(JSON.stringify({ names }), "utf8"), "application/json; charset=utf-8", null, "public, max-age=60");
                return;
            }
            serveFolderAsset(req, res, assetsDir, rel, "wa", "public, max-age=1800");
            return;
        }

        const webPrefix = `/web/${SERVER_TOKEN}/`;
        if (reqUrl.pathname.startsWith(webPrefix)) {
            const rest = reqUrl.pathname.slice(webPrefix.length);
            const slashIdx = rest.indexOf("/");
            if (slashIdx === -1) {
                res.writeHead(404);
                res.end("Not found");
                return;
            }
            const slug = decodeURIComponent(rest.slice(0, slashIdx));
            const webEntry = webFolderRegistry.get(slug);
            if (!webEntry) {
                res.writeHead(404);
                res.end("Unknown web wallpaper");
                return;
            }
            const relRaw = decodeURIComponent(rest.slice(slashIdx + 1)) || webEntry.entryRel || "index.html";
            await serveFolderAsset(req, res, webEntry.baseDir, relRaw, "web", "private, max-age=120", {
                slug,
                rawProperties: webEntry.rawProperties
            });
            return;
        }

        if (reqUrl.searchParams.get("token") !== SERVER_TOKEN) {
            res.writeHead(403);
            res.end("Forbidden");
            return;
        }

        if (reqUrl.pathname === "/media") {
            const rawPath = reqUrl.searchParams.get("path") || "";
            const targetPath = path.resolve(rawPath);
            const ext = path.extname(targetPath).toLowerCase();
            if (!rawPath || (!VIDEO_EXTS.has(ext) && !IMAGE_EXTS.has(ext)) || !isPathUnderAllowedRoots(targetPath)) {
                res.writeHead(404);
                res.end("Not found");
                return;
            }
            let stat: fs.Stats;
            try {
                stat = await fs.promises.stat(targetPath);
            } catch {
                res.writeHead(404);
                res.end("Not found");
                return;
            }
            if (!stat.isFile()) {
                res.writeHead(404);
                res.end("Not a file");
                return;
            }
            const contentType = MIME_TYPES[ext] || "application/octet-stream";
            const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
            const cacheControl = IMAGE_EXTS.has(ext) ? "public, max-age=600" : "private, max-age=60";
            if (sendNotModifiedIfMatched(req, res, etag, cacheControl)) return;
            if (ext === ".mp4" || ext === ".m4v" || ext === ".mov") {
                const layout = await getMp4FaststartLayoutAsync(targetPath, stat);
                if (layout.kind === "virtual") {
                    serveMp4VirtualLayout(req, res, targetPath, layout, contentType, etag, cacheControl);
                    return;
                }
            }
            serveByteRangeFromFile(req, res, targetPath, 0, stat.size - 1, contentType, etag, cacheControl);
            return;
        }

        if (reqUrl.pathname === "/pkg-media") {
            const rawPkg = reqUrl.searchParams.get("pkg") || "";
            const entryName = reqUrl.searchParams.get("entry") || "";
            const kind = reqUrl.searchParams.get("kind") || "";
            const pkgPath = path.resolve(rawPkg);
            if (!rawPkg || path.extname(pkgPath).toLowerCase() !== ".pkg" || !isPathUnderAllowedRoots(pkgPath)) {
                res.writeHead(404);
                res.end("Not found");
                return;
            }

            let stat: fs.Stats;
            try {
                stat = await fs.promises.stat(pkgPath);
            } catch {
                res.writeHead(404);
                res.end("Not found");
                return;
            }
            const etag = `W/"pkg-${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}-${entryName.length}"`;

            if (kind === "raw") {
                const cacheControl = "public, max-age=1800";
                if (sendNotModifiedIfMatched(req, res, etag, cacheControl)) return;
                const png = await getDecodedPngFromPkgAsync(pkgPath, entryName);
                if (!png) {
                    res.writeHead(404);
                    res.end("Could not decode TEX");
                    return;
                }
                serveBufferAsset(req, res, png, "image/png", etag, cacheControl);
                return;
            }

            const start = Number.parseInt(reqUrl.searchParams.get("start") || "-1", 10);
            const end = Number.parseInt(reqUrl.searchParams.get("end") || "-1", 10);
            if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || end >= stat.size) {
                res.writeHead(400);
                res.end("Invalid slice");
                return;
            }
            const contentType = PKG_MEDIA_MIME[kind] || "image/webp";
            const cacheControl = (kind === "mp4" || kind === "mp3" || kind === "ogg" || kind === "wav")
                ? "private, max-age=120"
                : "public, max-age=1800";
            serveByteRangeFromFile(req, res, pkgPath, start, end, contentType, etag, cacheControl);
            return;
        }

        res.writeHead(404);
        res.end("Unknown route");
    } catch {
        if (!res.headersSent) res.writeHead(500);
        res.end();
    }
}

/** Start (or return) the loopback HTTP server for local media, PKGV, Web, and WebWallGL scenes. */
export async function ensureStreamServer(): Promise<number> {
    if (serverPort !== null) return serverPort;
    if (serverStartPromise) return serverStartPromise;

    serverStartPromise = new Promise<number>((resolve, reject) => {
        const server = http.createServer((req, res) => {
            void handleStreamRequest(req, res);
        });

        server.keepAliveTimeout = 15000;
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

export function buildStreamUrl(port: number, filePath: string): string {
    if (!filePath) return "";
    return `http://127.0.0.1:${port}/media?token=${SERVER_TOKEN}&path=${encodeURIComponent(filePath)}`;
}

export function buildPkgStreamUrl(port: number, pkgPath: string, asset: SceneFullAsset): string {
    if (asset.kind === "raw") {
        return `http://127.0.0.1:${port}/pkg-media?token=${SERVER_TOKEN}&pkg=${encodeURIComponent(pkgPath)}&entry=${encodeURIComponent(asset.entryName)}&kind=raw`;
    }
    return `http://127.0.0.1:${port}/pkg-media?token=${SERVER_TOKEN}&pkg=${encodeURIComponent(pkgPath)}&kind=${asset.kind}&start=${asset.byteStart}&end=${asset.byteEnd}`;
}

export function buildPkgAudioStreamUrl(port: number, pkgPath: string, audio: SceneAudioAsset): string {
    return `http://127.0.0.1:${port}/pkg-media?token=${SERVER_TOKEN}&pkg=${encodeURIComponent(pkgPath)}&kind=${audio.kind}&start=${audio.byteStart}&end=${audio.byteEnd}`;
}

export function buildWebEntryUrl(
    port: number,
    folderPath: string,
    entryRelPath: string,
    rawProperties?: Record<string, boolean | number | string>
): string {
    const resolved = path.resolve(folderPath);
    const slug = Buffer.from(resolved.toLowerCase()).toString("base64url");
    const cleanRel = entryRelPath.replace(/\\/g, "/").replace(/^\/+/, "");
    setBoundedCache(webFolderRegistry, slug, {
        baseDir: resolved,
        entryRel: cleanRel,
        rawProperties
    }, 128);
    return `http://127.0.0.1:${port}/web/${SERVER_TOKEN}/${encodeURIComponent(slug)}/${cleanRel}`;
}

export function buildSceneLiveUrl(port: number, folderPath: string): string {
    const resolved = path.resolve(folderPath);
    const slug = Buffer.from(resolved.toLowerCase()).toString("base64url");
    setBoundedCache(sceneFolderRegistry, slug, resolved, 128);
    const mediaBase = `http://127.0.0.1:${port}/scene-files/${SERVER_TOKEN}`;
    const hasAssets = resolveActiveWeAssetsDir() !== null;
    let url = `http://127.0.0.1:${port}/scene-live/${SERVER_TOKEN}/index.html?src=${encodeURIComponent(slug)}&mediaBase=${encodeURIComponent(mediaBase)}&localAssets=${hasAssets ? "1" : "0"}`;
    const audioUrl = getCurrentAudioUrl();
    if (audioUrl) {
        url += `&audioUrl=${encodeURIComponent(audioUrl)}`;
    }
    return url;
}
