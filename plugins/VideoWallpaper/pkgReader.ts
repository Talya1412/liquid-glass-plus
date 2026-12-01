/*
 * Equicord UserPlugin: VideoWallpaper (Wallpaper Engine PKGV & GIF Inspector)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import fs from "node:fs";
import path from "node:path";
import {
    setBoundedCache,
    type PkgEntry,
    type SceneAudioAsset,
    type SceneFullAsset,
    type TexHeaderInfo
} from "./nativeTypes";
import { decodeTexPayloadToPng, decodeTexPayloadToPngAsync } from "./texCodec";

const animatedGifCache = new Map<string, boolean>();
const decodedPngCache = new Map<string, Buffer>();
let decodedPngCacheBytes = 0;
const decodedPngInFlight = new Map<string, Promise<Buffer | null>>();
const sceneAssetCache = new Map<string, { mtimeMs: number; asset: SceneFullAsset | null; }>();
const sceneAudioCache = new Map<string, { mtimeMs: number; asset: SceneAudioAsset | null; }>();
const pkgHeaderCache = new Map<string, {
    mtimeMs: number;
    dataStart: number;
    entries: PkgEntry[];
    entryMap: Map<string, PkgEntry>;
}>();

function readSyncAt(fd: number, buffer: Buffer, offset: number, length: number, position: number): number {
    let bytesRead = 0;
    while (bytesRead < length) {
        const n = fs.readSync(fd, buffer, offset + bytesRead, length - bytesRead, position + bytesRead);
        if (n <= 0) break;
        bytesRead += n;
    }
    return bytesRead;
}

async function readAsyncAt(
    handle: Awaited<ReturnType<typeof fs.promises.open>>,
    buffer: Buffer,
    offset: number,
    length: number,
    position: number
): Promise<number> {
    let bytesRead = 0;
    while (bytesRead < length) {
        const result = await handle.read(buffer, offset + bytesRead, length - bytesRead, position + bytesRead);
        if (result.bytesRead <= 0) break;
        bytesRead += result.bytesRead;
    }
    return bytesRead;
}

function cacheDecodedPng(key: string, png: Buffer): void {
    const previous = decodedPngCache.get(key);
    if (previous) decodedPngCacheBytes -= previous.length;
    decodedPngCache.delete(key);
    decodedPngCache.set(key, png);
    decodedPngCacheBytes += png.length;
    while (decodedPngCache.size > 12 || decodedPngCacheBytes > 64 * 1024 * 1024) {
        const oldest = decodedPngCache.keys().next();
        if (oldest.done) break;
        const value = decodedPngCache.get(oldest.value);
        decodedPngCacheBytes -= value?.length || 0;
        decodedPngCache.delete(oldest.value);
    }
}

/** Parse and cache PKGV table-of-contents with O(1) lowercase lookup. */
export function parsePkgHeader(pkgPath: string): {
    dataStart: number;
    entries: PkgEntry[];
    entryMap: Map<string, PkgEntry>;
} | null {
    const cacheKey = pkgPath.toLowerCase();
    let mtimeMs = 0;
    try {
        mtimeMs = fs.statSync(pkgPath).mtimeMs;
        const cached = pkgHeaderCache.get(cacheKey);
        if (cached && Math.abs(cached.mtimeMs - mtimeMs) < 1) {
            return { dataStart: cached.dataStart, entries: cached.entries, entryMap: cached.entryMap };
        }
    } catch {
        return null;
    }

    const fd = fs.openSync(pkgPath, "r");
    try {
        const maxHeaderBytes = 8 * 1024 * 1024;
        let hdr = Buffer.allocUnsafe(128 * 1024);
        let bytesRead = readSyncAt(fd, hdr, 0, hdr.length, 0);
        for (;;) {
            if (bytesRead < 16) return null;
            let pos = 0;
            const vLen = hdr.readUInt32LE(pos);
            pos += 4;
            if (vLen > 32) return null;
            if (pos + vLen + 4 > bytesRead) {
                if (bytesRead < hdr.length || hdr.length >= maxHeaderBytes) return null;
                const next = Buffer.allocUnsafe(Math.min(hdr.length * 8, maxHeaderBytes));
                hdr.copy(next, 0, 0, bytesRead);
                const previousLength = hdr.length;
                hdr = next;
                bytesRead += readSyncAt(fd, hdr, bytesRead, hdr.length - bytesRead, bytesRead);
                if (hdr.length <= previousLength) return null;
                continue;
            }
            const ver = hdr.toString("ascii", pos, pos + vLen);
            if (!ver.startsWith("PKGV")) return null;
            pos += vLen;
            const count = hdr.readUInt32LE(pos);
            pos += 4;
            if (count > 0x100000) return null;
            const entries: PkgEntry[] = [];
            const entryMap = new Map<string, PkgEntry>();
            let truncated = false;
            for (let i = 0; i < count; i++) {
                if (pos + 4 > bytesRead) {
                    truncated = true;
                    break;
                }
                const nLen = hdr.readUInt32LE(pos);
                pos += 4;
                if (nLen > 1024) return null;
                if (pos + nLen + 8 > bytesRead) {
                    truncated = true;
                    break;
                }
                const name = hdr.toString("utf8", pos, pos + nLen);
                pos += nLen;
                const offset = hdr.readUInt32LE(pos);
                pos += 4;
                const size = hdr.readUInt32LE(pos);
                pos += 4;
                const item: PkgEntry = { name, offset, size };
                entries.push(item);
                entryMap.set(name.toLowerCase(), item);
            }
            if (!truncated) {
                setBoundedCache(pkgHeaderCache, cacheKey, { mtimeMs, dataStart: pos, entries, entryMap }, 24);
                return { dataStart: pos, entries, entryMap };
            }
            if (bytesRead < hdr.length || hdr.length >= maxHeaderBytes) return null;
            const next = Buffer.allocUnsafe(Math.min(hdr.length * 8, maxHeaderBytes));
            hdr.copy(next, 0, 0, bytesRead);
            const previousLength = hdr.length;
            hdr = next;
            bytesRead += readSyncAt(fd, hdr, bytesRead, hdr.length - bytesRead, bytesRead);
            if (hdr.length <= previousLength) return null;
        }
    } finally {
        fs.closeSync(fd);
    }
}

