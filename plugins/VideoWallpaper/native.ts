/*
 * Equicord UserPlugin: VideoWallpaper (Native Wallpaper Engine Bridge)
 * Copyright (c) 2026 talya1412 & contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { CspPolicies, ImageMediaAndCssSrc } from "@main/csp";
import { dialog, type IpcMainInvokeEvent } from "electron";
import path from "node:path";
import { getAudioSyncStatus, setAudioSyncEnabled, triggerMediaControl } from "./audioSidecar";
import { buildClientRuntimeInfo } from "./clientPaths";
import { buildStreamUrl, clearMediaServerCaches, ensureStreamServer, registerAllowedRoots } from "./mediaServer";
import { clearPkgReaderCaches } from "./pkgReader";
import {
    applyCustomSplash,
    getCustomSplashStatus,
    restoreCustomSplash
} from "./splashBridge";
import {
    IMAGE_EXTS,
    VIDEO_EXTS,
    type ClientRuntimeInfo,
    type SmtcMediaResult,
    type SplashApplyResult,
    type SplashStatusResult,
    type SplashThemeId,
    type SteamCmdStatusResult,
    type SteamWorkshopBrowseResult,
    type SteamWorkshopDownloadResult,
    type SteamWorkshopItem,
    type SteamWorkshopSort,
    type UpdateCheckResult,
    type UpdateInstallResult,
    type UpdateReleaseEntry,
    type UpdateReleasesListResult,
    type WallpaperEngineActiveResult,
    type WallpaperEngineImportedSettings,
    type WallpaperEngineItem,
    type WallpaperEngineLibraryResult,
    type WeLibraryScanOptions,
    type WePropertyDescriptor,
    type WePropertyOption
} from "./nativeTypes";
import {
    checkVideoWallpaperUpdate as checkLatestRelease,
    installVideoWallpaperUpdate as installReleaseUpdate,
    listVideoWallpaperReleases as listAvailableReleases
} from "./updaterBridge";
import {
    cancelDepotQrLogin,
    checkSteamWorkshopDownloadStatus,
    deleteManagedWorkshopItem,
    downloadSteamWorkshopItem,
    getDepotQrStatus,
    getManagedWorkshopStats,
    getSteamCmdStatus,
    loginSteamCmdAccount,
    logoutSteamCmdAccount,
    searchSteamWorkshopOnline,
    setupHeadlessSteamCmd,
    startDepotQrLogin,
    type DepotQrState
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
    getScanPathsReport,
    invalidateDiscoveryCache,
    openWeItemFolder,
    queryActiveWallpaperEngine,
    queryWallpaperEngineLibrary,
    readWeConfigAsync,
    resolveWeMediaByPath
} from "./weDiscovery";

// Allow local loopback streaming for Wallpaper Engine MP4/WebM/PNG/GIF videos, images, Web HTML frames, audio, and Steam Workshop thumbnails.
try {
    if (CspPolicies) {
        CspPolicies["http://127.0.0.1:*"] = [...ImageMediaAndCssSrc, "frame-src", "connect-src"];
        CspPolicies["https://images.steamusercontent.com"] = ImageMediaAndCssSrc;
        CspPolicies["https://steamuserimages-a.akamaihd.net"] = ImageMediaAndCssSrc;
    }
} catch {
    // Web / unsupported main CSP builds continue cleanly.
}

export type {
    ClientRuntimeInfo,
    DepotQrState,
    SmtcMediaResult,
    SplashApplyResult,
    SplashStatusResult,
    SplashThemeId,
    SteamCmdStatusResult,
    SteamWorkshopBrowseResult,
    SteamWorkshopDownloadResult,
    SteamWorkshopItem,
    SteamWorkshopSort,
    UpdateCheckResult,
    UpdateInstallResult,
    UpdateReleaseEntry,
    UpdateReleasesListResult,
    WallpaperEngineActiveResult,
    WallpaperEngineImportedSettings,
    WallpaperEngineItem,
    WallpaperEngineLibraryResult,
    WeLibraryScanOptions,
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
    preferredMonitor?: string,
    scanOptions?: WeLibraryScanOptions
): Promise<WallpaperEngineLibraryResult> {
    return queryWallpaperEngineLibrary(customPath, preferredMonitor, scanOptions);
}

export async function warmVideoWallpaperRuntime(_?: IpcMainInvokeEvent, customPath?: string): Promise<boolean> {
    try {
        getTexWasm();
        const [, discovered] = await Promise.all([
            ensureStreamServer(),
            discoverPaths(customPath)
        ]);
        if (discovered?.configPath) await readWeConfigAsync(discovered.configPath);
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
    customPath?: string,
    mode: "auto" | "steamcmd" | "steam" = "auto"
): Promise<SteamWorkshopDownloadResult> {
    return downloadSteamWorkshopItem(idOrUrl, customPath, mode);
}

export async function getSteamCmdInfo(_?: IpcMainInvokeEvent): Promise<SteamCmdStatusResult> {
    return getSteamCmdStatus();
}

export async function installHeadlessSteamCmd(_?: IpcMainInvokeEvent): Promise<SteamCmdStatusResult> {
    return setupHeadlessSteamCmd();
}

export async function loginSteamCmd(
    _: IpcMainInvokeEvent,
    username: string,
    password?: string,
    guardCode?: string
): Promise<SteamCmdStatusResult> {
    return loginSteamCmdAccount(username, password, guardCode);
}

export async function logoutSteamCmd(_?: IpcMainInvokeEvent): Promise<SteamCmdStatusResult> {
    return logoutSteamCmdAccount();
}

export async function getVideoWallpaperScanSummary(
    _: IpcMainInvokeEvent,
    customPath?: string,
    extraPaths?: string[]
) {
    return getScanPathsReport(customPath, extraPaths);
}

export async function pickWallpaperScanFolders(_?: IpcMainInvokeEvent): Promise<string[]> {
    const res = await dialog.showOpenDialog({
        title: "Select Wallpaper / Media Folders",
        properties: ["openDirectory", "multiSelections"]
    });
    return res.canceled ? [] : (res.filePaths || []);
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

export async function listVideoWallpaperReleases(
    _: IpcMainInvokeEvent,
    force = false
): Promise<UpdateReleasesListResult> {
    return listAvailableReleases(force);
}

export async function installVideoWallpaperUpdate(
    _: IpcMainInvokeEvent,
    currentVersion: string,
    explicitEquicordDir?: string,
    targetTag?: string
): Promise<UpdateInstallResult> {
    return installReleaseUpdate(currentVersion, explicitEquicordDir, targetTag);
}

export async function getVideoWallpaperClientInfo(
    _: IpcMainInvokeEvent,
    explicitEquicordDir?: string
): Promise<ClientRuntimeInfo> {
    const info = buildClientRuntimeInfo(explicitEquicordDir);
    const splash = await getCustomSplashStatus().catch(() => null);
    if (splash) {
        info.hasCustomSplash = splash.patchedCount > 0;
        info.activeSplashTheme = splash.activeTheme;
    }
    return info;
}

export async function getCustomDiscordSplashStatus(_?: IpcMainInvokeEvent): Promise<SplashStatusResult> {
    return getCustomSplashStatus();
}

export async function applyCustomDiscordSplash(
    _: IpcMainInvokeEvent,
    themeId: SplashThemeId = "obsidian-prism",
    customTitle = "Discord",
    customSubtitle = "Liquid Glass+ Edition"
): Promise<SplashApplyResult> {
    return applyCustomSplash(themeId, customTitle, customSubtitle);
}

export async function restoreCustomDiscordSplash(_?: IpcMainInvokeEvent): Promise<SplashApplyResult> {
    return restoreCustomSplash();
}

export async function startSteamWorkshopQrLogin(_?: IpcMainInvokeEvent): Promise<DepotQrState> {
    return startDepotQrLogin();
}

export async function getSteamWorkshopQrLoginStatus(_?: IpcMainInvokeEvent): Promise<DepotQrState> {
    return getDepotQrStatus();
}

export async function cancelSteamWorkshopQrLogin(_?: IpcMainInvokeEvent): Promise<DepotQrState> {
    return cancelDepotQrLogin();
}

export async function pickLocalWallpaperFile(_?: IpcMainInvokeEvent): Promise<{
    ok: boolean;
    filePath?: string;
    streamUrl?: string;
    mediaKind?: "video" | "image";
}> {
    const res = await dialog.showOpenDialog({
        title: "Select Local Video or Image Wallpaper",
        properties: ["openFile"],
        filters: [
            { name: "Wallpapers (Video & Image)", extensions: ["mp4", "webm", "mov", "m4v", "mkv", "gif", "webp", "png", "jpg", "jpeg", "avif"] },
            { name: "All Files", extensions: ["*"] }
        ]
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false };
    const picked = res.filePaths[0];
    registerAllowedRoots([path.dirname(picked)]);
    const port = await ensureStreamServer();
    const ext = path.extname(picked).toLowerCase();
    const mediaKind = VIDEO_EXTS.has(ext) ? "video" : IMAGE_EXTS.has(ext) ? "image" : "video";
    return {
        ok: true,
        filePath: picked,
        streamUrl: buildStreamUrl(port, picked),
        mediaKind
    };
}
