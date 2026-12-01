/*
 * Equicord UserPlugin: VideoWallpaper (Zero-Copy MP4 Faststart VFS)
 * Adapted from an upstream MP4 VFS implementation (MIT)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import fs from "node:fs";
import path from "node:path";

const MP4_VFS_MAX_MOOV_BYTES = 8 * 1024 * 1024;
const VFS_CACHE_MAX_ENTRIES = 32;
const VFS_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const TOP_BOX_MAX = 64;
const HEADER_PROBE = 16;
const VFS_EXTS = new Set([".mp4", ".m4v", ".mov"]);
const BAIL_MARKERS = ["moof", "mvex", "traf", "tfhd", "tfdt", "trun", "saio", "senc", "mfra", "tfra"]
    .map(tag => Buffer.from(tag, "latin1"));

export interface Mp4VfsSegment {
    vStart: number;
    len: number;
    srcStart: number;
    buf: Buffer | null;
}

export interface Mp4VfsLayout {
    kind: "virtual" | "plain" | "none";
    size?: number;
    moovBytes?: number;
    segments?: Mp4VfsSegment[];
}

interface TopBox {
    start: number;
    size: number;
    header: number;
    end: number;
    type: string;
}

function boxAt(buf: Buffer, off: number, limit: number): TopBox | null {
    if (off + 8 > limit) return null;
    const size32 = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    let size = size32;
    let header = 8;
    if (size32 === 1) {
        if (off + 16 > limit) return null;
        size = Number(buf.readBigUInt64BE(off + 8));
        header = 16;
    } else if (size32 === 0) {
        size = limit - off;
    }
    if (!Number.isSafeInteger(size) || size < header || off + size > limit) return null;
    return { start: off, size, header, end: off + size, type };
}

function listBoxes(buf: Buffer, start: number, end: number): TopBox[] | null {
    const out: TopBox[] = [];
    let off = start;
    while (off < end) {
        const box = boxAt(buf, off, end);
        if (!box) return null;
        out.push(box);
        off = box.end;
    }
    return off === end ? out : null;
}

function childBox(buf: Buffer, parent: TopBox, type: string): TopBox | null {
    const kids = listBoxes(buf, parent.start + parent.header, parent.end);
    if (!kids) return null;
    return kids.find(b => b.type === type) || null;
}

function listTopBoxes(fd: number, fileSize: number): TopBox[] | null {
    const head = Buffer.alloc(HEADER_PROBE);
    const out: TopBox[] = [];
    let off = 0;
    while (off < fileSize) {
        const n = fs.readSync(fd, head, 0, HEADER_PROBE, off);
        if (n < 8) return null;
        const size32 = head.readUInt32BE(0);
        const type = head.toString("latin1", 4, 8);
        let boxSize = size32;
        let header = 8;
        if (size32 === 1) {
            if (n < 16) return null;
            boxSize = Number(head.readBigUInt64BE(8));
            header = 16;
        } else if (size32 === 0) {
            boxSize = fileSize - off;
        }
        if (!Number.isSafeInteger(boxSize) || boxSize < header || off + boxSize > fileSize) return null;
        out.push({ start: off, size: boxSize, header, end: off + boxSize, type });
        off += boxSize;
        if (out.length > TOP_BOX_MAX) return null;
    }
    return off === fileSize ? out : null;
}

interface ChunkOffsetTable {
    wide: boolean;
    count: number;
    entriesStart: number;
}

function chunkOffsetTables(moovBuf: Buffer): ChunkOffsetTable[] | null {
    const moov = boxAt(moovBuf, 0, moovBuf.length);
    if (!moov || moov.type !== "moov") return null;
    const top = listBoxes(moovBuf, moov.start + moov.header, moov.end);
    if (!top) return null;
    const tables: ChunkOffsetTable[] = [];
    for (const trak of top.filter(b => b.type === "trak")) {
        const mdia = childBox(moovBuf, trak, "mdia");
        const minf = mdia ? childBox(moovBuf, mdia, "minf") : null;
        const stbl = minf ? childBox(moovBuf, minf, "stbl") : null;
        if (!stbl) return null;
        const kids = listBoxes(moovBuf, stbl.start + stbl.header, stbl.end);
        if (!kids) return null;
        for (const box of kids) {
            if (box.type !== "stco" && box.type !== "co64") continue;
            const wide = box.type === "co64";
            if (box.size < box.header + 8) return null;
            const count = moovBuf.readUInt32BE(box.start + 12);
            const entriesStart = box.start + 16;
            if (entriesStart + count * (wide ? 8 : 4) > box.end) return null;
            tables.push({ wide, count, entriesStart });
        }
    }
    return tables;
}

function patchMoov(moovBuf: Buffer, tables: ChunkOffsetTable[], delta: number, mdat: TopBox): Buffer | null {
    const out = Buffer.from(moovBuf);
    for (const table of tables) {
        const step = table.wide ? 8 : 4;
        for (let i = 0; i < table.count; i++) {
            const at = table.entriesStart + i * step;
            const prev = table.wide ? Number(out.readBigUInt64BE(at)) : out.readUInt32BE(at);
            if (!(prev >= mdat.start && prev < mdat.end)) return null;
            const next = prev + delta;
            if (table.wide) {
                if (!Number.isSafeInteger(next)) return null;
                out.writeBigUInt64BE(BigInt(next), at);
            } else {
                if (next > 0xffffffff) return null;
                out.writeUInt32BE(next, at);
            }
        }
    }
    return out;
}

const layoutCache = new Map<string, Mp4VfsLayout>();
let cachedMoovBytes = 0;

function pruneLayoutCache() {
    while (layoutCache.size > VFS_CACHE_MAX_ENTRIES || cachedMoovBytes > VFS_CACHE_MAX_BYTES) {
        const oldest = layoutCache.keys().next();
        if (oldest.done) break;
        const item = layoutCache.get(oldest.value);
        cachedMoovBytes -= item?.moovBytes || 0;
        layoutCache.delete(oldest.value);
    }
}

function getCachedLayout(cacheKey: string): Mp4VfsLayout | null {
    const cached = layoutCache.get(cacheKey);
    if (!cached) return null;
    layoutCache.delete(cacheKey);
    layoutCache.set(cacheKey, cached);
    return cached;
}

function rememberLayout(cacheKey: string, layout: Mp4VfsLayout): Mp4VfsLayout {
    const previous = layoutCache.get(cacheKey);
    if (previous) cachedMoovBytes -= previous.moovBytes || 0;
    layoutCache.delete(cacheKey);
    layoutCache.set(cacheKey, layout);
    cachedMoovBytes += layout.moovBytes || 0;
    pruneLayoutCache();
    return layout;
}

/** Analyze MP4 top boxes and synthesize a zero-disk faststart segment table if moov sits after mdat. */
export function getMp4FaststartLayout(filePath: string, stat?: fs.Stats): Mp4VfsLayout {
    const ext = path.extname(filePath).toLowerCase();
    if (!VFS_EXTS.has(ext)) return { kind: "none" };

    let fStat = stat;
    try {
        if (!fStat) fStat = fs.statSync(filePath);
    } catch {
        return { kind: "none" };
    }

    const cacheKey = `${filePath.toLowerCase()}|${fStat.size}|${Math.round(fStat.mtimeMs)}`;
    const cached = getCachedLayout(cacheKey);
    if (cached) return cached;
    if (!fStat.isFile() || fStat.size < HEADER_PROBE) return rememberLayout(cacheKey, { kind: "none" });

    let fd = -1;
    try {
        fd = fs.openSync(filePath, "r");
        const boxes = listTopBoxes(fd, fStat.size);
        if (!boxes) return rememberLayout(cacheKey, { kind: "none" });

        const moov = boxes.find(b => b.type === "moov");
        const mdats = boxes.filter(b => b.type === "mdat");
        if (!moov || mdats.length !== 1) return rememberLayout(cacheKey, { kind: "none" });

        const mdat = mdats[0];
        if (moov.start < mdat.start) {
            const plain: Mp4VfsLayout = { kind: "plain" };
            return rememberLayout(cacheKey, plain);
        }
        if (moov.size > MP4_VFS_MAX_MOOV_BYTES) return rememberLayout(cacheKey, { kind: "none" });

        const moovBuf = Buffer.alloc(moov.size);
        if (fs.readSync(fd, moovBuf, 0, moov.size, moov.start) !== moov.size) return rememberLayout(cacheKey, { kind: "none" });

        const moovHead = boxAt(moovBuf, 0, moovBuf.length);
        if (!moovHead || moovHead.type !== "moov" || moovHead.size !== moov.size) return rememberLayout(cacheKey, { kind: "none" });
        for (const marker of BAIL_MARKERS) {
            if (moovBuf.includes(marker)) return rememberLayout(cacheKey, { kind: "none" });
        }

        const tables = chunkOffsetTables(moovBuf);
        if (!tables || !tables.length) return rememberLayout(cacheKey, { kind: "none" });

        const patchedMoov = patchMoov(moovBuf, tables, moov.size, mdat);
        if (!patchedMoov) return rememberLayout(cacheKey, { kind: "none" });

        const segments: Mp4VfsSegment[] = [];
        let cursor = 0;
        for (const box of boxes) {
            if (box === moov) continue;
            if (box === mdat) {
                segments.push({ vStart: cursor, len: moov.size, srcStart: -1, buf: patchedMoov });
                cursor += moov.size;
            }
            segments.push({ vStart: cursor, len: box.size, srcStart: box.start, buf: null });
            cursor += box.size;
        }
        if (cursor !== fStat.size) return rememberLayout(cacheKey, { kind: "none" });

        const result: Mp4VfsLayout = {
            kind: "virtual",
            size: fStat.size,
            moovBytes: patchedMoov.length,
            segments
        };
        return rememberLayout(cacheKey, result);
    } catch {
        return rememberLayout(cacheKey, { kind: "none" });
    } finally {
        if (fd >= 0) {
            try { fs.closeSync(fd); } catch { /* ignore */ }
        }
    }
}