async function parsePkgHeaderAsync(
    pkgPath: string,
    handle: Awaited<ReturnType<typeof fs.promises.open>>,
    mtimeMs: number
): Promise<{ dataStart: number; entries: PkgEntry[]; entryMap: Map<string, PkgEntry>; } | null> {
    const cacheKey = pkgPath.toLowerCase();
    const cached = pkgHeaderCache.get(cacheKey);
    if (cached && Math.abs(cached.mtimeMs - mtimeMs) < 1) {
        return { dataStart: cached.dataStart, entries: cached.entries, entryMap: cached.entryMap };
    }

    const maxHeaderBytes = 8 * 1024 * 1024;
    let hdr = Buffer.allocUnsafe(128 * 1024);
    let bytesRead = await readAsyncAt(handle, hdr, 0, hdr.length, 0);
    for (;;) {
        if (bytesRead < 16) return null;
        let pos = 0;
        const versionLength = hdr.readUInt32LE(pos);
        pos += 4;
        if (versionLength > 32) return null;
        if (pos + versionLength + 4 > bytesRead) {
            if (bytesRead < hdr.length || hdr.length >= maxHeaderBytes) return null;
        } else {
            const version = hdr.toString("ascii", pos, pos + versionLength);
            if (!version.startsWith("PKGV")) return null;
            pos += versionLength;
            const count = hdr.readUInt32LE(pos);
            pos += 4;
            if (count > 0x100000) return null;
            const entries: PkgEntry[] = [];
            const entryMap = new Map<string, PkgEntry>();
            let needsMore = false;
            for (let i = 0; i < count; i++) {
                if (pos + 4 > bytesRead) {
                    needsMore = true;
                    break;
                }
                const nameLength = hdr.readUInt32LE(pos);
                pos += 4;
                if (nameLength > 1024) return null;
                if (pos + nameLength + 8 > bytesRead) {
                    needsMore = true;
                    break;
                }
                const name = hdr.toString("utf8", pos, pos + nameLength);
                pos += nameLength;
                const offset = hdr.readUInt32LE(pos);
                pos += 4;
                const size = hdr.readUInt32LE(pos);
                pos += 4;
                const item: PkgEntry = { name, offset, size };
                entries.push(item);
                entryMap.set(name.toLowerCase(), item);
            }
            if (!needsMore) {
                setBoundedCache(pkgHeaderCache, cacheKey, { mtimeMs, dataStart: pos, entries, entryMap }, 24);
                return { dataStart: pos, entries, entryMap };
            }
            if (bytesRead < hdr.length || hdr.length >= maxHeaderBytes) return null;
        }

        const nextLength = Math.min(hdr.length * 8, maxHeaderBytes);
        if (nextLength <= hdr.length) return null;
        const next = Buffer.allocUnsafe(nextLength);
        hdr.copy(next, 0, 0, bytesRead);
        const previousBytesRead = bytesRead;
        hdr = next;
        bytesRead += await readAsyncAt(handle, hdr, previousBytesRead, hdr.length - previousBytesRead, previousBytesRead);
        if (bytesRead <= previousBytesRead) return null;
    }
}

