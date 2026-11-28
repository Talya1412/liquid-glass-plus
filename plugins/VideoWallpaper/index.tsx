/*
 * Equicord UserPlugin: VideoWallpaper
 * Copyright (c) 2026 Talya1412 & contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { Notice } from "@components/Notice";
import { Paragraph } from "@components/Paragraph";
import definePlugin, { OptionType, PluginNative } from "@utils/types";
import {
    AccessibilityStore,
    Menu,
    React,
    showToast,
    ThemeStore,
    WindowStore
} from "@webpack/common";

import type { WallpaperEngineItem } from "./native";

const Native = typeof VencordNative !== "undefined"
    ? (VencordNative?.pluginHelpers?.VideoWallpaper as PluginNative<typeof import("./native")> | undefined)
    : undefined;

const VIDEO_ID = "equicord-video-wallpaper";
const IMAGE_ID = "equicord-video-wallpaper-image";
const BACKDROP_ID = "equicord-video-wallpaper-backdrop";
const SCRIM_ID = "equicord-video-wallpaper-scrim";
const STYLE_ID = "equicord-video-wallpaper-style";
const LOCAL_VIDEO_KEY = "VideoWallpaper_localVideo";
const LIBRARY_KEY = "VideoWallpaper_library";
const WE_SYNC_KEY = "VideoWallpaper_weOverride";
const DEFAULT_VIDEO_URL = "https://v1.pinimg.com/videos/iht/expMp4/45/da/55/45da55b6bb1e2758e51fb1c9446d8a8e_720w.mp4";

type FitMode = "cover" | "contain" | "fill";
type FocalPosition = "center" | "top" | "bottom" | "left" | "right";
type PlaybackStatus = "playing" | "paused" | "loading" | "error";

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
    mediaKind: "video" | "image";
    mediaPath: string;
    fileSize: number;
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
    activeSource: string;
    activeMediaKind: "video" | "image";
    errorMessage: string | null;
    resolution: string | null;
    activePresetId: string | null;
    library: LibraryPreset[];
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
let currentActiveKind: "video" | "image" = "video";
let currentResolution: string | null = null;
let activePresetId: string | null = null;
let libraryPresets: LibraryPreset[] = [];
let activeWeOverride: StoredWeOverride | null = null;
let activeWeStreamUrl = "";
let weLastMtime = 0;
let weStatusInfo: WeStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "" };
let weWatchTimer: number | null = null;
let reducedMotionQuery: MediaQueryList | null = null;
let ambientTimer: number | null = null;
let isContainGapVisible = false;

const statusListeners = new Set<() => void>();

function notifyUi() {
    for (const cb of statusListeners) cb();
}

function getSnapshot(): StatusSnapshot {
    return {
        status: currentStatus,
        detail: currentDetail,
        localMeta,
        weOverride: activeWeOverride,
        weStatus: weStatusInfo,
        activeSource: currentActiveSource,
        activeMediaKind: currentActiveKind,
        errorMessage: currentError,
        resolution: currentResolution,
        activePresetId,
        library: libraryPresets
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

function resolveTargetMedia(): { url: string; kind: "video" | "image"; } {
    if (activeWeOverride && activeWeStreamUrl) {
        return { url: activeWeStreamUrl, kind: activeWeOverride.mediaKind };
    }
    if (localBlobUrl) return { url: localBlobUrl, kind: "video" };
    const lightUrl = settings.store.lightVideoUrl?.trim();
    if (isLightTheme() && lightUrl) return { url: lightUrl, kind: "video" };
    return { url: settings.store.videoUrl?.trim() || "", kind: "video" };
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
    const minBlurScale = blur > 0 && fitMode !== "contain" ? 1 + blur * 0.004 : 1;
    const effectiveScale = Math.max(scale, minBlurScale);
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
    const backdrop = document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null;
    if (!backdrop || currentError || settings.store.fitMode !== "contain") {
        return;
    }
    const ctx = backdrop.getContext("2d");
    if (!ctx) return;
    try {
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
    const backdrop = document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null;
    const useAmbient = Boolean(
        isPluginRunning
        && settings.store.fitMode === "contain"
        && isContainGapVisible
        && currentActiveSource
        && !currentError
    );

    if (backdrop) {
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
                    ambientTimer = window.setInterval(paintAmbientFrame, 450);
                }
            } else {
                ambientTimer = window.setInterval(paintAmbientFrame, 220);
            }
        }
    }
}

function buildBackdropFilterCss(): string {
    const { brightness, contrast, saturate, blur, hueRotate } = settings.store;
    const parts = [
        `brightness(${Math.max(0.35, brightness * 0.94).toFixed(3)})`,
        `contrast(${contrast})`,
        `saturate(${Math.min(1.85, saturate * 1.16).toFixed(3)})`
    ];
    if (hueRotate > 0) parts.push(`hue-rotate(${hueRotate}deg)`);
    parts.push(`blur(${Math.max(40, blur + 34)}px)`);
    return parts.join(" ");
}

function syncContainLayout(mediaEl: HTMLElement, intrinsicWidth: number, intrinsicHeight: number) {
    const mode = settings.store.fitMode as FitMode;
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;

    if (mode === "contain" && intrinsicWidth > 0 && intrinsicHeight > 0) {
        const videoRatio = intrinsicWidth / intrinsicHeight;
        const winRatio = vw / vh;

        if (videoRatio < winRatio - 0.015) {
            isContainGapVisible = true;
            const targetWidth = Math.min(vw, Math.ceil(vh * videoRatio));
            mediaEl.style.width = `${targetWidth}px`;
            mediaEl.style.height = "100vh";
            mediaEl.style.margin = "auto";
            mediaEl.style.objectFit = "fill";
            const mask = "linear-gradient(to right, transparent 0%, #000 11%, #000 89%, transparent 100%)";
            if (mediaEl.style.maskImage !== mask) {
                mediaEl.style.maskImage = mask;
                mediaEl.style.webkitMaskImage = mask;
            }
            return;
        }

        if (videoRatio > winRatio + 0.015) {
            isContainGapVisible = true;
            const targetHeight = Math.min(vh, Math.ceil(vw / videoRatio));
            mediaEl.style.width = "100vw";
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
    if (mediaEl.style.width !== "100vw") mediaEl.style.width = "100vw";
    if (mediaEl.style.height !== "100vh") mediaEl.style.height = "100vh";
    if (mediaEl.style.margin !== "0px" && mediaEl.style.margin !== "0") mediaEl.style.margin = "0";
    if (mediaEl.style.objectFit !== mode) mediaEl.style.objectFit = mode;
    if (mediaEl.style.maskImage) {
        mediaEl.style.maskImage = "";
        mediaEl.style.webkitMaskImage = "";
    }
}

function handleWindowResize() {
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
    if (!video || !img) return;

    video.playbackRate = settings.store.playbackRate;

    if (currentError) {
        currentStatus = "error";
        currentDetail = "Load failed";
        syncRootAttributes(true);
        syncAmbientLoop(true);
        notifyUi();
        return;
    }

    const { paused, reason } = shouldPause();

    if (currentActiveKind === "image") {
        if (!video.paused) video.pause();
        currentStatus = img.complete && img.naturalWidth > 0 ? (paused ? "paused" : "playing") : "loading";
        currentDetail = paused
            ? reason
            : activeWeOverride
                ? "WE Preview"
                : "Playing";
        syncRootAttributes(paused);
        syncAmbientLoop(paused);
        notifyUi();
        return;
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
        currentDetail = video.readyState >= 2 ? "Playing" : "Buffering...";
    }
    syncRootAttributes(paused);
    syncAmbientLoop(paused);
    notifyUi();
}

function ensureDomElements(): { backdrop: HTMLCanvasElement; video: HTMLVideoElement; img: HTMLImageElement; scrim: HTMLDivElement; } {
    if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = "#app-mount { position: relative; z-index: 1; }";
        document.head.appendChild(style);
    }

    let backdrop = document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null;
    if (!backdrop) {
        backdrop = document.createElement("canvas");
        backdrop.id = BACKDROP_ID;
        backdrop.width = 32;
        backdrop.height = 18;
        backdrop.setAttribute("aria-hidden", "true");
        Object.assign(backdrop.style, {
            position: "fixed",
            inset: "0",
            width: "100vw",
            height: "100vh",
            zIndex: "0",
            pointerEvents: "none",
            opacity: "0",
            contain: "strict",
            willChange: "opacity",
            filter: "blur(44px) saturate(1.35) brightness(0.75)",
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
            width: "100vw",
            height: "100vh",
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
            syncContainLayout(img!, img!.naturalWidth, img!.naturalHeight);
            img!.style.opacity = String(settings.store.videoOpacity);
            updatePlaybackState();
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
        video.preload = "auto";
        Object.assign(video.style, {
            position: "fixed",
            inset: "0",
            width: "100vw",
            height: "100vh",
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
        video.addEventListener("loadeddata", () => {
            if (currentActiveKind !== "video") return;
            currentError = null;
            syncContainLayout(video!, video!.videoWidth, video!.videoHeight);
            video!.style.opacity = String(settings.store.videoOpacity);
            updatePlaybackState();
        });
        video.addEventListener("canplay", () => {
            if (currentActiveKind !== "video") return;
            currentError = null;
            video!.style.opacity = String(settings.store.videoOpacity);
            updatePlaybackState();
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

    return { backdrop, video, img, scrim };
}

function apply() {
    if (!isPluginRunning || !document.body) return;

    const { backdrop, video, img, scrim } = ensureDomElements();
    const target = resolveTargetMedia();
    const filterCss = buildFilterCss();
    const transformCss = buildTransformCss();
    const transitionCss = settings.store.fadeTransition
        ? "opacity 450ms ease, filter 180ms ease, transform 180ms ease"
        : "none";

    backdrop.style.filter = buildBackdropFilterCss();
    backdrop.style.transform = settings.store.mirror ? "scaleX(-1) scale(1.16)" : "scale(1.16)";

    video.style.objectPosition = settings.store.objectPosition;
    video.style.filter = filterCss;
    video.style.transform = transformCss;
    video.style.transition = transitionCss;
    video.playbackRate = settings.store.playbackRate;

    img.style.objectPosition = settings.store.objectPosition;
    img.style.filter = filterCss;
    img.style.transform = transformCss;
    img.style.transition = transitionCss;

    scrim.style.background = buildScrimStyle();

    if (target.kind === "image") {
        currentActiveKind = "image";
        syncContainLayout(img, img.naturalWidth, img.naturalHeight);
        video.style.opacity = "0";
        if (video.src) {
            video.pause();
            video.removeAttribute("src");
            video.load();
        }
        if (target.url !== currentActiveSource) {
            currentActiveSource = target.url;
            currentError = null;
            currentResolution = null;
            img.style.opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
            currentStatus = "loading";
            currentDetail = "Loading...";
            img.src = target.url;
        } else if (img.complete && img.naturalWidth > 0 && !currentError) {
            img.style.opacity = String(settings.store.videoOpacity);
        }
        updatePlaybackState();
        return;
    }

    currentActiveKind = "video";
    syncContainLayout(video, video.videoWidth, video.videoHeight);
    img.style.opacity = "0";
    if (img.src) img.removeAttribute("src");

    if (target.url !== currentActiveSource) {
        currentActiveSource = target.url;
        currentError = null;
        currentResolution = null;

        if (!target.url) {
            video.removeAttribute("src");
            video.load();
            video.style.opacity = "0";
            currentStatus = "paused";
            currentDetail = "No video source";
            syncRootAttributes(true);
            syncAmbientLoop(true);
            notifyUi();
            return;
        }

        video.style.opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
        currentStatus = "loading";
        currentDetail = "Loading...";
        video.src = target.url;
        video.load();
    } else if (video.readyState >= 2 && !currentError) {
        video.style.opacity = String(settings.store.videoOpacity);
    }

    updatePlaybackState();
}

async function clearWeOverride(silent = true) {
    activeWeOverride = null;
    activeWeStreamUrl = "";
    await DataStore.del(WE_SYNC_KEY);
    if (!silent) {
        apply();
        showToast({ text: "Cleared Wallpaper Engine sync override", variant: "default" });
    }
    notifyUi();
}

async function applyWallpaperEngineItem(item: WallpaperEngineItem, silent = false) {
    if (item.mediaKind === "unsupported" || !item.streamUrl || !item.mediaPath) {
        if (!silent) {
            showToast({ text: `Wallpaper "${item.title}" has no supported video or preview asset`, variant: "critical" });
        }
        return false;
    }

    const override: StoredWeOverride = {
        itemId: item.id,
        title: item.title,
        weType: item.weType,
        mediaKind: item.mediaKind,
        mediaPath: item.mediaPath,
        fileSize: item.fileSize
    };

    await DataStore.set(WE_SYNC_KEY, override);
    activeWeOverride = override;
    activeWeStreamUrl = item.streamUrl;
    activePresetId = null;
    apply();

    if (!silent) {
        const modeLabel = item.mediaKind === "video" ? "HD Video" : `${item.weType.toUpperCase()} Preview`;
        showToast({ text: `Synced WE: ${item.title} (${modeLabel})`, variant: "success" });
    }
    return true;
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

        if (item.mediaKind === "image" && !settings.store.weAllowScenePreview) {
            notifyUi();
            if (!silent) {
                showToast({
                    text: `"${item.title}" is a ${item.weType} wallpaper. Enable Scene/Web preview or pick a WE Video wallpaper.`,
                    variant: "default"
                });
            }
            return false;
        }

        if (activeWeOverride?.mediaPath === item.mediaPath && activeWeStreamUrl) {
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

async function loadStoredData() {
    const gen = ++loadGeneration;
    try {
        const [stored, lib, weStored] = await Promise.all([
            DataStore.get<StoredLocalVideo>(LOCAL_VIDEO_KEY),
            DataStore.get<LibraryPreset[]>(LIBRARY_KEY),
            DataStore.get<StoredWeOverride>(WE_SYNC_KEY)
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

        if (weStored?.mediaPath && Native?.resolveWallpaperEngineMediaUrl) {
            const resolved = await Native.resolveWallpaperEngineMediaUrl(weStored.mediaPath, settings.store.weCustomPath);
            if (!isPluginRunning || gen !== loadGeneration) return;
            if (resolved.ok && resolved.streamUrl) {
                activeWeOverride = weStored;
                activeWeStreamUrl = resolved.streamUrl;
            }
        }
    } catch {
        localMeta = null;
        libraryPresets = [];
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
    document.removeEventListener("visibilitychange", handleVisibilityOrFocusSync);
    document.removeEventListener("fullscreenchange", updatePlaybackState);
    window.removeEventListener("resize", handleWindowResize);
    reducedMotionQuery?.removeEventListener("change", updatePlaybackState);
    reducedMotionQuery = null;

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
    currentError = null;
    syncRootAttributes(true);

    if (weWatchTimer !== null) {
        window.clearInterval(weWatchTimer);
        weWatchTimer = null;
    }

    if (ambientTimer !== null) {
        window.clearInterval(ambientTimer);
        ambientTimer = null;
    }

    document.getElementById(VIDEO_ID)?.remove();
    document.getElementById(IMAGE_ID)?.remove();
    document.getElementById(BACKDROP_ID)?.remove();
    document.getElementById(SCRIM_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
}

function VideoWallpaperControlDeck() {
    const fileInputRef = React.useRef<HTMLInputElement>(null);
    const importInputRef = React.useRef<HTMLInputElement>(null);
    const previewVideoRef = React.useRef<HTMLVideoElement>(null);
    const [presetName, setPresetName] = React.useState("");
    const [isDragging, setIsDragging] = React.useState(false);
    const [showWeBrowser, setShowWeBrowser] = React.useState(false);
    const [weLoading, setWeLoading] = React.useState(false);
    const [weItems, setWeItems] = React.useState<WallpaperEngineItem[]>([]);
    const [weFilter, setWeFilter] = React.useState<"all" | "video">("all");
    const [weSearch, setWeSearch] = React.useState("");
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
        "weMonitor",
        "weCustomPath"
    ]);

    React.useEffect(() => {
        statusListeners.add(forceRender);
        return () => {
            statusListeners.delete(forceRender);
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

    const loadWeLibrary = async () => {
        if (!Native?.listWallpaperEngineLibrary) {
            showToast({ text: "Native bridge unavailable (rebuild Equicord Desktop)", variant: "critical" });
            return;
        }
        setWeLoading(true);
        try {
            const res = await Native.listWallpaperEngineLibrary(s.weCustomPath, s.weMonitor);
            if (res.ok && res.found) {
                setWeItems(res.items);
                setShowWeBrowser(true);
            } else {
                showToast({ text: res.error || "Wallpaper Engine library not found", variant: "critical" });
            }
        } catch (err) {
            showToast({ text: `Failed to read WE library: ${String(err)}`, variant: "critical" });
        } finally {
            setWeLoading(false);
        }
    };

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

    const telemetryLabel = snap.resolution
        ? `${snap.resolution} | ${s.playbackRate}x`
        : `${s.playbackRate}x`;

    const filteredWeItems = weItems.filter(item => {
        if (weFilter === "video" && item.mediaKind !== "video") return false;
        if (weSearch.trim()) {
            const q = weSearch.trim().toLowerCase();
            if (!item.title.toLowerCase().includes(q) && !item.id.includes(q)) return false;
        }
        return true;
    });

    const weVideoCount = weItems.filter(i => i.mediaKind === "video").length;

    return (
        <div className="vc-vw-panel">
            <div className="vc-vw-header">
                <div>
                    <Heading tag="h5">VideoWallpaper Control Deck</Heading>
                    <Paragraph>
                        Drag &amp; drop or choose a local video file, sync directly from Wallpaper Engine, and tune optical filters for Liquid Glass+.
                    </Paragraph>
                </div>
                <span className="vc-vw-badge" data-state={snap.status}>
                    <span className="vc-vw-badge-dot" />
                    {snap.detail}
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

            <div className="vc-vw-actions">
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
                <Button variant="primary" size="small" onClick={() => fileInputRef.current?.click()}>
                    Choose Local Video...
                </Button>
                {snap.localMeta && (
                    <Button variant="dangerSecondary" size="small" onClick={() => void clearLocalVideo()}>
                        Clear Local Video
                    </Button>
                )}
                <Button
                    variant="secondary"
                    size="small"
                    onClick={() => {
                        settings.store.paused = !settings.store.paused;
                        apply();
                    }}
                >
                    {s.paused ? "Resume" : "Pause"}
                </Button>
                <Button variant="secondary" size="small" onClick={resetVisualFilters}>
                    Reset Filters
                </Button>
            </div>

            <div className="vc-vw-we-box">
                <div className="vc-vw-we-head">
                    <div className="vc-vw-we-status">
                        <span className="vc-vw-we-title">
                            Wallpaper Engine Sync
                            {snap.weStatus.found ? ` (${snap.weStatus.monitor})` : ""}
                        </span>
                        <span className="vc-vw-we-sub">
                            {snap.weStatus.found
                                ? `Active in WE: ${snap.weStatus.activeTitle} [${snap.weStatus.activeType.toUpperCase()}]`
                                : Native?.getActiveWallpaperEngine
                                    ? snap.weStatus.error || "Click Sync Active or Browse Library to detect Wallpaper Engine"
                                    : "Native helper requires Equicord Desktop"}
                        </span>
                    </div>
                    <div className="vc-vw-we-controls">
                        <Button
                            variant="primary"
                            size="xs"
                            onClick={() => void syncFromWallpaperEngine({ silent: false, forceRefresh: true })}
                        >
                            Sync Active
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
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                                if (showWeBrowser) setShowWeBrowser(false);
                                else void loadWeLibrary();
                            }}
                        >
                            {weLoading ? "Scanning..." : showWeBrowser ? "Hide WE Library" : "Browse WE Library"}
                        </Button>
                        {snap.weOverride && (
                            <Button variant="dangerSecondary" size="xs" onClick={() => void clearWeOverride(false)}>
                                Exit WE Sync
                            </Button>
                        )}
                    </div>
                </div>

                {snap.weStatus.monitors.length > 1 && (
                    <div className="vc-vw-we-toolbar">
                        <span className="vc-vw-lib-sub">Monitor:</span>
                        {snap.weStatus.monitors.map(mon => (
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
                )}

                {showWeBrowser && (
                    <>
                        <div className="vc-vw-we-toolbar">
                            <input
                                className="vc-vw-name-input"
                                type="text"
                                placeholder="Search Wallpaper Engine workshop/projects..."
                                value={weSearch}
                                onChange={e => setWeSearch(e.target.value)}
                            />
                            <Button
                                variant={weFilter === "all" ? "primary" : "secondary"}
                                size="xs"
                                onClick={() => setWeFilter("all")}
                            >
                                All ({weItems.length})
                            </Button>
                            <Button
                                variant={weFilter === "video" ? "primary" : "secondary"}
                                size="xs"
                                onClick={() => setWeFilter("video")}
                            >
                                Videos HD ({weVideoCount})
                            </Button>
                            <Button variant="secondary" size="xs" onClick={() => void loadWeLibrary()}>
                                Refresh
                            </Button>
                        </div>
                        <div className="vc-vw-we-grid">
                            {filteredWeItems.map(item => (
                                <button
                                    key={item.folderPath}
                                    type="button"
                                    className="vc-vw-we-card"
                                    data-selected={snap.weOverride?.mediaPath === item.mediaPath}
                                    onClick={() => void applyWallpaperEngineItem(item, false)}
                                >
                                    <div className="vc-vw-we-thumb-wrap">
                                        {item.previewUrl && (
                                            <img className="vc-vw-we-thumb" src={item.previewUrl} alt="" loading="lazy" />
                                        )}
                                        <span className="vc-vw-we-kind" data-kind={item.mediaKind}>
                                            {item.mediaKind === "video" ? "VIDEO" : `${item.weType.toUpperCase()} PREVIEW`}
                                        </span>
                                    </div>
                                    <div className="vc-vw-we-card-meta">
                                        <span className="vc-vw-lib-name" title={item.title}>{item.title}</span>
                                        <span className="vc-vw-lib-sub">
                                            {item.isActive ? "Active on monitor - " : ""}
                                            {formatBytes(item.fileSize)}
                                        </span>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </>
                )}
            </div>

            <div className="vc-vw-section-label">Look Presets for Liquid Glass+</div>
            <div className="vc-vw-presets">
                {LOOK_PRESETS.map(preset => (
                    <Button
                        key={preset.id}
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                            applyFilterValues(preset.filters);
                            apply();
                            showToast({ text: `Applied look: ${preset.label}`, variant: "success" });
                        }}
                    >
                        {preset.label}
                    </Button>
                ))}
            </div>

            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">Saved Wallpaper Library ({snap.library.length})</span>
                <div className="vc-vw-actions">
                    <Button variant="secondary" size="xs" onClick={exportUrlPresets}>
                        Export JSON
                    </Button>
                    <Button variant="secondary" size="xs" onClick={() => importInputRef.current?.click()}>
                        Import JSON
                    </Button>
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
                    variant="secondary"
                    size="small"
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
                                    {item.kind === "local"
                                        ? `Local - ${formatBytes(item.fileSize || 0)}`
                                        : "Remote URL"}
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
        onChange: apply
    },
    contrast: {
        type: OptionType.SLIDER,
        description: "Video contrast",
        markers: [0.75, 0.9, 1.0, 1.1, 1.25, 1.4],
        default: 1.0,
        stickToMarkers: false,
        onChange: apply
    },
    saturate: {
        type: OptionType.SLIDER,
        description: "Video color saturation (0 = monochrome, 1.05 = natural vivid)",
        markers: [0, 0.5, 0.85, 1.05, 1.3, 1.6],
        default: 1.05,
        stickToMarkers: false,
        onChange: apply
    },
    hueRotate: {
        type: OptionType.SLIDER,
        description: "Hue shift (0 to 360 deg) to harmonize with your accent color",
        markers: [0, 60, 120, 180, 240, 300, 360],
        default: 0,
        stickToMarkers: false,
        onChange: apply
    },
    blur: {
        type: OptionType.SLIDER,
        description: "Pre-blur on the video (px) for a softer ambient backdrop",
        markers: [0, 2, 4, 8, 12, 16, 20],
        default: 0,
        stickToMarkers: false,
        onChange: apply
    },
    videoOpacity: {
        type: OptionType.SLIDER,
        description: "Video layer opacity (lower values blend the static wallpaper underneath)",
        markers: [0.2, 0.4, 0.6, 0.8, 1.0],
        default: 1.0,
        stickToMarkers: false,
        onChange: apply
    },
    tintOpacity: {
        type: OptionType.SLIDER,
        description: "Adaptive dark/light scrim over the video for extra readability",
        markers: [0, 0.1, 0.2, 0.35, 0.5, 0.6],
        default: 0,
        stickToMarkers: false,
        onChange: apply
    },
    vignette: {
        type: OptionType.SLIDER,
        description: "Subtle radial vignette around screen edges so sidebars and dock pop",
        markers: [0, 0.12, 0.24, 0.36, 0.5, 0.65],
        default: 0.18,
        stickToMarkers: false,
        onChange: apply
    },
    playbackRate: {
        type: OptionType.SLIDER,
        description: "Playback speed (0.5x to 0.8x creates a calm ambient slow-motion loop)",
        markers: [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0],
        default: 1.0,
        stickToMarkers: false,
        onChange: apply
    },
    scale: {
        type: OptionType.SLIDER,
        description: "Zoom / overscan crop (useful for hiding black bars or corner watermarks)",
        markers: [1.0, 1.05, 1.1, 1.15, 1.25],
        default: 1.0,
        stickToMarkers: false,
        onChange: apply
    },
    mirror: {
        type: OptionType.BOOLEAN,
        description: "Mirror video horizontally (useful to position focal subjects away from sidebars)",
        default: false,
        onChange: apply
    },
    fitMode: {
        type: OptionType.SELECT,
        description: "How the video fills the Discord window",
        options: [
            { label: "Cover - Full Screen (Recommended)", value: "cover", default: true },
            { label: "Contain - Fit Inside (Ambient Glow)", value: "contain" },
            { label: "Stretch - Fill Exact Bounds", value: "fill" }
        ],
        onChange: apply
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
        onChange: apply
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
        description: "Use animated preview.gif / preview.jpg when Wallpaper Engine is running a Scene or Web wallpaper",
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

export default definePlugin({
    name: "VideoWallpaper",
    description: "Plays a looping remote, local, or Wallpaper Engine video/preview behind Discord with optical controls, library presets, and smart auto-pause",
    authors: [{ name: "talya1412", id: 935942283214344302n }],
    settings,
    settingsAboutComponent: VideoWallpaperControlDeck,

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
        document.addEventListener("visibilitychange", handleVisibilityOrFocusSync);
        document.addEventListener("fullscreenchange", updatePlaybackState);
        window.addEventListener("resize", handleWindowResize);

        const init = () => {
            if (!isPluginRunning) return;
            apply();
            syncWeAutoWatcher();
            void loadStoredData();
        };

        if (document.body) init();
        else document.addEventListener("DOMContentLoaded", init, { once: true });
    },

    stop: cleanup
});
