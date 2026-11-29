/*
 * Equicord UserPlugin: VideoWallpaper
 * Copyright (c) 2026 Talya1412 & contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import {
    ApplicationCommandInputType,
    ApplicationCommandOptionType,
    findOption,
    sendBotMessage
} from "@api/Commands";
import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { GithubIcon, WebsiteIcon } from "@components/Icons";
import { Notice } from "@components/Notice";
import { Paragraph } from "@components/Paragraph";
import { getTheme, Theme } from "@utils/discord";
import definePlugin, { OptionType, PluginNative } from "@utils/types";
import {
    AccessibilityStore,
    MaskedLink,
    Menu,
    PresenceStore,
    React,
    ReactDOM,
    showToast,
    SpotifyStore,
    StreamerModeStore,
    ThemeStore,
    Tooltip,
    UserStore,
    WindowStore
} from "@webpack/common";

import type { WallpaperEngineImportedSettings, WallpaperEngineItem } from "./native";
import { weEvalCondition } from "./weCond";

const Native = typeof VencordNative !== "undefined"
    ? (VencordNative?.pluginHelpers?.VideoWallpaper as PluginNative<typeof import("./native")> | undefined)
    : undefined;

const VIDEO_ID = "equicord-video-wallpaper";
const IMAGE_ID = "equicord-video-wallpaper-image";
const WEB_ID = "equicord-video-wallpaper-web";
const SCENE_AUDIO_ID = "equicord-video-wallpaper-scene-audio";
const BACKDROP_ID = "equicord-video-wallpaper-backdrop";
const SCRIM_ID = "equicord-video-wallpaper-scrim";
const FX_CANVAS_ID = "equicord-video-wallpaper-fx";
const STYLE_ID = "equicord-video-wallpaper-style";
const ACCENT_STYLE_ID = "equicord-video-wallpaper-accent";
const MATERIAL_STYLE_ID = "equicord-video-wallpaper-material";
const SDF_SVG_ID = "equicord-vw-sdf-svg";
const LOCAL_VIDEO_KEY = "VideoWallpaper_localVideo";
const LIBRARY_KEY = "VideoWallpaper_library";
const WE_SYNC_KEY = "VideoWallpaper_weOverride";
const WE_PROP_OVERRIDES_KEY = "VideoWallpaper_wePropertyOverrides";
const DEFAULT_VIDEO_URL = "https://v1.pinimg.com/videos/iht/expMp4/45/da/55/45da55b6bb1e2758e51fb1c9446d8a8e_720w.mp4";
const REPO_URL = "https://github.com/Talya1412/liquid-glass-plus";
const PLUGIN_SOURCE_URL = "https://github.com/Talya1412/liquid-glass-plus/tree/main/plugins/VideoWallpaper";

type FitMode = "cover" | "contain" | "fill";
type FocalPosition = "center" | "top" | "bottom" | "left" | "right";
type PlaybackStatus = "playing" | "paused" | "loading" | "error";
type StageKind = "video" | "image" | "web";

interface StoredLocalVideo {
    name: string;
    type: string;
    size: number;
    blob: Blob;
}

interface FilterSnapshot {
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

interface LibraryPreset {
    id: string;
    name: string;
    kind: "url" | "local";
    url?: string;
    lightUrl?: string;
    fileName?: string;
    fileSize?: number;
    blob?: Blob;
    filters: FilterSnapshot;
    createdAt: number;
}

interface ExportablePreset {
    name: string;
    url: string;
    lightUrl?: string;
    filters: Partial<FilterSnapshot>;
}

interface StoredWeOverride {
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

interface WeStatusInfo {
    found: boolean;
    monitor: string;
    monitors: string[];
    activeTitle: string;
    activeType: string;
    error?: string;
}

interface StatusSnapshot {
    status: PlaybackStatus;
    detail: string;
    localMeta: { name: string; size: number; } | null;
    weOverride: StoredWeOverride | null;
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

interface LookPreset {
    id: string;
    label: string;
    filters: Partial<FilterSnapshot>;
}

const LOOK_PRESETS: LookPreset[] = [
    {
        id: "crystal",
        label: "Crystal Clear",
        filters: {
            brightness: 0.85,
            contrast: 1.02,
            saturate: 1.12,
            blur: 0,
            tintOpacity: 0,
            vignette: 0.14,
            hueRotate: 0,
            videoOpacity: 1,
            playbackRate: 1.0
        }
    },
    {
        id: "frosted",
        label: "Cinematic Frosted",
        filters: {
            brightness: 0.65,
            contrast: 1.06,
            saturate: 1.18,
            blur: 6,
            tintOpacity: 0.12,
            vignette: 0.24,
            videoOpacity: 1,
            playbackRate: 0.75
        }
    },
    {
        id: "ambient",
        label: "Ambient Slow-Mo",
        filters: {
            brightness: 0.75,
            contrast: 1.04,
            saturate: 1.1,
            blur: 2,
            tintOpacity: 0.08,
            vignette: 0.18,
            videoOpacity: 1,
            playbackRate: 0.5
        }
    },
    {
        id: "night",
        label: "Night Focus",
        filters: {
            brightness: 0.48,
            contrast: 1.08,
            saturate: 0.96,
            blur: 8,
            tintOpacity: 0.26,
            vignette: 0.34,
            videoOpacity: 1
        }
    }
];

let isPluginRunning = false;
let loadGeneration = 0;
let localBlobUrl: string | null = null;
let localMeta: { name: string; size: number; } | null = null;
let currentStatus: PlaybackStatus = "loading";
let currentDetail = "Initializing";
let currentError: string | null = null;
let currentActiveSource = "";
let currentActiveKind: StageKind = "video";
let currentResolution: string | null = null;
let currentLiveFps: number | null = null;
let activePresetId: string | null = null;
let libraryPresets: LibraryPreset[] = [];
let activeWeOverride: StoredWeOverride | null = null;
let activeWeStreamUrl = "";
let weLastMtime = 0;
let weStatusInfo: WeStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "" };
let weWatchTimer: number | null = null;
let wePropOverrides: Record<string, Record<string, boolean | number | string>> = {};
let wePropsSaveTimer: number | null = null;
let activeAccentColor: string | null = null;
let isLivingDriftActive = false;
let reducedMotionQuery: MediaQueryList | null = null;
let ambientTimer: number | null = null;
let isContainGapVisible = false;
const failedWebglFolders = new Set<string>();
let activeSceneItemCache: WallpaperEngineItem | null = null;
let activeSceneLoadId = "";
let pointerRafId: number | null = null;
let pendingPointerCoords: { u: number; v: number; buttons: number; } | null = null;
let retireStageTimer: number | null = null;
let videoFpsTimer: number | null = null;
let prevVideoFrames = 0;
let prevVideoFpsAt = 0;
let warmSlot: { url: string; el: HTMLVideoElement; timer: number; } | null = null;
let warmHoverTimer: number | null = null;
let contextLostRetries = 0;
let mediaSyncTimer: number | null = null;
let smtcPollInFlight = false;
let cachedSmtcMedia: NowPlayingMediaPayload | null = null;
let occlusionTimer: number | null = null;
let occlusionGen = 0;
let lastOcclusionActive = false;
let lastMediaSignature = "";
let weLibraryCache: WallpaperEngineItem[] = [];
let weRotationTimer: number | null = null;
let weRotationInFlight = false;
let activeSlideIndex = 0;
let activeSlideTimer: number | null = null;
let extractedDominantColor: string | null = null;
let analyzedColorKey = "";
let isOverLightBackdrop = false;
let activeLightAngle = 135;
let sdfLensesInjected = false;
let snapshotCaptureTimer: number | null = null;
let isUiPressureThrottled = false;
let uiPressureTimer: number | null = null;
let longTaskScore = 0;
let longTaskWindowAt = 0;
let longTaskObserver: PerformanceObserver | null = null;
let scrollBusyTimer: number | null = null;
let parallaxRafId: number | null = null;
let parallaxTargetX = 0;
let parallaxTargetY = 0;
let parallaxCurX = 0;
let parallaxCurY = 0;
let parallaxLastAt = 0;
let fxRafId: number | null = null;
let fxLastX = -9999;
let fxLastY = -9999;
const fxTrailPoints: Array<{ x: number; y: number; t: number; }> = [];
const fxBurstRings: Array<{ x: number; y: number; t: number; }> = [];
let gpuAdapterSummary = "";
let isSoftwareWebGl = false;
let activeRippleCount = 0;
let pointerDownAtMs = 0;
let delayedPointerUpTimer: number | null = null;
let focusLastHostEl: HTMLElement | null = null;
let focusLastUseAt = 0;
let focusLastGestureAt = 0;
let focusLastHandbackAt = 0;
let focusHandbackTimer: number | null = null;
let cachedPaused = false;
let cachedVw = typeof window !== "undefined" ? (window.innerWidth || 1) : 1920;
let cachedVh = typeof window !== "undefined" ? (window.innerHeight || 1) : 1080;
let backdropCtx: CanvasRenderingContext2D | null = null;
let lastWebNonTimelineSig = "";

const DEFAULT_FILTERS: FilterSnapshot = {
    brightness: 0.7,
    contrast: 1.0,
    saturate: 1.05,
    blur: 0,
    tintOpacity: 0,
    vignette: 0.18,
    hueRotate: 0,
    videoOpacity: 1.0,
    playbackRate: 1.0,
    scale: 1.0,
    mirror: false,
    fitMode: "cover",
    objectPosition: "center"
};

const statusListeners = new Set<() => void>();

function notifyUi() {
    for (const cb of statusListeners) cb();
}

function getSnapshot(): StatusSnapshot {
    const folderKey = activeWeOverride?.folderPath?.toLowerCase() || "";
    return {
        status: currentStatus,
        detail: currentDetail,
        localMeta,
        weOverride: activeWeOverride,
        weStatus: weStatusInfo,
        activeAccentColor,
        activePropOverrides: folderKey && wePropOverrides[folderKey] ? wePropOverrides[folderKey] : {},
        activeSource: currentActiveSource,
        activeMediaKind: currentActiveKind,
        errorMessage: currentError,
        resolution: currentResolution,
        liveFps: currentLiveFps,
        activePresetId,
        library: libraryPresets,
        audioSyncAvailable,
        audioSyncRunning: Boolean(currentAudioUrl)
    };
}

function formatBytes(bytes: number): string {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isLightTheme(): boolean {
    return ThemeStore.theme === "light";
}

function captureFilters(): FilterSnapshot {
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

function applyFilterValues(partial: Partial<FilterSnapshot>) {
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

function rgbTripletToHex(val: unknown): string {
    if (typeof val !== "string") return "#000000";
    const parts = val.trim().split(/\s+/).map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return "#000000";
    return "#" + parts
        .map(n => Math.max(0, Math.min(255, Math.round(n <= 1 ? n * 255 : n))).toString(16).padStart(2, "0"))
        .join("");
}

function hexToRgbTriplet(hex: string): string {
    const clean = hex.replace(/^#/, "");
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "0 0 0";
    const r = (Number.parseInt(clean.slice(0, 2), 16) / 255).toFixed(3);
    const g = (Number.parseInt(clean.slice(2, 4), 16) / 255).toFixed(3);
    const b = (Number.parseInt(clean.slice(4, 6), 16) / 255).toFixed(3);
    return `${r} ${g} ${b}`;
}

function getEffectiveWeRawProperties(override: StoredWeOverride | null = activeWeOverride): Record<string, boolean | number | string> | undefined {
    const base = override?.importedSettings?.rawProperties;
    const folderKey = override?.folderPath?.toLowerCase() || "";
    const userOv = folderKey ? wePropOverrides[folderKey] : undefined;
    if (!base && !userOv) return undefined;
    return { ...(base || {}), ...(userOv || {}) };
}

function syncGlassMaterialVars() {
    if (!isPluginRunning || !document.head) return;
    const mat = (settings.store.glassMaterial || "regular") as "regular" | "clear";
    const blurScale = mat === "clear" ? "0.35" : "1";
    const baseDim = mat === "clear" ? 0.14 : (isOverLightBackdrop ? 0.08 : 0);
    const sdfEnabled = Boolean(settings.store.enableSdfRefraction) && sdfLensesInjected;
    const light = isLightTheme();
    const lensOverride = sdfEnabled
        ? [
            `  --dp-control-filter: url("#vw-sdf-tool") blur(calc(8px * var(--lg-blur-scale, 1))) saturate(calc(${light ? "2.0" : "2.15"} * var(--dp-sat))) !important;`,
            `  --dp-control-filter-tall: url("#vw-sdf-composer") blur(calc(10px * var(--lg-blur-scale, 1))) saturate(calc(${light ? "1.95" : "2.1"} * var(--dp-sat))) !important;`,
            `  --dp-chip-filter: url("#vw-sdf-tool") blur(calc(${light ? "12px" : "11px"} * var(--lg-blur-scale, 1))) saturate(calc(${light ? "1.95" : "2.05"} * var(--dp-sat))) !important;`,
            `  --dp-menu-filter: url("#vw-sdf-glass") blur(calc(16px * var(--lg-blur-scale, 1))) saturate(calc(${light ? "1.9" : "2.05"} * var(--dp-sat))) !important;`
        ].join("\n")
        : "";
    const css = [
        "html:root:root {",
        `  --lg-blur-scale: ${blurScale} !important;`,
        `  --lg-dim: ${baseDim.toFixed(2)} !important;`,
        `  --lg-light-angle: ${activeLightAngle}deg !important;`,
        lensOverride,
        "}"
    ].filter(Boolean).join("\n");

    let el = document.getElementById(MATERIAL_STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
        el = document.createElement("style");
        el.id = MATERIAL_STYLE_ID;
        document.head.appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
}

function updateBackdropLuminanceHysteresis(luma: number, lightAngle?: number) {
    let changed = false;
    if (Number.isFinite(lightAngle)) {
        const nextAngle = Math.round(Number(lightAngle)) % 360;
        if (Math.abs(nextAngle - activeLightAngle) >= 4) {
            activeLightAngle = (nextAngle + 360) % 360;
            changed = true;
        }
    }
    if (Number.isFinite(luma)) {
        if (!isOverLightBackdrop && luma >= 0.60) {
            isOverLightBackdrop = true;
            changed = true;
        } else if (isOverLightBackdrop && luma <= 0.45) {
            isOverLightBackdrop = false;
            changed = true;
        }
    }
    if (changed) syncGlassMaterialVars();
}

async function ensureSdfSvgLenses() {
    if (!isPluginRunning || !settings.store.enableSdfRefraction || sdfLensesInjected || !document.body || !Native?.generateSdfLensDataUri) return;
    try {
        const [composerUri, toolUri, glassUri] = await Promise.all([
            Native.generateSdfLensDataUri(240, 84, 28, 20, 0.78),
            Native.generateSdfLensDataUri(220, 44, 22, 14, 0.72),
            Native.generateSdfLensDataUri(220, 160, 22, 18, 0.65)
        ]);
        if (!isPluginRunning || !composerUri || !toolUri || !glassUri || !document.body) return;

        let svg = document.getElementById(SDF_SVG_ID) as SVGSVGElement | null;
        if (!svg) {
            const ns = "http://www.w3.org/2000/svg";
            svg = document.createElementNS(ns, "svg") as SVGSVGElement;
            svg.id = SDF_SVG_ID;
            svg.setAttribute("width", "0");
            svg.setAttribute("height", "0");
            svg.setAttribute("aria-hidden", "true");
            Object.assign(svg.style, {
                position: "fixed",
                width: "0px",
                height: "0px",
                opacity: "0",
                pointerEvents: "none"
            });

            const addFilter = (id: string, href: string, scale: number) => {
                const filter = document.createElementNS(ns, "filter");
                filter.id = id;
                filter.setAttribute("filterUnits", "objectBoundingBox");
                filter.setAttribute("x", "0%");
                filter.setAttribute("y", "0%");
                filter.setAttribute("width", "100%");
                filter.setAttribute("height", "100%");
                filter.setAttribute("color-interpolation-filters", "sRGB");

                const feImg = document.createElementNS(ns, "feImage");
                feImg.setAttribute("x", "0");
                feImg.setAttribute("y", "0");
                feImg.setAttribute("width", "100%");
                feImg.setAttribute("height", "100%");
                feImg.setAttribute("preserveAspectRatio", "none");
                feImg.setAttribute("href", href);
                feImg.setAttribute("result", "sdfmap");

                const feDisp = document.createElementNS(ns, "feDisplacementMap");
                feDisp.setAttribute("in", "SourceGraphic");
                feDisp.setAttribute("in2", "sdfmap");
                feDisp.setAttribute("scale", String(scale));
                feDisp.setAttribute("xChannelSelector", "R");
                feDisp.setAttribute("yChannelSelector", "G");

                filter.appendChild(feImg);
                filter.appendChild(feDisp);
                svg!.appendChild(filter);
            };

            addFilter("vw-sdf-composer", composerUri, 30);
            addFilter("vw-sdf-tool", toolUri, 24);
            addFilter("vw-sdf-glass", glassUri, 20);
            document.body.appendChild(svg);
        }
        sdfLensesInjected = true;
        syncGlassMaterialVars();
    } catch {
        // fallback cleanly to inline CSS SVG filters
    }
}

function syncDynamicAccent() {
    const rawProps = getEffectiveWeRawProperties();
    const rawScheme = rawProps?.schemecolor ?? rawProps?.schemeColor;
    const explicitColor = rawScheme !== undefined
        ? rgbTripletToHex(rawScheme)
        : (activeWeOverride?.importedSettings?.schemeColor || null);
    const normalizedExplicit = explicitColor && explicitColor.toLowerCase() !== "#000000" ? explicitColor : null;
    activeAccentColor = normalizedExplicit || (settings.store.dominantAccentFallback ? extractedDominantColor : null);

    const existing = document.getElementById(ACCENT_STYLE_ID) as HTMLStyleElement | null;
    if (!isPluginRunning || !settings.store.weSyncAccentColor || !activeAccentColor) {
        existing?.remove();
        return;
    }
    const styleEl = existing || (() => {
        const el = document.createElement("style");
        el.id = ACCENT_STYLE_ID;
        document.head.appendChild(el);
        return el;
    })();
    const css = `html:root:root { --dapple-accent: ${activeAccentColor} !important; }`;
    if (styleEl.textContent !== css) styleEl.textContent = css;
}

function getWallpaperSnapshotKey(): string {
    if (activeWeOverride) return `we:${activeWeOverride.folderPath.toLowerCase()}`;
    if (localMeta?.name) return `local:${localMeta.name}:${localMeta.size}`;
    const url = settings.store.videoUrl?.trim();
    return url ? `url:${url}` : "";
}

async function analyzeAndCacheMediaFrame(sourceEl: HTMLVideoElement | HTMLImageElement, colorKey: string, snapshotKey: string) {
    if (!isPluginRunning || !colorKey || !Native?.analyzeRgbaDominantColor) return;
    if (analyzedColorKey === colorKey) return;
    analyzedColorKey = colorKey;
    try {
        const cvs64 = document.createElement("canvas");
        cvs64.width = 64;
        cvs64.height = 64;
        const ctx64 = cvs64.getContext("2d", { willReadFrequently: true });
        if (!ctx64) return;
        ctx64.drawImage(sourceEl, 0, 0, 64, 64);
        const rgba = ctx64.getImageData(0, 0, 64, 64).data;
        const res = await Native.analyzeRgbaDominantColor(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), 64, 64);
        if (isPluginRunning && res?.ok && analyzedColorKey === colorKey) {
            updateBackdropLuminanceHysteresis(res.luma, res.lightAngle);
            if (res.vivid) {
                extractedDominantColor = res.hex;
                syncDynamicAccent();
            }
        }
        if (snapshotKey && Native?.saveWallpaperSnapshot && sourceEl instanceof HTMLVideoElement) {
            const w = 320;
            const vh = sourceEl.videoHeight || 180;
            const vw = sourceEl.videoWidth || 320;
            const h = Math.max(90, Math.round((vh / vw) * w));
            const snapCvs = document.createElement("canvas");
            snapCvs.width = w;
            snapCvs.height = h;
            const sctx = snapCvs.getContext("2d");
            if (sctx) {
                sctx.drawImage(sourceEl, 0, 0, w, h);
                const dataUrl = snapCvs.toDataURL("image/jpeg", 0.8);
                void Native.saveWallpaperSnapshot(snapshotKey, dataUrl);
            }
        }
    } catch {
        // ignore cross-origin or tainted canvas frame
    }
}

async function paintCachedSnapshotBackdrop(cacheKey: string, expectedSource: string) {
    if (!cacheKey || !Native?.getWallpaperSnapshot) return;
    try {
        const dataUrl = await Native.getWallpaperSnapshot(cacheKey);
        if (!dataUrl || !isPluginRunning || currentActiveSource !== expectedSource) return;
        const backdrop = document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null;
        if (!backdrop) return;
        const poster = new Image();
        poster.onload = () => {
            if (!isPluginRunning || currentActiveSource !== expectedSource) return;
            if (!backdropCtx) backdropCtx = backdrop.getContext("2d", { alpha: false });
            if (backdropCtx) {
                backdropCtx.drawImage(poster, 0, 0, backdrop.width, backdrop.height);
                if (!expectedSource && backdrop.style.display === "none") {
                    backdrop.style.display = "block";
                    backdrop.style.opacity = String(settings.store.videoOpacity);
                }
            }
        };
        poster.src = dataUrl;
    } catch {
        // ignore missing snapshot
    }
}

function handleVisualSettingChange() {
    apply();
}

function toWireProps(flat: Record<string, boolean | number | string>): Record<string, { value: boolean | number | string; }> {
    const wire: Record<string, { value: boolean | number | string; }> = {};
    for (const [k, v] of Object.entries(flat)) {
        wire[k] = { value: v };
    }
    return wire;
}

function updateWePropertyValue(propKey: string, value: boolean | number | string) {
    if (!activeWeOverride) return;
    const folderKey = activeWeOverride.folderPath.toLowerCase();
    wePropOverrides[folderKey] = {
        ...(wePropOverrides[folderKey] || {}),
        [propKey]: value
    };

    if (wePropsSaveTimer !== null) window.clearTimeout(wePropsSaveTimer);
    wePropsSaveTimer = window.setTimeout(() => {
        wePropsSaveTimer = null;
        void DataStore.set(WE_PROP_OVERRIDES_KEY, wePropOverrides);
    }, 220);

    const merged = getEffectiveWeRawProperties();
    if (merged) {
        if (activeWeOverride.isWebWallGl) {
            postToWebFrame({ type: "vw:props", properties: merged });
        } else if (currentActiveKind === "web") {
            postToWebFrame({ __we: 1, op: "applyProps", props: toWireProps(merged) });
        }
    }
    if (propKey.toLowerCase() === "schemecolor") {
        syncDynamicAccent();
    }
    notifyUi();
}

async function resetWePropertyOverrides() {
    if (!activeWeOverride) return;
    const folderKey = activeWeOverride.folderPath.toLowerCase();
    delete wePropOverrides[folderKey];
    if (wePropsSaveTimer !== null) {
        window.clearTimeout(wePropsSaveTimer);
        wePropsSaveTimer = null;
    }
    await DataStore.set(WE_PROP_OVERRIDES_KEY, wePropOverrides);
    const baseProps = activeWeOverride.importedSettings?.rawProperties || {};
    if (activeWeOverride.isWebWallGl) {
        postToWebFrame({ type: "vw:props", properties: baseProps });
    } else if (currentActiveKind === "web") {
        postToWebFrame({ __we: 1, op: "applyProps", props: toWireProps(baseProps) });
    }
    syncDynamicAccent();
    notifyUi();
    showToast({ text: `Restored WE properties for ${activeWeOverride.title}`, variant: "success" });
}

function resolveTargetMedia(): { url: string; kind: StageKind; livingDrift?: boolean; } {
    if (activeWeOverride && activeWeStreamUrl) {
        const slides = activeWeOverride.slideUrls;
        const slideUrl = slides && slides.length > 1
            ? slides[activeSlideIndex % slides.length]
            : activeWeStreamUrl;
        return {
            url: slideUrl || activeWeStreamUrl,
            kind: activeWeOverride.mediaKind,
            livingDrift: Boolean(activeWeOverride.livingDrift)
        };
    }
    if (localBlobUrl) return { url: localBlobUrl, kind: "video" };
    const lightUrl = settings.store.lightVideoUrl?.trim();
    if (isLightTheme() && lightUrl) return { url: lightUrl, kind: "video" };
    return { url: settings.store.videoUrl?.trim() || "", kind: "video" };
}

function syncSlideTimer() {
    if (activeSlideTimer !== null) {
        window.clearInterval(activeSlideTimer);
        activeSlideTimer = null;
    }
    const slides = activeWeOverride?.slideUrls;
    if (!isPluginRunning || !slides || slides.length < 2) return;
    const interval = Math.max(5000, Number(activeWeOverride?.slideIntervalMs) || 60_000);
    activeSlideTimer = window.setInterval(() => {
        if (!isPluginRunning || cachedPaused || !activeWeOverride?.slideUrls?.length) return;
        activeSlideIndex = (activeSlideIndex + 1) % activeWeOverride.slideUrls.length;
        apply();
    }, interval);
}

function resolveTargetSource(): string {
    return resolveTargetMedia().url;
}

function buildFilterCss(): string {
    const { brightness, contrast, saturate, blur, hueRotate } = settings.store;
    const parts = [
        `brightness(${brightness})`,
        `contrast(${contrast})`,
        `saturate(${saturate})`
    ];
    if (hueRotate > 0) parts.push(`hue-rotate(${hueRotate}deg)`);
    if (blur > 0) parts.push(`blur(${blur}px)`);
    return parts.join(" ");
}

function buildTransformCss(): string {
    const { scale, mirror, blur, fitMode } = settings.store;
    const parallaxDepth = Number(settings.store.parallaxDepth) || 0;
    const parallaxPad = parallaxDepth > 0 && fitMode !== "contain" ? 1 + parallaxDepth * 0.024 : 1;
    const minBlurScale = blur > 0 && fitMode !== "contain" ? 1 + blur * 0.004 : 1;
    const effectiveScale = Math.max(scale, minBlurScale, parallaxPad);
    const ops: string[] = [];
    if (mirror) ops.push("scaleX(-1)");
    if (effectiveScale > 1.001) ops.push(`scale(${effectiveScale.toFixed(3)})`);
    return ops.length ? ops.join(" ") : "none";
}

function buildScrimStyle(): string {
    const { tintOpacity, vignette } = settings.store;
    const tint = tintOpacity > 0
        ? (isLightTheme() ? `rgba(245, 248, 255, ${tintOpacity})` : `rgba(8, 10, 18, ${tintOpacity})`)
        : "transparent";
    if (vignette <= 0) return tint;
    const edgeColor = isLightTheme()
        ? `rgba(215, 224, 242, ${vignette})`
        : `rgba(0, 0, 0, ${vignette})`;
    return `radial-gradient(ellipse at center, ${tint} 45%, ${edgeColor} 100%)`;
}

function shouldPause(): { paused: boolean; reason: string; } {
    if (settings.store.paused) {
        return { paused: true, reason: "Paused" };
    }
    if (settings.store.respectReducedMotion && (AccessibilityStore.useReducedMotion || reducedMotionQuery?.matches)) {
        return { paused: true, reason: "Paused (Reduce Motion)" };
    }
    if (settings.store.pauseDuringFullscreen && document.fullscreenElement) {
        return { paused: true, reason: "Paused (Fullscreen)" };
    }
    if (settings.store.pauseDuringStreamerMode && StreamerModeStore?.enabled) {
        return { paused: true, reason: "Paused (Streamer Mode)" };
    }
    if (settings.store.pauseWhenUnfocused && (!WindowStore.isFocused() || document.visibilityState === "hidden")) {
        return { paused: true, reason: "Paused (Unfocused)" };
    }
    return { paused: false, reason: "Playing" };
}

function syncRootAttributes(paused: boolean) {
    const root = document.documentElement;
    if (!root) return;
    if (currentActiveSource && !currentError) {
        root.setAttribute("data-vw-active", "true");
        root.setAttribute("data-vw-paused", String(paused));
    } else {
        root.removeAttribute("data-vw-active");
        root.removeAttribute("data-vw-paused");
    }
}

function paintAmbientFrame() {
    if (currentActiveKind === "web") return;
    const backdrop = backdropCtx?.canvas?.isConnected
        ? backdropCtx.canvas
        : (document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null);
    if (!backdrop || currentError || settings.store.fitMode !== "contain") {
        return;
    }
    if (!backdropCtx || backdropCtx.canvas !== backdrop) {
        backdropCtx = backdrop.getContext("2d", { alpha: false });
    }
    const ctx = backdropCtx;
    if (!ctx) return;
    try {
        const { brightness, contrast, saturate, blur, hueRotate } = settings.store;
        const blurPx = Math.max(2, Math.min(6, Math.round((blur + 24) / 14)));
        const parts = [
            `brightness(${Math.max(0.35, brightness * 0.86).toFixed(2)})`,
            `contrast(${contrast})`,
            `saturate(${Math.min(1.65, saturate * 1.12).toFixed(2)})`,
            `blur(${blurPx}px)`
        ];
        if (hueRotate > 0) parts.push(`hue-rotate(${hueRotate}deg)`);
        const nextFilter = parts.join(" ");
        if (ctx.filter !== nextFilter) ctx.filter = nextFilter;

        if (currentActiveKind === "image") {
            const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
            if (img && img.complete && img.naturalWidth > 0) {
                ctx.drawImage(img, 0, 0, backdrop.width, backdrop.height);
            }
            return;
        }
        const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
        if (video && video.readyState >= 2) {
            ctx.drawImage(video, 0, 0, backdrop.width, backdrop.height);
        }
    } catch {
        // Fallback solid backdrop color remains visible if drawing fails
    }
}

function syncAmbientLoop(paused: boolean) {
    const backdrop = backdropCtx?.canvas?.isConnected
        ? backdropCtx.canvas
        : (document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null);
    const useAmbient = Boolean(
        isPluginRunning
        && currentActiveKind !== "web"
        && settings.store.fitMode === "contain"
        && isContainGapVisible
        && currentActiveSource
        && !currentError
    );

    if (backdrop) {
        const nextDisplay = useAmbient ? "block" : "none";
        if (backdrop.style.display !== nextDisplay) backdrop.style.display = nextDisplay;
        const nextOpacity = useAmbient ? String(settings.store.videoOpacity) : "0";
        const nextBg = isLightTheme() ? "#dfe7f5" : "#0b0e18";
        if (backdrop.style.opacity !== nextOpacity) backdrop.style.opacity = nextOpacity;
        if (backdrop.style.background !== nextBg) backdrop.style.background = nextBg;
    }

    if (ambientTimer !== null) {
        window.clearInterval(ambientTimer);
        ambientTimer = null;
    }

    if (useAmbient) {
        paintAmbientFrame();
        if (!paused) {
            if (currentActiveKind === "image") {
                if (/\.(gif|webp)(?:$|\?)/i.test(currentActiveSource)) {
                    ambientTimer = window.setInterval(paintAmbientFrame, 650);
                }
            } else {
                ambientTimer = window.setInterval(paintAmbientFrame, 600);
            }
        }
    }
}

function syncContainLayout(mediaEl: HTMLElement, intrinsicWidth: number, intrinsicHeight: number) {
    const mode = settings.store.fitMode as FitMode;
    const vw = cachedVw || window.innerWidth || 1;
    const vh = cachedVh || window.innerHeight || 1;

    if (mode === "contain" && intrinsicWidth > 0 && intrinsicHeight > 0) {
        const videoRatio = intrinsicWidth / intrinsicHeight;
        const winRatio = vw / vh;

        if (videoRatio < winRatio * 0.85) {
            isContainGapVisible = true;
            const targetWidth = Math.min(vw, Math.ceil(vh * videoRatio));
            mediaEl.style.width = `${targetWidth}px`;
            mediaEl.style.height = "100%";
            mediaEl.style.margin = "auto";
            mediaEl.style.objectFit = "fill";
            const mask = "linear-gradient(to right, transparent 0%, #000 11%, #000 89%, transparent 100%)";
            if (mediaEl.style.maskImage !== mask) {
                mediaEl.style.maskImage = mask;
                mediaEl.style.webkitMaskImage = mask;
            }
            return;
        }

        if (videoRatio > winRatio * 1.28) {
            isContainGapVisible = true;
            const targetHeight = Math.min(vh, Math.ceil(vw / videoRatio));
            mediaEl.style.width = "100%";
            mediaEl.style.height = `${targetHeight}px`;
            mediaEl.style.margin = "auto";
            mediaEl.style.objectFit = "fill";
            const mask = "linear-gradient(to bottom, transparent 0%, #000 11%, #000 89%, transparent 100%)";
            if (mediaEl.style.maskImage !== mask) {
                mediaEl.style.maskImage = mask;
                mediaEl.style.webkitMaskImage = mask;
            }
            return;
        }
    }

    isContainGapVisible = false;
    const effectiveFit = mode === "contain" ? "cover" : mode;
    if (mediaEl.style.width !== "100%") mediaEl.style.width = "100%";
    if (mediaEl.style.height !== "100%") mediaEl.style.height = "100%";
    if (mediaEl.style.margin !== "0px" && mediaEl.style.margin !== "0") mediaEl.style.margin = "0";
    if (mediaEl.style.objectFit !== effectiveFit) mediaEl.style.objectFit = effectiveFit;
    if (mediaEl.style.maskImage) {
        mediaEl.style.maskImage = "";
        mediaEl.style.webkitMaskImage = "";
    }
}

function postToWebFrame(payload: Record<string, unknown>) {
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!web?.contentWindow || currentActiveKind !== "web" || !currentActiveSource) return;
    try {
        const origin = new URL(currentActiveSource, location.href).origin;
        web.contentWindow.postMessage(payload, origin);
    } catch {
        // ignore invalid origin
    }
}

function getWebWallGlFit(resHint?: string): "cover" | "contain" | "stretch" {
    const mode = settings.store.fitMode;
    if (mode === "fill") return "stretch";
    if (mode === "contain") {
        const raw = resHint || activeSceneItemCache?.sceneResolution || activeWeOverride?.sceneResolution || currentResolution || "";
        const m = /(\d+)\s*x\s*(\d+)/i.exec(raw);
        if (m) {
            const sw = Number(m[1]);
            const sh = Number(m[2]);
            const vw = cachedVw || window.innerWidth || 1;
            const vh = cachedVh || window.innerHeight || 1;
            if (sw > 0 && sh > 0) {
                const sceneRatio = sw / sh;
                const winRatio = vw / vh;
                if (sceneRatio >= winRatio * 0.85 && sceneRatio <= winRatio * 1.28) {
                    return "cover";
                }
            }
        } else {
            return "cover";
        }
        return "contain";
    }
    return "cover";
}

function disposeWarmVideo() {
    if (warmHoverTimer !== null) {
        window.clearTimeout(warmHoverTimer);
        warmHoverTimer = null;
    }
    const w = warmSlot;
    warmSlot = null;
    if (!w) return;
    window.clearTimeout(w.timer);
    try {
        w.el.removeAttribute("src");
        w.el.load();
    } catch {
        // ignore cleanup error
    }
}

function scheduleWarmVideo(url: string, delayMs = 120) {
    if (!isPluginRunning || !url) return;
    if (warmSlot && warmSlot.url === url) return;
    if (warmHoverTimer !== null) {
        window.clearTimeout(warmHoverTimer);
        warmHoverTimer = null;
    }
    const startWarm = () => {
        warmHoverTimer = null;
        if (!isPluginRunning) return;
        if (warmSlot && warmSlot.url === url) return;
        disposeWarmVideo();
        try {
            const el = document.createElement("video");
            el.preload = "metadata";
            el.muted = true;
            el.loop = true;
            el.autoplay = false;
            el.playsInline = true;
            el.src = url;
            const timer = window.setTimeout(() => {
                if (warmSlot && warmSlot.el === el) disposeWarmVideo();
            }, 18000);
            warmSlot = { url, el, timer };
        } catch {
            // ignore prewarm failure
        }
    };
    if (delayMs <= 0) startWarm();
    else warmHoverTimer = window.setTimeout(startWarm, delayMs);
}

function syncVideoFpsSampler(paused: boolean) {
    if (videoFpsTimer !== null) {
        window.clearInterval(videoFpsTimer);
        videoFpsTimer = null;
    }
    prevVideoFrames = 0;
    prevVideoFpsAt = 0;
    if (!isPluginRunning || paused || currentActiveKind !== "video") return;

    const sample = () => {
        const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
        if (!video || currentActiveKind !== "video" || video.paused || document.visibilityState === "hidden") return;
        const q = typeof video.getVideoPlaybackQuality === "function" ? video.getVideoPlaybackQuality() : null;
        const frames = q ? Number(q.totalVideoFrames) : 0;
        const now = performance.now();
        if (prevVideoFpsAt > 0 && frames >= prevVideoFrames) {
            const dt = (now - prevVideoFpsAt) / 1000;
            if (dt > 0.25) {
                const fps = Math.max(0, Math.round((frames - prevVideoFrames) / dt));
                if (fps !== currentLiveFps) {
                    currentLiveFps = fps;
                    notifyUi();
                }
            }
        }
        prevVideoFrames = frames;
        prevVideoFpsAt = now;
    };

    videoFpsTimer = window.setInterval(sample, 1000);
}

function retireInactiveStages(keep: StageKind) {
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!video || !img || !web) return;

    if (retireStageTimer !== null) {
        window.clearTimeout(retireStageTimer);
        retireStageTimer = null;
    }

    if (keep !== "video") {
        video.style.opacity = "0";
        if (!video.paused) video.pause();
    }
    if (keep !== "image") {
        img.style.opacity = "0";
        img.classList.remove("vw-living-drift");
    }
    if (keep !== "web") {
        web.style.opacity = "0";
    }

    const delayMs = settings.store.fadeTransition ? 480 : 0;
    const clearUnused = () => {
        retireStageTimer = null;
        if (currentActiveKind !== "video") {
            if (video.src) {
                video.pause();
                video.removeAttribute("src");
                video.load();
            }
            video.style.display = "none";
        }
        if (currentActiveKind !== "image") {
            if (img.src) img.removeAttribute("src");
            img.style.display = "none";
        }
        if (currentActiveKind !== "web") {
            if (web.src) web.removeAttribute("src");
            web.style.display = "none";
        }
    };
    if (delayMs === 0) clearUnused();
    else retireStageTimer = window.setTimeout(clearUnused, delayMs);
}

let currentAudioUrl: string | null = null;
let audioSyncAvailable = false;

async function syncAudioSidecarState(pushToScene = true) {
    if (!Native?.setWallpaperEngineAudioSync) {
        currentAudioUrl = null;
        audioSyncAvailable = false;
        notifyUi();
        return;
    }
    try {
        const enabled = Boolean(settings.store.weAudioSync);
        const res = await Native.setWallpaperEngineAudioSync(enabled);
        audioSyncAvailable = Boolean(res?.available);
        currentAudioUrl = res?.running && res.audioUrl ? res.audioUrl : null;
    } catch {
        currentAudioUrl = null;
    }
    notifyUi();
    if (pushToScene && currentActiveKind === "web" && activeWeOverride?.isWebWallGl) {
        syncSceneFrameState();
    }
}

function getEffectiveVolume(): number {
    const v = Number(settings.store.wallpaperVolume);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

function getWebWallGlOptions() {
    const baseFps = Number(settings.store.webglFps) || 60;
    const guardActive = settings.store.liveUiGuard && (isUiPressureThrottled || scrollBusyTimer !== null);
    const fps = guardActive ? Math.min(baseFps, 15) : baseFps;
    const rawDpr = Number(settings.store.webglRenderScale) || 0;
    const renderDpr = rawDpr > 0 ? rawDpr : Math.min(window.devicePixelRatio || 1, 1.0);
    const videoTexScale = Number(settings.store.webglVideoTexScale) || 0;
    const antiAliasing = (settings.store.webglAntiAliasing || "off") as "off" | "fxaa" | "msaa2";
    const particles = (settings.store.webglParticles || "high") as "high" | "medium" | "low" | "off";
    const postProcessing = (settings.store.webglPostProcessing || "high") as "high" | "medium" | "low" | "off";
    return {
        fps,
        renderDpr,
        videoTexScale,
        quality: { antiAliasing, particles, postProcessing }
    };
}

interface NowPlayingMediaPayload {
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

function readActiveMediaSession(): NowPlayingMediaPayload {
    if (!settings.store.weMediaSync) {
        return { hasMedia: false, playing: false, state: 0, title: "", artist: "", album: "", albumArtist: "", position: 0, duration: 0 };
    }
    try {
        const spTrack = SpotifyStore?.getTrack?.() as any;
        if (spTrack && spTrack.name) {
            const playing = Boolean((SpotifyStore as any)?.isPlaying);
            const durSec = Math.max(0, Math.round((Number(spTrack.duration) || 0) / 1000));
            const rawPos = Number((SpotifyStore as any)?.position ?? (SpotifyStore as any)?.mPosition ?? 0) || 0;
            const posSec = Math.max(0, Math.min(durSec || 999999, Math.round(rawPos / 1000)));
            const artists = Array.isArray(spTrack.artists)
                ? spTrack.artists.map((a: any) => a?.name).filter(Boolean).join(", ")
                : "";
            return {
                hasMedia: true,
                playing,
                state: playing ? 1 : 2,
                title: String(spTrack.name || ""),
                artist: artists,
                album: String(spTrack.album?.name || ""),
                albumArtist: artists,
                position: posSec,
                duration: durSec,
                thumbnail: spTrack.album?.image?.url ? String(spTrack.album.image.url) : undefined
            };
        }
    } catch {
        // fallback to PresenceStore
    }
    try {
        const uid = UserStore?.getCurrentUser?.()?.id;
        const acts = uid ? (PresenceStore?.getActivities?.(uid) as any[]) : null;
        if (Array.isArray(acts)) {
            const musicAct = acts.find(a => a && a.type === 2 && (a.details || a.name));
            if (musicAct) {
                const start = Number(musicAct.timestamps?.start) || 0;
                const end = Number(musicAct.timestamps?.end) || 0;
                const durSec = end > start ? Math.round((end - start) / 1000) : 0;
                const posSec = start > 0 ? Math.max(0, Math.round((Date.now() - start) / 1000)) : 0;
                let thumb: string | undefined;
                const lgImg = String(musicAct.assets?.large_image || "");
                if (lgImg.startsWith("spotify:")) {
                    thumb = `https://i.scdn.co/image/${lgImg.slice("spotify:".length)}`;
                } else if (lgImg.startsWith("mp:external/")) {
                    const httpsIdx = lgImg.indexOf("/https/");
                    if (httpsIdx >= 0) thumb = `https://${lgImg.slice(httpsIdx + 7)}`;
                }
                return {
                    hasMedia: true,
                    playing: true,
                    state: 1,
                    title: String(musicAct.details || musicAct.name || ""),
                    artist: String(musicAct.state || ""),
                    album: String(musicAct.assets?.large_text || ""),
                    albumArtist: String(musicAct.state || ""),
                    position: durSec > 0 ? Math.min(durSec, posSec) : posSec,
                    duration: durSec,
                    thumbnail: thumb
                };
            }
        }
    } catch {
        // ignore presence read errors
    }
    if (cachedSmtcMedia?.hasMedia) {
        return cachedSmtcMedia;
    }
    return { hasMedia: false, playing: false, state: 0, title: "", artist: "", album: "", albumArtist: "", position: 0, duration: 0 };
}

async function refreshNativeSmtcCache() {
    if (!isPluginRunning || !settings.store.weMediaSync || smtcPollInFlight || !Native?.getWallpaperEngineNowPlaying) {
        return;
    }
    smtcPollInFlight = true;
    try {
        const res = await Native.getWallpaperEngineNowPlaying();
        if (!isPluginRunning) return;
        if (res && res.hasMedia) {
            cachedSmtcMedia = {
                hasMedia: true,
                playing: Boolean(res.playing),
                state: res.state === 1 ? 1 : res.state === 2 ? 2 : 0,
                title: String(res.title || ""),
                artist: String(res.artist || ""),
                album: String(res.album || ""),
                albumArtist: String(res.artist || ""),
                position: Number(res.position) || 0,
                duration: Number(res.duration) || 0,
                thumbnail: res.thumbnail ? String(res.thumbnail) : undefined
            };
        } else {
            cachedSmtcMedia = null;
        }
        pushCurrentMediaSnapshot(false);
    } catch {
        // ignore native SMTC poll failure
    } finally {
        smtcPollInFlight = false;
    }
}

function syncSceneAudioFallback(paused: boolean) {
    const audioUrl = !activeWeOverride?.isWebWallGl && currentActiveKind !== "video"
        ? (activeWeOverride?.sceneAudioUrl || "")
        : "";
    let el = document.getElementById(SCENE_AUDIO_ID) as HTMLAudioElement | null;
    if (!audioUrl) {
        if (el) {
            el.pause();
            el.removeAttribute("src");
            el.load();
            el.remove();
        }
        return;
    }
    if (!el) {
        el = document.createElement("audio");
        el.id = SCENE_AUDIO_ID;
        el.loop = true;
        el.preload = "auto";
        el.style.display = "none";
        document.body?.appendChild(el);
    }
    if (el.getAttribute("data-src") !== audioUrl) {
        el.setAttribute("data-src", audioUrl);
        el.src = audioUrl;
    }
    const vol = paused ? 0 : getEffectiveVolume();
    try {
        el.volume = vol;
        el.muted = vol <= 0;
    } catch {
        el.muted = true;
    }
    if (paused || vol <= 0) {
        if (!el.paused) el.pause();
    } else if (el.paused) {
        void el.play().catch(() => {});
    }
}

function pollOverlayOcclusion() {
    if (!isPluginRunning || currentActiveKind !== "web" || !activeWeOverride?.isWebWallGl || cachedPaused) {
        if (lastOcclusionActive) {
            lastOcclusionActive = false;
            postToWebFrame({ type: "vw:occlusion", occlusion: null });
        }
        return;
    }
    const selectors = '[class*="standardSidebarView_"], [class*="carouselModal_"], [class*="mediaModal_"]';
    if (!document.querySelector(selectors)) {
        if (lastOcclusionActive) {
            lastOcclusionActive = false;
            postToWebFrame({ type: "vw:occlusion", occlusion: null });
        }
        return;
    }
    const vw = cachedVw || window.innerWidth || 1;
    const vh = cachedVh || window.innerHeight || 1;
    const areaThreshold = vw * vh * 0.72;
    const occluders: Array<[number, number, number, number]> = [];
    try {
        const nodes = document.querySelectorAll(selectors);
        nodes.forEach(node => {
            if (!(node instanceof HTMLElement)) return;
            if (node.querySelector(".vc-vw-panel")) return;
            const rect = node.getBoundingClientRect();
            if (rect.width * rect.height < areaThreshold) return;
            const style = window.getComputedStyle(node);
            if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity || "1") < 0.5) return;
            occluders.push([
                Math.max(0, Math.round(rect.left)),
                Math.max(0, Math.round(rect.top)),
                Math.min(vw, Math.round(rect.width)),
                Math.min(vh, Math.round(rect.height))
            ]);
        });
    } catch {
        // ignore layout inspection error
    }
    if (occluders.length > 0) {
        lastOcclusionActive = true;
        postToWebFrame({
            type: "vw:occlusion",
            occlusion: { occluders, epoch: 1, gen: ++occlusionGen }
        });
    } else if (lastOcclusionActive) {
        lastOcclusionActive = false;
        postToWebFrame({ type: "vw:occlusion", occlusion: null });
    }
}

function pushCurrentMediaSnapshot(force = false) {
    if (!isPluginRunning || currentActiveKind !== "web") return;
    const media = readActiveMediaSession();
    const nonTimelineSig = `${media.hasMedia}|${media.state}|${media.title}|${media.artist}|${media.album}|${media.thumbnail || ""}`;
    const sig = `${nonTimelineSig}|${Math.floor(media.position)}|${media.duration}`;
    if (!force && sig === lastMediaSignature) return;
    lastMediaSignature = sig;

    if (activeWeOverride?.isWebWallGl) {
        postToWebFrame({ type: "vw:media", media });
        return;
    }

    if (force || nonTimelineSig !== lastWebNonTimelineSig) {
        lastWebNonTimelineSig = nonTimelineSig;
        postToWebFrame({
            __we: 1,
            op: "media",
            ev: { op: "status", enabled: media.hasMedia }
        });
        postToWebFrame({
            __we: 1,
            op: "media",
            ev: { op: "playback", state: media.state }
        });
        postToWebFrame({
            __we: 1,
            op: "media",
            ev: {
                op: "properties",
                title: media.title,
                artist: media.artist,
                album: media.album,
                albumArtist: media.albumArtist
            }
        });
        if (media.thumbnail) {
            postToWebFrame({
                __we: 1,
                op: "media",
                ev: { op: "thumbnail", thumbnail: media.thumbnail }
            });
        }
    }
    postToWebFrame({
        __we: 1,
        op: "media",
        ev: { op: "timeline", position: media.position, duration: media.duration }
    });
}

function syncSceneFrameState(overridePause?: boolean) {
    if (currentActiveKind !== "web") return;
    const paused = overridePause ?? shouldPause().paused;
    const opts = getWebWallGlOptions();
    const vol = paused ? 0 : getEffectiveVolume();
    const props = getEffectiveWeRawProperties();

    if (activeWeOverride?.isWebWallGl) {
        postToWebFrame({
            type: "vw:state",
            paused,
            volume: vol,
            fit: getWebWallGlFit(activeSceneItemCache?.sceneResolution || activeWeOverride?.sceneResolution),
            fps: opts.fps,
            renderDpr: opts.renderDpr,
            videoTexScale: opts.videoTexScale,
            quality: opts.quality,
            audioUrl: currentAudioUrl,
            properties: props
        });
        return;
    }

    postToWebFrame({ __we: 1, op: "setPaused", v: paused });
    postToWebFrame({ __we: 1, op: "setFps", n: opts.fps });
    postToWebFrame({ __we: 1, op: "setVolume", v: vol });
    if (props && Object.keys(props).length > 0) {
        postToWebFrame({ __we: 1, op: "applyProps", props: toWireProps(props) });
    }
}

function kickParallaxLoop(targetX: number, targetY: number) {
    parallaxTargetX = targetX;
    parallaxTargetY = targetY;
    if (parallaxRafId !== null) return;
    parallaxLastAt = performance.now();
    const step = (now: number) => {
        const dt = Math.min(48, Math.max(1, now - parallaxLastAt));
        parallaxLastAt = now;
        const alpha = 1 - Math.exp(-dt / 85);
        parallaxCurX += (parallaxTargetX - parallaxCurX) * alpha;
        parallaxCurY += (parallaxTargetY - parallaxCurY) * alpha;

        const dx = Math.abs(parallaxTargetX - parallaxCurX);
        const dy = Math.abs(parallaxTargetY - parallaxCurY);
        const settled = dx < 0.08 && dy < 0.08;
        const px = settled && Math.abs(parallaxTargetX) < 0.08 ? 0 : Number(parallaxCurX.toFixed(2));
        const py = settled && Math.abs(parallaxTargetY) < 0.08 ? 0 : Number(parallaxCurY.toFixed(2));
        const val = px === 0 && py === 0 ? "0px 0px" : `${px}px ${py}px`;

        const stages = [VIDEO_ID, IMAGE_ID, WEB_ID, BACKDROP_ID];
        for (const id of stages) {
            const el = document.getElementById(id) as HTMLElement | null;
            if (el && el.style.translate !== val) el.style.translate = val;
        }

        if (settled || cachedPaused || !isPluginRunning) {
            parallaxCurX = px;
            parallaxCurY = py;
            parallaxRafId = null;
            return;
        }
        parallaxRafId = window.requestAnimationFrame(step);
    };
    parallaxRafId = window.requestAnimationFrame(step);
}

function getOrCreateFxCanvas(): HTMLCanvasElement | null {
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    if (!isPluginRunning || (fxMode !== "trail" && fxMode !== "both")) return null;
    let cvs = document.getElementById(FX_CANVAS_ID) as HTMLCanvasElement | null;
    if (!cvs && document.body) {
        cvs = document.createElement("canvas");
        cvs.id = FX_CANVAS_ID;
        cvs.setAttribute("aria-hidden", "true");
        Object.assign(cvs.style, {
            position: "fixed",
            inset: "0",
            width: "100vw",
            height: "100vh",
            zIndex: "0",
            pointerEvents: "none",
            mixBlendMode: "screen",
            contain: "strict"
        });
        document.body.appendChild(cvs);
    }
    return cvs;
}

function kickFxLoop() {
    if (fxRafId !== null || !isPluginRunning || cachedPaused) return;
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    if (fxMode !== "trail" && fxMode !== "both") return;

    const tick = (now: number) => {
        fxRafId = null;
        if (!isPluginRunning || cachedPaused) return;
        const cvs = getOrCreateFxCanvas();
        if (!cvs) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const vw = cachedVw || window.innerWidth || 1;
        const vh = cachedVh || window.innerHeight || 1;
        const targetW = Math.max(1, Math.round(vw * dpr));
        const targetH = Math.max(1, Math.round(vh * dpr));
        if (cvs.width !== targetW || cvs.height !== targetH) {
            cvs.width = targetW;
            cvs.height = targetH;
        }
        const ctx = cvs.getContext("2d");
        if (!ctx) return;

        while (fxTrailPoints.length > 0 && now - fxTrailPoints[0].t > 360) fxTrailPoints.shift();
        while (fxBurstRings.length > 0 && now - fxBurstRings[0].t > 540) fxBurstRings.shift();

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, vw, vh);
        const accent = activeAccentColor || "#58b8ff";

        if (fxTrailPoints.length > 1) {
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            const bands = 4;
            const n = fxTrailPoints.length - 1;
            for (let b = 0; b < bands; b++) {
                const start = Math.floor((b * n) / bands);
                const end = Math.floor(((b + 1) * n) / bands);
                if (end <= start) continue;
                const progress = (b + 1) / bands;
                ctx.beginPath();
                ctx.moveTo(fxTrailPoints[start].x, fxTrailPoints[start].y);
                for (let i = start + 1; i <= end; i++) {
                    ctx.lineTo(fxTrailPoints[i].x, fxTrailPoints[i].y);
                }
                ctx.strokeStyle = accent;
                ctx.globalAlpha = progress * 0.42;
                ctx.lineWidth = 1.2 + progress * 3.8;
                ctx.stroke();
            }
        }

        for (let i = 0; i < fxBurstRings.length; i++) {
            const r = fxBurstRings[i];
            const age = (now - r.t) / 540;
            if (age < 0 || age >= 1) continue;
            const ease = 1 - Math.pow(1 - age, 3);
            ctx.beginPath();
            ctx.arc(r.x, r.y, 8 + ease * 46, 0, Math.PI * 2);
            ctx.strokeStyle = accent;
            ctx.globalAlpha = (1 - age) * 0.55;
            ctx.lineWidth = 2.2 * (1 - age * 0.65);
            ctx.stroke();
        }
        ctx.globalAlpha = 1;

        if (fxTrailPoints.length > 0 || fxBurstRings.length > 0) {
            fxRafId = window.requestAnimationFrame(tick);
        }
    };
    fxRafId = window.requestAnimationFrame(tick);
}

function noteUiScrollActivity() {
    if (!settings.store.liveUiGuard || currentActiveKind !== "web" || cachedPaused) return;
    if (scrollBusyTimer !== null) {
        window.clearTimeout(scrollBusyTimer);
    } else {
        syncSceneFrameState();
    }
    scrollBusyTimer = window.setTimeout(() => {
        scrollBusyTimer = null;
        if (settings.store.liveUiGuard && currentActiveKind === "web") {
            syncSceneFrameState();
        }
    }, 170);
}

function startLongTaskGuard() {
    if (longTaskObserver || typeof PerformanceObserver === "undefined") return;
    try {
        longTaskObserver = new PerformanceObserver(list => {
            if (!isPluginRunning || !settings.store.liveUiGuard || cachedPaused) return;
            const now = performance.now();
            if (now - longTaskWindowAt > 6000) {
                longTaskScore = 0;
                longTaskWindowAt = now;
            }
            for (const entry of list.getEntries()) {
                if (entry.duration >= 150) {
                    longTaskScore += entry.duration;
                }
            }
            if (longTaskScore >= 380) {
                longTaskScore = 0;
                if (!isUiPressureThrottled) {
                    isUiPressureThrottled = true;
                    if (currentActiveKind === "web") syncSceneFrameState();
                }
                if (uiPressureTimer !== null) window.clearTimeout(uiPressureTimer);
                uiPressureTimer = window.setTimeout(() => {
                    uiPressureTimer = null;
                    isUiPressureThrottled = false;
                    if (currentActiveKind === "web") syncSceneFrameState();
                }, 10_000);
            }
        });
        longTaskObserver.observe({ entryTypes: ["longtask"] });
    } catch {
        longTaskObserver = null;
    }
}

function handlePointerMoveForScene(e: MouseEvent, overrideButtons?: number) {
    if (!isPluginRunning || cachedPaused) return;
    const parallaxDepth = Number(settings.store.parallaxDepth) || 0;
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    const wantTrail = fxMode === "trail" || fxMode === "both";
    const wantParallax = parallaxDepth > 0 && settings.store.fitMode !== "contain";
    if (!wantParallax && !wantTrail && currentActiveKind !== "web") return;

    const vw = cachedVw || window.innerWidth || 1;
    const vh = cachedVh || window.innerHeight || 1;

    if (wantParallax) {
        const nx = (e.clientX / vw - 0.5) * 2;
        const ny = (e.clientY / vh - 0.5) * 2;
        const maxShift = Math.min(vw, vh) * (parallaxDepth * 0.011);
        kickParallaxLoop(-nx * maxShift, -ny * maxShift);
    }

    if (wantTrail && overrideButtons === undefined) {
        const dx = e.clientX - fxLastX;
        const dy = e.clientY - fxLastY;
        if (dx * dx + dy * dy >= 16) {
            fxLastX = e.clientX;
            fxLastY = e.clientY;
            fxTrailPoints.push({ x: e.clientX, y: e.clientY, t: performance.now() });
            if (fxTrailPoints.length > 72) fxTrailPoints.shift();
            kickFxLoop();
        }
    }

    if (currentActiveKind !== "web") return;
    const isWebGl = Boolean(activeWeOverride?.isWebWallGl);
    pendingPointerCoords = {
        u: isWebGl ? Math.max(0, Math.min(1, e.clientX / vw)) : e.clientX,
        v: isWebGl ? Math.max(0, Math.min(1, e.clientY / vh)) : e.clientY,
        buttons: overrideButtons !== undefined ? overrideButtons : (e.buttons || 0)
    };
    if (pointerRafId !== null) return;
    pointerRafId = window.requestAnimationFrame(() => {
        pointerRafId = null;
        if (!pendingPointerCoords) return;
        if (activeWeOverride?.isWebWallGl) {
            postToWebFrame({
                type: "vw:pointer",
                u: pendingPointerCoords.u,
                v: pendingPointerCoords.v,
                buttons: pendingPointerCoords.buttons
            });
        } else {
            postToWebFrame({
                __we: 1,
                op: "pointer",
                x: pendingPointerCoords.u,
                y: pendingPointerCoords.v,
                b: pendingPointerCoords.buttons,
                m: 0
            });
        }
    });
}

function handlePointerDownForScene(e: MouseEvent) {
    focusLastGestureAt = Date.now();
    handleGlassClickRipple(e);
    if (e.button !== 0) return;
    pointerDownAtMs = Date.now();
    if (delayedPointerUpTimer !== null) {
        window.clearTimeout(delayedPointerUpTimer);
        delayedPointerUpTimer = null;
    }
    handlePointerMoveForScene(e, 1);
}

function handleGlassClickRipple(e: MouseEvent) {
    if (!isPluginRunning || cachedPaused) return;
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    if (fxMode === "off") return;

    if (fxMode === "trail" || fxMode === "both") {
        fxBurstRings.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        if (fxBurstRings.length > 16) fxBurstRings.shift();
        kickFxLoop();
    }
    if ((fxMode !== "ripple" && fxMode !== "both") || !settings.store.enableClickRipple) return;
    if (activeRippleCount >= 2) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    const hit = t.closest('button, [role="button"], [role="tab"], .vc-vw-we-card, .vc-vw-preset-card, [class*="link_"], [class*="centerButton_"]');
    if (!hit || !document.body) return;

    activeRippleCount++;
    const ripple = document.createElement("div");
    ripple.className = "vc-lg-ripple";
    ripple.style.setProperty("--lg-rx", `${Math.round(e.clientX)}px`);
    ripple.style.setProperty("--lg-ry", `${Math.round(e.clientY)}px`);
    let removed = false;
    const remove = () => {
        if (removed) return;
        removed = true;
        activeRippleCount = Math.max(0, activeRippleCount - 1);
        ripple.remove();
    };
    ripple.addEventListener("animationend", remove, { once: true });
    window.setTimeout(remove, 520);
    document.body.appendChild(ripple);
}

function detectGpuAdapterOnce() {
    if (gpuAdapterSummary) return;
    try {
        const c = document.createElement("canvas");
        c.width = 1;
        c.height = 1;
        const gl = c.getContext("webgl2") || c.getContext("webgl");
        if (!gl) {
            isSoftwareWebGl = true;
            gpuAdapterSummary = "WebGL Unavailable";
            return;
        }
        let renderer = "";
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        if (ext) {
            renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "");
        }
        if (!renderer) {
            renderer = String(gl.getParameter(gl.RENDERER) || "WebGL GPU");
        }
        // Clean verbose ANGLE wrapper text for display
        const clean = renderer.replace(/^ANGLE \([^,]+,\s*/i, "").replace(/,\s*OpenGL.*|\)\s*$/i, "").trim();
        gpuAdapterSummary = clean.slice(0, 48) || "Hardware WebGL2";
        isSoftwareWebGl = /swiftshader|llvmpipe|softpipe|microsoft basic render|software/i.test(renderer);
        const lose = gl.getExtension("WEBGL_lose_context");
        lose?.loseContext();
    } catch {
        gpuAdapterSummary = "WebGL Ready";
    }
}

