/*
 * Equicord UserPlugin: VideoWallpaper (Plugin Settings Schema & Late-Bound Callbacks)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";
import { localizeSettingDefs, setUiLangResolver } from "./vwI18n";
import { ACCENT_STYLE_ID, DEFAULT_VIDEO_URL, MATERIAL_STYLE_ID, STYLE_ID } from "./vwTypes";

export interface SettingsRuntimeHooks {
    apply: () => void;
    updatePlaybackState: () => void;
    clearWeOverride: (silent?: boolean) => Promise<unknown>;
    reapplyCurrentWeWallpaper: (silent?: boolean) => Promise<boolean>;
    syncWeAutoWatcher: () => void;
    syncFromWallpaperEngine: (opts?: { silent?: boolean; forceRefresh?: boolean; }) => Promise<boolean>;
    syncSceneFrameState: () => void;
    syncDynamicAccent: () => void;
    syncAudioSidecarState: (pushToScene?: boolean) => Promise<void>;
    pushCurrentMediaSnapshot: (force?: boolean) => void;
    syncWeRotationTimer: () => void;
    resetParallax: () => void;
    clearFxTrail: () => void;
    syncGlassMaterialVars: () => void;
    ensureSdfSvgLenses: () => Promise<void>;
    removeSdfSvgLenses: () => void;
    syncStandaloneShellState: () => void;
    clearActivePresetId: () => void;
    notifyUi: () => void;
}

const noop = () => {};
const noopAsync = async () => false;
let scheduledApplyFrame: number | null = null;
let scheduledSceneFrame: number | null = null;
let glassRuntimeObserver: MutationObserver | null = null;
let autoAccentCss: string | null = null;
let manualAccentCss: string | null = null;
let materialVarsCss: string | null = null;
let observedAccentElement: HTMLStyleElement | null = null;
let observedMaterialElement: HTMLStyleElement | null = null;

function scheduleApply() {
    if (scheduledApplyFrame !== null) return;
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
        hooks.apply();
        return;
    }
    scheduledApplyFrame = window.requestAnimationFrame(() => {
        scheduledApplyFrame = null;
        hooks.apply();
    });
}

function scheduleSceneFrameSync() {
    if (scheduledSceneFrame !== null) return;
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
        hooks.syncSceneFrameState();
        return;
    }
    scheduledSceneFrame = window.requestAnimationFrame(() => {
        scheduledSceneFrame = null;
        hooks.syncSceneFrameState();
    });
}

function applyGlassAccentOverride() {
    if (typeof document === "undefined" || !document.head || !document.getElementById(STYLE_ID)) return;
    const existing = document.getElementById(ACCENT_STYLE_ID) as HTMLStyleElement | null;
    if (settings.store.glassAccentMode === "custom") {
        const raw = String(settings.store.customGlassAccent || "#0071e3").trim();
        const accent = /^#[0-9a-f]{6}$/i.test(raw) ? raw : "#0071e3";
        const style = existing || document.createElement("style");
        if (!style.id) {
            style.id = ACCENT_STYLE_ID;
            document.head.appendChild(style);
        }
        const currentCss = style.textContent || "";
        if (currentCss !== manualAccentCss && currentCss.trim()) autoAccentCss = currentCss;
        const css = `html:root:root { --lg-accent: ${accent} !important; }`;
        if (currentCss !== css) style.textContent = css;
        manualAccentCss = css;
        return;
    }

    if (existing && manualAccentCss && (existing.textContent || "") === manualAccentCss) {
        if (autoAccentCss) existing.textContent = autoAccentCss;
        else existing.remove();
    }
    autoAccentCss = null;
    manualAccentCss = null;
}

function applyGlassMaterialOverrides() {
    if (typeof document === "undefined" || !document.getElementById(STYLE_ID)) return;
    const style = document.getElementById(MATERIAL_STYLE_ID) as HTMLStyleElement | null;
    if (!style) return;
    const currentCss = style.textContent || "";
    const baseCss = materialVarsCss && currentCss.endsWith(materialVarsCss)
        ? currentCss.slice(0, -materialVarsCss.length)
        : currentCss;
    const gap = Math.max(0, Math.min(16, Number(settings.store.glassPanelGap) || 0));
    const corners = Math.max(8, Math.min(30, Number(settings.store.glassPanelCorners) || 22));
    const varsCss = `\nhtml:root:root { --lg-gap: ${gap}px !important; --lg-corners: ${corners}px !important; }`;
    if (currentCss !== `${baseCss}${varsCss}`) style.textContent = `${baseCss}${varsCss}`;
    materialVarsCss = varsCss;
}

function syncGlassRuntimeOverrides() {
    applyGlassAccentOverride();
    applyGlassMaterialOverrides();
}

function observeGlassRuntime() {
    if (glassRuntimeObserver || typeof document === "undefined" || !document.head || typeof MutationObserver === "undefined") return;
    glassRuntimeObserver = new MutationObserver(() => {
        if (!document.getElementById(STYLE_ID)) {
            autoAccentCss = null;
            manualAccentCss = null;
            materialVarsCss = null;
            observedAccentElement = null;
            observedMaterialElement = null;
            return;
        }
        const accent = document.getElementById(ACCENT_STYLE_ID) as HTMLStyleElement | null;
        if (accent && accent !== observedAccentElement) {
            observedAccentElement = accent;
            glassRuntimeObserver?.observe(accent, { childList: true, characterData: true, subtree: true });
        } else if (!accent) {
            observedAccentElement = null;
        }
        const material = document.getElementById(MATERIAL_STYLE_ID) as HTMLStyleElement | null;
        if (material && material !== observedMaterialElement) {
            observedMaterialElement = material;
            glassRuntimeObserver?.observe(material, { childList: true, characterData: true, subtree: true });
        } else if (!material) {
            observedMaterialElement = null;
        }
        syncGlassRuntimeOverrides();
    });
    glassRuntimeObserver.observe(document.head, { childList: true });
}

export function cancelPendingSettingsApply() {
    if (scheduledApplyFrame === null) return;
    window.cancelAnimationFrame(scheduledApplyFrame);
    scheduledApplyFrame = null;
}

const hooks: SettingsRuntimeHooks = {
    apply: noop,
    updatePlaybackState: noop,
    clearWeOverride: async () => {},
    reapplyCurrentWeWallpaper: noopAsync,
    syncWeAutoWatcher: noop,
    syncFromWallpaperEngine: noopAsync,
    syncSceneFrameState: noop,
    syncDynamicAccent: noop,
    syncAudioSidecarState: async () => {},
    pushCurrentMediaSnapshot: noop,
    syncWeRotationTimer: noop,
    resetParallax: noop,
    clearFxTrail: noop,
    syncGlassMaterialVars: noop,
    ensureSdfSvgLenses: async () => {},
    removeSdfSvgLenses: noop,
    syncStandaloneShellState: noop,
    clearActivePresetId: noop,
    notifyUi: noop
};

/** Bind runtime subsystems to settings onChange callbacks after module initialization. */
export function bindSettingsRuntimeHooks(next: SettingsRuntimeHooks) {
    Object.assign(hooks, next, {
        syncDynamicAccent: () => {
            next.syncDynamicAccent();
            applyGlassAccentOverride();
        },
        syncGlassMaterialVars: () => {
            next.syncGlassMaterialVars();
            applyGlassMaterialOverrides();
        }
    });
    observeGlassRuntime();
}

