/*
 * Equicord UserPlugin: VideoWallpaper (Steam & Wallpaper Engine Discovery / Parser)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { getConfigBaseDir, getPluginDataDir } from "./clientPaths";
import {
    adoptWeAssetsFromInstallDirAsync,
    buildPkgAudioStreamUrl,
    buildPkgStreamUrl,
    buildSceneLiveUrl,
    buildStreamUrl,
    buildWebEntryUrl,
    ensureStreamServer,
    registerAllowedRoots
} from "./mediaServer";
import {
    IMAGE_EXTS,
    setBoundedCache,
    SLIDE_SWITCH_MS,
    VIDEO_EXTS,
    type DiscoveredPaths,
    type ParsedWeConfig,
    type WallpaperEngineActiveResult,
    type WallpaperEngineImportedSettings,
    type WallpaperEngineItem,
    type WallpaperEngineLibraryResult,
    type WeLibraryScanOptions,
    type WePropertyDescriptor,
    type WePropertyOption
} from "./nativeTypes";
import { checkAnimatedGif, resolvePrimarySceneAsset, resolvePrimarySceneAudio } from "./pkgReader";

const execFileAsync = promisify(execFile);

const SKIP_CRAWL_DIRS = new Set([
    "node_modules", ".git", ".hg", ".svn", "appdata", "programdata", "windows",
    "$recycle.bin", "system volume information", "recovery", "perflogs",
    "cache", "caches", "code cache", "gpucache", "shadercache", "temp", "tmp",
    "crashdumps", "logs", "__pycache__", ".vscode", ".venv", "venv"
]);

export function parseExtraScanPaths(raw?: string | string[]): string[] {
    const rawList = Array.isArray(raw)
        ? raw
        : typeof raw === "string"
            ? raw.split(/[\r\n;]+/)
            : [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of rawList) {
        const clean = String(entry || "").trim().replace(/^"(.*)"$/, "$1");
        if (!clean) continue;
        try {
            const norm = path.resolve(clean);
            const key = norm.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(norm);
        } catch {}
    }
    return out;
}

export function getStandardUserMediaDirs(): string[] {
    const home = os.homedir();
    const candidates = [
        path.join(home, "Videos"),
        path.join(home, "Pictures"),
        path.join(home, "Downloads"),
        path.join(home, "Desktop"),
        path.join(home, "OneDrive", "Videos"),
        path.join(home, "OneDrive", "Pictures"),
        path.join(home, "OneDrive", "Desktop")
    ];
    if (process.platform === "win32" && process.env.PUBLIC) {
        candidates.push(
            path.join(process.env.PUBLIC, "Videos"),
            path.join(process.env.PUBLIC, "Pictures")
        );
    }
    const appData = process.env.APPDATA || home;
    const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    candidates.push(
        path.join(appData, "Equicord", "VideoWallpaper", "local"),
        path.join(localAppData, "Lively Wallpaper", "Library", "wallpapers"),
        path.join(localAppData, "Sucrose Wallpaper Engine", "wallpapers")
    );
    const seen = new Set<string>();
    const out: string[] = [];
    for (const dir of candidates) {
        const key = path.resolve(dir).toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(path.resolve(dir));
    }
    return out;
}

let cachedDiscovery: { key: string; at: number; paths: DiscoveredPaths | null; } | null = null;
const discoveryInFlight = new Map<string, Promise<DiscoveredPaths | null>>();
const projectJsonCache = new Map<string, { mtimeMs: number; proj: Record<string, any>; }>();
const weConfigCache = new Map<string, { mtimeMs: number; parsed: ParsedWeConfig; }>();
const weResolvedItemCache = new Map<string, { sig: string; baseItem: WallpaperEngineItem; proj: Record<string, any>; }>();

async function statMaybe(filePath: string): Promise<fs.Stats | null> {
    try {
        return await fs.promises.stat(filePath);
    } catch {
        return null;
    }
}

function normalizeWinPath(p: string): string {
    return path.resolve(p.replace(/\\\\/g, "\\"));
}

async function querySteamPathFromRegistry(): Promise<{ steamRoots: string[]; directWeDirs: string[]; }> {
    if (process.platform !== "win32") return { steamRoots: [], directWeDirs: [] };
    const steamQueries: Array<[string, string]> = [
        ["HKCU\\Software\\Valve\\Steam", "SteamPath"],
        ["HKCU\\Software\\Valve\\Steam", "SteamExe"],
        ["HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam", "InstallPath"],
        ["HKLM\\SOFTWARE\\Valve\\Steam", "InstallPath"]
    ];
    const weQueries: Array<[string, string]> = [
        ["HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 431960", "InstallLocation"],
        ["HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 431960", "InstallLocation"],
        ["HKCU\\Software\\WallpaperEngine", "installPath"]
    ];

    const [steamSettled, weSettled] = await Promise.all([
        Promise.all(steamQueries.map(async ([key, val]) => {
            try {
                const { stdout } = await execFileAsync("reg", ["query", key, "/v", val], { windowsHide: true });
                const match = stdout.match(/REG_SZ\s+(.+)/i);
                if (!match?.[1]) return null;
                const norm = normalizeWinPath(match[1].trim());
                return val === "SteamExe" ? path.dirname(norm) : norm;
            } catch {
                return null;
            }
        })),
        Promise.all(weQueries.map(async ([key, val]) => {
            try {
                const { stdout } = await execFileAsync("reg", ["query", key, "/v", val], { windowsHide: true });
                const match = stdout.match(/REG_SZ\s+(.+)/i);
                return match?.[1] ? normalizeWinPath(match[1].trim()) : null;
            } catch {
                return null;
            }
        }))
    ]);
    return {
        steamRoots: steamSettled.filter((p): p is string => Boolean(p)),
        directWeDirs: weSettled.filter((p): p is string => Boolean(p))
    };
}

async function discoverLogicalDriveSteamFallbacks(): Promise<string[]> {
    const home = os.homedir();
    if (process.platform === "darwin") {
        return [
            path.join(home, "Library", "Application Support", "Steam"),
            path.join(home, "Movies", "WallpaperEngine")
        ];
    }
    if (process.platform !== "win32") {
        const linuxCandidates = [
            path.join(home, ".local", "share", "Steam"),
            path.join(home, ".steam", "steam"),
            path.join(home, ".steam", "root"),
            path.join(home, ".steam", "debian-installation"),
            path.join(home, ".var", "app", "com.valvesoftware.Steam", ".local", "share", "Steam"),
            path.join(home, ".var", "app", "com.valvesoftware.Steam", ".steam", "steam"),
            path.join(home, "snap", "steam", "common", ".local", "share", "Steam")
        ];
        // Also support mounted external drives or WSL /mnt/<letter> libraries cleanly.
        try {
            if (await statMaybe("/mnt")) {
                for (const ent of await fs.promises.readdir("/mnt", { withFileTypes: true })) {
                    if (!ent.isDirectory()) continue;
                    linuxCandidates.push(
                        path.join("/mnt", ent.name, "Steam"),
                        path.join("/mnt", ent.name, "SteamLibrary"),
                        path.join("/mnt", ent.name, "Program Files (x86)", "Steam")
                    );
                }
            }
        } catch {
            // ignore /mnt read errors
        }
        return linuxCandidates;
    }
    const candidates: string[] = [];
    const suffixes = [
        "Steam",
        "SteamLibrary",
        path.join("Games", "Steam"),
        path.join("Games", "SteamLibrary"),
        path.join("Program Files (x86)", "Steam"),
        path.join("Program Files", "Steam")
    ];
    const letters = "CDEFGHIJKLMNOPQRSTUVWXYZ".split("");
    const existingDrives = (await Promise.all(
        letters.map(async letter => ((await statMaybe(`${letter}:\\`)) ? `${letter}:\\` : null))
    )).filter((d): d is string => Boolean(d));

    for (const drive of existingDrives) {
        for (const sub of suffixes) {
            candidates.push(path.join(drive, sub));
        }
    }
    return candidates;
}

async function collectSteamLibraries(steamRoots: string[]): Promise<string[]> {
    const libs = new Set<string>();
    for (const root of steamRoots) {
        if (!root || !await statMaybe(root)) continue;
        libs.add(normalizeWinPath(root));
        const vdfPath = path.join(root, "steamapps", "libraryfolders.vdf");
        try {
            const text = await fs.promises.readFile(vdfPath, "utf8");
            const candidates: string[] = [];
            for (const m of text.matchAll(/"path"\s+"([^"]+)"/gi)) {
                candidates.push(normalizeWinPath(m[1]));
            }
            for (const m of text.matchAll(/"\d+"\s+"([A-Za-z]:[^"]+)"/g)) {
                candidates.push(normalizeWinPath(m[1]));
            }
            const exists = await Promise.all(candidates.map(async candidate => ({ candidate, stat: await statMaybe(candidate) })));
            for (const { candidate, stat } of exists) {
                if (stat) libs.add(candidate);
            }
        } catch {
            // ignore malformed vdf
        }
    }
    return [...libs];
}

export async function discoverPaths(customPath?: string, extraPaths?: string[]): Promise<DiscoveredPaths | null> {
    const extraList = parseExtraScanPaths(extraPaths);
    const cleanCustom = (customPath || "").trim();
    const cacheKey = `${cleanCustom.toLowerCase()}|${extraList.join(";").toLowerCase()}`;
    if (
        cachedDiscovery
        && cachedDiscovery.key === cacheKey
        && Date.now() - cachedDiscovery.at < 120_000
        && (!cachedDiscovery.paths?.configPath || await statMaybe(cachedDiscovery.paths.configPath))
    ) {
        return cachedDiscovery.paths;
    }

    const pending = discoveryInFlight.get(cacheKey);
    if (pending) return pending;

    const job = (async (): Promise<DiscoveredPaths | null> => {
        const staticFallbacks = await discoverLogicalDriveSteamFallbacks();

        let installDir = "";
        let configPath = "";
        let workshopDir = "";
        const customExtraProjectDirs: string[] = [];

        if (cleanCustom) {
            const resolved = path.resolve(cleanCustom);
            const stat = await statMaybe(resolved);
            if (stat) {
                if (stat.isFile() && path.basename(resolved).toLowerCase() === "config.json") {
                    configPath = resolved;
                    installDir = path.dirname(resolved);
                } else if (stat.isDirectory()) {
                    if (await statMaybe(path.join(resolved, "config.json"))) {
                        installDir = resolved;
                        configPath = path.join(resolved, "config.json");
                    } else {
                        workshopDir = resolved;
                    }
                }
            }
        }

        const fastLibs = await collectSteamLibraries(staticFallbacks);
        const scanLibs = async (libs: string[]) => {
            for (const lib of libs) {
                if (!installDir) {
                    const candidateWe = path.join(lib, "steamapps", "common", "wallpaper_engine");
                    const candidateCfg = path.join(candidateWe, "config.json");
                    if (await statMaybe(candidateCfg)) {
                        installDir = candidateWe;
                        configPath = candidateCfg;
                    }
                }
                if (!workshopDir) {
                    const candidateWs = path.join(lib, "steamapps", "workshop", "content", "431960");
                    if (await statMaybe(candidateWs)) {
                        workshopDir = candidateWs;
                    }
                }
            }
        };

        await scanLibs(fastLibs);
        if (!installDir || !workshopDir) {
            const reg = await querySteamPathFromRegistry();
            for (const directWe of reg.directWeDirs) {
                if (!installDir && (await statMaybe(path.join(directWe, "config.json")))?.isFile()) {
                    installDir = directWe;
                    configPath = path.join(directWe, "config.json");
                }
            }
            if (reg.steamRoots.length > 0) {
                await scanLibs(await collectSteamLibraries(reg.steamRoots));
            }
        }

        const managedWsDir = getPluginDataDir("workshop");
        const managedLocalDir = getPluginDataDir("local");
        const legacyEquicordDir = path.join(getConfigBaseDir(), "Equicord", "VideoWallpaper");

        const projectDirs: string[] = [];
        const addProjectDir = async (dirPath: string) => {
            if (!dirPath) return;
            const norm = path.resolve(dirPath);
            if (projectDirs.some(existing => existing.toLowerCase() === norm.toLowerCase())) return;
            if ((await statMaybe(norm))?.isDirectory()) projectDirs.push(norm);
        };

        if (workshopDir) await addProjectDir(workshopDir);
        await addProjectDir(managedWsDir);
        await addProjectDir(managedLocalDir);
        if (path.resolve(legacyEquicordDir, "workshop").toLowerCase() !== path.resolve(managedWsDir).toLowerCase()) {
            await addProjectDir(path.join(legacyEquicordDir, "workshop"));
            await addProjectDir(path.join(legacyEquicordDir, "local"));
        }
        if (installDir) {
            for (const sub of ["projects/myprojects", "projects/defaultprojects"]) {
                await addProjectDir(path.join(installDir, sub));
            }
        }
        const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
        await addProjectDir(path.join(localAppData, "Lively Wallpaper", "Library", "wallpapers"));
        await addProjectDir(path.join(localAppData, "Sucrose Wallpaper Engine", "wallpapers"));

        for (const extra of extraList) {
            const st = await statMaybe(extra);
            if (!st) continue;
            if (st.isDirectory()) {
                await addProjectDir(extra);
                customExtraProjectDirs.push(extra);
            } else if (st.isFile()) {
                customExtraProjectDirs.push(extra);
            }
        }

        if (!configPath && !workshopDir && projectDirs.length === 0 && customExtraProjectDirs.length === 0) {
            cachedDiscovery = { key: cacheKey, at: Date.now(), paths: null };
            return null;
        }

        const allowedRoots = [...projectDirs, ...customExtraProjectDirs.map(p => {
            const ext = path.extname(p);
            return ext ? path.dirname(p) : p;
        })];
        if (installDir) {
            allowedRoots.push(installDir);
            await adoptWeAssetsFromInstallDirAsync(installDir);
        }
        if (workshopDir) allowedRoots.push(workshopDir);
        registerAllowedRoots(allowedRoots);

        const result: DiscoveredPaths = { installDir, configPath, workshopDir, projectDirs, allowedRoots };
        cachedDiscovery = { key: cacheKey, at: Date.now(), paths: result };
        return result;
    })();

    discoveryInFlight.set(cacheKey, job);
    try {
        return await job;
    } finally {
        discoveryInFlight.delete(cacheKey);
    }
}

export function readWeConfig(configPath: string): ParsedWeConfig {
    const cacheKey = configPath.toLowerCase();
    let mtimeMs: number | undefined;
    try {
        const stat = fs.statSync(configPath);
        if (Number.isFinite(stat.mtimeMs)) mtimeMs = stat.mtimeMs;
        const cached = weConfigCache.get(cacheKey);
        if (mtimeMs !== undefined && cached && cached.mtimeMs === mtimeMs) {
            return cached.parsed;
        }
    } catch {
        // fallback to direct read
    }

    const raw = fs.readFileSync(configPath, "utf8");
    const cfg = JSON.parse(raw) as Record<string, any>;
    const envUser = process.env.USERNAME || process.env.USER || "";
    const userKey = (envUser && cfg[envUser]?.general ? envUser : null)
        || Object.keys(cfg).find(k => !k.startsWith("?") && cfg[k]?.general);

    if (!userKey) return { monitors: [], selected: {}, wproperties: {} };

    const selectedObj = cfg[userKey]?.general?.wallpaperconfig?.selectedwallpapers;
    const selected: Record<string, string> = {};
    if (selectedObj && typeof selectedObj === "object") {
        for (const [mon, entry] of Object.entries<any>(selectedObj)) {
            const f = entry?.file;
            if (typeof f === "string" && f.trim()) {
                selected[mon] = path.resolve(f.trim());
            }
        }
    }

    const wproperties: Record<string, Record<string, Record<string, any>>> = {};
    const rawProps = cfg[userKey]?.wproperties;
    if (rawProps && typeof rawProps === "object") {
        for (const [fileKey, byMon] of Object.entries<any>(rawProps)) {
            if (!byMon || typeof byMon !== "object") continue;
            let isDirectory = false;
            try { isDirectory = fs.statSync(fileKey).isDirectory(); } catch {}
            const normDir = path.resolve(isDirectory ? fileKey : path.dirname(fileKey)).toLowerCase();
            wproperties[normDir] = byMon;
        }
    }

    const parsed: ParsedWeConfig = { monitors: Object.keys(selected), selected, wproperties };
    if (mtimeMs !== undefined) setBoundedCache(weConfigCache, cacheKey, { mtimeMs, parsed }, 8);
    return parsed;
}

export async function readWeConfigAsync(configPath: string): Promise<ParsedWeConfig> {
    const cacheKey = configPath.toLowerCase();
    const stat = await statMaybe(configPath);
    const mtimeMs = stat?.mtimeMs ?? Number.NaN;
    const cached = weConfigCache.get(cacheKey);
    if (Number.isFinite(mtimeMs) && cached && cached.mtimeMs === mtimeMs) return cached.parsed;

    const raw = await fs.promises.readFile(configPath, "utf8");
    const cfg = JSON.parse(raw) as Record<string, any>;
    const envUser = process.env.USERNAME || process.env.USER || "";
    const userKey = (envUser && cfg[envUser]?.general ? envUser : null)
        || Object.keys(cfg).find(k => !k.startsWith("?") && cfg[k]?.general);

    if (!userKey) return { monitors: [], selected: {}, wproperties: {} };

    const selectedObj = cfg[userKey]?.general?.wallpaperconfig?.selectedwallpapers;
    const selected: Record<string, string> = {};
    if (selectedObj && typeof selectedObj === "object") {
        for (const [mon, entry] of Object.entries<any>(selectedObj)) {
            const file = entry?.file;
            if (typeof file === "string" && file.trim()) selected[mon] = path.resolve(file.trim());
        }
    }

    const wproperties: Record<string, Record<string, Record<string, any>>> = {};
    const rawProps = cfg[userKey]?.wproperties;
    if (rawProps && typeof rawProps === "object") {
        const entries = Object.entries<any>(rawProps).filter(([, byMon]) => byMon && typeof byMon === "object");
        const resolvedEntries = await Promise.all(entries.map(async ([fileKey, byMon]) => {
            const fileStat = await statMaybe(fileKey);
            const dir = fileStat?.isDirectory() ? fileKey : path.dirname(fileKey);
            return [path.resolve(dir).toLowerCase(), byMon] as const;
        }));
        for (const [normDir, byMon] of resolvedEntries) wproperties[normDir] = byMon;
    }

    const parsed: ParsedWeConfig = { monitors: Object.keys(selected), selected, wproperties };
    if (Number.isFinite(mtimeMs)) setBoundedCache(weConfigCache, cacheKey, { mtimeMs, parsed }, 8);
    return parsed;
}

function parseRgbFloatTripletToHex(val: unknown): string | undefined {
    if (typeof val !== "string") return undefined;
    const parts = val.trim().split(/\s+/).map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return undefined;
    const hex = parts
        .map(n => Math.max(0, Math.min(255, Math.round(n <= 1 ? n * 255 : n))).toString(16).padStart(2, "0"))
        .join("");
    return `#${hex}`;
}

function stripHtmlLabel(raw: unknown): string {
    if (typeof raw !== "string" || !raw) return "";
    return raw
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, "\"")
        .replace(/&#0?39;|&apos;/gi, "'")
        .replace(/\s+/g, " ")
        .trim();
}

function resolveWePropLabel(proj: Record<string, any>, rawText: unknown, key: string): string {
    if (key.toLowerCase() === "schemecolor" || rawText === "ui_browse_properties_scheme_color") {
        return "Scheme Color";
    }
    const loc = proj.general?.localization;
    let localized: unknown;
    if (loc && typeof loc === "object") {
        const byLang: Record<string, Record<string, unknown>> = {};
        for (const [lang, entries] of Object.entries<any>(loc)) {
            if (entries && typeof entries === "object") byLang[lang.toLowerCase()] = entries;
        }
        const preferred = byLang["en-us"] || byLang["en"] || Object.values(byLang)[0];
        if (preferred && typeof rawText === "string" && typeof preferred[rawText] === "string") {
            localized = preferred[rawText];
        } else if (preferred && typeof preferred[key] === "string") {
            localized = preferred[key];
        }
    }
    const clean = stripHtmlLabel(localized ?? rawText);
    return clean || key;
}

function extractImportedWeSettings(
    proj: Record<string, any>,
    wpropsForDir: Record<string, Record<string, any>> | undefined,
    monitor: string
): WallpaperEngineImportedSettings {
    const rawProperties: Record<string, boolean | number | string> = {};
    const setRaw = (key: string, val: unknown) => {
        if (typeof val === "boolean" || typeof val === "string" || (typeof val === "number" && Number.isFinite(val))) {
            rawProperties[key] = val;
        }
    };

    const projProps = proj.general?.properties;
    const monProps = (monitor && wpropsForDir?.[monitor])
        || wpropsForDir?.Monitor0
        || (wpropsForDir ? Object.values(wpropsForDir)[0] : undefined);

    const monOverrideByLower = new Map<string, boolean | number | string>();
    if (monProps && typeof monProps === "object") {
        for (const [k, v] of Object.entries(monProps)) {
            if (typeof v === "boolean" || typeof v === "string" || (typeof v === "number" && Number.isFinite(v))) {
                monOverrideByLower.set(k.toLowerCase(), v);
                setRaw(k, v);
            }
        }
    }

    const schema: WePropertyDescriptor[] = [];
    if (projProps && typeof projProps === "object") {
        const entries = Object.entries<any>(projProps).filter(([, def]) => def && typeof def === "object" && typeof def.type === "string");
        entries.sort((a, b) => {
            const oa = Number.isFinite(Number(a[1].order)) ? Number(a[1].order) : 0;
            const ob = Number.isFinite(Number(b[1].order)) ? Number(b[1].order) : 0;
            if (oa !== ob) return oa - ob;
            return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
        });

        for (const [key, def] of entries) {
            const propType = String(def.type).toLowerCase();
            let defaultVal: boolean | number | string | undefined;
            if (propType === "slider") {
                const n = Number(def.value);
                if (Number.isFinite(n)) defaultVal = n;
            } else if (propType === "bool") {
                if (typeof def.value === "boolean") defaultVal = def.value;
            } else if (typeof def.value === "boolean" || typeof def.value === "string" || (typeof def.value === "number" && Number.isFinite(def.value))) {
                defaultVal = def.value;
            }

            const monOv = monOverrideByLower.get(key.toLowerCase());
            const effectiveVal = monOv !== undefined ? monOv : defaultVal;
            if (effectiveVal !== undefined) setRaw(key, effectiveVal);

            if (def.editable === false) continue;

            if (propType === "text") {
                const rawStr = typeof def.text === "string" ? def.text : "";
                if (!rawStr || /<a\s|<img\s|https?:\/\//i.test(rawStr)) continue;
                const cleanLabel = resolveWePropLabel(proj, rawStr, key);
                if (!cleanLabel || cleanLabel === key) continue;
                const desc: WePropertyDescriptor = {
                    key,
                    type: "text",
                    label: cleanLabel,
                    value: "",
                    defaultValue: "",
                    order: Number.isFinite(Number(def.order)) ? Number(def.order) : 0
                };
                if (typeof def.condition === "string" && def.condition.trim()) desc.condition = def.condition.trim();
                schema.push(desc);
                continue;
            }

            const isTextInputLike = propType === "textinput" || propType === "file" || propType === "directory" || propType === "usershortcut";
            const normalizedType = isTextInputLike ? "textinput" : propType;
            if (normalizedType !== "bool" && normalizedType !== "slider" && normalizedType !== "combo" && normalizedType !== "color" && normalizedType !== "textinput") {
                continue;
            }
            if (effectiveVal === undefined && defaultVal === undefined) continue;

            const desc: WePropertyDescriptor = {
                key,
                type: normalizedType,
                label: resolveWePropLabel(proj, def.text, key),
                value: effectiveVal ?? defaultVal!,
                defaultValue: defaultVal ?? effectiveVal!,
                order: Number.isFinite(Number(def.order)) ? Number(def.order) : 0
            };
            if (typeof def.condition === "string" && def.condition.trim()) desc.condition = def.condition.trim();

            if (propType === "slider") {
                if (Number.isFinite(Number(def.min))) desc.min = Number(def.min);
                if (Number.isFinite(Number(def.max))) desc.max = Number(def.max);
                if (Number.isFinite(Number(def.step))) desc.step = Number(def.step);
                else desc.step = def.fraction ? 0.01 : 1;
                if (Number.isFinite(Number(def.precision))) desc.precision = Number(def.precision);
            } else if (propType === "combo" && Array.isArray(def.options)) {
                const opts: WePropertyOption[] = [];
                for (const opt of def.options) {
                    if (!opt || typeof opt !== "object" || !("value" in opt)) continue;
                    const ov = opt.value;
                    if (typeof ov !== "boolean" && typeof ov !== "string" && (typeof ov !== "number" || !Number.isFinite(ov))) continue;
                    const lbl = resolveWePropLabel(proj, opt.label ?? String(ov), String(ov));
                    const optEntry: WePropertyOption = { label: lbl, value: ov };
                    if (typeof opt.condition === "string" && opt.condition.trim()) optEntry.condition = opt.condition.trim();
                    opts.push(optEntry);
                }
                if (opts.length > 0) desc.options = opts;
            }

            schema.push(desc);
        }
    }

    const out: WallpaperEngineImportedSettings = {};
    if (Object.keys(rawProperties).length > 0) out.rawProperties = rawProperties;
    if (schema.length > 0) out.propertiesSchema = schema;

    const rawScheme = monOverrideByLower.get("schemecolor") ?? rawProperties.schemecolor ?? rawProperties.schemeColor;
    const schemeColor = parseRgbFloatTripletToHex(rawScheme);
    if (schemeColor) out.schemeColor = schemeColor;

    return out;
}

async function findPreviewFile(
    itemDir: string,
    explicitPreview: string | undefined,
    getStat: (filePath: string) => Promise<fs.Stats | null>
): Promise<string> {
    const candidates: string[] = [];
    if (explicitPreview) candidates.push(path.resolve(itemDir, explicitPreview));
    for (const fallback of ["preview.gif", "preview.webp", "preview.jpg", "preview.png", "preview.jpeg"]) {
        candidates.push(path.join(itemDir, fallback));
    }
    for (const c of candidates) {
        const ext = path.extname(c).toLowerCase();
        if (IMAGE_EXTS.has(ext) && (await getStat(c))?.isFile()) return c;
    }
    return "";
}

async function resolveWallpaperItem(
    port: number,
    entryOrDirPath: string,
    activeDirSet: Set<string>,
    wpropertiesMap: Record<string, Record<string, Record<string, any>>>,
    monitor: string,
    explicitId?: string
): Promise<WallpaperEngineItem | null> {
    if (!entryOrDirPath) return null;

    const statCache = new Map<string, Promise<fs.Stats | null>>();
    const getStat = (filePath: string): Promise<fs.Stats | null> => {
        const resolved = path.resolve(filePath);
        const key = resolved.toLowerCase();
        let pending = statCache.get(key);
        if (!pending) {
            pending = statMaybe(resolved);
            statCache.set(key, pending);
        }
        return pending;
    };

    let itemDir = entryOrDirPath;
    let directFile = "";
    const stat = await getStat(entryOrDirPath);
    if (!stat) return null;
    if (stat.isFile()) {
        itemDir = path.dirname(entryOrDirPath);
        directFile = entryOrDirPath;
    }

    const projectJsonPath = path.join(itemDir, "project.json");
    const pkgPathCheck = path.join(itemDir, "scene.pkg");
    const sceneJsonPathCheck = path.join(itemDir, "scene.json");
    const normItemDir = path.resolve(itemDir).toLowerCase();
    const [projectStat, pkgStat, looseSceneStat] = await Promise.all([
        getStat(projectJsonPath),
        getStat(pkgPathCheck),
        getStat(sceneJsonPathCheck)
    ]);
    const mtimeKey = (fileStat: fs.Stats | null) =>
        fileStat && Number.isFinite(fileStat.mtimeMs) ? String(fileStat.mtimeMs) : "missing";
    const cacheSig = !directFile ? `${port}:${mtimeKey(projectStat)}:${mtimeKey(pkgStat)}` : "";
    if (cacheSig) {
        const hit = weResolvedItemCache.get(normItemDir);
        if (hit && hit.sig === cacheSig) {
            const importedSettings = extractImportedWeSettings(hit.proj, wpropertiesMap[normItemDir], monitor);
            const webUrlRefreshed = hit.baseItem.weType === "web" && hit.baseItem.mediaPath
                ? buildWebEntryUrl(port, itemDir, path.relative(itemDir, hit.baseItem.mediaPath) || "index.html", importedSettings.rawProperties)
                : hit.baseItem.webUrl;
            registerAllowedRoots([itemDir]);
            return {
                ...hit.baseItem,
                isActive: activeDirSet.has(normItemDir),
                importedSettings,
                webUrl: webUrlRefreshed,
                streamUrl: hit.baseItem.mediaKind === "web" ? (webUrlRefreshed || hit.baseItem.sceneLiveUrl || "") : hit.baseItem.streamUrl
            };
        }
    }

    let proj: Record<string, any> = {};
    if (projectStat?.isFile() && Number.isFinite(projectStat.mtimeMs)) {
        try {
            const cachedProj = projectJsonCache.get(normItemDir);
            if (cachedProj && cachedProj.mtimeMs === projectStat.mtimeMs) {
                proj = cachedProj.proj;
            } else {
                proj = JSON.parse(await fs.promises.readFile(projectJsonPath, "utf8")) as Record<string, any>;
                setBoundedCache(projectJsonCache, normItemDir, { mtimeMs: projectStat.mtimeMs, proj }, 1024);
            }
        } catch {
            // fallback to folder metadata
        }
    }

    const id = explicitId || path.basename(itemDir);
    const projFileExt = typeof proj.file === "string" ? path.extname(proj.file).toLowerCase() : "";
    let dirFilesCache: string[] | null = null;
    const listItemFiles = async (): Promise<string[]> => {
        if (dirFilesCache) return dirFilesCache;
        try {
            dirFilesCache = await fs.promises.readdir(itemDir);
        } catch {
            dirFilesCache = [];
        }
        return dirFilesCache;
    };

    // Also support Lively Wallpaper metadata (LivelyInfo.json) if project.json is absent.
    if (!projectStat?.isFile()) {
        const livelyPath = path.join(itemDir, "LivelyInfo.json");
        if ((await getStat(livelyPath))?.isFile()) {
            try {
                const lively = JSON.parse(await fs.promises.readFile(livelyPath, "utf8")) as Record<string, any>;
                if (typeof lively.Title === "string" && !proj.title) proj.title = lively.Title;
                if (typeof lively.FileName === "string" && !proj.file) proj.file = lively.FileName;
                if (typeof lively.Thumbnail === "string" && !proj.preview) proj.preview = lively.Thumbnail;
            } catch {}
        }
    }

    let weType = String(proj.type || "").toLowerCase();
    if (!weType || weType === "unknown") {
        const directExt = path.extname(directFile).toLowerCase();
        if (VIDEO_EXTS.has(directExt) || VIDEO_EXTS.has(projFileExt)) {
            weType = "video";
        } else if (IMAGE_EXTS.has(directExt) || IMAGE_EXTS.has(projFileExt)) {
            weType = "image";
        } else if (projFileExt === ".html" || projFileExt === ".htm") {
            weType = "web";
        } else if (
            projFileExt === ".json"
            || projFileExt === ".pkg"
            || pkgStat?.isFile()
            || looseSceneStat?.isFile()
        ) {
            weType = "scene";
        } else {
            const entries = await listItemFiles();
            const firstVideo = entries.find(f => VIDEO_EXTS.has(path.extname(f).toLowerCase()));
            const firstHtml = entries.find(f => f.toLowerCase() === "index.html" || f.toLowerCase() === "main.html");
            const firstImage = entries.find(f => !f.toLowerCase().startsWith("preview.") && IMAGE_EXTS.has(path.extname(f).toLowerCase()));
            if (firstVideo) {
                weType = "video";
                if (!proj.file) proj.file = firstVideo;
            } else if (firstHtml) {
                weType = "web";
                if (!proj.file) proj.file = firstHtml;
            } else if (firstImage) {
                weType = "image";
                if (!proj.file) proj.file = firstImage;
            } else {
                weType = "unknown";
            }
        }
    }
    const title = String(proj.title || id).trim();
    const tags = Array.isArray(proj.tags)
        ? proj.tags.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0).map(x => x.trim())
        : undefined;
    const previewPath = await findPreviewFile(itemDir, typeof proj.preview === "string" ? proj.preview : undefined, getStat);
    const hasAnimatedPreview = checkAnimatedGif(previewPath);
    const importedSettings = extractImportedWeSettings(proj, wpropertiesMap[normItemDir], monitor);

    let videoPath = "";
    if (weType === "video") {
        const candidateFromProj = typeof proj.file === "string" ? path.resolve(itemDir, proj.file) : "";
        if (candidateFromProj && VIDEO_EXTS.has(path.extname(candidateFromProj).toLowerCase()) && (await getStat(candidateFromProj))?.isFile()) {
            videoPath = candidateFromProj;
        } else if (directFile && VIDEO_EXTS.has(path.extname(directFile).toLowerCase())) {
            videoPath = directFile;
        } else {
            for (const fname of await fs.promises.readdir(itemDir)) {
                if (VIDEO_EXTS.has(path.extname(fname).toLowerCase())) {
                    videoPath = path.join(itemDir, fname);
                    break;
                }
            }
        }
    }

    let webUrl: string | undefined;
    if (weType === "web") {
        const htmlRel = typeof proj.file === "string" && proj.file.toLowerCase().endsWith(".html")
            ? proj.file
            : "index.html";
        const htmlFull = path.resolve(itemDir, htmlRel);
        if ((await getStat(htmlFull))?.isFile()) {
            webUrl = buildWebEntryUrl(port, itemDir, htmlRel, importedSettings.rawProperties);
        }
    }

    let mediaKind: WallpaperEngineItem["mediaKind"] = "unsupported";
    let mediaPath = "";
    let fileSize = 0;

    const videoStat = videoPath ? await getStat(videoPath) : null;
    if (videoStat?.isFile()) {
        mediaKind = "video";
        mediaPath = videoPath;
        fileSize = videoStat.size;
    } else if (webUrl) {
        mediaKind = "web";
        mediaPath = path.resolve(itemDir, typeof proj.file === "string" ? proj.file : "index.html");
        fileSize = (await getStat(mediaPath))?.size || 0;
    }

    let slides: string[] | undefined;
    let slideUrls: string[] | undefined;
    let slideIntervalMs: number | null = null;
    if (weType === "image" || (weType === "unknown" && proj?.preset && typeof proj.preset === "object")) {
        const collected: string[] = [];
        const preset = proj?.preset && typeof proj.preset === "object" ? proj.preset as Record<string, any> : null;
        const customDir = typeof preset?.customdirectory === "string" ? preset.customdirectory.trim() : "";
        const singlePreset = typeof preset?.image === "string" ? preset.image.trim() : "";
        const rootBase = path.resolve(itemDir);

        const isInsideItem = (candidatePath: string): boolean => {
            const rel = path.relative(rootBase, candidatePath);
            return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
        };

        if (customDir) {
            const targetDir = path.resolve(itemDir, customDir);
            if ((targetDir === rootBase || isInsideItem(targetDir)) && (await getStat(targetDir))?.isDirectory()) {
                const walkSlides = async (cur: string, depth: number): Promise<void> => {
                    if (collected.length >= 500 || depth > 3) return;
                    let entries: fs.Dirent[];
                    try {
                        entries = await fs.promises.readdir(cur, { withFileTypes: true });
                    } catch {
                        return;
                    }
                    for (const ent of entries) {
                        if (collected.length >= 500) break;
                        if (ent.name.startsWith(".")) continue;
                        const full = path.join(cur, ent.name);
                        if (ent.isDirectory()) {
                            await walkSlides(full, depth + 1);
                        } else if (ent.isFile() && IMAGE_EXTS.has(path.extname(ent.name).toLowerCase())) {
                            collected.push(full);
                        }
                    }
                };
                await walkSlides(targetDir, 0);
                collected.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
            }
        } else {
            const candidate = singlePreset || (typeof proj.file === "string" ? proj.file.trim() : "") || directFile;
            if (candidate) {
                const abs = path.resolve(itemDir, candidate);
                if (isInsideItem(abs) && IMAGE_EXTS.has(path.extname(abs).toLowerCase()) && (await getStat(abs))?.isFile()) {
                    collected.push(abs);
                }
            }
        }

        if (collected.length > 0) {
            slides = collected;
            slideUrls = collected.map(p => buildStreamUrl(port, p));
            const switchTier = Number(preset?.imageswitchtimes);
            slideIntervalMs = SLIDE_SWITCH_MS[switchTier] || (collected.length > 1 ? 60_000 : null);
            if (mediaKind === "unsupported") {
                mediaKind = "image";
                mediaPath = collected[0];
                fileSize = (await getStat(collected[0]))?.size || 0;
                weType = "image";
            }
        }
    }

    const previewStat = previewPath ? await getStat(previewPath) : null;
    if (mediaKind === "unsupported" && previewStat?.isFile()) {
        mediaKind = "image";
        mediaPath = previewPath;
        fileSize = previewStat.size;
    }

    let sceneLiveUrl: string | undefined;
    let sceneFullKind: "video" | "image" | undefined;
    let sceneFullUrl: string | undefined;
    let sceneAudioUrl: string | undefined;
    let sceneResolution: string | undefined;
    let hasEmbeddedMp4 = false;

    if (weType === "scene") {
        const pkgPath = path.join(itemDir, "scene.pkg");
        const sceneJsonRel = typeof proj.file === "string" && proj.file.toLowerCase().endsWith(".json")
            ? proj.file
            : "scene.json";
        const sceneJsonPath = path.resolve(itemDir, sceneJsonRel);
        const hasPkg = Boolean(pkgStat?.isFile());
        const hasLooseScene = (await getStat(sceneJsonPath))?.isFile() || false;

        if (hasPkg || hasLooseScene) {
            registerAllowedRoots([itemDir]);
            sceneLiveUrl = buildSceneLiveUrl(port, itemDir);
            if (mediaKind === "unsupported") {
                mediaKind = "web";
                mediaPath = hasPkg ? pkgPath : sceneJsonPath;
                fileSize = (await getStat(mediaPath))?.size || 0;
            }
        }

        if (hasPkg) {
            const fullAsset = resolvePrimarySceneAsset(pkgPath);
            if (fullAsset) {
                registerAllowedRoots([itemDir]);
                sceneFullKind = fullAsset.mediaKind;
                hasEmbeddedMp4 = fullAsset.mediaKind === "video";
                sceneFullUrl = buildPkgStreamUrl(port, pkgPath, fullAsset);
                sceneResolution = `${fullAsset.width}x${fullAsset.height}`;
                if (mediaKind === "unsupported") {
                    mediaKind = fullAsset.mediaKind;
                    mediaPath = pkgPath;
                }
                if (fullAsset.byteLength > fileSize) fileSize = fullAsset.byteLength;
            }
            if (!hasEmbeddedMp4) {
                const audioAsset = resolvePrimarySceneAudio(pkgPath);
                if (audioAsset) {
                    registerAllowedRoots([itemDir]);
                    sceneAudioUrl = buildPkgAudioStreamUrl(port, pkgPath, audioAsset);
                }
            }
        }
    }

    if (mediaPath) {
        registerAllowedRoots([itemDir]);
    }

    const supportsAudio = Boolean(
        proj.general?.supportsaudioprocessing
        || (tags && tags.some(t => /audio\s*responsive/i.test(t)))
    );

    const builtItem: WallpaperEngineItem = {
        id,
        title,
        weType,
        mediaKind,
        mediaPath,
        streamUrl: mediaKind === "web"
            ? (webUrl || sceneLiveUrl || "")
            : mediaPath.endsWith(".pkg")
                ? (sceneFullUrl || "")
                : (mediaPath ? buildStreamUrl(port, mediaPath) : ""),
        previewPath,
        previewUrl: previewPath ? buildStreamUrl(port, previewPath) : "",
        hasAnimatedPreview,
        hasEmbeddedMp4,
        webUrl,
        sceneLiveUrl,
        sceneFullKind,
        sceneFullUrl,
        sceneAudioUrl,
        sceneResolution,
        slides,
        slideUrls,
        slideIntervalMs,
        fileSize,
        folderPath: itemDir,
        tags,
        supportsAudio,
        isActive: activeDirSet.has(normItemDir),
        importedSettings
    };
    if (cacheSig) {
        setBoundedCache(weResolvedItemCache, normItemDir, { sig: cacheSig, baseItem: builtItem, proj }, 1024);
    }
    return builtItem;
}

async function resolveActiveDirs(selected: Record<string, string>): Promise<Set<string>> {
    const dirs = await Promise.all(Object.values(selected).map(async filePath => {
        const stat = await statMaybe(filePath);
        return path.resolve(stat?.isDirectory() ? filePath : path.dirname(filePath)).toLowerCase();
    }));
    return new Set(dirs);
}

async function pickMonitorConfig(
    configPath: string | undefined,
    preferredMonitor?: string
): Promise<{ monitors: string[]; selected: Record<string, string>; wproperties: Record<string, Record<string, Record<string, any>>>; chosenMonitor: string; activeDirs: Set<string>; }> {
    let monitors: string[] = [];
    let selected: Record<string, string> = {};
    let wproperties: Record<string, Record<string, Record<string, any>>> = {};
    if (configPath && (await statMaybe(configPath))?.isFile()) {
        ({ monitors, selected, wproperties } = await readWeConfigAsync(configPath));
    }
    const chosenMonitor = preferredMonitor && preferredMonitor !== "auto" && selected[preferredMonitor]
        ? preferredMonitor
        : monitors[0] || "";
    const activeDirs = await resolveActiveDirs(selected);
    return { monitors, selected, wproperties, chosenMonitor, activeDirs };
}

export async function queryActiveWallpaperEngine(
    customPath?: string,
    preferredMonitor?: string,
    lastMtime?: number
): Promise<WallpaperEngineActiveResult> {
    try {
        const discovered = await discoverPaths(customPath);
        if (!discovered?.configPath || !(await statMaybe(discovered.configPath))?.isFile()) {
            return { ok: true, found: false, error: "Wallpaper Engine installation or config.json not found." };
        }

        const stat = await statMaybe(discovered.configPath);
        if (!stat || !Number.isFinite(stat.mtimeMs)) {
            return { ok: true, found: false, error: "Wallpaper Engine installation or config.json not found." };
        }
        if (typeof lastMtime === "number" && Number.isFinite(lastMtime) && lastMtime > 0 && stat.mtimeMs === lastMtime) {
            return {
                ok: true,
                found: true,
                unchanged: true,
                mtimeMs: stat.mtimeMs,
                configPath: discovered.configPath
            };
        }

        const port = await ensureStreamServer();
        const { monitors, selected, wproperties, chosenMonitor, activeDirs } = await pickMonitorConfig(discovered.configPath, preferredMonitor);
        const activeEntry = chosenMonitor ? selected[chosenMonitor] : "";
        const item = activeEntry
            ? await resolveWallpaperItem(port, activeEntry, activeDirs, wproperties, chosenMonitor)
            : null;

        return {
            ok: true,
            found: true,
            unchanged: false,
            mtimeMs: stat.mtimeMs,
            configPath: discovered.configPath,
            installDir: discovered.installDir,
            workshopDir: discovered.workshopDir,
            monitors,
            selectedMonitor: chosenMonitor,
            item
        };
    } catch (err) {
        return {
            ok: false,
            found: false,
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

async function buildLooseMediaItem(
    port: number,
    filePath: string,
    stat: fs.Stats,
    tagLabel: string
): Promise<WallpaperEngineItem | null> {
    const ext = path.extname(filePath).toLowerCase();
    const isVideo = VIDEO_EXTS.has(ext);
    const isImage = IMAGE_EXTS.has(ext);
    if (!isVideo && !isImage) return null;

    const resolved = path.resolve(filePath);
    const parentDir = path.dirname(resolved);
    registerAllowedRoots([parentDir]);
    const streamUrl = buildStreamUrl(port, resolved);
    const baseName = path.basename(resolved, ext);
    const weType = isVideo ? "video" : "image";
    const hasAnimatedPreview = !isVideo && (ext === ".gif" || ext === ".apng" || ext === ".webp")
        ? (ext === ".gif" ? checkAnimatedGif(resolved) : true)
        : false;

    return {
        id: `local:${resolved.toLowerCase()}`,
        title: baseName || path.basename(resolved),
        weType,
        mediaKind: weType,
        mediaPath: resolved,
        streamUrl,
        previewPath: isImage ? resolved : "",
        previewUrl: isImage ? streamUrl : "",
        hasAnimatedPreview,
        hasEmbeddedMp4: false,
        fileSize: stat.size || 0,
        folderPath: parentDir,
        tags: [tagLabel],
        supportsAudio: isVideo,
        isActive: false,
        importedSettings: {}
    };
}

async function crawlLooseMediaFromRoots(
    port: number,
    roots: string[],
    seenFiles: Set<string>,
    seenFolders: Set<string>,
    maxItems = 500
): Promise<WallpaperEngineItem[]> {
    const out: WallpaperEngineItem[] = [];
    const queue: Array<{ dir: string; depth: number; tag: string; }> = [];
    const visitedDirs = new Set<string>();

    for (const r of roots) {
        if (!r) continue;
        const st = await statMaybe(r);
        if (!st) continue;
        if (st.isFile()) {
            const normFile = path.resolve(r).toLowerCase();
            if (seenFiles.has(normFile)) continue;
            seenFiles.add(normFile);
            const item = await buildLooseMediaItem(port, r, st, "User Media");
            if (item) out.push(item);
        } else if (st.isDirectory()) {
            const normDir = path.resolve(r).toLowerCase();
            if (visitedDirs.has(normDir)) continue;
            visitedDirs.add(normDir);
            queue.push({ dir: path.resolve(r), depth: 0, tag: path.basename(r) || "User Media" });
        }
    }

    while (queue.length > 0 && out.length < maxItems) {
        const current = queue.shift()!;
        let entries: fs.Dirent[];
        try {
            entries = await fs.promises.readdir(current.dir, { withFileTypes: true });
        } catch {
            continue;
        }
        // Skip folders already handled as structured Wallpaper Engine projects.
        const normCurrent = current.dir.toLowerCase();
        if (current.depth > 0 && seenFolders.has(normCurrent)) continue;

        for (const ent of entries) {
            if (out.length >= maxItems) break;
            if (ent.name.startsWith(".")) continue;
            const full = path.join(current.dir, ent.name);
            if (ent.isDirectory()) {
                if (current.depth >= 4) continue;
                const lowerName = ent.name.toLowerCase();
                if (SKIP_CRAWL_DIRS.has(lowerName)) continue;
                const normSub = path.resolve(full).toLowerCase();
                if (visitedDirs.has(normSub) || seenFolders.has(normSub)) continue;
                visitedDirs.add(normSub);
                queue.push({ dir: full, depth: current.depth + 1, tag: current.tag });
                continue;
            }
            if (!ent.isFile()) continue;
            const ext = path.extname(ent.name).toLowerCase();
            if (!VIDEO_EXTS.has(ext) && !IMAGE_EXTS.has(ext)) continue;
            const lowerBase = ent.name.toLowerCase();
            if (lowerBase.startsWith("preview.") || lowerBase.startsWith("thumb.") || lowerBase.includes(".tmp")) continue;
            const st = await statMaybe(full);
            if (!st?.isFile()) continue;
            // Filter out tiny web icons/thumbnails (< 48 KB) except vector SVG / animated formats.
            if (IMAGE_EXTS.has(ext) && ext !== ".svg" && ext !== ".gif" && ext !== ".apng" && st.size < 49_152) continue;
            const normFile = path.resolve(full).toLowerCase();
            if (seenFiles.has(normFile)) continue;
            seenFiles.add(normFile);
            const looseItem = await buildLooseMediaItem(port, full, st, current.tag);
            if (looseItem) out.push(looseItem);
        }
    }
    return out;
}

export async function queryWallpaperEngineLibrary(
    customPath?: string,
    preferredMonitor?: string,
    scanOptions?: WeLibraryScanOptions
): Promise<WallpaperEngineLibraryResult> {
    try {
        const extraList = parseExtraScanPaths(scanOptions?.extraPaths);
        const crawlAll = Boolean(scanOptions?.crawlAllUserPaths);
        const discovered = await discoverPaths(customPath, extraList);
        const standardUserDirs = crawlAll ? getStandardUserMediaDirs() : [];

        if (!discovered && !crawlAll && extraList.length === 0) {
            return { ok: true, found: false, items: [], error: "Wallpaper Engine or media folders not found." };
        }

        const port = await ensureStreamServer();
        const { monitors, wproperties, chosenMonitor, activeDirs } = await pickMonitorConfig(discovered?.configPath, preferredMonitor);

        const seenFolders = new Set<string>();
        const seenFiles = new Set<string>();
        const candidateFolders: Array<{ folder: string; id: string; }> = [];
        const directMediaRoots: string[] = [];

        const rootList = [...(discovered?.projectDirs || [])];
        for (const extra of extraList) {
            if (!rootList.some(r => r.toLowerCase() === extra.toLowerCase())) rootList.push(extra);
        }

        for (const root of rootList) {
            const rootStat = await statMaybe(root);
            if (!rootStat) continue;
            if (rootStat.isFile()) {
                directMediaRoots.push(root);
                continue;
            }
            if (!rootStat.isDirectory()) continue;
            let entries: fs.Dirent[];
            try {
                entries = await fs.promises.readdir(root, { withFileTypes: true });
            } catch {
                continue;
            }
            for (const entry of entries) {
                const entryPath = path.join(root, entry.name);
                if (entry.isDirectory()) {
                    const key = path.resolve(entryPath).toLowerCase();
                    if (seenFolders.has(key)) continue;
                    seenFolders.add(key);
                    candidateFolders.push({ folder: entryPath, id: entry.name });
                } else if (entry.isFile()) {
                    const ext = path.extname(entry.name).toLowerCase();
                    if (VIDEO_EXTS.has(ext) || IMAGE_EXTS.has(ext)) {
                        directMediaRoots.push(entryPath);
                    }
                }
            }
        }

        const items: WallpaperEngineItem[] = [];
        let nextCandidate = 0;
        const workerCount = Math.min(16, candidateFolders.length);
        await Promise.all(Array.from({ length: workerCount }, async () => {
            while (nextCandidate < candidateFolders.length) {
                const candidate = candidateFolders[nextCandidate++];
                const item = await resolveWallpaperItem(port, candidate.folder, activeDirs, wproperties, chosenMonitor, candidate.id);
                if (item && item.mediaKind !== "unsupported") {
                    items.push(item);
                    if (item.mediaPath) seenFiles.add(path.resolve(item.mediaPath).toLowerCase());
                }
            }
        }));

        const crawlRoots = crawlAll
            ? [...extraList, ...standardUserDirs]
            : [...extraList, ...directMediaRoots];
        if (crawlRoots.length > 0) {
            const crawled = await crawlLooseMediaFromRoots(port, crawlRoots, seenFiles, seenFolders, crawlAll ? 500 : 250);
            items.push(...crawled);
        }

        items.sort((a, b) => {
            if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
            const rank = (item: WallpaperEngineItem) => {
                if (item.weType === "video" || item.hasEmbeddedMp4) return 4;
                if (item.mediaKind === "web") return 3;
                if (item.hasAnimatedPreview) return 2;
                return 1;
            };
            const diff = rank(b) - rank(a);
            if (diff !== 0) return diff;
            return a.title.localeCompare(b.title);
        });

        return {
            ok: true,
            found: Boolean(discovered || items.length > 0),
            configPath: discovered?.configPath,
            installDir: discovered?.installDir,
            workshopDir: discovered?.workshopDir,
            monitors,
            selectedMonitor: chosenMonitor,
            items
        };
    } catch (err) {
        return {
            ok: false,
            found: false,
            items: [],
            error: err instanceof Error ? err.message : String(err)
        };
    }
}

export function invalidateDiscoveryCache(): void {
    cachedDiscovery = null;
    weResolvedItemCache.clear();
    projectJsonCache.clear();
}

export function registerExternalRoot(dirPath: string): void {
    registerAllowedRoots([dirPath]);
}

export async function resolveWeMediaByPath(
    filePath: string,
    customPath?: string,
    preferredMonitor?: string
): Promise<{ ok: boolean; item?: WallpaperEngineItem | null; streamUrl?: string; error?: string; }> {
    try {
        const discovered = await discoverPaths(customPath);
        const stat = filePath ? await statMaybe(filePath) : null;
        if (!stat) {
            return { ok: false, error: "Synced Wallpaper Engine folder/file no longer exists on disk." };
        }
        const port = await ensureStreamServer();
        if (stat.isDirectory()) {
            const { wproperties, chosenMonitor, activeDirs } = await pickMonitorConfig(discovered?.configPath, preferredMonitor);
            const item = await resolveWallpaperItem(port, filePath, activeDirs, wproperties, chosenMonitor);
            return { ok: Boolean(item), item, streamUrl: item?.sceneFullUrl || item?.streamUrl };
        }

        registerAllowedRoots([path.dirname(filePath)]);
        const ext = path.extname(filePath).toLowerCase();
        if (!stat.isFile() || (!VIDEO_EXTS.has(ext) && !IMAGE_EXTS.has(ext))) {
            return { ok: false, error: "File is not an allowed Wallpaper Engine video or image asset." };
        }
        return { ok: true, streamUrl: buildStreamUrl(port, path.resolve(filePath)) };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}

async function resolveAllowedWeFolder(folderPath: string, customPath?: string, extraPaths?: string[]) {
    if (!folderPath || !await statMaybe(folderPath)) {
        return { ok: false as const, error: "Wallpaper folder not found." };
    }
    const resolved = path.resolve(folderPath);
    const discovered = await discoverPaths(customPath, extraPaths);
    const allowed = [
        ...(discovered?.allowedRoots || []),
        ...getStandardUserMediaDirs(),
        ...parseExtraScanPaths(extraPaths)
    ];
    const isAllowed = allowed.some(root => {
        const nr = path.resolve(root);
        const rel = path.relative(nr, resolved);
        return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    });
    if (!isAllowed) {
        return { ok: false as const, error: "Path outside discovered Wallpaper Engine or user media directories." };
    }
    return { ok: true as const, resolved, discovered };
}

export async function getScanPathsReport(customPath?: string, extraPaths?: string[]): Promise<{
    installDir: string;
    configPath: string;
    workshopDir: string;
    projectDirs: string[];
    standardUserDirs: string[];
}> {
    const discovered = await discoverPaths(customPath, extraPaths);
    const candidates = getStandardUserMediaDirs();
    const existingStd: string[] = [];
    for (const dir of candidates) {
        if ((await statMaybe(dir))?.isDirectory()) existingStd.push(dir);
    }
    return {
        installDir: discovered?.installDir || "",
        configPath: discovered?.configPath || "",
        workshopDir: discovered?.workshopDir || "",
        projectDirs: discovered?.projectDirs || [],
        standardUserDirs: existingStd
    };
}

export async function applyToDesktopWallpaperEngine(folderPath: string, customPath?: string): Promise<{ ok: boolean; error?: string; }> {
    try {
        const check = await resolveAllowedWeFolder(folderPath, customPath);
        if (!check.ok) return { ok: false, error: check.error };
        const { resolved, discovered } = check;
        if (!discovered?.installDir) {
            return {
                ok: false,
                error: process.platform === "win32"
                    ? "Wallpaper Engine install folder not found."
                    : "Launching native Wallpaper Engine desktop app is Windows-only; apply directly inside Liquid Glass+."
            };
        }

        const exe64 = path.join(discovered.installDir, "wallpaper64.exe");
        const exe32 = path.join(discovered.installDir, "wallpaper32.exe");
        const exePath = (await statMaybe(exe64))?.isFile()
            ? exe64
            : (await statMaybe(exe32))?.isFile() ? exe32 : "";
        if (!exePath) {
            return { ok: false, error: "wallpaper64.exe / wallpaper32.exe not found." };
        }

        const projectJson = path.join(resolved, "project.json");
        let targetFile = (await statMaybe(projectJson))?.isFile() ? projectJson : "";
        if (!targetFile) {
            for (const f of await fs.promises.readdir(resolved)) {
                const ext = path.extname(f).toLowerCase();
                if (VIDEO_EXTS.has(ext) || IMAGE_EXTS.has(ext) || f.toLowerCase() === "index.html") {
                    targetFile = path.join(resolved, f);
                    break;
                }
            }
        }
        if (!targetFile) {
            return { ok: false, error: "No launchable project.json or media file in folder." };
        }

        await execFileAsync(exePath, ["-control", "openWallpaper", "-file", targetFile], {
            windowsHide: true,
            timeout: 8000
        });
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}

export async function openWeItemFolder(folderPath: string, customPath?: string): Promise<{ ok: boolean; error?: string; }> {
    try {
        const check = await resolveAllowedWeFolder(folderPath, customPath);
        if (!check.ok) return { ok: false, error: check.error };
        const { shell } = await import("electron");
        const errMsg = await shell.openPath(check.resolved);
        return errMsg ? { ok: false, error: errMsg } : { ok: true };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}
