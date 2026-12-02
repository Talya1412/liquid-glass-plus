/*
 * Equicord/Vencord UserPlugin: VideoWallpaper (Cross-OS & Cross-Client Paths)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { app } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ClientRuntimeInfo } from "./nativeTypes";

export type ClientFlavor = ClientRuntimeInfo["clientFlavor"];
export type ModSourceFlavor = "equicord" | "vencord";

function isDir(dirPath: string): boolean {
    try {
        return Boolean(dirPath) && fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory();
    } catch {
        return false;
    }
}

function isFile(filePath: string): boolean {
    try {
        return Boolean(filePath) && fs.existsSync(filePath) && fs.statSync(filePath).isFile();
    } catch {
        return false;
    }
}

export function getConfigBaseDir(): string {
    if (process.platform === "win32") {
        return process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    }
    if (process.platform === "darwin") {
        return path.join(os.homedir(), "Library", "Application Support");
    }
    return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
}

function readAsarRequireTarget(asarPath: string): string | null {
    try {
        if (!isFile(asarPath)) return null;
        const fd = fs.openSync(asarPath, "r");
        try {
            const buf = Buffer.alloc(Math.min(16_384, fs.statSync(asarPath).size));
            fs.readSync(fd, buf, 0, buf.length, 0);
            const str = buf.toString("utf8");
            const m = str.match(/require\((["'])([^"']+)\1\)/);
            return m?.[2] ? m[2] : null;
        } finally {
            fs.closeSync(fd);
        }
    } catch {
        return null;
    }
}

export function inspectModSourceDir(dirPath: string | null | undefined): { dir: string; flavor: ModSourceFlavor; } | null {
    if (!dirPath) return null;
    try {
        const resolved = path.resolve(dirPath);
        const pkgPath = path.join(resolved, "package.json");
        const buildScript = path.join(resolved, "scripts", "build", "build.mjs");
        if (!isFile(pkgPath) || !isFile(buildScript)) return null;
        const raw = fs.readFileSync(pkgPath, "utf8");
        const parsed = JSON.parse(raw);
        const name = String(parsed?.name || "").toLowerCase();
        const desc = String(parsed?.description || "").toLowerCase();
        const repoUrl = String(parsed?.repository?.url || parsed?.repository || "").toLowerCase();
        if (name.includes("equicord") || desc.includes("equicord") || repoUrl.includes("equicord")) {
            return { dir: resolved, flavor: "equicord" };
        }
        if (name.includes("vencord") || desc.includes("vencord") || repoUrl.includes("vencord")) {
            return { dir: resolved, flavor: "vencord" };
        }
        if (isDir(path.join(resolved, "src", "userplugins")) || isDir(path.join(resolved, "src", "plugins"))) {
            return {
                dir: resolved,
                flavor: isDir(path.join(resolved, "src", "equicordplugins")) ? "equicord" : "vencord"
            };
        }
    } catch {
        // Ignore unreadable candidates.
    }
    return null;
}

export function detectClientFlavor(): ClientFlavor {
    const execLower = String(process.execPath || "").toLowerCase();
    const resLower = String(process.resourcesPath || "").toLowerCase();
    let userDataLower = "";
    try {
        userDataLower = String(app.getPath("userData") || "").toLowerCase();
    } catch {
        userDataLower = "";
    }

    if (execLower.includes("equibop") || resLower.includes("equibop") || userDataLower.includes("equibop")) return "equibop";
    if (execLower.includes("vesktop") || resLower.includes("vesktop") || userDataLower.includes("vesktop")) return "vesktop";
    if (execLower.includes("legcord") || resLower.includes("legcord") || userDataLower.includes("legcord")) return "legcord";

    const injected = process.resourcesPath
        ? readAsarRequireTarget(path.join(process.resourcesPath, "app.asar")) || ""
        : "";
    const injLower = injected.toLowerCase();
    if (injLower.includes("equicord")) return "equicord";
    if (injLower.includes("vencord")) return "vencord";
    if (injLower.includes("betterdiscord")) return "betterdiscord";

    const base = getConfigBaseDir();
    if (isDir(path.join(base, "Equicord"))) return "equicord";
    if (isDir(path.join(base, "Vencord"))) return "vencord";
    if (isDir(path.join(base, "vesktop"))) return "vesktop";
    if (isDir(path.join(base, "Equibop"))) return "equibop";
    return "discord";
}

export function getClientDataDir(preferredFlavor?: ClientFlavor): string {
    const base = getConfigBaseDir();
    const flavor = preferredFlavor || detectClientFlavor();
    const flavorFolderMap: Record<ClientFlavor, string[]> = {
        equicord: ["Equicord"],
        vencord: ["Vencord"],
        vesktop: ["vesktop", "Vesktop"],
        equibop: ["Equibop", "equibop"],
        legcord: ["legcord", "Legcord"],
        betterdiscord: ["BetterDiscord"],
        discord: ["Equicord", "Vencord"],
        unknown: ["Equicord", "Vencord"]
    };
    const candidates = flavorFolderMap[flavor] || ["Equicord", "Vencord"];
    for (const name of candidates) {
        const dir = path.join(base, name);
        if (isDir(dir)) return dir;
    }
    if (process.platform === "linux") {
        const home = os.homedir();
        const flatpakBases = [
            path.join(home, ".var", "app", "dev.vencord.Vesktop", "config", "vesktop"),
            path.join(home, ".var", "app", "org.equicord.equibop", "config", "Equibop"),
            path.join(home, ".var", "app", "com.discordapp.Discord", "config", "Equicord"),
            path.join(home, ".var", "app", "com.discordapp.Discord", "config", "Vencord")
        ];
        for (const fp of flatpakBases) {
            if (isDir(fp)) return fp;
        }
    }
    return path.join(base, candidates[0] || "Equicord");
}

export function getPluginDataDir(subDir = ""): string {
    const primary = path.join(getClientDataDir(), "VideoWallpaper");
    return subDir ? path.join(primary, subDir) : primary;
}

export function getClientThemesDirs(): string[] {
    const base = getConfigBaseDir();
    const home = os.homedir();
    const candidates = [
        path.join(getClientDataDir(), "themes"),
        path.join(base, "Equicord", "themes"),
        path.join(base, "Vencord", "themes"),
        path.join(base, "vesktop", "themes"),
        path.join(base, "Vesktop", "themes"),
        path.join(base, "Equibop", "themes"),
        path.join(base, "legcord", "themes"),
        path.join(base, "BetterDiscord", "themes")
    ];
    if (process.platform === "linux") {
        candidates.push(
            path.join(home, ".var", "app", "dev.vencord.Vesktop", "config", "vesktop", "themes"),
            path.join(home, ".var", "app", "org.equicord.equibop", "config", "Equibop", "themes"),
            path.join(home, ".var", "app", "com.discordapp.Discord", "config", "Equicord", "themes"),
            path.join(home, ".var", "app", "com.discordapp.Discord", "config", "Vencord", "themes")
        );
    }
    const out: string[] = [];
    const seen = new Set<string>();
    for (const dir of candidates) {
        const key = path.resolve(dir).toLowerCase();
        if (seen.has(key)) continue;
        // Include primary client themes dir or any existing client themes dir.
        if (out.length === 0 || isDir(dir) || isDir(path.dirname(dir))) {
            seen.add(key);
            out.push(dir);
        }
    }
    return out;
}

export function detectModSourceDir(overrideDir?: string): { dir: string; flavor: ModSourceFlavor; } | null {
    const checked: string[] = [];
    const tryAdd = (candidate: string | null | undefined) => {
        if (!candidate) return;
        const clean = candidate.trim();
        if (clean && !checked.includes(clean)) checked.push(clean);
    };

    tryAdd(overrideDir);

    // 1) Inspect the active Discord resources/app.asar injection entry point directly.
    if (process.resourcesPath) {
        const injected = readAsarRequireTarget(path.join(process.resourcesPath, "app.asar"));
        if (injected) {
            tryAdd(path.dirname(path.dirname(injected)));
            tryAdd(path.dirname(injected));
        }
    }

    // 2) Read persisted marker files from Equicord/Vencord plugin data dirs.
    const base = getConfigBaseDir();
    for (const rootName of ["Equicord", "Vencord", "vesktop", "Equibop"]) {
        for (const marker of ["client-source-dir.txt", "equicord-dir.txt"]) {
            const p = path.join(base, rootName, "VideoWallpaper", marker);
            try {
                if (isFile(p)) tryAdd(fs.readFileSync(p, "utf8"));
            } catch {
                // ignore
            }
        }
    }

    // 3) Probe relative to __dirname and common developer directories on all OSes.
    tryAdd(path.resolve(__dirname, "..", "..", ".."));
    tryAdd(path.resolve(__dirname, "..", "..", "..", ".."));

    const home = os.homedir();
    for (const parent of [
        path.join(home, "Documents", "Default Project"),
        path.join(home, "OneDrive", "Documents", "Default Project"),
        path.join(home, "Documents"),
        path.join(home, "Projects"),
        path.join(home, "Dev"),
        path.join(home, "src"),
        path.join(home, "Desktop"),
        home
    ]) {
        tryAdd(path.join(parent, "Equicord"));
        tryAdd(path.join(parent, "Vencord"));
        tryAdd(path.join(parent, "Equibop"));
        tryAdd(path.join(parent, "Vesktop"));
    }

    for (const candidate of checked) {
        const info = inspectModSourceDir(candidate);
        if (info) return info;
    }
    return null;
}

export function persistModSourceDir(info: { dir: string; flavor: ModSourceFlavor; } | null): void {
    if (!info) return;
    try {
        const dataDir = getPluginDataDir();
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(path.join(dataDir, "client-source-dir.txt"), info.dir, "utf8");
        if (info.flavor === "equicord") {
            fs.writeFileSync(path.join(dataDir, "equicord-dir.txt"), info.dir, "utf8");
        }
    } catch {
        // Ignore persistence failures.
    }
}

export function findDiscordInstallDirs(): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const pushIf = (dirPath: string) => {
        if (!dirPath) return;
        const resolved = path.resolve(dirPath);
        const key = resolved.toLowerCase();
        if (!seen.has(key) && isDir(resolved)) {
            seen.add(key);
            out.push(resolved);
        }
    };

    if (process.resourcesPath) {
        if (process.platform === "darwin") {
            pushIf(path.resolve(process.resourcesPath, "..", ".."));
        } else {
            pushIf(path.dirname(process.resourcesPath));
        }
    }

    if (process.platform === "win32") {
        const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
        for (const channel of ["Discord", "DiscordPTB", "DiscordCanary", "Vesktop", "Equibop", "Legcord"]) {
            const root = path.join(localApp, channel);
            if (!isDir(root)) continue;
            if (isDir(path.join(root, "resources"))) {
                pushIf(root);
                continue;
            }
            try {
                const apps = fs.readdirSync(root, { withFileTypes: true })
                    .filter(d => d.isDirectory() && d.name.startsWith("app-"))
                    .map(d => path.join(root, d.name))
                    .sort()
                    .reverse();
                for (const appDir of apps) pushIf(appDir);
            } catch {
                // ignore
            }
        }
    } else if (process.platform === "darwin") {
        const home = os.homedir();
        for (const appName of ["Discord.app", "Discord PTB.app", "Discord Canary.app", "Vesktop.app", "Equibop.app", "Legcord.app"]) {
            pushIf(path.join("/Applications", appName));
            pushIf(path.join(home, "Applications", appName));
        }
    } else {
        const home = os.homedir();
        for (const candidate of [
            "/usr/share/discord",
            "/usr/lib/discord",
            "/usr/lib64/discord",
            "/opt/discord",
            "/opt/Discord",
            "/usr/share/discord-canary",
            "/opt/discord-canary",
            "/usr/share/discord-ptb",
            "/opt/discord-ptb",
            "/usr/lib/vesktop",
            "/opt/Vesktop",
            "/usr/lib/equibop",
            "/opt/Equibop",
            path.join(home, ".local", "share", "Discord"),
            path.join(home, ".local", "share", "Vesktop"),
            path.join(home, ".local", "share", "Equibop")
        ]) {
            pushIf(candidate);
        }
    }
    return out;
}

export function getResourcesDirFromInstall(installDir: string): string {
    if (process.platform === "darwin") {
        const contentsRes = path.join(installDir, "Contents", "Resources");
        if (isDir(contentsRes)) return contentsRes;
    }
    return path.join(installDir, "resources");
}

export function buildClientRuntimeInfo(overrideDir?: string): ClientRuntimeInfo {
    const clientFlavor = detectClientFlavor();
    const src = detectModSourceDir(overrideDir);
    const clientDataDir = getClientDataDir(clientFlavor);
    const pluginDataDir = path.join(clientDataDir, "VideoWallpaper");
    const themesDirs = getClientThemesDirs();
    const splashTargets: string[] = [];

    for (const dir of findDiscordInstallDirs()) {
        const resDir = getResourcesDirFromInstall(dir);
        if (isFile(path.join(resDir, "_app.asar")) || isFile(path.join(resDir, "app.asar"))) {
            splashTargets.push(resDir);
        }
    }

    const base = getConfigBaseDir();
    for (const veskDir of [path.join(base, "vesktop"), path.join(base, "Vesktop"), path.join(base, "Equibop")]) {
        if (isFile(path.join(veskDir, "settings.json"))) {
            splashTargets.push(veskDir);
        }
    }

    return {
        platform: process.platform,
        arch: process.arch,
        clientFlavor,
        sourceFlavor: src?.flavor || null,
        clientDataDir,
        pluginDataDir,
        sourceDir: src?.dir || null,
        themesDirs,
        splashTargets,
        hasCustomSplash: false,
        activeSplashTheme: "obsidian-prism"
    };
}