export const settings = definePluginSettings({
    videoUrl: {
        type: OptionType.STRING,
        description: "Direct URL to the looping video file (mp4/webm/ogg) for Dark mode and fallback",
        default: DEFAULT_VIDEO_URL,
        onChange: () => {
            hooks.clearActivePresetId();
            void hooks.clearWeOverride(true);
            hooks.apply();
        }
    },
    lightVideoUrl: {
        type: OptionType.STRING,
        hidden: true,
        description: "Optional separate video URL when Discord is in Light theme (leave empty to reuse main video)",
        default: "",
        onChange: () => {
            hooks.clearActivePresetId();
            void hooks.clearWeOverride(true);
            hooks.apply();
        }
    },
    performanceProfile: {
        type: OptionType.SELECT,
        description: "Unified GPU / Graphics preset (auto-tunes WebGL FPS, resolution scale, particles & shaders)",
        options: [
            { label: "Eco (15 FPS - Lowest GPU/Battery)", value: "performance" },
            { label: "Balanced (30 FPS - Smooth & Cool, Recommended)", value: "balanced", default: true },
            { label: "Ultra (60 FPS - Full Resolution & Effects)", value: "ultra" },
            { label: "Custom (Keep Advanced Sliders)", value: "custom" }
        ],
        onChange: () => {
            const p = settings.store.performanceProfile;
            if (p === "performance" || p === "balanced" || p === "ultra") {
                applyWebGlProfile(p);
                scheduleSceneFrameSync();
                hooks.syncGlassMaterialVars();
                hooks.notifyUi();
            }
        }
    },
    motionPreset: {
        type: OptionType.SELECT,
        description: "Unified Motion & Glass Optical FX preset (parallax, cursor ripples, trails & edge refraction)",
        options: [
            { label: "Off (Static Crisp Glass)", value: "off" },
            { label: "Minimal (Click Ripples Only)", value: "minimal" },
            { label: "Prism (Subtle Parallax + Optical Ripples, Recommended)", value: "prism", default: true },
            { label: "Vivid (Full Parallax + Comet Trail + WASM SDF Lens)", value: "vivid" }
        ],
        onChange: () => {
            const m = settings.store.motionPreset;
            if (m === "off" || m === "minimal" || m === "prism" || m === "vivid") {
                applyMotionPreset(m);
            }
        }
    },
    brightness: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Video brightness (lower values improve text legibility over glass)",
        markers: [0.25, 0.4, 0.55, 0.7, 0.85, 1.0, 1.15],
        default: 0.7,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    contrast: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Video contrast",
        markers: [0.75, 0.9, 1.0, 1.1, 1.25, 1.4],
        default: 1.0,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    saturate: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Video color saturation (0 = monochrome, 1.05 = natural vivid)",
        markers: [0, 0.5, 0.85, 1.05, 1.3, 1.6],
        default: 1.05,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    hueRotate: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Hue shift (0 to 360 deg) to harmonize with your accent color",
        markers: [0, 60, 120, 180, 240, 300, 360],
        default: 0,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    blur: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Pre-blur on the video (px) for a softer ambient backdrop",
        markers: [0, 2, 4, 8, 12, 16, 20],
        default: 0,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    videoOpacity: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Video layer opacity (lower values blend the static wallpaper underneath)",
        markers: [0.2, 0.4, 0.6, 0.8, 1.0],
        default: 1.0,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    tintOpacity: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Adaptive dark/light scrim over the video for extra readability",
        markers: [0, 0.1, 0.2, 0.35, 0.5, 0.6],
        default: 0,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    vignette: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Subtle radial vignette around screen edges so sidebars and dock pop",
        markers: [0, 0.12, 0.24, 0.36, 0.5, 0.65],
        default: 0.18,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    playbackRate: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Playback speed (0.5x to 0.8x creates a calm ambient slow-motion loop)",
        markers: [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0],
        default: 1.0,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    wallpaperVolume: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Background wallpaper audio volume (0 = muted default)",
        markers: [0, 0.15, 0.35, 0.6, 1.0],
        default: 0,
        stickToMarkers: false,
        onChange: () => hooks.updatePlaybackState()
    },
    scale: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Zoom / overscan crop (useful for hiding black bars or corner watermarks)",
        markers: [1.0, 1.05, 1.1, 1.15, 1.25],
        default: 1.0,
        stickToMarkers: false,
        onChange: scheduleApply
    },
    mirror: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Mirror video horizontally (useful to position focal subjects away from sidebars)",
        default: false,
        onChange: scheduleApply
    },
    fitMode: {
        type: OptionType.SELECT,
        hidden: true,
        description: "How the video fills the Discord window",
        options: [
            { label: "Cover - Full Screen (Recommended)", value: "cover", default: true },
            { label: "Contain - Fit Inside (Ambient Glow)", value: "contain" },
            { label: "Stretch - Fill Exact Bounds", value: "fill" }
        ],
        onChange: () => hooks.apply()
    },
    objectPosition: {
        type: OptionType.SELECT,
        hidden: true,
        description: "Focal alignment when cropping with Cover fit mode",
        options: [
            { label: "Center", value: "center", default: true },
            { label: "Top", value: "top" },
            { label: "Bottom", value: "bottom" },
            { label: "Left", value: "left" },
            { label: "Right", value: "right" }
        ],
        onChange: () => hooks.apply()
    },
    fadeTransition: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Smoothly fade in the video over the static wallpaper once buffered",
        default: true,
        onChange: () => hooks.apply()
    },
    pauseWhenUnfocused: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Automatically pause video playback when Discord is unfocused or minimized",
        default: true,
        onChange: () => hooks.updatePlaybackState()
    },
    pauseDuringFullscreen: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Automatically pause background video when watching a fullscreen stream or video",
        default: true,
        onChange: () => hooks.updatePlaybackState()
    },
    pauseDuringStreamerMode: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Automatically pause background wallpaper when Discord Streamer Mode is active",
        default: false,
        onChange: () => hooks.updatePlaybackState()
    },
    respectReducedMotion: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Pause video playback when Discord or OS Reduce Motion is enabled",
        default: true,
        onChange: () => hooks.updatePlaybackState()
    },
    paused: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Manually pause the video wallpaper",
        default: false,
        onChange: () => hooks.updatePlaybackState()
    },
    weAutoSync: {
        type: OptionType.BOOLEAN,
        description: "Auto-sync wallpaper whenever your active Wallpaper Engine wallpaper changes",
        default: false,
        onChange: () => {
            hooks.syncWeAutoWatcher();
            if (settings.store.weAutoSync) {
                void hooks.syncFromWallpaperEngine({ silent: false, forceRefresh: true });
            }
        }
    },
    weAllowScenePreview: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Allow syncing Scene / Web Wallpaper Engine wallpapers (real-time WebGL engine or preview fallback)",
        default: true,
        onChange: () => {
            void hooks.reapplyCurrentWeWallpaper(true);
        }
    },
    weSceneMode: {
        type: OptionType.SELECT,
        hidden: true,
        description: "How Shader / Interactive Scene wallpapers are rendered inside Discord",
        options: [
            { label: "Live WebGL - Interactive Shaders & Motion (Recommended)", value: "webgl", default: true },
            { label: "Living 4K - Low-CPU Embedded MP4 / Artwork Motion", value: "living" },
            { label: "Animated Loop - preview.gif Animation", value: "animated" },
            { label: "Static 4K - Full-Res Artwork Only", value: "static" }
        ],
        onChange: () => {
            void hooks.reapplyCurrentWeWallpaper(true);
        }
    },
    webglFps: {
        type: OptionType.SELECT,
        hidden: true,
        description: "Frame rate limit for Live WebGL & Web wallpapers (lower FPS reduces GPU load)",
        options: [
            { label: "60 FPS (Smooth)", value: 60 },
            { label: "30 FPS (Balanced GPU)", value: 30, default: true },
            { label: "15 FPS (Power Saver)", value: 15 }
        ],
        onChange: scheduleSceneFrameSync
    },
    webglRenderScale: {
        type: OptionType.SELECT,
        hidden: true,
        description: "Internal rendering scale (DPR) for Live WebGL Scene wallpapers",
        options: [
            { label: "Auto (Display DPR)", value: 0 },
            { label: "1.0x (Standard HD)", value: 1 },
            { label: "0.75x (Eco Performance)", value: 0.75, default: true },
            { label: "1.5x (Sharp HiDPI)", value: 1.5 },
            { label: "2.0x (Ultra Crisp)", value: 2 }
        ],
        onChange: scheduleSceneFrameSync
    },
    webglVideoTexScale: {
        type: OptionType.SELECT,
        hidden: true,
        description: "Resolution scale for embedded video textures inside WebGL Scene wallpapers",
        options: [
            { label: "Auto (Adaptive)", value: 0 },
            { label: "1.0x (Original Quality)", value: 1 },
            { label: "0.75x (Balanced VRAM)", value: 0.75, default: true },
            { label: "0.5x (Half Resolution Eco)", value: 0.5 }
        ],
        onChange: scheduleSceneFrameSync
    },
    webglParticles: {
        type: OptionType.SELECT,
        hidden: true,
        description: "Particle density for Live WebGL Scene wallpapers (snow, embers, bokeh)",
        options: [
            { label: "High (Original)", value: "high" },
            { label: "Medium", value: "medium", default: true },
            { label: "Low", value: "low" },
            { label: "Off", value: "off" }
        ],
        onChange: scheduleSceneFrameSync
    },
    webglPostProcessing: {
        type: OptionType.SELECT,
        hidden: true,
        description: "Bloom & post-processing shader quality for Live WebGL Scene wallpapers",
        options: [
            { label: "High (Full Effects)", value: "high" },
            { label: "Medium", value: "medium", default: true },
            { label: "Low", value: "low" },
            { label: "Off (Fastest)", value: "off" }
        ],
        onChange: scheduleSceneFrameSync
    },
    webglAntiAliasing: {
        type: OptionType.SELECT,
        hidden: true,
        description: "Anti-aliasing mode for Live WebGL Scene wallpapers",
        options: [
            { label: "Off (Fastest)", value: "off", default: true },
            { label: "FXAA (Smooth Edges)", value: "fxaa" },
            { label: "MSAA 2x (Crisp Geometry)", value: "msaa2" }
        ],
        onChange: scheduleSceneFrameSync
    },
    weSyncAccentColor: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Sync Liquid Glass+ accent color (--lg-accent) from each wallpaper's WE schemecolor",
        default: true,
        onChange: () => hooks.syncDynamicAccent()
    },
    weAudioSync: {
        type: OptionType.BOOLEAN,
        description: "Capture real Windows desktop audio via Rust WASAPI loopback for audio-reactive scenes",
        default: true,
        onChange: () => {
            void hooks.syncAudioSidecarState(true);
        }
    },
    weMediaSync: {
        type: OptionType.BOOLEAN,
        description: "Forward Spotify / Discord Now Playing track, album cover, and playback state to WE wallpapers",
        default: true,
        onChange: () => hooks.pushCurrentMediaSnapshot(true)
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
        onChange: () => hooks.syncWeRotationTimer()
    },
    weRotationShuffle: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Pick random non-repeating wallpapers when auto-rotating",
        default: true
    },
    weRotationFavoritesOnly: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Rotate only across starred Wallpaper Engine favorites (when available)",
        default: false
    },
    parallaxDepth: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Subtle 3D mouse-driven depth parallax for background wallpapers (0 = off, best GPU performance)",
        markers: [0, 0.5, 1.0, 1.5, 2.5, 3.5],
        default: 0,
        stickToMarkers: false,
        onChange: () => {
            if (Number(settings.store.parallaxDepth) <= 0) hooks.resetParallax();
            scheduleApply();
        }
    },
    cursorFx: {
        type: OptionType.SELECT,
        hidden: true,
        description: "Optical cursor feedback overlay over Discord",
        options: [
            { label: "Optical Click Ripple", value: "ripple", default: true },
            { label: "Luminous Comet Trail", value: "trail" },
            { label: "Ripple + Comet Trail", value: "both" },
            { label: "Off", value: "off" }
        ],
        onChange: () => {
            const m = settings.store.cursorFx;
            if (m !== "trail" && m !== "both") hooks.clearFxTrail();
        }
    },
    liveUiGuard: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Auto-throttle WebGL scene FPS briefly during Discord main-thread stalls or fast scrolling",
        default: true
    },
    dominantAccentFallback: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Extract vibrant Liquid Glass accent color via Rust WASM from wallpaper frames when WE schemecolor is missing",
        default: true,
        onChange: () => hooks.syncDynamicAccent()
    },
    glassMaterial: {
        type: OptionType.SELECT,
        description: "Apple Liquid Glass surface material: Regular (readability-first frosted lens) or Clear (high-transparency media glass)",
        options: [
            { label: "Regular - Balanced Frosted Lens (Recommended)", value: "regular", default: true },
            { label: "Clear - High-Transparency Media Glass", value: "clear" }
        ],
        onChange: () => hooks.syncGlassMaterialVars()
    },
    glassAccentMode: {
        type: OptionType.SELECT,
        description: "Use Wallpaper Engine accent colors automatically or set a custom Liquid Glass+ accent",
        options: [
            { label: "Automatic (Recommended)", value: "auto", default: true },
            { label: "Custom", value: "custom" }
        ],
        default: "auto",
        onChange: () => hooks.syncDynamicAccent()
    },
    customGlassAccent: {
        type: OptionType.STRING,
        hidden: true,
        description: "Custom Liquid Glass+ accent color in #RRGGBB format",
        default: "#0071e3",
        onChange: () => hooks.syncDynamicAccent()
    },
    glassPanelGap: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Liquid Glass+ spacing between floating panels in pixels",
        markers: [0, 4, 6, 9, 12, 16],
        default: 9,
        stickToMarkers: false,
        onChange: () => hooks.syncGlassMaterialVars()
    },
    glassPanelCorners: {
        type: OptionType.SLIDER,
        hidden: true,
        description: "Liquid Glass+ corner radius for floating panels in pixels",
        markers: [8, 12, 16, 20, 22, 26, 30],
        default: 22,
        stickToMarkers: false,
        onChange: () => hooks.syncGlassMaterialVars()
    },
    enableSdfRefraction: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Enable Rust WASM SVG edge-refraction lenses on glass pills and menus (disabling greatly improves GPU performance)",
        default: false,
        onChange: () => {
            if (settings.store.enableSdfRefraction) {
                void hooks.ensureSdfSvgLenses();
            } else {
                hooks.removeSdfSvgLenses();
            }
        }
    },
    enableClickRipple: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Show a tactile chromatic shockwave ripple on Discord UI & Control Deck clicks",
        default: true
    },
    weMonitor: {
        type: OptionType.STRING,
        hidden: true,
        description: "Target Wallpaper Engine monitor ID (leave as 'auto' or set e.g. Monitor0, Monitor1)",
        default: "auto"
    },
    weCustomPath: {
        type: OptionType.STRING,
        description: "Optional custom path to Wallpaper Engine folder or config.json (leave blank for Steam auto-detect)",
        default: ""
    },
    extraScanPaths: {
        type: OptionType.STRING,
        hidden: true,
        description: "Optional extra folders or media files to scan (separated by ';' or newline)",
        default: ""
    },
    crawlAllUserPaths: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Crawl all standard user folders (Videos, Pictures, Downloads, Desktop, OneDrive, Lively/Sucrose) for loose videos & images",
        default: false
    },
    standaloneGlassShell: {
        type: OptionType.SELECT,
        description: "Built-in Liquid Glass UI transparency when no external glass theme is enabled",
        options: [
            { label: "Auto - Enable automatically when no transparent theme is active (Recommended)", value: "auto", default: true },
            { label: "Force On - Always apply built-in frosted glass panels", value: "on" },
            { label: "Off - Wallpaper only (use your own custom theme)", value: "off" }
        ],
        onChange: () => {
            hooks.syncStandaloneShellState();
            hooks.notifyUi();
        }
    },
    uiLanguage: {
        type: OptionType.SELECT,
        description: "Control Deck interface & hover guide language (Auto follows Discord locale, or force English / Ti\u1EBFng Vi\u1EC7t)",
        options: [
            { label: "Auto (System / Discord Locale)", value: "auto", default: true },
            { label: "English", value: "en" },
            { label: "Ti\u1EBFng Vi\u1EC7t (Vietnamese)", value: "vi" }
        ],
        onChange: () => hooks.notifyUi()
    },
    autoCheckUpdates: {
        type: OptionType.BOOLEAN,
        description: "Automatically check GitHub Releases for VideoWallpaper & Liquid Glass+ updates on startup",
        default: true
    },
    autoInstallUpdates: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Automatically download, rebuild Equicord, and restart Discord when a new update is found",
        default: false
    },
    equicordDir: {
        type: OptionType.STRING,
        description: "Optional path to local Equicord/Vencord repository folder for 1-click self-update rebuilds (auto-detected if blank)",
        default: ""
    }
});

