/*
 * Equicord UserPlugin: VideoWallpaper (Rust WASM & JS TEX/PNG/SDF/Color Codec)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { promisify } from "node:util";
import texDecoderWasmBase64 from "file://./texDecoder.wasm?base64";
import { setBoundedCache, type TexHeaderInfo } from "./nativeTypes";

export interface TexWasmExports {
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

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_WASM_MEMORY_BYTES = 128 * 1024 * 1024;
const MAX_TEX_WORKING_BYTES = 128 * 1024 * 1024;
const deflateAsync = promisify(zlib.deflate);
let texWasmExports: TexWasmExports | null | undefined;
const sdfLensCache = new Map<string, string>();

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

/** Lazily instantiate and bound the Rust WASM decoder module. */
export function getTexWasm(): TexWasmExports | null {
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

function writePngChunkCrc(out: Buffer, offset: number, dataLength: number): void {
    const typeAndData = out.subarray(offset + 4, offset + 8 + dataLength);
    out.writeUInt32BE(crc32(typeAndData), offset + 8 + dataLength);
}

function assemblePngBuffer(width: number, height: number, idat: Buffer): Buffer {
    const out = Buffer.allocUnsafe(57 + idat.length);
    PNG_SIG.copy(out, 0);

    let offset = 8;
    out.writeUInt32BE(13, offset);
    out.write("IHDR", offset + 4, 4, "ascii");
    out.writeUInt32BE(width, offset + 8);
    out.writeUInt32BE(height, offset + 12);
    out[offset + 16] = 8;
    out[offset + 17] = 6;
    out[offset + 18] = 0;
    out[offset + 19] = 0;
    out[offset + 20] = 0;
    writePngChunkCrc(out, offset, 13);
    offset += 25;

    out.writeUInt32BE(idat.length, offset);
    out.write("IDAT", offset + 4, 4, "ascii");
    idat.copy(out, offset + 8);
    writePngChunkCrc(out, offset, idat.length);
    offset += 12 + idat.length;

    out.writeUInt32BE(0, offset);
    out.write("IEND", offset + 4, 4, "ascii");
    writePngChunkCrc(out, offset, 0);
    return out;
}

interface TexPngScanlines {
    width: number;
    height: number;
    scanlines: Buffer;
}

function decodeTexToScanlinesWithWasm(payload: Buffer, info: TexHeaderInfo): TexPngScanlines | null {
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
        const scanlines = Buffer.from(new Uint8Array(wasm.memory.buffer, scanPtr, scanLen));
        return { width: outW, height: outH, scanlines };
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

function decodeTexToPngWithWasm(payload: Buffer, info: TexHeaderInfo): Buffer | null {
    const decoded = decodeTexToScanlinesWithWasm(payload, info);
    if (!decoded) return null;
    return assemblePngBuffer(decoded.width, decoded.height, zlib.deflateSync(decoded.scanlines, { level: 1 }));
}

function rgbaToPngScanlines(rgba: Buffer, width: number, height: number): Buffer {
    const stride = width * 4;
    const raw = Buffer.allocUnsafe((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        const dst = y * (stride + 1);
        raw.fill(0, dst, dst + 1);
        rgba.copy(raw, dst + 1, y * stride, (y + 1) * stride);
    }
    return raw;
}

function encodeRgbaToPng(rgba: Buffer, width: number, height: number): Buffer {
    const raw = rgbaToPngScanlines(rgba, width, height);
    return assemblePngBuffer(width, height, zlib.deflateSync(raw, { level: 1 }));
}

function isTexPayloadWithinLimits(payload: Buffer, info: TexHeaderInfo): boolean {
    const mipW = Math.floor(info.mipW);
    const mipH = Math.floor(info.mipH);
    const outW = Math.min(Math.floor(info.imgW || mipW), mipW);
    const outH = Math.min(Math.floor(info.imgH || mipH), mipH);
    if (mipW <= 0 || mipH <= 0 || outW <= 0 || outH <= 0 || mipW > 8192 || mipH > 8192 || outW > 8192 || outH > 8192) {
        return false;
    }
    const rgbaBytes = outW * outH * 4;
    const scanBytes = (outW * 4 + 1) * outH;
    const rawBytes = info.isLz4 === 1 && info.uncompSize > 0 ? Math.floor(info.uncompSize) : payload.length;
    const downsampleBytes = outW > 3840 || outH > 2400
        ? Math.max(1, Math.floor(outW / 2)) * Math.max(1, Math.floor(outH / 2)) * 4
        : 0;
    return Number.isSafeInteger(rawBytes)
        && rawBytes >= 0
        && payload.length + rawBytes + rgbaBytes + scanBytes * 3 + downsampleBytes + 32 <= MAX_TEX_WORKING_BYTES;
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

function decodeDxt3AlphaBlock(block: Buffer, outRgba: Buffer, bx: number, by: number, width: number, height: number): void {
    const baseX = bx * 4;
    const baseY = by * 4;
    const interior = baseX + 4 <= width && baseY + 4 <= height;
    for (let py = 0; py < 4; py++) {
        const y = baseY + py;
        if (!interior && y >= height) continue;
        const alphaRow = block.readUInt16LE(py * 2);
        for (let px = 0; px < 4; px++) {
            const x = baseX + px;
            if (!interior && x >= width) continue;
            const alpha4 = (alphaRow >>> (px * 4)) & 0x0f;
            outRgba[(y * width + x) * 4 + 3] = (alpha4 << 4) | alpha4;
        }
    }
}

function decodeDxt5AlphaBlock(block: Buffer, outRgba: Buffer, bx: number, by: number, width: number, height: number): void {
    const a0 = block[0];
    const a1 = block[1];
    const palette = new Uint8Array(8);
    palette[0] = a0;
    palette[1] = a1;
    if (a0 > a1) {
        for (let step = 1; step <= 6; step++) {
            palette[step + 1] = Math.floor(((7 - step) * a0 + step * a1) / 7);
        }
    } else {
        for (let step = 1; step <= 4; step++) {
            palette[step + 1] = Math.floor(((5 - step) * a0 + step * a1) / 5);
        }
        palette[6] = 0;
        palette[7] = 255;
    }
    const indices = block.readUIntLE(2, 6);
    const baseX = bx * 4;
    const baseY = by * 4;
    const interior = baseX + 4 <= width && baseY + 4 <= height;
    for (let py = 0; py < 4; py++) {
        const y = baseY + py;
        if (!interior && y >= height) continue;
        for (let px = 0; px < 4; px++) {
            const x = baseX + px;
            if (!interior && x >= width) continue;
            const code = Math.floor(indices / (2 ** (3 * (py * 4 + px)))) & 7;
            outRgba[(y * width + x) * 4 + 3] = palette[code];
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

    if (format === 4 || format === 6 || format === 7) {
        const isDxt1 = format === 7;
        const blockBytes = isDxt1 ? 8 : 16;
        const colorOffset = isDxt1 ? 0 : 8;
        const blocksX = Math.max(1, Math.ceil(mipW / 4));
        const blocksY = Math.max(1, Math.ceil(mipH / 4));
        for (let by = 0; by < blocksY; by++) {
            if (by * 4 >= outH) break;
            for (let bx = 0; bx < blocksX; bx++) {
                if (bx * 4 >= outW) break;
                const off = (by * blocksX + bx) * blockBytes;
                if (off + blockBytes > raw.length) break;
                const block = raw.subarray(off, off + blockBytes);
                decodeDxtColorBlock(block, colorOffset, rgba, bx, by, outW, outH, isDxt1);
                if (format === 4) decodeDxt5AlphaBlock(block, rgba, bx, by, outW, outH);
                else if (format === 6) decodeDxt3AlphaBlock(block, rgba, bx, by, outW, outH);
            }
        }
        return rgba;
    }

    if (format === 8) {
        for (let y = 0; y < outH; y++) {
            const srcRow = y * mipW;
            const dstRow = y * outW * 4;
            if (srcRow + outW <= raw.length) {
                let x = 0;
                while (x + 4 <= outW) {
                    const d0 = dstRow + x * 4;
                    const d1 = d0 + 4;
                    const d2 = d1 + 4;
                    const d3 = d2 + 4;
                    const l0 = raw[srcRow + x];
                    const l1 = raw[srcRow + x + 1];
                    const l2 = raw[srcRow + x + 2];
                    const l3 = raw[srcRow + x + 3];
                    rgba[d0] = l0; rgba[d0 + 1] = l0; rgba[d0 + 2] = l0;
                    rgba[d1] = l1; rgba[d1 + 1] = l1; rgba[d1 + 2] = l1;
                    rgba[d2] = l2; rgba[d2 + 1] = l2; rgba[d2 + 2] = l2;
                    rgba[d3] = l3; rgba[d3 + 1] = l3; rgba[d3 + 2] = l3;
                    x += 4;
                }
                while (x < outW) {
                    const l = raw[srcRow + x];
                    const dst = dstRow + x * 4;
                    rgba[dst] = l; rgba[dst + 1] = l; rgba[dst + 2] = l;
                    x++;
                }
                continue;
            }
            for (let x = 0; x < outW; x++) {
                const l = raw[srcRow + x] ?? 0;
                const dst = dstRow + x * 4;
                rgba[dst] = l; rgba[dst + 1] = l; rgba[dst + 2] = l;
            }
        }
        return rgba;
    }

    if (format === 9) {
        for (let y = 0; y < outH; y++) {
            const srcRow = y * mipW * 2;
            const dstRow = y * outW * 4;
            if (srcRow + outW * 2 <= raw.length) {
                let x = 0;
                while (x + 4 <= outW) {
                    const s0 = srcRow + x * 2;
                    const s1 = s0 + 2;
                    const s2 = s1 + 2;
                    const s3 = s2 + 2;
                    const d0 = dstRow + x * 4;
                    const d1 = d0 + 4;
                    const d2 = d1 + 4;
                    const d3 = d2 + 4;
                    rgba[d0] = raw[s0]; rgba[d0 + 1] = raw[s0 + 1];
                    rgba[d1] = raw[s1]; rgba[d1 + 1] = raw[s1 + 1];
                    rgba[d2] = raw[s2]; rgba[d2 + 1] = raw[s2 + 1];
                    rgba[d3] = raw[s3]; rgba[d3 + 1] = raw[s3 + 1];
                    rgba[d0 + 2] = 0; rgba[d1 + 2] = 0; rgba[d2 + 2] = 0; rgba[d3 + 2] = 0;
                    x += 4;
                }
                while (x < outW) {
                    const src = srcRow + x * 2;
                    const dst = dstRow + x * 4;
                    rgba[dst] = raw[src]; rgba[dst + 1] = raw[src + 1];
                    rgba[dst + 2] = 0;
                    x++;
                }
                continue;
            }
            for (let x = 0; x < outW; x++) {
                const src = srcRow + x * 2;
                const dst = dstRow + x * 4;
                rgba[dst] = raw[src] ?? 0;
                rgba[dst + 1] = raw[src + 1] ?? 0;
                rgba[dst + 2] = 0;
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

/** Decode a raw .tex payload to a PNG buffer using Rust WASM with a pure-JS fallback. */
export function decodeTexPayloadToPng(payload: Buffer, info: TexHeaderInfo): Buffer | null {
    if (!isTexPayloadWithinLimits(payload, info)) return null;
    const wasmPng = decodeTexToPngWithWasm(payload, info);
    if (wasmPng) return wasmPng;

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

    return encodeRgbaToPng(rgba, outW, outH);
}

/** Decode a raw .tex payload to PNG with deflate work on the libuv worker pool. */
export async function decodeTexPayloadToPngAsync(payload: Buffer, info: TexHeaderInfo): Promise<Buffer | null> {
    if (!isTexPayloadWithinLimits(payload, info)) return null;
    try {
        const wasmDecoded = decodeTexToScanlinesWithWasm(payload, info);
        if (wasmDecoded) {
            const idat = await deflateAsync(wasmDecoded.scanlines, { level: 1 });
            return assemblePngBuffer(wasmDecoded.width, wasmDecoded.height, idat);
        }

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
        const scanlines = rgbaToPngScanlines(rgba, outW, outH);
        const idat = await deflateAsync(scanlines, { level: 1 });
        return assemblePngBuffer(outW, outH, idat);
    } catch {
        return null;
    }
}

/** Extract dominant accent color, WCAG luma, saturation, and dominant light angle via Rust WASM. */
export function analyzeRgbaWithWasm(
    rgbaBytes?: Uint8Array | Uint8ClampedArray | number[],
    width = 64,
    height = 64
): { ok: boolean; hex: string; luma: number; saturation: number; vivid: boolean; lightAngle: number; } {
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

/** Generate a base64 PNG displacement map for SVG feDisplacementMap using Rust squircle SDF. */
export function generateSdfLensPngDataUri(
    width = 240,
    height = 84,
    radius = 28,
    bevel = 20,
    gravStrength = 0.75
): string | null {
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

        const png = assemblePngBuffer(w, h, idat);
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

export function readWallpaperSnapshot(cacheKey = ""): string | null {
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

export function writeWallpaperSnapshot(cacheKey = "", dataUrl = ""): boolean {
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

export function getSnapshotCacheStats(): { snapshotCount: number; snapshotBytes: number; } {
    const dir = getSnapshotCacheDir();
    if (!dir || !fs.existsSync(dir)) return { snapshotCount: 0, snapshotBytes: 0 };
    let snapshotCount = 0;
    let snapshotBytes = 0;
    try {
        for (const name of fs.readdirSync(dir)) {
            if (!name.endsWith("_gpu.jpg")) continue;
            const st = fs.statSync(path.join(dir, name));
            if (st.isFile()) {
                snapshotCount++;
                snapshotBytes += st.size;
            }
        }
    } catch {
        // ignore read error
    }
    return { snapshotCount, snapshotBytes };
}

export function clearSnapshotDiskAndLensCache(): number {
    sdfLensCache.clear();
    const dir = getSnapshotCacheDir();
    if (!dir || !fs.existsSync(dir)) return 0;
    let removed = 0;
    try {
        for (const name of fs.readdirSync(dir)) {
            if (!name.endsWith("_gpu.jpg")) continue;
            try {
                fs.unlinkSync(path.join(dir, name));
                removed++;
            } catch {
                // ignore locked file
            }
        }
    } catch {
        // ignore read error
    }
    return removed;
}