function handlePointerUpForScene(e: MouseEvent) {
    focusLastGestureAt = Date.now();
    if (e.button !== 0) return;
    const elapsed = Date.now() - pointerDownAtMs;
    if (elapsed < 16) {
        const cx = e.clientX;
        const cy = e.clientY;
        delayedPointerUpTimer = window.setTimeout(() => {
            delayedPointerUpTimer = null;
            handlePointerMoveForScene({ clientX: cx, clientY: cy, buttons: 0 } as MouseEvent, 0);
        }, 20);
        return;
    }
    handlePointerMoveForScene(e, 0);
}

function handleWheelForScene(e: WheelEvent) {
    if (!isPluginRunning) return;
    noteUiScrollActivity();
    if (currentActiveKind !== "web" || cachedPaused) return;
    if (activeWeOverride?.isWebWallGl) {
        postToWebFrame({
            type: "vw:wheel",
            dx: e.deltaX,
            dy: e.deltaY,
            mode: e.deltaMode,
            mods: 0
        });
    } else {
        postToWebFrame({
            __we: 1,
            op: "wheel",
            x: e.clientX,
            y: e.clientY,
            dx: e.deltaX,
            dy: e.deltaY,
            mode: e.deltaMode,
            mods: 0
        });
    }
}

function handleFocusInForHandback(e: FocusEvent) {
    const el = e.target as HTMLElement | null;
    if (!el || el === document.body || el === document.documentElement) return;
    if (el.id === WEB_ID) return;
    focusLastHostEl = el;
    focusLastUseAt = Date.now();
}

