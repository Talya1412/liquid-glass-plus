/*
 * Equicord UserPlugin: VideoWallpaper
 * Copyright (c) 2026 Talya1412 & contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import {
    ApplicationCommandInputType,
    ApplicationCommandOptionType,
    findOption
} from "@api/Commands";
import { ImageIcon } from "@components/Icons";
import SettingsPlugin from "@plugins/_core/settings";
import { removeFromArray } from "@utils/misc";
import definePlugin from "@utils/types";
import {
    AccessibilityStore,
    Menu,
    PresenceStore,
    React,
    SpotifyStore,
    StreamerModeStore,
    ThemeStore,
    WindowStore
} from "@webpack/common";
import {
    ensureSdfSvgLenses,
    primeColdBootSurface,
    removeSdfSvgLenses,
    syncGlassMaterialVars,
    syncStandaloneShellState
} from "./vwGlass";
import {
    getUiLang,
    localizeRuntime,
    localizeStatusDetail,
    sendBotMessage,
    tr
} from "./vwI18n";
import {
    clearFxVisuals,
    detectGpuAdapterOnce,
    handleFocusInForHandback,
    handleFocusOutForHandback,
    handleKeyUseForHandback,
    handlePointerDownForScene,
    handlePointerLeaveForScene,
    handlePointerMoveForScene,
    handlePointerUpForScene,
    handleWheelForScene,
    kickParallaxLoop,
    startLongTaskGuard
} from "./vwInteraction";
import {
    pollOverlayOcclusion,
    pushCurrentMediaSnapshot,
    refreshNativeSmtcCache,
    syncAudioSidecarState,
    syncSceneFrameState
} from "./vwMediaBridge";
import { bindSettingsRuntimeHooks, cancelPendingSettingsApply, settings } from "./vwSettings";
import { VideoWallpaperControlDeck, WallpaperEngineSettingsPage } from "./vwControlDeck";
import {
    apply,
    handleWebFrameMessage,
    handleWindowResize,
    resetStageStateAndDom,
    setStageRuntimeActivitySync,
    setWebglFallbackHandler,
    updatePlaybackState
} from "./vwStage";
import { getSnapshot, notifyUi, releaseRuntimeMediaReferences, vwState } from "./vwState";
import { ACCENT_STYLE_ID, Native, type StandaloneMode } from "./vwTypes";

type WeManagerModule = typeof import("./vwWeManager");
let weManagerPromise: Promise<WeManagerModule> | undefined;
let nativeVideoWarmup: Promise<void> | undefined;

function warmNativeVideoRuntime(): Promise<void> {
    if (!nativeVideoWarmup) {
        nativeVideoWarmup = Promise.resolve()
            .then(() => Native?.warmVideoWallpaperRuntime?.(settings.store.weCustomPath))
            .then(() => {})
            .catch(() => { nativeVideoWarmup = undefined; });
    }
    return nativeVideoWarmup;
}

function LazyControlDeck(props: { studio?: boolean; } = {}) {
    React.useEffect(() => {
        void warmNativeVideoRuntime();
    }, []);
    return <VideoWallpaperControlDeck {...props} />;
}

function LazyWallpaperEngineSettingsPage() {
    React.useEffect(() => {
        void warmNativeVideoRuntime();
    }, []);
    return <WallpaperEngineSettingsPage />;
}

function getWeManager() {
    return weManagerPromise || (weManagerPromise = import("./vwWeManager"));
}

const activateLibraryPreset = (...args: Parameters<WeManagerModule["activateLibraryPreset"]>) =>
    getWeManager().then(module => module.activateLibraryPreset(...args));
const checkPluginUpdate = (...args: Parameters<WeManagerModule["checkPluginUpdate"]>) =>
    getWeManager().then(module => module.checkPluginUpdate(...args));
const clearWeOverride = (...args: Parameters<WeManagerModule["clearWeOverride"]>) =>
    getWeManager().then(module => module.clearWeOverride(...args));
const handleVisibilityOrFocusSync = (_event: Event) => {
    if (!vwState.isPluginRunning) return;
    void getWeManager().then(module => {
        module.handleVisibilityOrFocusSync();
        syncBackgroundSyncTimers();
    });
};

function syncBackgroundSyncTimers() {
    const shouldSyncWeb = Boolean(
        vwState.isPluginRunning
        && document.visibilityState !== "hidden"
        && !vwState.cachedPaused
        && vwState.currentActiveKind === "web"
        && (vwState.currentStatus === "playing" || vwState.currentStatus === "paused")
    );
    const shouldSyncMedia = shouldSyncWeb && Boolean(settings.store.weMediaSync);
    const shouldPollOcclusion = shouldSyncWeb && Boolean(vwState.activeWeOverride?.isWebWallGl);

    if (shouldSyncMedia && vwState.mediaSyncTimer === null) {
        vwState.mediaSyncTimer = window.setInterval(() => {
            if (!vwState.isPluginRunning || document.visibilityState === "hidden" || vwState.cachedPaused || vwState.currentActiveKind !== "web" || !settings.store.weMediaSync) return;
            pushCurrentMediaSnapshot(false);
            if (!SpotifyStore?.getTrack?.()) void refreshNativeSmtcCache();
        }, 1800);
    } else if (!shouldSyncMedia && vwState.mediaSyncTimer !== null) {
        window.clearInterval(vwState.mediaSyncTimer);
        vwState.mediaSyncTimer = null;
    }

    if (shouldPollOcclusion && vwState.occlusionTimer === null) {
        vwState.occlusionTimer = window.setInterval(() => {
            if (!vwState.isPluginRunning || document.visibilityState === "hidden" || vwState.cachedPaused || vwState.currentActiveKind !== "web" || !vwState.activeWeOverride?.isWebWallGl) return;
            pollOverlayOcclusion();
        }, 1000);
    } else if (!shouldPollOcclusion && vwState.occlusionTimer !== null) {
        window.clearInterval(vwState.occlusionTimer);
        vwState.occlusionTimer = null;
    }
}

setStageRuntimeActivitySync(syncBackgroundSyncTimers);
const handleWebglRuntimeFallback = (...args: Parameters<WeManagerModule["handleWebglRuntimeFallback"]>) => {
    void getWeManager().then(module => module.handleWebglRuntimeFallback(...args));
};
const loadStoredData = () => getWeManager().then(module => module.loadStoredData());
const reapplyCurrentWeWallpaper = async (...args: Parameters<WeManagerModule["reapplyCurrentWeWallpaper"]>) => {
    await warmNativeVideoRuntime();
    return (await getWeManager()).reapplyCurrentWeWallpaper(...args);
};
const rotateNextWeWallpaper = async (...args: Parameters<WeManagerModule["rotateNextWeWallpaper"]>) => {
    await warmNativeVideoRuntime();
    return (await getWeManager()).rotateNextWeWallpaper(...args);
};
const syncFromWallpaperEngine = async (...args: Parameters<WeManagerModule["syncFromWallpaperEngine"]>) => {
    await warmNativeVideoRuntime();
    return (await getWeManager()).syncFromWallpaperEngine(...args);
};
const syncWeAutoWatcher = () => {
    if (settings.store.weAutoSync) void warmNativeVideoRuntime();
    void getWeManager().then(module => module.syncWeAutoWatcher());
};
const syncWeRotationTimer = () => {
    void getWeManager().then(module => module.syncWeRotationTimer());
};
let accentStateCaptured = false;
let previousAccentToken = "";
let previousAccentPriority = "";
let lastPluginAccentToken: string | null = null;
let previousAccentStyle: { element: HTMLStyleElement; parent: Node; nextSibling: Node | null; text: string; } | null = null;
let accentSyncSignature: string | null = null;

function captureAccentState() {
    const rootStyle = document.documentElement.style;
    previousAccentToken = rootStyle.getPropertyValue("--lg-accent");
    previousAccentPriority = rootStyle.getPropertyPriority("--lg-accent");
    const style = document.getElementById(ACCENT_STYLE_ID) as HTMLStyleElement | null;
    previousAccentStyle = style?.parentNode
        ? { element: style, parent: style.parentNode, nextSibling: style.nextSibling, text: style.textContent || "" }
        : null;
    lastPluginAccentToken = null;
    accentStateCaptured = true;
}

function syncDynamicAccentIfChanged() {
    const themeOverrides = settings.store as typeof settings.store & {
        glassAccentMode?: string;
        customGlassAccent?: string;
        glassPanelGap?: number;
        glassPanelCorners?: number;
    };
    const signature = [
        settings.store.weSyncAccentColor,
        settings.store.dominantAccentFallback,
        settings.store.standaloneGlassShell,
        vwState.activeAccentColor,
        vwState.extractedDominantColor,
        vwState.analyzedColorKey,
        themeOverrides.glassAccentMode,
        themeOverrides.customGlassAccent,
        themeOverrides.glassPanelGap,
        themeOverrides.glassPanelCorners,
        ThemeStore.theme
    ].join("|");
    if (signature === accentSyncSignature) return;
    accentSyncSignature = signature;
    syncGlassMaterialVars();
    const currentToken = document.documentElement.style.getPropertyValue("--lg-accent");
    if (currentToken !== previousAccentToken) lastPluginAccentToken = currentToken;
}

function restoreAccentState() {
    if (accentStateCaptured) {
        const rootStyle = document.documentElement.style;
        const currentToken = rootStyle.getPropertyValue("--lg-accent");
        if (lastPluginAccentToken !== null && currentToken === lastPluginAccentToken) {
            if (previousAccentToken) rootStyle.setProperty("--lg-accent", previousAccentToken, previousAccentPriority);
            else rootStyle.removeProperty("--lg-accent");
        }
        const currentStyle = document.getElementById(ACCENT_STYLE_ID);
        if (previousAccentStyle) {
            if (currentStyle && currentStyle !== previousAccentStyle.element) currentStyle.remove();
            previousAccentStyle.element.textContent = previousAccentStyle.text;
            if (!previousAccentStyle.element.isConnected) {
                const next = previousAccentStyle.nextSibling?.parentNode === previousAccentStyle.parent
                    ? previousAccentStyle.nextSibling
                    : null;
                previousAccentStyle.parent.insertBefore(previousAccentStyle.element, next);
            }
        } else {
            currentStyle?.remove();
        }
    }
    accentStateCaptured = false;
    previousAccentStyle = null;
    lastPluginAccentToken = null;
    accentSyncSignature = null;
}

bindSettingsRuntimeHooks({
    apply,
    updatePlaybackState,
    clearWeOverride,
    reapplyCurrentWeWallpaper,
    syncWeAutoWatcher,
    syncFromWallpaperEngine,
    syncSceneFrameState: () => syncSceneFrameState(),
    syncDynamicAccent: syncDynamicAccentIfChanged,
    syncAudioSidecarState,
    pushCurrentMediaSnapshot,
    syncWeRotationTimer,
    resetParallax: () => kickParallaxLoop(0, 0),
    clearFxTrail: clearFxVisuals,
    syncGlassMaterialVars,
    ensureSdfSvgLenses,
    removeSdfSvgLenses,
    syncStandaloneShellState,
    clearActivePresetId: () => { vwState.activePresetId = null; },
    notifyUi
});

setWebglFallbackHandler(handleWebglRuntimeFallback);

function handleMediaStoreChange() {
    pushCurrentMediaSnapshot(false);
}

function cleanup() {
    vwState.isPluginRunning = false;
    cancelPendingSettingsApply();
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
    vwState.reducedMotionQuery?.removeEventListener("change", updatePlaybackState);
    vwState.reducedMotionQuery = null;
    if (vwState.mediaSyncTimer !== null) {
        window.clearInterval(vwState.mediaSyncTimer);
        vwState.mediaSyncTimer = null;
    }
    if (vwState.occlusionTimer !== null) {
        window.clearInterval(vwState.occlusionTimer);
        vwState.occlusionTimer = null;
    }
    if (vwState.autoUpdateTimer !== null) {
        clearTimeout(vwState.autoUpdateTimer);
        vwState.autoUpdateTimer = null;
    }

    if (Array.isArray(SettingsPlugin?.customEntries)) {
        removeFromArray(SettingsPlugin.customEntries, e => e.key === "equicord_video_wallpaper");
    }
    resetStageStateAndDom();
    releaseRuntimeMediaReferences();
    restoreAccentState();
}

export default definePlugin({
    name: "VideoWallpaper",
    get description() {
        return getUiLang() === "vi"
            ? "Ph\u00E1t video, \u1EA3nh \u0111\u1ED9ng ho\u1EB7c scene Wallpaper Engine ph\u00EDa sau Discord k\u00E8m l\u1EDBp K\u00EDnh \u0110\u1ED9c L\u1EADp, b\u1ED9 l\u1ECDc quang h\u1ECDc v\u00E0 t\u1EF1 t\u1EA1m d\u1EEBng th\u00F4ng minh"
            : "Plays a looping remote, local, or Wallpaper Engine video/preview behind Discord with optical controls, library presets, and smart auto-pause";
    },
    authors: [{ name: "talya1412", id: 935942283214344302n }],
    settings,
    settingsAboutComponent: LazyControlDeck,
    commands: [
        {
            name: "wallpaper",
            description: "Inspect or control VideoWallpaper & Wallpaper Engine live playback / Xem ho\u1EB7c \u0111i\u1EC1u khi\u1EC3n VideoWallpaper & Wallpaper Engine",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [
                {
                    name: "action",
                    description: "Action to run / Thao t\u00E1c c\u1EA7n ch\u1EA1y (status, pause, resume, sync, webgl, living, animated, static)",
                    type: ApplicationCommandOptionType.STRING,
                    required: true,
                    choices: [
                        { label: "Status / Tr\u1EA1ng th\u00E1i", name: "Status / Tr\u1EA1ng th\u00E1i", value: "status" },
                        { label: "Pause / T\u1EA1m d\u1EEBng", name: "Pause / T\u1EA1m d\u1EEBng", value: "pause" },
                        { label: "Resume / Ph\u00E1t ti\u1EBFp", name: "Resume / Ph\u00E1t ti\u1EBFp", value: "resume" },
                        { label: "Sync Wallpaper Engine / \u0110\u1ED3ng b\u1ED9", name: "Sync Wallpaper Engine / \u0110\u1ED3ng b\u1ED9", value: "sync" },
                        { label: "Next Wallpaper / H\u00ECnh n\u1EC1n k\u1EBF ti\u1EBFp", name: "Next Wallpaper / H\u00ECnh n\u1EC1n k\u1EBF ti\u1EBFp", value: "next" },
                        { label: "Mode: Live WebGL / Ch\u1EBF \u0111\u1ED9 Live WebGL", name: "Mode: Live WebGL / Ch\u1EBF \u0111\u1ED9 Live WebGL", value: "webgl" },
                        { label: "Mode: Living 4K / Ch\u1EBF \u0111\u1ED9 Living 4K", name: "Mode: Living 4K / Ch\u1EBF \u0111\u1ED9 Living 4K", value: "living" },
                        { label: "Mode: GIF Loop / Ch\u1EBF \u0111\u1ED9 GIF l\u1EB7p", name: "Mode: GIF Loop / Ch\u1EBF \u0111\u1ED9 GIF l\u1EB7p", value: "animated" },
                        { label: "Mode: Still 4K / Ch\u1EBF \u0111\u1ED9 \u1EA3nh t\u0129nh 4K", name: "Mode: Still 4K / Ch\u1EBF \u0111\u1ED9 \u1EA3nh t\u0129nh 4K", value: "static" }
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
                    if (vwState.activeWeOverride) void reapplyCurrentWeWallpaper(false);
                    sendBotMessage(ctx.channel.id, { content: `Switched Wallpaper Engine scene mode to \`${action}\`.` });
                    return;
                }
                const snap = getSnapshot();
                const title = localizeRuntime(snap.weOverride?.title || snap.localMeta?.name || "Custom Video URL");
                const fpsPart = snap.liveFps != null ? ` @ ${snap.liveFps} FPS` : "";
                const resPart = snap.resolution ? ` (${snap.resolution})` : "";
                const audioPart = snap.audioSyncRunning ? ` | ${tr(getUiLang(), "WASAPI Audio: ON", "\u00C2m thanh WASAPI: B\u1EACT")}` : "";
                sendBotMessage(ctx.channel.id, {
                    content: `**VideoWallpaper**: \`${title}\`${resPart}${fpsPart} - ${localizeStatusDetail(snap.detail, getUiLang())}${audioPart}`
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
                    label={localizeRuntime("Pause Video Wallpaper")}
                    checked={paused}
                    action={() => {
                        settings.store.paused = !paused;
                        updatePlaybackState();
                    }}
                />
                <Menu.MenuCheckboxItem
                    id="video-wallpaper-unfocus-toggle"
                    label={localizeRuntime("Auto-Pause When Unfocused")}
                    checked={pauseWhenUnfocused}
                    action={() => {
                        settings.store.pauseWhenUnfocused = !pauseWhenUnfocused;
                        updatePlaybackState();
                    }}
                />
                <Menu.MenuCheckboxItem
                    id="video-wallpaper-we-autosync-toggle"
                    label={localizeRuntime("Auto-Sync Wallpaper Engine")}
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
                    label={localizeRuntime("Sync from Wallpaper Engine")}
                    action={() => void syncFromWallpaperEngine({ silent: false, forceRefresh: true })}
                />
                <Menu.MenuItem
                    id="video-wallpaper-we-next"
                    label={localizeRuntime("Next Wallpaper Engine Scene")}
                    action={() => void rotateNextWeWallpaper(false)}
                />
                {snap.library.length > 0 && (
                    <Menu.MenuItem id="video-wallpaper-presets" label={localizeRuntime("Saved Video Wallpapers")}>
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
        vwState.isPluginRunning = true;
        captureAccentState();
        primeColdBootSurface();
        if (Array.isArray(SettingsPlugin?.customEntries)) {
            removeFromArray(SettingsPlugin.customEntries, e => e.key === "equicord_video_wallpaper");
            SettingsPlugin.customEntries.push({
                key: "equicord_video_wallpaper",
                title: "VideoWallpaper",
                panelTitle: "VideoWallpaper Studio",
                Component: LazyWallpaperEngineSettingsPage,
                Icon: ImageIcon
            });
        }
        vwState.reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        vwState.reducedMotionQuery.addEventListener("change", updatePlaybackState);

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

        syncBackgroundSyncTimers();

        void loadStoredData().then(async () => {
            if (settings.store.weAudioSync && vwState.activeSceneItemCache?.supportsAudio) {
                await warmNativeVideoRuntime();
                if (vwState.isPluginRunning) void syncAudioSidecarState(true);
            }
        });

        const scheduleIdle = (fn: () => void, fallbackMs: number) => {
            const w = window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number; }) => number; };
            if (typeof w.requestIdleCallback === "function") {
                w.requestIdleCallback(fn, { timeout: fallbackMs + 1200 });
            } else {
                window.setTimeout(fn, fallbackMs);
            }
        };

        const init = () => {
            if (!vwState.isPluginRunning) return;
            vwState.cachedVw = window.innerWidth || 1;
            vwState.cachedVh = window.innerHeight || 1;
            syncGlassMaterialVars();
            syncWeRotationTimer();

            // Defer heavy GPU / WASM / Steam disk scans until Discord finishes initial layout paint.
            scheduleIdle(() => {
                if (!vwState.isPluginRunning) return;
                detectGpuAdapterOnce();
                if (settings.store.enableSdfRefraction) void ensureSdfSvgLenses();
                syncWeAutoWatcher();
            }, 900);

            if (settings.store.autoCheckUpdates !== false) {
                vwState.autoUpdateTimer = window.setTimeout(() => {
                    vwState.autoUpdateTimer = null;
                    if (vwState.isPluginRunning) {
                        void checkPluginUpdate(true);
                    }
                }, 8500);
            }
        };

        if (document.body) init();
        else document.addEventListener("DOMContentLoaded", init, { once: true });
    },

    stop: cleanup
});
