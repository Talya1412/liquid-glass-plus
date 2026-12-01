(() => {
    "use strict";

    const params = new URLSearchParams(location.search);
    const loadId = params.get("loadId") || "";
    const srcSlug = params.get("src") || "";
    const mediaBase = (params.get("mediaBase") || "").replace(/\/+$/, "");
    const localAssetsMode = params.get("localAssets") === "1" ? "lazy" : "fonts";
    const initialFps = Math.max(15, Math.min(120, Number(params.get("fps")) || 60));
    const timeoutMs = Math.max(15000, Math.min(60000, Number(params.get("timeoutMs")) || 25000));
    const initialDpr = Number(params.get("renderDpr")) || 0;
    let currentDpr = initialDpr > 0
        ? Math.max(0.5, Math.min(2, initialDpr))
        : Math.min(window.devicePixelRatio || 1, 1);
    let requestedDpr = currentDpr;
    let requestedFps = initialFps;
    let currentFps = initialFps;
    let adaptiveLevel = 0;
    let lowFpsSamples = 0;
    let recoveryFpsSamples = 0;

    const normalizeFit = v => {
        if (v === "contain" || v === "stretch" || v === "cover") return v;
        if (v === "fill") return "stretch";
        return "cover";
    };

    let currentFit = normalizeFit(params.get("fit"));

    const normalizeAa = v => (v === "fxaa" || v === "msaa2" || v === "msaa4" ? v : "off");
    const normalizeTier = v => (v === "low" || v === "medium" || v === "off" ? v : "high");

    const flattenProps = raw => {
        if (!raw || typeof raw !== "object") return undefined;
        const out = {};
        let hasAny = false;
        for (const [k, v] of Object.entries(raw)) {
            if (v !== null && typeof v === "object" && "value" in v) {
                if (typeof v.value === "boolean" || typeof v.value === "number" || typeof v.value === "string") {
                    out[k] = v.value;
                    hasAny = true;
                }
            } else if (typeof v === "boolean" || typeof v === "number" || typeof v === "string") {
                out[k] = v;
                hasAny = true;
            }
        }
        return hasAny ? out : undefined;
    };

    let initialProps;
    const rawPropsParam = params.get("props");
    if (rawPropsParam) {
        try {
            initialProps = flattenProps(JSON.parse(rawPropsParam));
        } catch {
            initialProps = undefined;
        }
    }

    const postMsg = payload => {
        try {
            window.parent?.postMessage({ loadId, ...payload }, "*");
        } catch {
            // ignore postMessage failures
        }
    };

    const postEvent = (status, extra) => postMsg({ type: "vw:scene-event", status, ...extra });

    const ww = globalThis.WebWallGL;
    if (!ww || typeof ww.createScene !== "function" || typeof ww.httpSource !== "function") {
        postEvent("error", { detail: "WebWallGL runtime failed to load" });
        return;
    }

    const host = document.getElementById("wp");
    if (!host || !mediaBase || !srcSlug) {
        postEvent("error", { detail: "Missing WebWallGL scene source" });
        return;
    }

    let alive = true;
    let settled = false;
    let desiredPaused = params.get("paused") === "1";
    let isOccluded = false;
    let currentVolume = Math.max(0, Math.min(1, Number(params.get("volume")) || 0));
    let pendingErrorWatchdog = null;
    let statsTimer = null;
    let deadTicks = 0;
    let audioUrl = params.get("audioUrl") || "";
    let audioPollTimer = null;
    let audioInFlight = false;
    let audioRequestController = null;
    let audioRequestTimeout = null;
    let audioRequestGeneration = 0;
    let audioFetchUrl = "";
    let audioInstalled = false;
    let audioHealthy = false;
    let audioFailCount = 0;
    const audioLeft = new Float32Array(64);
    const audioRight = new Float32Array(64);
    const audioSnapshot = { left: audioLeft, right: audioRight };
    const hiddenAudioLayers = new Set();
    let freezeCanvas = null;
    let freezeContext = null;

    const syncAudioBarsVisibility = wantVisible => {
        try {
            const layers = globalThis.__scene && globalThis.__scene.layers;
            if (!Array.isArray(layers)) return;
            for (let i = 0; i < layers.length; i++) {
                const layer = layers[i];
                if (!layer || typeof layer.image !== "string") continue;
                if (layer.image.indexOf("composelayer") < 0) continue;
                const fx = Array.isArray(layer.effects) ? layer.effects : [];
                let hasBars = false;
                for (let j = 0; j < fx.length; j++) {
                    if (fx[j] && typeof fx[j].file === "string" && fx[j].file.indexOf("Simple_Audio_Bars") >= 0) {
                        hasBars = true;
                        break;
                    }
                }
                if (!hasBars) continue;
                if (!wantVisible) {
                    layer.visible = false;
                    if (layer.visibleSelf !== undefined) layer.visibleSelf = false;
                    hiddenAudioLayers.add(layer);
                } else if (hiddenAudioLayers.has(layer)) {
                    layer.visible = true;
                    if (layer.visibleSelf !== undefined) layer.visibleSelf = true;
                    hiddenAudioLayers.delete(layer);
                }
            }
        } catch {
            // ignore layer introspection failure
        }
    };

    const mediaControls = {
        play: () => postMsg({ type: "vw:media-control", action: "play" }),
        pause: () => postMsg({ type: "vw:media-control", action: "pause" }),
        playPause: () => postMsg({ type: "vw:media-control", action: "playPause" }),
        skipNext: () => postMsg({ type: "vw:media-control", action: "skipNext" }),
        skipPrevious: () => postMsg({ type: "vw:media-control", action: "skipPrevious" })
    };

    const applyMediaSnapshot = media => {
        if (!settled || typeof scene.setMedia !== "function") return;
        try {
            if (!media || !media.hasMedia) {
                if (typeof ww.createMediaSource === "function") {
                    scene.setMedia(ww.createMediaSource({ hasMedia: false, state: 0 }, mediaControls));
                } else {
                    scene.setMedia(null);
                }
                return;
            }
            if (typeof ww.createMediaSource === "function") {
                scene.setMedia(ww.createMediaSource({
                    hasMedia: true,
                    playing: Boolean(media.playing),
                    state: Number.isFinite(Number(media.state)) ? Number(media.state) : (media.playing ? 1 : 2),
                    title: String(media.title || ""),
                    artist: String(media.artist || ""),
                    album: String(media.album || ""),
                    albumArtist: String(media.albumArtist || media.artist || ""),
                    position: Number(media.position) || 0,
                    duration: Number(media.duration) || 0,
                    hasThumbnail: Boolean(media.thumbnail),
                    thumbnail: media.thumbnail ? String(media.thumbnail) : undefined
                }, mediaControls));
            }
        } catch {
            // ignore unsupported media update
        }
    };

    const uninstallAudioSource = () => {
        audioHealthy = false;
        audioLeft.fill(0);
        audioRight.fill(0);
        syncAudioBarsVisibility(false);
        if (audioInstalled) {
            audioInstalled = false;
            try {
                scene.setAudio(null);
            } catch {
                // ignore
            }
        }
    };

    const installAudioSource = () => {
        if (audioInstalled) return;
        audioInstalled = true;
        try {
            scene.setAudio({
                snapshot() {
                    return audioHealthy ? audioSnapshot : null;
                }
            });
        } catch {
            audioInstalled = false;
        }
    };

    const stopAudioLoop = () => {
        if (audioPollTimer) {
            clearTimeout(audioPollTimer);
            audioPollTimer = null;
        }
        audioRequestGeneration++;
        if (audioRequestTimeout) {
            clearTimeout(audioRequestTimeout);
            audioRequestTimeout = null;
        }
        if (audioRequestController) {
            audioRequestController.abort();
            audioRequestController = null;
        }
        audioInFlight = false;
        audioFetchUrl = "";
        uninstallAudioSource();
    };

    let audioSilentTicks = 0;

    const scheduleNextAudioPoll = delayMs => {
        if (!audioUrl || !alive || desiredPaused || isOccluded || document.hidden) return;
        if (audioPollTimer) clearTimeout(audioPollTimer);
        audioPollTimer = setTimeout(pollAudioOnce, delayMs);
    };

    const canPollAudio = () => Boolean(audioUrl && alive && settled && !desiredPaused && !isOccluded && !document.hidden);

    const syncAudioPollingState = () => {
        if (!audioUrl || !alive) {
            stopAudioLoop();
            return;
        }
        if (!canPollAudio()) {
            if (audioPollTimer) {
                clearTimeout(audioPollTimer);
                audioPollTimer = null;
            }
            if (audioRequestTimeout) {
                clearTimeout(audioRequestTimeout);
                audioRequestTimeout = null;
            }
            if (audioRequestController) {
                audioRequestGeneration++;
                audioRequestController.abort();
                audioRequestController = null;
            }
            audioInFlight = false;
            return;
        }
        if (!audioPollTimer && !audioInFlight) pollAudioOnce();
    };

    const getAudioFetchUrls = () => {
        const fallback = audioUrl;
        try {
            const parsed = new URL(audioUrl, location.href);
            if (/\/spectrum\/?$/.test(parsed.pathname)) {
                parsed.pathname = parsed.pathname.replace(/\/spectrum\/?$/, "/spectrum-v2");
                return { primary: parsed.href, fallback };
            }
        } catch {
            // Use the supplied endpoint when it is not a valid URL.
        }
        return { primary: fallback, fallback };
    };

    const pollAudioOnce = () => {
        audioPollTimer = null;
        if (!canPollAudio() || audioInFlight) return;
        audioInFlight = true;
        if (!audioFetchUrl) audioFetchUrl = getAudioFetchUrls().primary;
        const fallbackUrl = getAudioFetchUrls().fallback;
        const requestGeneration = ++audioRequestGeneration;
        const controller = new AbortController();
        audioRequestController = controller;
        audioRequestTimeout = setTimeout(() => controller.abort(), 1500);
        Promise.resolve()
            .then(() => fetch(audioFetchUrl, { cache: "no-store", signal: controller.signal }))
            .then(res => {
                if (!res.ok) {
                    if (audioFetchUrl !== fallbackUrl) audioFetchUrl = fallbackUrl;
                    return null;
                }
                return res.arrayBuffer();
            })
            .then(buf => {
                if (requestGeneration !== audioRequestGeneration || !canPollAudio()) return;
                if (!buf || buf.byteLength < 512) {
                    if (audioFetchUrl !== fallbackUrl) audioFetchUrl = fallbackUrl;
                    audioFailCount++;
                    if (audioFailCount >= 10) audioHealthy = false;
                    scheduleNextAudioPoll(audioFailCount >= 10 ? 500 : 120);
                    return;
                }
                const f32 = new Float32Array(buf, 0, 128);
                let peak = 0;
                for (let i = 0; i < 64; i++) {
                    const left = f32[i];
                    const right = f32[i + 64];
                    audioLeft[i] = left;
                    audioRight[i] = right;
                    if (left > peak) peak = left;
                    if (right > peak) peak = right;
                }
                audioSilentTicks = peak > 0.002 ? 0 : Math.min(200, audioSilentTicks + 1);
                audioFailCount = 0;
                if (!audioHealthy) {
                    audioHealthy = true;
                    syncAudioBarsVisibility(true);
                }
                scheduleNextAudioPoll(audioSilentTicks >= 40 ? 160 : 40);
            })
            .catch(() => {
                if (requestGeneration !== audioRequestGeneration) return;
                if (audioFetchUrl !== fallbackUrl) audioFetchUrl = fallbackUrl;
                if (!canPollAudio()) return;
                audioFailCount++;
                if (audioFailCount >= 10) audioHealthy = false;
                scheduleNextAudioPoll(audioFailCount >= 10 ? 500 : 120);
            })
            .finally(() => {
                if (requestGeneration === audioRequestGeneration) {
                    if (audioRequestTimeout) {
                        clearTimeout(audioRequestTimeout);
                        audioRequestTimeout = null;
                    }
                    audioRequestController = null;
                    audioInFlight = false;
                    if (canPollAudio() && !audioPollTimer) scheduleNextAudioPoll(0);
                }
            });
    };

    const syncAudioLoop = nextUrl => {
        if (typeof nextUrl === "string") audioUrl = nextUrl.trim();
        else if (nextUrl === null) audioUrl = "";

        if (!audioUrl) {
            stopAudioLoop();
            return;
        }
        audioFetchUrl = "";
        installAudioSource();
        audioSilentTicks = 0;
        syncAudioPollingState();
    };

    let currentQuality = {
        antiAliasing: normalizeAa(params.get("aa")),
        particles: normalizeTier(params.get("particles")),
        postProcessing: normalizeTier(params.get("post"))
    };
    let requestedQuality = { ...currentQuality };

    const resetAdaptiveState = () => {
        adaptiveLevel = 0;
        lowFpsSamples = 0;
        recoveryFpsSamples = 0;
    };

    let currentVideoTexScale = Math.max(0, Math.min(1, Number(params.get("videoTexScale")) || 0));
    if (currentDpr > 0) currentDpr = Math.min(currentDpr, 2 / (currentVideoTexScale || 1));
    requestedDpr = currentDpr;

    const scene = ww.createScene(host, {
        fit: currentFit,
        fps: initialFps,
        renderDpr: currentDpr,
        videoTexScale: currentVideoTexScale,
        quality: currentQuality,
        volume: currentVolume,
        autoplay: true,
        autoQuality: params.get("autoq") !== "0",
        fadeIn: true,
        bake: true,
        localAssets: localAssetsMode,
        mountTimeoutMs: timeoutMs,
        properties: initialProps
    });

    const syncAdaptiveQuality = () => {
        if (!settled) return;
        const scaleFactor = adaptiveLevel >= 2 ? 0.7 : adaptiveLevel === 1 ? 0.85 : 1;
        const automaticDpr = Math.min(window.devicePixelRatio || 1, 1);
        const requestedScale = requestedDpr > 0 ? requestedDpr : automaticDpr;
        const budgetScale = currentVideoTexScale > 0
            ? Math.min(requestedScale, 2 / currentVideoTexScale)
            : requestedScale;
        const nextDpr = budgetScale > 0 ? Math.max(0.5, Math.min(2, budgetScale * scaleFactor)) : 0;
        if (Math.abs(nextDpr - currentDpr) > 0.01) {
            currentDpr = nextDpr;
            scene.setRenderDpr(nextDpr);
        }

        const steps = adaptiveLevel >= 2 ? 2 : adaptiveLevel === 1 ? 1 : 0;
        const downshift = value => {
            const tiers = ["high", "medium", "low", "off"];
            return tiers[Math.min(tiers.length - 1, Math.max(0, tiers.indexOf(value)) + steps)];
        };
        const nextQuality = {
            antiAliasing: adaptiveLevel > 0 ? "off" : requestedQuality.antiAliasing,
            particles: downshift(requestedQuality.particles),
            postProcessing: downshift(requestedQuality.postProcessing)
        };
        if (
            nextQuality.antiAliasing !== currentQuality.antiAliasing ||
            nextQuality.particles !== currentQuality.particles ||
            nextQuality.postProcessing !== currentQuality.postProcessing
        ) {
            currentQuality = nextQuality;
            scene.setQuality(nextQuality);
        }

        const nextFps = Math.max(15, Math.min(requestedFps, 120));
        if (nextFps !== currentFps) {
            currentFps = nextFps;
            if (typeof scene.setFps === "function") scene.setFps(nextFps);
        }
    };

    let captureCanvas = null;
    let captureContext = null;
    let lastCaptureAt = 0;
    const captureRgba64 = new Uint8Array(64 * 64 * 4);

    const stopWatchers = () => {
        if (pendingErrorWatchdog) {
            clearTimeout(pendingErrorWatchdog);
            pendingErrorWatchdog = null;
        }
        if (statsTimer) {
            clearInterval(statsTimer);
            statsTimer = null;
        }
        stopAudioLoop();
    };

    const fail = err => {
        stopWatchers();
        if (err && err.name === "ContextLostError") {
            postEvent("context-lost", { detail: err.message ? String(err.message) : "WebGL context lost" });
            return;
        }
        const msg = err && err.message ? String(err.message) : String(err || "WebGL scene load error");
        postEvent("error", { detail: msg });
    };

    scene.on("error", fail);

    pendingErrorWatchdog = setTimeout(() => {
        pendingErrorWatchdog = null;
        if (!settled) fail(new Error("WebWallGL scene timed out while compiling shaders or loading scene.pkg"));
    }, timeoutMs + 1500);

    const stopStatsLoop = () => {
        if (!statsTimer) return;
        clearInterval(statsTimer);
        statsTimer = null;
    };

    const startStatsLoop = () => {
        if (statsTimer || !settled || desiredPaused || document.hidden) return;
        deadTicks = 0;
        statsTimer = setInterval(() => {
            if (!settled || desiredPaused || document.hidden) {
                stopStatsLoop();
                return;
            }
            const st = scene.stats || {};
            const running = st.running !== false;
            const fps = Math.round(Number(st.fps) || 0);
            postMsg({ type: "vw:stats", fps, running });
            if (running && fps > 0) {
                const lowThreshold = Math.max(8, currentFps * 0.7);
                if (fps < lowThreshold) {
                    lowFpsSamples++;
                    recoveryFpsSamples = 0;
                    if (lowFpsSamples >= 3 && adaptiveLevel < 2) {
                        adaptiveLevel++;
                        lowFpsSamples = 0;
                        syncAdaptiveQuality();
                    }
                } else if (fps >= currentFps * 0.88) {
                    recoveryFpsSamples++;
                    lowFpsSamples = 0;
                    if (recoveryFpsSamples >= 6 && adaptiveLevel > 0) {
                        adaptiveLevel--;
                        recoveryFpsSamples = 0;
                        syncAdaptiveQuality();
                    }
                } else {
                    lowFpsSamples = 0;
                    recoveryFpsSamples = 0;
                }
            }
            if (!running) {
                deadTicks++;
                if (deadTicks >= 12) {
                    fail(new Error("WebWallGL render loop stopped unexpectedly"));
                }
            } else {
                deadTicks = 0;
            }
        }, 1000);
    };

    const ensureFreezeCanvas = () => {
        if (freezeCanvas && freezeCanvas.isConnected) return freezeCanvas;
        freezeCanvas = document.createElement("canvas");
        freezeCanvas.setAttribute("aria-hidden", "true");
        Object.assign(freezeCanvas.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            pointerEvents: "none",
            display: "none",
            zIndex: "2"
        });
        (document.body || host).appendChild(freezeCanvas);
        freezeContext = freezeCanvas.getContext("2d", { alpha: false });
        return freezeCanvas;
    };

    const freezeCurrentFrame = () => {
        const source = (scene && scene.canvas) || (host && host.querySelector && host.querySelector("canvas"));
        if (!source || !source.width || !source.height) return false;
        const canvas = ensureFreezeCanvas();
        if (!freezeContext) freezeContext = canvas.getContext("2d", { alpha: false });
        if (!freezeContext) return false;
        try {
            const width = Math.max(1, window.innerWidth || source.width);
            const height = Math.max(1, window.innerHeight || source.height);
            if (canvas.width !== width) canvas.width = width;
            if (canvas.height !== height) canvas.height = height;
            freezeContext.drawImage(source, 0, 0, width, height);
            canvas.style.display = "block";
            return true;
        } catch {
            canvas.style.display = "none";
            return false;
        }
    };

    const pauseScene = () => {
        freezeCurrentFrame();
        scene.pause();
        syncAudioPollingState();
        stopStatsLoop();
    };

    const resumeScene = () => {
        scene.resume();
        startStatsLoop();
        syncAudioPollingState();
        if (freezeCanvas) {
            window.requestAnimationFrame(() => {
                if (!desiredPaused && freezeCanvas) freezeCanvas.style.display = "none";
            });
        }
    };

    const syncVisibilityRuntime = () => {
        if (document.hidden || desiredPaused) stopStatsLoop();
        else startStatsLoop();
        syncAudioPollingState();
    };

    const sourceUrl = `${mediaBase}/${encodeURIComponent(srcSlug)}`;
    const source = ww.httpSource(sourceUrl);

    scene.load(source).then(info => {
        settled = true;
        if (pendingErrorWatchdog) {
            clearTimeout(pendingErrorWatchdog);
            pendingErrorWatchdog = null;
        }
        scene.setVolume(desiredPaused ? 0 : currentVolume);
        syncAdaptiveQuality();
        if (initialProps) {
            try {
                scene.setProperties(initialProps);
            } catch {
                // ignore unsupported property update
            }
        }
        const width = (info && Number(info.width)) || (scene.canvas && scene.canvas.width) || 0;
        const height = (info && Number(info.height)) || (scene.canvas && scene.canvas.height) || 0;
        const getRendererCapabilities = () => {
            try {
                const cvs = (scene && scene.canvas) || (host && host.querySelector && host.querySelector("canvas"));
                if (!cvs || typeof cvs.getContext !== "function") return { softRender: false, renderer: "", maxTextureSize: 0 };
                const gl = cvs.getContext("webgl2") || cvs.getContext("webgl") || cvs.getContext("experimental-webgl");
                if (!gl) return { softRender: false, renderer: "", maxTextureSize: 0 };
                let renderer = "";
                try {
                    const ext = gl.getExtension("WEBGL_debug_renderer_info");
                    if (ext) renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "");
                } catch {}
                if (!renderer) renderer = String(gl.getParameter(gl.RENDERER) || "");
                let maxTextureSize = 0;
                try {
                    maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
                } catch {}
                return {
                    softRender: /swiftshader|software|llvmpipe|softpipe|microsoft basic render|angle \(software/i.test(renderer),
                    renderer,
                    maxTextureSize
                };
            } catch {
                return { softRender: false, renderer: "", maxTextureSize: 0 };
            }
        };
        const announceReady = () => {
            if (!alive) return;
            try {
                const capabilities = getRendererCapabilities();
                postEvent("ready", { width, height, ...capabilities });
                startStatsLoop();
                syncAudioLoop(audioUrl);
                if (!audioUrl) syncAudioBarsVisibility(false);
            } catch (err) {
                fail(err);
            }
        };
        if (typeof window.requestAnimationFrame === "function") {
            window.requestAnimationFrame(() => {
                if (desiredPaused) pauseScene();
                else if (scene.paused) resumeScene();
                window.requestAnimationFrame(announceReady);
            });
        } else {
            if (desiredPaused) pauseScene();
            else if (scene.paused) resumeScene();
            announceReady();
        }
    }).catch(fail);

    window.addEventListener("message", ev => {
        const data = ev.data;
        if (!data || typeof data !== "object") return;

        if (data.type === "vw:capture") {
            try {
                const now = Date.now();
                if (now - lastCaptureAt < 1000) return;
                lastCaptureAt = now;
                const srcCanvas = scene && scene.canvas;
                if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return;
                const w = 320;
                const h = Math.max(90, Math.round((srcCanvas.height / srcCanvas.width) * w));
                if (!captureCanvas) {
                    captureCanvas = document.createElement("canvas");
                    captureContext = captureCanvas.getContext("2d", { willReadFrequently: true });
                }
                if (!captureContext) return;
                if (captureCanvas.width !== w) captureCanvas.width = w;
                if (captureCanvas.height !== h) captureCanvas.height = h;
                let dataUrl = "";
                captureContext.drawImage(srcCanvas, 0, 0, w, h);
                dataUrl = captureCanvas.toDataURL("image/jpeg", 0.82);
                if (captureCanvas.width !== 64) captureCanvas.width = 64;
                if (captureCanvas.height !== 64) captureCanvas.height = 64;
                captureContext = captureCanvas.getContext("2d", { willReadFrequently: true });
                let rgba64 = null;
                if (captureContext) {
                    captureContext.drawImage(srcCanvas, 0, 0, 64, 64);
                    captureRgba64.set(captureContext.getImageData(0, 0, 64, 64).data);
                    rgba64 = captureRgba64;
                }
                postMsg({ type: "vw:snapshot", loadId, dataUrl, rgba64 });
            } catch {
                // ignore capture failure on tainted canvas
            }
            return;
        }

        if (data.type === "vw:state") {
            if (typeof data.paused === "boolean" && data.paused !== desiredPaused) {
                desiredPaused = data.paused;
                if (settled) {
                    if (desiredPaused) pauseScene();
                    else resumeScene();
                    scene.setVolume(desiredPaused ? 0 : currentVolume);
                }
            }
            if (typeof data.volume === "number" && Number.isFinite(data.volume)) {
                const nextVolume = Math.max(0, Math.min(1, data.volume));
                if (nextVolume !== currentVolume) {
                    currentVolume = nextVolume;
                    if (settled) scene.setVolume(desiredPaused ? 0 : currentVolume);
                }
            }
            if (typeof data.fit === "string") {
                const nextFit = normalizeFit(data.fit);
                if (nextFit !== currentFit) {
                    currentFit = nextFit;
                    scene.setFit(nextFit);
                }
            }
            if (typeof data.fps === "number" && Number.isFinite(data.fps)) {
                const nextFps = Math.max(15, Math.min(120, data.fps));
                if (nextFps !== requestedFps) {
                    if (Math.abs(nextFps - requestedFps) >= 5) resetAdaptiveState();
                    requestedFps = nextFps;
                    syncAdaptiveQuality();
                }
            }
            if (typeof data.renderDpr === "number" && Number.isFinite(data.renderDpr)) {
                const nextDpr = Math.max(0, Math.min(2, data.renderDpr));
                if (Math.abs(nextDpr - requestedDpr) > 0.01) {
                    requestedDpr = nextDpr;
                    syncAdaptiveQuality();
                }
            }
            if (typeof data.videoTexScale === "number" && Number.isFinite(data.videoTexScale)) {
                const nextVts = Math.max(0, Math.min(1, data.videoTexScale));
                if (Math.abs(nextVts - currentVideoTexScale) > 0.01) {
                    currentVideoTexScale = nextVts;
                    if (typeof scene.setVideoTexScale === "function") scene.setVideoTexScale(nextVts);
                    syncAdaptiveQuality();
                }
            }
            if (data.quality && typeof data.quality === "object") {
                const nextQ = {
                    antiAliasing: normalizeAa(data.quality.antiAliasing ?? requestedQuality.antiAliasing),
                    particles: normalizeTier(data.quality.particles ?? requestedQuality.particles),
                    postProcessing: normalizeTier(data.quality.postProcessing ?? requestedQuality.postProcessing)
                };
                if (
                    nextQ.antiAliasing !== requestedQuality.antiAliasing ||
                    nextQ.particles !== requestedQuality.particles ||
                    nextQ.postProcessing !== requestedQuality.postProcessing
                ) {
                    requestedQuality = nextQ;
                    resetAdaptiveState();
                    syncAdaptiveQuality();
                }
            }
            if (data.audioUrl !== undefined) {
                syncAudioLoop(data.audioUrl === null ? null : String(data.audioUrl || ""));
            }
            if (data.properties && typeof data.properties === "object") {
                const flat = flattenProps(data.properties);
                if (flat) {
                    try {
                        scene.setProperties(flat);
                    } catch {
                        // ignore invalid properties
                    }
                }
            }
            return;
        }

        if (data.type === "vw:props" && data.properties && typeof data.properties === "object") {
            const flat = flattenProps(data.properties);
            if (flat) {
                try {
                    scene.setProperties(flat);
                } catch {
                    // ignore invalid properties
                }
            }
            return;
        }

        if (data.type === "vw:media") {
            applyMediaSnapshot(data.media);
            return;
        }

        if (data.type === "vw:occlusion" && typeof scene.setOcclusion === "function") {
            isOccluded = Boolean(data.occlusion && Array.isArray(data.occlusion.occluders) && data.occlusion.occluders.length > 0);
            try {
                scene.setOcclusion(data.occlusion || null);
            } catch {
                // ignore occlusion update failure
            }
            syncAudioPollingState();
            return;
        }

        if (data.type === "vw:wheel" && typeof scene.pushWheel === "function") {
            if (settled && !desiredPaused) {
                scene.pushWheel(Number(data.dx) || 0, Number(data.dy) || 0, Number(data.mode) || 0, Number(data.mods) || 0);
            }
            return;
        }

        if (data.type === "vw:pointer") {
            if (settled && !desiredPaused && typeof data.u === "number" && typeof data.v === "number") {
                scene.pushPointer(data.u, data.v, Number(data.buttons) || 0, Number(data.mods) || 0);
            }
            return;
        }

        if (data.type === "vw:pointer-leave") {
            if (settled) scene.pointerLeave();
        }
    });

    document.addEventListener("visibilitychange", syncVisibilityRuntime);

    window.addEventListener("pagehide", () => {
        alive = false;
        document.removeEventListener("visibilitychange", syncVisibilityRuntime);
        stopWatchers();
        try {
            scene.destroy();
        } catch {
            // already destroyed
        }
    });
})();