function handleKeyUseForHandback(e: KeyboardEvent) {
    focusLastGestureAt = Date.now();
    const el = focusLastHostEl;
    if (!el || !(e.target instanceof Node)) return;
    if (e.target === el || el.contains(e.target)) {
        focusLastUseAt = Date.now();
    }
}

function handleFocusOutForHandback(e: FocusEvent) {
    if (!isPluginRunning || currentActiveKind !== "web") return;
    const prev = e.target as HTMLElement | null;
    if (!prev || prev !== focusLastHostEl) return;

    if (focusHandbackTimer !== null) {
        window.clearTimeout(focusHandbackTimer);
    }
    focusHandbackTimer = window.setTimeout(() => {
        focusHandbackTimer = null;
        if (!isPluginRunning) return;
        const active = document.activeElement;
        if (!active || active.id !== WEB_ID) return;
        const now = Date.now();
        if (now - focusLastGestureAt < 1000) return;
        if (!focusLastHostEl?.isConnected || now - focusLastUseAt > 120_000) return;
        if (now - focusLastHandbackAt < 300) return;
        focusLastHandbackAt = now;
        try {
            focusLastHostEl.focus({ preventScroll: true });
        } catch {
            // ignore focus restoration failure
        }
    }, 0);
}

function handlePointerLeaveForScene() {
    if (Number(settings.store.parallaxDepth) > 0) {
        kickParallaxLoop(0, 0);
    }
    if (!isPluginRunning || currentActiveKind !== "web") return;
    if (activeWeOverride?.isWebWallGl) {
        postToWebFrame({ type: "vw:pointer-leave" });
    } else {
        postToWebFrame({ __we: 1, op: "pointerLeave" });
    }
}

