/*
 * Equicord UserPlugin: VideoWallpaper (Parallax, Cursor FX, UI Guard, Focus & GPU Probe)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { postToWebFrame, syncSceneFrameState } from "./vwMediaBridge";
import { settings } from "./vwSettings";
import { vwState } from "./vwState";
import {
    BACKDROP_ID,
    FX_CANVAS_ID,
    IMAGE_ID,
    VIDEO_ID,
    WEB_ID
} from "./vwTypes";

const PARALLAX_ELEMENT_IDS = [VIDEO_ID, IMAGE_ID, WEB_ID, BACKDROP_ID] as const;

class FxPointRing {
    private readonly xs: Float64Array;
    private readonly ys: Float64Array;
    private readonly times: Float64Array;
    private head = 0;
    length = 0;

    constructor(private readonly capacity: number) {
        this.xs = new Float64Array(capacity);
        this.ys = new Float64Array(capacity);
        this.times = new Float64Array(capacity);
    }

    push(x: number, y: number, time: number) {
        const index = (this.head + this.length) % this.capacity;
        this.xs[index] = x;
        this.ys[index] = y;
        this.times[index] = time;
        if (this.length < this.capacity) {
            this.length++;
        } else {
            this.head = (this.head + 1) % this.capacity;
        }
    }

    x(index: number) {
        return this.xs[(this.head + index) % this.capacity];
    }

    y(index: number) {
        return this.ys[(this.head + index) % this.capacity];
    }

    time(index: number) {
        return this.times[(this.head + index) % this.capacity];
    }

    dropOldest() {
        if (this.length <= 0) return;
        this.head = (this.head + 1) % this.capacity;
        this.length--;
    }

    clear() {
        this.head = 0;
        this.length = 0;
    }
}

const fxTrail = new FxPointRing(72);
const fxRings = new FxPointRing(16);
let parallaxElements: Array<HTMLElement | null> | null = null;
let fxCanvas: HTMLCanvasElement | null = null;
let fxContext: CanvasRenderingContext2D | null = null;
let fxDpr = 0;
let fxReleaseTimer: number | null = null;
let prismRafPending = false;
let pendingPrismTarget: EventTarget | null = null;
let pendingPrismX = 0;
let pendingPrismY = 0;
let cachedPrismRect: DOMRect | null = null;
let prismResizeObserver: ResizeObserver | null = null;
let pluginStartedAt = 0;
let wheelRafId: number | null = null;
let pendingWheel: { x: number; y: number; dx: number; dy: number; mode: number; } | null = null;

function getParallaxElements() {
    if (parallaxElements) return parallaxElements;
    parallaxElements = PARALLAX_ELEMENT_IDS.map(id => document.getElementById(id) as HTMLElement | null);
    return parallaxElements;
}

export function invalidateParallaxElements() {
    parallaxElements = null;
}

function handleWindowScroll(e: Event) {
    if (!lastPrismEl || !cachedPrismRect) return;
    const target = e.target;
    if (target === document || (target instanceof Node && target.contains(lastPrismEl))) {
        cachedPrismRect = null;
    }
}

function invalidateFxDpr() {
    fxDpr = 0;
    cachedPrismRect = null;
}

if (typeof window !== "undefined") {
    window.addEventListener("resize", invalidateFxDpr, { passive: true });
    window.addEventListener("scroll", handleWindowScroll, { passive: true, capture: true });
}

export function kickParallaxLoop(targetX: number, targetY: number) {
    vwState.parallaxTargetX = targetX;
    vwState.parallaxTargetY = targetY;
    if (vwState.parallaxRafId !== null) return;
    vwState.parallaxLastAt = performance.now();
    const step = (now: number) => {
        const dt = Math.min(48, Math.max(1, now - vwState.parallaxLastAt));
        vwState.parallaxLastAt = now;
        const alpha = 1 - Math.exp(-dt / 85);
        vwState.parallaxCurX += (vwState.parallaxTargetX - vwState.parallaxCurX) * alpha;
        vwState.parallaxCurY += (vwState.parallaxTargetY - vwState.parallaxCurY) * alpha;

        const dx = Math.abs(vwState.parallaxTargetX - vwState.parallaxCurX);
        const dy = Math.abs(vwState.parallaxTargetY - vwState.parallaxCurY);
        const settled = dx < 0.08 && dy < 0.08;
        const px = settled && Math.abs(vwState.parallaxTargetX) < 0.08 ? 0 : Number(vwState.parallaxCurX.toFixed(2));
        const py = settled && Math.abs(vwState.parallaxTargetY) < 0.08 ? 0 : Number(vwState.parallaxCurY.toFixed(2));
        const val = px === 0 && py === 0 ? "0px 0px" : `${px}px ${py}px`;

        for (const el of getParallaxElements()) {
            if (el && el.style.display !== "none" && el.style.translate !== val) el.style.translate = val;
        }

        const pausedAwayFromCenter = vwState.cachedPaused
            && (Math.abs(vwState.parallaxTargetX) >= 0.08 || Math.abs(vwState.parallaxTargetY) >= 0.08);
        if (settled || pausedAwayFromCenter || !vwState.isPluginRunning) {
            vwState.parallaxCurX = px;
            vwState.parallaxCurY = py;
            vwState.parallaxRafId = null;
            return;
        }
        vwState.parallaxRafId = window.requestAnimationFrame(step);
    };
    vwState.parallaxRafId = window.requestAnimationFrame(step);
}

export function clearFxVisuals() {
    if (fxReleaseTimer !== null) {
        window.clearTimeout(fxReleaseTimer);
        fxReleaseTimer = null;
    }
    fxTrail.clear();
    fxRings.clear();
    vwState.fxTrailPoints.length = 0;
    vwState.fxBurstRings.length = 0;
    document.getElementById(FX_CANVAS_ID)?.remove();
    fxCanvas = null;
    fxContext = null;
    fxDpr = 0;
}

function clearFxCanvasContent() {
    if (!fxCanvas || !fxContext || fxCanvas.width <= 0 || fxCanvas.height <= 0) return;
    fxContext.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
}

function releaseFxBackingStore() {
    if (!fxCanvas || fxTrail.length > 0 || fxRings.length > 0) return;
    fxCanvas.width = 0;
    fxCanvas.height = 0;
    fxContext = null;
    fxDpr = 0;
}

function scheduleFxBackingRelease() {
    if (fxReleaseTimer !== null) window.clearTimeout(fxReleaseTimer);
    fxReleaseTimer = window.setTimeout(() => {
        fxReleaseTimer = null;
        releaseFxBackingStore();
    }, 3000);
}

export function syncInteractionPlaybackState(paused: boolean) {
    if (paused) {
        vwState.parallaxTargetX = 0;
        vwState.parallaxTargetY = 0;
        if (vwState.parallaxRafId === null && (Math.abs(vwState.parallaxCurX) >= 0.08 || Math.abs(vwState.parallaxCurY) >= 0.08)) {
            kickParallaxLoop(0, 0);
        }
        if (vwState.fxRafId !== null) {
            window.cancelAnimationFrame(vwState.fxRafId);
            vwState.fxRafId = null;
        }
        fxTrail.clear();
        fxRings.clear();
        vwState.fxTrailPoints.length = 0;
        vwState.fxBurstRings.length = 0;
        clearFxCanvasContent();
        if (fxCanvas && fxReleaseTimer === null) scheduleFxBackingRelease();
        return;
    }
    if (fxReleaseTimer !== null) {
        window.clearTimeout(fxReleaseTimer);
        fxReleaseTimer = null;
    }
    if (
        vwState.parallaxRafId === null
        && (Math.abs(vwState.parallaxTargetX - vwState.parallaxCurX) >= 0.08 || Math.abs(vwState.parallaxTargetY - vwState.parallaxCurY) >= 0.08)
    ) {
        kickParallaxLoop(vwState.parallaxTargetX, vwState.parallaxTargetY);
    }
}

export function resetInteractionState() {
    if (wheelRafId !== null) {
        window.cancelAnimationFrame(wheelRafId);
        wheelRafId = null;
    }
    pendingWheel = null;
    prismRafPending = false;
    pendingPrismTarget = null;
    pendingPrismX = 0;
    pendingPrismY = 0;
    lastPrismEl = null;
    cachedPrismRect = null;
    prismResizeObserver?.disconnect();
    prismResizeObserver = null;
    parallaxElements = null;
    clearFxVisuals();
}

function getOrCreateFxCanvas(): HTMLCanvasElement | null {
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    if (!vwState.isPluginRunning || (fxMode !== "trail" && fxMode !== "both")) return null;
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
            zIndex: "2",
            pointerEvents: "none",
            mixBlendMode: "screen",
            contain: "strict"
        });
        document.body.appendChild(cvs);
    }
    if (cvs !== fxCanvas) {
        fxCanvas = cvs;
        fxContext = cvs?.getContext("2d") || null;
        fxDpr = 0;
    } else if (cvs && !fxContext) {
        fxContext = cvs.getContext("2d");
    }
    return cvs;
}

function kickFxLoop() {
    if (vwState.fxRafId !== null || !vwState.isPluginRunning || vwState.cachedPaused) return;
    if (fxReleaseTimer !== null) {
        window.clearTimeout(fxReleaseTimer);
        fxReleaseTimer = null;
    }
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    if (fxMode !== "trail" && fxMode !== "both") return;

    const tick = (now: number) => {
        vwState.fxRafId = null;
        if (!vwState.isPluginRunning) return;
        if (vwState.cachedPaused) {
            clearFxCanvasContent();
            scheduleFxBackingRelease();
            return;
        }
        const cvs = getOrCreateFxCanvas();
        if (!cvs) return;
        const dpr = fxDpr || Math.min(1.5, window.devicePixelRatio || 1);
        if (fxDpr === 0) fxDpr = dpr;
        const vw = vwState.cachedVw || window.innerWidth || 1;
        const vh = vwState.cachedVh || window.innerHeight || 1;
        const targetW = Math.max(1, Math.round(vw * dpr));
        const targetH = Math.max(1, Math.round(vh * dpr));
        if (cvs.width !== targetW || cvs.height !== targetH) {
            cvs.width = targetW;
            cvs.height = targetH;
            fxContext = cvs.getContext("2d");
        }
        const ctx = fxContext;
        if (!ctx) return;

        while (fxTrail.length > 0 && now - fxTrail.time(0) > 360) fxTrail.dropOldest();
        while (fxRings.length > 0 && now - fxRings.time(0) > 540) fxRings.dropOldest();

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, vw, vh);
        const accent = vwState.activeAccentColor || "#58b8ff";

        if (fxTrail.length > 1) {
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            const bands = 4;
            const n = fxTrail.length - 1;
            for (let b = 0; b < bands; b++) {
                const start = Math.floor((b * n) / bands);
                const end = Math.floor(((b + 1) * n) / bands);
                if (end <= start) continue;
                const progress = (b + 1) / bands;
                ctx.beginPath();
                ctx.moveTo(fxTrail.x(start), fxTrail.y(start));
                for (let i = start + 1; i < end; i++) {
                    const px = fxTrail.x(i);
                    const py = fxTrail.y(i);
                    const mx = (px + fxTrail.x(i + 1)) * 0.5;
                    const my = (py + fxTrail.y(i + 1)) * 0.5;
                    ctx.quadraticCurveTo(px, py, mx, my);
                }
                ctx.lineTo(fxTrail.x(end), fxTrail.y(end));
                ctx.strokeStyle = accent;
                ctx.globalAlpha = progress * 0.44;
                ctx.lineWidth = 1.4 + progress * 3.8;
                ctx.stroke();
            }
        }

        for (let i = 0; i < fxRings.length; i++) {
            const age = (now - fxRings.time(i)) / 540;
            if (age < 0 || age >= 1) continue;
            const ease = 1 - Math.pow(1 - age, 3);
            ctx.beginPath();
            ctx.arc(fxRings.x(i), fxRings.y(i), 8 + ease * 46, 0, Math.PI * 2);
            ctx.strokeStyle = accent;
            ctx.globalAlpha = (1 - age) * 0.58;
            ctx.lineWidth = 2.2 * (1 - age * 0.65);
            ctx.stroke();

            if (age < 0.78) {
                const innerAge = age / 0.78;
                const innerEase = 1 - Math.pow(1 - innerAge, 3);
                ctx.beginPath();
                ctx.arc(fxRings.x(i), fxRings.y(i), 4 + innerEase * 24, 0, Math.PI * 2);
                ctx.strokeStyle = "#ffffff";
                ctx.globalAlpha = (1 - innerAge) * 0.34;
                ctx.lineWidth = 1.3 * (1 - innerAge * 0.5);
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 1;

        if (fxTrail.length > 0 || fxRings.length > 0) {
            vwState.fxRafId = window.requestAnimationFrame(tick);
        } else {
            scheduleFxBackingRelease();
        }
    };
    vwState.fxRafId = window.requestAnimationFrame(tick);
}

function noteUiScrollActivity() {
    syncLongTaskGuard();
    if (!settings.store.liveUiGuard || vwState.currentActiveKind !== "web" || vwState.cachedPaused) return;
    if (vwState.scrollBusyTimer !== null) {
        window.clearTimeout(vwState.scrollBusyTimer);
    } else {
        syncSceneFrameState();
    }
    vwState.scrollBusyTimer = window.setTimeout(() => {
        vwState.scrollBusyTimer = null;
        if (settings.store.liveUiGuard && vwState.currentActiveKind === "web") {
            syncSceneFrameState();
        }
    }, 170);
}

function syncLongTaskGuard() {
    if (!settings.store.liveUiGuard) {
        vwState.longTaskObserver?.disconnect();
        vwState.longTaskObserver = null;
        if (vwState.uiPressureTimer !== null) {
            window.clearTimeout(vwState.uiPressureTimer);
            vwState.uiPressureTimer = null;
        }
        vwState.longTaskScore = 0;
        vwState.longTaskWindowAt = 0;
        if (vwState.isUiPressureThrottled) {
            vwState.isUiPressureThrottled = false;
            if (vwState.currentActiveKind === "web") syncSceneFrameState();
        }
        return;
    }
    if (vwState.longTaskObserver || typeof PerformanceObserver === "undefined") return;
    try {
        vwState.longTaskObserver = new PerformanceObserver(list => {
            if (!settings.store.liveUiGuard) {
                syncLongTaskGuard();
                return;
            }
            if (!vwState.isPluginRunning || vwState.cachedPaused) return;
            const now = performance.now();
            if (pluginStartedAt <= 0 || now - pluginStartedAt < 5000) return;
            if (vwState.longTaskWindowAt <= 0 || now - vwState.longTaskWindowAt > 4000) {
                vwState.longTaskScore = 0;
                vwState.longTaskWindowAt = now;
            }
            for (const entry of list.getEntries()) {
                if (entry.duration >= 180 && entry.startTime >= now - 4000) {
                    vwState.longTaskScore += entry.duration;
                }
            }
            if (vwState.longTaskScore >= 500) {
                vwState.longTaskScore = 0;
                vwState.longTaskWindowAt = now;
                if (!vwState.isUiPressureThrottled) {
                    vwState.isUiPressureThrottled = true;
                    if (vwState.currentActiveKind === "web") syncSceneFrameState();
                }
                if (vwState.uiPressureTimer !== null) window.clearTimeout(vwState.uiPressureTimer);
                vwState.uiPressureTimer = window.setTimeout(() => {
                    vwState.uiPressureTimer = null;
                    vwState.isUiPressureThrottled = false;
                    if (vwState.currentActiveKind === "web") syncSceneFrameState();
                }, 4000);
            }
        });
        vwState.longTaskObserver.observe({ entryTypes: ["longtask"] });
    } catch {
        vwState.longTaskObserver = null;
    }
}

export function startLongTaskGuard() {
    pluginStartedAt = performance.now();
    vwState.longTaskScore = 0;
    vwState.longTaskWindowAt = 0;
    syncLongTaskGuard();
}

let lastPrismEl: HTMLElement | null = null;

function watchPrismTarget(hit: HTMLElement | null) {
    if (hit === lastPrismEl) {
        if (hit && (!cachedPrismRect || !hit.isConnected)) cachedPrismRect = hit.getBoundingClientRect();
        return;
    }
    prismResizeObserver?.disconnect();
    prismResizeObserver = null;
    lastPrismEl = hit;
    cachedPrismRect = hit?.getBoundingClientRect() || null;
    if (!hit || typeof ResizeObserver === "undefined") return;
    prismResizeObserver = new ResizeObserver(() => {
        if (lastPrismEl === hit && hit.isConnected) cachedPrismRect = hit.getBoundingClientRect();
    });
    prismResizeObserver.observe(hit);
}

function updatePrismRimFromPointer(target: EventTarget | null, clientX: number, clientY: number) {
    if (!(target instanceof Element)) return;
    const hit = target.closest('form.form [class*="channelTextArea_"], .vc-vw-prism-rim') as HTMLElement | null;
    if (!hit) {
        watchPrismTarget(null);
        return;
    }
    watchPrismTarget(hit);
    const rect = cachedPrismRect;
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const px = `${Math.round(clientX - rect.left)}px`;
    const py = `${Math.round(clientY - rect.top)}px`;
    if (hit.style.getPropertyValue("--vw-px") !== px) hit.style.setProperty("--vw-px", px);
    if (hit.style.getPropertyValue("--vw-py") !== py) hit.style.setProperty("--vw-py", py);
}

function schedulePointerFrame() {
    if (vwState.pointerRafId !== null) return;
    vwState.pointerRafId = window.requestAnimationFrame(() => {
        vwState.pointerRafId = null;
        if (prismRafPending) {
            prismRafPending = false;
            updatePrismRimFromPointer(pendingPrismTarget, pendingPrismX, pendingPrismY);
        }
        const coords = vwState.pendingPointerCoords;
        vwState.pendingPointerCoords = null;
        if (!coords || !vwState.isPluginRunning || vwState.cachedPaused || vwState.currentActiveKind !== "web") return;
        if (vwState.activeWeOverride?.isWebWallGl) {
            postToWebFrame({ type: "vw:pointer", u: coords.u, v: coords.v, buttons: coords.buttons });
        } else {
            postToWebFrame({ __we: 1, op: "pointer", x: coords.u, y: coords.v, b: coords.buttons, m: 0 });
        }
    });
}

export function handlePointerMoveForScene(e: MouseEvent, overrideButtons?: number) {
    if (!vwState.isPluginRunning || vwState.cachedPaused) return;
    if (overrideButtons === undefined) {
        pendingPrismTarget = e.target;
        pendingPrismX = e.clientX;
        pendingPrismY = e.clientY;
        prismRafPending = true;
    }
    syncLongTaskGuard();
    const parallaxDepth = Number(settings.store.parallaxDepth) || 0;
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    const wantTrail = fxMode === "trail" || fxMode === "both";
    const wantParallax = parallaxDepth > 0 && settings.store.fitMode !== "contain";
    if (!wantParallax && !wantTrail && vwState.currentActiveKind !== "web") {
        if (prismRafPending) schedulePointerFrame();
        return;
    }

    const vw = vwState.cachedVw || window.innerWidth || 1;
    const vh = vwState.cachedVh || window.innerHeight || 1;

    if (wantParallax) {
        const nx = (e.clientX / vw - 0.5) * 2;
        const ny = (e.clientY / vh - 0.5) * 2;
        const maxShift = Math.min(vw, vh) * (parallaxDepth * 0.011);
        kickParallaxLoop(-nx * maxShift, -ny * maxShift);
    }

    if (wantTrail && overrideButtons === undefined) {
        const dx = e.clientX - vwState.fxLastX;
        const dy = e.clientY - vwState.fxLastY;
        if (dx * dx + dy * dy >= 16) {
            vwState.fxLastX = e.clientX;
            vwState.fxLastY = e.clientY;
            fxTrail.push(e.clientX, e.clientY, performance.now());
            kickFxLoop();
        }
    }

    if (vwState.currentActiveKind !== "web") return;
    const isWebGl = Boolean(vwState.activeWeOverride?.isWebWallGl);
    vwState.pendingPointerCoords = {
        u: isWebGl ? Math.max(0, Math.min(1, e.clientX / vw)) : e.clientX,
        v: isWebGl ? Math.max(0, Math.min(1, e.clientY / vh)) : e.clientY,
        buttons: overrideButtons !== undefined ? overrideButtons : (e.buttons || 0)
    };
    schedulePointerFrame();
}

function handleGlassClickRipple(e: MouseEvent) {
    if (!vwState.isPluginRunning || vwState.cachedPaused) return;
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    if (fxMode === "off") return;

    if (fxMode === "trail" || fxMode === "both") {
        fxRings.push(e.clientX, e.clientY, performance.now());
        kickFxLoop();
    }
    if ((fxMode !== "ripple" && fxMode !== "both") || !settings.store.enableClickRipple) return;
    if (vwState.reducedMotionQuery?.matches) return;
    if (vwState.activeRippleCount >= 2) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    const hit = t.closest('button, [role="button"], [role="tab"], .vc-vw-we-card, .vc-vw-preset-card, [class*="link_"], [class*="centerButton_"]');
    if (!hit || !document.body) return;

    vwState.activeRippleCount++;
    const ripple = document.createElement("div");
    ripple.className = "vc-lg-ripple";
    const rx = Math.round(e.clientX);
    const ry = Math.round(e.clientY);
    let removed = false;
    const remove = () => {
        if (removed) return;
        removed = true;
        vwState.activeRippleCount = Math.max(0, vwState.activeRippleCount - 1);
        ripple.remove();
    };
    if (typeof ripple.animate === "function") {
        ripple.style.animation = "none";
        document.body.appendChild(ripple);
        const anim = ripple.animate([
            { opacity: 0.92, transform: `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%) scale(0.18)` },
            { opacity: 0, transform: `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%) scale(1.25)` }
        ], { duration: 420, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "forwards" });
        anim.addEventListener("finish", remove, { once: true });
        anim.addEventListener("cancel", remove, { once: true });
        window.setTimeout(remove, 480);
    } else {
        ripple.style.setProperty("--lg-rx", `${rx}px`);
        ripple.style.setProperty("--lg-ry", `${ry}px`);
        ripple.addEventListener("animationend", remove, { once: true });
        window.setTimeout(remove, 520);
        document.body.appendChild(ripple);
    }
}

export function handlePointerDownForScene(e: MouseEvent) {
    vwState.focusLastGestureAt = Date.now();
    handleGlassClickRipple(e);
    if (e.button !== 0) return;
    vwState.pointerDownAtMs = Date.now();
    if (vwState.delayedPointerUpTimer !== null) {
        window.clearTimeout(vwState.delayedPointerUpTimer);
        vwState.delayedPointerUpTimer = null;
    }
    handlePointerMoveForScene(e, 1);
}

export function handlePointerUpForScene(e: MouseEvent) {
    vwState.focusLastGestureAt = Date.now();
    if (e.button !== 0) return;
    const elapsed = Date.now() - vwState.pointerDownAtMs;
    if (elapsed < 16) {
        const cx = e.clientX;
        const cy = e.clientY;
        vwState.delayedPointerUpTimer = window.setTimeout(() => {
            vwState.delayedPointerUpTimer = null;
            handlePointerMoveForScene({ clientX: cx, clientY: cy, buttons: 0 } as MouseEvent, 0);
        }, 20);
        return;
    }
    handlePointerMoveForScene(e, 0);
}

export function handleWheelForScene(e: WheelEvent) {
    if (!vwState.isPluginRunning) return;
    noteUiScrollActivity();
    if (vwState.currentActiveKind !== "web" || vwState.cachedPaused) return;
    if (pendingWheel) {
        pendingWheel.dx += e.deltaX;
        pendingWheel.dy += e.deltaY;
        pendingWheel.x = e.clientX;
        pendingWheel.y = e.clientY;
        pendingWheel.mode = e.deltaMode;
    } else {
        pendingWheel = { x: e.clientX, y: e.clientY, dx: e.deltaX, dy: e.deltaY, mode: e.deltaMode };
    }
    if (wheelRafId !== null) return;
    wheelRafId = window.requestAnimationFrame(() => {
        wheelRafId = null;
        const wheel = pendingWheel;
        pendingWheel = null;
        if (!wheel || !vwState.isPluginRunning || vwState.currentActiveKind !== "web" || vwState.cachedPaused) return;
        if (vwState.activeWeOverride?.isWebWallGl) {
            postToWebFrame({ type: "vw:wheel", dx: wheel.dx, dy: wheel.dy, mode: wheel.mode, mods: 0 });
        } else {
            postToWebFrame({
                __we: 1,
                op: "wheel",
                x: wheel.x,
                y: wheel.y,
                dx: wheel.dx,
                dy: wheel.dy,
                mode: wheel.mode,
                mods: 0
            });
        }
    });
}

export function handleFocusInForHandback(e: FocusEvent) {
    const el = e.target as HTMLElement | null;
    if (!el || el === document.body || el === document.documentElement) return;
    if (el.id === WEB_ID) return;
    vwState.focusLastHostEl = el;
    vwState.focusLastUseAt = Date.now();
}

export function handleKeyUseForHandback(e: KeyboardEvent) {
    vwState.focusLastGestureAt = Date.now();
    const el = vwState.focusLastHostEl;
    if (!el || !(e.target instanceof Node)) return;
    if (e.target === el || el.contains(e.target)) {
        vwState.focusLastUseAt = Date.now();
    }
}

export function handleFocusOutForHandback(e: FocusEvent) {
    if (!vwState.isPluginRunning || vwState.currentActiveKind !== "web") return;
    const prev = e.target as HTMLElement | null;
    if (!prev || prev !== vwState.focusLastHostEl) return;

    if (vwState.focusHandbackTimer !== null) {
        window.clearTimeout(vwState.focusHandbackTimer);
    }
    vwState.focusHandbackTimer = window.setTimeout(() => {
        vwState.focusHandbackTimer = null;
        if (!vwState.isPluginRunning) return;
        const active = document.activeElement;
        if (!active || active.id !== WEB_ID) return;
        const now = Date.now();
        if (now - vwState.focusLastGestureAt < 1000) return;
        if (!vwState.focusLastHostEl?.isConnected || now - vwState.focusLastUseAt > 120_000) return;
        if (now - vwState.focusLastHandbackAt < 300) return;
        vwState.focusLastHandbackAt = now;
        try {
            vwState.focusLastHostEl.focus({ preventScroll: true });
        } catch {
            // ignore focus restoration failure
        }
    }, 0);
}

export function handlePointerLeaveForScene() {
    if (Number(settings.store.parallaxDepth) > 0) {
        kickParallaxLoop(0, 0);
    }
    if (!vwState.isPluginRunning || vwState.currentActiveKind !== "web") return;
    if (vwState.activeWeOverride?.isWebWallGl) {
        postToWebFrame({ type: "vw:pointer-leave" });
    } else {
        postToWebFrame({ __we: 1, op: "pointerLeave" });
    }
}

export function detectGpuAdapterOnce() {
    if (vwState.gpuAdapterSummary) return;
    try {
        const c = document.createElement("canvas");
        c.width = 1;
        c.height = 1;
        const gl = c.getContext("webgl2") || c.getContext("webgl");
        if (!gl) {
            vwState.isSoftwareWebGl = true;
            vwState.gpuAdapterSummary = "WebGL Unavailable";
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
        const clean = renderer.replace(/^ANGLE \([^,]+,\s*/i, "").replace(/,\s*OpenGL.*|\)\s*$/i, "").trim();
        vwState.gpuAdapterSummary = clean.slice(0, 48) || "Hardware WebGL2";
        vwState.isSoftwareWebGl = /swiftshader|llvmpipe|softpipe|microsoft basic render|software/i.test(renderer);
        const lose = gl.getExtension("WEBGL_lose_context");
        lose?.loseContext();
    } catch {
        vwState.gpuAdapterSummary = "WebGL Ready";
    }
}
