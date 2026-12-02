/*
 * Equicord UserPlugin: VideoWallpaper (Wallpaper Stage DOM, Playback & Frame Lifecycle)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { WallpaperEngineItem } from "./native";
import {
    analyzeAndCacheMediaFrame,
    buildStandaloneStageCss,
    getWallpaperSnapshotKey,
    paintCachedSnapshotBackdrop,
    restoreGlassMaterialVars,
    syncDynamicAccent,
    syncGlassMaterialVars,
    syncStandaloneShellState,
    updateBackdropLuminanceHysteresis
} from "./vwGlass";
import {
    dispatchMediaControlAction,
    getEffectiveVolume,
    postToWebFrame,
    pushCurrentMediaSnapshot,
    shouldPause,
    syncSceneAudioFallback,
    syncSceneFrameState
} from "./vwMediaBridge";
import { invalidateParallaxElements, resetInteractionState, syncInteractionPlaybackState } from "./vwInteraction";
import { settings } from "./vwSettings";
import { isLightTheme, notifyUi, vwState } from "./vwState";
import {
    ACCENT_STYLE_ID,
    BACKDROP_ID,
    IMAGE_ID,
    Native,
    SCENE_AUDIO_ID,
    SCRIM_ID,
    SDF_SVG_ID,
    STAGE_HOST_ID,
    STYLE_ID,
    VIDEO_ID,
    WEB_ID,
    type FitMode,
    type StageKind
} from "./vwTypes";

type WebglFallbackHandler = (item: WallpaperEngineItem) => void;
let webglFallbackHandler: WebglFallbackHandler | null = null;
let ambientTimerInterval = 0;
let ambientSignature = "";
let retireStageKind: StageKind | null = null;
let retireStageDelay = -1;
let lastPlaybackUiSignature = "";
let warmHoverUrl = "";
let webReadyGen = -1;
let syncStageRuntimeActivity = () => {};
let outgoingFrame: HTMLCanvasElement | null = null;
let outgoingFrameTimer: number | null = null;

export function setStageRuntimeActivitySync(sync: () => void) {
    syncStageRuntimeActivity = sync;
}

export function setWebglFallbackHandler(fn: WebglFallbackHandler) {
    webglFallbackHandler = fn;
}

function inferMediaStageKind(url: string, mimeHint?: string, fileNameHint?: string): StageKind {
    if (mimeHint?.startsWith("image/")) return "image";
    const check = (fileNameHint || url || "").split(/[?#]/)[0].toLowerCase();
    if (/\.(jpg|jpeg|jfif|pjpeg|pjp|png|apng|webp|gif|bmp|avif|svg|ico|tif|tiff)$/.test(check)) {
        return "image";
    }
    return "video";
}

export function resolveTargetMedia(): { url: string; kind: StageKind; livingDrift?: boolean; } {
    if (vwState.activeWeOverride && vwState.activeWeStreamUrl) {
        const slides = vwState.activeWeOverride.slideUrls;
        const slideUrl = slides && slides.length > 1
            ? slides[vwState.activeSlideIndex % slides.length]
            : vwState.activeWeStreamUrl;
        return {
            url: slideUrl || vwState.activeWeStreamUrl,
            kind: vwState.activeWeOverride.mediaKind,
            livingDrift: Boolean(vwState.activeWeOverride.livingDrift)
        };
    }
    if (vwState.localBlobUrl) {
        return {
            url: vwState.localBlobUrl,
            kind: inferMediaStageKind(vwState.localBlobUrl, vwState.localMeta?.type, vwState.localMeta?.name)
        };
    }
    const lightUrl = settings.store.lightVideoUrl?.trim();
    if (isLightTheme() && lightUrl) return { url: lightUrl, kind: inferMediaStageKind(lightUrl) };
    const mainUrl = settings.store.videoUrl?.trim() || "";
    return { url: mainUrl, kind: inferMediaStageKind(mainUrl) };
}

export function syncSlideTimer() {
    if (vwState.activeSlideTimer !== null) {
        window.clearInterval(vwState.activeSlideTimer);
        vwState.activeSlideTimer = null;
    }
    const slides = vwState.activeWeOverride?.slideUrls;
    if (!vwState.isPluginRunning || !slides || slides.length < 2) return;
    const interval = Math.max(5000, Number(vwState.activeWeOverride?.slideIntervalMs) || 60_000);
    vwState.activeSlideTimer = window.setInterval(() => {
        if (!vwState.isPluginRunning || vwState.cachedPaused || !vwState.activeWeOverride?.slideUrls?.length) return;
        vwState.activeSlideIndex = (vwState.activeSlideIndex + 1) % vwState.activeWeOverride.slideUrls.length;
        apply();
    }, interval);
}

export function buildFilterCss(): string {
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

export function buildTransformCss(): string {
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

export function buildScrimStyle(): string {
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

export function syncRootAttributes(paused: boolean) {
    const root = document.documentElement;
    if (!root) return;
    if (vwState.currentActiveSource && !vwState.currentError) {
        if (root.getAttribute("data-vw-active") !== "true") root.setAttribute("data-vw-active", "true");
        const pausedValue = String(paused);
        if (root.getAttribute("data-vw-paused") !== pausedValue) root.setAttribute("data-vw-paused", pausedValue);
    } else {
        if (root.hasAttribute("data-vw-active")) root.removeAttribute("data-vw-active");
        if (root.hasAttribute("data-vw-paused")) root.removeAttribute("data-vw-paused");
    }
    syncStandaloneShellState();
}

function paintAmbientFrame() {
    if (vwState.currentActiveKind === "web") return;
    const backdrop = vwState.backdropCtx?.canvas?.isConnected
        ? vwState.backdropCtx.canvas
        : (document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null);
    if (!backdrop || vwState.currentError || settings.store.fitMode !== "contain") {
        return;
    }
    if (!vwState.backdropCtx || vwState.backdropCtx.canvas !== backdrop) {
        vwState.backdropCtx = backdrop.getContext("2d", { alpha: false });
    }
    const ctx = vwState.backdropCtx;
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

        if (vwState.currentActiveKind === "image") {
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

export function syncAmbientLoop(paused: boolean) {
    const backdrop = vwState.backdropCtx?.canvas?.isConnected
        ? vwState.backdropCtx.canvas
        : (document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null);
    const useAmbient = Boolean(
        vwState.isPluginRunning
        && vwState.currentActiveKind !== "web"
        && settings.store.fitMode === "contain"
        && vwState.isContainGapVisible
        && vwState.currentActiveSource
        && !vwState.currentError
    );

    if (backdrop) {
        const nextDisplay = useAmbient ? "block" : "none";
        if (backdrop.style.display !== nextDisplay) backdrop.style.display = nextDisplay;
        const nextOpacity = useAmbient ? String(settings.store.videoOpacity) : "0";
        const nextBg = isLightTheme() ? "#dfe7f5" : "#0b0e18";
        if (backdrop.style.opacity !== nextOpacity) backdrop.style.opacity = nextOpacity;
        if (backdrop.style.background !== nextBg) backdrop.style.background = nextBg;
    }

    const interval = !useAmbient || paused
        ? 0
        : vwState.currentActiveKind === "image"
            ? (/\.(gif|webp)(?:$|\?)/i.test(vwState.currentActiveSource) ? 650 : 0)
            : 600;
    const nextSignature = [
        useAmbient,
        paused,
        vwState.currentActiveKind,
        vwState.currentActiveSource,
        interval,
        settings.store.videoOpacity,
        settings.store.brightness,
        settings.store.contrast,
        settings.store.saturate,
        settings.store.blur,
        settings.store.hueRotate,
        isLightTheme()
    ].join("|");
    if (nextSignature === ambientSignature && (interval === 0 || vwState.ambientTimer !== null)) return;
    ambientSignature = nextSignature;
    if (useAmbient) paintAmbientFrame();

    if (interval === ambientTimerInterval && (interval === 0 || vwState.ambientTimer !== null)) return;
    if (vwState.ambientTimer !== null) {
        window.clearInterval(vwState.ambientTimer);
        vwState.ambientTimer = null;
    }
    ambientTimerInterval = interval;
    if (interval > 0) vwState.ambientTimer = window.setInterval(paintAmbientFrame, interval);
}

export function syncContainLayout(mediaEl: HTMLElement, intrinsicWidth: number, intrinsicHeight: number) {
    const mode = settings.store.fitMode as FitMode;
    const vw = vwState.cachedVw || window.innerWidth || 1;
    const vh = vwState.cachedVh || window.innerHeight || 1;

    if (mode === "contain" && intrinsicWidth > 0 && intrinsicHeight > 0) {
        const videoRatio = intrinsicWidth / intrinsicHeight;
        const winRatio = vw / vh;

        if (videoRatio < winRatio * 0.85) {
            vwState.isContainGapVisible = true;
            const targetWidth = Math.min(vw, Math.ceil(vh * videoRatio));
            const width = `${targetWidth}px`;
            if (mediaEl.style.width !== width) mediaEl.style.width = width;
            if (mediaEl.style.height !== "100%") mediaEl.style.height = "100%";
            if (mediaEl.style.margin !== "auto") mediaEl.style.margin = "auto";
            if (mediaEl.style.objectFit !== "fill") mediaEl.style.objectFit = "fill";
            const mask = "linear-gradient(to right, transparent 0%, #000 11%, #000 89%, transparent 100%)";
            if (mediaEl.style.maskImage !== mask) {
                mediaEl.style.maskImage = mask;
                mediaEl.style.webkitMaskImage = mask;
            }
            return;
        }

        if (videoRatio > winRatio * 1.28) {
            vwState.isContainGapVisible = true;
            const targetHeight = Math.min(vh, Math.ceil(vw / videoRatio));
            const height = `${targetHeight}px`;
            if (mediaEl.style.width !== "100%") mediaEl.style.width = "100%";
            if (mediaEl.style.height !== height) mediaEl.style.height = height;
            if (mediaEl.style.margin !== "auto") mediaEl.style.margin = "auto";
            if (mediaEl.style.objectFit !== "fill") mediaEl.style.objectFit = "fill";
            const mask = "linear-gradient(to bottom, transparent 0%, #000 11%, #000 89%, transparent 100%)";
            if (mediaEl.style.maskImage !== mask) {
                mediaEl.style.maskImage = mask;
                mediaEl.style.webkitMaskImage = mask;
            }
            return;
        }
    }

    vwState.isContainGapVisible = false;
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

export function disposeWarmVideo() {
    if (vwState.warmHoverTimer !== null) {
        window.clearTimeout(vwState.warmHoverTimer);
        vwState.warmHoverTimer = null;
        warmHoverUrl = "";
    }
    const w = vwState.warmSlot;
    vwState.warmSlot = null;
    if (!w) return;
    window.clearTimeout(w.timer);
    try {
        w.el.removeAttribute("src");
        w.el.load();
    } catch {
        // ignore cleanup error
    }
}

export function scheduleWarmVideo(url: string, delayMs = 120) {
    if (!vwState.isPluginRunning || !url) return;
    if (vwState.warmSlot && vwState.warmSlot.url === url) return;
    if (vwState.warmHoverTimer !== null) {
        window.clearTimeout(vwState.warmHoverTimer);
        vwState.warmHoverTimer = null;
        warmHoverUrl = "";
    }
    const startWarm = () => {
        vwState.warmHoverTimer = null;
        warmHoverUrl = "";
        if (!vwState.isPluginRunning) return;
        if (vwState.warmSlot && vwState.warmSlot.url === url) return;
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
                if (vwState.warmSlot && vwState.warmSlot.el === el) disposeWarmVideo();
            }, 10000);
            vwState.warmSlot = { url, el, timer };
        } catch {
            // ignore prewarm failure
        }
    };
    if (delayMs <= 0) startWarm();
    else {
        warmHoverUrl = url;
        vwState.warmHoverTimer = window.setTimeout(startWarm, delayMs);
    }
}

function discardWarmVideoForSelection(url: string) {
    if (vwState.warmHoverTimer !== null && warmHoverUrl === url) {
        window.clearTimeout(vwState.warmHoverTimer);
        vwState.warmHoverTimer = null;
        warmHoverUrl = "";
    }
    const warm = vwState.warmSlot;
    if (!warm || warm.url !== url) return;
    window.clearTimeout(warm.timer);
    vwState.warmSlot = null;
}

function syncVideoFpsSampler(paused: boolean) {
    const shouldRun = vwState.isPluginRunning && !paused && vwState.currentActiveKind === "video";
    if (!shouldRun) {
        if (vwState.videoFpsTimer !== null) {
            window.clearInterval(vwState.videoFpsTimer);
            vwState.videoFpsTimer = null;
        }
        vwState.prevVideoFrames = 0;
        vwState.prevVideoFpsAt = 0;
        return;
    }
    if (vwState.videoFpsTimer !== null) return;

    const sample = () => {
        const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
        if (!video || vwState.currentActiveKind !== "video" || video.paused || document.visibilityState === "hidden") return;
        const q = typeof video.getVideoPlaybackQuality === "function" ? video.getVideoPlaybackQuality() : null;
        const frames = q ? Number(q.totalVideoFrames) : 0;
        const now = performance.now();
        if (vwState.prevVideoFpsAt > 0 && frames >= vwState.prevVideoFrames) {
            const dt = (now - vwState.prevVideoFpsAt) / 1000;
            if (dt > 0.25) {
                const fps = Math.max(0, Math.round((frames - vwState.prevVideoFrames) / dt));
                if (fps !== vwState.currentLiveFps) {
                    vwState.currentLiveFps = fps;
                    notifyUi();
                }
            }
        }
        vwState.prevVideoFrames = frames;
        vwState.prevVideoFpsAt = now;
    };

    vwState.videoFpsTimer = window.setInterval(sample, 1000);
}

function notifyPlaybackUiIfChanged() {
    const signature = `${vwState.currentStatus}|${vwState.currentDetail}|${vwState.cachedPaused}|${vwState.currentError || ""}`;
    if (signature === lastPlaybackUiSignature) return;
    lastPlaybackUiSignature = signature;
    notifyUi();
}

function clearStageReadyWatchdog() {
    if (vwState.stageReadyWatchdogTimer !== null) {
        window.clearTimeout(vwState.stageReadyWatchdogTimer);
        vwState.stageReadyWatchdogTimer = null;
    }
}

function captureOutgoingFrame(source: HTMLImageElement | HTMLVideoElement) {
    if (outgoingFrame?.isConnected) return;
    const width = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
    const height = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
    if (width <= 0 || height <= 0 || source.style.opacity === "0") return;
    const stageHost = document.getElementById(STAGE_HOST_ID);
    if (!stageHost) return;
    const computed = window.getComputedStyle(source);
    const vw = vwState.cachedVw || window.innerWidth || 1;
    const vh = vwState.cachedVh || window.innerHeight || 1;
    const screenPixels = Math.max(1, vw * vh);
    const scale = Math.min(1, Math.sqrt(Math.min(2_073_600, screenPixels) / (width * height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, {
        position: "fixed",
        inset: "0",
        width: computed.width,
        height: computed.height,
        margin: computed.margin,
        objectFit: computed.objectFit,
        objectPosition: computed.objectPosition,
        translate: computed.translate,
        transform: computed.transform,
        filter: computed.filter,
        maskImage: computed.maskImage,
        webkitMaskImage: computed.webkitMaskImage,
        zIndex: "2",
        pointerEvents: "none",
        opacity: source.style.opacity || String(settings.store.videoOpacity),
        transition: "opacity 520ms cubic-bezier(0.22, 1, 0.36, 1)",
        contain: "strict"
    });
    try {
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) return;
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        outgoingFrame = canvas;
        stageHost.appendChild(canvas);
    } catch {
        canvas.remove();
    }
}

function retireOutgoingFrame() {
    const canvas = outgoingFrame;
    if (!canvas) return;
    if (outgoingFrameTimer !== null) {
        window.clearTimeout(outgoingFrameTimer);
        outgoingFrameTimer = null;
    }
    const delay = settings.store.fadeTransition ? 560 : 0;
    if (delay > 0) {
        window.requestAnimationFrame(() => {
            if (outgoingFrame === canvas) canvas.style.opacity = "0";
        });
        outgoingFrameTimer = window.setTimeout(() => {
            if (outgoingFrame === canvas) {
                canvas.remove();
                outgoingFrame = null;
            }
            outgoingFrameTimer = null;
        }, delay);
    } else {
        canvas.remove();
        outgoingFrame = null;
    }
}

function promoteStageLayer(keep: StageKind) {
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    const scrim = document.getElementById(SCRIM_ID) as HTMLDivElement | null;
    const videoZ = keep === "video" ? "2" : "1";
    const imageZ = keep === "image" ? "2" : "1";
    const webZ = keep === "web" ? "2" : "1";
    if (video && video.style.zIndex !== videoZ) video.style.zIndex = videoZ;
    if (img && img.style.zIndex !== imageZ) img.style.zIndex = imageZ;
    if (web && web.style.zIndex !== webZ) web.style.zIndex = webZ;
    if (scrim && scrim.style.zIndex !== "3") scrim.style.zIndex = "3";
}

function armStageReadyWatchdog(gen: number, kind: StageKind, expectedSource: string) {
    clearStageReadyWatchdog();
    const pkgMb = (vwState.activeWeOverride?.fileSize || 0) / 1_048_576;
    const timeoutMs = kind === "web"
        ? Math.max(24_000, Math.min(64_000, 22_000 + Math.round(pkgMb * 120)))
        : 12_000;
    vwState.stageReadyWatchdogTimer = window.setTimeout(() => {
        vwState.stageReadyWatchdogTimer = null;
        if (!vwState.isPluginRunning || vwState.stageTransitionGen !== gen || vwState.currentActiveSource !== expectedSource) return;

        if (kind === "web" && vwState.activeWeOverride?.isWebWallGl) {
            const folderKey = vwState.activeWeOverride.folderPath.toLowerCase();
            vwState.failedWebglFolders.add(folderKey);
            const item = vwState.activeSceneItemCache;
            if (item && item.folderPath.toLowerCase() === folderKey && webglFallbackHandler) {
                webglFallbackHandler(item);
                return;
            }
        }

        retireInactiveStages(kind);
        if (kind === "web") {
            const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
            if (web) {
                const opacity = String(settings.store.videoOpacity);
                if (web.style.opacity !== opacity) web.style.opacity = opacity;
            }
            vwState.currentStatus = "playing";
            vwState.currentDetail = "WE Web Live";
            notifyUi();
        } else if (kind === "video") {
            const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
            if (video && video.readyState >= 2) {
                const opacity = String(settings.store.videoOpacity);
                if (video.style.opacity !== opacity) video.style.opacity = opacity;
                updatePlaybackState();
            }
        } else if (kind === "image") {
            const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
            if (img && img.complete && img.naturalWidth > 0) {
                const opacity = String(settings.store.videoOpacity);
                if (img.style.opacity !== opacity) img.style.opacity = opacity;
                updatePlaybackState();
            }
        }
    }, timeoutMs);
}

function retireInactiveStages(keep: StageKind) {
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!video || !img || !web) return;

    promoteStageLayer(keep);

    if (keep !== "video") {
        if (video.style.opacity !== "0") video.style.opacity = "0";
        if (!video.paused) video.pause();
    }
    if (keep !== "image") {
        if (img.style.opacity !== "0") img.style.opacity = "0";
        if (img.classList.contains("vw-living-drift")) img.classList.remove("vw-living-drift");
    }
    if (keep !== "web") {
        if (web.style.opacity !== "0") web.style.opacity = "0";
    }

    const delayMs = settings.store.fadeTransition ? 540 : 0;
    if (vwState.retireStageTimer !== null && retireStageKind === keep && retireStageDelay === delayMs) return;
    if (vwState.retireStageTimer !== null) {
        window.clearTimeout(vwState.retireStageTimer);
        vwState.retireStageTimer = null;
    }
    retireStageKind = keep;
    retireStageDelay = delayMs;
    const clearUnused = () => {
        vwState.retireStageTimer = null;
        if (vwState.currentActiveKind !== "video") {
            if (video.style.zIndex !== "0") video.style.zIndex = "0";
            if (video.src) {
                video.pause();
                video.removeAttribute("src");
                video.load();
            }
            if (video.style.display !== "none") video.style.display = "none";
        }
        if (vwState.currentActiveKind !== "image") {
            if (img.style.zIndex !== "0") img.style.zIndex = "0";
            if (img.src) img.removeAttribute("src");
            if (img.style.display !== "none") img.style.display = "none";
        }
        if (vwState.currentActiveKind !== "web") {
            if (web.style.zIndex !== "0") web.style.zIndex = "0";
            if (web.src) web.removeAttribute("src");
            if (web.style.display !== "none") web.style.display = "none";
        }
    };
    if (delayMs === 0) clearUnused();
    else vwState.retireStageTimer = window.setTimeout(clearUnused, delayMs);
}

export function updatePlaybackState() {
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!video || !img || !web) return;

    if (video.playbackRate !== settings.store.playbackRate) video.playbackRate = settings.store.playbackRate;

    if (vwState.currentError) {
        vwState.cachedPaused = true;
        vwState.currentStatus = "error";
        vwState.currentDetail = "Load failed";
        syncInteractionPlaybackState(true);
        syncStageRuntimeActivity();
        syncRootAttributes(true);
        syncAmbientLoop(true);
        syncVideoFpsSampler(true);
        notifyPlaybackUiIfChanged();
        return;
    }

    const { paused, reason } = shouldPause();
    vwState.cachedPaused = paused;
    syncSceneAudioFallback(paused);

    if (vwState.currentActiveKind === "web") {
        if (!video.paused) video.pause();
        const isWebGl = Boolean(vwState.activeWeOverride?.isWebWallGl);
        if (webReadyGen === vwState.stageTransitionGen) {
            const opacity = String(settings.store.videoOpacity);
            if (web.style.opacity !== opacity) web.style.opacity = opacity;
        }
        syncSceneFrameState(paused);
        const ready = webReadyGen === vwState.stageTransitionGen;
        vwState.currentStatus = ready ? (paused ? "paused" : "playing") : "loading";
        vwState.currentDetail = ready
            ? paused
                ? reason
                : isWebGl ? "WE Live WebGL" : "WE Web Live"
            : isWebGl ? "Loading WebGL Scene..." : "Loading WE Web...";
        syncRootAttributes(paused);
        syncInteractionPlaybackState(paused);
        syncStageRuntimeActivity();
        syncAmbientLoop(true);
        syncVideoFpsSampler(true);
        notifyPlaybackUiIfChanged();
        return;
    }

    if (vwState.currentActiveKind === "image") {
        if (!video.paused) video.pause();
        const ready = img.complete && img.naturalWidth > 0;
        if (ready) {
            const opacity = String(settings.store.videoOpacity);
            if (img.style.opacity !== opacity) img.style.opacity = opacity;
        }
        const useDrift = Boolean(vwState.isLivingDriftActive && settings.store.weSceneMode !== "static" && !paused);
        if (img.classList.contains("vw-living-drift") !== useDrift) {
            img.classList.toggle("vw-living-drift", useDrift);
        }
        vwState.currentStatus = ready ? (paused ? "paused" : "playing") : "loading";
        vwState.currentDetail = paused
            ? reason
            : vwState.isLivingDriftActive
                ? "Living Scene"
                : vwState.activeWeOverride?.hasAnimatedPreview
                    ? "WE GIF Loop"
                    : "Playing";
        syncRootAttributes(paused);
        syncInteractionPlaybackState(paused);
        syncStageRuntimeActivity();
        syncAmbientLoop(paused);
        syncVideoFpsSampler(true);
        notifyPlaybackUiIfChanged();
        return;
    }

    if (img.classList.contains("vw-living-drift")) img.classList.remove("vw-living-drift");
    const targetVol = paused ? 0 : getEffectiveVolume();
    try {
        if (video.volume !== targetVol) video.volume = targetVol;
        const shouldMute = targetVol <= 0;
        if (video.muted !== shouldMute) video.muted = shouldMute;
    } catch {
        video.muted = true;
    }
    if (paused) {
        if (!video.paused) video.pause();
        vwState.currentStatus = "paused";
        vwState.currentDetail = reason;
    } else {
        if (video.paused && vwState.currentActiveSource) {
            void video.play().catch(() => {});
        }
        vwState.currentStatus = video.readyState >= 2 ? "playing" : "loading";
        vwState.currentDetail = video.readyState >= 2 ? (vwState.activeWeOverride ? "WE Video" : "Playing") : "Buffering...";
    }
    if (video.readyState >= 2) {
        const opacity = String(settings.store.videoOpacity);
        if (video.style.opacity !== opacity) video.style.opacity = opacity;
    }
    syncRootAttributes(paused);
    syncInteractionPlaybackState(paused);
    syncStageRuntimeActivity();
    syncAmbientLoop(paused);
    syncVideoFpsSampler(paused);
    notifyPlaybackUiIfChanged();
}

export function ensureDomElements(): {
    backdrop: HTMLCanvasElement;
    video: HTMLVideoElement;
    img: HTMLImageElement;
    web: HTMLIFrameElement;
    scrim: HTMLDivElement;
} {
    let parallaxNodesChanged = false;
    if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = buildStandaloneStageCss();
        document.head.appendChild(style);
    }

    let stageHost = document.getElementById(STAGE_HOST_ID) as HTMLDivElement | null;
    if (!stageHost) {
        parallaxNodesChanged = true;
        stageHost = document.createElement("div");
        stageHost.id = STAGE_HOST_ID;
        stageHost.setAttribute("aria-hidden", "true");
        Object.assign(stageHost.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            zIndex: "0",
            isolation: "isolate",
            pointerEvents: "none",
            contain: "strict",
            overflow: "hidden"
        });
        const appMount = document.getElementById("app-mount");
        if (appMount && appMount.parentElement === document.body) {
            document.body.insertBefore(stageHost, appMount);
        } else {
            document.body.prepend(stageHost);
        }
    }

    let backdrop = document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null;
    if (!backdrop) {
        parallaxNodesChanged = true;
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
        stageHost.appendChild(backdrop);
    } else if (backdrop.parentElement !== stageHost) {
        stageHost.appendChild(backdrop);
    }

    let img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    if (!img) {
        parallaxNodesChanged = true;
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
            if (vwState.currentActiveKind !== "image") return;
            const loadGen = vwState.stageTransitionGen;
            clearStageReadyWatchdog();
            vwState.currentError = null;
            if (img!.naturalWidth && img!.naturalHeight) {
                vwState.currentResolution = `${img!.naturalWidth}x${img!.naturalHeight}`;
            }
            const revealImg = () => {
                if (!vwState.isPluginRunning || vwState.currentActiveKind !== "image" || vwState.stageTransitionGen !== loadGen) return;
                retireOutgoingFrame();
                retireInactiveStages("image");
                syncContainLayout(img!, img!.naturalWidth, img!.naturalHeight);
                img!.style.opacity = String(settings.store.videoOpacity);
                updatePlaybackState();
                if (settings.store.dominantAccentFallback) {
                    const snapKey = getWallpaperSnapshotKey();
                    void analyzeAndCacheMediaFrame(img!, `${snapKey}:${vwState.currentActiveSource}`, snapKey);
                }
            };
            if (typeof img!.decode === "function") {
                void img!.decode().then(revealImg).catch(revealImg);
            } else {
                revealImg();
            }
        });
        img.addEventListener("error", () => {
            if (vwState.currentActiveKind !== "image" || !vwState.currentActiveSource) return;
            clearStageReadyWatchdog();
            retireInactiveStages("image");
            img!.style.opacity = "0";
            vwState.currentResolution = null;
            vwState.currentError = "Wallpaper Engine preview image failed to load.";
            updatePlaybackState();
        });

        stageHost.appendChild(img);
    } else if (img.parentElement !== stageHost) {
        stageHost.appendChild(img);
    }

    let video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    if (!video) {
        parallaxNodesChanged = true;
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
            if (vwState.currentActiveKind !== "video") return;
            if (video!.videoWidth && video!.videoHeight) {
                vwState.currentResolution = `${video!.videoWidth}x${video!.videoHeight}`;
                syncContainLayout(video!, video!.videoWidth, video!.videoHeight);
                notifyUi();
            }
        });
        const revealVideoStage = (expectedGen = vwState.stageTransitionGen) => {
            if (!vwState.isPluginRunning || vwState.currentActiveKind !== "video" || vwState.stageTransitionGen !== expectedGen) return;
            if (vwState.videoRevealedForGen === expectedGen && video!.style.opacity !== "0") return;
            vwState.videoRevealedForGen = expectedGen;
            retireOutgoingFrame();
            clearStageReadyWatchdog();
            vwState.currentError = null;
            retireInactiveStages("video");
            syncContainLayout(video!, video!.videoWidth, video!.videoHeight);
            video!.style.opacity = String(settings.store.videoOpacity);
            updatePlaybackState();
            const snapKey = getWallpaperSnapshotKey();
            void analyzeAndCacheMediaFrame(video!, `${snapKey}:${vwState.currentActiveSource}`, snapKey);
        };
        video.addEventListener("loadeddata", () => {
            if (vwState.currentActiveKind !== "video") return;
            const loadGen = vwState.stageTransitionGen;
            const isPausedNow = shouldPause().paused || video!.paused;
            const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; }).requestVideoFrameCallback;
            if (!isPausedNow && typeof rvfc === "function") {
                rvfc.call(video, () => revealVideoStage(loadGen));
            } else {
                window.requestAnimationFrame(() => revealVideoStage(loadGen));
            }
        });
        video.addEventListener("playing", () => {
            if (vwState.currentActiveKind !== "video") return;
            clearStageReadyWatchdog();
            vwState.currentError = null;
            vwState.currentStatus = "playing";
            vwState.currentDetail = vwState.activeWeOverride ? "WE Synced" : "Playing";
            syncRootAttributes(false);
            notifyUi();
        });
        video.addEventListener("error", () => {
            if (vwState.currentActiveKind !== "video") return;
            const src = vwState.currentActiveSource;
            if (!src) return;
            clearStageReadyWatchdog();
            retireInactiveStages("video");
            video!.style.opacity = "0";
            vwState.currentResolution = null;
            vwState.currentStatus = "error";
            vwState.currentDetail = "Load failed";
            vwState.currentError = src.startsWith("blob:")
                ? "Local video could not be decoded. Try an H.264 MP4 or VP9 WebM file."
                : "Video failed to load (blocked by CSP, expired URL, or unsupported format). Check Host Permissions or choose a local file.";
            syncRootAttributes(true);
            notifyUi();
        });

        stageHost.appendChild(video);
    } else if (video.parentElement !== stageHost) {
        stageHost.appendChild(video);
    }

    let web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!web) {
        parallaxNodesChanged = true;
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
            if (vwState.currentActiveKind !== "web") return;
            if (vwState.activeWeOverride?.isWebWallGl) {
                syncSceneFrameState();
                return;
            }
            webReadyGen = vwState.stageTransitionGen;
            retireOutgoingFrame();
            clearStageReadyWatchdog();
            vwState.currentError = null;
            vwState.currentResolution = "Live HTML/WebGL";
            retireInactiveStages("web");
            web!.style.opacity = String(settings.store.videoOpacity);
            updatePlaybackState();
        });
        web.addEventListener("error", () => {
            if (vwState.currentActiveKind !== "web") return;
            clearStageReadyWatchdog();
            retireInactiveStages("web");
            if (vwState.activeWeOverride?.isWebWallGl) {
                const folderKey = vwState.activeWeOverride.folderPath.toLowerCase();
                vwState.failedWebglFolders.add(folderKey);
                const item = vwState.activeSceneItemCache;
                if (item && item.folderPath.toLowerCase() === folderKey && webglFallbackHandler) {
                    webglFallbackHandler(item);
                    return;
                }
            }
            vwState.currentStatus = "error";
            vwState.currentDetail = "Load failed";
            vwState.currentError = "Wallpaper frame failed to load.";
            notifyUi();
        });
        stageHost.appendChild(web);
    } else if (web.parentElement !== stageHost) {
        stageHost.appendChild(web);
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
        stageHost.appendChild(scrim);
    } else if (scrim.parentElement !== stageHost) {
        stageHost.appendChild(scrim);
    }

    if (parallaxNodesChanged) invalidateParallaxElements();
    return { backdrop, video, img, web, scrim };
}

function setStyleProp(el: HTMLElement, prop: "filter" | "transform" | "transition" | "objectPosition" | "background", value: string) {
    if (el.style[prop] !== value) el.style[prop] = value;
}

export function apply() {
    if (!vwState.isPluginRunning || !document.body) return;

    syncGlassMaterialVars();
    const { backdrop, video, img, web, scrim } = ensureDomElements();
    const target = resolveTargetMedia();
    if (target.url !== vwState.currentActiveSource) {
        if (vwState.currentActiveKind === "image") {
            const previousImage = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
            if (previousImage?.complete && previousImage.naturalWidth > 0) captureOutgoingFrame(previousImage);
        } else if (vwState.currentActiveKind === "video") {
            const previousVideo = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
            if (previousVideo && previousVideo.readyState >= 2) captureOutgoingFrame(previousVideo);
        }
    }
    const filterCss = buildFilterCss();
    const transformCss = buildTransformCss();
    const transitionCss = settings.store.fadeTransition
        ? "opacity 520ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.05, 0.9, 0.1, 1.05)"
        : "none";

    vwState.isLivingDriftActive = Boolean(target.livingDrift);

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
    setStyleProp(img, "transform", vwState.isLivingDriftActive ? "none" : transformCss);
    setStyleProp(img, "transition", transitionCss);

    setStyleProp(web, "filter", filterCss);
    setStyleProp(web, "transform", transformCss);
    setStyleProp(web, "transition", transitionCss);

    setStyleProp(scrim, "background", buildScrimStyle());

    if (target.kind === "web") {
        vwState.currentActiveKind = "web";
        vwState.isContainGapVisible = false;
        promoteStageLayer("web");
        if (web.style.display !== "block") web.style.display = "block";

        if (target.url !== vwState.currentActiveSource) {
            const gen = ++vwState.stageTransitionGen;
            vwState.currentActiveSource = target.url;
            vwState.currentError = null;
            vwState.currentLiveFps = null;
            vwState.isSoftwareWebgl = false;
            vwState.contextLostRetries = 0;
            const isWebGl = Boolean(vwState.activeWeOverride?.isWebWallGl);
            webReadyGen = -1;
            if (!isWebGl) vwState.activeSceneLoadId = "";
            vwState.currentResolution = isWebGl ? null : "Live HTML/WebGL";
            const opacity = "0";
            if (web.style.opacity !== opacity) web.style.opacity = opacity;
            if (!settings.store.fadeTransition) retireInactiveStages("web");
            void paintCachedSnapshotBackdrop(getWallpaperSnapshotKey(), target.url);
            vwState.currentStatus = "loading";
            vwState.currentDetail = isWebGl ? "Loading WebGL Scene..." : "Loading WE Web...";
            armStageReadyWatchdog(gen, "web", target.url);
            web.src = target.url;
        } else {
            if (webReadyGen === vwState.stageTransitionGen) {
                retireInactiveStages("web");
                const opacity = String(settings.store.videoOpacity);
                if (web.style.opacity !== opacity) web.style.opacity = opacity;
            } else if (web.style.opacity !== "0") {
                web.style.opacity = "0";
            }
            syncSceneFrameState();
        }
        updatePlaybackState();
        return;
    }

    if (target.kind === "image") {
        vwState.activeSceneLoadId = "";
        webReadyGen = -1;
        vwState.currentActiveKind = "image";
        vwState.isSoftwareWebgl = false;
        promoteStageLayer("image");
        if (img.style.display !== "block") img.style.display = "block";
        syncContainLayout(img, img.naturalWidth, img.naturalHeight);
        if (target.url !== vwState.currentActiveSource) {
            const gen = ++vwState.stageTransitionGen;
            vwState.currentActiveSource = target.url;
            vwState.currentError = null;
            vwState.currentResolution = null;
            vwState.currentLiveFps = null;
            const opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
            if (img.style.opacity !== opacity) img.style.opacity = opacity;
            if (!settings.store.fadeTransition) retireInactiveStages("image");
            vwState.currentStatus = "loading";
            vwState.currentDetail = "Loading...";
            armStageReadyWatchdog(gen, "image", target.url);
            img.src = target.url;
        } else if (img.complete && img.naturalWidth > 0 && !vwState.currentError) {
            retireInactiveStages("image");
            const opacity = String(settings.store.videoOpacity);
            if (img.style.opacity !== opacity) img.style.opacity = opacity;
        }
        updatePlaybackState();
        return;
    }

    vwState.currentActiveKind = "video";
    vwState.activeSceneLoadId = "";
    webReadyGen = -1;
    vwState.isSoftwareWebgl = false;
    promoteStageLayer("video");
    if (!target.url) {
        if (video.style.display !== "none") video.style.display = "none";
    } else if (video.style.display !== "block") {
        video.style.display = "block";
    }
    syncContainLayout(video, video.videoWidth, video.videoHeight);
    if (target.url) discardWarmVideoForSelection(target.url);

    if (target.url !== vwState.currentActiveSource) {
        const gen = ++vwState.stageTransitionGen;
        vwState.currentActiveSource = target.url;
        vwState.currentError = null;
        vwState.currentResolution = null;
        vwState.currentLiveFps = null;

        if (!target.url) {
            clearStageReadyWatchdog();
            if (video.hasAttribute("src")) {
                video.removeAttribute("src");
                video.load();
            }
            retireInactiveStages("video");
            video.style.opacity = "0";
            vwState.currentStatus = "paused";
            vwState.currentDetail = "No video source";
            syncRootAttributes(true);
            syncAmbientLoop(true);
            syncVideoFpsSampler(true);
            syncInteractionPlaybackState(true);
            syncStageRuntimeActivity();
            notifyUi();
            return;
        }

        const opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
        if (video.style.opacity !== opacity) video.style.opacity = opacity;
        if (!settings.store.fadeTransition) retireInactiveStages("video");
        vwState.currentStatus = "loading";
        vwState.currentDetail = "Loading...";
        video.pause();
        video.loop = true;
        video.preload = "auto";
        armStageReadyWatchdog(gen, "video", target.url);
        video.src = target.url;
        video.load();
    } else if (video.readyState >= 2 && !vwState.currentError) {
        retireInactiveStages("video");
        const opacity = String(settings.store.videoOpacity);
        if (video.style.opacity !== opacity) video.style.opacity = opacity;
    }

    updatePlaybackState();
}

export function handleWindowResize() {
    vwState.cachedVw = window.innerWidth || 1;
    vwState.cachedVh = window.innerHeight || 1;
    if (vwState.currentActiveKind === "image") {
        const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
        if (img) syncContainLayout(img, img.naturalWidth, img.naturalHeight);
        return;
    }
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    if (video) syncContainLayout(video, video.videoWidth, video.videoHeight);
}

export function handleWebFrameMessage(ev: MessageEvent) {
    if (!vwState.isPluginRunning || typeof ev.origin !== "string" || !ev.origin.startsWith("http://127.0.0.1:")) return;
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!web?.contentWindow || ev.source !== web.contentWindow) return;
    const data = ev.data;
    if (!data || typeof data !== "object") return;
    const sceneMessage = data.type === "vw:media-control"
        || data.type === "vw:stats"
        || data.type === "vw:snapshot"
        || data.type === "vw:scene-event";
    if (sceneMessage && (!vwState.activeSceneLoadId || data.loadId !== vwState.activeSceneLoadId)) return;

    if (data.type === "vw:media-control" && typeof data.action === "string") {
        dispatchMediaControlAction(data.action);
        return;
    }

    if (data.type === "vw:stats") {
        if (vwState.currentActiveKind !== "web" || !vwState.activeWeOverride?.isWebWallGl) return;
        const fps = Number.isFinite(Number(data.fps)) ? Math.max(0, Math.round(Number(data.fps))) : null;
        if (fps !== vwState.currentLiveFps) {
            vwState.currentLiveFps = fps;
            notifyUi();
        }
        return;
    }

    if (data.type === "vw:snapshot" && typeof data.dataUrl === "string") {
        const snapKey = getWallpaperSnapshotKey();
        if (snapKey && data.dataUrl && Native?.saveWallpaperSnapshot) {
            void Native.saveWallpaperSnapshot(snapKey, data.dataUrl);
        }
        const rgba64 = data.rgba64 instanceof Uint8Array
            ? data.rgba64
            : Array.isArray(data.rgba64)
                ? new Uint8Array(data.rgba64)
                : null;
        if (rgba64 && settings.store.dominantAccentFallback && Native?.analyzeRgbaDominantColor) {
            const colorKey = `${snapKey}:${vwState.currentActiveSource}`;
            if (vwState.analyzedColorKey !== colorKey) {
                vwState.analyzedColorKey = colorKey;
                void Native.analyzeRgbaDominantColor(rgba64, 64, 64).then(res => {
                    if (vwState.isPluginRunning && res?.ok && vwState.analyzedColorKey === colorKey) {
                        if (res.vivid) vwState.extractedDominantColor = res.hex;
                        const synced = updateBackdropLuminanceHysteresis(res.luma, res.lightAngle);
                        if (res.vivid && !synced) syncDynamicAccent();
                    }
                }).catch(() => undefined);
            }
        }
        return;
    }

    if (data.type !== "vw:scene-event") return;

    if (data.status === "ready") {
        if (vwState.currentActiveKind !== "web") return;
        webReadyGen = vwState.stageTransitionGen;
        clearStageReadyWatchdog();
        vwState.contextLostRetries = 0;
        vwState.currentError = null;
        vwState.isSoftwareWebgl = Boolean(data.softRender);
        const w = Number(data.width) || 0;
        const h = Number(data.height) || 0;
        vwState.currentResolution = w > 0 && h > 0 ? `${w}x${h} WebGL` : "Live WebGL";
        retireOutgoingFrame();
        retireInactiveStages("web");
        web.style.opacity = String(settings.store.videoOpacity);
        syncSceneFrameState();
        pushCurrentMediaSnapshot(true);
        updatePlaybackState();
        if (vwState.snapshotCaptureTimer !== null) window.clearTimeout(vwState.snapshotCaptureTimer);
        const snapSource = vwState.currentActiveSource;
        vwState.snapshotCaptureTimer = window.setTimeout(() => {
            vwState.snapshotCaptureTimer = null;
            if (vwState.isPluginRunning && vwState.currentActiveKind === "web" && vwState.currentActiveSource === snapSource && !vwState.cachedPaused) {
                postToWebFrame({ type: "vw:capture" });
            }
        }, 1200);
        return;
    }

    if (data.status === "context-lost" && vwState.activeWeOverride?.isWebWallGl && web && vwState.currentActiveSource && vwState.contextLostRetries < 2) {
        vwState.contextLostRetries++;
        webReadyGen = -1;
        web.style.opacity = "0";
        const reloadUrl = vwState.currentActiveSource;
        window.setTimeout(() => {
            if (vwState.isPluginRunning && vwState.currentActiveKind === "web" && vwState.currentActiveSource === reloadUrl) {
                web.src = reloadUrl;
            }
        }, 300);
        return;
    }

    if (data.status === "error" && vwState.activeWeOverride?.isWebWallGl) {
        clearStageReadyWatchdog();
        const folderKey = vwState.activeWeOverride.folderPath.toLowerCase();
        vwState.failedWebglFolders.add(folderKey);
        const item = vwState.activeSceneItemCache;
        if (item && item.folderPath.toLowerCase() === folderKey && webglFallbackHandler) {
            webglFallbackHandler(item);
            return;
        }
        vwState.currentStatus = "error";
        vwState.currentDetail = "WebGL Error";
        vwState.currentError = typeof data.detail === "string" ? data.detail : "WebGL scene failed to load";
        notifyUi();
    }
}

export function resetStageStateAndDom() {
    vwState.isPluginRunning = false;
    webReadyGen = -1;
    syncStageRuntimeActivity();
    if (outgoingFrameTimer !== null) {
        window.clearTimeout(outgoingFrameTimer);
        outgoingFrameTimer = null;
    }
    outgoingFrame?.remove();
    outgoingFrame = null;
    vwState.loadGeneration++;

    vwState.longTaskObserver?.disconnect();
    vwState.longTaskObserver = null;
    vwState.isUiPressureThrottled = false;
    if (vwState.uiPressureTimer !== null) {
        window.clearTimeout(vwState.uiPressureTimer);
        vwState.uiPressureTimer = null;
    }
    if (vwState.scrollBusyTimer !== null) {
        window.clearTimeout(vwState.scrollBusyTimer);
        vwState.scrollBusyTimer = null;
    }
    if (vwState.parallaxRafId !== null) {
        window.cancelAnimationFrame(vwState.parallaxRafId);
        vwState.parallaxRafId = null;
    }
    vwState.parallaxTargetX = 0;
    vwState.parallaxTargetY = 0;
    vwState.parallaxCurX = 0;
    vwState.parallaxCurY = 0;
    if (vwState.fxRafId !== null) {
        window.cancelAnimationFrame(vwState.fxRafId);
        vwState.fxRafId = null;
    }
    resetInteractionState();
    document.getElementById(SDF_SVG_ID)?.remove();
    restoreGlassMaterialVars();
    vwState.sdfLensesInjected = false;
    vwState.isOverLightBackdrop = false;
    vwState.activeLightAngle = 135;
    if (vwState.activeSlideTimer !== null) {
        window.clearInterval(vwState.activeSlideTimer);
        vwState.activeSlideTimer = null;
    }
    if (vwState.snapshotCaptureTimer !== null) {
        window.clearTimeout(vwState.snapshotCaptureTimer);
        vwState.snapshotCaptureTimer = null;
    }
    vwState.extractedDominantColor = null;
    vwState.analyzedColorKey = "";

    if (vwState.pointerRafId !== null) {
        window.cancelAnimationFrame(vwState.pointerRafId);
        vwState.pointerRafId = null;
    }
    if (vwState.delayedPointerUpTimer !== null) {
        window.clearTimeout(vwState.delayedPointerUpTimer);
        vwState.delayedPointerUpTimer = null;
    }
    if (vwState.focusHandbackTimer !== null) {
        window.clearTimeout(vwState.focusHandbackTimer);
        vwState.focusHandbackTimer = null;
    }
    if (vwState.mediaSyncTimer !== null) {
        window.clearInterval(vwState.mediaSyncTimer);
        vwState.mediaSyncTimer = null;
    }
    if (vwState.occlusionTimer !== null) {
        window.clearInterval(vwState.occlusionTimer);
        vwState.occlusionTimer = null;
    }
    vwState.focusLastHostEl = null;
    vwState.lastMediaSignature = "";
    vwState.lastWebNonTimelineSig = "";
    vwState.cachedSmtcMedia = null;
    vwState.lastOcclusionActive = false;
    vwState.backdropCtx = null;
    vwState.cachedPaused = false;
    void Native?.stopWallpaperEngineNowPlayingWorker?.().catch(() => undefined);

    const sceneAudioEl = document.getElementById(SCENE_AUDIO_ID) as HTMLAudioElement | null;
    if (sceneAudioEl) {
        sceneAudioEl.pause();
        sceneAudioEl.removeAttribute("src");
        sceneAudioEl.load();
        sceneAudioEl.remove();
    }
    vwState.pendingPointerCoords = null;
    vwState.activeSceneItemCache = null;
    vwState.activeSceneLoadId = "";
    vwState.isSoftwareWebgl = false;
    vwState.currentAudioUrl = null;
    vwState.failedWebglFolders.clear();
    void Native?.setWallpaperEngineAudioSync?.(false).catch(() => undefined);

    if (vwState.localBlobUrl) {
        URL.revokeObjectURL(vwState.localBlobUrl);
        vwState.localBlobUrl = null;
    }
    vwState.localMeta = null;
    vwState.libraryPresets = [];
    vwState.activePresetId = null;
    vwState.activeWeOverride = null;
    vwState.activeWeStreamUrl = "";
    vwState.weLastMtime = 0;
    vwState.currentActiveSource = "";
    vwState.currentActiveKind = "video";
    vwState.isSoftwareWebgl = false;
    vwState.currentResolution = null;
    vwState.currentLiveFps = null;
    vwState.currentError = null;
    syncRootAttributes(true);

    if (vwState.weWatchTimer !== null) {
        window.clearInterval(vwState.weWatchTimer);
        vwState.weWatchTimer = null;
    }
    if (vwState.weRotationTimer !== null) {
        window.clearInterval(vwState.weRotationTimer);
        vwState.weRotationTimer = null;
    }
    vwState.weLibraryCache = [];
    vwState.activeRippleCount = 0;
    document.querySelectorAll(".vc-lg-ripple").forEach(n => n.remove());

    if (vwState.ambientTimer !== null) {
        window.clearInterval(vwState.ambientTimer);
        vwState.ambientTimer = null;
    }
    ambientSignature = "";
    ambientTimerInterval = 0;
    retireStageKind = null;
    retireStageDelay = -1;
    lastPlaybackUiSignature = "";
    clearStageReadyWatchdog();
    if (vwState.retireStageTimer !== null) {
        window.clearTimeout(vwState.retireStageTimer);
        vwState.retireStageTimer = null;
    }
    if (vwState.videoFpsTimer !== null) {
        window.clearInterval(vwState.videoFpsTimer);
        vwState.videoFpsTimer = null;
    }

    disposeWarmVideo();

    if (vwState.wePropsSaveTimer !== null) {
        window.clearTimeout(vwState.wePropsSaveTimer);
        vwState.wePropsSaveTimer = null;
    }

    document.getElementById(VIDEO_ID)?.remove();
    document.getElementById(IMAGE_ID)?.remove();
    document.getElementById(WEB_ID)?.remove();
    document.getElementById(BACKDROP_ID)?.remove();
    document.getElementById(SCRIM_ID)?.remove();
    document.getElementById(STAGE_HOST_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(ACCENT_STYLE_ID)?.remove();
    vwState.isLivingDriftActive = false;
}
