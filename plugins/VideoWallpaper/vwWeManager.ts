/*
 * Equicord UserPlugin: VideoWallpaper (Wallpaper Engine Sync, Properties, Library & Presets)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import type { WallpaperEngineItem } from "./native";
import { paintCachedSnapshotBackdrop, syncDynamicAccent, syncGlassMaterialVars } from "./vwGlass";
import { showToast } from "./vwI18n";
import {
    getEffectiveVolume,
    getWebWallGlFit,
    getWebWallGlOptions,
    postToWebFrame,
    shouldPause,
    syncSceneFrameState
} from "./vwMediaBridge";
import { DEFAULT_FILTERS } from "./vwPresets";
import { settings } from "./vwSettings";
import { apply, ensureDomElements, syncSlideTimer, updatePlaybackState } from "./vwStage";
import {
    applyFilterValues,
    captureFilters,
    getEffectiveWeRawProperties,
    notifyUi,
    toWireProps,
    vwState
} from "./vwState";
import {
    LIBRARY_KEY,
    LOCAL_VIDEO_LIBRARY_PREFIX,
    LOCAL_VIDEO_KEY,
    Native,
    WE_FAVORITES_KEY,
    WE_PROP_OVERRIDES_KEY,
    WE_SYNC_KEY,
    VW_PLUGIN_VERSION,
    type ExportablePreset,
    type LibraryPreset,
    type StageKind,
    type StoredLocalVideo,
    type StoredWeOverride
} from "./vwTypes";

let weWatcherInFlight = false;
let weWatcherFailureCount = 0;
let weWatcherBackoffUntil = 0;
let propertySyncFrame: number | null = null;
let propertyAccentDirty = false;

export type SteamWorkshopDownloadState = "busy" | "waiting" | "downloading" | "installed";

export interface SteamWorkshopDownloadInfo {
    state: SteamWorkshopDownloadState;
    folderPath?: string;
}

const steamWorkshopDownloadStates = new Map<string, SteamWorkshopDownloadInfo>();
const steamWorkshopPollTimers = new Map<string, number>();

function localVideoKey(id: string) {
    return `${LOCAL_VIDEO_LIBRARY_PREFIX}${id}`;
}

function createLocalVideoId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function removeUnreferencedLocalVideo(id: string) {
    if (vwState.localVideoId === id || vwState.libraryPresets.some(item => item.kind === "local" && item.localVideoId === id)) return;
    await DataStore.del(localVideoKey(id));
}

function setSteamWorkshopDownloadState(id: string, info: SteamWorkshopDownloadInfo | null) {
    const current = steamWorkshopDownloadStates.get(id);
    if (info) {
        if (current?.state === info.state && current.folderPath === info.folderPath) return;
        steamWorkshopDownloadStates.set(id, info);
    } else {
        if (!steamWorkshopDownloadStates.has(id)) return;
        steamWorkshopDownloadStates.delete(id);
    }
    notifyUi();
}

export function getSteamWorkshopDownloadStates(): Record<string, SteamWorkshopDownloadInfo> {
    return Object.fromEntries(steamWorkshopDownloadStates.entries());
}

export function clearSteamWorkshopDownloadState(id: string) {
    const timer = steamWorkshopPollTimers.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    steamWorkshopPollTimers.delete(id);
    setSteamWorkshopDownloadState(id, null);
}

/** Polls independently from the workshop tab so tab switches do not cancel Steam auto-import. */
export function watchSteamWorkshopDownload(id: string, title: string, customPath: string) {
    const oldTimer = steamWorkshopPollTimers.get(id);
    if (oldTimer !== undefined) window.clearTimeout(oldTimer);
    setSteamWorkshopDownloadState(id, { state: "waiting" });

    const poll = async (attempt: number) => {
        if (attempt >= 120 || !Native?.getSteamWorkshopDownloadStatus) {
            steamWorkshopPollTimers.delete(id);
            setSteamWorkshopDownloadState(id, null);
            return;
        }
        try {
            const status = await Native.getSteamWorkshopDownloadStatus(id, customPath);
            if (status?.status === "installed" && status.folderPath) {
                steamWorkshopPollTimers.delete(id);
                setSteamWorkshopDownloadState(id, { state: "installed", folderPath: status.folderPath });
                try {
                    if (Native.resolveWallpaperEngineMediaUrl) {
                        const resolved = await Native.resolveWallpaperEngineMediaUrl(status.folderPath, customPath, settings.store.weMonitor);
                        if (resolved?.ok && resolved.item) {
                            await applyWallpaperEngineItem(resolved.item, false);
                            showToast({
                                text: `Applied downloaded wallpaper: ${title || resolved.item.title}`,
                                variant: "success"
                            });
                        }
                    }
                } catch (error) {
                    showToast({ text: String(error), variant: "critical" });
                }
                return;
            }
            if (status?.status === "downloading") setSteamWorkshopDownloadState(id, { state: "downloading" });
        } catch {
            // Keep polling through transient Steam helper errors.
        }
        const timer = window.setTimeout(() => void poll(attempt + 1), 1500);
        steamWorkshopPollTimers.set(id, timer);
    };

    const timer = window.setTimeout(() => void poll(0), 1500);
    steamWorkshopPollTimers.set(id, timer);
}

