/*
 * Equicord UserPlugin: VideoWallpaper (Shared Native Types & Cache Helpers)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".m4v", ".mkv", ".ogv"]);
export const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif"]);

export const SLIDE_SWITCH_MS: Record<number, number> = {
    1: 60_000,
    2: 300_000,
    3: 600_000,
    4: 1_800_000,
    5: 3_600_000
};

export const MIME_TYPES: Record<string, string> = {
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
    /** Original Wallpaper Engine project type, separate from the detected media kind. */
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
    tags?: string[];
    supportsAudio?: boolean;
    isActive: boolean;
    importedSettings: WallpaperEngineImportedSettings;
}

export interface UpdateCheckResult {
    ok: boolean;
    currentVersion: string;
    latestVersion: string;
    hasUpdate: boolean;
    releaseUrl?: string;
    releaseNotes?: string;
    publishedAt?: string;
    fullZipUrl?: string;
    win64ZipUrl?: string;
    equicordDir?: string | null;
    themeInstalled?: boolean;
    error?: string;
}

export interface UpdateInstallResult {
    ok: boolean;
    updatedTheme?: boolean;
    updatedSidecar?: boolean;
    rebuildingEquicord?: boolean;
    restartingDiscord?: boolean;
    message?: string;
    error?: string;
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

export interface DiscoveredPaths {
    installDir: string;
    configPath: string;
    workshopDir: string;
    projectDirs: string[];
    allowedRoots: string[];
}

export interface PkgEntry {
    name: string;
    offset: number;
    size: number;
}

export interface TexHeaderInfo {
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

export interface SceneFullAsset {
    entryName: string;
    mediaKind: "video" | "image";
    kind: "mp4" | "png" | "jpg" | "webp" | "raw";
    byteStart: number;
    byteEnd: number;
    byteLength: number;
    width: number;
    height: number;
}

export interface SceneAudioAsset {
    entryName: string;
    kind: "mp3" | "ogg" | "wav";
    byteStart: number;
    byteEnd: number;
}

export interface ParsedWeConfig {
    monitors: string[];
    selected: Record<string, string>;
    wproperties: Record<string, Record<string, Record<string, any>>>;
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

export type SteamWorkshopSort = "trend" | "toprated" | "mostrecent" | "totaluniquesubscribers";

export interface SteamWorkshopItem {
    id: string;
    title: string;
    previewUrl: string;
    fileUrl: string;
    filename: string;
    fileSize: number;
    subscriptions: number;
    favorited: number;
    views: number;
    timeUpdated: number;
    tags: string[];
    /** Best-effort Wallpaper Engine project type inferred from workshop tags. */
    weType: string;
    hasDirectFileUrl: boolean;
    isInstalled: boolean;
    localFolder?: string;
}

export interface SteamWorkshopBrowseResult {
    ok: boolean;
    page: number;
    items: SteamWorkshopItem[];
    error?: string;
}

export interface SteamWorkshopDownloadResult {
    ok: boolean;
    status: "installed" | "downloading" | "waiting_steam" | "error";
    folderPath?: string;
    steamOpened?: boolean;
    error?: string;
}

/** Insert or promote an entry in a bounded insertion-ordered Map cache. */
export function setBoundedCache<K, V>(map: Map<K, V>, key: K, val: V, maxSize: number): void {
    if (map.has(key)) {
        map.delete(key);
    } else if (map.size >= maxSize) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
    }
    map.set(key, val);
}
