/*
 * Equicord UserPlugin: VideoWallpaper (Scene Media, Audio Sidecar & Occlusion Bridge)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
    AccessibilityStore,
    PresenceStore,
    SpotifyStore,
    StreamerModeStore,
    UserStore,
    WindowStore
} from "@webpack/common";
import { settings } from "./vwSettings";
import {
    getEffectiveWeRawProperties,
    notifyUi,
    toWireProps,
    vwState
} from "./vwState";
import {
    Native,
    SCENE_AUDIO_ID,
    WEB_ID,
    type NowPlayingMediaPayload
} from "./vwTypes";

let occlusionFrameId: number | null = null;

export function shouldPause(): { paused: boolean; reason: string; } {
    if (settings.store.paused) {
        return { paused: true, reason: "Paused" };
    }
    if (settings.store.respectReducedMotion && (AccessibilityStore.useReducedMotion || vwState.reducedMotionQuery?.matches)) {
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

export function postToWebFrame(payload: Record<string, unknown>) {
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!web?.contentWindow || vwState.currentActiveKind !== "web" || !vwState.currentActiveSource) return;
    try {
        const origin = new URL(vwState.currentActiveSource, location.href).origin;
        web.contentWindow.postMessage(payload, origin);
    } catch {
        // ignore invalid origin
    }
}

export function getWebWallGlFit(resHint?: string): "cover" | "contain" | "stretch" {
    const mode = settings.store.fitMode;
    if (mode === "fill") return "stretch";
    if (mode === "contain") {
        const raw = resHint
            || vwState.activeSceneItemCache?.sceneResolution
            || vwState.activeWeOverride?.sceneResolution
            || vwState.currentResolution
            || "";
        const m = /(\d+)\s*x\s*(\d+)/i.exec(raw);
        if (m) {
            const sw = Number(m[1]);
            const sh = Number(m[2]);
            const vw = vwState.cachedVw || window.innerWidth || 1;
            const vh = vwState.cachedVh || window.innerHeight || 1;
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

export function getEffectiveVolume(): number {
    const v = Number(settings.store.wallpaperVolume);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

export function getWebWallGlOptions() {
    const baseFps = Number(settings.store.webglFps) || 60;
    const guardActive = settings.store.liveUiGuard
        && (vwState.isSoftwareWebgl || vwState.isUiPressureThrottled || vwState.scrollBusyTimer !== null);
    const fps = guardActive
        ? Math.min(baseFps, vwState.isSoftwareWebgl ? 15 : 30)
        : baseFps;
    const rawDpr = Number(settings.store.webglRenderScale) || 0;
    let renderDpr = rawDpr > 0
        ? Math.max(0.5, Math.min(2, rawDpr))
        : Math.min(window.devicePixelRatio || 1, 1);
    const rawVideoTexScale = Number(settings.store.webglVideoTexScale) || 0;
    let videoTexScale = rawVideoTexScale > 0 ? Math.max(0.25, Math.min(1, rawVideoTexScale)) : 0;
    const estimatedVideoTexScale = videoTexScale || 1;
    const pixelScaleBudget = guardActive ? 0.9 : 2;
    if (renderDpr * estimatedVideoTexScale > pixelScaleBudget) {
        renderDpr = pixelScaleBudget / estimatedVideoTexScale;
    }
    let antiAliasing = (settings.store.webglAntiAliasing || "off") as "off" | "fxaa" | "msaa2";
    let particles = (settings.store.webglParticles || "high") as "high" | "medium" | "low" | "off";
    let postProcessing = (settings.store.webglPostProcessing || "high") as "high" | "medium" | "low" | "off";
    if (guardActive) {
        renderDpr = Math.min(renderDpr, 0.9);
        if (videoTexScale > 0) videoTexScale = Math.min(videoTexScale, 0.75);
        if (videoTexScale > 0 && renderDpr * videoTexScale > pixelScaleBudget) {
            renderDpr = pixelScaleBudget / videoTexScale;
        }
        antiAliasing = "off";
        particles = particles === "high" ? "medium" : particles === "medium" ? "low" : particles;
        postProcessing = postProcessing === "high" ? "medium" : postProcessing === "medium" ? "low" : postProcessing;
    }
    return {
        fps: Math.max(15, Math.min(120, fps)),
        renderDpr: Math.max(0.5, Math.min(2, renderDpr)),
        videoTexScale,
        quality: { antiAliasing, particles, postProcessing }
    };
}

export function syncSceneFrameState(overridePause?: boolean) {
    if (vwState.currentActiveKind !== "web") return;
    const paused = overridePause ?? shouldPause().paused;
    const opts = getWebWallGlOptions();
    const vol = paused ? 0 : getEffectiveVolume();
    const props = getEffectiveWeRawProperties();

    if (vwState.activeWeOverride?.isWebWallGl) {
        const payload = {
            type: "vw:state",
            paused,
            volume: vol,
            fit: getWebWallGlFit(vwState.activeSceneItemCache?.sceneResolution || vwState.activeWeOverride?.sceneResolution),
            fps: opts.fps,
            renderDpr: opts.renderDpr,
            videoTexScale: opts.videoTexScale,
            quality: opts.quality,
            audioUrl: vwState.currentAudioUrl,
            properties: props
        };
        postToWebFrame(payload);
        return;
    }

    const wireProps = props && Object.keys(props).length > 0 ? toWireProps(props) : undefined;
    const payload = { __we: 1, op: "batch", paused, volume: vol, fps: opts.fps, props: wireProps };
    postToWebFrame(payload);
}

export async function syncAudioSidecarState(pushToScene = true) {
    if (!Native?.setWallpaperEngineAudioSync) {
        vwState.currentAudioUrl = null;
        vwState.audioSyncAvailable = false;
        notifyUi();
        return;
    }
    try {
        const enabled = Boolean(settings.store.weAudioSync);
        const res = await Native.setWallpaperEngineAudioSync(enabled);
        vwState.audioSyncAvailable = Boolean(res?.available);
        vwState.currentAudioUrl = res?.running && res.audioUrl ? res.audioUrl : null;
    } catch {
        vwState.currentAudioUrl = null;
    }
    notifyUi();
    if (pushToScene && vwState.currentActiveKind === "web" && vwState.activeWeOverride?.isWebWallGl) {
        syncSceneFrameState();
    }
}

export function readActiveMediaSession(): NowPlayingMediaPayload {
    const empty: NowPlayingMediaPayload = {
        hasMedia: false,
        playing: false,
        state: 0,
        title: "",
        artist: "",
        album: "",
        albumArtist: "",
        position: 0,
        duration: 0
    };
    if (!settings.store.weMediaSync) return empty;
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
    if (vwState.cachedSmtcMedia?.hasMedia) {
        return vwState.cachedSmtcMedia;
    }
    return empty;
}

export async function refreshNativeSmtcCache() {
    if (!vwState.isPluginRunning || !settings.store.weMediaSync || vwState.smtcPollInFlight || !Native?.getWallpaperEngineNowPlaying) {
        return;
    }
    vwState.smtcPollInFlight = true;
    try {
        const res = await Native.getWallpaperEngineNowPlaying();
        if (!vwState.isPluginRunning) return;
        if (res && res.hasMedia) {
            vwState.cachedSmtcMedia = {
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
            vwState.cachedSmtcMedia = null;
        }
        pushCurrentMediaSnapshot(false);
    } catch {
        // ignore native SMTC poll failure
    } finally {
        vwState.smtcPollInFlight = false;
    }
}

export function pushCurrentMediaSnapshot(force = false) {
    if (!vwState.isPluginRunning || vwState.currentActiveKind !== "web") return;
    const media = readActiveMediaSession();
    const nonTimelineSig = `${media.hasMedia}|${media.state}|${media.title}|${media.artist}|${media.album}|${media.thumbnail || ""}`;
    const sig = `${nonTimelineSig}|${Math.floor(media.position)}|${media.duration}`;
    if (!force && sig === vwState.lastMediaSignature) return;
    vwState.lastMediaSignature = sig;

    if (vwState.activeWeOverride?.isWebWallGl) {
        postToWebFrame({ type: "vw:media", media });
        return;
    }

    vwState.lastWebNonTimelineSig = nonTimelineSig;
    postToWebFrame({
        __we: 1,
        op: "media",
        ev: { op: "snapshot", ...media }
    });
}

export function syncSceneAudioFallback(paused: boolean) {
    const audioUrl = !vwState.activeWeOverride?.isWebWallGl && vwState.currentActiveKind !== "video"
        ? (vwState.activeWeOverride?.sceneAudioUrl || "")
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

function pollOverlayOcclusionNow() {
    if (!vwState.isPluginRunning || vwState.currentActiveKind !== "web" || !vwState.activeWeOverride?.isWebWallGl || vwState.cachedPaused) {
        if (vwState.lastOcclusionActive) {
            vwState.lastOcclusionActive = false;
            postToWebFrame({ type: "vw:occlusion", occlusion: null });
        }
        return;
    }
    const selectors = '[class*="standardSidebarView_"], [class*="carouselModal_"], [class*="mediaModal_"]';
    const vw = vwState.cachedVw || window.innerWidth || 1;
    const vh = vwState.cachedVh || window.innerHeight || 1;
    const areaThreshold = vw * vh * 0.72;
    const occluders: Array<[number, number, number, number]> = [];
    try {
        const nodes = document.querySelectorAll(selectors);
        nodes.forEach(node => {
            if (!(node instanceof HTMLElement)) return;
            const rect = node.getBoundingClientRect();
            if (rect.width * rect.height < areaThreshold) return;
            const style = window.getComputedStyle(node);
            if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity || "1") < 0.5) return;
            if (node.querySelector(".vc-vw-panel")) return;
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
        vwState.lastOcclusionActive = true;
        postToWebFrame({
            type: "vw:occlusion",
            occlusion: { occluders, epoch: 1, gen: ++vwState.occlusionGen }
        });
    } else if (vwState.lastOcclusionActive) {
        vwState.lastOcclusionActive = false;
        postToWebFrame({ type: "vw:occlusion", occlusion: null });
    }
}

export function pollOverlayOcclusion() {
    if (occlusionFrameId !== null) return;
    occlusionFrameId = window.requestAnimationFrame(() => {
        occlusionFrameId = null;
        pollOverlayOcclusionNow();
    });
}

export function dispatchMediaControlAction(action: string) {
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
