/*
 * Equicord/Vencord UserPlugin: VideoWallpaper (Custom Liquid Glass+ Discord Splash)
 * Safely patches Discord desktop `_app.asar` / `app.asar` splash assets with SHA-256
 * ASAR integrity recomputation and `.lg-backup` 1-click rollback, plus Vesktop/Equibop.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
    findDiscordInstallDirs,
    getConfigBaseDir,
    getPluginDataDir,
    getResourcesDirFromInstall
} from "./clientPaths";
import type { SplashApplyResult, SplashStatusResult, SplashThemeId } from "./nativeTypes";

const LG_SPLASH_MARKER = "<!-- LG-PLUS-SPLASH-V1";
const BACKUP_SUFFIX = ".lg-backup";
const ASAR_BLOCK_SIZE = 4 * 1024 * 1024;

interface SplashThemeTokens {
    bg: string;
    orbA: string;
    orbB: string;
    accent: string;
    accentSoft: string;
    text: string;
    muted: string;
    track: string;
}

const SPLASH_THEMES: Record<SplashThemeId, SplashThemeTokens> = {
    "obsidian-prism": {
        bg: "radial-gradient(125% 120% at 15% 10%, #1c2238 0%, #0b0d14 54%, #07080d 100%)",
        orbA: "rgba(92, 164, 255, 0.36)",
        orbB: "rgba(176, 114, 255, 0.30)",
        accent: "#6cb8ff",
        accentSoft: "rgba(108, 184, 255, 0.22)",
        text: "#f3f6ff",
        muted: "rgba(218, 228, 248, 0.68)",
        track: "rgba(255, 255, 255, 0.11)"
    },
    "liquid-aurora": {
        bg: "radial-gradient(130% 130% at 85% 15%, #123640 0%, #09131d 55%, #060a10 100%)",
        orbA: "rgba(56, 232, 198, 0.35)",
        orbB: "rgba(76, 141, 246, 0.32)",
        accent: "#4be6c8",
        accentSoft: "rgba(75, 230, 200, 0.22)",
        text: "#effdf9",
        muted: "rgba(205, 240, 232, 0.70)",
        track: "rgba(255, 255, 255, 0.12)"
    },
    "crimson-prism": {
        bg: "radial-gradient(125% 120% at 20% 15%, #341326 0%, #120912 56%, #08060a 100%)",
        orbA: "rgba(244, 96, 134, 0.38)",
        orbB: "rgba(242, 184, 75, 0.25)",
        accent: "#ff7297",
        accentSoft: "rgba(255, 114, 151, 0.22)",
        text: "#fff2f6",
        muted: "rgba(248, 210, 222, 0.70)",
        track: "rgba(255, 255, 255, 0.11)"
    },
    "minimal-glass": {
        bg: "radial-gradient(120% 120% at 50% 0%, #1d2026 0%, #0e1014 60%, #090a0d 100%)",
        orbA: "rgba(255, 255, 255, 0.16)",
        orbB: "rgba(180, 196, 220, 0.12)",
        accent: "#e2e8f4",
        accentSoft: "rgba(226, 232, 244, 0.18)",
        text: "#f8fafc",
        muted: "rgba(226, 232, 240, 0.64)",
        track: "rgba(255, 255, 255, 0.10)"
    }
};

function sanitizeSplashText(input: string, fallback: string, maxLen = 40): string {
    const clean = String(input || "")
        .replace(/[<>&"'`\r\n\0]/g, " ")
        .replace(/[^\x20-\x7e]/g, "")
        .trim()
        .slice(0, maxLen);
    return clean || fallback;
}

function getSplashPrefsPath(): string {
    return path.join(getPluginDataDir(), "splash-config.json");
}

function readSplashPrefs(): { themeId: SplashThemeId; customTitle: string; customSubtitle: string; } {
    const fallback = {
        themeId: "obsidian-prism" as SplashThemeId,
        customTitle: "Discord",
        customSubtitle: "Liquid Glass+ Edition"
    };
    try {
        const raw = fs.readFileSync(getSplashPrefsPath(), "utf8");
        const parsed = JSON.parse(raw);
        const themeId = (parsed?.themeId in SPLASH_THEMES ? parsed.themeId : "obsidian-prism") as SplashThemeId;
        return {
            themeId,
            customTitle: sanitizeSplashText(parsed?.customTitle, "Discord", 32),
            customSubtitle: sanitizeSplashText(parsed?.customSubtitle, "Liquid Glass+ Edition", 48)
        };
    } catch {
        return fallback;
    }
}

function writeSplashPrefs(prefs: { themeId: SplashThemeId; customTitle: string; customSubtitle: string; }): void {
    const p = getSplashPrefsPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(prefs, null, 2), "utf8");
}

function buildSplashHtml(themeId: SplashThemeId, title: string, subtitle: string): string {
    const safeTitle = sanitizeSplashText(title, "Discord", 32);
    const safeSub = sanitizeSplashText(subtitle, "Liquid Glass+ Edition", 48);
    return `<!DOCTYPE html>
${LG_SPLASH_MARKER}:${themeId} -->
<html>
<head>
  <meta charset="utf-8" />
  <title>Discord Updater</title>
  <link rel="stylesheet" href="index.css" />
</head>
<body class="lg-splash-body" data-lg-theme="${themeId}">
  <div class="lg-backdrop" aria-hidden="true">
    <div class="lg-orb lg-orb-a"></div>
    <div class="lg-orb lg-orb-b"></div>
    <div class="lg-prism-shell">
      <div class="lg-brand-pill">
        <span class="lg-prism-gem"></span>
        <span class="lg-brand-title">${safeTitle}</span>
      </div>
      <div class="lg-brand-sub">${safeSub}</div>
    </div>
  </div>
  <div id="splash-mount"></div>
</body>
</html>
`;
}

function buildSplashCss(themeId: SplashThemeId): string {
    const tk = SPLASH_THEMES[themeId] || SPLASH_THEMES["obsidian-prism"];
    return `/* Liquid Glass+ Custom Splash (${themeId}) */