async function readAt(handle: fs.promises.FileHandle, buffer: Buffer, length: number, position: number): Promise<number> {
    let bytesRead = 0;
    while (bytesRead < length) {
        const result = await handle.read(buffer, bytesRead, length - bytesRead, position + bytesRead);
        if (result.bytesRead <= 0) break;
        bytesRead += result.bytesRead;
    }
    return bytesRead;
}

async function listTopBoxesAsync(handle: fs.promises.FileHandle, fileSize: number): Promise<TopBox[] | null> {
    const head = Buffer.allocUnsafe(HEADER_PROBE);
    const out: TopBox[] = [];
    let off = 0;
    while (off < fileSize) {
        const n = await readAt(handle, head, HEADER_PROBE, off);
        if (n < 8) return null;
        const size32 = head.readUInt32BE(0);
        const type = head.toString("latin1", 4, 8);
        let boxSize = size32;
        let header = 8;
        if (size32 === 1) {
            if (n < 16) return null;
            boxSize = Number(head.readBigUInt64BE(8));
            header = 16;
        } else if (size32 === 0) {
            boxSize = fileSize - off;
        }
        if (!Number.isSafeInteger(boxSize) || boxSize < header || off + boxSize > fileSize) return null;
        out.push({ start: off, size: boxSize, header, end: off + boxSize, type });
        off += boxSize;
        if (out.length > TOP_BOX_MAX) return null;
    }
    return off === fileSize ? out : null;
}

