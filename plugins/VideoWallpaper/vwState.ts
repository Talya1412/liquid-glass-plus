/*
 * Equicord UserPlugin: VideoWallpaper (Shared Runtime State & Filter Helpers)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ThemeStore } from "@webpack/common";
import type { UpdateCheckResult, WallpaperEngineItem } from "./native";
import { settings } from "./vwSettings";
import type {
    FilterSnapshot,
    FitMode,
    FocalPosition,
    LibraryPreset,
    NowPlayingMediaPayload,
    PlaybackStatus,
    StageKind,
    StatusSnapshot,
    StoredWeOverride,
    WeStatusInfo
} from "./vwTypes";

let localBlobUrlValue: string | null = null;
type WarmSlotState = { url: string; el: HTMLVideoElement; timer: number; } | null;
let warmSlotValue: WarmSlotState = null;

function releaseWarmSlot(slot: Exclude<WarmSlotState, null>) {
    window.clearTimeout(slot.timer);
    slot.el.pause();
    slot.el.removeAttribute("src");
    slot.el.load();
}

export const vwState = {
    isPluginRunning: false,
    loadGeneration: 0,
    get localBlobUrl() {
        return localBlobUrlValue;
    },
    set localBlobUrl(next: string | null) {
        if (localBlobUrlValue && localBlobUrlValue !== next && localBlobUrlValue.startsWith("blob:")) {
            URL.revokeObjectURL(localBlobUrlValue);
        }
        localBlobUrlValue = next;
    },
    localMeta: null as { name: string; size: number; type?: string; } | null,
    localVideoId: null as string | null,
    currentStatus: "loading" as PlaybackStatus,
    currentDetail: "Initializing",
    currentError: null as string | null,
    currentActiveSource: "",
    currentActiveKind: "video" as StageKind,
    currentResolution: null as string | null,
    currentLiveFps: null as number | null,
    activePresetId: null as string | null,
    libraryPresets: [] as LibraryPreset[],
    activeWeOverride: null as StoredWeOverride | null,
    activeWeStreamUrl: "",
    weLastMtime: 0,
    weStatusInfo: { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "" } as WeStatusInfo,
    weWatchTimer: null as number | null,
    weLastDesktopDir: "",
    wePropOverrides: {} as Record<string, Record<string, boolean | number | string>>,
    wePropsSaveTimer: null as number | null,
    activeAccentColor: null as string | null,
    isLivingDriftActive: false,
    reducedMotionQuery: null as MediaQueryList | null,
    ambientTimer: null as number | null,
    isContainGapVisible: false,
    failedWebglFolders: new Set<string>(),
    activeSceneItemCache: null as WallpaperEngineItem | null,
    activeSceneLoadId: "",
    isSoftwareWebgl: false,
    sceneLoadSeq: 0,
    stageTransitionGen: 0,
    videoRevealedForGen: -1,
    stageReadyWatchdogTimer: null as number | null,
    updateInfo: null as UpdateCheckResult | null,
    updateInProgress: false,
    autoUpdateTimer: null as number | null,
    pointerRafId: null as number | null,
    pendingPointerCoords: null as { u: number; v: number; buttons: number; } | null,
    retireStageTimer: null as number | null,
    videoFpsTimer: null as number | null,
    prevVideoFrames: 0,
    prevVideoFpsAt: 0,
    get warmSlot() {
        return warmSlotValue;
    },
    set warmSlot(next: WarmSlotState) {
        if (warmSlotValue && warmSlotValue !== next) {
            if (warmSlotValue.timer !== next?.timer) window.clearTimeout(warmSlotValue.timer);
            if (!next || warmSlotValue.el !== next.el || warmSlotValue.url !== next.url) releaseWarmSlot(warmSlotValue);
        }
        warmSlotValue = next;
    },
    warmHoverTimer: null as number | null,
    contextLostRetries: 0,
    mediaSyncTimer: null as number | null,
    smtcPollInFlight: false,
    cachedSmtcMedia: null as NowPlayingMediaPayload | null,
    occlusionTimer: null as number | null,
    occlusionGen: 0,
    lastOcclusionActive: false,
    lastMediaSignature: "",
    weLibraryCache: [] as WallpaperEngineItem[],
    weFavorites: new Set<string>(),
    weRotationTimer: null as number | null,
    weRotationInFlight: false,
    activeSlideIndex: 0,
    activeSlideTimer: null as number | null,
    extractedDominantColor: null as string | null,
    analyzedColorKey: "",
    isOverLightBackdrop: false,
    activeLightAngle: 135,
    sdfLensesInjected: false,
    snapshotCaptureTimer: null as number | null,
    isUiPressureThrottled: false,
    uiPressureTimer: null as number | null,
    longTaskScore: 0,
    longTaskWindowAt: 0,
    longTaskObserver: null as PerformanceObserver | null,
    scrollBusyTimer: null as number | null,
    parallaxRafId: null as number | null,
    parallaxTargetX: 0,
    parallaxTargetY: 0,
    parallaxCurX: 0,
    parallaxCurY: 0,
    parallaxLastAt: 0,
    fxRafId: null as number | null,
    fxLastX: -9999,
    fxLastY: -9999,
    fxTrailPoints: [] as Array<{ x: number; y: number; t: number; }>,
    fxBurstRings: [] as Array<{ x: number; y: number; t: number; }>,
    gpuAdapterSummary: "",
    isSoftwareWebGl: false,
    activeRippleCount: 0,
    pointerDownAtMs: 0,
    delayedPointerUpTimer: null as number | null,
    focusLastHostEl: null as HTMLElement | null,
    focusLastUseAt: 0,
    focusLastGestureAt: 0,
    focusLastHandbackAt: 0,
    focusHandbackTimer: null as number | null,
    cachedPaused: false,
    cachedVw: typeof window !== "undefined" ? (window.innerWidth || 1) : 1920,
    cachedVh: typeof window !== "undefined" ? (window.innerHeight || 1) : 1080,
    backdropCtx: null as CanvasRenderingContext2D | null,
    lastWebNonTimelineSig: "",
    currentAudioUrl: null as string | null,
    audioSyncAvailable: false
};

export const statusListeners = new Set<() => void>();
const EMPTY_PROP_OVERRIDES: Record<string, boolean | number | string> = {};
let snapshotCache: StatusSnapshot | null = null;
let snapshotWeStatusSignature = "";
let snapshotPropOverridesSignature = "";
let snapshotUiSignature = "";
let snapshotWeOverrideSignature = "";
let snapshotLocalMetaSignature = "";

function getWeStatusSignature() {
    const info = vwState.weStatusInfo;
    return `${info.found}|${info.monitor}|${info.monitors.join("\u0000")}|${info.activeTitle}|${info.activeType}|${info.error || ""}`;
}

function getPropOverridesSignature(values: Record<string, boolean | number | string>) {
    return Object.keys(values).sort().map(key => `${key}:${typeof values[key]}:${String(values[key])}`).join("\u0000");
}

function getWeOverrideSignature() {
    const override = vwState.activeWeOverride;
    if (!override) return "";
    const raw: Record<string, boolean | number | string> = override.importedSettings?.rawProperties || {};
    const rawSignature = Object.keys(raw).sort().map(key => `${key}:${typeof raw[key]}:${String(raw[key])}`).join("\u0000");
    return [
        override.itemId,
        override.title,
        override.weType,
        override.mediaKind,
        override.mediaPath,
        override.folderPath,
        override.fileSize,
        override.previewUrl || "",
        override.importedSettings?.propertiesSchema?.length || 0,
        rawSignature
    ].join("\u0001");
}

function getLocalMetaSignature() {
    const meta = vwState.localMeta;
    return meta ? `${meta.name}\u0000${meta.size}` : "";
}

function getUiSignature() {
    const update = vwState.updateInfo;
    return [
        Array.from(vwState.weFavorites).sort().join("\u0000"),
        update?.hasUpdate,
        update?.latestVersion,
        update?.currentVersion,
        update?.releaseUrl,
        update?.publishedAt,
        update?.equicordDir,
        vwState.updateInProgress,
        vwState.gpuAdapterSummary,
        vwState.isSoftwareWebGl,
        vwState.isSoftwareWebgl
    ].join("\u0001");
}

export function notifyUi() {
    for (const cb of statusListeners) cb();
}

export function getSnapshot(): StatusSnapshot {
    const folderKey = vwState.activeWeOverride?.folderPath?.toLowerCase() || "";
    const activePropOverrides = folderKey && vwState.wePropOverrides[folderKey]
        ? vwState.wePropOverrides[folderKey]
        : EMPTY_PROP_OVERRIDES;
    const weStatusSignature = getWeStatusSignature();
    const propOverridesSignature = getPropOverridesSignature(activePropOverrides);
    const uiSignature = getUiSignature();
    const weOverrideSignature = getWeOverrideSignature();
    const localMetaSignature = getLocalMetaSignature();
    if (
        snapshotCache
        && snapshotCache.status === vwState.currentStatus
        && snapshotCache.detail === vwState.currentDetail
        && snapshotCache.cachedPaused === vwState.cachedPaused
        && snapshotCache.localMeta === vwState.localMeta
        && snapshotLocalMetaSignature === localMetaSignature
        && snapshotCache.weOverride === vwState.activeWeOverride
        && snapshotCache.weOverrideSignature === weOverrideSignature
        && snapshotWeOverrideSignature === weOverrideSignature
        && snapshotCache.weStatus === vwState.weStatusInfo
        && snapshotWeStatusSignature === weStatusSignature
        && snapshotCache.activeAccentColor === vwState.activeAccentColor
        && snapshotCache.activePropOverrides === activePropOverrides
        && snapshotPropOverridesSignature === propOverridesSignature
        && snapshotCache.activeSource === vwState.currentActiveSource
        && snapshotCache.activeMediaKind === vwState.currentActiveKind
        && snapshotCache.errorMessage === vwState.currentError
        && snapshotCache.resolution === vwState.currentResolution
        && snapshotCache.liveFps === vwState.currentLiveFps
        && snapshotCache.activePresetId === vwState.activePresetId
        && snapshotCache.library === vwState.libraryPresets
        && snapshotCache.audioSyncAvailable === vwState.audioSyncAvailable
        && snapshotCache.audioSyncRunning === Boolean(vwState.currentAudioUrl)
        && snapshotUiSignature === uiSignature
    ) return snapshotCache;

    snapshotWeStatusSignature = weStatusSignature;
    snapshotPropOverridesSignature = propOverridesSignature;
    snapshotUiSignature = uiSignature;
    snapshotWeOverrideSignature = weOverrideSignature;
    snapshotLocalMetaSignature = localMetaSignature;
    snapshotCache = {
        status: vwState.currentStatus,
        detail: vwState.currentDetail,
        cachedPaused: vwState.cachedPaused,
        uiSignature,
        localMeta: vwState.localMeta,
        weOverride: vwState.activeWeOverride,
        weOverrideSignature,
        weStatus: vwState.weStatusInfo,
        activeAccentColor: vwState.activeAccentColor,
        activePropOverrides,
        activeSource: vwState.currentActiveSource,
        activeMediaKind: vwState.currentActiveKind,
        errorMessage: vwState.currentError,
        resolution: vwState.currentResolution,
        liveFps: vwState.currentLiveFps,
        activePresetId: vwState.activePresetId,
        library: vwState.libraryPresets,
        audioSyncAvailable: vwState.audioSyncAvailable,
        audioSyncRunning: Boolean(vwState.currentAudioUrl)
    };
    return snapshotCache;
}

export function releaseRuntimeMediaReferences() {
    if (vwState.warmHoverTimer !== null) {
        window.clearTimeout(vwState.warmHoverTimer);
        vwState.warmHoverTimer = null;
    }
    if (vwState.warmSlot) {
        vwState.warmSlot = null;
    }
    vwState.localBlobUrl = null;
    vwState.activeSceneItemCache = null;
    vwState.activeSceneLoadId = "";
    vwState.cachedSmtcMedia = null;
    vwState.lastMediaSignature = "";
    vwState.currentAudioUrl = null;
}

export function formatBytes(bytes: number): string {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isLightTheme(): boolean {
    return ThemeStore.theme === "light";
}

export function captureFilters(): FilterSnapshot {
    return {
        brightness: settings.store.brightness,
        contrast: settings.store.contrast,
        saturate: settings.store.saturate,
        blur: settings.store.blur,
        tintOpacity: settings.store.tintOpacity,
        vignette: settings.store.vignette,
        hueRotate: settings.store.hueRotate,
        videoOpacity: settings.store.videoOpacity,
        playbackRate: settings.store.playbackRate,
        scale: settings.store.scale,
        mirror: settings.store.mirror,
        fitMode: settings.store.fitMode as FitMode,
        objectPosition: settings.store.objectPosition as FocalPosition
    };
}

export function applyFilterValues(partial: Partial<FilterSnapshot>) {
    if (partial.brightness !== undefined) settings.store.brightness = partial.brightness;
    if (partial.contrast !== undefined) settings.store.contrast = partial.contrast;
    if (partial.saturate !== undefined) settings.store.saturate = partial.saturate;
    if (partial.blur !== undefined) settings.store.blur = partial.blur;
    if (partial.tintOpacity !== undefined) settings.store.tintOpacity = partial.tintOpacity;
    if (partial.vignette !== undefined) settings.store.vignette = partial.vignette;
    if (partial.hueRotate !== undefined) settings.store.hueRotate = partial.hueRotate;
    if (partial.videoOpacity !== undefined) settings.store.videoOpacity = partial.videoOpacity;
    if (partial.playbackRate !== undefined) settings.store.playbackRate = partial.playbackRate;
    if (partial.scale !== undefined) settings.store.scale = partial.scale;
    if (partial.mirror !== undefined) settings.store.mirror = partial.mirror;
    if (partial.fitMode !== undefined) settings.store.fitMode = partial.fitMode;
    if (partial.objectPosition !== undefined) settings.store.objectPosition = partial.objectPosition;
}

export function rgbTripletToHex(val: unknown): string {
    if (typeof val !== "string") return "#000000";
    const parts = val.trim().split(/\s+/).map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return "#000000";
    return "#" + parts
        .map(n => Math.max(0, Math.min(255, Math.round(n <= 1 ? n * 255 : n))).toString(16).padStart(2, "0"))
        .join("");
}

export function hexToRgbTriplet(hex: string): string {
    const clean = hex.replace(/^#/, "");
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "0 0 0";
    const r = (Number.parseInt(clean.slice(0, 2), 16) / 255).toFixed(3);
    const g = (Number.parseInt(clean.slice(2, 4), 16) / 255).toFixed(3);
    const b = (Number.parseInt(clean.slice(4, 6), 16) / 255).toFixed(3);
    return `${r} ${g} ${b}`;
}

export function getEffectiveWeRawProperties(override = vwState.activeWeOverride): Record<string, boolean | number | string> | undefined {
    const base = override?.importedSettings?.rawProperties;
    const folderKey = override?.folderPath?.toLowerCase() || "";
    const userOv = folderKey ? vwState.wePropOverrides[folderKey] : undefined;
    if (!base && !userOv) return undefined;
    return { ...(base || {}), ...(userOv || {}) };
}

export function toWireProps(flat: Record<string, boolean | number | string>): Record<string, { value: boolean | number | string; }> {
    const wire: Record<string, { value: boolean | number | string; }> = {};
    for (const [k, v] of Object.entries(flat)) {
        wire[k] = { value: v };
    }
    return wire;
}