function parseTexHeaderBuffer(buf: Buffer, entrySize: number, readLen: number): TexHeaderInfo | null {
    if (readLen < 48) return null;
    let p = 0;
    const readZStr = () => {
        let e = p;
        while (e < readLen && buf[e] !== 0) e++;
        const s = buf.toString("ascii", p, e);
        p = e + 1;
        return s;
    };

    const tv = readZStr();
    const ti = readZStr();
    if (!tv.startsWith("TEXV") || !ti.startsWith("TEXI") || p + 28 >= readLen) return null;

    const format = buf.readUInt32LE(p); p += 4;
    p += 4; // flags
    p += 8; // texW, texH
    const imgW = buf.readUInt32LE(p); p += 4;
    const imgH = buf.readUInt32LE(p); p += 4;
    p += 4; // unk

    const tb = readZStr();
    if (!tb.startsWith("TEXB") || p + 16 >= readLen) return null;

    p += 4; // image count
    if (tb === "TEXB0003") {
        p += 4;
    } else if (tb === "TEXB0004") {
        p += 8;
    }
    if (p + 16 > readLen) return null;

    p += 4; // mipmap count
    const mipW = buf.readUInt32LE(p); p += 4;
    const mipH = buf.readUInt32LE(p); p += 4;

    let isLz4 = 0;
    let uncompSize = 0;
    let byteCount = 0;
    if (tb === "TEXB0001") {
        byteCount = buf.readInt32LE(p); p += 4;
    } else {
        if (p + 12 > readLen) return null;
        isLz4 = buf.readInt32LE(p); p += 4;
        uncompSize = buf.readInt32LE(p); p += 4;
        byteCount = buf.readInt32LE(p); p += 4;
    }

    const head = buf.subarray(p, Math.min(readLen, p + 16));
    let kind: TexHeaderInfo["kind"] = "raw";
    if (head.length >= 8 && head.subarray(4, 8).toString("ascii") === "ftyp") {
        kind = "mp4";
    } else if (head.length >= 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
        kind = "png";
    } else if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
        kind = "jpg";
    } else if (head.length >= 12 && head.subarray(0, 4).toString("ascii") === "RIFF" && head.subarray(8, 12).toString("ascii") === "WEBP") {
        kind = "webp";
    }

    return {
        format,
        imgW,
        imgH,
        mipW,
        mipH,
        isLz4,
        uncompSize,
        byteCount: byteCount > 0 ? byteCount : Math.max(0, entrySize - p),
        payloadRel: p,
        kind
    };
}