/** Analyze MP4 layout asynchronously for request paths that must not block on file I/O. */
export async function getMp4FaststartLayoutAsync(filePath: string, stat?: fs.Stats): Promise<Mp4VfsLayout> {
    const ext = path.extname(filePath).toLowerCase();
    if (!VFS_EXTS.has(ext)) return { kind: "none" };

    let fStat = stat;
    try {
        if (!fStat) fStat = await fs.promises.stat(filePath);
    } catch {
        return { kind: "none" };
    }

    const cacheKey = `${filePath.toLowerCase()}|${fStat.size}|${Math.round(fStat.mtimeMs)}`;
    const cached = getCachedLayout(cacheKey);
    if (cached) return cached;
    if (!fStat.isFile() || fStat.size < HEADER_PROBE) return rememberLayout(cacheKey, { kind: "none" });

    let handle: fs.promises.FileHandle | null = null;
    try {
        handle = await fs.promises.open(filePath, "r");
        const boxes = await listTopBoxesAsync(handle, fStat.size);
        if (!boxes) return rememberLayout(cacheKey, { kind: "none" });

        const moov = boxes.find(b => b.type === "moov");
        const mdats = boxes.filter(b => b.type === "mdat");
        if (!moov || mdats.length !== 1) return rememberLayout(cacheKey, { kind: "none" });

        const mdat = mdats[0];
        if (moov.start < mdat.start) return rememberLayout(cacheKey, { kind: "plain" });
        if (moov.size > MP4_VFS_MAX_MOOV_BYTES) return rememberLayout(cacheKey, { kind: "none" });

        const moovBuf = Buffer.allocUnsafe(moov.size);
        if (await readAt(handle, moovBuf, moov.size, moov.start) !== moov.size) {
            return rememberLayout(cacheKey, { kind: "none" });
        }

        const moovHead = boxAt(moovBuf, 0, moovBuf.length);
        if (!moovHead || moovHead.type !== "moov" || moovHead.size !== moov.size) {
            return rememberLayout(cacheKey, { kind: "none" });
        }
        for (const marker of BAIL_MARKERS) {
            if (moovBuf.includes(marker)) return rememberLayout(cacheKey, { kind: "none" });
        }

        const tables = chunkOffsetTables(moovBuf);
        if (!tables || !tables.length) return rememberLayout(cacheKey, { kind: "none" });

        const patchedMoov = patchMoov(moovBuf, tables, moov.size, mdat);
        if (!patchedMoov) return rememberLayout(cacheKey, { kind: "none" });

        const segments: Mp4VfsSegment[] = [];
        let cursor = 0;
        for (const box of boxes) {
            if (box === moov) continue;
            if (box === mdat) {
                segments.push({ vStart: cursor, len: moov.size, srcStart: -1, buf: patchedMoov });
                cursor += moov.size;
            }
            segments.push({ vStart: cursor, len: box.size, srcStart: box.start, buf: null });
            cursor += box.size;
        }
        if (cursor !== fStat.size) return rememberLayout(cacheKey, { kind: "none" });

        return rememberLayout(cacheKey, {
            kind: "virtual",
            size: fStat.size,
            moovBytes: patchedMoov.length,
            segments
        });
    } catch {
        return rememberLayout(cacheKey, { kind: "none" });
    } finally {
        if (handle) {
            try { await handle.close(); } catch { /* ignore */ }
        }
    }
}