:root {
  --lg-bg: ${tk.bg};
  --lg-orb-a: ${tk.orbA};
  --lg-orb-b: ${tk.orbB};
  --lg-accent: ${tk.accent};
  --lg-accent-soft: ${tk.accentSoft};
  --lg-text: ${tk.text};
  --lg-muted: ${tk.muted};
  --lg-track: ${tk.track};
  --primary-font: 'gg sans', 'Inter', 'Segoe UI', system-ui, sans-serif;
}

* {
  box-sizing: border-box;
  user-select: none;
  cursor: default;
}

html, body {
  -webkit-app-region: drag;
  margin: 0;
  padding: 0;
  width: 300px;
  height: 300px;
  overflow: hidden;
  background: var(--lg-bg);
  color: var(--lg-text);
  font-family: var(--primary-font);
}

.lg-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding-top: 28px;
}

.lg-orb {
  position: absolute;
  border-radius: 999px;
  filter: blur(30px);
  opacity: 0.92;
  will-change: transform;
}

.lg-orb-a {
  width: 175px;
  height: 175px;
  top: -38px;
  left: -24px;
  background: var(--lg-orb-a);
  animation: lgFloatA 6s ease-in-out infinite alternate;
}

.lg-orb-b {
  width: 165px;
  height: 165px;
  bottom: -42px;
  right: -28px;
  background: var(--lg-orb-b);
  animation: lgFloatB 7s ease-in-out infinite alternate;
}

.lg-prism-shell {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 10px 16px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(18px) saturate(140%);
}

.lg-brand-pill {
  display: flex;
  align-items: center;
  gap: 8px;
}

.lg-prism-gem {
  width: 11px;
  height: 11px;
  border-radius: 4px;
  transform: rotate(45deg);
  background: linear-gradient(135deg, var(--lg-accent), #ffffff);
  box-shadow: 0 0 12px var(--lg-accent);
}

.lg-brand-title {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--lg-text);
}

.lg-brand-sub {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--lg-muted);
}

#splash-mount {
  position: relative;
  z-index: 10;
  width: 100%;
  height: 100%;
}

#splash {
  -webkit-app-region: drag;
  background: transparent !important;
  position: absolute;
  inset: 0;
  display: flex;
  justify-content: center;
  align-items: flex-end;
  padding-bottom: 30px;
  z-index: 3000;
}

.splash-inner {
  text-align: center;
  width: 244px;
  padding: 14px 16px 16px;
  border-radius: 18px;
  background: rgba(14, 17, 25, 0.56);
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(22px) saturate(150%);
}