function inspectTexHeaderInto(fd: number, absStart: number, entrySize: number, buf: Buffer): TexHeaderInfo | null {
    const readLen = Math.min(entrySize, 256);
    if (readLen < 48) return null;
    if (buf.length < readLen || readSyncAt(fd, buf, 0, readLen, absStart) !== readLen) return null;
    return parseTexHeaderBuffer(buf, entrySize, readLen);
}

async function inspectTexHeaderAsync(
    handle: Awaited<ReturnType<typeof fs.promises.open>>,
    absStart: number,
    entrySize: number
): Promise<TexHeaderInfo | null> {
    const readLen = Math.min(entrySize, 256);
    if (readLen < 48) return null;
    const buf = Buffer.allocUnsafe(readLen);
    if (await readAsyncAt(handle, buf, 0, readLen, absStart) !== readLen) return null;
    return parseTexHeaderBuffer(buf, entrySize, readLen);
}

function isTexEntryWithinLimits(payloadBytes: number, info: TexHeaderInfo): boolean {
    const mipW = Math.floor(info.mipW);
    const mipH = Math.floor(info.mipH);
    const outW = Math.min(Math.floor(info.imgW || mipW), mipW);
    const outH = Math.min(Math.floor(info.imgH || mipH), mipH);
    const rawBytes = info.isLz4 === 1 && info.uncompSize > 0 ? Math.floor(info.uncompSize) : payloadBytes;
    if (payloadBytes <= 0 || !Number.isSafeInteger(rawBytes) || rawBytes < 0) return false;
    if (mipW <= 0 || mipH <= 0 || outW <= 0 || outH <= 0 || mipW > 8192 || mipH > 8192 || outW > 8192 || outH > 8192) return false;
    const rgbaBytes = outW * outH * 4;
    const scanBytes = (outW * 4 + 1) * outH;
    const downsampleBytes = outW > 3840 || outH > 2400
        ? Math.max(1, Math.floor(outW / 2)) * Math.max(1, Math.floor(outH / 2)) * 4
        : 0;
    return payloadBytes + rawBytes + rgbaBytes + scanBytes * 3 + downsampleBytes + 32 <= 128 * 1024 * 1024;
}

/** Inspect a TEXV/TEXI/TEXB header inside an open PKGV descriptor. */
export function inspectTexHeader(fd: number, absStart: number, entrySize: number): TexHeaderInfo | null {
    const readLen = Math.min(entrySize, 256);
    if (readLen < 48) return null;
    return inspectTexHeaderInto(fd, absStart, entrySize, Buffer.allocUnsafe(readLen));
}

