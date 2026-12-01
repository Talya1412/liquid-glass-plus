/*
 * Equicord UserPlugin: VideoWallpaper (Rust WASAPI Audio Sidecar Manager)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const AUDIO_TOKEN = randomBytes(16).toString("hex");
let audioSidecarProc: ChildProcess | null = null;
let audioSidecarPort = 0;
let audioSyncDesired = false;
let audioSidecarPromise: Promise<string | null> | null = null;
let audioSidecarCancel: (() => void) | null = null;
let audioShutdownHooked = false;
let mediaControlShutdownHooked = false;
let mediaControlProc: ChildProcess | null = null;
let mediaControlReady = false;
let mediaControlStartup: Promise<boolean> | null = null;
let mediaControlStartupResolve: ((ready: boolean) => void) | null = null;
let mediaControlPendingResolve: ((ok: boolean) => void) | null = null;
let mediaControlTimer: ReturnType<typeof setTimeout> | null = null;
let mediaControlLineBuffer = "";
let mediaControlQueue: Promise<boolean> = Promise.resolve(false);

const MEDIA_CONTROL_PS_SCRIPT = [
    "[Console]::InputEncoding = [System.Text.Encoding]::UTF8",
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "$ws = New-Object -ComObject WScript.Shell",
    "[Console]::Out.WriteLine('{\"ready\":true}'); [Console]::Out.Flush()",
    "while (($line = [Console]::In.ReadLine()) -ne $null) {",
    "  if ($line -eq 'quit') { break }",
    "  try { $ws.SendKeys([char][int]$line); [Console]::Out.WriteLine('{\"ok\":true}') }",
    "  catch { [Console]::Out.WriteLine('{\"ok\":false}') }",
    "  [Console]::Out.Flush()",
    "}"
].join("\n");

function settleMediaControlStartup(ready: boolean): void {
    const resolve = mediaControlStartupResolve;
    mediaControlStartupResolve = null;
    mediaControlStartup = null;
    resolve?.(ready);
}

function settleMediaControlRequest(ok: boolean): void {
    if (mediaControlTimer) clearTimeout(mediaControlTimer);
    mediaControlTimer = null;
    const resolve = mediaControlPendingResolve;
    mediaControlPendingResolve = null;
    resolve?.(ok);
}

function stopMediaControlWorker(): void {
    const proc = mediaControlProc;
    mediaControlProc = null;
    mediaControlReady = false;
    mediaControlLineBuffer = "";
    if (mediaControlTimer) clearTimeout(mediaControlTimer);
    mediaControlTimer = null;
    if (mediaControlStartupResolve) settleMediaControlStartup(false);
    if (mediaControlPendingResolve) settleMediaControlRequest(false);
    if (!proc) return;
    try {
        proc.stdin?.write("quit\n");
        proc.stdin?.end();
        proc.kill();
    } catch {
        // ignore closed process
    }
}

function ensureMediaControlWorker(): Promise<boolean> {
    if (mediaControlProc && mediaControlReady) return Promise.resolve(true);
    if (mediaControlStartup) return mediaControlStartup;
    if (process.platform !== "win32") return Promise.resolve(false);

    const startup = new Promise<boolean>(resolve => {
        mediaControlStartupResolve = resolve;
    });
    mediaControlStartup = startup;
    try {
        const encoded = Buffer.from(MEDIA_CONTROL_PS_SCRIPT, "utf16le").toString("base64");
        const proc = spawn("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
            windowsHide: true,
            stdio: ["pipe", "pipe", "ignore"]
        });
        mediaControlProc = proc;
        mediaControlLineBuffer = "";
        mediaControlTimer = setTimeout(() => stopMediaControlWorker(), 3000);
        proc.stdout?.setEncoding("utf8");
        proc.stdout?.on("data", chunk => {
            if (mediaControlProc !== proc) return;
            mediaControlLineBuffer += chunk;
            let nl: number;
            while ((nl = mediaControlLineBuffer.indexOf("\n")) !== -1) {
                const line = mediaControlLineBuffer.slice(0, nl).trim();
                mediaControlLineBuffer = mediaControlLineBuffer.slice(nl + 1);
                if (!line) continue;
                try {
                    const parsed = JSON.parse(line) as { ready?: boolean; ok?: boolean; };
                    if (!mediaControlReady && parsed.ready) {
                        mediaControlReady = true;
                        if (mediaControlTimer) clearTimeout(mediaControlTimer);
                        mediaControlTimer = null;
                        settleMediaControlStartup(true);
                    } else if (mediaControlPendingResolve) {
                        settleMediaControlRequest(Boolean(parsed.ok));
                    }
                } catch {
                    if (mediaControlPendingResolve) settleMediaControlRequest(false);
                }
            }
        });
        const fail = () => {
            if (mediaControlProc !== proc) return;
            mediaControlProc = null;
            mediaControlReady = false;
            mediaControlLineBuffer = "";
            if (mediaControlTimer) clearTimeout(mediaControlTimer);
            mediaControlTimer = null;
            if (mediaControlStartupResolve) settleMediaControlStartup(false);
            if (mediaControlPendingResolve) settleMediaControlRequest(false);
        };
        proc.on("error", fail);
        proc.on("exit", fail);
        if (!mediaControlShutdownHooked) {
            mediaControlShutdownHooked = true;
            process.once("exit", () => {
                stopAudioSidecar();
                stopMediaControlWorker();
            });
        }
    } catch {
        settleMediaControlStartup(false);
    }
    return startup;
}

function sendMediaControlKey(keyCode: number): Promise<boolean> {
    const job = mediaControlQueue.then(async () => {
        if (!await ensureMediaControlWorker()) return false;
        const proc = mediaControlProc;
        if (!proc?.stdin || !mediaControlReady) return false;
        return new Promise<boolean>(resolve => {
            mediaControlPendingResolve = resolve;
            mediaControlTimer = setTimeout(() => {
                stopMediaControlWorker();
            }, 2500);
            try {
                proc.stdin!.write(`${keyCode}\n`);
            } catch {
                settleMediaControlRequest(false);
            }
        });
    }).catch(() => false);
    mediaControlQueue = job;
    return job;
}

/** Locate vw-audio-sidecar.exe on Windows. */
export function resolveAudioSidecarPath(): string | null {
    if (process.platform !== "win32") return null;
    const candidates = [
        process.env.VW_AUDIO_SIDECAR || "",
        typeof __dirname === "string" ? path.join(__dirname, "vw-audio-sidecar.exe") : "",
        process.env.APPDATA ? path.join(process.env.APPDATA, "Equicord", "bin", "vw-audio-sidecar.exe") : "",
        path.join(process.cwd(), "src", "userplugins", "VideoWallpaper", "rust-audio", "target", "release", "vw-audio-sidecar.exe")
    ];
    for (const cand of candidates) {
        if (!cand) continue;
        try {
            if (fs.statSync(cand).isFile()) return cand;
        } catch {
            // ignore inaccessible path
        }
    }
    return null;
}