.splash-inner img,
.splash-inner video {
  width: 68px !important;
  height: 68px !important;
  object-fit: contain;
  border-radius: 16px;
  filter: drop-shadow(0 6px 16px var(--lg-accent-soft));
  margin-bottom: 6px;
}

.splash-inner .splash-text {
  position: static;
  top: 0;
}

.splash-inner .splash-text > span {
  color: var(--lg-muted);
  font-size: 11px;
  font-weight: 600;
  display: block;
}

.splash-inner .splash-text > span.splash-status {
  color: var(--lg-text);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.progress {
  display: flex;
  justify-content: center;
  margin-top: 10px;
}

.progress .progress-bar {
  height: 6px;
  border-radius: 999px;
  width: 196px;
  background-color: var(--lg-track);
  position: relative;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.progress .progress-bar .complete {
  position: relative;
  border-radius: 999px;
  height: 100%;
  background: linear-gradient(90deg, var(--lg-accent), #ffffff);
  box-shadow: 0 0 10px var(--lg-accent-soft);
  transition: width 180ms ease-out;
}

.progress .progress-bar .complete.buffered {
  position: absolute;
  top: 0;
  left: 0;
  opacity: 0.35;
  box-shadow: none;
}

.progress-placeholder {
  margin-top: 10px;
  height: 6px;
}

.build-override-clear-button {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 999px;
  color: var(--lg-accent);
  cursor: pointer;
  margin-top: 8px;
  padding: 2px 8px;
  font-size: 10px;
  -webkit-app-region: no-drag;
}

@keyframes lgFloatA {
  0% { transform: translate3d(0, 0, 0) scale(1); }
  100% { transform: translate3d(18px, 14px, 0) scale(1.1); }
}

@keyframes lgFloatB {
  0% { transform: translate3d(0, 0, 0) scale(1); }
  100% { transform: translate3d(-18px, -12px, 0) scale(1.08); }
}
`;
}

interface AsarFileNode {
    size?: number;
    offset?: string;
    unpacked?: boolean;
    executable?: boolean;
    integrity?: {
        algorithm: "SHA256";
        hash: string;
        blockSize: number;
        blocks: string[];
    };
    files?: Record<string, AsarFileNode>;
}

function parseAsarArchive(buf: Buffer): { header: AsarFileNode; dataBaseOffset: number; } {
    if (buf.length < 16) throw new Error("ASAR file is too small.");
    const pickleLen = buf.readUInt32LE(4);
    const jsonLen = buf.readUInt32LE(12);
    const dataBaseOffset = 8 + pickleLen;
    if (16 + jsonLen > dataBaseOffset || dataBaseOffset > buf.length) {
        throw new Error("ASAR pickle header is invalid.");
    }
    const header = JSON.parse(buf.subarray(16, 16 + jsonLen).toString("utf8")) as AsarFileNode;
    return { header, dataBaseOffset };
}

function computeAsarIntegrity(payload: Buffer) {
    const blocks: string[] = [];
    for (let i = 0; i < payload.length; i += ASAR_BLOCK_SIZE) {
        const end = Math.min(payload.length, i + ASAR_BLOCK_SIZE);
        blocks.push(crypto.createHash("sha256").update(payload.subarray(i, end)).digest("hex"));
    }
    if (blocks.length === 0) {
        blocks.push(crypto.createHash("sha256").update(Buffer.alloc(0)).digest("hex"));
    }
    return {
        algorithm: "SHA256" as const,
        hash: crypto.createHash("sha256").update(payload).digest("hex"),
        blockSize: ASAR_BLOCK_SIZE,
        blocks
    };
}

function repackAsarWithReplacements(
    origBuf: Buffer,
    replacements: Map<string, Buffer>
): Buffer {
    const { header, dataBaseOffset } = parseAsarArchive(origBuf);
    const dataChunks: Buffer[] = [];
    let currentOffset = 0;

    function visitNode(node: AsarFileNode, relParts: string[]): AsarFileNode {
        if (node.files) {
            const nextFiles: Record<string, AsarFileNode> = {};
            for (const key of Object.keys(node.files)) {
                nextFiles[key] = visitNode(node.files[key], [...relParts, key]);
            }
            return { files: nextFiles };
        }
        if (node.unpacked) {
            return { ...node };
        }
        const relKey = relParts.join("/");
        const replacement = replacements.get(relKey);
        let payload: Buffer;
        if (replacement) {
            payload = replacement;
        } else {
            const oldOffset = Number.parseInt(String(node.offset || "0"), 10);
            const oldSize = Number(node.size || 0);
            const start = dataBaseOffset + oldOffset;
            const end = start + oldSize;
            if (start < dataBaseOffset || end > origBuf.length) {
                throw new Error(`ASAR entry out of bounds: ${relKey}`);
            }
            payload = origBuf.subarray(start, end);
        }

        const outNode: AsarFileNode = {
            size: payload.length,
            offset: String(currentOffset),
            integrity: computeAsarIntegrity(payload)
        };
        if (node.executable) outNode.executable = true;
        dataChunks.push(payload);
        currentOffset += payload.length;
        return outNode;
    }

    const nextHeader = visitNode(header, []);
    const jsonBuf = Buffer.from(JSON.stringify(nextHeader), "utf8");
    const alignedJsonLen = (jsonBuf.length + 3) & ~3;
    const padBytes = alignedJsonLen - jsonBuf.length;
    const headerBlock = Buffer.alloc(16 + alignedJsonLen);
    headerBlock.writeUInt32LE(4, 0);
    headerBlock.writeUInt32LE(alignedJsonLen + 8, 4);
    headerBlock.writeUInt32LE(alignedJsonLen + 4, 8);
    headerBlock.writeUInt32LE(jsonBuf.length, 12);
    jsonBuf.copy(headerBlock, 16);
    if (padBytes > 0) headerBlock.fill(0, 16 + jsonBuf.length);

    return Buffer.concat([headerBlock, ...dataChunks]);
}

function findTargetAsars(): string[] {
    const targets: string[] = [];
    for (const installDir of findDiscordInstallDirs()) {
        const resDir = getResourcesDirFromInstall(installDir);
        const origAsar = path.join(resDir, "_app.asar");
        const vanillaAsar = path.join(resDir, "app.asar");
        for (const candidate of [origAsar, vanillaAsar]) {
            try {
                if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) continue;
                const { header } = parseAsarArchive(fs.readFileSync(candidate));
                if (header.files?.splash?.files?.["index.html"] && header.files?.splash?.files?.["index.css"]) {
                    targets.push(candidate);
                    break;
                }
            } catch {
                // Skip non-splash injector app.asar or unreadable archive
            }
        }
    }
    return targets;
}

function readAsarEntryText(asarPath: string, parts: string[]): string {
    const buf = fs.readFileSync(asarPath);
    const { header, dataBaseOffset } = parseAsarArchive(buf);
    let node: AsarFileNode | undefined = header;
    for (const part of parts) {
        node = node?.files?.[part];
    }
    if (!node || typeof node.size !== "number") return "";
    const start = dataBaseOffset + Number.parseInt(String(node.offset || "0"), 10);
    return buf.subarray(start, start + node.size).toString("utf8");
}

function findVesktopConfigs(): string[] {
    const base = getConfigBaseDir();
    const out: string[] = [];
    for (const name of ["vesktop", "Vesktop", "Equibop"]) {
        const cfg = path.join(base, name, "settings.json");
        if (fs.existsSync(cfg)) out.push(cfg);
    }
    return out;
}

export async function getCustomSplashStatus(): Promise<SplashStatusResult> {
    const prefs = readSplashPrefs();
    const targets: SplashStatusResult["targets"] = [];
    let hasBackup = false;
    let patchedCount = 0;

    for (const asarPath of findTargetAsars()) {
        let patched = false;
        try {
            const html = readAsarEntryText(asarPath, ["splash", "index.html"]);
            patched = html.includes(LG_SPLASH_MARKER);
        } catch {
            patched = false;
        }
        const bkp = fs.existsSync(asarPath + BACKUP_SUFFIX);
        if (bkp) hasBackup = true;
        if (patched) patchedCount += 1;
        targets.push({ kind: "asar", path: asarPath, patched, hasBackup: bkp });
    }

    for (const cfgPath of findVesktopConfigs()) {
        let patched = false;
        try {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
            patched = Boolean(parsed?.splashTheming && parsed?.lgCustomSplash);
        } catch {
            patched = false;
        }
        if (patched) patchedCount += 1;
        targets.push({ kind: "vesktop", path: cfgPath, patched, hasBackup: false });
    }

    return {
        ok: true,
        supported: targets.length > 0,
        platform: process.platform,
        patchedCount,
        targetCount: targets.length,
        hasBackup,
        activeTheme: prefs.themeId,
        customTitle: prefs.customTitle,
        customSubtitle: prefs.customSubtitle,
        targets
    };
}

export async function applyCustomSplash(
    themeId: SplashThemeId = "obsidian-prism",
    customTitle = "Discord",
    customSubtitle = "Liquid Glass+ Edition"
): Promise<SplashApplyResult> {
    const validTheme: SplashThemeId = themeId in SPLASH_THEMES ? themeId : "obsidian-prism";
    const safeTitle = sanitizeSplashText(customTitle, "Discord", 32);
    const safeSub = sanitizeSplashText(customSubtitle, "Liquid Glass+ Edition", 48);
    writeSplashPrefs({ themeId: validTheme, customTitle: safeTitle, customSubtitle: safeSub });

    const htmlBuf = Buffer.from(buildSplashHtml(validTheme, safeTitle, safeSub), "utf8");
    const cssBuf = Buffer.from(buildSplashCss(validTheme), "utf8");
    let patchedCount = 0;
    const errors: string[] = [];

    for (const asarPath of findTargetAsars()) {
        try {
            const backupPath = asarPath + BACKUP_SUFFIX;
            const origSource = fs.existsSync(backupPath) ? fs.readFileSync(backupPath) : fs.readFileSync(asarPath);
            if (!fs.existsSync(backupPath)) {
                fs.writeFileSync(backupPath, origSource);
            }
            const nextBuf = repackAsarWithReplacements(origSource, new Map<string, Buffer>([
                ["splash/index.html", htmlBuf],
                ["splash/index.css", cssBuf]
            ]));
            const tmpPath = `${asarPath}.lg-tmp`;
            fs.writeFileSync(tmpPath, nextBuf);
            fs.renameSync(tmpPath, asarPath);
            patchedCount += 1;
        } catch (err) {
            errors.push(`${path.basename(asarPath)}: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    const tk = SPLASH_THEMES[validTheme];
    for (const cfgPath of findVesktopConfigs()) {
        try {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
            parsed.splashTheming = true;
            parsed.splashBackground = "#0b0d14";
            parsed.splashColor = tk.accent;
            parsed.lgCustomSplash = validTheme;
            fs.writeFileSync(cfgPath, JSON.stringify(parsed, null, 2), "utf8");
            patchedCount += 1;
        } catch (err) {
            errors.push(`${path.basename(cfgPath)}: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    if (patchedCount === 0) {
        return {
            ok: false,
            error: errors[0] || "No patchable Discord or Vesktop splash target was found (Linux system packages may require user-owned install or sudo)."
        };
    }

    return {
        ok: true,
        themeId: validTheme,
        patchedCount,
        message: `Applied Liquid Glass+ "${validTheme}" splash to ${patchedCount} client target(s). Changes appear on next launch.`
    };
}

export async function restoreCustomSplash(): Promise<SplashApplyResult> {
    let restored = 0;
    const errors: string[] = [];

    for (const asarPath of findTargetAsars()) {
        const backupPath = asarPath + BACKUP_SUFFIX;
        if (!fs.existsSync(backupPath)) continue;
        try {
            const bkp = fs.readFileSync(backupPath);
            const tmpPath = `${asarPath}.lg-tmp`;
            fs.writeFileSync(tmpPath, bkp);
            fs.renameSync(tmpPath, asarPath);
            restored += 1;
        } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err));
        }
    }

    for (const cfgPath of findVesktopConfigs()) {
        try {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
            if (parsed?.lgCustomSplash) {
                delete parsed.lgCustomSplash;
                delete parsed.splashBackground;
                delete parsed.splashColor;
                fs.writeFileSync(cfgPath, JSON.stringify(parsed, null, 2), "utf8");
                restored += 1;
            }
        } catch {
            // ignore
        }
    }

    if (restored === 0 && errors.length > 0) {
        return { ok: false, error: errors[0] };
    }
    return {
        ok: true,
        patchedCount: restored,
        message: restored > 0
            ? `Restored original Discord splash on ${restored} target(s).`
            : "No custom splash backup found; already stock."
    };
}