function dispatchMediaControlAction(action: string) {
    if (action === "play" || action === "pause" || action === "playPause") {
        try {
            const sp = SpotifyStore as any;
            if (sp?.getTrack?.()) {
                const wantPlay = action === "play" ? true : action === "pause" ? false : !sp.isPlaying;
                if (typeof sp.setPlaying === "function") {
                    sp.setPlaying(wantPlay);
                    return;
                }
            }
        } catch {
            // fallback to native hardware media key
        }
    } else if (action === "skipNext" || action === "skipPrevious") {
        try {
            const sp = SpotifyStore as any;
            if (sp?.getTrack?.()) {
                if (action === "skipNext" && typeof sp.next === "function") {
                    sp.next();
                    return;
                }
                if (action === "skipPrevious" && typeof sp.prev === "function") {
                    sp.prev();
                    return;
                }
            }
        } catch {
            // fallback to native hardware media key
        }
    }
    void Native?.sendWallpaperEngineMediaControl?.(action);
}

function handleWebFrameMessage(ev: MessageEvent) {
    if (!isPluginRunning || typeof ev.origin !== "string" || !ev.origin.startsWith("http://127.0.0.1:")) return;
    const data = ev.data;
    if (!data || typeof data !== "object") return;
    if (activeSceneLoadId && data.loadId !== activeSceneLoadId) return;

    if (data.type === "vw:media-control" && typeof data.action === "string") {
        dispatchMediaControlAction(data.action);
        return;
    }

    if (data.type === "vw:stats") {
        if (currentActiveKind !== "web" || !activeWeOverride?.isWebWallGl) return;
        const fps = Number.isFinite(Number(data.fps)) ? Math.max(0, Math.round(Number(data.fps))) : null;
        if (fps !== currentLiveFps) {
            currentLiveFps = fps;
            notifyUi();
        }
        return;
    }

    if (data.type === "vw:snapshot" && typeof data.dataUrl === "string") {
        const snapKey = getWallpaperSnapshotKey();
        if (snapKey && data.dataUrl && Native?.saveWallpaperSnapshot) {
            void Native.saveWallpaperSnapshot(snapKey, data.dataUrl);
        }
        if (Array.isArray(data.rgba64) && settings.store.dominantAccentFallback && Native?.analyzeRgbaDominantColor) {
            const colorKey = `${snapKey}:${currentActiveSource}`;
            if (analyzedColorKey !== colorKey) {
                analyzedColorKey = colorKey;
                void Native.analyzeRgbaDominantColor(data.rgba64, 64, 64).then(res => {
                    if (isPluginRunning && res?.ok && analyzedColorKey === colorKey) {
                        updateBackdropLuminanceHysteresis(res.luma, res.lightAngle);
                        if (res.vivid) {
                            extractedDominantColor = res.hex;
                            syncDynamicAccent();
                        }
                    }
                }).catch(() => undefined);
            }
        }
        return;
    }

    if (data.type !== "vw:scene-event") return;

    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (data.status === "ready") {
        if (currentActiveKind !== "web") return;
        contextLostRetries = 0;
        currentError = null;
        const w = Number(data.width) || 0;
        const h = Number(data.height) || 0;
        currentResolution = w > 0 && h > 0 ? `${w}x${h} WebGL` : "Live WebGL";
        retireInactiveStages("web");
        if (web) web.style.opacity = String(settings.store.videoOpacity);
        syncSceneFrameState();
        pushCurrentMediaSnapshot(true);
        updatePlaybackState();
        if (snapshotCaptureTimer !== null) window.clearTimeout(snapshotCaptureTimer);
        const snapSource = currentActiveSource;
        snapshotCaptureTimer = window.setTimeout(() => {
            snapshotCaptureTimer = null;
            if (isPluginRunning && currentActiveKind === "web" && currentActiveSource === snapSource && !cachedPaused) {
                postToWebFrame({ type: "vw:capture" });
            }
        }, 1200);
        return;
    }

    if (data.status === "context-lost" && activeWeOverride?.isWebWallGl && web && currentActiveSource && contextLostRetries < 2) {
        contextLostRetries++;
        const reloadUrl = currentActiveSource;
        window.setTimeout(() => {
            if (isPluginRunning && currentActiveKind === "web" && currentActiveSource === reloadUrl) {
                web.src = reloadUrl;
            }
        }, 300);
        return;
    }

    if (data.status === "error" && activeWeOverride?.isWebWallGl) {
        const folderKey = activeWeOverride.folderPath.toLowerCase();
        failedWebglFolders.add(folderKey);
        const item = activeSceneItemCache;
        if (item && item.folderPath.toLowerCase() === folderKey) {
            const fallback = resolveWeMediaSelection(item, true);
            if (fallback) {
                activeWeOverride = {
                    ...activeWeOverride,
                    mediaKind: fallback.kind,
                    isWebWallGl: false,
                    livingDrift: fallback.livingDrift
                };
                activeWeStreamUrl = fallback.url;
                void DataStore.set(WE_SYNC_KEY, activeWeOverride);
                apply();
                showToast({
                    text: `WebGL fallback for "${item.title}": switched to ${fallback.modeTag}`,
                    variant: "default"
                });
                return;
            }
        }
        currentStatus = "error";
        currentDetail = "WebGL Error";
        currentError = typeof data.detail === "string" ? data.detail : "WebGL scene failed to load";
        notifyUi();
    }
}

function handleWindowResize() {
    cachedVw = window.innerWidth || 1;
    cachedVh = window.innerHeight || 1;
    if (currentActiveKind === "image") {
        const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
        if (img) syncContainLayout(img, img.naturalWidth, img.naturalHeight);
        return;
    }
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    if (video) syncContainLayout(video, video.videoWidth, video.videoHeight);
}

function updatePlaybackState() {
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!video || !img || !web) return;

    video.playbackRate = settings.store.playbackRate;

    if (currentError) {
        cachedPaused = true;
        currentStatus = "error";
        currentDetail = "Load failed";
        syncRootAttributes(true);
        syncAmbientLoop(true);
        syncVideoFpsSampler(true);
        notifyUi();
        return;
    }

    const { paused, reason } = shouldPause();
    cachedPaused = paused;
    syncSceneAudioFallback(paused);

    if (currentActiveKind === "web") {
        if (!video.paused) video.pause();
        const isWebGl = Boolean(activeWeOverride?.isWebWallGl);
        syncSceneFrameState(paused);
        currentStatus = paused ? "paused" : "playing";
        currentDetail = paused ? reason : isWebGl ? "WE Live WebGL" : "WE Web Live";
        syncRootAttributes(paused);
        syncAmbientLoop(true);
        syncVideoFpsSampler(true);
        notifyUi();
        return;
    }

    if (currentActiveKind === "image") {
        if (!video.paused) video.pause();
        const ready = img.complete && img.naturalWidth > 0;
        const useDrift = Boolean(isLivingDriftActive && settings.store.weSceneMode !== "static" && !paused);
        img.classList.toggle("vw-living-drift", useDrift);
        currentStatus = ready ? (paused ? "paused" : "playing") : "loading";
        currentDetail = paused
            ? reason
            : isLivingDriftActive
                ? "Living Scene"
                : activeWeOverride?.hasAnimatedPreview
                    ? "WE GIF Loop"
                    : "Playing";
        syncRootAttributes(paused);
        syncAmbientLoop(paused);
        syncVideoFpsSampler(true);
        notifyUi();
        return;
    }

    img.classList.remove("vw-living-drift");
    const targetVol = paused ? 0 : getEffectiveVolume();
    try {
        video.volume = targetVol;
        video.muted = targetVol <= 0;
    } catch {
        video.muted = true;
    }
    if (paused) {
        if (!video.paused) video.pause();
        currentStatus = "paused";
        currentDetail = reason;
    } else {
        if (video.paused && currentActiveSource) {
            void video.play().catch(() => {});
        }
        currentStatus = video.readyState >= 2 ? "playing" : "loading";
        currentDetail = video.readyState >= 2 ? (activeWeOverride ? "WE Video" : "Playing") : "Buffering...";
    }
    syncRootAttributes(paused);
    syncAmbientLoop(paused);
    syncVideoFpsSampler(paused);
    notifyUi();
}

function ensureDomElements(): { backdrop: HTMLCanvasElement; video: HTMLVideoElement; img: HTMLImageElement; web: HTMLIFrameElement; scrim: HTMLDivElement; } {
    if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = [
            "#app-mount { position: relative; z-index: 1; }",
            "html[data-vw-active='true'] body { background: #070910 !important; background-image: none !important; }",
            "html.theme-light[data-vw-active='true'] body { background: #dde5f2 !important; background-image: none !important; }",
            "@keyframes vw-living-drift {",
            "  0%, 100% { transform: scale(1.035) translate3d(0, 0, 0); }",
            "  33% { transform: scale(1.065) translate3d(-1.1%, -0.7%, 0); }",
            "  66% { transform: scale(1.055) translate3d(1.1%, 0.6%, 0); }",
            "}",
            "#equicord-video-wallpaper-image.vw-living-drift { animation: vw-living-drift 22s ease-in-out infinite; }",
            "html[data-vw-paused='true'] #equicord-video-wallpaper-image.vw-living-drift,",
            "html:not(.app-focused) #equicord-video-wallpaper-image.vw-living-drift { animation-play-state: paused !important; }"
        ].join("\n");
        document.head.appendChild(style);
    }

    let backdrop = document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null;
    if (!backdrop) {
        backdrop = document.createElement("canvas");
        backdrop.id = BACKDROP_ID;
        backdrop.width = 48;
        backdrop.height = 27;
        backdrop.setAttribute("aria-hidden", "true");
        Object.assign(backdrop.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            zIndex: "0",
            pointerEvents: "none",
            display: "none",
            opacity: "0",
            contain: "strict",
            willChange: "opacity",
            filter: "none",
            transform: "scale(1.16)",
            transition: "opacity 450ms ease"
        });
        document.body.appendChild(backdrop);
    }

    let img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    if (!img) {
        img = document.createElement("img");
        img.id = IMAGE_ID;
        img.setAttribute("aria-hidden", "true");
        img.alt = "";
        Object.assign(img.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            zIndex: "0",
            pointerEvents: "none",
            contain: "strict",
            willChange: "opacity",
            opacity: "0"
        });

        img.addEventListener("load", () => {
            if (currentActiveKind !== "image") return;
            currentError = null;
            if (img!.naturalWidth && img!.naturalHeight) {
                currentResolution = `${img!.naturalWidth}x${img!.naturalHeight}`;
            }
            const revealImg = () => {
                if (!isPluginRunning || currentActiveKind !== "image") return;
                retireInactiveStages("image");
                syncContainLayout(img!, img!.naturalWidth, img!.naturalHeight);
                img!.style.opacity = String(settings.store.videoOpacity);
                updatePlaybackState();
                if (settings.store.dominantAccentFallback) {
                    const snapKey = getWallpaperSnapshotKey();
                    void analyzeAndCacheMediaFrame(img!, `${snapKey}:${currentActiveSource}`, snapKey);
                }
            };
            if (typeof img!.decode === "function") {
                void img!.decode().then(revealImg).catch(revealImg);
            } else {
                revealImg();
            }
        });
        img.addEventListener("error", () => {
            if (currentActiveKind !== "image" || !currentActiveSource) return;
            img!.style.opacity = "0";
            currentResolution = null;
            currentError = "Wallpaper Engine preview image failed to load.";
            updatePlaybackState();
        });

        document.body.appendChild(img);
    }

    let video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    if (!video) {
        video = document.createElement("video");
        video.id = VIDEO_ID;
        video.setAttribute("aria-hidden", "true");
        video.muted = true;
        video.loop = true;
        video.autoplay = true;
        video.playsInline = true;
        video.disablePictureInPicture = true;
        video.disableRemotePlayback = true;
        video.preload = "auto";
        Object.assign(video.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            zIndex: "0",
            pointerEvents: "none",
            contain: "strict",
            willChange: "opacity",
            opacity: "0"
        });

        video.addEventListener("loadedmetadata", () => {
            if (currentActiveKind !== "video") return;
            if (video!.videoWidth && video!.videoHeight) {
                currentResolution = `${video!.videoWidth}x${video!.videoHeight}`;
                syncContainLayout(video!, video!.videoWidth, video!.videoHeight);
                notifyUi();
            }
        });
        const revealVideoStage = () => {
            if (!isPluginRunning || currentActiveKind !== "video") return;
            currentError = null;
            retireInactiveStages("video");
            syncContainLayout(video!, video!.videoWidth, video!.videoHeight);
            video!.style.opacity = String(settings.store.videoOpacity);
            updatePlaybackState();
            const snapKey = getWallpaperSnapshotKey();
            void analyzeAndCacheMediaFrame(video!, `${snapKey}:${currentActiveSource}`, snapKey);
        };
        video.addEventListener("loadeddata", () => {
            if (currentActiveKind !== "video") return;
            const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; }).requestVideoFrameCallback;
            if (typeof rvfc === "function") {
                rvfc.call(video, revealVideoStage);
            } else {
                window.requestAnimationFrame(revealVideoStage);
            }
        });
        video.addEventListener("canplay", () => {
            if (currentActiveKind !== "video" || video!.style.opacity !== "0") return;
            revealVideoStage();
        });
        video.addEventListener("playing", () => {
            if (currentActiveKind !== "video") return;
            currentError = null;
            currentStatus = "playing";
            currentDetail = activeWeOverride ? "WE Synced" : "Playing";
            syncRootAttributes(false);
            notifyUi();
        });
        video.addEventListener("error", () => {
            if (currentActiveKind !== "video") return;
            const src = currentActiveSource;
            if (!src) return;
            video!.style.opacity = "0";
            currentResolution = null;
            currentStatus = "error";
            currentDetail = "Load failed";
            currentError = src.startsWith("blob:")
                ? "Local video could not be decoded. Try an H.264 MP4 or VP9 WebM file."
                : "Video failed to load (blocked by CSP, expired URL, or unsupported format). Check Host Permissions or choose a local file.";
            syncRootAttributes(true);
            notifyUi();
        });

        document.body.appendChild(video);
    }

    let web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!web) {
        web = document.createElement("iframe");
        web.id = WEB_ID;
        web.setAttribute("aria-hidden", "true");
        web.setAttribute("sandbox", "allow-scripts allow-same-origin");
        Object.assign(web.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            border: "0",
            zIndex: "0",
            pointerEvents: "none",
            contain: "strict",
            willChange: "opacity",
            opacity: "0",
            transition: "opacity 450ms ease"
        });
        web.addEventListener("load", () => {
            if (currentActiveKind !== "web") return;
            if (activeWeOverride?.isWebWallGl) {
                syncSceneFrameState();
                return;
            }
            currentError = null;
            currentResolution = "Live HTML/WebGL";
            retireInactiveStages("web");
            web!.style.opacity = String(settings.store.videoOpacity);
            updatePlaybackState();
        });
        document.body.appendChild(web);
    }

    let scrim = document.getElementById(SCRIM_ID) as HTMLDivElement | null;
    if (!scrim) {
        scrim = document.createElement("div");
        scrim.id = SCRIM_ID;
        scrim.setAttribute("aria-hidden", "true");
        Object.assign(scrim.style, {
            position: "fixed",
            inset: "0",
            zIndex: "0",
            pointerEvents: "none",
            contain: "strict",
            transition: "background 250ms ease"
        });
        document.body.appendChild(scrim);
    }

    return { backdrop, video, img, web, scrim };
}

function setStyleProp(el: HTMLElement, prop: "filter" | "transform" | "transition" | "objectPosition" | "background", value: string) {
    if (el.style[prop] !== value) el.style[prop] = value;
}

function apply() {
    if (!isPluginRunning || !document.body) return;

    syncGlassMaterialVars();
    const { backdrop, video, img, web, scrim } = ensureDomElements();
    const target = resolveTargetMedia();
    const filterCss = buildFilterCss();
    const transformCss = buildTransformCss();
    const transitionCss = settings.store.fadeTransition
        ? "opacity 450ms ease, filter 180ms ease, transform 180ms ease"
        : "none";

    isLivingDriftActive = Boolean(target.livingDrift);

    setStyleProp(backdrop, "filter", "none");
    setStyleProp(backdrop, "transform", settings.store.mirror ? "scaleX(-1) scale(1.16)" : "scale(1.16)");

    setStyleProp(video, "objectPosition", settings.store.objectPosition);
    setStyleProp(video, "filter", filterCss);
    setStyleProp(video, "transform", transformCss);
    setStyleProp(video, "transition", transitionCss);
    if (video.playbackRate !== settings.store.playbackRate) {
        video.playbackRate = settings.store.playbackRate;
    }

    setStyleProp(img, "objectPosition", settings.store.objectPosition);
    setStyleProp(img, "filter", filterCss);
    setStyleProp(img, "transform", isLivingDriftActive ? "none" : transformCss);
    setStyleProp(img, "transition", transitionCss);

    setStyleProp(web, "filter", filterCss);
    setStyleProp(web, "transform", transformCss);
    setStyleProp(web, "transition", transitionCss);

    setStyleProp(scrim, "background", buildScrimStyle());

    if (target.kind === "web") {
        currentActiveKind = "web";
        isContainGapVisible = false;
        if (web.style.display !== "block") web.style.display = "block";

        if (target.url !== currentActiveSource) {
            currentActiveSource = target.url;
            currentError = null;
            currentLiveFps = null;
            contextLostRetries = 0;
            const isWebGl = Boolean(activeWeOverride?.isWebWallGl);
            currentResolution = isWebGl ? null : "Live HTML/WebGL";
            web.style.opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
            if (!settings.store.fadeTransition) retireInactiveStages("web");
            void paintCachedSnapshotBackdrop(getWallpaperSnapshotKey(), target.url);
            currentStatus = "loading";
            currentDetail = isWebGl ? "Loading WebGL Scene..." : "Loading WE Web...";
            web.src = target.url;
        } else {
            retireInactiveStages("web");
            web.style.opacity = String(settings.store.videoOpacity);
            syncSceneFrameState();
        }
        updatePlaybackState();
        return;
    }

    if (target.kind === "image") {
        currentActiveKind = "image";
        if (img.style.display !== "block") img.style.display = "block";
        syncContainLayout(img, img.naturalWidth, img.naturalHeight);
        if (target.url !== currentActiveSource) {
            currentActiveSource = target.url;
            currentError = null;
            currentResolution = null;
            currentLiveFps = null;
            img.style.opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
            if (!settings.store.fadeTransition) retireInactiveStages("image");
            currentStatus = "loading";
            currentDetail = "Loading...";
            img.src = target.url;
        } else if (img.complete && img.naturalWidth > 0 && !currentError) {
            retireInactiveStages("image");
            img.style.opacity = String(settings.store.videoOpacity);
        }
        updatePlaybackState();
        return;
    }

    currentActiveKind = "video";
    if (!target.url) {
        if (video.style.display !== "none") video.style.display = "none";
    } else if (video.style.display !== "block") {
        video.style.display = "block";
    }
    syncContainLayout(video, video.videoWidth, video.videoHeight);

    if (target.url !== currentActiveSource) {
        currentActiveSource = target.url;
        currentError = null;
        currentResolution = null;
        currentLiveFps = null;

        if (!target.url) {
            video.removeAttribute("src");
            video.load();
            retireInactiveStages("video");
            video.style.opacity = "0";
            currentStatus = "paused";
            currentDetail = "No video source";
            syncRootAttributes(true);
            syncAmbientLoop(true);
            syncVideoFpsSampler(true);
            notifyUi();
            return;
        }

        video.style.opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
        if (!settings.store.fadeTransition) retireInactiveStages("video");
        currentStatus = "loading";
        currentDetail = "Loading...";
        video.src = target.url;
        video.load();
    } else if (video.readyState >= 2 && !currentError) {
        retireInactiveStages("video");
        video.style.opacity = String(settings.store.videoOpacity);
    }

    updatePlaybackState();
}