/** Resolve the highest-scoring primary visual asset (embedded MP4 or main TEX) from scene.pkg. */
export function resolvePrimarySceneAsset(pkgPath: string): SceneFullAsset | null {
    try {
        const stat = fs.statSync(pkgPath);
        const cacheKey = pkgPath.toLowerCase();
        const cached = sceneAssetCache.get(cacheKey);
        if (cached && cached.mtimeMs === stat.mtimeMs) return cached.asset;

        const pkg = parsePkgHeader(pkgPath);
        if (!pkg) {
            setBoundedCache(sceneAssetCache, cacheKey, { mtimeMs: stat.mtimeMs, asset: null }, 256);
            return null;
        }

        const { entryMap } = pkg;
        const fd = fs.openSync(pkgPath, "r");
        try {
            let canvasW = 1920;
            let canvasH = 1080;
            const preferredTexOrder: string[] = [];
            const jsonCache = new Map<string, Record<string, any> | null>();
            const readJsonEntry = (entry: PkgEntry): Record<string, any> | null => {
                const key = entry.name.toLowerCase();
                if (jsonCache.has(key)) return jsonCache.get(key) || null;
                let parsed: Record<string, any> | null = null;
                try {
                    const buf = Buffer.allocUnsafe(entry.size);
                    if (readSyncAt(fd, buf, 0, entry.size, pkg.dataStart + entry.offset) === entry.size) {
                        const value = JSON.parse(buf.toString("utf8")) as unknown;
                        if (value && typeof value === "object" && !Array.isArray(value)) {
                            parsed = value as Record<string, any>;
                        }
                    }
                } catch {
                    // Keep malformed entries cached as null to avoid rereading them.
                }
                jsonCache.set(key, parsed);
                return parsed;
            };

            const sjEntry = entryMap.get("scene.json");
            if (sjEntry && sjEntry.size < 512 * 1024) {
                try {
                    const sj = readJsonEntry(sjEntry);
                    if (!sj) throw new Error("Invalid scene JSON");
                    canvasW = Number(sj.general?.orthogonalprojection?.width) || 1920;
                    canvasH = Number(sj.general?.orthogonalprojection?.height) || 1080;
                    const objs = Array.isArray(sj.objects) ? sj.objects : [];
                    for (const obj of objs) {
                        if (!obj || obj.visible === false || typeof obj.image !== "string") continue;
                        if (/solidlayer|particle|effect/i.test(obj.image)) continue;
                        const modelEntry = entryMap.get(obj.image.toLowerCase());
                        if (!modelEntry || modelEntry.size > 64 * 1024) continue;
                        try {
                            const modelJson = readJsonEntry(modelEntry);
                            if (!modelJson) continue;
                            const matPath = modelJson.material;
                            if (typeof matPath !== "string") continue;
                            const matEntry = entryMap.get(matPath.toLowerCase());
                            if (!matEntry || matEntry.size > 64 * 1024) continue;
                            const matJson = readJsonEntry(matEntry);
                            if (!matJson) continue;
                            const texName = matJson.passes?.[0]?.textures?.[0];
                            if (typeof texName === "string") {
                                preferredTexOrder.push(`materials/${texName}.tex`.toLowerCase());
                            }
                        } catch {
                            // ignore malformed model/material
                        }
                    }
                } catch {
                    // ignore malformed scene.json
                }
            }

            const preferredTexIndex = new Map<string, number>();
            for (let i = 0; i < preferredTexOrder.length; i++) {
                const key = preferredTexOrder[i];
                if (!preferredTexIndex.has(key)) preferredTexIndex.set(key, i);
            }
            const texCandidates = pkg.entries
                .filter(e =>
                    e.name.toLowerCase().endsWith(".tex")
                    && !/\/(masks|effects|particle)\//i.test(e.name)
                    && e.size > 50_000
                )
                .sort((a, b) => {
                    const idxA = preferredTexIndex.get(a.name.toLowerCase()) ?? -1;
                    const idxB = preferredTexIndex.get(b.name.toLowerCase()) ?? -1;
                    if (idxA !== -1 || idxB !== -1) {
                        if (idxA === -1) return 1;
                        if (idxB === -1) return -1;
                        return idxA - idxB;
                    }
                    return b.size - a.size;
                });

            let best: SceneFullAsset | null = null;
            let bestScore = -1;
            const texHeaderBuffer = Buffer.allocUnsafe(256);

            for (const cand of texCandidates.slice(0, 6)) {
                const absStart = pkg.dataStart + cand.offset;
                const info = inspectTexHeaderInto(fd, absStart, cand.size, texHeaderBuffer);
                if (!info) continue;
                const w = info.imgW || info.mipW;
                const h = info.imgH || info.mipH;
                if (w < 640 || h < 360) continue;
                if (info.kind === "raw" && ![0, 4, 6, 7, 8, 9].includes(info.format)) continue;

                let score = 0;
                if (info.kind === "mp4") score += 1000;
                else if (info.kind === "png" || info.kind === "jpg" || info.kind === "webp") score += 600;
                else score += 300;

                const prefIdx = preferredTexIndex.get(cand.name.toLowerCase()) ?? -1;
                if (prefIdx === 0) score += 250;
                else if (prefIdx > 0) score += 120;

                const ratioDiff = Math.abs(w / h - canvasW / canvasH);
                if (ratioDiff < 0.15) score += 150;
                if (w >= 1920) score += 80;

                if (score > bestScore) {
                    bestScore = score;
                    const payloadAbs = absStart + info.payloadRel;
                    best = {
                        entryName: cand.name,
                        mediaKind: info.kind === "mp4" ? "video" : "image",
                        kind: info.kind,
                        byteStart: payloadAbs,
                        byteEnd: payloadAbs + info.byteCount - 1,
                        byteLength: info.byteCount,
                        width: w,
                        height: h
                    };
                }
            }

            setBoundedCache(sceneAssetCache, cacheKey, { mtimeMs: stat.mtimeMs, asset: best }, 256);
            return best;
        } finally {
            fs.closeSync(fd);
        }
    } catch {
        return null;
    }
}

