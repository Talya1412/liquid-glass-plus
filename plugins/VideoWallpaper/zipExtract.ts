/*
 * Equicord/Vencord UserPlugin: VideoWallpaper (Pure-Node Cross-Platform ZIP Extractor)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export interface ZipExtractStats {
    fileCount: number;
    totalBytes: number;
}

function findEocdOffset(buf: Buffer): number {
    const minOff = Math.max(0, buf.length - 65_557);
    for (let i = buf.length - 22; i >= minOff; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) {
            return i;
        }
    }
    return -1;
}

function sanitizeZipEntryPath(destDir: string, entryName: string): string | null {
    const normalized = entryName.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!normalized || normalized.includes("\0")) return null;
    if (/^[a-zA-Z]:/.test(normalized)) return null;
    const parts = normalized.split("/").filter(Boolean);
    if (parts.length === 0 || parts.some(p => p === "." || p === "..")) return null;
    const resolvedDest = path.resolve(destDir);
    const outPath = path.resolve(resolvedDest, ...parts);
    const rel = path.relative(resolvedDest, outPath);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
    return outPath;
}

export function extractZipBufferToDir(buf: Buffer, destDir: string): ZipExtractStats {
    if (!Buffer.isBuffer(buf) || buf.length < 22) {
        throw new Error("Invalid or truncated ZIP archive.");
    }
    const eocdOff = findEocdOffset(buf);
    if (eocdOff < 0) {
        throw new Error("ZIP end-of-central-directory signature not found.");
    }

    const totalEntries = buf.readUInt16LE(eocdOff + 10);
    const cdSize = buf.readUInt32LE(eocdOff + 12);
    const cdOffset = buf.readUInt32LE(eocdOff + 16);
    if (cdOffset + cdSize > buf.length) {
        throw new Error("ZIP central directory exceeds archive bounds.");
    }

    fs.mkdirSync(destDir, { recursive: true });
    let offset = cdOffset;
    let fileCount = 0;
    let totalBytes = 0;

    for (let i = 0; i < totalEntries && offset + 46 <= cdOffset + cdSize; i++) {
        const sig = buf.readUInt32LE(offset);
        if (sig !== 0x02014b50) {
            throw new Error(`Corrupt ZIP central directory header at ${offset}.`);
        }
        const flags = buf.readUInt16LE(offset + 8);
        const method = buf.readUInt16LE(offset + 10);
        const compSize = buf.readUInt32LE(offset + 20);
        const uncompSize = buf.readUInt32LE(offset + 24);
        const nameLen = buf.readUInt16LE(offset + 28);
        const extraLen = buf.readUInt16LE(offset + 30);
        const commentLen = buf.readUInt16LE(offset + 32);
        const externalAttrs = buf.readUInt32LE(offset + 38);
        const localHeaderOffset = buf.readUInt32LE(offset + 42);

        const nameStart = offset + 46;
        const rawName = buf.subarray(nameStart, nameStart + nameLen).toString("utf8");
        offset = nameStart + nameLen + extraLen + commentLen;

        if ((flags & 0x01) !== 0) {
            throw new Error(`Encrypted ZIP entries are not supported (${rawName}).`);
        }

        const outPath = sanitizeZipEntryPath(destDir, rawName);
        if (!outPath) continue;

        if (rawName.endsWith("/")) {
            fs.mkdirSync(outPath, { recursive: true });
            continue;
        }

        if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
            throw new Error(`Invalid ZIP local header for ${rawName}.`);
        }
        const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
        const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const dataEnd = dataStart + compSize;
        if (dataEnd > buf.length) {
            throw new Error(`Truncated ZIP entry payload for ${rawName}.`);
        }

        const compressed = buf.subarray(dataStart, dataEnd);
        let payload: Buffer;
        if (method === 0) {
            payload = compressed;
        } else if (method === 8) {
            payload = zlib.inflateRawSync(compressed);
        } else {
            throw new Error(`Unsupported ZIP compression method ${method} for ${rawName}.`);
        }

        if (uncompSize > 0 && uncompSize !== 0xffffffff && payload.length !== uncompSize) {
            throw new Error(`Size mismatch while inflating ${rawName}.`);
        }

        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, payload);

        if (process.platform !== "win32") {
            const unixMode = (externalAttrs >>> 16) & 0o777;
            if (unixMode !== 0) {
                try {
                    fs.chmodSync(outPath, unixMode);
                } catch {
                    // ignore chmod failures on filesystems without posix perms
                }
            }
        }

        fileCount += 1;
        totalBytes += payload.length;
    }

    return { fileCount, totalBytes };
}

export function extractZipFileToDir(zipPath: string, destDir: string): ZipExtractStats {
    const buf = fs.readFileSync(zipPath);
    return extractZipBufferToDir(buf, destDir);
}
