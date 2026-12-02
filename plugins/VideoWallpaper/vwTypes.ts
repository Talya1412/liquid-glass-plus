/*
 * Equicord UserPlugin: VideoWallpaper (Shared Renderer Types & Constants)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PluginNative } from "@utils/types";
import type { WallpaperEngineImportedSettings } from "./native";

export const STAGE_HOST_ID = "equicord-video-wallpaper-stage";
export const VIDEO_ID = "equicord-video-wallpaper";
export const IMAGE_ID = "equicord-video-wallpaper-image";
export const WEB_ID = "equicord-video-wallpaper-web";
export const SCENE_AUDIO_ID = "equicord-video-wallpaper-scene-audio";
export const BACKDROP_ID = "equicord-video-wallpaper-backdrop";
export const SCRIM_ID = "equicord-video-wallpaper-scrim";
export const FX_CANVAS_ID = "equicord-video-wallpaper-fx";
export const STYLE_ID = "equicord-video-wallpaper-style";
export const ACCENT_STYLE_ID = "equicord-video-wallpaper-accent";
export const MATERIAL_STYLE_ID = "equicord-video-wallpaper-material";
export const SDF_SVG_ID = "equicord-vw-sdf-svg";

export const LOCAL_VIDEO_KEY = "VideoWallpaper_localVideo";
export const LOCAL_VIDEO_LIBRARY_PREFIX = "VideoWallpaper_localVideo:";
export const LIBRARY_KEY = "VideoWallpaper_library";
export const WE_SYNC_KEY = "VideoWallpaper_weOverride";
export const WE_PROP_OVERRIDES_KEY = "VideoWallpaper_wePropertyOverrides";
export const WE_FAVORITES_KEY = "VideoWallpaper_weFavorites";

export const DEFAULT_VIDEO_URL = "https://v1.pinimg.com/videos/iht/expMp4/45/da/55/45da55b6bb1e2758e51fb1c9446d8a8e_720w.mp4";
export const REPO_URL = "https://github.com/Talya1412/liquid-glass-plus";
export const PLUGIN_SOURCE_URL = "https://github.com/Talya1412/liquid-glass-plus/tree/main/plugins/VideoWallpaper";
export const VW_PLUGIN_VERSION = "3.2.0";

export type FitMode = "cover" | "contain" | "fill";
export type FocalPosition = "center" | "top" | "bottom" | "left" | "right";
export type PlaybackStatus = "playing" | "paused" | "loading" | "error";
export type StageKind = "video" | "image" | "web";
export type UiLang = "en" | "vi";
export type StandaloneMode = "auto" | "on" | "off";

export type NativeBridge = PluginNative<typeof import("./native")>;

export const Native: NativeBridge | undefined = typeof VencordNative !== "undefined"
    ? (VencordNative?.pluginHelpers?.VideoWallpaper as NativeBridge | undefined)
    : undefined;

export interface StoredLocalVideo {
    id?: string;
    name: string;
    type: string;
    size: number;
    blob?: Blob;
}

export interface FilterSnapshot {
    brightness: number;
    contrast: number;
    saturate: number;
    blur: number;
    tintOpacity: number;
    vignette: number;
    hueRotate: number;
    videoOpacity: number;
    playbackRate: number;
    scale: number;
    mirror: boolean;
    fitMode: FitMode;
    objectPosition: FocalPosition;
}

export interface LibraryPreset {
    id: string;
    name: string;
    kind: "url" | "local";
    url?: string;
    lightUrl?: string;
    fileName?: string;
    fileSize?: number;
    localVideoId?: string;
    blob?: Blob;
    filters: FilterSnapshot;
    createdAt: number;
}

export interface ExportablePreset {
    name: string;
    url: string;
    lightUrl?: string;
    filters: Partial<FilterSnapshot>;
}

export interface StoredWeOverride {
    itemId: string;
    title: string;
    weType: string;
    mediaKind: StageKind;
    mediaPath: string;
    folderPath: string;
    fileSize: number;
    previewUrl?: string;
    isWebWallGl?: boolean;
    livingDrift?: boolean;
    hasAnimatedPreview?: boolean;
    hasEmbeddedMp4?: boolean;
    sceneAudioUrl?: string;
    sceneResolution?: string;
    slideUrls?: string[];
    slideIntervalMs?: number | null;
    importedSettings?: WallpaperEngineImportedSettings;
}

export interface WeStatusInfo {
    found: boolean;
    monitor: string;
    monitors: string[];
    activeTitle: string;
    activeType: string;
    error?: string;
}

export interface StatusSnapshot {
    status: PlaybackStatus;
    detail: string;
    cachedPaused: boolean;
    uiSignature: string;
    localMeta: { name: string; size: number; } | null;
    weOverride: StoredWeOverride | null;
    weOverrideSignature: string;
    weStatus: WeStatusInfo;
    activeAccentColor: string | null;
    activePropOverrides: Record<string, boolean | number | string>;
    activeSource: string;
    activeMediaKind: StageKind;
    errorMessage: string | null;
    resolution: string | null;
    liveFps: number | null;
    activePresetId: string | null;
    library: LibraryPreset[];
    audioSyncAvailable: boolean;
    audioSyncRunning: boolean;
}

export interface LookPreset {
    id: string;
    label: string;
    filters: Partial<FilterSnapshot>;
}

export interface NowPlayingMediaPayload {
    hasMedia: boolean;
    playing: boolean;
    state: 0 | 1 | 2;
    title: string;
    artist: string;
    album: string;
    albumArtist: string;
    position: number;
    duration: number;
    thumbnail?: string;
}
