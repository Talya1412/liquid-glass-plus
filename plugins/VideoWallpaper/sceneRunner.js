(() => {
    "use strict";

    const params = new URLSearchParams(location.search);
    const loadId = params.get("loadId") || "";
    const srcSlug = params.get("src") || "";
    const mediaBase = (params.get("mediaBase") || "").replace(/\/+$/, "");
    const localAssetsMode = params.get("localAssets") === "1" ? "lazy" : "fonts";
    const initialFps = Math.max(15, Math.min(120, Number(params.get("fps")) || 60));
    const timeoutMs = Math.max(15000, Math.min(60000, Number(params.get("timeoutMs")) || 25000));
    let currentDpr = Math.max(0, Math.min(2, Number(params.get("renderDpr")) || 0));

    const normalizeFit = v => {
        if (v === "contain" || v === "stretch" || v === "cover") return v;
        if (v === "fill") return "stretch";
        return "cover";
    };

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

    let settled = false;
    let desiredPaused = params.get("paused") === "1";
    let currentVolume = Math.max(0, Math.min(1, Number(params.get("volume")) || 0));
    let pendingErrorWatchdog = null;
    let statsTimer = null;
    let deadTicks = 0;
    let audioUrl = params.get("audioUrl") || "";
    let audioPollTimer = null;
    let audioInFlight = false;
    let audioInstalled = false;
    let audioHealthy = false;
    let audioFailCount = 0;
    const audioLeft = new Float32Array(64);
    const audioRight = new Float32Array(64);
    const audioSnapshot = { left: audioLeft, right: audioRight };

    const uninstallAudioSource = () => {
        audioHealthy = false;
        audioLeft.fill(0);
        audioRight.fill(0);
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
            clearInterval(audioPollTimer);
            audioPollTimer = null;
        }
        uninstallAudioSource();
    };

    const pollAudioOnce = () => {
        if (!audioUrl || !settled || desiredPaused || document.hidden || audioInFlight) return;
        audioInFlight = true;
        fetch(audioUrl, { cache: "no-store" })
            .then(res => (res.ok ? res.arrayBuffer() : null))
            .then(buf => {
                if (!buf || buf.byteLength < 512) {
                    audioFailCount++;
                    if (audioFailCount >= 10) audioHealthy = false;
                    return;
                }
                const f32 = new Float32Array(buf, 0, 128);
                audioLeft.set(f32.subarray(0, 64));
                audioRight.set(f32.subarray(64, 128));
                audioFailCount = 0;
                audioHealthy = true;
            })
            .catch(() => {
                audioFailCount++;
                if (audioFailCount >= 10) audioHealthy = false;
            })
            .finally(() => {
                audioInFlight = false;
            });
    };

    const syncAudioLoop = nextUrl => {
        if (typeof nextUrl === "string") audioUrl = nextUrl.trim();
        else if (nextUrl === null) audioUrl = "";

        if (!audioUrl) {
            stopAudioLoop();
            return;
        }
        installAudioSource();
        if (!audioPollTimer) {
            audioPollTimer = setInterval(pollAudioOnce, 25);
        }
        pollAudioOnce();
    };

    let currentQuality = {
        antiAliasing: normalizeAa(params.get("aa")),
        particles: normalizeTier(params.get("particles")),
        postProcessing: normalizeTier(params.get("post"))
    };

    const scene = ww.createScene(host, {
        fit: normalizeFit(params.get("fit")),
        fps: initialFps,
        renderDpr: currentDpr,
        quality: currentQuality,
        volume: currentVolume,
        autoplay: !desiredPaused,
        autoQuality: true,
        fadeIn: true,
        bake: true,
        localAssets: localAssetsMode,
        mountTimeoutMs: timeoutMs,
        properties: initialProps
    });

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

    const startStatsLoop = () => {
        if (statsTimer) clearInterval(statsTimer);
        deadTicks = 0;
        statsTimer = setInterval(() => {
            if (!settled || desiredPaused || document.hidden) return;
            const st = scene.stats || {};
            const running = st.running !== false;
            const fps = Math.round(Number(st.fps) || 0);
            postMsg({ type: "vw:stats", fps, running });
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

    const sourceUrl = `${mediaBase}/${encodeURIComponent(srcSlug)}`;
    const source = ww.httpSource(sourceUrl);

    scene.load(source).then(info => {
        settled = true;
        if (pendingErrorWatchdog) {
            clearTimeout(pendingErrorWatchdog);
            pendingErrorWatchdog = null;
        }
        scene.setVolume(desiredPaused ? 0 : currentVolume);
        if (initialProps) {
            try {
                scene.setProperties(initialProps);
            } catch {
                // ignore unsupported property update
            }
        }
        if (desiredPaused) {
            scene.pause();
        } else if (scene.paused) {
            scene.resume();
        }
        const width = (info && Number(info.width)) || (scene.canvas && scene.canvas.width) || 0;
        const height = (info && Number(info.height)) || (scene.canvas && scene.canvas.height) || 0;
        postEvent("ready", { width, height });
        startStatsLoop();
        syncAudioLoop(audioUrl);
    }).catch(fail);

    window.addEventListener("message", ev => {
        const data = ev.data;
        if (!data || typeof data !== "object") return;

        if (data.type === "vw:state") {
            if (typeof data.paused === "boolean") {
                desiredPaused = data.paused;
                if (settled) {
                    if (desiredPaused) scene.pause();
                    else scene.resume();
                    scene.setVolume(desiredPaused ? 0 : currentVolume);
                }
            }
            if (typeof data.volume === "number" && Number.isFinite(data.volume)) {
                currentVolume = Math.max(0, Math.min(1, data.volume));
                if (settled) scene.setVolume(desiredPaused ? 0 : currentVolume);
            }
            if (typeof data.fit === "string") {
                scene.setFit(normalizeFit(data.fit));
            }
            if (typeof data.fps === "number" && Number.isFinite(data.fps)) {
                scene.setFps(Math.max(15, Math.min(120, data.fps)));
            }
            if (typeof data.renderDpr === "number" && Number.isFinite(data.renderDpr)) {
                const nextDpr = Math.max(0, Math.min(2, data.renderDpr));
                if (Math.abs(nextDpr - currentDpr) > 0.01) {
                    currentDpr = nextDpr;
                    scene.setRenderDpr(nextDpr);
                }
            }
            if (data.quality && typeof data.quality === "object") {
                const nextQ = {
                    antiAliasing: normalizeAa(data.quality.antiAliasing ?? currentQuality.antiAliasing),
                    particles: normalizeTier(data.quality.particles ?? currentQuality.particles),
                    postProcessing: normalizeTier(data.quality.postProcessing ?? currentQuality.postProcessing)
                };
                if (
                    nextQ.antiAliasing !== currentQuality.antiAliasing ||
                    nextQ.particles !== currentQuality.particles ||
                    nextQ.postProcessing !== currentQuality.postProcessing
                ) {
                    currentQuality = nextQ;
                    scene.setQuality(nextQ);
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

    window.addEventListener("pagehide", () => {
        stopWatchers();
        try {
            scene.destroy();
        } catch {
            // already destroyed
        }
    });
})();