export function getCurrentAudioUrl(): string | null {
    if (!audioSyncDesired || !audioSidecarProc || audioSidecarPort <= 0) return null;
    return `http://127.0.0.1:${audioSidecarPort}/spectrum?token=${AUDIO_TOKEN}`;
}

export function stopAudioSidecar() {
    audioSidecarPort = 0;
    const proc = audioSidecarProc;
    audioSidecarProc = null;
    const cancel = audioSidecarCancel;
    audioSidecarCancel = null;
    cancel?.();
    if (!proc) return;
    try {
        proc.stdin?.end();
    } catch {
        // ignore closed pipe
    }
    try {
        proc.kill();
    } catch {
        // already exited
    }
}

export async function ensureAudioSidecar(): Promise<string | null> {
    if (!audioSyncDesired || process.platform !== "win32") return null;
    const existing = getCurrentAudioUrl();
    if (existing) return existing;
    if (audioSidecarPromise) return audioSidecarPromise;

    const exe = resolveAudioSidecarPath();
    if (!exe) return null;

    if (!audioShutdownHooked) {
        audioShutdownHooked = true;
        process.once("exit", () => {
            stopAudioSidecar();
            stopMediaControlWorker();
        });
    }

    audioSidecarPromise = new Promise<string | null>(resolve => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let cancel = () => {};
        const done = (url: string | null) => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            if (audioSidecarCancel === cancel) audioSidecarCancel = null;
            audioSidecarPromise = null;
            resolve(url);
        };
        cancel = () => done(null);
        audioSidecarCancel = cancel;

        try {
            const proc = spawn(exe, ["--token", AUDIO_TOKEN], {
                windowsHide: true,
                stdio: ["pipe", "pipe", "ignore"]
            });
            audioSidecarProc = proc;

            timer = setTimeout(() => {
                if (!settled) {
                    stopAudioSidecar();
                    done(null);
                }
            }, 3500);

            let outBuf = "";
            proc.stdout?.setEncoding("utf8");
            proc.stdout?.on("data", chunk => {
                outBuf += chunk;
                const nl = outBuf.indexOf("\n");
                if (nl === -1) return;
                const firstLine = outBuf.slice(0, nl).trim();
                try {
                    const parsed = JSON.parse(firstLine) as { ok?: boolean; port?: number; };
                    if (parsed.ok && typeof parsed.port === "number" && parsed.port > 0) {
                        audioSidecarPort = parsed.port;
                        done(getCurrentAudioUrl());
                    }
                } catch {
                    stopAudioSidecar();
                    done(null);
                }
            });

            proc.on("exit", () => {
                if (audioSidecarProc === proc) {
                    audioSidecarProc = null;
                    audioSidecarPort = 0;
                }
                done(null);
            });

            proc.on("error", () => {
                if (audioSidecarProc === proc) stopAudioSidecar();
                else done(null);
            });
        } catch {
            done(null);
        }
    });

    return audioSidecarPromise;
}