async function clearWeOverride(silent = true) {
    activeWeOverride = null;
    activeWeStreamUrl = "";
    activeSceneItemCache = null;
    activeSceneLoadId = "";
    activeSlideIndex = 0;
    extractedDominantColor = null;
    analyzedColorKey = "";
    activeLightAngle = 135;
    syncGlassMaterialVars();
    syncSlideTimer();
    syncDynamicAccent();
    await DataStore.del(WE_SYNC_KEY);
    if (!silent) {
        apply();
        showToast({ text: "Cleared Wallpaper Engine sync override", variant: "default" });
    }
    notifyUi();
}

function buildSceneLiveFrameUrl(item: WallpaperEngineItem): string {
    if (!item.sceneLiveUrl) return "";
    const fit = getWebWallGlFit(item.sceneResolution);
    const paused = shouldPause().paused ? "1" : "0";
    const opts = getWebWallGlOptions();
    const timeoutMs = Math.max(20000, Math.min(60000, 20000 + Math.round(((item.fileSize || 0) / (1024 * 1024)) * 120)));
    const loadId = item.id || item.folderPath.toLowerCase();
    const vol = shouldPause().paused ? 0 : getEffectiveVolume();
    let url = `${item.sceneLiveUrl.replace(/&audioUrl=[^&]*/g, "")}&fit=${fit}&fps=${opts.fps}&renderDpr=${opts.renderDpr}&videoTexScale=${opts.videoTexScale}&volume=${vol}`
        + `&aa=${opts.quality.antiAliasing}&particles=${opts.quality.particles}&post=${opts.quality.postProcessing}`
        + `&timeoutMs=${timeoutMs}&paused=${paused}&loadId=${encodeURIComponent(loadId)}`;
    if (currentAudioUrl) {
        url += `&audioUrl=${encodeURIComponent(currentAudioUrl)}`;
    }
    const folderKey = item.folderPath.toLowerCase();
    const mergedProps = {
        ...(item.importedSettings?.rawProperties || {}),
        ...(wePropOverrides[folderKey] || {})
    };
    if (Object.keys(mergedProps).length > 0) {
        const serialized = JSON.stringify(mergedProps);
        if (serialized.length <= 1600) {
            url += `&props=${encodeURIComponent(serialized)}`;
        }
    }
    return url;
}

function resolveWeMediaSelection(
    item: WallpaperEngineItem,
    skipWebgl = false
): { url: string; kind: StageKind; livingDrift: boolean; isWebWallGl?: boolean; modeTag: string; } | null {
    const sceneMode = (settings.store.weSceneMode || "webgl") as "webgl" | "living" | "animated" | "static";
    const folderKey = item.folderPath.toLowerCase();

    if (item.weType === "web" && item.webUrl) {
        return { url: item.webUrl, kind: "web", livingDrift: false, isWebWallGl: false, modeTag: "Live HTML/WebGL" };
    }

    if (item.weType === "video" && item.streamUrl) {
        return { url: item.streamUrl, kind: "video", livingDrift: false, isWebWallGl: false, modeTag: "HD Video" };
    }

    if (item.weType === "scene") {
        if (!skipWebgl && sceneMode === "webgl" && item.sceneLiveUrl && !failedWebglFolders.has(folderKey)) {
            return {
                url: buildSceneLiveFrameUrl(item),
                kind: "web",
                livingDrift: false,
                isWebWallGl: true,
                modeTag: "Live WebGL"
            };
        }

        if (item.hasEmbeddedMp4 && item.sceneFullUrl) {
            return {
                url: item.sceneFullUrl,
                kind: "video",
                livingDrift: false,
                isWebWallGl: false,
                modeTag: `Scene MP4 ${item.sceneResolution || ""}`.trim()
            };
        }

        if (sceneMode === "animated" && item.hasAnimatedPreview && item.previewUrl) {
            return { url: item.previewUrl, kind: "image", livingDrift: false, isWebWallGl: false, modeTag: "Animated GIF Preview" };
        }

        const fullUrl = item.sceneFullUrl || item.streamUrl || item.previewUrl;
        if (fullUrl) {
            const useDrift = sceneMode !== "static";
            return {
                url: fullUrl,
                kind: "image",
                livingDrift: useDrift,
                isWebWallGl: false,
                modeTag: useDrift
                    ? `Scene ${item.sceneResolution || "Artwork"} + Living Motion`
                    : `Scene ${item.sceneResolution || "Artwork"}`
            };
        }
    }

    if (item.mediaKind !== "unsupported" && item.streamUrl) {
        return {
            url: item.streamUrl,
            kind: item.mediaKind,
            livingDrift: item.mediaKind === "image" && !item.hasAnimatedPreview && sceneMode === "living",
            isWebWallGl: false,
            modeTag: item.hasAnimatedPreview ? "Animated GIF" : `${item.weType.toUpperCase()} Preview`
        };
    }

    return null;
}

async function applyWallpaperEngineItem(item: WallpaperEngineItem, silent = false) {
    const chosen = resolveWeMediaSelection(item);
    if (!chosen) {
        if (!silent) {
            showToast({ text: `Wallpaper "${item.title}" has no supported video or preview asset`, variant: "critical" });
        }
        return false;
    }

    activeSceneItemCache = item;
    activeSceneLoadId = chosen.isWebWallGl ? (item.id || item.folderPath.toLowerCase()) : "";

    const sameSelection = activeWeOverride
        && activeWeOverride.folderPath.toLowerCase() === item.folderPath.toLowerCase()
        && activeWeStreamUrl === chosen.url
        && activeWeOverride.mediaKind === chosen.kind
        && Boolean(activeWeOverride.isWebWallGl) === Boolean(chosen.isWebWallGl)
        && Boolean(activeWeOverride.livingDrift) === Boolean(chosen.livingDrift);
    if (sameSelection) return true;

    const override: StoredWeOverride = {
        itemId: item.id,
        title: item.title,
        weType: item.weType,
        mediaKind: chosen.kind,
        mediaPath: item.mediaPath,
        folderPath: item.folderPath,
        fileSize: item.fileSize,
        previewUrl: item.previewUrl || item.sceneFullUrl || undefined,
        isWebWallGl: Boolean(chosen.isWebWallGl),
        livingDrift: chosen.livingDrift,
        hasAnimatedPreview: item.hasAnimatedPreview,
        hasEmbeddedMp4: item.hasEmbeddedMp4,
        sceneAudioUrl: item.sceneAudioUrl,
        sceneResolution: item.sceneResolution,
        slideUrls: item.slideUrls,
        slideIntervalMs: item.slideIntervalMs,
        importedSettings: item.importedSettings
    };

    await DataStore.set(WE_SYNC_KEY, override);
    activeWeOverride = override;
    activeWeStreamUrl = chosen.url;
    activePresetId = null;
    activeSlideIndex = 0;
    extractedDominantColor = null;
    analyzedColorKey = "";

    syncSlideTimer();
    syncDynamicAccent();
    apply();
    notifyUi();

    if (!silent) {
        showToast({ text: `Synced WE: ${item.title} (${chosen.modeTag})`, variant: "success" });
    }
    return true;
}

async function reapplyCurrentWeWallpaper(silent = true): Promise<boolean> {
    if (!activeWeOverride) return false;
    const folderKey = activeWeOverride.folderPath.toLowerCase();
    if (activeSceneItemCache && activeSceneItemCache.folderPath.toLowerCase() === folderKey) {
        return await applyWallpaperEngineItem(activeSceneItemCache, silent);
    }
    if (!Native?.resolveWallpaperEngineMediaUrl) return false;
    const resolved = await Native.resolveWallpaperEngineMediaUrl(
        activeWeOverride.folderPath || activeWeOverride.mediaPath,
        settings.store.weCustomPath,
        settings.store.weMonitor
    );
    if (resolved.item) {
        return await applyWallpaperEngineItem(resolved.item, silent);
    }
    return false;
}

async function syncFromWallpaperEngine(opts?: { silent?: boolean; forceRefresh?: boolean; }) {
    const silent = opts?.silent ?? false;
    if (!Native?.getActiveWallpaperEngine) {
        if (!silent) {
            showToast({ text: "Native bridge unavailable (requires Equicord Desktop rebuild)", variant: "critical" });
        }
        return false;
    }

    try {
        const res = await Native.getActiveWallpaperEngine(
            settings.store.weCustomPath,
            settings.store.weMonitor,
            opts?.forceRefresh ? 0 : weLastMtime
        );

        if (!res.ok) {
            weStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "", error: res.error };
            notifyUi();
            if (!silent && res.error) showToast({ text: res.error, variant: "critical" });
            return false;
        }

        if (!res.found) {
            weStatusInfo = {
                found: false,
                monitor: "",
                monitors: [],
                activeTitle: "",
                activeType: "",
                error: res.error || "Wallpaper Engine not detected"
            };
            notifyUi();
            if (!silent) showToast({ text: weStatusInfo.error!, variant: "critical" });
            return false;
        }

        if (typeof res.mtimeMs === "number") weLastMtime = res.mtimeMs;
        if (res.unchanged) return true;

        const item = res.item;
        weStatusInfo = {
            found: true,
            monitor: res.selectedMonitor || res.monitors?.[0] || "Monitor0",
            monitors: res.monitors || [],
            activeTitle: item?.title || "No active wallpaper",
            activeType: item?.weType || "unknown"
        };

        if (!item) {
            notifyUi();
            if (!silent) showToast({ text: "No active wallpaper found in Wallpaper Engine config", variant: "critical" });
            return false;
        }

        if ((item.weType === "scene" || item.weType === "web") && !settings.store.weAllowScenePreview) {
            notifyUi();
            if (!silent) {
                showToast({
                    text: `"${item.title}" is a ${item.weType} wallpaper. Enable Scene/Web syncing or pick a WE Video wallpaper.`,
                    variant: "default"
                });
            }
            return false;
        }

        if (activeWeOverride?.folderPath?.toLowerCase() === item.folderPath.toLowerCase() && activeWeStreamUrl) {
            activeSceneItemCache = item;
            const chosen = resolveWeMediaSelection(item);
            const propsChanged = JSON.stringify(activeWeOverride.importedSettings || {}) !== JSON.stringify(item.importedSettings || {});
            const stripTransientParams = (u: string) => u.replace(/&(fit|paused|props|fps|renderDpr|videoTexScale|aa|particles|post|timeoutMs|audioUrl)=[^&]*/g, "");
            const sourceChanged = chosen
                ? (chosen.kind !== activeWeOverride.mediaKind
                    || Boolean(chosen.isWebWallGl) !== Boolean(activeWeOverride.isWebWallGl)
                    || Boolean(chosen.livingDrift) !== Boolean(activeWeOverride.livingDrift)
                    || stripTransientParams(chosen.url) !== stripTransientParams(activeWeStreamUrl))
                : false;

            if (chosen && (sourceChanged || propsChanged)) {
                activeSceneLoadId = chosen.isWebWallGl ? (item.id || item.folderPath.toLowerCase()) : "";
                activeWeOverride = {
                    ...activeWeOverride,
                    mediaKind: chosen.kind,
                    previewUrl: item.previewUrl || item.sceneFullUrl || activeWeOverride.previewUrl,
                    isWebWallGl: Boolean(chosen.isWebWallGl),
                    livingDrift: chosen.livingDrift,
                    hasAnimatedPreview: item.hasAnimatedPreview,
                    hasEmbeddedMp4: item.hasEmbeddedMp4,
                    importedSettings: item.importedSettings
                };
                if (sourceChanged) {
                    activeWeStreamUrl = chosen.url;
                }
                await DataStore.set(WE_SYNC_KEY, activeWeOverride);
                if (propsChanged) {
                    syncDynamicAccent();
                }
                apply();
                syncSceneFrameState();
                notifyUi();
                if (!silent) showToast({ text: `Updated WE wallpaper: ${item.title}`, variant: "success" });
                return true;
            }
            notifyUi();
            if (!silent) showToast({ text: `Already synced: ${item.title}`, variant: "default" });
            return true;
        }

        return await applyWallpaperEngineItem(item, silent);
    } catch (err) {
        weStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "", error: String(err) };
        notifyUi();
        if (!silent) showToast({ text: `Wallpaper Engine sync error: ${String(err)}`, variant: "critical" });
        return false;
    }
}

function handleVisibilityOrFocusSync() {
    updatePlaybackState();
    if (isPluginRunning && settings.store.weAutoSync && document.visibilityState === "visible") {
        void syncFromWallpaperEngine({ silent: true });
    }
}

function syncWeAutoWatcher() {
    if (weWatchTimer !== null) {
        window.clearInterval(weWatchTimer);
        weWatchTimer = null;
    }

    if (isPluginRunning && settings.store.weAutoSync && Native?.getActiveWallpaperEngine) {
        weWatchTimer = window.setInterval(() => {
            if (!isPluginRunning || !settings.store.weAutoSync || document.visibilityState === "hidden") return;
            void syncFromWallpaperEngine({ silent: true });
        }, 2500);
    }
}

async function rotateNextWeWallpaper(silent = false): Promise<boolean> {
    if (!isPluginRunning || weRotationInFlight) return false;
    weRotationInFlight = true;
    try {
        if (weLibraryCache.length === 0 && Native?.listWallpaperEngineLibrary) {
            const res = await Native.listWallpaperEngineLibrary(settings.store.weCustomPath, settings.store.weMonitor);
            if (res.ok && res.found && Array.isArray(res.items)) {
                weLibraryCache = res.items;
            }
        }
        const candidates = weLibraryCache.filter(it => it.mediaKind !== "unsupported");
        if (candidates.length === 0) {
            if (!silent) showToast({ text: "No playable Wallpaper Engine wallpapers found to rotate", variant: "default" });
            return false;
        }
        const currentFolder = activeWeOverride?.folderPath?.toLowerCase() || "";
        const pool = candidates.length > 1
            ? candidates.filter(it => it.folderPath.toLowerCase() !== currentFolder)
            : candidates;

        let next: WallpaperEngineItem;
        if (settings.store.weRotationShuffle !== false) {
            next = pool[Math.floor(Math.random() * pool.length)];
        } else {
            const curIdx = candidates.findIndex(it => it.folderPath.toLowerCase() === currentFolder);
            next = candidates[(curIdx + 1) % candidates.length];
        }
        return await applyWallpaperEngineItem(next, silent);
    } finally {
        weRotationInFlight = false;
    }
}

function syncWeRotationTimer() {
    if (weRotationTimer !== null) {
        window.clearInterval(weRotationTimer);
        weRotationTimer = null;
    }
    const mins = Number(settings.store.weRotationMinutes) || 0;
    if (!isPluginRunning || mins <= 0 || !Native?.listWallpaperEngineLibrary) return;
    weRotationTimer = window.setInterval(() => {
        if (!isPluginRunning || document.visibilityState === "hidden" || shouldPause().paused) return;
        void rotateNextWeWallpaper(true);
    }, mins * 60_000);
}

async function loadStoredData() {
    const gen = ++loadGeneration;
    try {
        const [stored, lib, weStored, propOverrides] = await Promise.all([
            DataStore.get<StoredLocalVideo>(LOCAL_VIDEO_KEY),
            DataStore.get<LibraryPreset[]>(LIBRARY_KEY),
            DataStore.get<StoredWeOverride>(WE_SYNC_KEY),
            DataStore.get<Record<string, Record<string, boolean | number | string>>>(WE_PROP_OVERRIDES_KEY)
        ]);
        if (!isPluginRunning || gen !== loadGeneration) return;

        if (localBlobUrl) {
            URL.revokeObjectURL(localBlobUrl);
            localBlobUrl = null;
        }

        if (stored?.blob instanceof Blob) {
            localBlobUrl = URL.createObjectURL(stored.blob);
            localMeta = { name: stored.name, size: stored.size };
        } else {
            localMeta = null;
        }

        libraryPresets = Array.isArray(lib) ? lib : [];
        wePropOverrides = propOverrides && typeof propOverrides === "object" ? propOverrides : {};

        if (weStored?.folderPath) {
            if (weStored.importedSettings?.schemeColor) {
                activeWeOverride = weStored;
                syncDynamicAccent();
            }
            if (document.body) ensureDomElements();
            void paintCachedSnapshotBackdrop(`we:${weStored.folderPath.toLowerCase()}`, "");
        }

        if ((weStored?.folderPath || weStored?.mediaPath) && Native?.resolveWallpaperEngineMediaUrl) {
            const resolved = await Native.resolveWallpaperEngineMediaUrl(
                weStored.folderPath || weStored.mediaPath,
                settings.store.weCustomPath,
                settings.store.weMonitor
            );
            if (!isPluginRunning || gen !== loadGeneration) return;
            if (resolved.item) {
                const chosen = resolveWeMediaSelection(resolved.item);
                if (chosen) {
                    activeSceneItemCache = resolved.item;
                    activeSceneLoadId = chosen.isWebWallGl ? (resolved.item.id || resolved.item.folderPath.toLowerCase()) : "";
                    activeWeOverride = {
                        itemId: resolved.item.id,
                        title: resolved.item.title,
                        weType: resolved.item.weType,
                        mediaKind: chosen.kind,
                        mediaPath: resolved.item.mediaPath,
                        folderPath: resolved.item.folderPath,
                        fileSize: resolved.item.fileSize,
                        previewUrl: resolved.item.previewUrl || resolved.item.sceneFullUrl || undefined,
                        isWebWallGl: Boolean(chosen.isWebWallGl),
                        livingDrift: chosen.livingDrift,
                        hasAnimatedPreview: resolved.item.hasAnimatedPreview,
                        hasEmbeddedMp4: resolved.item.hasEmbeddedMp4,
                        sceneAudioUrl: resolved.item.sceneAudioUrl,
                        sceneResolution: resolved.item.sceneResolution,
                        importedSettings: resolved.item.importedSettings
                    };
                    activeWeStreamUrl = chosen.url;
                }
            } else if (resolved.ok && resolved.streamUrl) {
                activeWeOverride = weStored;
                activeWeStreamUrl = resolved.streamUrl;
            }
        }
        syncSlideTimer();
        syncDynamicAccent();
    } catch {
        localMeta = null;
        libraryPresets = [];
        wePropOverrides = {};
    }

    apply();

    if (Native?.getActiveWallpaperEngine && isPluginRunning) {
        if (settings.store.weAutoSync) {
            void syncFromWallpaperEngine({ silent: true, forceRefresh: true });
        } else {
            void Native.getActiveWallpaperEngine(settings.store.weCustomPath, settings.store.weMonitor, 0).then(res => {
                if (!isPluginRunning) return;
                if (res.ok && res.found) {
                    weLastMtime = res.mtimeMs || 0;
                    weStatusInfo = {
                        found: true,
                        monitor: res.selectedMonitor || res.monitors?.[0] || "Monitor0",
                        monitors: res.monitors || [],
                        activeTitle: res.item?.title || "No active wallpaper",
                        activeType: res.item?.weType || "unknown"
                    };
                } else {
                    weStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "", error: res.error };
                }
                notifyUi();
            }).catch(() => {});
        }
    }
}

async function saveLocalVideo(file: File) {
    const gen = ++loadGeneration;
    const record: StoredLocalVideo = {
        name: file.name,
        type: file.type || "video/mp4",
        size: file.size,
        blob: file
    };
    await DataStore.set(LOCAL_VIDEO_KEY, record);
    if (!isPluginRunning || gen !== loadGeneration) return;

    await clearWeOverride(true);
    if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
    localBlobUrl = URL.createObjectURL(file);
    localMeta = { name: file.name, size: file.size };
    activePresetId = null;
    apply();
    showToast({ text: `Loaded local video: ${file.name}`, variant: "success" });
}

async function clearLocalVideo() {
    loadGeneration++;
    await DataStore.del(LOCAL_VIDEO_KEY);
    await clearWeOverride(true);
    if (localBlobUrl) {
        URL.revokeObjectURL(localBlobUrl);
        localBlobUrl = null;
    }
    localMeta = null;
    activePresetId = null;
    apply();
    showToast({ text: "Switched back to remote Video URL", variant: "default" });
}