export type WebGlProfile = "performance" | "balanced" | "ultra";
export type MotionPreset = "off" | "minimal" | "prism" | "vivid";

export function applyWebGlProfile(profile: WebGlProfile) {
    const values = {
        performance: { fps: 15, renderScale: 0.75, videoTexScale: 0.5, particles: "low", postProcessing: "off", antiAliasing: "off", sdf: false },
        balanced: { fps: 30, renderScale: 0.75, videoTexScale: 0.75, particles: "medium", postProcessing: "medium", antiAliasing: "fxaa", sdf: false },
        ultra: { fps: 60, renderScale: 1.5, videoTexScale: 1, particles: "high", postProcessing: "high", antiAliasing: "msaa2", sdf: true }
    } as const;
    const value = values[profile];
    settings.store.performanceProfile = profile;
    settings.store.webglFps = value.fps;
    settings.store.webglRenderScale = value.renderScale;
    settings.store.webglVideoTexScale = value.videoTexScale;
    settings.store.webglParticles = value.particles;
    settings.store.webglPostProcessing = value.postProcessing;
    settings.store.webglAntiAliasing = value.antiAliasing;
    settings.store.enableSdfRefraction = value.sdf;
    if (value.sdf) void hooks.ensureSdfSvgLenses();
    else hooks.removeSdfSvgLenses();
}