/** Resolve the largest bundled BGM audio track inside scene.pkg. */
export function resolvePrimarySceneAudio(pkgPath: string): SceneAudioAsset | null {
    try {
        const stat = fs.statSync(pkgPath);
        const cacheKey = pkgPath.toLowerCase();
        const cached = sceneAudioCache.get(cacheKey);
        if (cached && cached.mtimeMs === stat.mtimeMs) return cached.asset;

        const pkg = parsePkgHeader(pkgPath);
        if (!pkg) {
            setBoundedCache(sceneAudioCache, cacheKey, { mtimeMs: stat.mtimeMs, asset: null }, 256);
            return null;
        }

        const audioCands = pkg.entries
            .filter(e => {
                const low = e.name.toLowerCase();
                return (low.endsWith(".mp3") || low.endsWith(".ogg") || low.endsWith(".wav")) && e.size > 20_000;
            })
            .sort((a, b) => b.size - a.size);

        let result: SceneAudioAsset | null = null;
        if (audioCands.length > 0) {
            const top = audioCands[0];
            const ext = path.extname(top.name).toLowerCase();
            const kind: SceneAudioAsset["kind"] = ext === ".ogg" ? "ogg" : ext === ".wav" ? "wav" : "mp3";
            const byteStart = pkg.dataStart + top.offset;
            const byteEnd = byteStart + top.size - 1;
            if (byteEnd < stat.size) {
                result = { entryName: top.name, kind, byteStart, byteEnd };
            }
        }
        setBoundedCache(sceneAudioCache, cacheKey, { mtimeMs: stat.mtimeMs, asset: result }, 256);
        return result;
    } catch {
        return null;
    }
}

/** Decode and LRU-cache a raw TEX entry from scene.pkg as PNG. */
export function getDecodedPngFromPkg(pkgPath: string, entryName: string): Buffer | null {
    const key = `${pkgPath.toLowerCase()}::${entryName.toLowerCase()}`;
    const cached = decodedPngCache.get(key);
    if (cached) {
        decodedPngCache.delete(key);
        decodedPngCache.set(key, cached);
        return cached;
    }

    const pkg = parsePkgHeader(pkgPath);
    if (!pkg) return null;
    const entry = pkg.entryMap.get(entryName.toLowerCase());
    if (!entry) return null;

    const fd = fs.openSync(pkgPath, "r");
    try {
        const absStart = pkg.dataStart + entry.offset;
        const info = inspectTexHeader(fd, absStart, entry.size);
        if (!info || info.byteCount <= 0 || info.payloadRel < 0 || info.payloadRel + info.byteCount > entry.size
            || !isTexEntryWithinLimits(info.byteCount, info)) return null;

        const payload = Buffer.allocUnsafe(info.byteCount);
        fs.readSync(fd, payload, 0, info.byteCount, absStart + info.payloadRel);

        const png = decodeTexPayloadToPng(payload, info);
        if (!png) return null;
        cacheDecodedPng(key, png);
        return png;
    } finally {
        fs.closeSync(fd);
    }
}