async function saveCurrentToLibrary(customName: string) {
    const trimmedName = customName.trim();
    const isLocal = Boolean(localBlobUrl && localMeta);

    let preset: LibraryPreset;
    if (isLocal) {
        const stored = await DataStore.get<StoredLocalVideo>(LOCAL_VIDEO_KEY);
        if (!stored?.blob) {
            showToast({ text: "Local video data unavailable", variant: "critical" });
            return;
        }
        preset = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: trimmedName || stored.name.replace(/\.[^.]+$/, ""),
            kind: "local",
            fileName: stored.name,
            fileSize: stored.size,
            blob: stored.blob,
            filters: captureFilters(),
            createdAt: Date.now()
        };
    } else {
        const url = settings.store.videoUrl?.trim();
        if (!url) {
            showToast({ text: "Set a Video URL or pick a local file first", variant: "critical" });
            return;
        }
        let defaultName = "Remote Video";
        try {
            defaultName = new URL(url).hostname;
        } catch { /* fallback */ }
        preset = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: trimmedName || `${defaultName} #${libraryPresets.length + 1}`,
            kind: "url",
            url,
            lightUrl: settings.store.lightVideoUrl?.trim() || "",
            filters: captureFilters(),
            createdAt: Date.now()
        };
    }

    const next = [preset, ...libraryPresets];
    await DataStore.set(LIBRARY_KEY, next);
    libraryPresets = next;
    activePresetId = preset.id;
    notifyUi();
    showToast({ text: `Saved preset: ${preset.name}`, variant: "success" });
}

async function activateLibraryPreset(preset: LibraryPreset) {
    loadGeneration++;
    await clearWeOverride(true);
    applyFilterValues(preset.filters);

    if (preset.kind === "local" && preset.blob instanceof Blob) {
        const record: StoredLocalVideo = {
            name: preset.fileName || preset.name,
            type: preset.blob.type || "video/mp4",
            size: preset.fileSize || preset.blob.size,
            blob: preset.blob
        };
        await DataStore.set(LOCAL_VIDEO_KEY, record);
        if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
        localBlobUrl = URL.createObjectURL(preset.blob);
        localMeta = { name: record.name, size: record.size };
    } else {
        await DataStore.del(LOCAL_VIDEO_KEY);
        if (localBlobUrl) {
            URL.revokeObjectURL(localBlobUrl);
            localBlobUrl = null;
        }
        localMeta = null;
        if (preset.url) settings.store.videoUrl = preset.url;
        settings.store.lightVideoUrl = preset.lightUrl || "";
    }

    activePresetId = preset.id;
    apply();
    showToast({ text: `Switched wallpaper: ${preset.name}`, variant: "success" });
}

async function deleteLibraryPreset(id: string) {
    const next = libraryPresets.filter(item => item.id !== id);
    await DataStore.set(LIBRARY_KEY, next);
    libraryPresets = next;
    if (activePresetId === id) activePresetId = null;
    notifyUi();
}

