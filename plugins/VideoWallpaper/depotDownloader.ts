/*
 * Equicord/Vencord UserPlugin: VideoWallpaper (Cross-OS DepotDownloader & Steam QR Auth)
 * Uses official SteamRE/DepotDownloader 3.4.0 releases verified by SHA-256.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { getPluginDataDir } from "./clientPaths";
import type { SteamCmdStatusResult, SteamWorkshopDownloadResult } from "./nativeTypes";
import { extractZipBufferToDir } from "./zipExtract";

const execFileAsync = promisify(execFile);

const DEPOTDL_VERSION = "3.4.0";
const WORKSHOP_APP_ID = "431960";

const DEPOTDL_ASSET_SHA256: Record<string, string> = {
    "windows-x64": "41c9e9f0df54b3ad02e67a11726756e5c73283bd7c2e1b04acfa5ae4c2ed3767",
    "windows-arm64": "1449ba47775e9974036e615bedf00d72bef747cc5b93a78048ed4e0b2c63b2b3",
    "linux-x64": "a999dec66b4850fc961bd50366696d23c2d0fad7b18790e6a5647b2f19097a53",
    "linux-arm": "6cd66cd4f4f1e99ca2b30ca5ce097545d93bdad1fa754d9a74d8738e9e4e1022",
    "linux-arm64": "d9fb612ccebc1db8eeea3b4045d2221ec70431381393ce908fb72f01d4f9c812",
    "macos-x64": "3214b689564d73e9342a8a4aef693de6ad3d293801b0f300a4466f60ec75befb",
    "macos-arm64": "60e80c7c496f3f9a079cd3c62036b35d088c27bc0149baf38f009eb57a52f6a5"
};

export interface DepotQrState {
    ok: boolean;
    status: "idle" | "starting" | "qr_ready" | "authenticated" | "error";
    qrLines: string[];
    cachedUser: string;
    message: string;
    error?: string;
}

let activeQrProc: ChildProcess | null = null;
let activeQrState: DepotQrState = {
    ok: true,
    status: "idle",
    qrLines: [],
    cachedUser: "",
    message: ""
};
let activeQrSessionId = 0;

export function getDepotAssetName(platform = process.platform, arch = process.arch): string | null {
    if (platform === "win32") {
        if (arch === "x64") return "windows-x64";
        if (arch === "arm64") return "windows-arm64";
        return null;
    }
    if (platform === "darwin") {
        if (arch === "arm64") return "macos-arm64";
        if (arch === "x64") return "macos-x64";
        return null;
    }
    if (platform === "linux") {
        if (arch === "x64") return "linux-x64";
        if (arch === "arm64") return "linux-arm64";
        if (arch === "arm") return "linux-arm";
        return null;
    }
    return null;
}

export function getDepotDownloaderDir(): string {
    return getPluginDataDir("depotdownloader");
}

function getDepotQrWorkDir(): string {
    return getPluginDataDir("depotdl-qr");
}

function getDepotHomeDir(): string {
    return getPluginDataDir("depotdl-home");
}

function getDepotMetaPath(): string {
    return path.join(getDepotDownloaderDir(), "depotdl-account.json");
}

export function findDepotDownloaderExe(): string {
    const envPath = String(process.env.VW_DEPOTDL_PATH || "").trim();
    if (envPath && fs.existsSync(envPath)) return envPath;
    const binName = process.platform === "win32" ? "DepotDownloader.exe" : "DepotDownloader";
    const managed = path.join(getDepotDownloaderDir(), binName);
    try {
        if (fs.existsSync(managed)) return managed;
    } catch {
        // ignore
    }
    return "";
}

export function readDepotSavedUser(): string {
    try {
        const raw = fs.readFileSync(getDepotMetaPath(), "utf8");
        const parsed = JSON.parse(raw) as { user?: string; hasToken?: boolean; };
        const user = String(parsed?.user || "").trim();
        return /^[a-z0-9._@-]{2,64}$/i.test(user) ? user : "";
    } catch {
        return "";
    }
}

export function hasDepotSavedToken(): boolean {
    try {
        const raw = fs.readFileSync(getDepotMetaPath(), "utf8");
        const parsed = JSON.parse(raw) as { user?: string; hasToken?: boolean; };
        if (!parsed?.user || !parsed?.hasToken) return false;
        const homeDir = getDepotHomeDir();
        return fs.existsSync(path.join(homeDir, ".local", "share", "DepotDownloader"))
            || fs.existsSync(path.join(homeDir, "AppData", "Local", "DepotDownloader"))
            || fs.existsSync(path.join(homeDir, "Library", "Application Support", "DepotDownloader"))
            || fs.existsSync(path.join(getDepotDownloaderDir(), "DepotDownloader.config"));
    } catch {
        return false;
    }
}

export function saveDepotAccountMeta(user: string, hasToken: boolean): void {
    const metaPath = getDepotMetaPath();
    fs.mkdirSync(path.dirname(metaPath), { recursive: true });
    if (!user) {
        try { fs.rmSync(metaPath, { force: true }); } catch {}
        return;
    }
    fs.writeFileSync(metaPath, JSON.stringify({ user, hasToken }, null, 2), "utf8");
}

function getIsolatedDepotEnv(): NodeJS.ProcessEnv {
    const home = getDepotHomeDir();
    fs.mkdirSync(home, { recursive: true });
    if (process.platform === "win32") {
        return {
            ...process.env,
            USERPROFILE: home,
            LOCALAPPDATA: path.join(home, "AppData", "Local"),
            APPDATA: path.join(home, "AppData", "Roaming")
        };
    }
    return {
        ...process.env,
        HOME: home,
        XDG_DATA_HOME: path.join(home, ".local", "share"),
        XDG_CONFIG_HOME: path.join(home, ".config")
    };
}

export async function getDepotStatus(): Promise<SteamCmdStatusResult> {
    const asset = getDepotAssetName();
    const exePath = findDepotDownloaderExe();
    const cachedUser = readDepotSavedUser();
    const hasToken = Boolean(exePath && cachedUser && hasDepotSavedToken());
    return {
        ok: true,
        installed: Boolean(exePath),
        exePath,
        cachedUser,
        hasCachedLogin: hasToken,
        backend: exePath ? "depotdownloader" : "none",
        supported: Boolean(asset),
        qrActive: activeQrState.status === "starting" || activeQrState.status === "qr_ready",
        qrLines: activeQrState.qrLines,
        qrStatus: activeQrState.status
    };
}

export async function setupDepotDownloader(
    onProgress?: (info: { phase: "download" | "extract"; receivedBytes?: number; totalBytes?: number; completed?: boolean; }) => void
): Promise<SteamCmdStatusResult> {
    const existing = findDepotDownloaderExe();
    if (existing) return getDepotStatus();

    const asset = getDepotAssetName();
    if (!asset) {
        return {
            ok: false,
            installed: false,
            exePath: "",
            cachedUser: readDepotSavedUser(),
            hasCachedLogin: false,
            backend: "none",
            supported: false,
            error: `DepotDownloader does not ship a build for ${process.platform}/${process.arch}.`
        };
    }

    const dir = getDepotDownloaderDir();
    const url = `https://github.com/SteamRE/DepotDownloader/releases/download/DepotDownloader_${DEPOTDL_VERSION}/DepotDownloader-${asset}.zip`;
    try {
        await fs.promises.mkdir(dir, { recursive: true });
        onProgress?.({ phase: "download", receivedBytes: 0, completed: false });
        const res = await fetch(url, {
            headers: { "User-Agent": "VideoWallpaper-DepotDownloader/3.2.0" },
            signal: AbortSignal.timeout(120_000)
        });
        if (!res.ok) throw new Error(`DepotDownloader download failed (HTTP ${res.status}).`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 15 * 1024 * 1024) {
            throw new Error("Downloaded DepotDownloader package was truncated.");
        }
        const expectedHash = DEPOTDL_ASSET_SHA256[asset];
        const actualHash = crypto.createHash("sha256").update(buf).digest("hex");
        if (!expectedHash || actualHash !== expectedHash) {
            throw new Error(`DepotDownloader SHA-256 verification failed (${actualHash.slice(0, 12)}).`);
        }

        onProgress?.({ phase: "download", receivedBytes: buf.length, totalBytes: buf.length, completed: true });
        onProgress?.({ phase: "extract", completed: false });
        extractZipBufferToDir(buf, dir);

        const exePath = findDepotDownloaderExe();
        if (!exePath) throw new Error("DepotDownloader executable missing after extraction.");
        if (process.platform !== "win32") {
            try { fs.chmodSync(exePath, 0o755); } catch {}
        }
        await execFileAsync(exePath, ["--version"], { cwd: dir, env: getIsolatedDepotEnv(), timeout: 45_000 }).catch(() => {});
        onProgress?.({ phase: "extract", completed: true });
        return getDepotStatus();
    } catch (err) {
        return {
            ok: false,
            installed: false,
            exePath: "",
            cachedUser: readDepotSavedUser(),
            hasCachedLogin: false,
            backend: "none",
            supported: true,
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

export function normalizeQrBytes(buf: Buffer): string {
    const candidates: string[] = [];
    try { candidates.push(new TextDecoder("utf-8", { fatal: true }).decode(buf)); } catch {}
    try { candidates.push(new TextDecoder("gbk").decode(buf)); } catch {}

    let oem = "";
    for (const byte of buf) {
        if (byte === 0xdb) oem += "\u2588";
        else if (byte === 0xdc) oem += "\u2584";
        else if (byte === 0xdf) oem += "\u2580";
        else if (byte === 0xb2) oem += "\u2593";
        else if (byte === 0xb1) oem += "\u2592";
        else if (byte === 0xb0) oem += "\u2591";
        else if (byte < 0x80) oem += String.fromCharCode(byte);
    }
    candidates.push(oem);
    return candidates.find(text => /[\u2588\u2593\u2592\u2591\u2580\u2584]/.test(text))
        ?? candidates.find(text => !text.includes("\uFFFD"))
        ?? candidates[0]
        ?? "";
}

export function extractLatestQrBlock(rawText: string): string[] | null {
    const lines = String(rawText || "").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").split(/\r?\n/);
    const isQrRow = (line: string) => /[\u2588\u2593\u2592\u2591\u2580\u2584]/.test(line);
    const isPadRow = (line: string) => line.length > 0 && /^ +$/.test(line);
    const takeRun = (from: number): string[] | null => {
        const block: string[] = [];
        let qrRows = 0;
        for (let i = from; i < lines.length; i++) {
            const line = lines[i];
            if (isQrRow(line)) {
                qrRows++;
                block.push(line);
            } else if (isPadRow(line)) {
                block.push(line);
            } else if (line === "" && block.length === 0) {
                continue;
            } else {
                break;
            }
        }
        return qrRows >= 10 ? block : null;
    };

    const marker = /Use the Steam Mobile App to sign in with this QR code:|The QR code has changed:/i;
    for (let i = lines.length - 1; i >= 0; i--) {
        if (marker.test(lines[i])) return takeRun(i + 1);
    }

    let latest: string[] | null = null;
    let i = 0;
    while (i < lines.length) {
        if (!isQrRow(lines[i]) && !isPadRow(lines[i])) {
            i++;
            continue;
        }
        const block = takeRun(i);
        if (block) latest = block;
        while (i < lines.length && (isQrRow(lines[i]) || isPadRow(lines[i]))) i++;
    }
    return latest;
}

export function cancelDepotQrLogin(): DepotQrState {
    activeQrSessionId++;
    const proc = activeQrProc;
    activeQrProc = null;
    if (proc) {
        try { proc.kill(); } catch {}
    }
    try { fs.rmSync(getDepotQrWorkDir(), { recursive: true, force: true }); } catch {}
    activeQrState = {
        ok: true,
        status: "idle",
        qrLines: [],
        cachedUser: readDepotSavedUser(),
        message: "Cancelled."
    };
    return activeQrState;
}

export function getDepotQrStatus(): DepotQrState {
    return activeQrState;
}

export async function startDepotQrLogin(): Promise<DepotQrState> {
    cancelDepotQrLogin();
    const sessionId = ++activeQrSessionId;
    let exePath = findDepotDownloaderExe();
    if (!exePath) {
        const setup = await setupDepotDownloader();
        if (sessionId !== activeQrSessionId) return activeQrState;
        if (!setup.ok || !setup.exePath) {
            activeQrState = {
                ok: false,
                status: "error",
                qrLines: [],
                cachedUser: readDepotSavedUser(),
                message: "",
                error: setup.error || "Failed to install DepotDownloader."
            };
            return activeQrState;
        }
        exePath = setup.exePath;
    }

    const dir = getDepotDownloaderDir();
    const env = getIsolatedDepotEnv();
    const qrWorkDir = getDepotQrWorkDir();
    activeQrState = {
        ok: true,
        status: "starting",
        qrLines: [],
        cachedUser: readDepotSavedUser(),
        message: "Starting Steam QR session..."
    };

    const cleanupQrWorkDir = () => {
        if (sessionId !== activeQrSessionId) return;
        try { fs.rmSync(qrWorkDir, { recursive: true, force: true }); } catch {}
    };

    try {
        fs.rmSync(qrWorkDir, { recursive: true, force: true });
        fs.mkdirSync(qrWorkDir, { recursive: true });
        const proc = spawn(exePath, ["-qr", "-remember-password", "-app", WORKSHOP_APP_ID, "-manifest-only", "-dir", qrWorkDir], {
            cwd: dir,
            env,
            windowsHide: true,
            stdio: ["pipe", "pipe", "pipe"]
        });
        activeQrProc = proc;

        let rawBuf: Buffer = Buffer.alloc(0);
        const processOutput = (chunk: Buffer) => {
            if (activeQrProc !== proc) return;
            rawBuf = Buffer.concat([rawBuf, chunk]);
            if (rawBuf.length > 60_000) rawBuf = rawBuf.subarray(rawBuf.length - 30_000);
            const normalized = normalizeQrBytes(rawBuf).replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");

            if (activeQrState.status === "starting" || activeQrState.status === "qr_ready") {
                const block = extractLatestQrBlock(normalized);
                if (block && (activeQrState.status !== "qr_ready" || activeQrState.qrLines.join("\n") !== block.join("\n"))) {
                    activeQrState = {
                        ...activeQrState,
                        ok: true,
                        status: "qr_ready",
                        qrLines: block,
                        message: "Scan QR with Steam Mobile App"
                    };
                }
            }

            const userMatch = /-username\s+(\S+)\s+-remember-password/i.exec(normalized);
            if (userMatch?.[1]) {
                const user = userMatch[1].trim();
                saveDepotAccountMeta(user, true);
                activeQrState = {
                    ok: true,
                    status: "authenticated",
                    qrLines: [],
                    cachedUser: user,
                    message: `Signed in as ${user}`
                };
            } else if (/Got \d+ licenses for account!/i.test(normalized)) {
                const user = activeQrState.cachedUser || readDepotSavedUser() || "steam-qr";
                saveDepotAccountMeta(user, true);
                activeQrState = {
                    ok: true,
                    status: "authenticated",
                    qrLines: [],
                    cachedUser: user,
                    message: `Signed in as ${user}`
                };
            }
        };

        proc.stdout?.on("data", processOutput);
        proc.stderr?.on("data", processOutput);
        proc.on("exit", code => {
            if (activeQrProc !== proc) return;
            activeQrProc = null;
            cleanupQrWorkDir();
            if (activeQrState.status === "starting" || activeQrState.status === "qr_ready") {
                if (code === 0 && hasDepotSavedToken()) {
                    activeQrState = {
                        ok: true,
                        status: "authenticated",
                        qrLines: [],
                        cachedUser: readDepotSavedUser(),
                        message: "QR login completed."
                    };
                } else {
                    activeQrState = {
                        ...activeQrState,
                        ok: false,
                        status: "error",
                        error: `QR session ended (exit ${code ?? -1}).`
                    };
                }
            }
        });
        proc.on("error", err => {
            if (activeQrProc !== proc) return;
            activeQrProc = null;
            cleanupQrWorkDir();
            activeQrState = {
                ok: false,
                status: "error",
                qrLines: [],
                cachedUser: readDepotSavedUser(),
                message: "",
                error: String(err)
            };
        });
    } catch (err) {
        cleanupQrWorkDir();
        activeQrState = {
            ok: false,
            status: "error",
            qrLines: [],
            cachedUser: readDepotSavedUser(),
            message: "",
            error: String(err)
        };
    }

    return activeQrState;
}

export async function loginDepotAccount(
    rawUser: string,
    rawPassword?: string,
    rawGuardCode?: string
): Promise<SteamCmdStatusResult> {
    const user = String(rawUser || "").trim();
    const pass = String(rawPassword || "");
    const guard = String(rawGuardCode || "").trim();
    if (!/^[a-z0-9._@-]{2,64}$/i.test(user)) {
        return {
            ok: false,
            installed: Boolean(findDepotDownloaderExe()),
            exePath: findDepotDownloaderExe(),
            cachedUser: readDepotSavedUser(),
            hasCachedLogin: false,
            error: "Invalid Steam username."
        };
    }
    let exePath = findDepotDownloaderExe();
    if (!exePath) {
        const setup = await setupDepotDownloader();
        if (!setup.ok || !setup.exePath) return setup;
        exePath = setup.exePath;
    }

    const dir = getDepotDownloaderDir();
    const env = getIsolatedDepotEnv();
    const args = ["-username", user, "-remember-password", "-app", WORKSHOP_APP_ID, "-manifest-only"];

    return new Promise<SteamCmdStatusResult>(resolve => {
        const proc = spawn(exePath, args, {
            cwd: dir,
            env,
            windowsHide: true,
            stdio: ["pipe", "pipe", "pipe"]
        });
        let output = "";
        let sentPw = false;
        let sentGuard = false;
        const timer = setTimeout(() => {
            try { proc.kill(); } catch {}
            resolve({
                ok: false,
                installed: true,
                exePath,
                cachedUser: user,
                hasCachedLogin: false,
                error: "DepotDownloader login timed out."
            });
        }, 65_000);

        const handleData = (chunk: Buffer) => {
            const text = chunk.toString("utf8");
            output += text;
            if (!sentPw && pass && /ENTER PASSWORD|password:/i.test(text)) {
                sentPw = true;
                try { proc.stdin?.write(`${pass}\n`); } catch {}
            }
            if (!sentGuard && guard && /STEAM GUARD|two-factor|auth code/i.test(text)) {
                sentGuard = true;
                try { proc.stdin?.write(`${guard}\n`); } catch {}
            } else if (!guard && /STEAM GUARD|two-factor|Please confirm the login in the Steam Mobile App/i.test(output)) {
                if (!/STEAM GUARD/i.test(text) && /Mobile App/i.test(text)) return;
            }
            if (/Got \d+ licenses for account!/i.test(output)) {
                saveDepotAccountMeta(user, true);
            }
        };
        proc.stdout?.on("data", handleData);
        proc.stderr?.on("data", handleData);
        proc.on("exit", code => {
            clearTimeout(timer);
            if (code === 0 || /Got \d+ licenses for account!/i.test(output)) {
                saveDepotAccountMeta(user, true);
                void getDepotStatus().then(resolve);
                return;
            }
            const needsGuard = /STEAM GUARD|two-factor|auth code|Mobile App/i.test(output);
            resolve({
                ok: false,
                installed: true,
                exePath,
                cachedUser: user,
                hasCachedLogin: false,
                needsSteamGuard: needsGuard,
                backend: "depotdownloader",
                error: needsGuard
                    ? "Steam Guard / 2FA verification required."
                    : "Steam login failed. Check username/password or try QR login."
            });
        });
        proc.on("error", err => {
            clearTimeout(timer);
            resolve({
                ok: false,
                installed: true,
                exePath,
                cachedUser: user,
                hasCachedLogin: false,
                backend: "depotdownloader",
                error: String(err)
            });
        });
    });
}

export async function logoutDepotAccount(): Promise<SteamCmdStatusResult> {
    cancelDepotQrLogin();
    saveDepotAccountMeta("", false);
    try {
        await fs.promises.rm(getDepotHomeDir(), { recursive: true, force: true });
    } catch {
        // ignore
    }
    return getDepotStatus();
}

export async function downloadViaDepotDownloader(
    id: string,
    destDir: string
): Promise<SteamWorkshopDownloadResult> {
    let exePath = findDepotDownloaderExe();
    if (!exePath) {
        const setup = await setupDepotDownloader();
        if (!setup.ok || !setup.exePath) {
            return { ok: false, status: "error", method: "depotdownloader", error: setup.error };
        }
        exePath = setup.exePath;
    }

    const user = readDepotSavedUser();
    const args: string[] = [];
    if (user && hasDepotSavedToken()) {
        args.push("-username", user, "-remember-password");
    }
    args.push("-app", WORKSHOP_APP_ID, "-pubfile", id, "-dir", destDir);

    try {
        await fs.promises.mkdir(destDir, { recursive: true });
        const { stdout, stderr } = await execFileAsync(exePath, args, {
            cwd: getDepotDownloaderDir(),
            env: getIsolatedDepotEnv(),
            windowsHide: true,
            timeout: 240_000
        });
        const out = `${stdout || ""}\n${stderr || ""}`;
        if (/STEAM GUARD|two-factor|auth code|ENTER PASSWORD/i.test(out)) {
            return {
                ok: false,
                status: "needs_login",
                method: "depotdownloader",
                error: "Steam session expired or requires Steam Guard. Please sign in again via QR or account."
            };
        }
        const files = (await fs.promises.readdir(destDir)).filter(f => !f.startsWith("."));
        if (files.length === 0) {
            return {
                ok: false,
                status: "needs_login",
                method: "depotdownloader",
                error: "Workshop item requires a Steam account that owns Wallpaper Engine (sign in via QR or login)."
            };
        }
        return { ok: true, status: "installed", method: "depotdownloader", folderPath: destDir };
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/Access Denied|No Purchase|No License|401|password|Steam Guard/i.test(msg)) {
            return {
                ok: false,
                status: "needs_login",
                method: "depotdownloader",
                error: "Sign in to Steam (QR or username) to download this Workshop wallpaper."
            };
        }
        return {
            ok: false,
            status: "error",
            method: "depotdownloader",
            error: `DepotDownloader error: ${msg.slice(0, 220)}`
        };
    }
}
