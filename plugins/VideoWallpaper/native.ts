/*
 * Equicord UserPlugin: VideoWallpaper (Native Wallpaper Engine Bridge)
 * Copyright (c) 2026 talya1412 & contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { CspPolicies, ImageMediaAndCssSrc } from "@main/csp";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes, createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import zlib from "node:zlib";
import type { IpcMainInvokeEvent } from "electron";
import sceneLiveHtml from "file://./sceneLive.html?minify";
import sceneRunnerJs from "file://./sceneRunner.js?minify";
import texDecoderWasmBase64 from "file://./texDecoder.wasm?base64";
import webwallglBundleJs from "file://./webwallgl.global.min.js";
import weFocusGuardJs from "file://./weFocusGuard.js?minify";
import weWebShimJs from "file://./weWebShim.js";
import { getMp4FaststartLayout, type Mp4VfsLayout } from "./mp4Vfs";

// Allow local loopback streaming for Wallpaper Engine MP4/WebM/PNG/GIF videos, images, Web HTML frames, and local WASAPI audio spectrum.
CspPolicies["http://127.0.0.1:*"] = [...ImageMediaAndCssSrc, "frame-src", "connect-src"];

const execFileAsync = promisify(execFile);

const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".m4v", ".mkv", ".ogv"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif"]);
const SLIDE_SWITCH_MS: Record<number, number> = {
    1: 60_000,
    2: 300_000,
    3: 600_000,
    4: 1_800_000,
    5: 3_600_000
};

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
    ".jpeg": "image/jpeg",
    ".bmp": "image/bmp",
    ".avif": "image/avif"
};

export interface WePropertyOption {
    label: string;
    value: boolean | number | string;
    condition?: string;
}

export interface WePropertyDescriptor {
    key: string;
    type: "bool" | "slider" | "combo" | "color" | "textinput" | "text";
    label: string;
    value: boolean | number | string;
    defaultValue: boolean | number | string;
    order: number;
    condition?: string;
    min?: number;
    max?: number;
    step?: number;
    precision?: number;
    options?: WePropertyOption[];
}

export interface WallpaperEngineImportedSettings {
    schemeColor?: string;
    rawProperties?: Record<string, boolean | number | string>;
    propertiesSchema?: WePropertyDescriptor[];
}

export interface WallpaperEngineItem {
    id: string;
    title: string;
    weType: string;
    mediaKind: "video" | "image" | "web" | "unsupported";
    mediaPath: string;
    streamUrl: string;
    previewPath: string;
    previewUrl: string;
    hasAnimatedPreview: boolean;
    hasEmbeddedMp4: boolean;
    webUrl?: string;
    sceneLiveUrl?: string;
    sceneFullKind?: "video" | "image";
    sceneFullUrl?: string;
    sceneAudioUrl?: string;
    sceneResolution?: string;
    slides?: string[];
    slideUrls?: string[];
    slideIntervalMs?: number | null;
    fileSize: number;
    folderPath: string;
    isActive: boolean;
    importedSettings: WallpaperEngineImportedSettings;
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

interface PkgEntry {
    name: string;
    offset: number;
    size: number;
}

interface TexHeaderInfo {
    format: number;
    imgW: number;
    imgH: number;
    mipW: number;
    mipH: number;
    isLz4: number;
    uncompSize: number;
    byteCount: number;
    payloadRel: number;
    kind: "mp4" | "png" | "jpg" | "webp" | "raw";
}

interface SceneFullAsset {
    entryName: string;
    mediaKind: "video" | "image";
    kind: "mp4" | "png" | "jpg" | "webp" | "raw";
    byteStart: number;
    byteEnd: number;
    byteLength: number;
    width: number;
    height: number;
}

interface SceneAudioAsset {
    entryName: string;
    kind: "mp3" | "ogg" | "wav";
    byteStart: number;
    byteEnd: number;
}

const SERVER_TOKEN = randomBytes(24).toString("hex");
let serverPort: number | null = null;
let serverStartPromise: Promise<number> | null = null;
let cachedDiscovery: { key: string; at: number; paths: DiscoveredPaths | null; } | null = null;
const discoveryInFlight = new Map<string, Promise<DiscoveredPaths | null>>();
interface WebFolderEntry {
    baseDir: string;
    entryRel: string;
    rawProperties?: Record<string, boolean | number | string>;
}

const allowedRootsRegistry = new Set<string>();
const webFolderRegistry = new Map<string, WebFolderEntry>();
const sceneFolderRegistry = new Map<string, string>();
const animatedGifCache = new Map<string, boolean>();
const decodedPngCache = new Map<string, Buffer>();
const sceneAssetCache = new Map<string, { mtimeMs: number; asset: SceneFullAsset | null; }>();
const sceneAudioCache = new Map<string, { mtimeMs: number; asset: SceneAudioAsset | null; }>();
const projectJsonCache = new Map<string, { mtimeMs: number; proj: Record<string, any>; }>();
const pkgHeaderCache = new Map<string, { mtimeMs: number; dataStart: number; entries: PkgEntry[]; entryMap: Map<string, PkgEntry>; }>();
const weConfigCache = new Map<string, { mtimeMs: number; parsed: ParsedWeConfig; }>();
const webHtmlCache = new Map<string, { mtimeMs: number; propsSig: string; buf: Buffer; }>();
let activeWeAssetsDir: string | null = null;
let weAssetsNamesCache: { dir: string; at: number; names: string[]; } | null = null;

function setBoundedCache<K, V>(map: Map<K, V>, key: K, val: V, maxSize: number): void {
    if (map.has(key)) {
        map.delete(key);
    } else if (map.size >= maxSize) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
    }
    map.set(key, val);
}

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

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        t[n] = c >>> 0;
    }
    return t;
})();

function crc32(buf: Buffer, initial = 0): number {
    if (typeof (zlib as any).crc32 === "function") {
        return ((zlib as any).crc32(buf, initial >>> 0) as number) >>> 0;
    }
    let c = (initial ^ 0xffffffff) >>> 0;
    for (let i = 0; i < buf.length; i++) {
        c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

interface TexWasmExports {
    memory: WebAssembly.Memory;
    wasm_reset(): void;
    wasm_alloc(bytes: number): number;
    wasm_decode_tex_rgba(
        inPtr: number,
        inLen: number,
        isLz4: number,
        uncompSize: number,
        format: number,
        mipW: number,
        mipH: number,
        imgW: number,
        imgH: number,
        outMetaPtr: number
    ): number;
    wasm_prepare_png_scanlines(rgbaPtr: number, width: number, height: number): number;
    wasm_crc32(ptr: number, len: number, initial: number): number;
    wasm_downsample_rgba(srcPtr: number, srcW: number, srcH: number, dstW: number, dstH: number): number;
    wasm_analyze_dominant_color(rgbaPtr: number, width: number, height: number, outMetaPtr: number): number;
    wasm_generate_sdf_lens_rgba(width: number, height: number, radius: number, bezel: number, gravStrength: number): number;
}

let texWasmExports: TexWasmExports | null | undefined;
const MAX_WASM_MEMORY_BYTES = 128 * 1024 * 1024;

function getTexWasm(): TexWasmExports | null {
    if (texWasmExports !== undefined) {
        if (texWasmExports && texWasmExports.memory.buffer.byteLength > MAX_WASM_MEMORY_BYTES) {
            texWasmExports = undefined;
        } else {
            return texWasmExports;
        }
    }
    try {
        if (!texDecoderWasmBase64) {
            texWasmExports = null;
            return null;
        }
        const bytes = Buffer.from(texDecoderWasmBase64, "base64");
        const mod = new WebAssembly.Module(bytes);
        const inst = new WebAssembly.Instance(mod, {});
        texWasmExports = inst.exports as unknown as TexWasmExports;
        return texWasmExports;
    } catch {
        texWasmExports = null;
        return null;
    }
}

function makePngChunk(type: string, data: Buffer, wasm?: TexWasmExports | null): Buffer {
    const out = Buffer.allocUnsafe(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 4, "ascii");
    if (data.length > 0) data.copy(out, 8);
    const typeAndData = out.subarray(4, 8 + data.length);
    let crcVal: number;
    if (typeof (zlib as any).crc32 === "function") {
        crcVal = ((zlib as any).crc32(typeAndData) as number) >>> 0;
    } else if (wasm && typeAndData.length <= 256 * 1024) {
        const ptr = wasm.wasm_alloc(typeAndData.length);
        if (ptr) {
            new Uint8Array(wasm.memory.buffer, ptr, typeAndData.length).set(typeAndData);
            crcVal = wasm.wasm_crc32(ptr, typeAndData.length, 0) >>> 0;
        } else {
            crcVal = crc32(typeAndData);
        }
    } else {
        crcVal = crc32(typeAndData);
    }
    out.writeUInt32BE(crcVal, 8 + data.length);
    return out;
}

function decodeTexToPngWithWasm(payload: Buffer, info: TexHeaderInfo): Buffer | null {
    const wasm = getTexWasm();
    if (!wasm || payload.length === 0) return null;
    try {
        wasm.wasm_reset();
        const inPtr = wasm.wasm_alloc(payload.length);
        const metaPtr = wasm.wasm_alloc(12);
        if (!inPtr || !metaPtr) return null;
        new Uint8Array(wasm.memory.buffer, inPtr, payload.length).set(payload);

        let rgbaPtr = wasm.wasm_decode_tex_rgba(
            inPtr,
            payload.length,
            info.isLz4,
            info.uncompSize,
            info.format,
            info.mipW,
            info.mipH,
            info.imgW,
            info.imgH,
            metaPtr
        );
        if (!rgbaPtr) return null;

        const meta = new Uint32Array(wasm.memory.buffer, metaPtr, 3);
        let outW = meta[0];
        let outH = meta[1];
        if (!outW || !outH) return null;

        if ((outW > 3840 || outH > 2400) && wasm.wasm_downsample_rgba) {
            const dw = Math.max(1, outW >> 1);
            const dh = Math.max(1, outH >> 1);
            const downPtr = wasm.wasm_downsample_rgba(rgbaPtr, outW, outH, dw, dh);
            if (downPtr) {
                rgbaPtr = downPtr;
                outW = dw;
                outH = dh;
            }
        }

        const scanPtr = wasm.wasm_prepare_png_scanlines(rgbaPtr, outW, outH);
        if (!scanPtr) return null;
        const scanLen = (outW * 4 + 1) * outH;
        const scanSlice = Buffer.from(wasm.memory.buffer, scanPtr, scanLen);
        const idat = zlib.deflateSync(scanSlice, { level: 1 });

        wasm.wasm_reset();
        const ihdr = Buffer.allocUnsafe(13);
        ihdr.writeUInt32BE(outW, 0);
        ihdr.writeUInt32BE(outH, 4);
        ihdr[8] = 8;
        ihdr[9] = 6;
        ihdr[10] = 0;
        ihdr[11] = 0;
        ihdr[12] = 0;

        return Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            makePngChunk("IHDR", ihdr, wasm),
            makePngChunk("IDAT", idat, wasm),
            makePngChunk("IEND", Buffer.alloc(0), wasm)
        ]);
    } catch {
        texWasmExports = undefined;
        return null;
    } finally {
        try {
            texWasmExports?.wasm_reset();
        } catch {
            // ignore cleanup
        }
    }
}

function encodeRgbaToPng(rgba: Buffer, width: number, height: number): Buffer {
    const stride = width * 4;
    const raw = Buffer.allocUnsafe((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        const dst = y * (stride + 1);
        raw[dst] = 0; // filter None
        rgba.copy(raw, dst + 1, y * stride, (y + 1) * stride);
    }

    const ihdr = Buffer.allocUnsafe(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const idat = zlib.deflateSync(raw, { level: 1 });
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        makePngChunk("IHDR", ihdr),
        makePngChunk("IDAT", idat),
        makePngChunk("IEND", Buffer.alloc(0))
    ]);
}

function lz4DecompressBlock(src: Buffer, expectedSize: number): Buffer {
    const out = Buffer.alloc(expectedSize);
    let sp = 0;
    let dp = 0;
    while (sp < src.length && dp < expectedSize) {
        const token = src[sp++];
        let litLen = token >> 4;
        if (litLen === 15) {
            let b: number;
            do {
                b = src[sp++];
                litLen += b;
            } while (b === 255 && sp < src.length);
        }
        if (litLen > 0) {
            const copyCount = Math.min(litLen, expectedSize - dp, src.length - sp);
            src.copy(out, dp, sp, sp + copyCount);
            sp += litLen;
            dp += copyCount;
        }
        if (sp >= src.length || dp >= expectedSize) break;
        const matchOffset = src.readUInt16LE(sp);
        sp += 2;
        if (matchOffset === 0) break;
        let matchLen = (token & 0x0f) + 4;
        if ((token & 0x0f) === 15) {
            let b: number;
            do {
                b = src[sp++];
                matchLen += b;
            } while (b === 255 && sp < src.length);
        }
        let mp = dp - matchOffset;
        for (let i = 0; i < matchLen && dp < expectedSize; i++) {
            out[dp++] = mp >= 0 ? out[mp++] : 0;
        }
    }
    return out;
}

function decodeDxtColorBlock(
    block: Buffer,
    colorOffset: number,
    outRgba: Buffer,
    bx: number,
    by: number,
    width: number,
    height: number,
    isDxt1: boolean
) {
    const c0 = block.readUInt16LE(colorOffset);
    const c1 = block.readUInt16LE(colorOffset + 2);
    const r0 = ((c0 >> 11) & 31) * 255 / 31;
    const g0 = ((c0 >> 5) & 63) * 255 / 63;
    const b0 = (c0 & 31) * 255 / 31;
    const r1 = ((c1 >> 11) & 31) * 255 / 31;
    const g1 = ((c1 >> 5) & 63) * 255 / 63;
    const b1 = (c1 & 31) * 255 / 31;

    const paletteR = [r0, r1, 0, 0];
    const paletteG = [g0, g1, 0, 0];
    const paletteB = [b0, b1, 0, 0];

    if (!isDxt1 || c0 > c1) {
        paletteR[2] = (2 * r0 + r1) / 3;
        paletteG[2] = (2 * g0 + g1) / 3;
        paletteB[2] = (2 * b0 + b1) / 3;
        paletteR[3] = (r0 + 2 * r1) / 3;
        paletteG[3] = (g0 + 2 * g1) / 3;
        paletteB[3] = (b0 + 2 * b1) / 3;
    } else {
        paletteR[2] = (r0 + r1) * 0.5;
        paletteG[2] = (g0 + g1) * 0.5;
        paletteB[2] = (b0 + b1) * 0.5;
    }

    const indices = block.readUInt32LE(colorOffset + 4);
    for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) continue;
        for (let px = 0; px < 4; px++) {
            const x = bx * 4 + px;
            if (x >= width) continue;
            const i = py * 4 + px;
            const code = (indices >>> (2 * i)) & 3;
            const outIdx = (y * width + x) * 4;
            outRgba[outIdx] = paletteR[code] | 0;
            outRgba[outIdx + 1] = paletteG[code] | 0;
            outRgba[outIdx + 2] = paletteB[code] | 0;
            outRgba[outIdx + 3] = 255;
        }
    }
}

function decodeTexPayloadToRgba(
    raw: Buffer,
    format: number,
    mipW: number,
    mipH: number,
    outW: number,
    outH: number
): Buffer | null {
    const rgba = Buffer.alloc(outW * outH * 4, 255);

    if (format === 0) {
        for (let y = 0; y < outH; y++) {
            const srcRow = y * mipW * 4;
            const dstRow = y * outW * 4;
            raw.copy(rgba, dstRow, srcRow, srcRow + outW * 4);
            for (let x = 0; x < outW; x++) {
                rgba[dstRow + x * 4 + 3] = 255;
            }
        }
        return rgba;
    }

    if (format === 4 || format === 6) {
        const blocksX = Math.max(1, Math.ceil(mipW / 4));
        const blocksY = Math.max(1, Math.ceil(mipH / 4));
        for (let by = 0; by < blocksY; by++) {
            if (by * 4 >= outH) break;
            for (let bx = 0; bx < blocksX; bx++) {
                if (bx * 4 >= outW) break;
                const off = (by * blocksX + bx) * 16;
                if (off + 16 > raw.length) break;
                const block = raw.subarray(off, off + 16);
                decodeDxtColorBlock(block, 8, rgba, bx, by, outW, outH, false);
            }
        }
        return rgba;
    }

    if (format === 7) {
        const blocksX = Math.max(1, Math.ceil(mipW / 4));
        const blocksY = Math.max(1, Math.ceil(mipH / 4));
        for (let by = 0; by < blocksY; by++) {
            if (by * 4 >= outH) break;
            for (let bx = 0; bx < blocksX; bx++) {
                if (bx * 4 >= outW) break;
                const off = (by * blocksX + bx) * 8;
                if (off + 8 > raw.length) break;
                const block = raw.subarray(off, off + 8);
                decodeDxtColorBlock(block, 0, rgba, bx, by, outW, outH, true);
            }
        }
        return rgba;
    }

    if (format === 8) {
        for (let y = 0; y < outH; y++) {
            for (let x = 0; x < outW; x++) {
                const l = raw[y * mipW * 2 + x * 2] ?? 0;
                const dst = (y * outW + x) * 4;
                rgba[dst] = l;
                rgba[dst + 1] = l;
                rgba[dst + 2] = l;
                rgba[dst + 3] = 255;
            }
        }
        return rgba;
    }

    if (format === 9) {
        for (let y = 0; y < outH; y++) {
            for (let x = 0; x < outW; x++) {
                const l = raw[y * mipW + x] ?? 0;
                const dst = (y * outW + x) * 4;
                rgba[dst] = l;
                rgba[dst + 1] = l;
                rgba[dst + 2] = l;
                rgba[dst + 3] = 255;
            }
        }
        return rgba;
    }

    return null;
}

function downsampleRgba2x(rgba: Buffer, width: number, height: number): { buf: Buffer; width: number; height: number; } {
    const nw = Math.max(1, Math.floor(width / 2));
    const nh = Math.max(1, Math.floor(height / 2));
    const out = Buffer.allocUnsafe(nw * nh * 4);
    for (let y = 0; y < nh; y++) {
        for (let x = 0; x < nw; x++) {
            const p00 = ((y * 2) * width + (x * 2)) * 4;
            const p10 = ((y * 2) * width + (x * 2 + 1)) * 4;
            const p01 = ((y * 2 + 1) * width + (x * 2)) * 4;
            const p11 = ((y * 2 + 1) * width + (x * 2 + 1)) * 4;
            const dst = (y * nw + x) * 4;
            out[dst] = (rgba[p00] + rgba[p10] + rgba[p01] + rgba[p11]) >> 2;
            out[dst + 1] = (rgba[p00 + 1] + rgba[p10 + 1] + rgba[p01 + 1] + rgba[p11 + 1]) >> 2;
            out[dst + 2] = (rgba[p00 + 2] + rgba[p10 + 2] + rgba[p01 + 2] + rgba[p11 + 2]) >> 2;
            out[dst + 3] = 255;
        }
    }
    return { buf: out, width: nw, height: nh };
}

function parsePkgHeader(pkgPath: string): { dataStart: number; entries: PkgEntry[]; entryMap: Map<string, PkgEntry>; } | null {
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
        const ladder = [131072, 1024 * 1024, 8 * 1024 * 1024];
        for (const bufSize of ladder) {
            const hdr = Buffer.allocUnsafe(bufSize);
            const bytesRead = fs.readSync(fd, hdr, 0, hdr.length, 0);
            if (bytesRead < 16) return null;
            let pos = 0;
            const vLen = hdr.readUInt32LE(pos);
            pos += 4;
            if (vLen > 32 || pos + vLen + 4 > bytesRead) return null;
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
            if (!truncated || bytesRead < bufSize) {
                setBoundedCache(pkgHeaderCache, cacheKey, { mtimeMs, dataStart: pos, entries, entryMap }, 24);
                return { dataStart: pos, entries, entryMap };
            }
        }
        return null;
    } finally {
        fs.closeSync(fd);
    }
}

function inspectTexHeader(fd: number, absStart: number, entrySize: number): TexHeaderInfo | null {
    const readLen = Math.min(entrySize, 256);
    if (readLen < 48) return null;
    const buf = Buffer.alloc(readLen);
    fs.readSync(fd, buf, 0, readLen, absStart);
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
        p += 4; // freeImageFormat
    } else if (tb === "TEXB0004") {
        p += 8; // freeImageFormat + isVideoMp4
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

function resolvePrimarySceneAsset(pkgPath: string): SceneFullAsset | null {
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

        const entryMap = pkg.entryMap;
        const fd = fs.openSync(pkgPath, "r");
        try {
            let canvasW = 1920;
            let canvasH = 1080;
            const preferredTexOrder: string[] = [];

            const sjEntry = entryMap.get("scene.json");
            if (sjEntry && sjEntry.size < 512 * 1024) {
                const sjBuf = Buffer.alloc(sjEntry.size);
                fs.readSync(fd, sjBuf, 0, sjEntry.size, pkg.dataStart + sjEntry.offset);
                try {
                    const sj = JSON.parse(sjBuf.toString("utf8")) as Record<string, any>;
                    canvasW = Number(sj.general?.orthogonalprojection?.width) || 1920;
                    canvasH = Number(sj.general?.orthogonalprojection?.height) || 1080;
                    const objs = Array.isArray(sj.objects) ? sj.objects : [];
                    for (const obj of objs) {
                        if (!obj || obj.visible === false || typeof obj.image !== "string") continue;
                        if (/solidlayer|particle|effect/i.test(obj.image)) continue;
                        const modelEntry = entryMap.get(obj.image.toLowerCase());
                        if (!modelEntry || modelEntry.size > 64 * 1024) continue;
                        const mBuf = Buffer.alloc(modelEntry.size);
                        fs.readSync(fd, mBuf, 0, modelEntry.size, pkg.dataStart + modelEntry.offset);
                        try {
                            const modelJson = JSON.parse(mBuf.toString("utf8")) as Record<string, any>;
                            const matPath = modelJson.material;
                            if (typeof matPath !== "string") continue;
                            const matEntry = entryMap.get(matPath.toLowerCase());
                            if (!matEntry || matEntry.size > 64 * 1024) continue;
                            const matBuf = Buffer.alloc(matEntry.size);
                            fs.readSync(fd, matBuf, 0, matEntry.size, pkg.dataStart + matEntry.offset);
                            const matJson = JSON.parse(matBuf.toString("utf8")) as Record<string, any>;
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

            const texCandidates = pkg.entries
                .filter(e =>
                    e.name.toLowerCase().endsWith(".tex")
                    && !/\/(masks|effects|particle)\//i.test(e.name)
                    && e.size > 50_000
                )
                .sort((a, b) => {
                    const idxA = preferredTexOrder.indexOf(a.name.toLowerCase());
                    const idxB = preferredTexOrder.indexOf(b.name.toLowerCase());
                    if (idxA !== -1 || idxB !== -1) {
                        if (idxA === -1) return 1;
                        if (idxB === -1) return -1;
                        return idxA - idxB;
                    }
                    return b.size - a.size;
                });

            let best: SceneFullAsset | null = null;
            let bestScore = -1;

            for (const cand of texCandidates.slice(0, 6)) {
                const absStart = pkg.dataStart + cand.offset;
                const info = inspectTexHeader(fd, absStart, cand.size);
                if (!info) continue;
                const w = info.imgW || info.mipW;
                const h = info.imgH || info.mipH;
                if (w < 640 || h < 360) continue;
                if (info.kind === "raw" && ![0, 4, 6, 7, 8, 9].includes(info.format)) continue;

                let score = 0;
                if (info.kind === "mp4") score += 1000;
                else if (info.kind === "png" || info.kind === "jpg" || info.kind === "webp") score += 600;
                else score += 300;

                const prefIdx = preferredTexOrder.indexOf(cand.name.toLowerCase());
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

function resolvePrimarySceneAudio(pkgPath: string): SceneAudioAsset | null {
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

function getDecodedPngFromPkg(pkgPath: string, entryName: string): Buffer | null {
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
        if (!info || info.byteCount <= 0) return null;

        const payload = Buffer.allocUnsafe(info.byteCount);
        fs.readSync(fd, payload, 0, info.byteCount, absStart + info.payloadRel);

        let png = decodeTexToPngWithWasm(payload, info);
        if (!png) {
            const raw = info.isLz4 === 1 && info.uncompSize > 0
                ? lz4DecompressBlock(payload, info.uncompSize)
                : payload;

            let outW = Math.min(info.imgW || info.mipW, info.mipW);
            let outH = Math.min(info.imgH || info.mipH, info.mipH);
            let rgba = decodeTexPayloadToRgba(raw, info.format, info.mipW, info.mipH, outW, outH);
            if (!rgba) return null;

            if (outW > 3840 || outH > 2400) {
                const down = downsampleRgba2x(rgba, outW, outH);
                rgba = down.buf;
                outW = down.width;
                outH = down.height;
            }

            png = encodeRgbaToPng(rgba, outW, outH);
        }
        if (decodedPngCache.size >= 3) {
            const oldestKey = decodedPngCache.keys().next().value;
            if (oldestKey) decodedPngCache.delete(oldestKey);
        }
        decodedPngCache.set(key, png);
        return png;
    } finally {
        fs.closeSync(fd);
    }
}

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

function isUnderAllowedRoots(targetPath: string): boolean {
    const lower = path.resolve(targetPath).toLowerCase();
    for (const root of allowedRootsRegistry) {
        const prefix = root.endsWith(path.sep) ? root : root + path.sep;
        if (lower.startsWith(prefix) || lower === root) {
            return fs.existsSync(targetPath);
        }
    }
    return false;
}

function isAllowedMediaFile(filePath: string): boolean {
    const resolved = path.resolve(filePath);
    const ext = path.extname(resolved).toLowerCase();
    if (!VIDEO_EXTS.has(ext) && !IMAGE_EXTS.has(ext)) return false;
    return isUnderAllowedRoots(resolved);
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
        highWaterMark: 256 * 1024
    });
    rs.on("error", () => {
        if (!res.writableEnded) res.destroy();
    });
    res.on("close", () => {
        if (!rs.destroyed) rs.destroy();
    });
    rs.pipe(res);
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
    if (req.headers["if-none-match"] === etag && !req.headers.range) {
        res.writeHead(304, {
            "ETag": etag,
            "Cache-Control": cacheControl,
            "Access-Control-Allow-Origin": "*"
        });
        res.end();
        return;
    }

    const total = sliceEnd - sliceStart + 1;
    const range = req.headers.range;

    if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
        if (!match) {
            res.writeHead(416, { "Content-Range": `bytes */${total}` });
            res.end();
            return;
        }
        const relStart = match[1] ? Number.parseInt(match[1], 10) : 0;
        const relEnd = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
        if (!Number.isFinite(relStart) || !Number.isFinite(relEnd) || relStart > relEnd || relStart >= total) {
            res.writeHead(416, { "Content-Range": `bytes */${total}` });
            res.end();
            return;
        }

        res.writeHead(206, {
            "Content-Range": `bytes ${relStart}-${relEnd}/${total}`,
            "Accept-Ranges": "bytes",
            "Content-Length": relEnd - relStart + 1,
            "Content-Type": contentType,
            "ETag": etag,
            "Cache-Control": cacheControl,
            "Access-Control-Allow-Origin": "*"
        });
        if (req.method === "HEAD") {
            res.end();
            return;
        }
        pipeFileSlice(res, filePath, sliceStart + relStart, sliceStart + relEnd);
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
    pipeFileSlice(res, filePath, sliceStart, sliceEnd);
}

function resolveActiveWeAssetsDir(): string | null {
    if (!activeWeAssetsDir) return null;
    try {
        if (fs.existsSync(path.join(activeWeAssetsDir, "materials"))) {
            return activeWeAssetsDir;
        }
    } catch {
        // ignore fs error
    }
    return null;
}

function adoptWeAssetsFromInstallDir(installDir?: string) {
    if (!installDir) return;
    const candidate = path.join(installDir, "assets");
    try {
        if (fs.existsSync(path.join(candidate, "materials")) && fs.statSync(path.join(candidate, "materials")).isDirectory()) {
            activeWeAssetsDir = path.resolve(candidate);
            if (weAssetsNamesCache && weAssetsNamesCache.dir !== activeWeAssetsDir) {
                weAssetsNamesCache = null;
            }
        }
    } catch {
        // ignore missing assets directory
    }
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

function serveBufferAsset(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    buf: Buffer,
    contentType: string,
    etag: string | null,
    cacheControl: string
) {
    if (etag && req.headers["if-none-match"] === etag) {
        res.writeHead(304, {
            "ETag": etag,
            "Cache-Control": cacheControl,
            "Access-Control-Allow-Origin": "*"
        });
        res.end();
        return;
    }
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

    if (req.headers["if-none-match"] === etag) {
        res.writeHead(304, {
            "ETag": etag,
            "Cache-Control": cacheControl,
            "Access-Control-Allow-Origin": "*"
        });
        res.end();
        return;
    }

    let start = 0;
    let end = total - 1;
    let status = 200;
    const range = req.headers.range;
    if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
        if (!match) {
            res.writeHead(416, { "Content-Range": `bytes */${total}` });
            res.end();
            return;
        }
        start = match[1] ? Number.parseInt(match[1], 10) : 0;
        end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
            res.writeHead(416, { "Content-Range": `bytes */${total}` });
            res.end();
            return;
        }
        status = 206;
    }

    const headers: Record<string, string | number> = {
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "Content-Type": contentType,
        "ETag": etag,
        "Cache-Control": cacheControl,
        "Access-Control-Allow-Origin": "*"
    };
    if (status === 206) {
        headers["Content-Range"] = `bytes ${start}-${end}/${total}`;
    }

    res.writeHead(status, headers);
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
                highWaterMark: 256 * 1024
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

function serveFolderAsset(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    baseDir: string,
    relRaw: string,
    etagPrefix: string,
    cacheControl: string,
    webEntry?: { slug: string; rawProperties?: Record<string, boolean | number | string>; }
) {
    const baseResolved = path.resolve(baseDir);
    const cleanRel = relRaw.replace(/^\/+/, "");
    const fileResolved = path.resolve(baseResolved, cleanRel);
    const basePrefix = baseResolved.endsWith(path.sep) ? baseResolved : baseResolved + path.sep;
    if (!fileResolved.toLowerCase().startsWith(basePrefix.toLowerCase()) || !fs.existsSync(fileResolved)) {
        res.writeHead(404, { "Access-Control-Allow-Origin": "*" });
        res.end("Asset not found");
        return;
    }
    const fStat = fs.statSync(fileResolved);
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
        if (cachedHtml && Math.abs(cachedHtml.mtimeMs - fStat.mtimeMs) < 1 && cachedHtml.propsSig === propsSig) {
            serveBufferAsset(req, res, cachedHtml.buf, contentType, null, "no-store");
            return;
        }
        const htmlRaw = fs.readFileSync(fileResolved, "utf8");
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

async function ensureStreamServer(): Promise<number> {
    if (serverPort !== null) return serverPort;
    if (serverStartPromise) return serverStartPromise;

    serverStartPromise = new Promise<number>((resolve, reject) => {
        const server = http.createServer(async (req, res) => {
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

                // /scene-live/<token>/... serves the bundled WebWallGL host page and runtime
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

                // /scene-files/<token>/<slug>/<relative-asset-path> for WebWallGL httpSource()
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
                    serveFolderAsset(req, res, baseDir, relRaw, "sc", "private, max-age=180");
                    return;
                }

                // /api/local-assets contract used by WebWallGL for shared WE <installDir>/assets textures & fonts
                if (reqUrl.pathname === "/api/local-assets" || reqUrl.pathname.startsWith("/api/local-assets/")) {
                    const assetsDir = resolveActiveWeAssetsDir();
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

                // /web/<token>/<slug>/<relative-asset-path> for local HTML/WebGL Wallpaper Engine projects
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
                    serveFolderAsset(req, res, webEntry.baseDir, relRaw, "web", "private, max-age=120", {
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
                    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
                    const cacheControl = IMAGE_EXTS.has(ext) ? "public, max-age=600" : "private, max-age=60";
                    if (ext === ".mp4" || ext === ".m4v" || ext === ".mov") {
                        const layout = getMp4FaststartLayout(targetPath, stat);
                        if (layout.kind === "virtual") {
                            serveMp4VirtualLayout(req, res, targetPath, layout, contentType, `W/"vfs-${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`, cacheControl);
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
                    if (!rawPkg || path.extname(pkgPath).toLowerCase() !== ".pkg" || !isUnderAllowedRoots(pkgPath)) {
                        res.writeHead(404);
                        res.end("Not found");
                        return;
                    }

                    const stat = fs.statSync(pkgPath);
                    const etag = `W/"pkg-${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}-${entryName.length}"`;

                    if (kind === "raw") {
                        const png = getDecodedPngFromPkg(pkgPath, entryName);
                        if (!png) {
                            res.writeHead(404);
                            res.end("Could not decode TEX");
                            return;
                        }
                        if (req.headers["if-none-match"] === etag) {
                            res.writeHead(304, { "ETag": etag, "Cache-Control": "public, max-age=1800", "Access-Control-Allow-Origin": "*" });
                            res.end();
                            return;
                        }
                        res.writeHead(200, {
                            "Content-Length": png.length,
                            "Content-Type": "image/png",
                            "ETag": etag,
                            "Cache-Control": "public, max-age=1800",
                            "Access-Control-Allow-Origin": "*"
                        });
                        if (req.method === "HEAD") res.end();
                        else res.end(png);
                        return;
                    }

                    const start = Number.parseInt(reqUrl.searchParams.get("start") || "-1", 10);
                    const end = Number.parseInt(reqUrl.searchParams.get("end") || "-1", 10);
                    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || end >= stat.size) {
                        res.writeHead(400);
                        res.end("Invalid slice");
                        return;
                    }
                    const contentType = kind === "mp4"
                        ? "video/mp4"
                        : kind === "mp3"
                            ? "audio/mpeg"
                            : kind === "ogg"
                                ? "audio/ogg"
                                : kind === "wav"
                                    ? "audio/wav"
                                    : kind === "png"
                                        ? "image/png"
                                        : kind === "jpg"
                                            ? "image/jpeg"
                                            : "image/webp";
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