function queuePropertySync() {
    if (propertySyncFrame !== null) return;
    const flush = () => {
        propertySyncFrame = null;
        const merged = getEffectiveWeRawProperties();
        if (merged) {
            if (vwState.activeWeOverride?.isWebWallGl) {
                postToWebFrame({ type: "vw:props", properties: merged });
            } else if (vwState.currentActiveKind === "web") {
                postToWebFrame({ __we: 1, op: "applyProps", props: toWireProps(merged) });
            }
        }
        if (propertyAccentDirty) {
            propertyAccentDirty = false;
            syncDynamicAccent();
        }
        notifyUi();
    };
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        propertySyncFrame = window.requestAnimationFrame(flush);
    } else {
        flush();
    }
}

export function isWeFavorite(folderPath?: string): boolean {
    if (!folderPath) return false;
    return vwState.weFavorites.has(folderPath.toLowerCase());
}

export function toggleWeFavorite(folderPath: string, title?: string) {
    if (!folderPath) return;
    const key = folderPath.toLowerCase();
    const added = !vwState.weFavorites.has(key);
    if (added) vwState.weFavorites.add(key);
    else vwState.weFavorites.delete(key);
    void DataStore.set(WE_FAVORITES_KEY, [...vwState.weFavorites]);
    notifyUi();
    showToast({
        text: added
            ? `Added to WE favorites: ${title || folderPath}`
            : `Removed from WE favorites: ${title || folderPath}`,
        variant: "default"
    });
}

export function updateWePropertyValue(propKey: string, value: boolean | number | string) {
    if (!vwState.activeWeOverride) return;
    const folderKey = vwState.activeWeOverride.folderPath.toLowerCase();
    vwState.wePropOverrides[folderKey] = {
        ...(vwState.wePropOverrides[folderKey] || {}),
        [propKey]: value
    };

    if (vwState.wePropsSaveTimer !== null) window.clearTimeout(vwState.wePropsSaveTimer);
    vwState.wePropsSaveTimer = window.setTimeout(() => {
        vwState.wePropsSaveTimer = null;
        void DataStore.set(WE_PROP_OVERRIDES_KEY, vwState.wePropOverrides);
    }, 220);

    if (propKey.toLowerCase() === "schemecolor") {
        propertyAccentDirty = true;
    }
    queuePropertySync();
}

export async function resetWePropertyOverrides() {
    if (!vwState.activeWeOverride) return;
    const folderKey = vwState.activeWeOverride.folderPath.toLowerCase();
    delete vwState.wePropOverrides[folderKey];
    if (vwState.wePropsSaveTimer !== null) {
        window.clearTimeout(vwState.wePropsSaveTimer);
        vwState.wePropsSaveTimer = null;
    }
    await DataStore.set(WE_PROP_OVERRIDES_KEY, vwState.wePropOverrides);
    const baseProps = vwState.activeWeOverride.importedSettings?.rawProperties || {};
    if (vwState.activeWeOverride.isWebWallGl) {
        postToWebFrame({ type: "vw:props", properties: baseProps });
    } else if (vwState.currentActiveKind === "web") {
        postToWebFrame({ __we: 1, op: "applyProps", props: toWireProps(baseProps) });
    }
    syncDynamicAccent();
    notifyUi();
    showToast({ text: `Restored WE properties for ${vwState.activeWeOverride.title}`, variant: "success" });
}

