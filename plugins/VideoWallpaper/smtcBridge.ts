/*
 * Equicord/Vencord UserPlugin: VideoWallpaper (Cross-OS Media Session Worker)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { SmtcMediaResult } from "./nativeTypes";

const execFileAsync = promisify(execFile);

const SMTC_EMPTY: SmtcMediaResult = {
    ok: true,
    hasMedia: false,
    playing: false,
    state: 0,
    title: "",
    artist: "",
    album: "",
    position: 0,
    duration: 0
};

let smtcProc: ChildProcess | null = null;
let smtcReady = false;
let smtcShutdownHooked = false;
let smtcPendingResolve: ((line: string) => void) | null = null;
let smtcPendingCancel: (() => void) | null = null;
let smtcQueue: Promise<SmtcMediaResult> = Promise.resolve(SMTC_EMPTY);
let smtcCachedThumb: string | undefined;
let smtcRetryAfter = 0;

const SMTC_PS_SCRIPT = [
    "[Console]::InputEncoding = [System.Text.Encoding]::UTF8",
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "Add-Type -AssemblyName System.Runtime.WindowsRuntime",
    "$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*' } | Select-Object -First 1",
    "$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]",
    "$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime]",
    "function AwaitWinRt($op, $t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $null = $task.Wait(1500); return $task.Result }",
    "$mgr = AwaitWinRt ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])",
    "$lastKey = ''",
    "[Console]::Out.WriteLine('{\"ready\":true}'); [Console]::Out.Flush()",
    "while (($line = [Console]::In.ReadLine()) -ne $null) {",
    "  if ($line -eq 'quit') { break }",
    "  try {",
    "    $sess = if ($mgr) { $mgr.GetCurrentSession() } else { $null }",
    "    if (-not $sess) {",
    "      $lastKey = ''",
    "      [Console]::Out.WriteLine('{\"ok\":true,\"hasMedia\":false}')",
    "      [Console]::Out.Flush(); continue",
    "    }",
    "    $props = AwaitWinRt ($sess.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])",
    "    $pb = $sess.GetPlaybackInfo(); $tl = $sess.GetTimelineProperties()",
    "    $title = [string]$props.Title; $artist = [string]$props.Artist; $album = [string]$props.AlbumTitle",
    "    $stStr = [string]$pb.PlaybackStatus",
    "    $playing = ($stStr -eq 'Playing'); $stNum = if ($playing) { 1 } elseif ($stStr -eq 'Paused') { 2 } else { 0 }",
    "    $key = \"$title|$artist|$album\"",
    "    $thumbChanged = ($key -ne $lastKey)",
    "    $thumbOut = ''",
    "    if ($thumbChanged) {",
    "      $lastKey = $key",
    "      if ($props.Thumbnail) {",
    "        try {",
    "          $ras = AwaitWinRt ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])",
    "          if ($ras -and $ras.Size -gt 0 -and $ras.Size -lt 2097152) {",
    "            $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsStream($ras)",
    "            $ms = New-Object System.IO.MemoryStream; $stream.CopyTo($ms); $bytes = $ms.ToArray()",
    "            $ctype = if ($ras.ContentType) { [string]$ras.ContentType } else { 'image/jpeg' }",
    "            $thumbOut = \"data:$ctype;base64,\" + [Convert]::ToBase64String($bytes)",
    "            $ms.Dispose(); $stream.Dispose(); $ras.Dispose()",
    "          }",
    "        } catch { $thumbOut = '' }",
    "      }",
    "    }",
    "    $obj = @{ ok = $true; hasMedia = [bool]($title -or $artist); playing = $playing; state = $stNum; title = $title; artist = $artist; album = $album; position = [int][Math]::Max(0, $tl.Position.TotalSeconds); duration = [int][Math]::Max(0, $tl.EndTime.TotalSeconds); thumbChanged = $thumbChanged }",
    "    if ($thumbChanged) { $obj.thumbnail = $thumbOut }",
    "    $payload = $obj | ConvertTo-Json -Compress",
    "    [Console]::Out.WriteLine($payload)",
    "  } catch {",
    "    [Console]::Out.WriteLine('{\"ok\":false,\"hasMedia\":false}')",
    "  }",
    "  [Console]::Out.Flush()",
    "}"
].join("\n");

export function stopSmtcWorker() {
    smtcReady = false;
    smtcCachedThumb = undefined;
    const proc = smtcProc;
    smtcProc = null;
    const cancel = smtcPendingCancel;
    smtcPendingCancel = null;
    smtcPendingResolve = null;
    cancel?.();
    if (!proc) return;
    try {
        proc.stdin?.write("quit\n");
        proc.stdin?.end();
    } catch {
        // ignore closed pipe
    }
    try {
        proc.kill();
    } catch {
        // already closed
    }
}

async function queryLinuxMprisOnce(): Promise<SmtcMediaResult> {
    if (Date.now() < smtcRetryAfter) return SMTC_EMPTY;
    try {
        const { stdout } = await execFileAsync(
            "playerctl",
            ["metadata", "--format", "{{status}}\n{{title}}\n{{artist}}\n{{album}}\n{{position}}\n{{mpris:length}}"],
            { timeout: 1400 }
        );
        const lines = String(stdout || "").split(/\r?\n/);
        const status = (lines[0] || "").trim().toLowerCase();
        const title = (lines[1] || "").trim();
        const artist = (lines[2] || "").trim();
        const album = (lines[3] || "").trim();
        const posUs = Number.parseFloat(lines[4] || "0") || 0;
        const lenUs = Number.parseFloat(lines[5] || "0") || 0;
        if (!title && !artist) return SMTC_EMPTY;
        const playing = status === "playing";
        return {
            ok: true,
            hasMedia: true,
            playing,
            state: playing ? 1 : 2,
            title,
            artist,
            album,
            position: posUs > 0 ? posUs / 1_000_000 : 0,
            duration: lenUs > 0 ? lenUs / 1_000_000 : 0
        };
    } catch {
        smtcRetryAfter = Date.now() + 2500;
        return SMTC_EMPTY;
    }
}

async function queryMacOsNowPlayingOnce(): Promise<SmtcMediaResult> {
    if (Date.now() < smtcRetryAfter) return SMTC_EMPTY;
    const script = [
        'set out to ""',
        'if application "Spotify" is running then',
        '  tell application "Spotify"',
        '    set st to (player state as string)',
        '    if st is not "stopped" then',
        '      set out to st & "\n" & (name of current track) & "\n" & (artist of current track) & "\n" & (album of current track) & "\n" & (player position as string) & "\n" & (((duration of current track) / 1000.0) as string)',
        "    end if",
        "  end tell",
        'else if application "Music" is running then',
        '  tell application "Music"',
        '    set st to (player state as string)',
        '    if st is not "stopped" then',
        '      set out to st & "\n" & (name of current track) & "\n" & (artist of current track) & "\n" & (album of current track) & "\n" & (player position as string) & "\n" & ((duration of current track) as string)',
        "    end if",
        "  end tell",
        "end if",
        "return out"
    ].join("\n");
    try {
        const { stdout } = await execFileAsync("osascript", ["-e", script], { timeout: 1600 });
        const raw = String(stdout || "").trim();
        if (!raw) return SMTC_EMPTY;
        const lines = raw.split(/\r?\n/);
        const status = (lines[0] || "").trim().toLowerCase();
        const title = (lines[1] || "").trim();
        const artist = (lines[2] || "").trim();
        const album = (lines[3] || "").trim();
        const position = Number.parseFloat(lines[4] || "0") || 0;
        const duration = Number.parseFloat(lines[5] || "0") || 0;
        if (!title && !artist) return SMTC_EMPTY;
        const playing = status === "playing";
        return {
            ok: true,
            hasMedia: true,
            playing,
            state: playing ? 1 : 2,
            title,
            artist,
            album,
            position,
            duration
        };
    } catch {
        smtcRetryAfter = Date.now() + 2500;
        return SMTC_EMPTY;
    }
}

function querySmtcWorkerOnce(): Promise<SmtcMediaResult> {
    if (process.platform === "linux") return queryLinuxMprisOnce();
    if (process.platform === "darwin") return queryMacOsNowPlayingOnce();
    if (process.platform !== "win32") return Promise.resolve(SMTC_EMPTY);
    if (Date.now() < smtcRetryAfter) return Promise.resolve(SMTC_EMPTY);
    if (!smtcShutdownHooked) {
        smtcShutdownHooked = true;
        process.once("exit", stopSmtcWorker);
    }

    return new Promise<SmtcMediaResult>(resolve => {
        let settled = false;
        let bootTimer: ReturnType<typeof setTimeout> | null = null;
        let pollTimer: ReturnType<typeof setTimeout> | null = null;
        let cancel = () => {};
        let onLine: ((line: string) => void) | null = null;

        const done = (result: SmtcMediaResult) => {
            if (settled) return;
            settled = true;
            if (bootTimer) clearTimeout(bootTimer);
            if (pollTimer) clearTimeout(pollTimer);
            if (smtcPendingCancel === cancel) smtcPendingCancel = null;
            if (onLine && smtcPendingResolve === onLine) smtcPendingResolve = null;
            resolve(result);
        };
        cancel = () => done(SMTC_EMPTY);
        smtcPendingCancel = cancel;

        const finish = (rawLine: string) => {
            if (!rawLine) return done(SMTC_EMPTY);
            try {
                const p = JSON.parse(rawLine) as Partial<SmtcMediaResult> & { thumbChanged?: boolean; };
                const st = p.state === 1 ? 1 : p.state === 2 ? 2 : 0;
                const hasMedia = Boolean(p.hasMedia);
                if (!hasMedia) {
                    smtcCachedThumb = undefined;
                } else if (p.thumbChanged) {
                    smtcCachedThumb = p.thumbnail ? String(p.thumbnail) : undefined;
                }
                done({
                    ok: Boolean(p.ok),
                    hasMedia,
                    playing: Boolean(p.playing),
                    state: st,
                    title: String(p.title || ""),
                    artist: String(p.artist || ""),
                    album: String(p.album || ""),
                    position: Number(p.position) || 0,
                    duration: Number(p.duration) || 0,
                    thumbnail: hasMedia ? smtcCachedThumb : undefined
                });
            } catch {
                done(SMTC_EMPTY);
            }
        };

        const sendPoll = () => {
            const proc = smtcProc;
            if (!proc || !proc.stdin || !smtcReady) return done(SMTC_EMPTY);
            pollTimer = setTimeout(() => {
                if (onLine && smtcPendingResolve === onLine) smtcPendingResolve = null;
                done(SMTC_EMPTY);
            }, 1800);
            onLine = line => {
                if (pollTimer) clearTimeout(pollTimer);
                finish(line);
            };
            smtcPendingResolve = onLine;
            try {
                proc.stdin.write("poll\n");
            } catch {
                done(SMTC_EMPTY);
            }
        };

        if (smtcProc && smtcReady) {
            sendPoll();
            return;
        }

        if (smtcProc && !smtcReady) {
            done(SMTC_EMPTY);
            return;
        }

        try {
            const encoded = Buffer.from(SMTC_PS_SCRIPT, "utf16le").toString("base64");
            const proc = spawn("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
                windowsHide: true,
                stdio: ["pipe", "pipe", "ignore"]
            });
            smtcProc = proc;
            let lineBuf = "";
            bootTimer = setTimeout(() => {
                if (!smtcReady) {
                    smtcRetryAfter = Date.now() + 2000;
                    stopSmtcWorker();
                }
                done(SMTC_EMPTY);
            }, 4000);

            proc.stdout?.setEncoding("utf8");
            proc.stdout?.on("data", chunk => {
                if (smtcProc !== proc) return;
                lineBuf += chunk;
                let nl: number;
                while ((nl = lineBuf.indexOf("\n")) !== -1) {
                    const line = lineBuf.slice(0, nl).trim();
                    lineBuf = lineBuf.slice(nl + 1);
                    if (!line) continue;
                    if (!smtcReady && line.includes('"ready":true')) {
                        if (bootTimer) clearTimeout(bootTimer);
                        smtcReady = true;
                        sendPoll();
                        continue;
                    }
                    if (smtcPendingResolve) {
                        const cb = smtcPendingResolve;
                        smtcPendingResolve = null;
                        cb(line);
                    }
                }
            });

            proc.on("error", () => {
                if (smtcProc === proc) {
                    smtcProc = null;
                    smtcReady = false;
                    smtcRetryAfter = Date.now() + 2000;
                }
                done(SMTC_EMPTY);
            });
            proc.on("exit", () => {
                if (smtcProc === proc) {
                    smtcProc = null;
                    smtcReady = false;
                    smtcRetryAfter = Date.now() + 2000;
                }
                done(SMTC_EMPTY);
            });
        } catch {
            done(SMTC_EMPTY);
        }
    });
}

export function pollSmtcNowPlaying(): Promise<SmtcMediaResult> {
    smtcQueue = smtcQueue.then(() => querySmtcWorkerOnce()).catch(() => SMTC_EMPTY);
    return smtcQueue;
}