function exportUrlPresets() {
    const exportable: ExportablePreset[] = libraryPresets
        .filter(item => item.kind === "url" && item.url)
        .map(item => ({
            name: item.name,
            url: item.url!,
            lightUrl: item.lightUrl,
            filters: item.filters
        }));

    if (exportable.length === 0 && settings.store.videoUrl?.trim()) {
        exportable.push({
            name: "Current VideoWallpaper",
            url: settings.store.videoUrl.trim(),
            lightUrl: settings.store.lightVideoUrl?.trim() || "",
            filters: captureFilters()
        });
    }

    const blob = new Blob([JSON.stringify(exportable, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "videowallpaper-presets.json";
    link.click();
    URL.revokeObjectURL(url);
    showToast({ text: `Exported ${exportable.length} preset(s)`, variant: "success" });
}

async function importUrlPresets(file: File) {
    const raw = await file.text();
    const parsed = JSON.parse(raw) as ExportablePreset[];
    if (!Array.isArray(parsed)) throw new Error("Invalid preset JSON format");

    const base = captureFilters();
    const imported: LibraryPreset[] = parsed
        .filter(item => item && typeof item.url === "string" && item.url.trim())
        .map((item, idx) => ({
            id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            name: (item.name || `Imported #${idx + 1}`).trim(),
            kind: "url",
            url: item.url.trim(),
            lightUrl: item.lightUrl?.trim() || "",
            filters: { ...base, ...item.filters },
            createdAt: Date.now()
        }));

    if (!imported.length) {
        showToast({ text: "No valid URL presets found in file", variant: "critical" });
        return;
    }

    const next = [...imported, ...libraryPresets];
    await DataStore.set(LIBRARY_KEY, next);
    libraryPresets = next;
    notifyUi();
    showToast({ text: `Imported ${imported.length} preset(s)`, variant: "success" });
}

function resetVisualFilters() {
    applyFilterValues({
        brightness: 0.7,
        contrast: 1.0,
        saturate: 1.05,
        blur: 0,
        tintOpacity: 0,
        vignette: 0.18,
        hueRotate: 0,
        videoOpacity: 1.0,
        playbackRate: 1.0,
        scale: 1.0,
        mirror: false,
        fitMode: "cover",
        objectPosition: "center"
    });
    apply();
    showToast({ text: "Reset VideoWallpaper visual filters", variant: "success" });
}

function cleanup() {
    isPluginRunning = false;
    loadGeneration++;

    WindowStore.removeChangeListener(updatePlaybackState);
    ThemeStore.removeChangeListener(apply);
    AccessibilityStore.removeChangeListener(updatePlaybackState);
    StreamerModeStore?.removeChangeListener?.(updatePlaybackState);
    SpotifyStore?.removeChangeListener?.(handleMediaStoreChange);
    PresenceStore?.removeChangeListener?.(handleMediaStoreChange);
    document.removeEventListener("visibilitychange", handleVisibilityOrFocusSync);
    document.removeEventListener("fullscreenchange", updatePlaybackState);
    document.removeEventListener("focusin", handleFocusInForHandback, true);
    document.removeEventListener("focusout", handleFocusOutForHandback, true);
    document.removeEventListener("keydown", handleKeyUseForHandback, true);
    window.removeEventListener("resize", handleWindowResize);
    window.removeEventListener("message", handleWebFrameMessage);
    window.removeEventListener("mousemove", handlePointerMoveForScene);
    window.removeEventListener("mousedown", handlePointerDownForScene, true);
    window.removeEventListener("mouseup", handlePointerUpForScene, true);
    window.removeEventListener("wheel", handleWheelForScene, true);
    document.removeEventListener("mouseleave", handlePointerLeaveForScene);
    window.removeEventListener("blur", handlePointerLeaveForScene);
    reducedMotionQuery?.removeEventListener("change", updatePlaybackState);
    reducedMotionQuery = null;

    longTaskObserver?.disconnect();
    longTaskObserver = null;
    isUiPressureThrottled = false;
    if (uiPressureTimer !== null) {
        window.clearTimeout(uiPressureTimer);
        uiPressureTimer = null;
    }
    if (scrollBusyTimer !== null) {
        window.clearTimeout(scrollBusyTimer);
        scrollBusyTimer = null;
    }
    if (parallaxRafId !== null) {
        window.cancelAnimationFrame(parallaxRafId);
        parallaxRafId = null;
    }
    parallaxTargetX = 0;
    parallaxTargetY = 0;
    parallaxCurX = 0;
    parallaxCurY = 0;
    if (fxRafId !== null) {
        window.cancelAnimationFrame(fxRafId);
        fxRafId = null;
    }
    fxTrailPoints.length = 0;
    fxBurstRings.length = 0;
    document.getElementById(SDF_SVG_ID)?.remove();
    document.getElementById(MATERIAL_STYLE_ID)?.remove();
    sdfLensesInjected = false;
    isOverLightBackdrop = false;
    activeLightAngle = 135;
    document.getElementById(FX_CANVAS_ID)?.remove();
    if (activeSlideTimer !== null) {
        window.clearInterval(activeSlideTimer);
        activeSlideTimer = null;
    }
    if (snapshotCaptureTimer !== null) {
        window.clearTimeout(snapshotCaptureTimer);
        snapshotCaptureTimer = null;
    }
    extractedDominantColor = null;
    analyzedColorKey = "";

    if (pointerRafId !== null) {
        window.cancelAnimationFrame(pointerRafId);
        pointerRafId = null;
    }
    if (delayedPointerUpTimer !== null) {
        window.clearTimeout(delayedPointerUpTimer);
        delayedPointerUpTimer = null;
    }
    if (focusHandbackTimer !== null) {
        window.clearTimeout(focusHandbackTimer);
        focusHandbackTimer = null;
    }
    if (mediaSyncTimer !== null) {
        window.clearInterval(mediaSyncTimer);
        mediaSyncTimer = null;
    }
    if (occlusionTimer !== null) {
        window.clearInterval(occlusionTimer);
        occlusionTimer = null;
    }
    focusLastHostEl = null;
    lastMediaSignature = "";
    lastWebNonTimelineSig = "";
    cachedSmtcMedia = null;
    lastOcclusionActive = false;
    backdropCtx = null;
    cachedPaused = false;
    void Native?.stopWallpaperEngineNowPlayingWorker?.().catch(() => undefined);
    const sceneAudioEl = document.getElementById(SCENE_AUDIO_ID) as HTMLAudioElement | null;
    if (sceneAudioEl) {
        sceneAudioEl.pause();
        sceneAudioEl.removeAttribute("src");
        sceneAudioEl.load();
        sceneAudioEl.remove();
    }
    pendingPointerCoords = null;
    activeSceneItemCache = null;
    activeSceneLoadId = "";
    currentAudioUrl = null;
    failedWebglFolders.clear();
    void Native?.setWallpaperEngineAudioSync?.(false).catch(() => undefined);

    if (localBlobUrl) {
        URL.revokeObjectURL(localBlobUrl);
        localBlobUrl = null;
    }
    localMeta = null;
    libraryPresets = [];
    activePresetId = null;
    activeWeOverride = null;
    activeWeStreamUrl = "";
    weLastMtime = 0;
    currentActiveSource = "";
    currentActiveKind = "video";
    currentResolution = null;
    currentLiveFps = null;
    currentError = null;
    syncRootAttributes(true);

    if (weWatchTimer !== null) {
        window.clearInterval(weWatchTimer);
        weWatchTimer = null;
    }
    if (weRotationTimer !== null) {
        window.clearInterval(weRotationTimer);
        weRotationTimer = null;
    }
    weLibraryCache = [];
    activeRippleCount = 0;
    document.querySelectorAll(".vc-lg-ripple").forEach(n => n.remove());

    if (ambientTimer !== null) {
        window.clearInterval(ambientTimer);
        ambientTimer = null;
    }

    if (retireStageTimer !== null) {
        window.clearTimeout(retireStageTimer);
        retireStageTimer = null;
    }

    if (videoFpsTimer !== null) {
        window.clearInterval(videoFpsTimer);
        videoFpsTimer = null;
    }

    disposeWarmVideo();

    if (wePropsSaveTimer !== null) {
        window.clearTimeout(wePropsSaveTimer);
        wePropsSaveTimer = null;
    }

    document.getElementById(VIDEO_ID)?.remove();
    document.getElementById(IMAGE_ID)?.remove();
    document.getElementById(WEB_ID)?.remove();
    document.getElementById(BACKDROP_ID)?.remove();
    document.getElementById(SCRIM_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(ACCENT_STYLE_ID)?.remove();
    isLivingDriftActive = false;
}

function VideoWallpaperControlDeck() {
    const fileInputRef = React.useRef<HTMLInputElement>(null);
    const importInputRef = React.useRef<HTMLInputElement>(null);
    const previewVideoRef = React.useRef<HTMLVideoElement>(null);
    const [presetName, setPresetName] = React.useState("");
    const [isDragging, setIsDragging] = React.useState(false);
    const [activeTab, setActiveTab] = React.useState<"we" | "props" | "looks">("we");
    const [weLoading, setWeLoading] = React.useState(false);
    const [weItems, setWeItems] = React.useState<WallpaperEngineItem[]>([]);
    const [weScannedOnce, setWeScannedOnce] = React.useState(false);
    const [weFilter, setWeFilter] = React.useState<"all" | "animated" | "video">("all");
    const [weSearch, setWeSearch] = React.useState("");
    const [modalLinksEl, setModalLinksEl] = React.useState<HTMLElement | null>(null);
    const panelRef = React.useRef<HTMLDivElement | null>(null);
    const [, forceRender] = React.useReducer(x => x + 1, 0);

    const s = settings.use([
        "videoUrl",
        "lightVideoUrl",
        "brightness",
        "contrast",
        "saturate",
        "blur",
        "tintOpacity",
        "vignette",
        "hueRotate",
        "videoOpacity",
        "playbackRate",
        "scale",
        "mirror",
        "fitMode",
        "objectPosition",
        "paused",
        "weAutoSync",
        "weAllowScenePreview",
        "weSceneMode",
        "webglFps",
        "webglRenderScale",
        "weSyncAccentColor",
        "weAudioSync",
        "weMonitor",
        "weCustomPath"
    ]);

    React.useEffect(() => {
        statusListeners.add(forceRender);
        const findModalLinks = () => {
            const modalRoot = panelRef.current?.closest('[role="dialog"], [class*="modal"]');
            const target = modalRoot?.querySelector(".vc-plugin-modal-links") as HTMLElement | null;
            if (target && !panelRef.current?.contains(target)) {
                setModalLinksEl(prev => (prev === target ? prev : target));
            }
        };
        findModalLinks();
        const raf = requestAnimationFrame(findModalLinks);
        const timer = window.setTimeout(findModalLinks, 120);
        return () => {
            statusListeners.delete(forceRender);
            cancelAnimationFrame(raf);
            window.clearTimeout(timer);
        };
    }, []);

    const snap = getSnapshot();
    const previewTarget = resolveTargetMedia();
    const previewSrc = snap.activeSource || previewTarget.url;
    const previewKind = snap.activeSource ? snap.activeMediaKind : previewTarget.kind;

    React.useEffect(() => {
        const el = previewVideoRef.current;
        if (!el || previewKind !== "video") return;
        el.playbackRate = s.playbackRate;
        if (s.paused) el.pause();
        else void el.play().catch(() => {});
    }, [previewSrc, previewKind, s.playbackRate, s.paused]);

    const loadWeLibrary = React.useCallback(async (silent = false) => {
        if (!Native?.listWallpaperEngineLibrary) {
            if (!silent) showToast({ text: "Native bridge unavailable (rebuild Equicord Desktop)", variant: "critical" });
            return;
        }
        setWeLoading(true);
        try {
            const res = await Native.listWallpaperEngineLibrary(s.weCustomPath, s.weMonitor);
            setWeScannedOnce(true);
            if (res.ok && res.found) {
                weLibraryCache = res.items;
                setWeItems(res.items);
            } else if (!silent) {
                showToast({ text: res.error || "Wallpaper Engine library not found", variant: "critical" });
            }
        } catch (err) {
            setWeScannedOnce(true);
            if (!silent) showToast({ text: `Failed to read WE library: ${String(err)}`, variant: "critical" });
        } finally {
            setWeLoading(false);
        }
    }, [s.weCustomPath, s.weMonitor]);

    React.useEffect(() => {
        if (activeTab === "we" && !weScannedOnce && !weLoading && Native?.listWallpaperEngineLibrary) {
            void loadWeLibrary(true);
        }
    }, [activeTab, weScannedOnce, weLoading, loadWeLibrary]);

    const handleVideoFile = async (file?: File | null) => {
        if (!file) return;
        if (!file.type.startsWith("video/") && !/\.(mp4|webm|mov|ogg)$/i.test(file.name)) {
            showToast({ text: "Please choose a valid video file (.mp4, .webm, .mov)", variant: "critical" });
            return;
        }
        try {
            await saveLocalVideo(file);
        } catch (err) {
            showToast({ text: `Could not save local video: ${String(err)}`, variant: "critical" });
        }
    };

    const onFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        await handleVideoFile(file);
    };

    const onImportPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
            await importUrlPresets(file);
        } catch (err) {
            showToast({ text: `Import failed: ${String(err)}`, variant: "critical" });
        }
    };

    const onDrop = async (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        await handleVideoFile(file);
    };

    const sourceLabel = snap.weOverride
        ? `WE (${snap.weOverride.weType}): ${snap.weOverride.title}`
        : snap.localMeta
            ? `Local: ${snap.localMeta.name} (${formatBytes(snap.localMeta.size)})`
            : previewSrc
                ? `URL: ${previewSrc}`
                : "No video source set";

    const fpsTag = snap.liveFps !== null && snap.status === "playing" ? ` | ${snap.liveFps} FPS` : "";
    const telemetryLabel = snap.resolution
        ? `${snap.resolution}${fpsTag} | ${s.playbackRate}x`
        : `${s.playbackRate}x${fpsTag}`;

    const schema = snap.weOverride?.importedSettings?.propertiesSchema || [];
    const propOverrides = snap.activePropOverrides || {};
    const hasPropOverrides = Object.keys(propOverrides).length > 0;
    const folderKey = snap.weOverride?.folderPath?.toLowerCase() || "";
    const { mergedPropValues, visibleProps, interactivePropsCount } = React.useMemo(() => {
        const merged: Record<string, unknown> = {
            ...(snap.weOverride?.importedSettings?.rawProperties || {}),
            ...propOverrides
        };
        const visible = schema.filter(p => weEvalCondition(p.condition, merged));
        const interactiveCount = visible.filter(p => p.type !== "text").length;
        return { mergedPropValues: merged, visibleProps: visible, interactivePropsCount: interactiveCount };
    }, [schema, snap.weOverride?.importedSettings?.rawProperties, propOverrides]);

    const { filteredWeItems, weVideoCount, weAnimCount } = React.useMemo(() => {
        const q = weSearch.trim().toLowerCase();
        const filtered: WallpaperEngineItem[] = [];
        let videoCount = 0;
        let animCount = 0;
        for (const item of weItems) {
            const isNative60 = item.weType === "video" || item.hasEmbeddedMp4 || item.mediaKind === "web" || Boolean(item.sceneLiveUrl);
            const isAnyAnimated = isNative60 || item.hasAnimatedPreview;
            if (isNative60) videoCount++;
            if (isAnyAnimated) animCount++;
            if (weFilter === "video" && !isNative60) continue;
            if (weFilter === "animated" && !isAnyAnimated) continue;
            if (q && !item.title.toLowerCase().includes(q) && !item.id.includes(q)) continue;
            filtered.push(item);
        }
        return { filteredWeItems: filtered, weVideoCount: videoCount, weAnimCount: animCount };
    }, [weItems, weFilter, weSearch]);

    const lookHints: Record<string, string> = {
        crystal: "Sharp glass",
        frosted: "Soft blur",
        ambient: "0.6x calm",
        night: "Low glare"
    };

    const modalThemeClass = getTheme() !== Theme.Light ? "dark" : "light";

    return (
        <div ref={panelRef} className="vc-vw-panel">
            {modalLinksEl && ReactDOM.createPortal(
                <>
                    <Tooltip text="Website">
                        {props => (
                            <MaskedLink
                                {...props}
                                href={REPO_URL}
                                className={`vc-settings-modal-link-button ${modalThemeClass}`}
                            >
                                <WebsiteIcon aria-hidden className="vc-settings-modal-link-icon" />
                            </MaskedLink>
                        )}
                    </Tooltip>
                    <Tooltip text="Source Code">
                        {props => (
                            <MaskedLink
                                {...props}
                                href={PLUGIN_SOURCE_URL}
                                className={`vc-settings-modal-link-button ${modalThemeClass}`}
                            >
                                <GithubIcon aria-hidden className="vc-settings-modal-link-icon" />
                            </MaskedLink>
                        )}
                    </Tooltip>
                </>,
                modalLinksEl
            )}
            <div className="vc-vw-header">
                <div className="vc-vw-header-copy">
                    <Heading tag="h5">VideoWallpaper Control Deck</Heading>
                    <span className="vc-vw-subcopy">
                        Live Wallpaper Engine scenes, local HD video &amp; optical glass filters.
                    </span>
                </div>
                <span className="vc-vw-badge" data-state={snap.status}>
                    <span className="vc-vw-badge-dot" />
                    {snap.detail}
                    {fpsTag}
                </span>
            </div>

            <div
                className="vc-vw-preview-box"
                data-dragging={isDragging}
                onDragOver={e => {
                    e.preventDefault();
                    if (!isDragging) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={e => void onDrop(e)}
            >
                {previewSrc && previewKind === "video" && (
                    <video
                        ref={previewVideoRef}
                        className="vc-vw-preview-video"
                        src={previewSrc}
                        muted
                        loop
                        autoPlay
                        playsInline
                        style={{
                            objectFit: s.fitMode as FitMode,
                            objectPosition: s.objectPosition as FocalPosition,
                            opacity: s.videoOpacity,
                            filter: buildFilterCss(),
                            transform: buildTransformCss()
                        }}
                    />
                )}
                {previewSrc && previewKind === "web" && (
                    snap.weOverride?.previewUrl ? (
                        <img
                            className="vc-vw-preview-video"
                            src={snap.weOverride.previewUrl}
                            alt=""
                            style={{
                                objectFit: s.fitMode as FitMode,
                                objectPosition: s.objectPosition as FocalPosition,
                                opacity: s.videoOpacity,
                                filter: buildFilterCss(),
                                transform: buildTransformCss()
                            }}
                        />
                    ) : (
                        <iframe
                            className="vc-vw-preview-video"
                            src={previewSrc}
                            sandbox="allow-scripts allow-same-origin"
                            style={{
                                border: 0,
                                opacity: s.videoOpacity,
                                filter: buildFilterCss(),
                                transform: buildTransformCss()
                            }}
                        />
                    )
                )}
                {previewSrc && previewKind === "image" && (
                    <>
                        {s.fitMode === "contain" && (
                            <img className="vc-vw-preview-bg" src={previewSrc} alt="" />
                        )}
                        <img
                            className="vc-vw-preview-video"
                            src={previewSrc}
                            alt=""
                            style={{
                                objectFit: s.fitMode as FitMode,
                                objectPosition: s.objectPosition as FocalPosition,
                                opacity: s.videoOpacity,
                                filter: buildFilterCss(),
                                transform: buildTransformCss()
                            }}
                        />
                    </>
                )}
                <div className="vc-vw-preview-scrim" style={{ background: buildScrimStyle() }} />
                {isDragging && <div className="vc-vw-preview-drop-hint">Drop video file here (.mp4 / .webm / .mov)</div>}
                <div className="vc-vw-preview-meta">
                    <span className="vc-vw-chip" title={sourceLabel}>{sourceLabel}</span>
                    <span className="vc-vw-chip">{telemetryLabel}</span>
                </div>
            </div>

            {snap.errorMessage && (
                <Notice variant="danger">{snap.errorMessage}</Notice>
            )}

            <div className="vc-vw-toolbar-row">
                <input
                    ref={fileInputRef}
                    className="vc-vw-hidden-input"
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/ogg"
                    onChange={e => void onFilePicked(e)}
                />
                <input
                    ref={importInputRef}
                    className="vc-vw-hidden-input"
                    type="file"
                    accept="application/json,.json"
                    onChange={e => void onImportPicked(e)}
                />
                <div className="vc-vw-actions">
                    <Button variant="primary" size="xs" onClick={() => fileInputRef.current?.click()}>
                        Local Video...
                    </Button>
                    {snap.localMeta && (
                        <Button variant="dangerSecondary" size="xs" onClick={() => void clearLocalVideo()}>
                            Clear Local
                        </Button>
                    )}
                    <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                            settings.store.paused = !settings.store.paused;
                            apply();
                        }}
                    >
                        {s.paused ? "Resume" : "Pause"}
                    </Button>
                    <Button variant="secondary" size="xs" onClick={resetVisualFilters}>
                        Reset Filters
                    </Button>
                </div>

                <div className="vc-vw-segmented">
                    {(["cover", "contain", "fill"] as const).map(mode => (
                        <button
                            key={mode}
                            type="button"
                            className="vc-vw-seg-btn"
                            data-active={s.fitMode === mode}
                            onClick={() => {
                                settings.store.fitMode = mode;
                                handleVisualSettingChange();
                            }}
                        >
                            {mode === "cover" ? "Cover" : mode === "contain" ? "Contain" : "Stretch"}
                        </button>
                    ))}
                </div>
            </div>

            <div className="vc-vw-tabs" role="tablist">
                <button
                    type="button"
                    role="tab"
                    className="vc-vw-tab"
                    data-active={activeTab === "we"}
                    aria-selected={activeTab === "we"}
                    onClick={() => setActiveTab("we")}
                >
                    <span>Wallpaper Engine</span>
                    {weItems.length > 0 && <span className="vc-vw-tab-count">{weItems.length}</span>}
                </button>
                <button
                    type="button"
                    role="tab"
                    className="vc-vw-tab"
                    data-active={activeTab === "props"}
                    aria-selected={activeTab === "props"}
                    onClick={() => setActiveTab("props")}
                >
                    <span>Properties</span>
                    {interactivePropsCount > 0 && <span className="vc-vw-tab-count">{interactivePropsCount}</span>}
                </button>
                <button
                    type="button"
                    role="tab"
                    className="vc-vw-tab"
                    data-active={activeTab === "looks"}
                    aria-selected={activeTab === "looks"}
                    onClick={() => setActiveTab("looks")}
                >
                    <span>Looks &amp; Library</span>
                    {snap.library.length > 0 && <span className="vc-vw-tab-count">{snap.library.length}</span>}
                </button>
            </div>

            {activeTab === "we" && (
                <div className="vc-vw-surface">
                    <div className="vc-vw-we-head">
                        <div className="vc-vw-we-status">
                            <span className="vc-vw-we-title">
                                {snap.activeAccentColor && (
                                    <span className="vc-vw-accent-dot" style={{ background: snap.activeAccentColor }} title={`Accent: ${snap.activeAccentColor}`} />
                                )}
                                {snap.weStatus.found
                                    ? `${snap.weStatus.activeTitle} [${snap.weStatus.activeType.toUpperCase()}]`
                                    : "Wallpaper Engine Sync"}
                                {snap.weStatus.found ? ` - ${snap.weStatus.monitor}` : ""}
                            </span>
                            <span className="vc-vw-we-sub">
                                {snap.weStatus.found
                                    ? "Pick any wallpaper below or sync active monitor automatically"
                                    : Native?.getActiveWallpaperEngine
                                        ? snap.weStatus.error || "Click Sync Active to detect Wallpaper Engine"
                                        : "Native helper requires Equicord Desktop"}
                            </span>
                        </div>
                        <div className="vc-vw-we-controls">
                            <Button variant="primary" size="xs" onClick={() => void syncFromWallpaperEngine({ silent: false, forceRefresh: true })}>
                                Sync Active
                            </Button>
                            <Button variant="secondary" size="xs" onClick={() => void rotateNextWeWallpaper(false)}>
                                Next
                            </Button>
                            <Button
                                variant={s.weAutoSync ? "positive" : "secondary"}
                                size="xs"
                                onClick={() => {
                                    const next = !s.weAutoSync;
                                    settings.store.weAutoSync = next;
                                    syncWeAutoWatcher();
                                    if (next) void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                                    else showToast({ text: "Wallpaper Engine Auto-Sync turned off", variant: "default" });
                                }}
                            >
                                {s.weAutoSync ? "Auto-Sync: ON" : "Auto-Sync: OFF"}
                            </Button>
                            <Button
                                variant={snap.audioSyncRunning ? "positive" : "secondary"}
                                size="xs"
                                title={snap.audioSyncAvailable
                                    ? "Real-time Windows WASAPI audio loopback spectrum (Rust sidecar)"
                                    : "Rust WASAPI audio sidecar not found (using simulated spectrum fallback)"}
                                onClick={() => {
                                    const next = !s.weAudioSync;
                                    settings.store.weAudioSync = next;
                                    void syncAudioSidecarState(true);
                                    showToast({
                                        text: next ? "Enabled live Windows WASAPI audio sync" : "Switched to simulated audio fallback",
                                        variant: "default"
                                    });
                                }}
                            >
                                {snap.audioSyncRunning ? "WASAPI Audio: ON" : (s.weAudioSync && !snap.audioSyncAvailable ? "Audio: Fallback" : "WASAPI Audio: OFF")}
                            </Button>
                            {snap.weOverride && (
                                <Button variant="dangerSecondary" size="xs" onClick={() => void clearWeOverride(false)}>
                                    Exit WE
                                </Button>
                            )}
                        </div>
                    </div>

                    <div className="vc-vw-we-toolbar">
                        <div className="vc-vw-segmented">
                            {([
                                ["webgl", "Live WebGL"],
                                ["living", "Living 4K"],
                                ["animated", "GIF"],
                                ["static", "Still"]
                            ] as const).map(([modeVal, label]) => (
                                <button
                                    key={modeVal}
                                    type="button"
                                    className="vc-vw-seg-btn"
                                    data-active={(s.weSceneMode || "webgl") === modeVal}
                                    onClick={() => {
                                        if ((s.weSceneMode || "webgl") === modeVal) return;
                                        settings.store.weSceneMode = modeVal;
                                        if (activeWeOverride) void reapplyCurrentWeWallpaper(false);
                                    }}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        {snap.weStatus.monitors.length > 1 && snap.weStatus.monitors.map(mon => (
                            <Button
                                key={mon}
                                variant={(s.weMonitor === mon || (s.weMonitor === "auto" && snap.weStatus.monitor === mon)) ? "primary" : "secondary"}
                                size="xs"
                                onClick={() => {
                                    settings.store.weMonitor = mon;
                                    void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                                }}
                            >
                                {mon}
                            </Button>
                        ))}
                    </div>

                    <div className="vc-vw-we-toolbar">
                        <input
                            className="vc-vw-name-input"
                            type="text"
                            placeholder="Search Wallpaper Engine library..."
                            value={weSearch}
                            onChange={e => setWeSearch(e.target.value)}
                        />
                        <Button variant={weFilter === "all" ? "primary" : "secondary"} size="xs" onClick={() => setWeFilter("all")}>
                            All ({weItems.length})
                        </Button>
                        <Button variant={weFilter === "animated" ? "primary" : "secondary"} size="xs" onClick={() => setWeFilter("animated")}>
                            Animated ({weAnimCount})
                        </Button>
                        <Button variant={weFilter === "video" ? "primary" : "secondary"} size="xs" onClick={() => setWeFilter("video")}>
                            WebGL/Video ({weVideoCount})
                        </Button>
                        <Button variant="secondary" size="xs" onClick={() => void loadWeLibrary(false)}>
                            {weLoading ? "..." : "Refresh"}
                        </Button>
                    </div>

                    {weItems.length > 0 ? (
                        <div className="vc-vw-we-grid vc-vw-scroll">
                            {filteredWeItems.map(item => {
                                const badgeText = item.weType === "video"
                                    ? "VIDEO"
                                    : item.weType === "web"
                                        ? "WEB LIVE"
                                        : item.hasEmbeddedMp4
                                            ? "SCENE MP4"
                                            : item.sceneLiveUrl
                                                ? "WEBGL"
                                                : item.hasAnimatedPreview
                                                    ? "GIF"
                                                    : "SCENE";
                                const badgeKind = (item.weType === "video" || item.hasEmbeddedMp4)
                                    ? "video"
                                    : (item.weType === "web" || item.sceneLiveUrl)
                                        ? "web"
                                        : item.hasAnimatedPreview
                                            ? "gif"
                                            : "image";
                                const warmUrl = item.weType === "video"
                                    ? item.streamUrl
                                    : item.hasEmbeddedMp4
                                        ? item.sceneFullUrl
                                        : "";
                                return (
                                    <button
                                        key={item.folderPath}
                                        type="button"
                                        className="vc-vw-we-card"
                                        data-selected={snap.weOverride?.folderPath?.toLowerCase() === item.folderPath.toLowerCase()}
                                        onMouseEnter={() => { if (warmUrl) scheduleWarmVideo(warmUrl, 120); }}
                                        onPointerDown={() => { if (warmUrl) scheduleWarmVideo(warmUrl, 0); }}
                                        onClick={() => void applyWallpaperEngineItem(item, false)}
                                    >
                                        <div className="vc-vw-we-thumb-wrap">
                                            {(item.previewUrl || item.sceneFullUrl) && (
                                                <img className="vc-vw-we-thumb" src={item.previewUrl || item.sceneFullUrl} alt="" loading="lazy" />
                                            )}
                                            <span className="vc-vw-we-kind" data-kind={badgeKind}>{badgeText}</span>
                                        </div>
                                        <div className="vc-vw-we-card-meta">
                                            <span className="vc-vw-lib-name" title={item.title}>{item.title}</span>
                                            <span className="vc-vw-lib-sub">
                                                {item.isActive ? "Active - " : ""}
                                                {formatBytes(item.fileSize)}
                                            </span>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="vc-vw-empty-box">
                            <span>{weLoading ? "Scanning Wallpaper Engine folders..." : "No wallpapers loaded yet."}</span>
                            {!weLoading && (
                                <Button variant="secondary" size="xs" onClick={() => void loadWeLibrary(false)}>
                                    Scan Wallpaper Engine Library
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {activeTab === "props" && (
                <div className="vc-vw-surface">
                    {snap.weOverride && visibleProps.length > 0 ? (
                        <>
                            <div className="vc-vw-we-head">
                                <div className="vc-vw-we-status">
                                    <span className="vc-vw-we-title">
                                        {snap.activeAccentColor && (
                                            <span className="vc-vw-accent-dot" style={{ background: snap.activeAccentColor }} title={`Scheme Color: ${snap.activeAccentColor}`} />
                                        )}
                                        {snap.weOverride.title}
                                    </span>
                                    <span className="vc-vw-we-sub">
                                        {interactivePropsCount} native Wallpaper Engine properties (changes apply live)
                                    </span>
                                </div>
                                {hasPropOverrides && (
                                    <Button variant="secondary" size="xs" onClick={() => void resetWePropertyOverrides()}>
                                        Reset WE Props
                                    </Button>
                                )}
                            </div>

                            <div className="vc-vw-props-grid vc-vw-scroll">
                                {visibleProps.map(prop => {
                                    if (prop.type === "text") {
                                        return (
                                            <div key={`${folderKey}:sec:${prop.key}`} className="vc-vw-prop-section">
                                                {prop.label}
                                            </div>
                                        );
                                    }

                                    const curVal = prop.key in propOverrides ? propOverrides[prop.key] : prop.value;

                                    if (prop.type === "bool") {
                                        const checked = Boolean(curVal);
                                        return (
                                            <label key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row">
                                                <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                                                <button
                                                    type="button"
                                                    className="vc-vw-prop-switch"
                                                    data-checked={checked}
                                                    aria-pressed={checked}
                                                    aria-label={prop.label}
                                                    onClick={() => updateWePropertyValue(prop.key, !checked)}
                                                />
                                            </label>
                                        );
                                    }

                                    if (prop.type === "slider") {
                                        const num = Number.isFinite(Number(curVal)) ? Number(curVal) : 0;
                                        const min = prop.min ?? 0;
                                        const max = prop.max ?? Math.max(100, num);
                                        const step = prop.step && prop.step > 0 ? prop.step : 0.01;
                                        const decimals = step < 1 ? (prop.precision ?? 2) : 0;
                                        return (
                                            <div key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row vc-vw-prop-row-col">
                                                <div className="vc-vw-prop-head">
                                                    <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                                                    <span className="vc-vw-prop-val">{num.toFixed(decimals)}</span>
                                                </div>
                                                <input
                                                    className="vc-vw-prop-range"
                                                    type="range"
                                                    min={min}
                                                    max={max}
                                                    step={step}
                                                    value={num}
                                                    onChange={e => updateWePropertyValue(prop.key, Number(e.target.value))}
                                                />
                                            </div>
                                        );
                                    }

                                    if (prop.type === "color") {
                                        const hex = rgbTripletToHex(curVal);
                                        return (
                                            <label key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row">
                                                <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                                                <span className="vc-vw-prop-color-wrap">
                                                    <span className="vc-vw-prop-val">{hex.toUpperCase()}</span>
                                                    <input
                                                        className="vc-vw-prop-color"
                                                        type="color"
                                                        value={hex}
                                                        onChange={e => updateWePropertyValue(prop.key, hexToRgbTriplet(e.target.value))}
                                                    />
                                                </span>
                                            </label>
                                        );
                                    }

                                    if (prop.type === "combo" && prop.options && prop.options.length > 0) {
                                        const visOpts = prop.options.filter(opt => weEvalCondition(opt.condition, mergedPropValues));
                                        const activeOpts = visOpts.length > 0 ? visOpts : prop.options;
                                        const selectedIdx = Math.max(0, activeOpts.findIndex(opt => opt.value === curVal || String(opt.value) === String(curVal)));
                                        return (
                                            <label key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row vc-vw-prop-row-col">
                                                <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                                                <select
                                                    className="vc-vw-prop-select"
                                                    value={String(selectedIdx)}
                                                    onChange={e => {
                                                        const opt = activeOpts[Number(e.target.value)];
                                                        if (opt) updateWePropertyValue(prop.key, opt.value);
                                                    }}
                                                >
                                                    {activeOpts.map((opt, idx) => (
                                                        <option key={`${idx}:${opt.label}`} value={String(idx)}>
                                                            {opt.label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                        );
                                    }

                                    return (
                                        <label key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row vc-vw-prop-row-col">
                                            <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                                            <input
                                                className="vc-vw-prop-input"
                                                type="text"
                                                value={String(curVal ?? "")}
                                                onChange={e => updateWePropertyValue(prop.key, e.target.value)}
                                            />
                                        </label>
                                    );
                                })}
                            </div>
                        </>
                    ) : (
                        <div className="vc-vw-empty-box">
                            <span>
                                {snap.weOverride
                                    ? `"${snap.weOverride.title}" has no configurable Wallpaper Engine properties.`
                                    : "Sync a Wallpaper Engine wallpaper to customize its native properties here."}
                            </span>
                            {!snap.weOverride && (
                                <Button variant="primary" size="xs" onClick={() => void syncFromWallpaperEngine({ silent: false, forceRefresh: true })}>
                                    Sync Active Wallpaper
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {activeTab === "looks" && (
                <div className="vc-vw-surface">
                    <div className="vc-vw-section-label">Look Presets for Liquid Glass+</div>
                    <div className="vc-vw-looks-grid">
                        {LOOK_PRESETS.map(preset => (
                            <button
                                key={preset.id}
                                type="button"
                                className="vc-vw-look-btn"
                                onClick={() => {
                                    applyFilterValues(preset.filters);
                                    handleVisualSettingChange();
                                    showToast({ text: `Applied look: ${preset.label}`, variant: "success" });
                                }}
                            >
                                <span className="vc-vw-look-title">{preset.label}</span>
                                <span className="vc-vw-look-hint">{lookHints[preset.id] || "Preset"}</span>
                            </button>
                        ))}
                    </div>

                    <div className="vc-vw-perf-bar">
                        <div className="vc-vw-perf-group">
                            <span className="vc-vw-perf-label">WebGL FPS</span>
                            <div className="vc-vw-segmented">
                                {([60, 30, 15] as const).map(fpsVal => (
                                    <button
                                        key={fpsVal}
                                        type="button"
                                        className="vc-vw-seg-btn"
                                        data-active={(Number(s.webglFps) || 60) === fpsVal}
                                        onClick={() => {
                                            settings.store.webglFps = fpsVal;
                                            syncSceneFrameState();
                                        }}
                                    >
                                        {fpsVal}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="vc-vw-perf-group">
                            <span className="vc-vw-perf-label">Render Scale</span>
                            <div className="vc-vw-segmented">
                                {([
                                    [0, "Auto"],
                                    [1, "1.0x"],
                                    [0.75, "0.75x"]
                                ] as const).map(([dprVal, lbl]) => (
                                    <button
                                        key={lbl}
                                        type="button"
                                        className="vc-vw-seg-btn"
                                        data-active={(Number(s.webglRenderScale) || 0) === dprVal}
                                        onClick={() => {
                                            settings.store.webglRenderScale = dprVal;
                                            syncSceneFrameState();
                                        }}
                                    >
                                        {lbl}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="vc-vw-section-header">
                        <span className="vc-vw-section-label">Saved Presets ({snap.library.length})</span>
                        <div className="vc-vw-actions">
                            <Button variant="secondary" size="xs" onClick={exportUrlPresets}>Export JSON</Button>
                            <Button variant="secondary" size="xs" onClick={() => importInputRef.current?.click()}>Import JSON</Button>
                        </div>
                    </div>

                    <div className="vc-vw-save-row">
                        <input
                            className="vc-vw-name-input"
                            type="text"
                            placeholder="Preset name (leave blank to auto-name)..."
                            value={presetName}
                            onChange={e => setPresetName(e.target.value)}
                        />
                        <Button
                            variant="primary"
                            size="xs"
                            onClick={() => {
                                void saveCurrentToLibrary(presetName).then(() => setPresetName(""));
                            }}
                        >
                            Save Current
                        </Button>
                    </div>

                    {snap.library.length > 0 && (
                        <div className="vc-vw-library">
                            {snap.library.map(item => (
                                <div
                                    key={item.id}
                                    className="vc-vw-lib-item"
                                    data-active={snap.activePresetId === item.id}
                                    onClick={() => void activateLibraryPreset(item)}
                                >
                                    <div className="vc-vw-lib-info">
                                        <span className="vc-vw-lib-name">{item.name}</span>
                                        <span className="vc-vw-lib-sub">
                                            {item.kind === "local" ? `Local - ${formatBytes(item.fileSize || 0)}` : "Remote URL"}
                                        </span>
                                    </div>
                                    <button
                                        className="vc-vw-lib-del"
                                        type="button"
                                        aria-label={`Delete ${item.name}`}
                                        onClick={e => {
                                            e.stopPropagation();
                                            void deleteLibraryPreset(item.id);
                                        }}
                                    >
                                        x
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            <div className="vc-vw-footer">
                <span className="vc-vw-footer-meta">
                    VideoWallpaper + Liquid Glass+ | {gpuAdapterSummary || "WebWallGL Engine (MIT)"}{isSoftwareWebGl ? " [Software GPU]" : ""}
                </span>
            </div>
        </div>
    );
}

const settings = definePluginSettings({
    videoUrl: {
        type: OptionType.STRING,
        description: "Direct URL to the looping video file (mp4/webm) for Dark mode and fallback",
        default: DEFAULT_VIDEO_URL,
        onChange: () => {
            activePresetId = null;
            void clearWeOverride(true);
            apply();
        }
    },
    lightVideoUrl: {
        type: OptionType.STRING,
        description: "Optional separate video URL when Discord is in Light theme (leave empty to reuse main video)",
        default: "",
        onChange: () => {
            activePresetId = null;
            void clearWeOverride(true);
            apply();
        }
    },
    brightness: {
        type: OptionType.SLIDER,
        description: "Video brightness (lower values improve text legibility over glass)",
        markers: [0.25, 0.4, 0.55, 0.7, 0.85, 1.0, 1.15],
        default: 0.7,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    contrast: {
        type: OptionType.SLIDER,
        description: "Video contrast",
        markers: [0.75, 0.9, 1.0, 1.1, 1.25, 1.4],
        default: 1.0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    saturate: {
        type: OptionType.SLIDER,
        description: "Video color saturation (0 = monochrome, 1.05 = natural vivid)",
        markers: [0, 0.5, 0.85, 1.05, 1.3, 1.6],
        default: 1.05,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    hueRotate: {
        type: OptionType.SLIDER,
        description: "Hue shift (0 to 360 deg) to harmonize with your accent color",
        markers: [0, 60, 120, 180, 240, 300, 360],
        default: 0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    blur: {
        type: OptionType.SLIDER,
        description: "Pre-blur on the video (px) for a softer ambient backdrop",
        markers: [0, 2, 4, 8, 12, 16, 20],
        default: 0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    videoOpacity: {
        type: OptionType.SLIDER,
        description: "Video layer opacity (lower values blend the static wallpaper underneath)",
        markers: [0.2, 0.4, 0.6, 0.8, 1.0],
        default: 1.0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    tintOpacity: {
        type: OptionType.SLIDER,
        description: "Adaptive dark/light scrim over the video for extra readability",
        markers: [0, 0.1, 0.2, 0.35, 0.5, 0.6],
        default: 0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    vignette: {
        type: OptionType.SLIDER,
        description: "Subtle radial vignette around screen edges so sidebars and dock pop",
        markers: [0, 0.12, 0.24, 0.36, 0.5, 0.65],
        default: 0.18,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    playbackRate: {
        type: OptionType.SLIDER,
        description: "Playback speed (0.5x to 0.8x creates a calm ambient slow-motion loop)",
        markers: [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0],
        default: 1.0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    wallpaperVolume: {
        type: OptionType.SLIDER,
        description: "Background wallpaper audio volume (0 = muted default)",
        markers: [0, 0.15, 0.35, 0.6, 1.0],
        default: 0,
        stickToMarkers: false,
        onChange: updatePlaybackState
    },
    scale: {
        type: OptionType.SLIDER,
        description: "Zoom / overscan crop (useful for hiding black bars or corner watermarks)",
        markers: [1.0, 1.05, 1.1, 1.15, 1.25],
        default: 1.0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    mirror: {
        type: OptionType.BOOLEAN,
        description: "Mirror video horizontally (useful to position focal subjects away from sidebars)",
        default: false,
        onChange: handleVisualSettingChange
    },
    fitMode: {
        type: OptionType.SELECT,
        description: "How the video fills the Discord window",
        options: [
            { label: "Cover - Full Screen (Recommended)", value: "cover", default: true },
            { label: "Contain - Fit Inside (Ambient Glow)", value: "contain" },
            { label: "Stretch - Fill Exact Bounds", value: "fill" }
        ],
        onChange: handleVisualSettingChange
    },
    objectPosition: {
        type: OptionType.SELECT,
        description: "Focal alignment when cropping with Cover fit mode",
        options: [
            { label: "Center", value: "center", default: true },
            { label: "Top", value: "top" },
            { label: "Bottom", value: "bottom" },
            { label: "Left", value: "left" },
            { label: "Right", value: "right" }
        ],
        onChange: handleVisualSettingChange
    },
    fadeTransition: {
        type: OptionType.BOOLEAN,
        description: "Smoothly fade in the video over the static wallpaper once buffered",
        default: true,
        onChange: apply
    },
    pauseWhenUnfocused: {
        type: OptionType.BOOLEAN,
        description: "Automatically pause video playback when Discord is unfocused or minimized",
        default: true,
        onChange: updatePlaybackState
    },
    pauseDuringFullscreen: {
        type: OptionType.BOOLEAN,
        description: "Automatically pause background video when watching a fullscreen stream or video",
        default: true,
        onChange: updatePlaybackState
    },
    pauseDuringStreamerMode: {
        type: OptionType.BOOLEAN,
        description: "Automatically pause background wallpaper when Discord Streamer Mode is active",
        default: false,
        onChange: updatePlaybackState
    },
    respectReducedMotion: {
        type: OptionType.BOOLEAN,
        description: "Pause video playback when Discord or OS Reduce Motion is enabled",
        default: true,
        onChange: updatePlaybackState
    },
    paused: {
        type: OptionType.BOOLEAN,
        description: "Manually pause the video wallpaper",
        default: false,
        onChange: updatePlaybackState
    },
    weAutoSync: {
        type: OptionType.BOOLEAN,
        description: "Auto-sync wallpaper whenever your active Wallpaper Engine wallpaper changes",
        default: false,
        onChange: () => {
            syncWeAutoWatcher();
            if (settings.store.weAutoSync) {
                void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
            }
        }
    },
    weAllowScenePreview: {
        type: OptionType.BOOLEAN,
        description: "Allow syncing Scene / Web Wallpaper Engine wallpapers (real-time WebGL engine or preview fallback)",
        default: true
    },
    weSceneMode: {
        type: OptionType.SELECT,
        description: "How Shader / Interactive Scene wallpapers are rendered inside Discord",
        options: [
            { label: "Live WebGL - Interactive Shaders & Motion (Recommended)", value: "webgl", default: true },
            { label: "Living 4K - Low-CPU Embedded MP4 / Artwork Motion", value: "living" },
            { label: "Animated Loop - preview.gif Animation", value: "animated" },
            { label: "Static 4K - Full-Res Artwork Only", value: "static" }
        ],
        onChange: () => {
            if (activeWeOverride) void reapplyCurrentWeWallpaper(true);
        }
    },
    webglFps: {
        type: OptionType.SELECT,
        description: "Frame rate limit for Live WebGL & Web wallpapers (lower FPS reduces GPU load)",
        options: [
            { label: "60 FPS (Smooth)", value: 60, default: true },
            { label: "30 FPS (Balanced GPU)", value: 30 },
            { label: "15 FPS (Power Saver)", value: 15 }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglRenderScale: {
        type: OptionType.SELECT,
        description: "Internal rendering scale (DPR) for Live WebGL Scene wallpapers",
        options: [
            { label: "Auto (Display DPR)", value: 0, default: true },
            { label: "1.0x (Standard HD)", value: 1 },
            { label: "0.75x (Eco Performance)", value: 0.75 },
            { label: "1.5x (Sharp HiDPI)", value: 1.5 },
            { label: "2.0x (Ultra Crisp)", value: 2 }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglVideoTexScale: {
        type: OptionType.SELECT,
        description: "Resolution scale for embedded video textures inside WebGL Scene wallpapers",
        options: [
            { label: "Auto (Adaptive)", value: 0, default: true },
            { label: "1.0x (Original Quality)", value: 1 },
            { label: "0.75x (Balanced VRAM)", value: 0.75 },
            { label: "0.5x (Half Resolution Eco)", value: 0.5 }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglParticles: {
        type: OptionType.SELECT,
        description: "Particle density for Live WebGL Scene wallpapers (snow, embers, bokeh)",
        options: [
            { label: "High (Original)", value: "high", default: true },
            { label: "Medium", value: "medium" },
            { label: "Low", value: "low" },
            { label: "Off", value: "off" }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglPostProcessing: {
        type: OptionType.SELECT,
        description: "Bloom & post-processing shader quality for Live WebGL Scene wallpapers",
        options: [
            { label: "High (Full Effects)", value: "high", default: true },
            { label: "Medium", value: "medium" },
            { label: "Low", value: "low" },
            { label: "Off (Fastest)", value: "off" }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglAntiAliasing: {
        type: OptionType.SELECT,
        description: "Anti-aliasing mode for Live WebGL Scene wallpapers",
        options: [
            { label: "Off (Fastest)", value: "off", default: true },
            { label: "FXAA (Smooth Edges)", value: "fxaa" },
            { label: "MSAA 2x (Crisp Geometry)", value: "msaa2" }
        ],
        onChange: () => syncSceneFrameState()
    },
    weSyncAccentColor: {
        type: OptionType.BOOLEAN,
        description: "Sync Liquid Glass+ accent color (--dapple-accent) from each wallpaper's WE schemecolor",
        default: true,
        onChange: syncDynamicAccent
    },
    weAudioSync: {
        type: OptionType.BOOLEAN,
        description: "Capture real Windows desktop audio via Rust WASAPI loopback for audio-reactive scenes",
        default: true,
        onChange: () => {
            void syncAudioSidecarState(true);
        }
    },
    weMediaSync: {
        type: OptionType.BOOLEAN,
        description: "Forward Spotify / Discord Now Playing track, album cover, and playback state to WE wallpapers",
        default: true,
        onChange: () => pushCurrentMediaSnapshot(true)
    },
    weRotationMinutes: {
        type: OptionType.SELECT,
        description: "Automatically rotate across your Wallpaper Engine library on a timer",
        options: [
            { label: "Off (Manual)", value: 0, default: true },
            { label: "Every 15 Minutes", value: 15 },
            { label: "Every 30 Minutes", value: 30 },
            { label: "Every 1 Hour", value: 60 },
            { label: "Every 3 Hours", value: 180 }
        ],
        onChange: syncWeRotationTimer
    },
    weRotationShuffle: {
        type: OptionType.BOOLEAN,
        description: "Pick random non-repeating wallpapers when auto-rotating",
        default: true
    },
    parallaxDepth: {
        type: OptionType.SLIDER,
        description: "Subtle 3D mouse-driven depth parallax for background wallpapers (0 = off, best GPU performance)",
        markers: [0, 0.5, 1.0, 1.5, 2.5, 3.5],
        default: 0,
        stickToMarkers: false,
        onChange: () => {
            if (Number(settings.store.parallaxDepth) <= 0) kickParallaxLoop(0, 0);
            handleVisualSettingChange();
        }
    },
    cursorFx: {
        type: OptionType.SELECT,
        description: "Optical cursor feedback overlay over Discord",
        options: [
            { label: "Optical Click Ripple", value: "ripple", default: true },
            { label: "Luminous Comet Trail", value: "trail" },
            { label: "Ripple + Comet Trail", value: "both" },
            { label: "Off", value: "off" }
        ],
        onChange: () => {
            const m = settings.store.cursorFx;
            if (m !== "trail" && m !== "both") {
                fxTrailPoints.length = 0;
                fxBurstRings.length = 0;
                document.getElementById(FX_CANVAS_ID)?.remove();
            }
        }
    },
    liveUiGuard: {
        type: OptionType.BOOLEAN,
        description: "Auto-throttle WebGL scene FPS briefly during Discord main-thread stalls or fast scrolling",
        default: true
    },
    dominantAccentFallback: {
        type: OptionType.BOOLEAN,
        description: "Extract vibrant Liquid Glass accent color via Rust WASM from wallpaper frames when WE schemecolor is missing",
        default: true,
        onChange: syncDynamicAccent
    },
    glassMaterial: {
        type: OptionType.SELECT,
        description: "Apple Liquid Glass surface material: Regular (readability-first frosted lens) or Clear (high-transparency media glass)",
        options: [
            { label: "Regular - Balanced Frosted Lens (Recommended)", value: "regular", default: true },
            { label: "Clear - High-Transparency Media Glass", value: "clear" }
        ],
        onChange: syncGlassMaterialVars
    },
    enableSdfRefraction: {
        type: OptionType.BOOLEAN,
        description: "Enable Rust WASM SVG edge-refraction lenses on glass pills and menus (disabling greatly improves GPU performance)",
        default: false,
        onChange: () => {
            if (settings.store.enableSdfRefraction) {
                void ensureSdfSvgLenses();
            } else {
                sdfLensesInjected = false;
                document.getElementById(SDF_SVG_ID)?.remove();
                syncGlassMaterialVars();
            }
        }
    },
    enableClickRipple: {
        type: OptionType.BOOLEAN,
        description: "Show a tactile chromatic shockwave ripple on Discord UI & Control Deck clicks",
        default: true
    },
    weMonitor: {
        type: OptionType.STRING,
        description: "Target Wallpaper Engine monitor ID (leave as 'auto' or set e.g. Monitor0, Monitor1)",
        default: "auto"
    },
    weCustomPath: {
        type: OptionType.STRING,
        description: "Optional custom path to Wallpaper Engine folder or config.json (leave blank for Steam auto-detect)",
        default: ""
    }
});

function handleMediaStoreChange() {
    pushCurrentMediaSnapshot(false);
}

export default definePlugin({
    name: "VideoWallpaper",
    description: "Plays a looping remote, local, or Wallpaper Engine video/preview behind Discord with optical controls, library presets, and smart auto-pause",
    authors: [{ name: "talya1412", id: 935942283214344302n }],
    settings,
    settingsAboutComponent: VideoWallpaperControlDeck,
    commands: [
        {
            name: "wallpaper",
            description: "Inspect or control VideoWallpaper & Wallpaper Engine live playback",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [
                {
                    name: "action",
                    description: "Action to run (status, pause, resume, sync, webgl, living, animated, static)",
                    type: ApplicationCommandOptionType.STRING,
                    required: true,
                    choices: [
                        { label: "Status", name: "Status", value: "status" },
                        { label: "Pause", name: "Pause", value: "pause" },
                        { label: "Resume", name: "Resume", value: "resume" },
                        { label: "Sync Wallpaper Engine", name: "Sync Wallpaper Engine", value: "sync" },
                        { label: "Next Wallpaper", name: "Next Wallpaper", value: "next" },
                        { label: "Mode: Live WebGL", name: "Mode: Live WebGL", value: "webgl" },
                        { label: "Mode: Living 4K", name: "Mode: Living 4K", value: "living" },
                        { label: "Mode: GIF Loop", name: "Mode: GIF Loop", value: "animated" },
                        { label: "Mode: Still 4K", name: "Mode: Still 4K", value: "static" }
                    ]
                }
            ],
            execute(args, ctx) {
                const action = findOption<string>(args, "action", "status");
                if (action === "pause") {
                    settings.store.paused = true;
                    updatePlaybackState();
                    sendBotMessage(ctx.channel.id, { content: "VideoWallpaper paused." });
                    return;
                }
                if (action === "resume") {
                    settings.store.paused = false;
                    updatePlaybackState();
                    sendBotMessage(ctx.channel.id, { content: "VideoWallpaper resumed." });
                    return;
                }
                if (action === "sync") {
                    void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                    sendBotMessage(ctx.channel.id, { content: "Syncing active Wallpaper Engine wallpaper..." });
                    return;
                }
                if (action === "next") {
                    void rotateNextWeWallpaper(false);
                    sendBotMessage(ctx.channel.id, { content: "Switching to next Wallpaper Engine wallpaper..." });
                    return;
                }
                if (action === "webgl" || action === "living" || action === "animated" || action === "static") {
                    settings.store.weSceneMode = action;
                    if (activeWeOverride) void reapplyCurrentWeWallpaper(false);
                    sendBotMessage(ctx.channel.id, { content: `Switched Wallpaper Engine scene mode to \`${action}\`.` });
                    return;
                }
                const snap = getSnapshot();
                const title = snap.weOverride?.title || snap.localMeta?.name || "Custom Video URL";
                const fpsPart = snap.liveFps != null ? ` @ ${snap.liveFps} FPS` : "";
                const resPart = snap.resolution ? ` (${snap.resolution})` : "";
                const audioPart = snap.audioSyncRunning ? " | WASAPI Audio: ON" : "";
                sendBotMessage(ctx.channel.id, {
                    content: `**VideoWallpaper**: \`${title}\`${resPart}${fpsPart} - ${snap.detail}${audioPart}`
                });
            }
        }
    ],

    toolboxActions() {
        const { paused, pauseWhenUnfocused, weAutoSync } = settings.use(["paused", "pauseWhenUnfocused", "weAutoSync"]);
        const snap = getSnapshot();

        return (
            <>
                <Menu.MenuCheckboxItem
                    id="video-wallpaper-pause-toggle"
                    label="Pause Video Wallpaper"
                    checked={paused}
                    action={() => {
                        settings.store.paused = !paused;
                        updatePlaybackState();
                    }}
                />
                <Menu.MenuCheckboxItem
                    id="video-wallpaper-unfocus-toggle"
                    label="Auto-Pause When Unfocused"
                    checked={pauseWhenUnfocused}
                    action={() => {
                        settings.store.pauseWhenUnfocused = !pauseWhenUnfocused;
                        updatePlaybackState();
                    }}
                />
                <Menu.MenuCheckboxItem
                    id="video-wallpaper-we-autosync-toggle"
                    label="Auto-Sync Wallpaper Engine"
                    checked={weAutoSync}
                    action={() => {
                        const next = !weAutoSync;
                        settings.store.weAutoSync = next;
                        syncWeAutoWatcher();
                        if (next) void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                    }}
                />
                <Menu.MenuItem
                    id="video-wallpaper-we-sync-now"
                    label="Sync from Wallpaper Engine"
                    action={() => void syncFromWallpaperEngine({ silent: false, forceRefresh: true })}
                />
                <Menu.MenuItem
                    id="video-wallpaper-we-next"
                    label="Next Wallpaper Engine Scene"
                    action={() => void rotateNextWeWallpaper(false)}
                />
                {snap.library.length > 0 && (
                    <Menu.MenuItem id="video-wallpaper-presets" label="Saved Video Wallpapers">
                        {snap.library.map(item => (
                            <Menu.MenuRadioItem
                                key={item.id}
                                id={`vw-preset-${item.id}`}
                                group="vw-preset-group"
                                label={item.name}
                                checked={snap.activePresetId === item.id}
                                action={() => void activateLibraryPreset(item)}
                            />
                        ))}
                    </Menu.MenuItem>
                )}
            </>
        );
    },

    start() {
        isPluginRunning = true;
        reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        reducedMotionQuery.addEventListener("change", updatePlaybackState);

        WindowStore.addChangeListener(updatePlaybackState);
        ThemeStore.addChangeListener(apply);
        AccessibilityStore.addChangeListener(updatePlaybackState);
        StreamerModeStore?.addChangeListener?.(updatePlaybackState);
        SpotifyStore?.addChangeListener?.(handleMediaStoreChange);
        PresenceStore?.addChangeListener?.(handleMediaStoreChange);
        document.addEventListener("visibilitychange", handleVisibilityOrFocusSync);
        document.addEventListener("fullscreenchange", updatePlaybackState);
        document.addEventListener("focusin", handleFocusInForHandback, true);
        document.addEventListener("focusout", handleFocusOutForHandback, true);
        document.addEventListener("keydown", handleKeyUseForHandback, true);
        window.addEventListener("resize", handleWindowResize);
        window.addEventListener("message", handleWebFrameMessage);
        window.addEventListener("mousemove", handlePointerMoveForScene, { passive: true });
        window.addEventListener("mousedown", handlePointerDownForScene, { capture: true, passive: true });
        window.addEventListener("mouseup", handlePointerUpForScene, { capture: true, passive: true });
        window.addEventListener("wheel", handleWheelForScene, { capture: true, passive: true });
        document.addEventListener("mouseleave", handlePointerLeaveForScene);
        window.addEventListener("blur", handlePointerLeaveForScene);
        startLongTaskGuard();

        mediaSyncTimer = window.setInterval(() => {
            if (!isPluginRunning || currentActiveKind !== "web" || cachedPaused || !settings.store.weMediaSync) return;
            pushCurrentMediaSnapshot(false);
            if (!SpotifyStore?.getTrack?.()) {
                void refreshNativeSmtcCache();
            }
        }, 1800);

        occlusionTimer = window.setInterval(pollOverlayOcclusion, 1000);

        void Native?.warmVideoWallpaperRuntime?.(settings.store.weCustomPath);
        void loadStoredData();

        const init = () => {
            if (!isPluginRunning) return;
            cachedVw = window.innerWidth || 1;
            cachedVh = window.innerHeight || 1;
            window.setTimeout(() => {
                if (isPluginRunning) detectGpuAdapterOnce();
            }, 1400);
            syncGlassMaterialVars();
            if (settings.store.enableSdfRefraction) void ensureSdfSvgLenses();
            syncWeAutoWatcher();
            syncWeRotationTimer();
            void syncAudioSidecarState(true);
        };

        if (document.body) init();
        else document.addEventListener("DOMContentLoaded", init, { once: true });
    },

    stop: cleanup
});
