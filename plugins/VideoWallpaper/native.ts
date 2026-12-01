/*
 * Equicord UserPlugin: VideoWallpaper (Native Wallpaper Engine Bridge)
 * Copyright (c) 2026 talya1412 & contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { CspPolicies, ImageMediaAndCssSrc } from "@main/csp";
import fs from "node:fs";
import type { IpcMainInvokeEvent } from "electron";
import { getAudioSyncStatus, setAudioSyncEnabled, triggerMediaControl } from "./audioSidecar";
import { clearMediaServerCaches, ensureStreamServer } from "./mediaServer";
import { clearPkgReaderCaches } from "./pkgReader";
import type {
    SmtcMediaResult,
    SteamWorkshopBrowseResult,
    SteamWorkshopDownloadResult,
    SteamWorkshopItem,
    SteamWorkshopSort,
    UpdateCheckResult,
    UpdateInstallResult,
    WallpaperEngineActiveResult,
    WallpaperEngineImportedSettings,
    WallpaperEngineItem,
    WallpaperEngineLibraryResult,
    WePropertyDescriptor,
    WePropertyOption
} from "./nativeTypes";
import { checkLatestRelease, installReleaseUpdate } from "./updaterBridge";
import {
    checkSteamWorkshopDownloadStatus,
    deleteManagedWorkshopItem,
    downloadSteamWorkshopItem,
    getManagedWorkshopStats,
    searchSteamWorkshopOnline
} from "./workshopBridge";
import { pollSmtcNowPlaying, stopSmtcWorker } from "./smtcBridge";
import {
    analyzeRgbaWithWasm,
    clearSnapshotDiskAndLensCache,
    generateSdfLensPngDataUri,
    getSnapshotCacheStats,
    getTexWasm,
    readWallpaperSnapshot,
    writeWallpaperSnapshot
} from "./texCodec";
import {
    applyToDesktopWallpaperEngine,
    discoverPaths,
    invalidateDiscoveryCache,
    openWeItemFolder,
    queryActiveWallpaperEngine,
    queryWallpaperEngineLibrary,
    readWeConfig,
    resolveWeMediaByPath
} from "./weDiscovery";

// Allow local loopback streaming for Wallpaper Engine MP4/WebM/PNG/GIF videos, images, Web HTML frames, WASAPI audio, and Steam Workshop thumbnails.
CspPolicies["http://127.0.0.1:*"] = [...ImageMediaAndCssSrc, "frame-src", "connect-src"];
CspPolicies["https://images.steamusercontent.com"] = ImageMediaAndCssSrc;
CspPolicies["https://steamuserimages-a.akamaihd.net"] = ImageMediaAndCssSrc;

export type {
    SmtcMediaResult,
    SteamWorkshopBrowseResult,
    SteamWorkshopDownloadResult,
    SteamWorkshopItem,
    SteamWorkshopSort,
    UpdateCheckResult,
    UpdateInstallResult,
    WallpaperEngineActiveResult,
    WallpaperEngineImportedSettings,
    WallpaperEngineItem,
    WallpaperEngineLibraryResult,
    WePropertyDescriptor,
    WePropertyOption
};

export async function getActiveWallpaperEngine(
    _: IpcMainInvokeEvent,
    customPath?: string,
    preferredMonitor?: string,
    lastMtime?: number
): Promise<WallpaperEngineActiveResult> {
    return queryActiveWallpaperEngine(customPath, preferredMonitor, lastMtime);
}

export async function listWallpaperEngineLibrary(
    _: IpcMainInvokeEvent,
    customPath?: string,
    preferredMonitor?: string
): Promise<WallpaperEngineLibraryResult> {
    return queryWallpaperEngineLibrary(customPath, preferredMonitor);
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
    return resolveWeMediaByPath(filePath, customPath, preferredMonitor);
}

export async function getWallpaperEngineAudioSyncStatus(_?: IpcMainInvokeEvent) {
    return getAudioSyncStatus();
}

export async function setWallpaperEngineAudioSync(_?: IpcMainInvokeEvent, enabled?: boolean) {
    return setAudioSyncEnabled(enabled);
}

export async function sendWallpaperEngineMediaControl(_?: IpcMainInvokeEvent, action?: string) {
    return triggerMediaControl(action);
}

export function stopWallpaperEngineNowPlayingWorker() {
    stopSmtcWorker();
}

export async function getWallpaperEngineNowPlaying(_?: IpcMainInvokeEvent): Promise<SmtcMediaResult> {
    return pollSmtcNowPlaying();
}

export async function analyzeRgbaDominantColor(
    _?: IpcMainInvokeEvent,
    rgbaBytes?: Uint8Array | Uint8ClampedArray | number[],
    width = 64,
    height = 64
) {
    return analyzeRgbaWithWasm(rgbaBytes, width, height);
}

export async function getWallpaperSnapshot(_?: IpcMainInvokeEvent, cacheKey = ""): Promise<string | null> {
    return readWallpaperSnapshot(cacheKey);
}

export async function saveWallpaperSnapshot(_?: IpcMainInvokeEvent, cacheKey = "", dataUrl = ""): Promise<boolean> {
    return writeWallpaperSnapshot(cacheKey, dataUrl);
}

export async function generateSdfLensDataUri(
    _?: IpcMainInvokeEvent,
    width = 240,
    height = 84,
    radius = 28,
    bevel = 20,
    gravStrength = 0.75
): Promise<string | null> {
    return generateSdfLensPngDataUri(width, height, radius, bevel, gravStrength);
}

export async function openWallpaperEngineFolder(
    _: IpcMainInvokeEvent,
    folderPath: string,
    customPath?: string
): Promise<{ ok: boolean; error?: string; }> {
    return openWeItemFolder(folderPath, customPath);
}

export async function browseSteamWorkshop(
    _: IpcMainInvokeEvent,
    query = "",
    sort: SteamWorkshopSort = "trend",
    page = 1,
    customPath?: string,
    tag = ""
): Promise<SteamWorkshopBrowseResult> {
    return searchSteamWorkshopOnline(query, sort, page, customPath, tag);
}

export async function downloadSteamWorkshopWallpaper(
    _: IpcMainInvokeEvent,
    idOrUrl: string,
    customPath?: string
): Promise<SteamWorkshopDownloadResult> {
    return downloadSteamWorkshopItem(idOrUrl, customPath);
}

export async function getSteamWorkshopDownloadStatus(
    _: IpcMainInvokeEvent,
    idOrUrl: string,
    customPath?: string
): Promise<SteamWorkshopDownloadResult> {
    return checkSteamWorkshopDownloadStatus(idOrUrl, customPath);
}

export async function applyWallpaperToDesktopWe(
    _: IpcMainInvokeEvent,
    folderPath: string,
    customPath?: string
): Promise<{ ok: boolean; error?: string; }> {
    return applyToDesktopWallpaperEngine(folderPath, customPath);
}

export async function getVideoWallpaperCacheInfo(_?: IpcMainInvokeEvent) {
    return {
        ...getSnapshotCacheStats(),
        ...getManagedWorkshopStats()
    };
}

export async function clearVideoWallpaperCache(_?: IpcMainInvokeEvent) {
    const snapshotsRemoved = clearSnapshotDiskAndLensCache();
    clearPkgReaderCaches();
    clearMediaServerCaches();
    invalidateDiscoveryCache();
    return { ok: true, snapshotsRemoved };
}

export async function deleteDownloadedWorkshopItem(_?: IpcMainInvokeEvent, idOrUrl = "") {
    return deleteManagedWorkshopItem(idOrUrl);
}

export async function checkVideoWallpaperUpdate(
    _: IpcMainInvokeEvent,
    currentVersion: string,
    explicitEquicordDir?: string,
    force = false
): Promise<UpdateCheckResult> {
    return checkLatestRelease(currentVersion, explicitEquicordDir, force);
}

export async function installVideoWallpaperUpdate(
    _: IpcMainInvokeEvent,
    currentVersion: string,
    explicitEquicordDir?: string
): Promise<UpdateInstallResult> {
    return installReleaseUpdate(currentVersion, explicitEquicordDir);
}
