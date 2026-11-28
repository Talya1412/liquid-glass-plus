(() => {
    "use strict";

    const params = new URLSearchParams(location.search);
    const loadId = params.get("loadId") || "";
    const srcSlug = params.get("src") || "";
    const mediaBase = (params.get("mediaBase") || "").replace(/\/+$/, "");
    const localAssetsMode = params.get("localAssets") === "1" ? "lazy" : "fonts";
    const initialFps = Math.max(15, Math.min(120, Number(params.get("fps")) || 60));

    const normalizeFit = v => {
        if (v === "contain" || v === "stretch" || v === "cover") return v;
        if (v === "fill") return "stretch";
        return "cover";
    };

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

    const postEvent = (status, extra) => {
        try {
            window.parent?.postMessage({
                type: "vw:scene-event",
                loadId,
                status,
                ...extra
            }, "*");
        } catch {
            // ignore postMessage failures
        }
    };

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
    let pendingErrorWatchdog = null;

    const scene = ww.createScene(host, {
        fit: normalizeFit(params.get("fit")),
        fps: initialFps,
        volume: 0,
        autoplay: !desiredPaused,
        autoQuality: true,
        fadeIn: true,
        bake: true,
        localAssets: localAssetsMode,
        mountTimeoutMs: 25000,
        properties: initialProps
    });

    const fail = err => {
        if (pendingErrorWatchdog) {
            clearTimeout(pendingErrorWatchdog);
            pendingErrorWatchdog = null;
        }
        const msg = err && err.message ? String(err.message) : String(err || "WebGL scene load error");
        postEvent("error", { detail: msg });
    };

    scene.on("error", err => {
        fail(err);
    });

    pendingErrorWatchdog = setTimeout(() => {
        pendingErrorWatchdog = null;
        if (!settled) fail(new Error("WebWallGL scene timed out while compiling shaders or loading scene.pkg"));
    }, 26000);

    const sourceUrl = `${mediaBase}/${encodeURIComponent(srcSlug)}`;
    const source = ww.httpSource(sourceUrl);

    scene.load(source).then(info => {
        settled = true;
        if (pendingErrorWatchdog) {
            clearTimeout(pendingErrorWatchdog);
            pendingErrorWatchdog = null;
        }
        scene.setVolume(0);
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
                }
            }
            if (typeof data.fit === "string") {
                scene.setFit(normalizeFit(data.fit));
            }
            if (typeof data.fps === "number" && Number.isFinite(data.fps)) {
                scene.setFps(Math.max(15, Math.min(120, data.fps)));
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
        if (pendingErrorWatchdog) {
            clearTimeout(pendingErrorWatchdog);
            pendingErrorWatchdog = null;
        }
        try {
            scene.destroy();
        } catch {
            // already destroyed
        }
    });
})();