export function getAudioSyncStatus() {
    const available = resolveAudioSidecarPath() !== null;
    const audioUrl = getCurrentAudioUrl();
    return {
        ok: true,
        available,
        running: Boolean(audioUrl),
        audioUrl
    };
}

export async function setAudioSyncEnabled(enabled?: boolean) {
    audioSyncDesired = Boolean(enabled);
    const available = resolveAudioSidecarPath() !== null;
    if (!audioSyncDesired) {
        stopAudioSidecar();
        return { ok: true, available, running: false, audioUrl: null };
    }
    const audioUrl = await ensureAudioSidecar();
    return {
        ok: true,
        available,
        running: Boolean(audioUrl),
        audioUrl
    };
}

export async function triggerMediaControl(action?: string): Promise<{ ok: boolean; error?: string; }> {
    const clean = String(action || "").trim();
    if (!["play", "pause", "playPause", "skipNext", "skipPrevious", "stop"].includes(clean)) {
        return { ok: false, error: "Unsupported media control action" };
    }
    try {
        if (audioSidecarProc && audioSidecarPort > 0) {
            const url = `http://127.0.0.1:${audioSidecarPort}/media-control?token=${AUDIO_TOKEN}&action=${encodeURIComponent(clean)}`;
            const res = await fetch(url, { method: "GET" });
            if (res.ok) return { ok: true };
        }
        if (process.platform === "win32") {
            const keyCode = clean === "skipNext" ? 176 : clean === "skipPrevious" ? 177 : clean === "stop" ? 178 : 179;
            return await sendMediaControlKey(keyCode)
                ? { ok: true }
                : { ok: false, error: "Media key trigger unavailable" };
        }
        return { ok: false, error: "Media key trigger unavailable" };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}
