/*
 * Equicord UserPlugin: VideoWallpaper (Rust WASAPI Audio Sidecar Manager)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const AUDIO_TOKEN = randomBytes(16).toString("hex");
let audioSidecarProc: ChildProcess | null = null;
let audioSidecarPort = 0;
let audioSyncDesired = false;
let audioSidecarPromise: Promise<string | null> | null = null;
let audioShutdownHooked = false;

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
            if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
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
        process.once("exit", stopAudioSidecar);
    }

    audioSidecarPromise = new Promise<string | null>(resolve => {
        let settled = false;
        const done = (url: string | null) => {
            if (settled) return;
            settled = true;
            audioSidecarPromise = null;
            resolve(url);
        };

        try {
            const proc = spawn(exe, ["--token", AUDIO_TOKEN], {
                windowsHide: true,
                stdio: ["pipe", "pipe", "ignore"]
            });
            audioSidecarProc = proc;

            const timer = setTimeout(() => {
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
                        clearTimeout(timer);
                        audioSidecarPort = parsed.port;
                        done(getCurrentAudioUrl());
                    }
                } catch {
                    clearTimeout(timer);
                    stopAudioSidecar();
                    done(null);
                }
            });

            proc.on("exit", () => {
                clearTimeout(timer);
                if (audioSidecarProc === proc) {
                    audioSidecarProc = null;
                    audioSidecarPort = 0;
                }
                done(null);
            });

            proc.on("error", () => {
                clearTimeout(timer);
                stopAudioSidecar();
                done(null);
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
            await execFileAsync(
                "powershell",
                ["-NoProfile", "-NonInteractive", "-Command", `(New-Object -ComObject WScript.Shell).SendKeys([char]${keyCode})`],
                { windowsHide: true }
            );
            return { ok: true };
        }
        return { ok: false, error: "Media key trigger unavailable" };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}