function buildStreamUrl(port: number, filePath: string): string {
    if (!filePath) return "";
    return `http://127.0.0.1:${port}/media?token=${SERVER_TOKEN}&path=${encodeURIComponent(filePath)}`;
}

function buildPkgStreamUrl(port: number, pkgPath: string, asset: SceneFullAsset): string {
    if (asset.kind === "raw") {
        return `http://127.0.0.1:${port}/pkg-media?token=${SERVER_TOKEN}&pkg=${encodeURIComponent(pkgPath)}&entry=${encodeURIComponent(asset.entryName)}&kind=raw`;
    }
    return `http://127.0.0.1:${port}/pkg-media?token=${SERVER_TOKEN}&pkg=${encodeURIComponent(pkgPath)}&kind=${asset.kind}&start=${asset.byteStart}&end=${asset.byteEnd}`;
}

function buildPkgAudioStreamUrl(port: number, pkgPath: string, audio: SceneAudioAsset): string {
    return `http://127.0.0.1:${port}/pkg-media?token=${SERVER_TOKEN}&pkg=${encodeURIComponent(pkgPath)}&kind=${audio.kind}&start=${audio.byteStart}&end=${audio.byteEnd}`;
}

function buildWebEntryUrl(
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

const AUDIO_TOKEN = randomBytes(16).toString("hex");
let audioSidecarProc: ChildProcess | null = null;
let audioSidecarPort = 0;
let audioSyncDesired = false;
let audioSidecarPromise: Promise<string | null> | null = null;
let audioShutdownHooked = false;

function resolveAudioSidecarPath(): string | null {
    if (process.platform !== "win32") return null;
    const candidates = [
        process.env.VW_AUDIO_SIDECAR || "",
        typeof __dirname === "string" ? path.join(__dirname, "vw-audio-sidecar.exe") : "",
        process.env.APPDATA ? path.join(process.env.APPDATA, "Equicord", "bin", "vw-audio-sidecar.exe") : "",
        path.join(process.cwd(), "src", "userplugins", "VideoWallpaper", "rust-audio", "target", "release", "vw-audio-sidecar.exe")
    ];
    for (const cand of candidates) {
        if (!cand) continue;
        try {
            if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
        } catch {
            // ignore inaccessible path
        }
    }
    return null;
}

function getCurrentAudioUrl(): string | null {
    if (!audioSyncDesired || !audioSidecarProc || audioSidecarPort <= 0) return null;
    return `http://127.0.0.1:${audioSidecarPort}/spectrum?token=${AUDIO_TOKEN}`;
}

function stopAudioSidecar() {
    audioSidecarPort = 0;
    const proc = audioSidecarProc;
    audioSidecarProc = null;
    if (!proc) return;
    try {
        proc.stdin?.end();
    } catch {
        // ignore closed pipe
    }
    try {
        proc.kill();
    } catch {
        // already exited
    }
}

async function ensureAudioSidecar(): Promise<string | null> {
    if (!audioSyncDesired || process.platform !== "win32") return null;
    const existing = getCurrentAudioUrl();
    if (existing) return existing;
    if (audioSidecarPromise) return audioSidecarPromise;

    const exe = resolveAudioSidecarPath();
    if (!exe) return null;

    if (!audioShutdownHooked) {
        audioShutdownHooked = true;
        process.once("exit", stopAudioSidecar);
    }

    audioSidecarPromise = new Promise<string | null>(resolve => {
        let settled = false;
        const done = (url: string | null) => {
            if (settled) return;
            settled = true;
            audioSidecarPromise = null;
            resolve(url);
        };

        try {
            const proc = spawn(exe, ["--token", AUDIO_TOKEN], {
                windowsHide: true,
                stdio: ["pipe", "pipe", "ignore"]
            });
            audioSidecarProc = proc;

            const timer = setTimeout(() => {
                if (!settled) {
                    stopAudioSidecar();
                    done(null);
                }
            }, 3500);

            let outBuf = "";
            proc.stdout?.setEncoding("utf8");
            proc.stdout?.on("data", chunk => {
                outBuf += chunk;
                const nl = outBuf.indexOf("\n");
                if (nl === -1) return;
                const firstLine = outBuf.slice(0, nl).trim();
                try {
                    const parsed = JSON.parse(firstLine) as { ok?: boolean; port?: number; };
                    if (parsed.ok && typeof parsed.port === "number" && parsed.port > 0) {
                        clearTimeout(timer);
                        audioSidecarPort = parsed.port;
                        done(getCurrentAudioUrl());
                    }
                } catch {
                    clearTimeout(timer);
                    stopAudioSidecar();
                    done(null);
                }
            });

            proc.on("exit", () => {
                clearTimeout(timer);
                if (audioSidecarProc === proc) {
                    audioSidecarProc = null;
                    audioSidecarPort = 0;
                }
                done(null);
            });

            proc.on("error", () => {
                clearTimeout(timer);
                stopAudioSidecar();
                done(null);
            });
        } catch {
            done(null);
        }
    });

    return audioSidecarPromise;
}

function buildSceneLiveUrl(port: number, folderPath: string): string {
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

function checkAnimatedGif(filePath: string): boolean {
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

async function querySteamPathFromRegistry(): Promise<string[]> {
    if (process.platform !== "win32") return [];
    const queries: Array<[string, string]> = [
        ["HKCU\\Software\\Valve\\Steam", "SteamPath"],
        ["HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam", "InstallPath"],
        ["HKLM\\SOFTWARE\\Valve\\Steam", "InstallPath"]
    ];

    const settled = await Promise.all(
        queries.map(async ([key, val]) => {
            try {
                const { stdout } = await execFileAsync("reg", ["query", key, "/v", val], { windowsHide: true });
                const match = stdout.match(/REG_SZ\s+(.+)/i);
                return match?.[1] ? normalizeWinPath(match[1].trim()) : null;
            } catch {
                return null;
            }
        })
    );
    return settled.filter((p): p is string => Boolean(p));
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
    if (
        cachedDiscovery
        && cachedDiscovery.key === cacheKey
        && Date.now() - cachedDiscovery.at < 120_000
        && (!cachedDiscovery.paths?.configPath || fs.existsSync(cachedDiscovery.paths.configPath))
    ) {
        return cachedDiscovery.paths;
    }

    const pending = discoveryInFlight.get(cacheKey);
    if (pending) return pending;

    const job = (async (): Promise<DiscoveredPaths | null> => {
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

        const fastLibs = collectSteamLibraries(staticFallbacks);
        const scanLibs = (libs: string[]) => {
            for (const lib of libs) {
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
        };

        scanLibs(fastLibs);
        if (!installDir || !workshopDir) {
            const regPaths = await querySteamPathFromRegistry();
            if (regPaths.length > 0) {
                scanLibs(collectSteamLibraries(regPaths));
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
        if (installDir) {
            allowedRoots.push(installDir);
            adoptWeAssetsFromInstallDir(installDir);
        }
        if (workshopDir) allowedRoots.push(workshopDir);
        registerAllowedRoots(allowedRoots);

        const result: DiscoveredPaths = { installDir, configPath, workshopDir, projectDirs, allowedRoots };
        cachedDiscovery = { key: cacheKey, at: Date.now(), paths: result };
        return result;
    })();

    discoveryInFlight.set(cacheKey, job);
    try {
        return await job;
    } finally {
        discoveryInFlight.delete(cacheKey);
    }
}

interface ParsedWeConfig {
    monitors: string[];
    selected: Record<string, string>;
    wproperties: Record<string, Record<string, Record<string, any>>>;
}

function readWeConfig(configPath: string): ParsedWeConfig {
    const cacheKey = configPath.toLowerCase();
    let mtimeMs = 0;
    try {
        mtimeMs = fs.statSync(configPath).mtimeMs;
        const cached = weConfigCache.get(cacheKey);
        if (cached && Math.abs(cached.mtimeMs - mtimeMs) < 1) {
            return cached.parsed;
        }
    } catch {
        // fallback to direct read
    }

    const raw = fs.readFileSync(configPath, "utf8");
    const cfg = JSON.parse(raw) as Record<string, any>;
    const envUser = process.env.USERNAME || process.env.USER || "";
    const userKey = (envUser && cfg[envUser]?.general ? envUser : null)
        || Object.keys(cfg).find(k => !k.startsWith("?") && cfg[k]?.general);

    if (!userKey) return { monitors: [], selected: {}, wproperties: {} };

    const selectedObj = cfg[userKey]?.general?.wallpaperconfig?.selectedwallpapers;
    const selected: Record<string, string> = {};
    if (selectedObj && typeof selectedObj === "object") {
        for (const [mon, entry] of Object.entries<any>(selectedObj)) {
            const f = entry?.file;
            if (typeof f === "string" && f.trim()) {
                selected[mon] = path.resolve(f.trim());
            }
        }
    }

    const wproperties: Record<string, Record<string, Record<string, any>>> = {};
    const rawProps = cfg[userKey]?.wproperties;
    if (rawProps && typeof rawProps === "object") {
        for (const [fileKey, byMon] of Object.entries<any>(rawProps)) {
            if (!byMon || typeof byMon !== "object") continue;
            const normDir = path.resolve(
                fs.existsSync(fileKey) && fs.statSync(fileKey).isDirectory() ? fileKey : path.dirname(fileKey)
            ).toLowerCase();
            wproperties[normDir] = byMon;
        }
    }

    const parsed: ParsedWeConfig = { monitors: Object.keys(selected), selected, wproperties };
    setBoundedCache(weConfigCache, cacheKey, { mtimeMs, parsed }, 8);
    return parsed;
}

function parseRgbFloatTripletToHex(val: unknown): string | undefined {
    if (typeof val !== "string") return undefined;
    const parts = val.trim().split(/\s+/).map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return undefined;
    const hex = parts
        .map(n => Math.max(0, Math.min(255, Math.round(n <= 1 ? n * 255 : n))).toString(16).padStart(2, "0"))
        .join("");
    return `#${hex}`;
}

function stripHtmlLabel(raw: unknown): string {
    if (typeof raw !== "string" || !raw) return "";
    return raw
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, "\"")
        .replace(/&#0?39;|&apos;/gi, "'")
        .replace(/\s+/g, " ")
        .trim();
}

function resolveWePropLabel(proj: Record<string, any>, rawText: unknown, key: string): string {
    if (key.toLowerCase() === "schemecolor" || rawText === "ui_browse_properties_scheme_color") {
        return "Scheme Color";
    }
    const loc = proj.general?.localization;
    let localized: unknown;
    if (loc && typeof loc === "object") {
        const byLang: Record<string, Record<string, unknown>> = {};
        for (const [lang, entries] of Object.entries<any>(loc)) {
            if (entries && typeof entries === "object") byLang[lang.toLowerCase()] = entries;
        }
        const preferred = byLang["en-us"] || byLang["en"] || Object.values(byLang)[0];
        if (preferred && typeof rawText === "string" && typeof preferred[rawText] === "string") {
            localized = preferred[rawText];
        } else if (preferred && typeof preferred[key] === "string") {
            localized = preferred[key];
        }
    }
    const clean = stripHtmlLabel(localized ?? rawText);
    return clean || key;
}

function extractImportedWeSettings(
    proj: Record<string, any>,
    wpropsForDir: Record<string, Record<string, any>> | undefined,
    monitor: string
): WallpaperEngineImportedSettings {
    const rawProperties: Record<string, boolean | number | string> = {};
    const setRaw = (key: string, val: unknown) => {
        if (typeof val === "boolean" || typeof val === "string" || (typeof val === "number" && Number.isFinite(val))) {
            rawProperties[key] = val;
        }
    };

    const projProps = proj.general?.properties;
    const monProps = (monitor && wpropsForDir?.[monitor])
        || wpropsForDir?.Monitor0
        || (wpropsForDir ? Object.values(wpropsForDir)[0] : undefined);

    const monOverrideByLower = new Map<string, boolean | number | string>();
    if (monProps && typeof monProps === "object") {
        for (const [k, v] of Object.entries(monProps)) {
            if (typeof v === "boolean" || typeof v === "string" || (typeof v === "number" && Number.isFinite(v))) {
                monOverrideByLower.set(k.toLowerCase(), v);
                setRaw(k, v);
            }
        }
    }

    const schema: WePropertyDescriptor[] = [];
    if (projProps && typeof projProps === "object") {
        const entries = Object.entries<any>(projProps).filter(([, def]) => def && typeof def === "object" && typeof def.type === "string");
        entries.sort((a, b) => {
            const oa = Number.isFinite(Number(a[1].order)) ? Number(a[1].order) : 0;
            const ob = Number.isFinite(Number(b[1].order)) ? Number(b[1].order) : 0;
            if (oa !== ob) return oa - ob;
            return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
        });

        for (const [key, def] of entries) {
            const propType = String(def.type).toLowerCase();
            let defaultVal: boolean | number | string | undefined;
            if (propType === "slider") {
                const n = Number(def.value);
                if (Number.isFinite(n)) defaultVal = n;
            } else if (propType === "bool") {
                if (typeof def.value === "boolean") defaultVal = def.value;
            } else if (propType === "combo") {
                if (typeof def.value === "boolean" || typeof def.value === "string" || (typeof def.value === "number" && Number.isFinite(def.value))) {
                    defaultVal = def.value;
                }
            } else if (typeof def.value === "boolean" || typeof def.value === "string" || (typeof def.value === "number" && Number.isFinite(def.value))) {
                defaultVal = def.value;
            }

            const monOv = monOverrideByLower.get(key.toLowerCase());
            const effectiveVal = monOv !== undefined ? monOv : defaultVal;
            if (effectiveVal !== undefined) {
                setRaw(key, effectiveVal);
            }

            if (def.editable === false) continue;

            if (propType === "text") {
                const rawStr = typeof def.text === "string" ? def.text : "";
                if (!rawStr || /<a\s|<img\s|https?:\/\//i.test(rawStr)) continue;
                const cleanLabel = resolveWePropLabel(proj, rawStr, key);
                if (!cleanLabel || cleanLabel === key) continue;
                const desc: WePropertyDescriptor = {
                    key,
                    type: "text",
                    label: cleanLabel,
                    value: "",
                    defaultValue: "",
                    order: Number.isFinite(Number(def.order)) ? Number(def.order) : 0
                };
                if (typeof def.condition === "string" && def.condition.trim()) {
                    desc.condition = def.condition.trim();
                }
                schema.push(desc);
                continue;
            }

            if (propType !== "bool" && propType !== "slider" && propType !== "combo" && propType !== "color" && propType !== "textinput") {
                continue;
            }
            if (effectiveVal === undefined && defaultVal === undefined) continue;

            const desc: WePropertyDescriptor = {
                key,
                type: propType,
                label: resolveWePropLabel(proj, def.text, key),
                value: effectiveVal ?? defaultVal!,
                defaultValue: defaultVal ?? effectiveVal!,
                order: Number.isFinite(Number(def.order)) ? Number(def.order) : 0
            };
            if (typeof def.condition === "string" && def.condition.trim()) {
                desc.condition = def.condition.trim();
            }

            if (propType === "slider") {
                if (Number.isFinite(Number(def.min))) desc.min = Number(def.min);
                if (Number.isFinite(Number(def.max))) desc.max = Number(def.max);
                if (Number.isFinite(Number(def.step))) desc.step = Number(def.step);
                else desc.step = def.fraction ? 0.01 : 1;
                if (Number.isFinite(Number(def.precision))) desc.precision = Number(def.precision);
            } else if (propType === "combo" && Array.isArray(def.options)) {
                const opts: WePropertyOption[] = [];
                for (const opt of def.options) {
                    if (!opt || typeof opt !== "object" || !("value" in opt)) continue;
                    const ov = opt.value;
                    if (typeof ov !== "boolean" && typeof ov !== "string" && (typeof ov !== "number" || !Number.isFinite(ov))) continue;
                    const lbl = resolveWePropLabel(proj, opt.label ?? String(ov), String(ov));
                    const optEntry: WePropertyOption = { label: lbl, value: ov };
                    if (typeof opt.condition === "string" && opt.condition.trim()) {
                        optEntry.condition = opt.condition.trim();
                    }
                    opts.push(optEntry);
                }
                if (opts.length > 0) desc.options = opts;
            }

            schema.push(desc);
        }
    }

    const out: WallpaperEngineImportedSettings = {};
    if (Object.keys(rawProperties).length > 0) {
        out.rawProperties = rawProperties;
    }
    if (schema.length > 0) {
        out.propertiesSchema = schema;
    }

    const rawScheme = monOverrideByLower.get("schemecolor") ?? rawProperties.schemecolor ?? rawProperties.schemeColor;
    const schemeColor = parseRgbFloatTripletToHex(rawScheme);
    if (schemeColor) {
        out.schemeColor = schemeColor;
    }

    return out;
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
    wpropertiesMap: Record<string, Record<string, Record<string, any>>>,
    monitor: string,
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
    const normItemDir = path.resolve(itemDir).toLowerCase();
    let proj: Record<string, any> = {};
    if (fs.existsSync(projectJsonPath)) {
        try {
            const pStat = fs.statSync(projectJsonPath);
            const cachedProj = projectJsonCache.get(normItemDir);
            if (cachedProj && Math.abs(cachedProj.mtimeMs - pStat.mtimeMs) < 1) {
                proj = cachedProj.proj;
            } else {
                proj = JSON.parse(fs.readFileSync(projectJsonPath, "utf8")) as Record<string, any>;
                setBoundedCache(projectJsonCache, normItemDir, { mtimeMs: pStat.mtimeMs, proj }, 512);
            }
        } catch {
            // fallback to folder metadata
        }
    }

    const id = explicitId || path.basename(itemDir);
    const projFileExt = typeof proj.file === "string" ? path.extname(proj.file).toLowerCase() : "";
    let weType = String(proj.type || "").toLowerCase();
    if (!weType || weType === "unknown") {
        if (VIDEO_EXTS.has(path.extname(directFile).toLowerCase()) || VIDEO_EXTS.has(projFileExt)) {
            weType = "video";
        } else if (projFileExt === ".html" || projFileExt === ".htm") {
            weType = "web";
        } else if (
            projFileExt === ".json"
            || projFileExt === ".pkg"
            || fs.existsSync(path.join(itemDir, "scene.pkg"))
            || fs.existsSync(path.join(itemDir, "scene.json"))
        ) {
            weType = "scene";
        } else {
            weType = "unknown";
        }
    }
    const title = String(proj.title || id).trim();
    const previewPath = findPreviewFile(itemDir, typeof proj.preview === "string" ? proj.preview : undefined);
    const hasAnimatedPreview = checkAnimatedGif(previewPath);
    const importedSettings = extractImportedWeSettings(proj, wpropertiesMap[normItemDir], monitor);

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

    let webUrl: string | undefined;
    if (weType === "web") {
        const htmlRel = typeof proj.file === "string" && proj.file.toLowerCase().endsWith(".html")
            ? proj.file
            : "index.html";
        const htmlFull = path.resolve(itemDir, htmlRel);
        if (fs.existsSync(htmlFull) && fs.statSync(htmlFull).isFile()) {
            webUrl = buildWebEntryUrl(port, itemDir, htmlRel, importedSettings.rawProperties);
        }
    }

    let mediaKind: WallpaperEngineItem["mediaKind"] = "unsupported";
    let mediaPath = "";
    let fileSize = 0;

    if (videoPath && fs.existsSync(videoPath)) {
        mediaKind = "video";
        mediaPath = videoPath;
        fileSize = fs.statSync(videoPath).size;
    } else if (webUrl) {
        mediaKind = "web";
        mediaPath = path.resolve(itemDir, typeof proj.file === "string" ? proj.file : "index.html");
        fileSize = fs.statSync(mediaPath).size;
    }

    let slides: string[] | undefined;
    let slideUrls: string[] | undefined;
    let slideIntervalMs: number | null = null;
    if (weType === "image" || (weType === "unknown" && proj?.preset && typeof proj.preset === "object")) {
        const collected: string[] = [];
        const preset = proj?.preset && typeof proj.preset === "object" ? proj.preset as Record<string, any> : null;
        const customDir = typeof preset?.customdirectory === "string" ? preset.customdirectory.trim() : "";
        const singlePreset = typeof preset?.image === "string" ? preset.image.trim() : "";
        const rootBase = path.resolve(itemDir);

        const isInsideItem = (candidatePath: string): boolean => {
            const rel = path.relative(rootBase, candidatePath);
            return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
        };

        if (customDir) {
            const targetDir = path.resolve(itemDir, customDir);
            if ((targetDir === rootBase || isInsideItem(targetDir)) && fs.existsSync(targetDir) && fs.statSync(targetDir).isDirectory()) {
                const walkSlides = (cur: string, depth: number) => {
                    if (collected.length >= 500 || depth > 3) return;
                    let entries: fs.Dirent[];
                    try {
                        entries = fs.readdirSync(cur, { withFileTypes: true });
                    } catch {
                        return;
                    }
                    for (const ent of entries) {
                        if (collected.length >= 500) break;
                        if (ent.name.startsWith(".")) continue;
                        const full = path.join(cur, ent.name);
                        if (ent.isDirectory()) {
                            walkSlides(full, depth + 1);
                        } else if (ent.isFile() && IMAGE_EXTS.has(path.extname(ent.name).toLowerCase())) {
                            collected.push(full);
                        }
                    }
                };
                walkSlides(targetDir, 0);
                collected.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
            }
        } else {
            const candidate = singlePreset || (typeof proj.file === "string" ? proj.file.trim() : "") || directFile;
            if (candidate) {
                const abs = path.resolve(itemDir, candidate);
                if (isInsideItem(abs) && fs.existsSync(abs) && fs.statSync(abs).isFile() && IMAGE_EXTS.has(path.extname(abs).toLowerCase())) {
                    collected.push(abs);
                }
            }
        }

        if (collected.length > 0) {
            slides = collected;
            slideUrls = collected.map(p => buildStreamUrl(port, p));
            const switchTier = Number(preset?.imageswitchtimes);
            slideIntervalMs = SLIDE_SWITCH_MS[switchTier] || (collected.length > 1 ? 60_000 : null);
            if (mediaKind === "unsupported") {
                mediaKind = "image";
                mediaPath = collected[0];
                fileSize = fs.statSync(collected[0]).size;
                weType = "image";
            }
        }
    }

    if (mediaKind === "unsupported" && previewPath && fs.existsSync(previewPath)) {
        mediaKind = "image";
        mediaPath = previewPath;
        fileSize = fs.statSync(previewPath).size;
    }

    let sceneLiveUrl: string | undefined;
    let sceneFullKind: "video" | "image" | undefined;
    let sceneFullUrl: string | undefined;
    let sceneAudioUrl: string | undefined;
    let sceneResolution: string | undefined;
    let hasEmbeddedMp4 = false;

    if (weType === "scene") {
        const pkgPath = path.join(itemDir, "scene.pkg");
        const sceneJsonRel = typeof proj.file === "string" && proj.file.toLowerCase().endsWith(".json")
            ? proj.file
            : "scene.json";
        const sceneJsonPath = path.resolve(itemDir, sceneJsonRel);
        const hasPkg = fs.existsSync(pkgPath);
        const hasLooseScene = fs.existsSync(sceneJsonPath) && fs.statSync(sceneJsonPath).isFile();

        if (hasPkg || hasLooseScene) {
            registerAllowedRoots([itemDir]);
            sceneLiveUrl = buildSceneLiveUrl(port, itemDir);
            if (mediaKind === "unsupported") {
                mediaKind = "web";
                mediaPath = hasPkg ? pkgPath : sceneJsonPath;
                if (fs.existsSync(mediaPath)) fileSize = fs.statSync(mediaPath).size;
            }
        }

        if (hasPkg) {
            const fullAsset = resolvePrimarySceneAsset(pkgPath);
            if (fullAsset) {
                registerAllowedRoots([itemDir]);
                sceneFullKind = fullAsset.mediaKind;
                hasEmbeddedMp4 = fullAsset.mediaKind === "video";
                sceneFullUrl = buildPkgStreamUrl(port, pkgPath, fullAsset);
                sceneResolution = `${fullAsset.width}x${fullAsset.height}`;
                if (mediaKind === "unsupported") {
                    mediaKind = fullAsset.mediaKind;
                    mediaPath = pkgPath;
                }
                if (fullAsset.byteLength > fileSize) fileSize = fullAsset.byteLength;
            }
            if (!hasEmbeddedMp4) {
                const audioAsset = resolvePrimarySceneAudio(pkgPath);
                if (audioAsset) {
                    registerAllowedRoots([itemDir]);
                    sceneAudioUrl = buildPkgAudioStreamUrl(port, pkgPath, audioAsset);
                }
            }
        }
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
        streamUrl: mediaKind === "web"
            ? (webUrl || sceneLiveUrl || "")
            : mediaPath.endsWith(".pkg")
                ? (sceneFullUrl || "")
                : (mediaPath ? buildStreamUrl(port, mediaPath) : ""),
        previewPath,
        previewUrl: previewPath ? buildStreamUrl(port, previewPath) : "",
        hasAnimatedPreview,
        hasEmbeddedMp4,
        webUrl,
        sceneLiveUrl,
        sceneFullKind,
        sceneFullUrl,
        sceneAudioUrl,
        sceneResolution,
        slides,
        slideUrls,
        slideIntervalMs,
        fileSize,
        folderPath: itemDir,
        isActive: activeDirSet.has(normItemDir),
        importedSettings
    };
}

function resolveActiveDirs(selected: Record<string, string>): Set<string> {
    const dirs = new Set<string>();
    for (const f of Object.values(selected)) {
        try {
            const isDir = fs.existsSync(f) && fs.statSync(f).isDirectory();
            dirs.add(path.resolve(isDir ? f : path.dirname(f)).toLowerCase());
        } catch {
            dirs.add(path.resolve(path.dirname(f)).toLowerCase());
        }
    }
    return dirs;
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
        const { monitors, selected, wproperties } = readWeConfig(discovered.configPath);
        const chosenMonitor = preferredMonitor && preferredMonitor !== "auto" && selected[preferredMonitor]
            ? preferredMonitor
            : monitors[0] || "";

        const activeEntry = chosenMonitor ? selected[chosenMonitor] : "";
        const activeDirs = resolveActiveDirs(selected);

        const item = activeEntry
            ? resolveWallpaperItem(port, activeEntry, activeDirs, wproperties, chosenMonitor)
            : null;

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
        let wproperties: Record<string, Record<string, Record<string, any>>> = {};
        if (discovered.configPath && fs.existsSync(discovered.configPath)) {
            ({ monitors, selected, wproperties } = readWeConfig(discovered.configPath));
        }

        const chosenMonitor = preferredMonitor && preferredMonitor !== "auto" && selected[preferredMonitor]
            ? preferredMonitor
            : monitors[0] || "";

        const activeDirs = resolveActiveDirs(selected);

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
            candidateFolders.map(async ({ folder, id }) => resolveWallpaperItem(port, folder, activeDirs, wproperties, chosenMonitor, id))
        );
        const items = resolved.filter((item): item is WallpaperEngineItem => Boolean(item && item.mediaKind !== "unsupported"));

        items.sort((a, b) => {
            if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
            const rank = (item: WallpaperEngineItem) => {
                if (item.weType === "video" || item.hasEmbeddedMp4) return 4;
                if (item.mediaKind === "web") return 3;
                if (item.hasAnimatedPreview) return 2;
                return 1;
            };
            const diff = rank(b) - rank(a);
            if (diff !== 0) return diff;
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

export async function warmVideoWallpaperRuntime(_?: IpcMainInvokeEvent, customPath?: string): Promise<boolean> {
    try {
        getTexWasm();
        const [, discovered] = await Promise.all([
            ensureStreamServer(),
            discoverPaths(customPath)
        ]);
        if (discovered?.configPath && fs.existsSync(discovered.configPath)) {
            readWeConfig(discovered.configPath);
        }
        return true;
    } catch {
        return false;
    }
}

export async function resolveWallpaperEngineMediaUrl(
    _: IpcMainInvokeEvent,
    filePath: string,
    customPath?: string,
    preferredMonitor?: string
): Promise<{ ok: boolean; item?: WallpaperEngineItem | null; streamUrl?: string; error?: string; }> {
    try {
        const discovered = await discoverPaths(customPath);
        if (!filePath || !fs.existsSync(filePath)) {
            return { ok: false, error: "Synced Wallpaper Engine folder/file no longer exists on disk." };
        }
        const port = await ensureStreamServer();
        const stat = fs.statSync(filePath);
        if (stat.isDirectory()) {
            let monitors: string[] = [];
            let selected: Record<string, string> = {};
            let wproperties: Record<string, Record<string, Record<string, any>>> = {};
            if (discovered?.configPath && fs.existsSync(discovered.configPath)) {
                ({ monitors, selected, wproperties } = readWeConfig(discovered.configPath));
            }
            const chosenMonitor = preferredMonitor && preferredMonitor !== "auto" && selected[preferredMonitor]
                ? preferredMonitor
                : monitors[0] || "";
            const activeDirs = resolveActiveDirs(selected);
            const item = resolveWallpaperItem(port, filePath, activeDirs, wproperties, chosenMonitor);
            return { ok: Boolean(item), item, streamUrl: item?.sceneFullUrl || item?.streamUrl };
        }

        registerAllowedRoots([path.dirname(filePath)]);
        if (!isAllowedMediaFile(filePath)) {
            return { ok: false, error: "File is not an allowed Wallpaper Engine video or image asset." };
        }
        return { ok: true, streamUrl: buildStreamUrl(port, path.resolve(filePath)) };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}

export async function getWallpaperEngineAudioSyncStatus(_?: IpcMainInvokeEvent): Promise<{
    ok: boolean;
    available: boolean;
    running: boolean;
    audioUrl: string | null;
}> {
    const available = resolveAudioSidecarPath() !== null;
    const audioUrl = getCurrentAudioUrl();
    return {
        ok: true,
        available,
        running: Boolean(audioUrl),
        audioUrl
    };
}

export async function setWallpaperEngineAudioSync(
    _?: IpcMainInvokeEvent,
    enabled?: boolean
): Promise<{
    ok: boolean;
    available: boolean;
    running: boolean;
    audioUrl: string | null;
}> {
    audioSyncDesired = Boolean(enabled);
    const available = resolveAudioSidecarPath() !== null;
    if (!audioSyncDesired) {
        stopAudioSidecar();
        return { ok: true, available, running: false, audioUrl: null };
    }
    const audioUrl = await ensureAudioSidecar();
    return {
        ok: true,
        available,
        running: Boolean(audioUrl),
        audioUrl
    };
}

export async function sendWallpaperEngineMediaControl(
    _?: IpcMainInvokeEvent,
    action?: string
): Promise<{ ok: boolean; error?: string; }> {
    const clean = String(action || "").trim();
    if (!["play", "pause", "playPause", "skipNext", "skipPrevious", "stop"].includes(clean)) {
        return { ok: false, error: "Unsupported media control action" };
    }
    try {
        if (audioSidecarProc && audioSidecarPort > 0) {
            const url = `http://127.0.0.1:${audioSidecarPort}/media-control?token=${AUDIO_TOKEN}&action=${encodeURIComponent(clean)}`;
            const res = await fetch(url, { method: "GET" });
            if (res.ok) return { ok: true };
        }
        if (process.platform === "win32") {
            const keyCode = clean === "skipNext" ? 176 : clean === "skipPrevious" ? 177 : clean === "stop" ? 178 : 179;
            await execFileAsync(
                "powershell",
                ["-NoProfile", "-NonInteractive", "-Command", `(New-Object -ComObject WScript.Shell).SendKeys([char]${keyCode})`],
                { windowsHide: true }
            );
            return { ok: true };
        }
        return { ok: false, error: "Media key trigger unavailable" };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}

export interface SmtcMediaResult {
    ok: boolean;
    hasMedia: boolean;
    playing: boolean;
    state: 0 | 1 | 2;
    title: string;
    artist: string;
    album: string;
    position: number;
    duration: number;
    thumbnail?: string;
}

const SMTC_EMPTY: SmtcMediaResult = {
    ok: true,
    hasMedia: false,
    playing: false,
    state: 0,
    title: "",
    artist: "",
    album: "",
    position: 0,
    duration: 0
};

let smtcProc: ChildProcess | null = null;
let smtcReady = false;
let smtcShutdownHooked = false;
let smtcPendingResolve: ((line: string) => void) | null = null;
let smtcQueue: Promise<SmtcMediaResult> = Promise.resolve(SMTC_EMPTY);
let smtcCachedThumb: string | undefined;

const SMTC_PS_SCRIPT = [
    "[Console]::InputEncoding = [System.Text.Encoding]::UTF8",
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "Add-Type -AssemblyName System.Runtime.WindowsRuntime",
    "$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*' } | Select-Object -First 1",
    "$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]",
    "$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime]",
    "function AwaitWinRt($op, $t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $null = $task.Wait(1500); return $task.Result }",
    "$mgr = AwaitWinRt ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])",
    "$lastKey = ''",
    "[Console]::Out.WriteLine('{\"ready\":true}'); [Console]::Out.Flush()",
    "while (($line = [Console]::In.ReadLine()) -ne $null) {",
    "  if ($line -eq 'quit') { break }",
    "  try {",
    "    $sess = if ($mgr) { $mgr.GetCurrentSession() } else { $null }",
    "    if (-not $sess) {",
    "      $lastKey = ''",
    "      [Console]::Out.WriteLine('{\"ok\":true,\"hasMedia\":false}')",
    "      [Console]::Out.Flush(); continue",
    "    }",
    "    $props = AwaitWinRt ($sess.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])",
    "    $pb = $sess.GetPlaybackInfo(); $tl = $sess.GetTimelineProperties()",
    "    $title = [string]$props.Title; $artist = [string]$props.Artist; $album = [string]$props.AlbumTitle",
    "    $stStr = [string]$pb.PlaybackStatus",
    "    $playing = ($stStr -eq 'Playing'); $stNum = if ($playing) { 1 } elseif ($stStr -eq 'Paused') { 2 } else { 0 }",
    "    $key = \"$title|$artist|$album\"",
    "    $thumbChanged = ($key -ne $lastKey)",
    "    $thumbOut = ''",
    "    if ($thumbChanged) {",
    "      $lastKey = $key",
    "      if ($props.Thumbnail) {",
    "        try {",
    "          $ras = AwaitWinRt ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])",
    "          if ($ras -and $ras.Size -gt 0 -and $ras.Size -lt 2097152) {",
    "            $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsStream($ras)",
    "            $ms = New-Object System.IO.MemoryStream; $stream.CopyTo($ms); $bytes = $ms.ToArray()",
    "            $ctype = if ($ras.ContentType) { [string]$ras.ContentType } else { 'image/jpeg' }",
    "            $thumbOut = \"data:$ctype;base64,\" + [Convert]::ToBase64String($bytes)",
    "            $ms.Dispose(); $stream.Dispose(); $ras.Dispose()",
    "          }",
    "        } catch { $thumbOut = '' }",
    "      }",
    "    }",
    "    $obj = @{ ok = $true; hasMedia = [bool]($title -or $artist); playing = $playing; state = $stNum; title = $title; artist = $artist; album = $album; position = [int][Math]::Max(0, $tl.Position.TotalSeconds); duration = [int][Math]::Max(0, $tl.EndTime.TotalSeconds); thumbChanged = $thumbChanged }",
    "    if ($thumbChanged) { $obj.thumbnail = $thumbOut }",
    "    $payload = $obj | ConvertTo-Json -Compress",
    "    [Console]::Out.WriteLine($payload)",
    "  } catch {",
    "    [Console]::Out.WriteLine('{\"ok\":false,\"hasMedia\":false}')",
    "  }",
    "  [Console]::Out.Flush()",
    "}"
].join("\n");

export function stopWallpaperEngineNowPlayingWorker() {
    smtcReady = false;
    smtcCachedThumb = undefined;
    const proc = smtcProc;
    smtcProc = null;
    if (smtcPendingResolve) {
        const res = smtcPendingResolve;
        smtcPendingResolve = null;
        res("");
    }
    if (!proc) return;
    try {
        proc.stdin?.write("quit\n");
        proc.stdin?.end();
    } catch {
        // ignore closed pipe
    }
    try {
        proc.kill();
    } catch {
        // already closed
    }
}

function querySmtcWorkerOnce(): Promise<SmtcMediaResult> {
    if (process.platform !== "win32") return Promise.resolve(SMTC_EMPTY);
    if (!smtcShutdownHooked) {
        smtcShutdownHooked = true;
        process.once("exit", stopWallpaperEngineNowPlayingWorker);
    }

    return new Promise<SmtcMediaResult>(resolve => {
        const finish = (rawLine: string) => {
            if (!rawLine) return resolve(SMTC_EMPTY);
            try {
                const p = JSON.parse(rawLine) as Partial<SmtcMediaResult> & { thumbChanged?: boolean; };
                const st = p.state === 1 ? 1 : p.state === 2 ? 2 : 0;
                const hasMedia = Boolean(p.hasMedia);
                if (!hasMedia) {
                    smtcCachedThumb = undefined;
                } else if (p.thumbChanged) {
                    smtcCachedThumb = p.thumbnail ? String(p.thumbnail) : undefined;
                }
                resolve({
                    ok: Boolean(p.ok),
                    hasMedia,
                    playing: Boolean(p.playing),
                    state: st,
                    title: String(p.title || ""),
                    artist: String(p.artist || ""),
                    album: String(p.album || ""),
                    position: Number(p.position) || 0,
                    duration: Number(p.duration) || 0,
                    thumbnail: hasMedia ? smtcCachedThumb : undefined
                });
            } catch {
                resolve(SMTC_EMPTY);
            }
        };

        const sendPoll = () => {
            if (!smtcProc || !smtcProc.stdin || !smtcReady) return resolve(SMTC_EMPTY);
            const timer = setTimeout(() => {
                if (smtcPendingResolve) {
                    smtcPendingResolve = null;
                    resolve(SMTC_EMPTY);
                }
            }, 1800);
            smtcPendingResolve = line => {
                clearTimeout(timer);
                finish(line);
            };
            try {
                smtcProc.stdin.write("poll\n");
            } catch {
                clearTimeout(timer);
                smtcPendingResolve = null;
                resolve(SMTC_EMPTY);
            }
        };

        if (smtcProc && smtcReady) {
            sendPoll();
            return;
        }

        if (!smtcProc) {
            try {
                const encoded = Buffer.from(SMTC_PS_SCRIPT, "utf16le").toString("base64");
                const proc = spawn("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
                    windowsHide: true,
                    stdio: ["pipe", "pipe", "ignore"]
                });
                smtcProc = proc;
                let lineBuf = "";
                const bootTimer = setTimeout(() => {
                    if (!smtcReady) {
                        stopWallpaperEngineNowPlayingWorker();
                        resolve(SMTC_EMPTY);
                    }
                }, 4000);

                proc.stdout?.setEncoding("utf8");
                proc.stdout?.on("data", chunk => {
                    lineBuf += chunk;
                    let nl: number;
                    while ((nl = lineBuf.indexOf("\n")) !== -1) {
                        const line = lineBuf.slice(0, nl).trim();
                        lineBuf = lineBuf.slice(nl + 1);
                        if (!line) continue;
                        if (!smtcReady && line.includes('"ready":true')) {
                            clearTimeout(bootTimer);
                            smtcReady = true;
                            sendPoll();
                            continue;
                        }
                        if (smtcPendingResolve) {
                            const cb = smtcPendingResolve;
                            smtcPendingResolve = null;
                            cb(line);
                        }
                    }
                });

                proc.on("exit", () => {
                    clearTimeout(bootTimer);
                    if (smtcProc === proc) {
                        smtcProc = null;
                        smtcReady = false;
                    }
                    if (smtcPendingResolve) {
                        const cb = smtcPendingResolve;
                        smtcPendingResolve = null;
                        cb("");
                    }
                });
            } catch {
                resolve(SMTC_EMPTY);
            }
        }
    });
}

export async function getWallpaperEngineNowPlaying(_?: IpcMainInvokeEvent): Promise<SmtcMediaResult> {
    smtcQueue = smtcQueue.then(() => querySmtcWorkerOnce()).catch(() => SMTC_EMPTY);
    return smtcQueue;
}

export async function analyzeRgbaDominantColor(
    _?: IpcMainInvokeEvent,
    rgbaBytes?: Uint8Array | Uint8ClampedArray | number[],
    width = 64,
    height = 64
): Promise<{ ok: boolean; hex: string; luma: number; saturation: number; vivid: boolean; lightAngle: number; }> {
    const fallback = { ok: false, hex: "#0071e3", luma: 0.5, saturation: 0, vivid: false, lightAngle: 135 };
    const wasm = getTexWasm();
    if (!wasm || !wasm.wasm_analyze_dominant_color || !rgbaBytes) return fallback;
    const w = Math.max(1, Math.min(512, Math.floor(width)));
    const h = Math.max(1, Math.min(512, Math.floor(height)));
    const expected = w * h * 4;
    const raw = rgbaBytes instanceof Uint8Array ? rgbaBytes : Uint8Array.from(rgbaBytes);
    if (raw.length < expected) return fallback;

    try {
        wasm.wasm_reset();
        const inPtr = wasm.wasm_alloc(expected);
        const metaPtr = wasm.wasm_alloc(20);
        if (!inPtr || !metaPtr) return fallback;
        new Uint8Array(wasm.memory.buffer, inPtr, expected).set(raw.subarray(0, expected));
        const rgb = wasm.wasm_analyze_dominant_color(inPtr, w, h, metaPtr) >>> 0;
        const meta = new Uint32Array(wasm.memory.buffer, metaPtr, 5);
        wasm.wasm_reset();
        const hex = `#${(rgb & 0xffffff).toString(16).padStart(6, "0")}`;
        const rawAngle = Number(meta[4]);
        const lightAngle = Number.isFinite(rawAngle) ? ((rawAngle % 360) + 360) % 360 : 135;
        return {
            ok: true,
            hex,
            luma: (meta[1] || 500) / 1000,
            saturation: (meta[2] || 0) / 1000,
            vivid: Boolean(meta[3]),
            lightAngle
        };
    } catch {
        try {
            texWasmExports?.wasm_reset();
        } catch {
            // ignore
        }
        return fallback;
    }
}

function getSnapshotCacheDir(): string | null {
    const base = process.env.APPDATA || process.env.LOCALAPPDATA;
    if (!base) return null;
    const dir = path.join(base, "Equicord", "cache", "VideoWallpaper");
    try {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        return dir;
    } catch {
        return null;
    }
}

function snapshotFilePath(cacheKey: string): string | null {
    const dir = getSnapshotCacheDir();
    if (!dir || !cacheKey) return null;
    const hash = createHash("sha1").update(cacheKey).digest("hex").slice(0, 20);
    return path.join(dir, `${hash}_gpu.jpg`);
}

export async function getWallpaperSnapshot(_?: IpcMainInvokeEvent, cacheKey = ""): Promise<string | null> {
    const file = snapshotFilePath(cacheKey);
    if (!file || !fs.existsSync(file)) return null;
    try {
        const buf = fs.readFileSync(file);
        if (buf.length < 128 || buf.length > 512 * 1024) return null;
        return `data:image/jpeg;base64,${buf.toString("base64")}`;
    } catch {
        return null;
    }
}

export async function saveWallpaperSnapshot(_?: IpcMainInvokeEvent, cacheKey = "", dataUrl = ""): Promise<boolean> {
    const file = snapshotFilePath(cacheKey);
    if (!file || typeof dataUrl !== "string") return false;
    const prefix = "data:image/jpeg;base64,";
    if (!dataUrl.startsWith(prefix)) return false;
    try {
        const buf = Buffer.from(dataUrl.slice(prefix.length), "base64");
        if (buf.length < 128 || buf.length > 512 * 1024) return false;
        fs.writeFileSync(file, buf);

        const dir = path.dirname(file);
        const files = fs.readdirSync(dir)
            .filter(f => f.endsWith("_gpu.jpg"))
            .map(f => {
                const p = path.join(dir, f);
                return { p, mtime: fs.statSync(p).mtimeMs };
            })
            .sort((a, b) => b.mtime - a.mtime);
        for (let i = 36; i < files.length; i++) {
            try { fs.unlinkSync(files[i].p); } catch { /* ignore */ }
        }
        return true;
    } catch {
        return false;
    }
}

const sdfLensCache = new Map<string, string>();

export async function generateSdfLensDataUri(
    _?: IpcMainInvokeEvent,
    width = 240,
    height = 84,
    radius = 28,
    bevel = 20,
    gravStrength = 0.75
): Promise<string | null> {
    const w = Math.max(16, Math.min(512, Math.round(width)));
    const h = Math.max(16, Math.min(512, Math.round(height)));
    const r = Math.max(2, Math.min(Math.min(w, h) * 0.5, Number(radius) || 20));
    const bev = Math.max(2, Math.min(Math.min(w, h) * 0.5, Number(bevel) || 16));
    const grav = Math.max(0, Math.min(1, Number(gravStrength) || 0.75));
    const key = `${w}x${h}:${r.toFixed(1)}:${bev.toFixed(1)}:${grav.toFixed(2)}`;
    const hit = sdfLensCache.get(key);
    if (hit) return hit;

    const wasm = getTexWasm();
    if (!wasm || !wasm.wasm_generate_sdf_lens_rgba || !wasm.wasm_prepare_png_scanlines) return null;

    try {
        wasm.wasm_reset();
        const rgbaPtr = wasm.wasm_generate_sdf_lens_rgba(w, h, r, bev, grav);
        if (!rgbaPtr) return null;
        const scanPtr = wasm.wasm_prepare_png_scanlines(rgbaPtr, w, h);
        if (!scanPtr) return null;
        const scanLen = (w * 4 + 1) * h;
        const scanSlice = Buffer.from(wasm.memory.buffer, scanPtr, scanLen);
        const idat = zlib.deflateSync(scanSlice, { level: 9 });
        wasm.wasm_reset();

        const ihdr = Buffer.allocUnsafe(13);
        ihdr.writeUInt32BE(w, 0);
        ihdr.writeUInt32BE(h, 4);
        ihdr[8] = 8;
        ihdr[9] = 6;
        ihdr[10] = 0;
        ihdr[11] = 0;
        ihdr[12] = 0;

        const png = Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            makePngChunk("IHDR", ihdr, wasm),
            makePngChunk("IDAT", idat, wasm),
            makePngChunk("IEND", Buffer.alloc(0), wasm)
        ]);
        const uri = `data:image/png;base64,${png.toString("base64")}`;
        setBoundedCache(sdfLensCache, key, uri, 16);
        return uri;
    } catch {
        texWasmExports = undefined;
        return null;
    } finally {
        try {
            texWasmExports?.wasm_reset();
        } catch {
            // ignore
        }
    }
}