export function applyMotionPreset(preset: MotionPreset) {
    settings.store.motionPreset = preset;
    if (preset === "off") {
        settings.store.parallaxDepth = 0;
        settings.store.cursorFx = "off";
        settings.store.enableClickRipple = false;
        settings.store.enableSdfRefraction = false;
        settings.store.fadeTransition = false;
        hooks.resetParallax();
        hooks.clearFxTrail();
        hooks.removeSdfSvgLenses();
    } else if (preset === "minimal") {
        settings.store.parallaxDepth = 0;
        settings.store.cursorFx = "ripple";
        settings.store.enableClickRipple = true;
        settings.store.enableSdfRefraction = false;
        settings.store.fadeTransition = true;
        hooks.resetParallax();
        hooks.clearFxTrail();
        hooks.removeSdfSvgLenses();
    } else if (preset === "prism") {
        settings.store.parallaxDepth = 0.8;
        settings.store.cursorFx = "ripple";
        settings.store.enableClickRipple = true;
        settings.store.enableSdfRefraction = false;
        settings.store.fadeTransition = true;
        hooks.clearFxTrail();
        hooks.removeSdfSvgLenses();
    } else {
        settings.store.parallaxDepth = 1.6;
        settings.store.cursorFx = "both";
        settings.store.enableClickRipple = true;
        settings.store.enableSdfRefraction = true;
        settings.store.fadeTransition = true;
        void hooks.ensureSdfSvgLenses();
    }
    scheduleApply();
    hooks.notifyUi();
}

setUiLangResolver(() => settings.store.uiLanguage || "auto");
localizeSettingDefs(settings);

export type VwSettingsSnapshot = typeof settings.store;