export async function clearWeOverride(silent = true) {
    vwState.activeWeOverride = null;
    vwState.activeWeStreamUrl = "";
    vwState.activeSceneItemCache = null;
    vwState.activeSceneLoadId = "";
    vwState.activeSlideIndex = 0;
    vwState.extractedDominantColor = null;
    vwState.analyzedColorKey = "";
    vwState.activeLightAngle = 135;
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

function buildSceneLiveFrameUrl(item: WallpaperEngineItem, loadId: string): string {
    if (!item.sceneLiveUrl) return "";
    const fit = getWebWallGlFit(item.sceneResolution);
    const paused = shouldPause().paused ? "1" : "0";
    const opts = getWebWallGlOptions();
    const timeoutMs = Math.max(20000, Math.min(60000, 20000 + Math.round(((item.fileSize || 0) / (1024 * 1024)) * 120)));
    const vol = shouldPause().paused ? 0 : getEffectiveVolume();
    let url = `${item.sceneLiveUrl.replace(/&audioUrl=[^&]*/g, "")}&fit=${fit}&fps=${opts.fps}&renderDpr=${opts.renderDpr}&videoTexScale=${opts.videoTexScale}&volume=${vol}`
        + `&aa=${opts.quality.antiAliasing}&particles=${opts.quality.particles}&post=${opts.quality.postProcessing}`
        + `&timeoutMs=${timeoutMs}&paused=${paused}&loadId=${encodeURIComponent(loadId)}`;
    if (vwState.currentAudioUrl) {
        url += `&audioUrl=${encodeURIComponent(vwState.currentAudioUrl)}`;
    }
    const folderKey = item.folderPath.toLowerCase();
    const mergedProps = {
        ...(item.importedSettings?.rawProperties || {}),
        ...(vwState.wePropOverrides[folderKey] || {})
    };
    if (Object.keys(mergedProps).length > 0) {
        const serialized = JSON.stringify(mergedProps);
        if (serialized.length <= 1600) {
            url += `&props=${encodeURIComponent(serialized)}`;
        }
    }
    return url;
}

export function resolveWeMediaSelection(
    item: WallpaperEngineItem,
    skipWebgl = false,
    sceneLoadId?: string
): { url: string; kind: StageKind; livingDrift: boolean; isWebWallGl?: boolean; loadId?: string; modeTag: string; } | null {
    const sceneMode = (settings.store.weSceneMode || "webgl") as "webgl" | "living" | "animated" | "static";
    const folderKey = item.folderPath.toLowerCase();

    if (item.weType === "web" && item.webUrl) {
        return { url: item.webUrl, kind: "web", livingDrift: false, isWebWallGl: false, modeTag: "Live HTML/WebGL" };
    }

    if (item.weType === "video" && item.streamUrl) {
        return { url: item.streamUrl, kind: "video", livingDrift: false, isWebWallGl: false, modeTag: "HD Video" };
    }

    if (item.weType === "scene") {
        if (!skipWebgl && sceneMode === "webgl" && item.sceneLiveUrl && !vwState.failedWebglFolders.has(folderKey)) {
            const lid = sceneLoadId || `${item.id || folderKey}:${++vwState.sceneLoadSeq}`;
            return {
                url: buildSceneLiveFrameUrl(item, lid),
                kind: "web",
                livingDrift: false,
                isWebWallGl: true,
                loadId: lid,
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

export function handleWebglRuntimeFallback(item: WallpaperEngineItem) {
    if (!vwState.activeWeOverride) return;
    const fallback = resolveWeMediaSelection(item, true);
    if (fallback) {
        vwState.activeWeOverride = {
            ...vwState.activeWeOverride,
            mediaKind: fallback.kind,
            isWebWallGl: false,
            livingDrift: fallback.livingDrift
        };
        vwState.activeWeStreamUrl = fallback.url;
        void DataStore.set(WE_SYNC_KEY, vwState.activeWeOverride);
        apply();
        showToast({
            text: `WebGL fallback for "${item.title}": switched to ${fallback.modeTag}`,
            variant: "default"
        });
    } else {
        vwState.currentStatus = "error";
        vwState.currentDetail = "WebGL Error";
        vwState.currentError = "WebGL scene failed to load";
        notifyUi();
    }
}

export async function applyWallpaperEngineItem(item: WallpaperEngineItem, silent = false) {
    const chosen = resolveWeMediaSelection(item);
    if (!chosen) {
        if (!silent) {
            showToast({ text: `Wallpaper "${item.title}" has no supported video or preview asset`, variant: "critical" });
        }
        return false;
    }

    const stripLoadId = (u: string) => u.replace(/&loadId=[^&]*/g, "");
    const sameSelection = vwState.activeWeOverride
        && vwState.activeWeOverride.folderPath.toLowerCase() === item.folderPath.toLowerCase()
        && stripLoadId(vwState.activeWeStreamUrl) === stripLoadId(chosen.url)
        && vwState.activeWeOverride.mediaKind === chosen.kind
        && Boolean(vwState.activeWeOverride.isWebWallGl) === Boolean(chosen.isWebWallGl)
        && Boolean(vwState.activeWeOverride.livingDrift) === Boolean(chosen.livingDrift);
    if (sameSelection) return true;

    vwState.activeSceneItemCache = item;
    vwState.activeSceneLoadId = chosen.isWebWallGl ? (chosen.loadId || "") : "";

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
    vwState.activeWeOverride = override;
    vwState.activeWeStreamUrl = chosen.url;
    vwState.activePresetId = null;
    vwState.activeSlideIndex = 0;
    vwState.extractedDominantColor = null;
    vwState.analyzedColorKey = "";

    syncSlideTimer();
    syncDynamicAccent();
    apply();
    notifyUi();

    if (!silent) {
        showToast({ text: `Synced WE: ${item.title} (${chosen.modeTag})`, variant: "success" });
    }
    return true;
}

export async function reapplyCurrentWeWallpaper(silent = true): Promise<boolean> {
    if (!vwState.activeWeOverride) return false;
    const folderKey = vwState.activeWeOverride.folderPath.toLowerCase();
    if (vwState.activeSceneItemCache && vwState.activeSceneItemCache.folderPath.toLowerCase() === folderKey) {
        return await applyWallpaperEngineItem(vwState.activeSceneItemCache, silent);
    }
    if (!Native?.resolveWallpaperEngineMediaUrl) return false;
    const resolved = await Native.resolveWallpaperEngineMediaUrl(
        vwState.activeWeOverride.folderPath || vwState.activeWeOverride.mediaPath,
        settings.store.weCustomPath,
        settings.store.weMonitor
    );
    if (resolved.item) {
        return await applyWallpaperEngineItem(resolved.item, silent);
    }
    return false;
}

export async function syncFromWallpaperEngine(opts?: { silent?: boolean; forceRefresh?: boolean; }) {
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
            opts?.forceRefresh ? 0 : vwState.weLastMtime
        );

        if (!res.ok) {
            vwState.weStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "", error: res.error };
            notifyUi();
            if (!silent && res.error) showToast({ text: res.error, variant: "critical" });
            return false;
        }

        if (!res.found) {
            vwState.weStatusInfo = {
                found: false,
                monitor: "",
                monitors: [],
                activeTitle: "",
                activeType: "",
                error: res.error || "Wallpaper Engine not detected"
            };
            notifyUi();
            if (!silent) showToast({ text: vwState.weStatusInfo.error!, variant: "critical" });
            return false;
        }

        if (typeof res.mtimeMs === "number") vwState.weLastMtime = res.mtimeMs;
        if (res.unchanged) return true;

        const item = res.item;
        vwState.weStatusInfo = {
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

        const desktopFolderLower = item.folderPath.toLowerCase();
        const desktopChanged = desktopFolderLower !== vwState.weLastDesktopDir;
        vwState.weLastDesktopDir = desktopFolderLower;

        if (silent && !opts?.forceRefresh && !desktopChanged && vwState.activeWeOverride && vwState.activeWeOverride.folderPath.toLowerCase() !== desktopFolderLower) {
            return true;
        }

        if (vwState.activeWeOverride?.folderPath?.toLowerCase() === desktopFolderLower && vwState.activeWeStreamUrl) {
            vwState.activeSceneItemCache = item;
            const chosen = resolveWeMediaSelection(item);
            const propsChanged = JSON.stringify(vwState.activeWeOverride.importedSettings || {}) !== JSON.stringify(item.importedSettings || {});
            const stripTransientParams = (u: string) => u.replace(/&(fit|paused|props|fps|renderDpr|videoTexScale|aa|particles|post|timeoutMs|audioUrl|loadId)=[^&]*/g, "");
            const sourceChanged = chosen
                ? (chosen.kind !== vwState.activeWeOverride.mediaKind
                    || Boolean(chosen.isWebWallGl) !== Boolean(vwState.activeWeOverride.isWebWallGl)
                    || Boolean(chosen.livingDrift) !== Boolean(vwState.activeWeOverride.livingDrift)
                    || stripTransientParams(chosen.url) !== stripTransientParams(vwState.activeWeStreamUrl))
                : false;

            if (chosen && (sourceChanged || propsChanged)) {
                if (sourceChanged) {
                    vwState.activeSceneLoadId = chosen.isWebWallGl ? (chosen.loadId || "") : "";
                }
                vwState.activeWeOverride = {
                    ...vwState.activeWeOverride,
                    mediaKind: chosen.kind,
                    previewUrl: item.previewUrl || item.sceneFullUrl || vwState.activeWeOverride.previewUrl,
                    isWebWallGl: Boolean(chosen.isWebWallGl),
                    livingDrift: chosen.livingDrift,
                    hasAnimatedPreview: item.hasAnimatedPreview,
                    hasEmbeddedMp4: item.hasEmbeddedMp4,
                    importedSettings: item.importedSettings
                };
                if (sourceChanged) {
                    vwState.activeWeStreamUrl = chosen.url;
                }
                await DataStore.set(WE_SYNC_KEY, vwState.activeWeOverride);
                if (propsChanged) syncDynamicAccent();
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
        vwState.weStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "", error: String(err) };
        notifyUi();
        if (!silent) showToast({ text: `Wallpaper Engine sync error: ${String(err)}`, variant: "critical" });
        return false;
    }
}

export function handleVisibilityOrFocusSync() {
    updatePlaybackState();
    if (vwState.isPluginRunning && settings.store.weAutoSync && document.visibilityState === "visible") {
        void syncFromWallpaperEngine({ silent: true });
    }
}

export function syncWeAutoWatcher() {
    const enabled = vwState.isPluginRunning && settings.store.weAutoSync && Boolean(Native?.getActiveWallpaperEngine);
    if (!enabled) {
        if (vwState.weWatchTimer !== null) {
            window.clearInterval(vwState.weWatchTimer);
            vwState.weWatchTimer = null;
        }
        weWatcherBackoffUntil = 0;
        weWatcherFailureCount = 0;
        return;
    }
    if (vwState.weWatchTimer !== null) return;

    vwState.weWatchTimer = window.setInterval(() => {
        if (!vwState.isPluginRunning || !settings.store.weAutoSync || document.visibilityState === "hidden") return;
        if (weWatcherInFlight || Date.now() < weWatcherBackoffUntil) return;
        const previousMtime = vwState.weLastMtime;
        const previousFolder = vwState.activeWeOverride?.folderPath.toLowerCase() || "";
        weWatcherInFlight = true;
        void syncFromWallpaperEngine({ silent: true }).then(ok => {
            if (!ok) {
                weWatcherFailureCount++;
                const delay = Math.min(60_000, 2500 * (2 ** Math.min(5, weWatcherFailureCount)));
                weWatcherBackoffUntil = Date.now() + delay;
                return;
            }
            weWatcherFailureCount = 0;
            const currentFolder = vwState.activeWeOverride?.folderPath.toLowerCase() || "";
            const unchanged = previousMtime === vwState.weLastMtime && previousFolder === currentFolder;
            weWatcherBackoffUntil = unchanged ? Date.now() + 5000 : 0;
        }).catch(() => {
            weWatcherFailureCount++;
            const delay = Math.min(60_000, 2500 * (2 ** Math.min(5, weWatcherFailureCount)));
            weWatcherBackoffUntil = Date.now() + delay;
        }).finally(() => {
            weWatcherInFlight = false;
        });
    }, 2500);
}

export function getExtraScanPathsList(): string[] {
    const raw = String(settings.store.extraScanPaths || "");
    const seen = new Set<string>();
    const out: string[] = [];
    for (const part of raw.split(/[\r\n;]+/)) {
        const clean = part.trim().replace(/^"(.*)"$/, "$1");
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(clean);
    }
    return out;
}

export function getLibraryScanOptions() {
    return {
        extraPaths: getExtraScanPathsList(),
        crawlAllUserPaths: Boolean(settings.store.crawlAllUserPaths)
    };
}

export async function rotateNextWeWallpaper(silent = false): Promise<boolean> {
    if (!vwState.isPluginRunning || vwState.weRotationInFlight) return false;
    vwState.weRotationInFlight = true;
    try {
        if (vwState.weLibraryCache.length === 0 && Native?.listWallpaperEngineLibrary) {
            const res = await Native.listWallpaperEngineLibrary(
                settings.store.weCustomPath,
                settings.store.weMonitor,
                getLibraryScanOptions()
            );
            if (res.ok && res.found && Array.isArray(res.items)) {
                vwState.weLibraryCache = res.items;
            }
        }
        const allCandidates = vwState.weLibraryCache.filter(it => it.mediaKind !== "unsupported");
        const favPool = settings.store.weRotationFavoritesOnly && vwState.weFavorites.size > 0
            ? allCandidates.filter(it => vwState.weFavorites.has(it.folderPath.toLowerCase()))
            : [];
        const candidates = favPool.length > 0 ? favPool : allCandidates;
        if (candidates.length === 0) {
            if (!silent) showToast({ text: "No playable Wallpaper Engine wallpapers found to rotate", variant: "default" });
            return false;
        }
        const currentFolder = vwState.activeWeOverride?.folderPath?.toLowerCase() || "";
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
        vwState.weRotationInFlight = false;
    }
}

export function syncWeRotationTimer() {
    if (vwState.weRotationTimer !== null) {
        window.clearInterval(vwState.weRotationTimer);
        vwState.weRotationTimer = null;
    }
    const mins = Number(settings.store.weRotationMinutes) || 0;
    if (!vwState.isPluginRunning || mins <= 0 || !Native?.listWallpaperEngineLibrary) return;
    vwState.weRotationTimer = window.setInterval(() => {
        if (!vwState.isPluginRunning || document.visibilityState === "hidden" || shouldPause().paused) return;
        void rotateNextWeWallpaper(true);
    }, mins * 60_000);
}

export async function loadStoredData() {
    const gen = ++vwState.loadGeneration;
    let storedWe: StoredWeOverride | null = null;
    try {
        const [stored, lib, weStored, propOverrides, favList] = await Promise.all([
            DataStore.get<StoredLocalVideo>(LOCAL_VIDEO_KEY),
            DataStore.get<LibraryPreset[]>(LIBRARY_KEY),
            DataStore.get<StoredWeOverride>(WE_SYNC_KEY),
            DataStore.get<Record<string, Record<string, boolean | number | string>>>(WE_PROP_OVERRIDES_KEY),
            DataStore.get<string[]>(WE_FAVORITES_KEY)
        ]);
        if (!vwState.isPluginRunning || gen !== vwState.loadGeneration) return;
        storedWe = weStored || null;
        vwState.weFavorites = new Set(Array.isArray(favList) ? favList.map(x => String(x).toLowerCase()) : []);

        if (vwState.localBlobUrl) {
            URL.revokeObjectURL(vwState.localBlobUrl);
            vwState.localBlobUrl = null;
        }

        let activeVideo = stored || null;
        let activeBlob: StoredLocalVideo | null | undefined = null;
        if (activeVideo?.blob instanceof Blob) {
            const id = activeVideo.id || createLocalVideoId();
            const migrated = { ...activeVideo, id };
            try {
                await DataStore.set(localVideoKey(id), migrated);
                activeVideo = { id, name: migrated.name, type: migrated.type, size: migrated.size };
                await DataStore.set(LOCAL_VIDEO_KEY, activeVideo);
                activeBlob = migrated;
            } catch {
                activeVideo = stored || null;
                activeBlob = stored ?? null;
            }
        }

        let migratedLibrary = Array.isArray(lib) ? lib : [];
        let libraryChanged = false;
        const legacyLocalPresets = migratedLibrary.filter(item => item.kind === "local" && item.blob instanceof Blob);
        for (const preset of legacyLocalPresets) {
            const id = preset.localVideoId || createLocalVideoId();
            try {
                await DataStore.set(localVideoKey(id), {
                    id,
                    name: preset.fileName || preset.name,
                    type: preset.blob!.type || "video/mp4",
                    size: preset.fileSize || preset.blob!.size,
                    blob: preset.blob
                } satisfies StoredLocalVideo);
            } catch {
                continue;
            }
            const { blob: _blob, ...metadata } = preset;
            migratedLibrary = migratedLibrary.map(item => item.id === preset.id ? { ...metadata, localVideoId: id } : item);
            libraryChanged = true;
        }
        if (libraryChanged) {
            try {
                await DataStore.set(LIBRARY_KEY, migratedLibrary);
            } catch {
                migratedLibrary = Array.isArray(lib) ? lib : [];
            }
        }
        if (!vwState.isPluginRunning || gen !== vwState.loadGeneration) return;

        if (!activeBlob && activeVideo?.id) {
            try {
                activeBlob = await DataStore.get<StoredLocalVideo>(localVideoKey(activeVideo.id));
            } catch {
                activeBlob = null;
            }
        }
        const activeRecord = activeBlob?.blob instanceof Blob ? activeBlob : activeVideo?.blob instanceof Blob ? activeVideo : null;
        if (activeRecord?.blob instanceof Blob) {
            vwState.localVideoId = activeVideo?.id || null;
            vwState.localBlobUrl = URL.createObjectURL(activeRecord.blob);
            vwState.localMeta = { name: activeRecord.name, size: activeRecord.size };
        } else {
            vwState.localVideoId = null;
            vwState.localMeta = null;
        }

        vwState.libraryPresets = migratedLibrary;
        vwState.wePropOverrides = propOverrides && typeof propOverrides === "object" ? propOverrides : {};

        if (weStored?.folderPath) {
            vwState.activeWeOverride = weStored;
            vwState.activeWeStreamUrl = "";
            vwState.activeSceneLoadId = "";
            if (document.body) ensureDomElements();
            void paintCachedSnapshotBackdrop(`we:${weStored.folderPath.toLowerCase()}`, vwState.currentActiveSource);
        }
        syncSlideTimer();
        syncDynamicAccent();
    } catch {
        vwState.localVideoId = null;
        vwState.localMeta = null;
        vwState.libraryPresets = [];
        vwState.wePropOverrides = {};
    }

    if (!vwState.isPluginRunning || gen !== vwState.loadGeneration) return;
    if (!storedWe?.folderPath || vwState.localBlobUrl || vwState.activeWeStreamUrl) {
        apply();
    }

    if (storedWe && (storedWe.folderPath || storedWe.mediaPath) && Native?.resolveWallpaperEngineMediaUrl) {
        const storedFolder = storedWe.folderPath.toLowerCase();
        void Native.resolveWallpaperEngineMediaUrl(
            storedWe.folderPath || storedWe.mediaPath,
            settings.store.weCustomPath,
            settings.store.weMonitor
        ).then(resolved => {
            if (!vwState.isPluginRunning || gen !== vwState.loadGeneration) return;
            if (vwState.activeWeOverride?.folderPath.toLowerCase() !== storedFolder) return;
            if (resolved.item) {
                const chosen = resolveWeMediaSelection(resolved.item);
                if (!chosen) return;
                vwState.activeSceneItemCache = resolved.item;
                vwState.activeSceneLoadId = chosen.isWebWallGl ? (chosen.loadId || "") : "";
                vwState.activeWeOverride = {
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
                vwState.activeWeStreamUrl = chosen.url;
            } else if (resolved.ok && resolved.streamUrl) {
                vwState.activeWeStreamUrl = resolved.streamUrl;
            } else {
                apply();
                return;
            }
            syncSlideTimer();
            syncDynamicAccent();
            apply();
        }).catch(() => {
            if (vwState.isPluginRunning && gen === vwState.loadGeneration && !vwState.currentActiveSource) {
                apply();
            }
        });
    }

    if (Native?.getActiveWallpaperEngine && vwState.isPluginRunning) {
        if (settings.store.weAutoSync) {
            void syncFromWallpaperEngine({ silent: true, forceRefresh: true });
        } else {
            void Native.getActiveWallpaperEngine(settings.store.weCustomPath, settings.store.weMonitor, 0).then(res => {
                if (!vwState.isPluginRunning) return;
                if (res.ok && res.found) {
                    vwState.weLastMtime = res.mtimeMs || 0;
                    vwState.weStatusInfo = {
                        found: true,
                        monitor: res.selectedMonitor || res.monitors?.[0] || "Monitor0",
                        monitors: res.monitors || [],
                        activeTitle: res.item?.title || "No active wallpaper",
                        activeType: res.item?.weType || "unknown"
                    };
                } else {
                    vwState.weStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "", error: res.error };
                }
                notifyUi();
            }).catch(() => {});
        }
    }
}

export async function saveLocalVideo(file: File) {
    const gen = ++vwState.loadGeneration;
    const id = createLocalVideoId();
    const record: StoredLocalVideo = {
        id,
        name: file.name,
        type: file.type || "video/mp4",
        size: file.size,
        blob: file
    };
    const previousVideoId = vwState.localVideoId;
    try {
        await DataStore.set(localVideoKey(id), record);
        await DataStore.set(LOCAL_VIDEO_KEY, { id, name: record.name, type: record.type, size: record.size });
    } catch (error) {
        try {
            await DataStore.del(localVideoKey(id));
        } catch {
            // Preserve the original storage failure.
        }
        const name = error instanceof Error ? error.name : "";
        const message = error instanceof Error ? error.message : String(error);
        if (name === "QuotaExceededError" || /quota|storage full|database full/i.test(message)) {
            const quotaError = new Error(`Not enough local storage for this video (${file.size} bytes). Clear saved videos or free Discord storage space and try again.`);
            quotaError.name = "QuotaExceededError";
            throw quotaError;
        }
        throw error;
    }
    if (!vwState.isPluginRunning || gen !== vwState.loadGeneration) return;

    await clearWeOverride(true);
    if (vwState.localBlobUrl) URL.revokeObjectURL(vwState.localBlobUrl);
    vwState.localBlobUrl = URL.createObjectURL(file);
    vwState.localVideoId = id;
    vwState.localMeta = { name: file.name, size: file.size, type: file.type || record.type };
    if (previousVideoId) await removeUnreferencedLocalVideo(previousVideoId);
    vwState.activePresetId = null;
    apply();
    showToast({ text: `Loaded local media: ${file.name}`, variant: "success" });
}

export async function clearLocalVideo() {
    vwState.loadGeneration++;
    const previousVideoId = vwState.localVideoId;
    await DataStore.del(LOCAL_VIDEO_KEY);
    await clearWeOverride(true);
    if (vwState.localBlobUrl) {
        URL.revokeObjectURL(vwState.localBlobUrl);
        vwState.localBlobUrl = null;
    }
    vwState.localVideoId = null;
    vwState.localMeta = null;
    vwState.activePresetId = null;
    apply();
    if (previousVideoId) await removeUnreferencedLocalVideo(previousVideoId);
    showToast({ text: "Switched back to remote Video URL", variant: "default" });
}

export async function saveCurrentToLibrary(customName: string) {
    const trimmedName = customName.trim();
    const isLocal = Boolean(vwState.localBlobUrl && vwState.localMeta);

    let preset: LibraryPreset;
    if (isLocal) {
        let storedRef = await DataStore.get<StoredLocalVideo>(LOCAL_VIDEO_KEY);
        if (!storedRef?.id && storedRef?.blob instanceof Blob) {
            const id = createLocalVideoId();
            const record = { ...storedRef, id };
            await DataStore.set(localVideoKey(id), record);
            storedRef = { id, name: record.name, type: record.type, size: record.size };
            await DataStore.set(LOCAL_VIDEO_KEY, storedRef);
            vwState.localVideoId = id;
        }
        const stored = storedRef?.id ? await DataStore.get<StoredLocalVideo>(localVideoKey(storedRef.id)) : null;
        if (!storedRef?.id || !(stored?.blob instanceof Blob)) {
            showToast({ text: "Local video data unavailable", variant: "critical" });
            return;
        }
        preset = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: trimmedName || stored.name.replace(/\.[^.]+$/, ""),
            kind: "local",
            fileName: stored.name,
            fileSize: stored.size,
            localVideoId: storedRef.id,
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
            name: trimmedName || `${defaultName} #${vwState.libraryPresets.length + 1}`,
            kind: "url",
            url,
            lightUrl: settings.store.lightVideoUrl?.trim() || "",
            filters: captureFilters(),
            createdAt: Date.now()
        };
    }

    const next = [preset, ...vwState.libraryPresets];
    await DataStore.set(LIBRARY_KEY, next);
    vwState.libraryPresets = next;
    vwState.activePresetId = preset.id;
    notifyUi();
    showToast({ text: `Saved preset: ${preset.name}`, variant: "success" });
}

export async function activateLibraryPreset(preset: LibraryPreset) {
    vwState.loadGeneration++;
    await clearWeOverride(true);
    applyFilterValues(preset.filters);

    if (preset.kind === "local") {
        let videoId = preset.localVideoId;
        let stored = videoId ? await DataStore.get<StoredLocalVideo>(localVideoKey(videoId)) : null;
        if ((!stored || !(stored.blob instanceof Blob)) && preset.blob instanceof Blob) {
            videoId = videoId || createLocalVideoId();
            stored = {
                id: videoId,
                name: preset.fileName || preset.name,
                type: preset.blob.type || "video/mp4",
                size: preset.fileSize || preset.blob.size,
                blob: preset.blob
            };
            await DataStore.set(localVideoKey(videoId), stored);
        }
        if (!videoId || !(stored?.blob instanceof Blob)) {
            showToast({ text: "Local video data unavailable", variant: "critical" });
            return;
        }
        const previousVideoId = vwState.localVideoId;
        await DataStore.set(LOCAL_VIDEO_KEY, { id: videoId, name: stored.name, type: stored.type, size: stored.size });
        if (vwState.localBlobUrl) URL.revokeObjectURL(vwState.localBlobUrl);
        vwState.localBlobUrl = URL.createObjectURL(stored.blob);
        vwState.localVideoId = videoId;
        vwState.localMeta = { name: stored.name, size: stored.size };
        if (previousVideoId && previousVideoId !== videoId) await removeUnreferencedLocalVideo(previousVideoId);
    } else {
        const previousVideoId = vwState.localVideoId;
        await DataStore.del(LOCAL_VIDEO_KEY);
        if (vwState.localBlobUrl) {
            URL.revokeObjectURL(vwState.localBlobUrl);
            vwState.localBlobUrl = null;
        }
        vwState.localVideoId = null;
        vwState.localMeta = null;
        if (previousVideoId) await removeUnreferencedLocalVideo(previousVideoId);
        if (preset.url) settings.store.videoUrl = preset.url;
        settings.store.lightVideoUrl = preset.lightUrl || "";
    }

    vwState.activePresetId = preset.id;
    apply();
    showToast({ text: `Switched wallpaper: ${preset.name}`, variant: "success" });
}

export async function deleteLibraryPreset(id: string) {
    const deleted = vwState.libraryPresets.find(item => item.id === id);
    const next = vwState.libraryPresets.filter(item => item.id !== id);
    await DataStore.set(LIBRARY_KEY, next);
    vwState.libraryPresets = next;
    if (vwState.activePresetId === id) vwState.activePresetId = null;
    notifyUi();
    if (deleted?.localVideoId) await removeUnreferencedLocalVideo(deleted.localVideoId);
}

export function exportUrlPresets() {
    const exportable: ExportablePreset[] = vwState.libraryPresets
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

export async function importUrlPresets(file: File) {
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

    const next = [...imported, ...vwState.libraryPresets];
    await DataStore.set(LIBRARY_KEY, next);
    vwState.libraryPresets = next;
    notifyUi();
    showToast({ text: `Imported ${imported.length} preset(s)`, variant: "success" });
}

export function resetVisualFilters() {
    applyFilterValues(DEFAULT_FILTERS);
    apply();
    showToast({ text: "Reset VideoWallpaper visual filters", variant: "success" });
}

export async function checkPluginUpdate(silent = false, force = false) {
    if (!Native?.checkVideoWallpaperUpdate) return null;
    try {
        const res = await Native.checkVideoWallpaperUpdate(VW_PLUGIN_VERSION, settings.store.equicordDir, force);
        vwState.updateInfo = res;
        notifyUi();
        if (!silent) {
            if (!res.ok) {
                showToast({ text: res.error || "Failed to check updates", variant: "critical" });
            } else if (res.hasUpdate) {
                showToast({ text: `Update available: v${res.latestVersion}`, variant: "success" });
            } else {
                showToast({ text: `You are on the latest version (v${res.currentVersion})`, variant: "default" });
            }
        }
        if (res.ok && res.hasUpdate && settings.store.autoInstallUpdates && res.equicordDir && !vwState.updateInProgress) {
            void installPluginUpdate(true);
        }
        return res;
    } catch (err) {
        if (!silent) showToast({ text: String(err), variant: "critical" });
        return null;
    }
}

export async function installPluginUpdate(autoTriggered = false, targetTag?: string) {
    if (!Native?.installVideoWallpaperUpdate || vwState.updateInProgress) return false;
    vwState.updateInProgress = true;
    notifyUi();
    if (autoTriggered || targetTag) {
        showToast({
            text: targetTag
                ? `Switching to ${targetTag} & rebuilding Equicord...`
                : "Downloading VideoWallpaper update & rebuilding Equicord...",
            variant: "default"
        });
    }
    try {
        const res = await Native.installVideoWallpaperUpdate(VW_PLUGIN_VERSION, settings.store.equicordDir, targetTag);
        if (res?.ok) {
            showToast({ text: res.message || "Update started. Discord will restart shortly.", variant: "success" });
            return true;
        }
        showToast({ text: res?.error || "Update failed", variant: "critical" });
        return false;
    } catch (err) {
        showToast({ text: String(err), variant: "critical" });
        return false;
    } finally {
        vwState.updateInProgress = false;
        notifyUi();
    }
}