async function readDecodedPngFromPkgAsync(pkgPath: string, entryName: string, key: string): Promise<Buffer | null> {
    let handle: Awaited<ReturnType<typeof fs.promises.open>> | null = null;
    try {
        handle = await fs.promises.open(pkgPath, "r");
        const stat = await handle.stat();
        const pkg = await parsePkgHeaderAsync(pkgPath, handle, stat.mtimeMs);
        if (!pkg) return null;
        const entry = pkg.entryMap.get(entryName.toLowerCase());
        if (!entry) return null;

        const absStart = pkg.dataStart + entry.offset;
        const info = await inspectTexHeaderAsync(handle, absStart, entry.size);
        if (!info || info.byteCount <= 0 || info.payloadRel < 0 || info.payloadRel + info.byteCount > entry.size
            || !isTexEntryWithinLimits(info.byteCount, info)) return null;

        const payload = Buffer.allocUnsafe(info.byteCount);
        if (await readAsyncAt(handle, payload, 0, info.byteCount, absStart + info.payloadRel) !== info.byteCount) return null;
        const png = await decodeTexPayloadToPngAsync(payload, info);
        if (!png) return null;
        cacheDecodedPng(key, png);
        return png;
    } catch {
        return null;
    } finally {
        await handle?.close().catch(() => undefined);
    }
}

/** Async TEX decode path for HTTP requests, with duplicate decode coalescing. */
export function getDecodedPngFromPkgAsync(pkgPath: string, entryName: string): Promise<Buffer | null> {
    const key = `${pkgPath.toLowerCase()}::${entryName.toLowerCase()}`;
    const cached = decodedPngCache.get(key);
    if (cached) {
        decodedPngCache.delete(key);
        decodedPngCache.set(key, cached);
        return Promise.resolve(cached);
    }

    const pending = decodedPngInFlight.get(key);
    if (pending) return pending;
    const job = readDecodedPngFromPkgAsync(pkgPath, entryName, key)
        .finally(() => decodedPngInFlight.delete(key));
    decodedPngInFlight.set(key, job);
    return job;
}

/** Scan a GIF header/blocks quickly to detect multi-frame animations. */
export function checkAnimatedGif(filePath: string): boolean {
    if (!filePath || !filePath.toLowerCase().endsWith(".gif") || !fs.existsSync(filePath)) return false;
    const key = filePath.toLowerCase();
    const cached = animatedGifCache.get(key);
    if (cached !== undefined) return cached;
    let fd = -1;
    try {
        fd = fs.openSync(filePath, "r");
        const chunkSize = 65536;
        const maxScanBytes = 2 * 1024 * 1024;
        const buf = Buffer.allocUnsafe(chunkSize + 3);
        let carry = 0;
        let scanned = 0;
        let frames = 0;
        let checkedHeader = false;

        while (scanned < maxScanBytes) {
            const read = fs.readSync(fd, buf, carry, chunkSize, scanned);
            if (read <= 0) break;
            const total = carry + read;
            if (!checkedHeader) {
                checkedHeader = true;
                if (total < 6 || buf.subarray(0, 3).toString("ascii") !== "GIF") {
                    setBoundedCache(animatedGifCache, key, false, 512);
                    return false;
                }
            }
            const limit = total - 3;
            for (let i = 0; i <= limit; i++) {
                if (buf[i] === 0x21 && buf[i + 1] === 0xf9 && buf[i + 2] === 0x04) {
                    frames++;
                    if (frames >= 2) {
                        setBoundedCache(animatedGifCache, key, true, 512);
                        return true;
                    }
                }
            }
            scanned += read;
            if (total >= 3) {
                buf.copy(buf, 0, total - 3, total);
                carry = 3;
            }
        }
    } catch {
        // ignore read error
    } finally {
        if (fd >= 0) {
            try { fs.closeSync(fd); } catch { /* ignore */ }
        }
    }
    setBoundedCache(animatedGifCache, key, false, 512);
    return false;
}

export function clearPkgReaderCaches(): void {
    animatedGifCache.clear();
    decodedPngCache.clear();
    decodedPngCacheBytes = 0;
    sceneAssetCache.clear();
    sceneAudioCache.clear();
    pkgHeaderCache.clear();
}
