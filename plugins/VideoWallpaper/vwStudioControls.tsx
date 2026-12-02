/*
 * Equicord UserPlugin: VideoWallpaper (Inline Settings & Optics Studio Controls)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { React } from "@webpack/common";
import type {
    ClientRuntimeInfo,
    DepotQrState,
    SplashStatusResult,
    SplashThemeId,
    SteamCmdStatusResult,
    SteamWorkshopItem,
    SteamWorkshopSort,
    UpdateReleaseEntry
} from "./native";
import { getUiLang, showToast } from "./vwI18n";
import {
    getStandaloneShellInfo,
    ensureSdfSvgLenses,
    removeSdfSvgLenses,
    syncDynamicAccent,
    syncGlassMaterialVars,
    syncStandaloneShellState
} from "./vwGlass";
import { pushCurrentMediaSnapshot, syncAudioSidecarState } from "./vwMediaBridge";
import {
    applyMotionPreset,
    applyWebGlProfile,
    settings,
    type MotionPreset,
    type VwSettingsSnapshot,
    type WebGlProfile
} from "./vwSettings";
import { clearFxVisuals } from "./vwInteraction";
import { updatePlaybackState } from "./vwStage";
import { formatBytes, getSnapshot, statusListeners, vwState } from "./vwState";
import { Native, VW_PLUGIN_VERSION, type StatusSnapshot } from "./vwTypes";
import {
    applyWallpaperEngineItem,
    checkPluginUpdate,
    clearSteamWorkshopDownloadState,
    getSteamWorkshopDownloadStates,
    installPluginUpdate,
    reapplyCurrentWeWallpaper,
    resetVisualFilters,
    syncFromWallpaperEngine,
    syncWeAutoWatcher,
    syncWeRotationTimer,
    watchSteamWorkshopDownload,
    type SteamWorkshopDownloadState
} from "./vwWeManager";

type TranslateFn = (en: string, vi: string) => string;

async function copyTextToClipboard(text: string) {
    if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
    }
    const input = document.createElement("textarea");
    input.value = text;
    input.setAttribute("readonly", "");
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.appendChild(input);
    input.select();
    const copied = document.execCommand("copy");
    input.remove();
    if (!copied) throw new Error("Clipboard copy failed");
}

interface RangeCardProps {
    label: string;
    desc: string;
    value: number;
    settingKey: keyof VwSettingsSnapshot;
    min: number;
    max: number;
    step: number;
    decimals?: number;
    suffix?: string;
    onChange: (v: number) => void;
}

function RangeCard({ label, desc, value, settingKey, min, max, step, decimals = 2, suffix = "", onChange }: RangeCardProps) {
    const settingsSnapshot = settings.use([settingKey]);
    const currentValue = Number(settingsSnapshot[settingKey] ?? value);
    const safeVal = Number.isFinite(currentValue) ? currentValue : min;
    return (
        <div className="vc-vw-setting-card">
            <div className="vc-vw-setting-head">
                <span className="vc-vw-setting-title">{label}</span>
                <span className="vc-vw-prop-val">{safeVal.toFixed(decimals)}{suffix}</span>
            </div>
            <input
                className="vc-vw-prop-range"
                type="range"
                min={min}
                max={max}
                step={step}
                value={safeVal}
                onChange={e => onChange(Number(e.target.value))}
            />
            <span className="vc-vw-setting-desc">{desc}</span>
        </div>
    );
}

interface ToggleCardProps {
    label: string;
    desc: string;
    checked: boolean;
    settingKey: keyof VwSettingsSnapshot;
    onToggle: (next: boolean) => void;
}

function ToggleCard({ label, desc, checked, settingKey, onToggle }: ToggleCardProps) {
    const settingsSnapshot = settings.use([settingKey]);
    const currentChecked = Boolean(settingsSnapshot[settingKey] ?? checked);
    return (
        <div className="vc-vw-setting-card">
            <div className="vc-vw-setting-head">
                <span className="vc-vw-setting-title">{label}</span>
                <button
                    type="button"
                    className="vc-vw-prop-switch"
                    data-checked={currentChecked}
                    aria-pressed={currentChecked}
                    aria-label={label}
                    onClick={() => onToggle(!currentChecked)}
                />
            </div>
            <span className="vc-vw-setting-desc">{desc}</span>
        </div>
    );
}

interface SelectOption<T extends string | number> {
    label: string;
    value: T;
}

function SelectCard<T extends string | number>({
    label,
    desc,
    value,
    settingKey,
    options,
    onChange
}: {
    label: string;
    desc: string;
    value: T;
    settingKey: keyof VwSettingsSnapshot;
    options: ReadonlyArray<SelectOption<T>>;
    onChange: (v: T) => void;
}) {
    const settingsSnapshot = settings.use([settingKey]);
    const currentValue = settingsSnapshot[settingKey] ?? value;
    const currentValueString = String(currentValue);
    const idx = Math.max(0, options.findIndex(o => String(o.value) === currentValueString));
    return (
        <label className="vc-vw-setting-card">
            <div className="vc-vw-setting-head">
                <span className="vc-vw-setting-title">{label}</span>
            </div>
            <select
                className="vc-vw-prop-select"
                value={String(idx)}
                onChange={e => {
                    const opt = options[Number(e.target.value)];
                    if (opt) onChange(opt.value);
                }}
            >
                {options.map((opt, i) => (
                    <option key={`${label}:${i}`} value={String(i)}>{opt.label}</option>
                ))}
            </select>
            <span className="vc-vw-setting-desc">{desc}</span>
        </label>
    );
}

function TextCard({
    label,
    desc,
    value,
    settingKey,
    placeholder,
    onChange
}: {
    label: string;
    desc: string;
    value: string;
    settingKey: keyof VwSettingsSnapshot;
    placeholder: string;
    onChange: (v: string) => void;
}) {
    const settingsSnapshot = settings.use([settingKey]);
    const sourceValue = String(settingsSnapshot[settingKey] ?? value);
    const [draft, setDraft] = React.useState(sourceValue);
    React.useEffect(() => setDraft(sourceValue), [sourceValue]);
    const commit = () => {
        if (draft !== sourceValue) onChange(draft);
    };
    return (
        <label className="vc-vw-setting-card">
            <span className="vc-vw-setting-title">{label}</span>
            <input
                className="vc-vw-prop-input"
                type="text"
                placeholder={placeholder}
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={e => {
                    if (e.key === "Enter") {
                        commit();
                        e.currentTarget.blur();
                    }
                }}
            />
            <span className="vc-vw-setting-desc">{desc}</span>
        </label>
    );
}

function GlassSection({ t }: { t: TranslateFn; }) {
    const s = settings.use(["glassAccentMode", "customGlassAccent", "glassPanelGap", "glassPanelCorners"]);
    const safeHex = /^#[0-9a-f]{6}$/i.test(String(s.customGlassAccent)) ? String(s.customGlassAccent) : "#0071e3";
    const [hexDraft, setHexDraft] = React.useState(safeHex);
    React.useEffect(() => setHexDraft(safeHex), [safeHex]);
    const commitHex = () => {
        if (/^#[0-9a-f]{6}$/i.test(hexDraft)) settings.store.customGlassAccent = hexDraft;
        else setHexDraft(safeHex);
    };

    return (
        <div className="vc-vw-studio-section">
            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">{t("Live Liquid Glass+ Theme Tuner", "T\u00F9y ch\u1EC9nh theme Liquid Glass+ tr\u1EF1c ti\u1EBFp")}</span>
            </div>
            <div className="vc-vw-settings-grid">
                <SelectCard
                    settingKey="glassAccentMode"
                    label={t("Accent Mode", "Ch\u1EBF \u0111\u1ED9 m\u00E0u nh\u1EA5n")}
                    desc={t("Use the active Wallpaper Engine accent or choose your own color.", "D\u00F9ng m\u00E0u t\u1EEB Wallpaper Engine ho\u1EB7c t\u1EF1 ch\u1ECDn m\u00E0u.")}
                    value={s.glassAccentMode || "auto"}
                    options={[
                        { label: t("Automatic", "T\u1EF1 \u0111\u1ED9ng"), value: "auto" },
                        { label: t("Custom", "T\u00F9y ch\u1ECDn"), value: "custom" }
                    ]}
                    onChange={v => { settings.store.glassAccentMode = v; }}
                />
                <div className="vc-vw-setting-card">
                    <div className="vc-vw-setting-head">
                        <span className="vc-vw-setting-title">{t("Custom Accent Color", "M\u00E0u nh\u1EA5n t\u00F9y ch\u1ECDn")}</span>
                        <span className="vc-vw-prop-val">{safeHex.toUpperCase()}</span>
                    </div>
                    <div className="vc-vw-actions">
                        <input
                            className="vc-vw-prop-color"
                            type="color"
                            aria-label={t("Custom accent color picker", "B\u1EA3ng ch\u1ECDn m\u00E0u nh\u1EA5n t\u00F9y ch\u1ECDn")}
                            value={safeHex}
                            disabled={s.glassAccentMode !== "custom"}
                            onChange={e => { settings.store.customGlassAccent = e.target.value; }}
                        />
                        <input
                            className="vc-vw-prop-input"
                            type="text"
                            aria-label={t("Custom accent hex value", "M\u00E3 hex m\u00E0u nh\u1EA5n t\u00F9y ch\u1ECDn")}
                            value={hexDraft}
                            disabled={s.glassAccentMode !== "custom"}
                            maxLength={7}
                            onChange={e => setHexDraft(e.target.value)}
                            onBlur={commitHex}
                            onKeyDown={e => {
                                if (e.key === "Enter") {
                                    commitHex();
                                    e.currentTarget.blur();
                                }
                            }}
                        />
                    </div>
                    <span className="vc-vw-setting-desc">{t("Enter a six-digit #RRGGBB color.", "Nh\u1EADp m\u00E3 m\u00E0u s\u00E1u k\u00FD t\u1EF1 theo d\u1EA1ng #RRGGBB.")}</span>
                </div>
                <RangeCard
                    settingKey="glassPanelGap"
                    label={t("Panel Gap", "Kho\u1EA3ng c\u00E1ch khung")}
                    desc={t("Spacing between floating Liquid Glass+ panels.", "Kho\u1EA3ng c\u00E1ch gi\u1EEFa c\u00E1c khung k\u00EDnh Liquid Glass+.")}
                    value={Number(s.glassPanelGap)}
                    min={0}
                    max={16}
                    step={1}
                    decimals={0}
                    suffix="px"
                    onChange={v => { settings.store.glassPanelGap = v; }}
                />
                <RangeCard
                    settingKey="glassPanelCorners"
                    label={t("Panel Corner Radius", "B\u00E1n k\u00EDnh g\u00F3c khung")}
                    desc={t("Roundness of floating Liquid Glass+ panels.", "M\u1EE9c bo tr\u00F2n c\u00E1c khung k\u00EDnh Liquid Glass+.")}
                    value={Number(s.glassPanelCorners)}
                    min={8}
                    max={30}
                    step={1}
                    decimals={0}
                    suffix="px"
                    onChange={v => { settings.store.glassPanelCorners = v; }}
                />
            </div>
        </div>
    );
}

const SPLASH_THEME_PREVIEW: Record<SplashThemeId, { label: string; bg: string; accent: string; orb: string; }> = {
    "obsidian-prism": { label: "Obsidian Prism", bg: "linear-gradient(145deg, #1b2238, #07080d)", accent: "#6cb8ff", orb: "rgba(108,184,255,0.42)" },
    "liquid-aurora": { label: "Liquid Aurora", bg: "linear-gradient(145deg, #123640, #060a10)", accent: "#4be6c8", orb: "rgba(75,230,200,0.40)" },
    "crimson-prism": { label: "Crimson Prism", bg: "linear-gradient(145deg, #341326, #08060a)", accent: "#ff7297", orb: "rgba(255,114,151,0.42)" },
    "minimal-glass": { label: "Minimal Glass", bg: "linear-gradient(145deg, #1d2026, #090a0d)", accent: "#e2e8f4", orb: "rgba(226,232,244,0.28)" }
};

function ClientRuntimeStrip({ t, clientInfo, snap }: {
    t: TranslateFn;
    clientInfo: ClientRuntimeInfo | null;
    snap: StatusSnapshot;
}) {
    const osLabel = clientInfo?.platform === "win32"
        ? "Windows"
        : clientInfo?.platform === "darwin"
            ? "macOS"
            : clientInfo?.platform === "linux"
                ? "Linux"
                : String(clientInfo?.platform || "Desktop");
    const clientLabel = clientInfo?.clientFlavor
        ? clientInfo.clientFlavor.charAt(0).toUpperCase() + clientInfo.clientFlavor.slice(1)
        : "Equicord";
    const audioBadge = snap.audioSyncRunning
        ? t("Audio Reactive Live", "Nh\u1EA1y nh\u1EA1c Live")
        : snap.audioSyncAvailable
            ? t("Audio Sidecar Ready", "Audio Sidecar S\u1EB5n s\u00E0ng")
            : t("Audio Sidecar Off", "Audio Sidecar T\u1EAFt");

    return (
        <div className="vc-vw-runtime-strip">
            <span className="vc-vw-chip" data-accent="true">{osLabel} ({clientInfo?.arch || "x64"})</span>
            <span className="vc-vw-chip">{clientLabel}</span>
            {clientInfo?.sourceFlavor && (
                <span className="vc-vw-chip">{clientInfo.sourceFlavor.toUpperCase()} Src</span>
            )}
            <span className="vc-vw-chip">{audioBadge}</span>
            <span className="vc-vw-chip">v{VW_PLUGIN_VERSION}</span>
        </div>
    );
}

function DiscordSplashStudioCard({ t }: { t: TranslateFn; }) {
    const [splashInfo, setSplashInfo] = React.useState<SplashStatusResult | null>(null);
    const [themeId, setThemeId] = React.useState<SplashThemeId>("obsidian-prism");
    const [brandTitle, setBrandTitle] = React.useState("Discord");
    const [brandSub, setBrandSub] = React.useState("Liquid Glass+ Edition");
    const [busy, setBusy] = React.useState(false);

    const refreshSplash = React.useCallback(async () => {
        if (!Native?.getCustomDiscordSplashStatus) return;
        try {
            const res = await Native.getCustomDiscordSplashStatus();
            if (res?.ok) {
                setSplashInfo(res);
                setThemeId(res.activeTheme || "obsidian-prism");
                setBrandTitle(res.customTitle || "Discord");
                setBrandSub(res.customSubtitle || "Liquid Glass+ Edition");
            }
        } catch {
            // ignore
        }
    }, []);

    React.useEffect(() => {
        void refreshSplash();
    }, [refreshSplash]);

    const preview = SPLASH_THEME_PREVIEW[themeId] || SPLASH_THEME_PREVIEW["obsidian-prism"];

    return (
        <div className="vc-vw-studio-section">
            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("Custom Discord Boot Splash", "T\u00F9y Bi\u1EBFn M\u00E0n H\u00ECnh Kh\u1EDFi \u0110\u1ED9ng Discord")}
                </span>
                <span className="vc-vw-chip">
                    {splashInfo?.patchedCount
                        ? `${t("Custom Active", "\u0110ang B\u1EADt Custom")} (${splashInfo.patchedCount}/${splashInfo.targetCount})`
                        : t("Stock Discord Splash", "M\u00E0n kh\u1EDFi \u0111\u1ED9ng g\u1ED1c")}
                </span>
            </div>

            <div className="vc-vw-splash-studio">
                <div className="vc-vw-splash-preview" style={{ background: preview.bg }}>
                    <div className="vc-vw-splash-orb" style={{ background: preview.orb }} />
                    <div className="vc-vw-splash-pill">
                        <span className="vc-vw-splash-gem" style={{ background: preview.accent }} />
                        <span className="vc-vw-splash-title">{brandTitle || "Discord"}</span>
                    </div>
                    <span className="vc-vw-splash-sub">{brandSub || "Liquid Glass+ Edition"}</span>
                    <div className="vc-vw-splash-dock">
                        <span className="vc-vw-splash-status">{t("Starting...", "\u0110ang kh\u1EDFi \u0111\u1ED9ng...")}</span>
                        <div className="vc-vw-splash-bar">
                            <div className="vc-vw-splash-fill" style={{ background: preview.accent }} />
                        </div>
                    </div>
                </div>

                <div className="vc-vw-splash-controls">
                    <div className="vc-vw-tag-row">
                        {(Object.keys(SPLASH_THEME_PREVIEW) as SplashThemeId[]).map(id => (
                            <button
                                key={id}
                                type="button"
                                className="vc-vw-tag-chip"
                                data-active={themeId === id}
                                onClick={() => setThemeId(id)}
                            >
                                {SPLASH_THEME_PREVIEW[id].label}
                            </button>
                        ))}
                    </div>
                    <div className="vc-vw-actions">
                        <input
                            className="vc-vw-prop-input"
                            type="text"
                            maxLength={28}
                            value={brandTitle}
                            placeholder="Discord"
                            aria-label={t("Splash Brand Title", "Ti\u00EAu \u0111\u1EC1 Splash")}
                            onChange={e => setBrandTitle(e.target.value)}
                        />
                        <input
                            className="vc-vw-prop-input"
                            type="text"
                            maxLength={44}
                            value={brandSub}
                            placeholder="Liquid Glass+ Edition"
                            aria-label={t("Splash Subtitle", "Ph\u1EE5 \u0111\u1EC1 Splash")}
                            onChange={e => setBrandSub(e.target.value)}
                        />
                    </div>
                    <div className="vc-vw-actions">
                        <Button
                            variant="primary"
                            size="xs"
                            disabled={busy || !Native?.applyCustomDiscordSplash}
                            onClick={() => {
                                if (!Native?.applyCustomDiscordSplash) return;
                                setBusy(true);
                                void Native.applyCustomDiscordSplash(themeId, brandTitle, brandSub).then(res => {
                                    if (res?.ok) {
                                        showToast({ text: res.message || t("Custom splash applied!", "\u0110\u00E3 \u00E1p d\u1EE5ng splash m\u1EDBi!"), variant: "success" });
                                        void refreshSplash();
                                    } else {
                                        showToast({ text: res?.error || t("Splash patch failed", "Kh\u00F4ng th\u1EC3 patch splash"), variant: "critical" });
                                    }
                                }).finally(() => setBusy(false));
                            }}
                        >
                            {busy ? t("Patching...", "\u0110ang \u00E1p d\u1EE5ng...") : t("Apply Custom Splash", "\u00C1p D\u1EE5ng Splash M\u1EDBi")}
                        </Button>
                        <Button
                            variant="secondary"
                            size="xs"
                            disabled={busy || !splashInfo?.hasBackup && !splashInfo?.patchedCount}
                            onClick={() => {
                                if (!Native?.restoreCustomDiscordSplash) return;
                                setBusy(true);
                                void Native.restoreCustomDiscordSplash().then(res => {
                                    if (res?.ok) {
                                        showToast({ text: res.message || t("Restored stock splash", "\u0110\u00E3 kh\u00F4i ph\u1EE5c splash g\u1ED1c"), variant: "default" });
                                        void refreshSplash();
                                    } else {
                                        showToast({ text: res?.error || t("Restore failed", "Kh\u00F4i ph\u1EE5c th\u1EA5t b\u1EA1i"), variant: "critical" });
                                    }
                                }).finally(() => setBusy(false));
                            }}
                        >
                            {t("Restore Original", "Kh\u00F4i Ph\u1EE5c G\u1ED1c")}
                        </Button>
                    </div>
                    <span className="vc-vw-setting-desc">
                        {t(
                            "Patches Discord desktop updater splash with SHA-256 integrity & keeps automatic .lg-backup restore. Also themes Vesktop/Equibop.",
                            "T\u00F9y ch\u1EC9nh splash kh\u1EDFi \u0111\u1ED9ng Discord k\u00E8m checksum SHA-256 an to\u00E0n v\u00E0 b\u1EA3n sao l\u01B0u .lg-backup (h\u1ED7 tr\u1EE3 c\u1EA3 Vesktop/Equibop)."
                        )}
                    </span>
                </div>
            </div>
        </div>
    );
}

function MotionPresetBar({ t }: { t: TranslateFn; }) {
    const s = settings.use(["motionPreset", "parallaxDepth", "cursorFx", "enableSdfRefraction", "enableClickRipple"]);
    const active = (s.motionPreset || "prism") as MotionPreset;
    const items: Array<{ id: MotionPreset; label: string; }> = [
        { id: "off", label: t("Static", "T\u0129nh") },
        { id: "minimal", label: t("Minimal", "T\u1ED1i gi\u1EA3n") },
        { id: "prism", label: "Prism" },
        { id: "vivid", label: t("Vivid", "R\u1EF1c r\u1EE1") }
    ];
    return (
        <div className="vc-vw-perf-bar">
            <span className="vc-vw-setting-title">{t("Motion & Optical FX Preset", "C\u1EA5u H\u00ECnh Chuy\u1EC3n \u0110\u1ED9ng & Quang H\u1ECDc")}</span>
            <div className="vc-vw-segmented">
                {items.map(item => (
                    <button
                        key={item.id}
                        type="button"
                        className="vc-vw-seg-btn"
                        data-active={active === item.id}
                        onClick={() => applyMotionPreset(item.id)}
                    >
                        {item.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

function WebGlProfileBar({ t }: { t: TranslateFn; }) {
    const s = settings.use([
        "webglFps", "webglRenderScale", "webglVideoTexScale", "webglParticles",
        "webglPostProcessing", "webglAntiAliasing"
    ]);
    const profiles: Array<{ id: WebGlProfile; label: string; values: readonly [number, number, number, string, string, string]; }> = [
        { id: "performance", label: t("Eco (15 FPS)", "Ti\u1EBFt ki\u1EC7m"), values: [15, 0.75, 0.5, "low", "off", "off"] },
        { id: "balanced", label: t("Balanced (30 FPS)", "C\u00E2n b\u1EB1ng"), values: [30, 0.75, 0.75, "medium", "medium", "fxaa"] },
        { id: "ultra", label: t("Ultra", "C\u1EF1c n\u00E9t"), values: [60, 1.5, 1, "high", "high", "msaa2"] }
    ];
    const activeProfile = profiles.find(profile =>
        Number(s.webglFps) === profile.values[0]
        && Number(s.webglRenderScale) === profile.values[1]
        && Number(s.webglVideoTexScale) === profile.values[2]
        && s.webglParticles === profile.values[3]
        && s.webglPostProcessing === profile.values[4]
        && s.webglAntiAliasing === profile.values[5]
    )?.id;

    return (
        <div className="vc-vw-perf-bar">
            <span className="vc-vw-perf-label">{t("1-Click GPU Profile", "C\u1EA5u h\u00ECnh GPU 1 ch\u1EA1m")}</span>
            <div className="vc-vw-segmented">
                {profiles.map(profile => (
                    <Button
                        key={profile.id}
                        variant={activeProfile === profile.id ? "primary" : "secondary"}
                        size="xs"
                        onClick={() => applyWebGlProfile(profile.id)}
                    >
                        {profile.label}
                    </Button>
                ))}
            </div>
        </div>
    );
}

function PlaybackSection({ children }: { children: React.ReactNode; }) {
    const snapshot = settings.use([
        "playbackRate", "scale", "wallpaperVolume", "objectPosition", "mirror", "fadeTransition",
        "videoUrl", "lightVideoUrl", "weCustomPath", "extraScanPaths", "crawlAllUserPaths"
    ]);
    void snapshot;
    return <div className="vc-vw-engine-section">{children}</div>;
}

function WebGlSection({ children }: { children: React.ReactNode; }) {
    const snapshot = settings.use([
        "weMonitor", "weRotationMinutes", "weRotationShuffle", "weRotationFavoritesOnly", "webglFps",
        "webglRenderScale", "webglVideoTexScale", "webglParticles", "webglPostProcessing",
        "webglAntiAliasing", "liveUiGuard", "weAllowScenePreview", "weAudioSync", "weMediaSync"
    ]);
    void snapshot;
    return <div className="vc-vw-engine-section">{children}</div>;
}

function AutoPauseSection({ t }: { t: TranslateFn; }) {
    const settingsSnapshot = settings.use([
        "pauseWhenUnfocused", "pauseDuringFullscreen", "pauseDuringStreamerMode", "respectReducedMotion"
    ]);
    return (
        <>
            <ToggleCard settingKey="pauseWhenUnfocused" label={t("Pause When Unfocused", "T\u1EA1m d\u1EEBng khi \u1EA9n Discord")} desc={t("Save GPU when Discord loses window focus.", "Ti\u1EBFt ki\u1EC7m GPU khi b\u1EA1n \u0111ang d\u00F9ng app kh\u00E1c.")} checked={Boolean(settingsSnapshot.pauseWhenUnfocused)} onToggle={v => { settings.store.pauseWhenUnfocused = v; updatePlaybackState(); }} />
            <ToggleCard settingKey="pauseDuringFullscreen" label={t("Pause In Fullscreen", "T\u1EA1m d\u1EEBng khi Fullscreen")} desc={t("Pause wallpaper during fullscreen streams.", "T\u1EA1m d\u1EEBng khi xem stream ho\u1EB7c video to\u00E0n m\u00E0n.")} checked={Boolean(settingsSnapshot.pauseDuringFullscreen)} onToggle={v => { settings.store.pauseDuringFullscreen = v; updatePlaybackState(); }} />
            <ToggleCard settingKey="pauseDuringStreamerMode" label={t("Pause In Streamer Mode", "T\u1EA1m d\u1EEBng khi Streamer Mode")} desc={t("Hide/pause animated backdrop while streaming.", "T\u1EA1m d\u1EEBng n\u1EC1n \u0111\u1ED9ng khi b\u1EADt ch\u1EBF \u0111\u1ED9 Streamer.")} checked={Boolean(settingsSnapshot.pauseDuringStreamerMode)} onToggle={v => { settings.store.pauseDuringStreamerMode = v; updatePlaybackState(); }} />
            <ToggleCard settingKey="respectReducedMotion" label={t("Respect Reduce Motion", "Tu\u00E2n th\u1EE7 Gi\u1EA3m chuy\u1EC3n \u0111\u1ED9ng")} desc={t("Follow Windows / Discord Reduce Motion setting.", "T\u1EA1m d\u1EEBng n\u1EBFu h\u1EC7 th\u1ED1ng b\u1EADt Gi\u1EA3m chuy\u1EC3n \u0111\u1ED9ng.")} checked={Boolean(settingsSnapshot.respectReducedMotion)} onToggle={v => { settings.store.respectReducedMotion = v; updatePlaybackState(); }} />
        </>
    );
}

function UpdateDiagnosticsSection({ children }: { children: React.ReactNode; }) {
    const snapshot = settings.use(["autoCheckUpdates", "autoInstallUpdates", "equicordDir"]);
    void snapshot;
    return <div className="vc-vw-engine-section">{children}</div>;
}

function VersionSwitcherCard({ t }: { t: TranslateFn; }) {
    const [releases, setReleases] = React.useState<UpdateReleaseEntry[]>([]);
    const [selectedTag, setSelectedTag] = React.useState("");
    const [loadingList, setLoadingList] = React.useState(false);
    const [listErr, setListErr] = React.useState("");

    const loadReleases = React.useCallback(async (force = false) => {
        if (!Native?.listVideoWallpaperReleases) return;
        setLoadingList(true);
        setListErr("");
        try {
            const res = await Native.listVideoWallpaperReleases(force);
            if (res?.ok && Array.isArray(res.releases)) {
                setReleases(res.releases);
                setSelectedTag(prev => prev || res.releases[0]?.tag || "");
            } else {
                setListErr(res?.error || t("Could not load versions", "Kh\u00F4ng t\u1EA3i \u0111\u01B0\u1EE3c danh s\u00E1ch phi\u00EAn b\u1EA3n"));
            }
        } catch (err) {
            setListErr(String(err));
        } finally {
            setLoadingList(false);
        }
    }, [t]);

    React.useEffect(() => {
        void loadReleases(false);
    }, [loadReleases]);

    return (
        <div className="vc-vw-setting-card">
            <div className="vc-vw-setting-head">
                <span className="vc-vw-setting-title">{t("Switch Any Version (Upgrade / Rollback)", "\u0110\u1ED5i Sang B\u1EA5t K\u1EF3 Phi\u00EAn B\u1EA3n N\u00E0o")}</span>
                <Button variant="secondary" size="xs" disabled={loadingList} onClick={() => void loadReleases(true)}>
                    {loadingList ? "..." : t("Refresh", "L\u00E0m m\u1EDBi")}
                </Button>
            </div>
            <div className="vc-vw-actions">
                <select
                    className="vc-vw-prop-select"
                    aria-label={t("Select release version", "Ch\u1ECDn phi\u00EAn b\u1EA3n ph\u00E1t h\u00E0nh")}
                    value={selectedTag}
                    disabled={loadingList || releases.length === 0}
                    onChange={e => setSelectedTag(e.target.value)}
                >
                    {releases.length === 0 ? (
                        <option value="">
                            {loadingList
                                ? t("Loading GitHub releases...", "\u0110ang t\u1EA3i danh s\u00E1ch b\u1EA3n ph\u00E1t h\u00E0nh...")
                                : (listErr || t("No releases found", "Kh\u00F4ng t\u00ECm th\u1EA5y phi\u00EAn b\u1EA3n"))}
                        </option>
                    ) : releases.map(rel => (
                        <option key={rel.tag} value={rel.tag}>
                            {rel.tag}{rel.version === VW_PLUGIN_VERSION ? ` (${t("Current", "Hi\u1EC7n t\u1EA1i")})` : ""}{rel.publishedAt ? ` - ${rel.publishedAt.slice(0, 10)}` : ""}
                        </option>
                    ))}
                </select>
                <Button
                    variant="secondary"
                    size="xs"
                    disabled={!selectedTag || vwState.updateInProgress}
                    onClick={() => {
                        if (!selectedTag) return;
                        void installPluginUpdate(false, selectedTag);
                    }}
                >
                    {vwState.updateInProgress
                        ? t("Installing...", "\u0110ang c\u00E0i...")
                        : t("Install Version", "C\u00E0i Phi\u00EAn B\u1EA3n N\u00E0y")}
                </Button>
            </div>
            <span className="vc-vw-setting-desc">
                {t(
                    "Install, downgrade, or reinstall any GitHub release version with automatic theme, sidecar & Equicord rebuild.",
                    "N\u00E2ng c\u1EA5p, h\u1EA1 c\u1EA5p ho\u1EB7c c\u00E0i l\u1EA1i b\u1EA5t k\u1EF3 b\u1EA3n ph\u00E1t h\u00E0nh n\u00E0o tr\u00EAn GitHub (t\u1EF1 \u0111\u1ED3ng b\u1ED9 theme, WASAPI & rebuild Equicord)."
                )}
            </span>
        </div>
    );
}

/** Full inline Wallpaper Engine & Liquid Glass+ settings studio rendered inside Equicord Settings. */
export function EngineSettingsTab(props: { t: TranslateFn; s: VwSettingsSnapshot; snap: StatusSnapshot; }) {
    const { t, snap } = props;
    const s = settings.store;
    const monitors = snap.weStatus.monitors || [];
    const monitorOptions: Array<SelectOption<string>> = [
        { label: t("Auto (Primary Monitor)", "T\u1EF1 \u0111\u1ED9ng (M\u00E0n ch\u00EDnh)"), value: "auto" },
        ...monitors.map(m => ({ label: m, value: m }))
    ];
    const [clientInfo, setClientInfo] = React.useState<ClientRuntimeInfo | null>(null);
    const [cacheInfo, setCacheInfo] = React.useState<{
        snapshotCount: number;
        snapshotBytes: number;
        workshopCount: number;
        workshopBytes: number;
    } | null>(null);

    const refreshCacheInfo = React.useCallback(async () => {
        if (!Native?.getVideoWallpaperCacheInfo) return;
        try {
            const info = await Native.getVideoWallpaperCacheInfo();
            if (info) setCacheInfo(info);
        } catch {
            // ignore cache stat failure
        }
    }, []);

    React.useEffect(() => {
        void refreshCacheInfo();
        if (Native?.getVideoWallpaperClientInfo) {
            void Native.getVideoWallpaperClientInfo(settings.store.equicordDir).then(info => {
                if (info) setClientInfo(info);
            }).catch(() => {});
        }
    }, [refreshCacheInfo]);

    return (
        <div className="vc-vw-surface">
            <ClientRuntimeStrip t={t} clientInfo={clientInfo} snap={snap} />
            <DiscordSplashStudioCard t={t} />
            <GlassSection t={t} />
            <MotionPresetBar t={t} />
            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("Liquid Glass+ Material & Obsidian-Prism Optics", "V\u1EADt li\u1EC7u Liquid Glass+ & Quang h\u1ECDc Prism")}
                </span>
                <Button variant="secondary" size="xs" onClick={resetVisualFilters}>
                    {t("Reset Optical Filters", "\u0110\u1EB7t l\u1EA1i b\u1ED9 l\u1ECDc")}
                </Button>
            </div>

            <div className="vc-vw-settings-grid">
                <SelectCard settingKey="glassMaterial"
                    label={t("Glass Material", "Ch\u1EA5t li\u1EC7u K\u00EDnh")}
                    desc={t("Regular balances chat legibility; Clear boosts transparency with bright-backdrop protection.", "Regular \u01B0u ti\u00EAn d\u1EC5 \u0111\u1ECDc; Clear t\u0103ng \u0111\u1ED9 trong su\u1ED1t v\u1EDBi l\u1EDBp b\u1EA3o v\u1EC7 n\u1EC1n s\u00E1ng.")}
                    value={s.glassMaterial || "regular"}
                    options={[
                        { label: t("Regular - Balanced Frosted Lens", "Regular - K\u00EDnh m\u1EDD c\u00E2n b\u1EB1ng"), value: "regular" },
                        { label: t("Clear - High Transparency Media", "Clear - Trong su\u1ED1t cao"), value: "clear" }
                    ]}
                    onChange={v => {
                        settings.store.glassMaterial = v;
                        syncGlassMaterialVars();
                    }}
                />
                <SelectCard settingKey="standaloneGlassShell"
                    label={t("Standalone Glass Shell", "K\u00EDnh \u0110\u1ED9c L\u1EADp")}
                    desc={t("Automatically adds translucent glass panels when no external Liquid Glass+ theme is enabled.", "T\u1EF1 b\u1EADt k\u00EDnh m\u1EDD t\u00EDch h\u1EE3p n\u1EBFu ch\u01B0a b\u1EADt theme k\u00EDnh ngo\u00E0i.")}
                    value={s.standaloneGlassShell || "auto"}
                    options={[
                        { label: t("Auto (Recommended)", "T\u1EF1 \u0111\u1ED9ng (Khuy\u00EAn d\u00F9ng)"), value: "auto" },
                        { label: t("Force On", "Lu\u00F4n B\u1EADt"), value: "on" },
                        { label: t("Off (Theme Only)", "T\u1EAFt (Ch\u1EC9 d\u00F9ng theme)"), value: "off" }
                    ]}
                    onChange={v => {
                        settings.store.standaloneGlassShell = v;
                        syncStandaloneShellState();
                    }}
                />
                <ToggleCard settingKey="enableSdfRefraction"
                    label={t("Rust WASM SDF Refraction", "Kh\u00FAc x\u1EA1 vi\u1EC1n SDF (Rust)")}
                    desc={t("Squircle edge refraction lenses on pills & menus (off saves GPU on light rigs).", "Th\u1EA5u k\u00EDnh kh\u00FAc x\u1EA1 vi\u1EC1n cong tr\u00EAn pill & menu.")}
                    checked={Boolean(s.enableSdfRefraction)}
                    onToggle={v => {
                        settings.store.enableSdfRefraction = v;
                        if (v) void ensureSdfSvgLenses();
                        else removeSdfSvgLenses();
                    }}
                />
                <ToggleCard settingKey="weSyncAccentColor"
                    label={t("Dynamic Scheme Accent Sync", "\u0110\u1ED3ng b\u1ED9 m\u00E0u nh\u1EA5n")}
                    desc={t("Adapts Discord --lg-accent from Wallpaper Engine color or frame luminance.", "T\u1EF1 l\u1EA5y m\u00E0u nh\u1EA5n t\u1EEB Wallpaper Engine ho\u1EB7c khung h\u00ECnh.")}
                    checked={Boolean(s.weSyncAccentColor)}
                    onToggle={v => {
                        settings.store.weSyncAccentColor = v;
                        syncDynamicAccent();
                    }}
                />
                <ToggleCard settingKey="dominantAccentFallback"
                    label={t("Rust Dominant Accent Fallback", "T\u00E1ch m\u00E0u ch\u1EE7 \u0111\u1EA1o b\u1EB1ng Rust")}
                    desc={t("Uses SIMD Rust color clustering when a wallpaper has no explicit schemecolor.", "D\u00F9ng Rust WASM t\u00E1ch m\u00E0u ch\u1EE7 \u0111\u1EA1o n\u1EBFu scene kh\u00F4ng ghi s\u1EB5n m\u00E0u.")}
                    checked={Boolean(s.dominantAccentFallback)}
                    onToggle={v => {
                        settings.store.dominantAccentFallback = v;
                        syncDynamicAccent();
                    }}
                />
                <SelectCard settingKey="cursorFx"
                    label={t("Cursor Optical FX", "Hi\u1EC7u \u1EE9ng chu\u1ED9t quang h\u1ECDc")}
                    desc={t("Choose tactile click shockwaves, luminous comet trails, both, or off.", "Ch\u1ECDn s\u00F3ng g\u1EE3n khi click, v\u1EC7t s\u00E1ng \u0111u\u00F4i chu\u1ED9t ho\u1EB7c t\u1EAFt.")}
                    value={s.cursorFx || "ripple"}
                    options={[
                        { label: t("Optical Click Ripple", "S\u00F3ng g\u1EE3n Click"), value: "ripple" },
                        { label: t("Luminous Comet Trail", "V\u1EC7t sao ch\u1ED5i"), value: "trail" },
                        { label: t("Ripple + Trail", "C\u1EA3 hai"), value: "both" },
                        { label: t("Off", "T\u1EAFt"), value: "off" }
                    ]}
                    onChange={v => {
                        settings.store.cursorFx = v;
                        if (v !== "trail" && v !== "both") clearFxVisuals();
                    }}
                />
                <RangeCard settingKey="parallaxDepth"
                    label={t("3D Parallax Depth", "Chi\u1EC1u s\u00E2u Parallax 3D")}
                    desc={t("Subtle pointer-driven depth shift (0 = off for best performance).", "D\u1ECBch chuy\u1EC3n chi\u1EC1u s\u00E2u theo chu\u1ED9t (0 = t\u1EAFt).")}
                    value={Number(s.parallaxDepth) || 0}
                    min={0}
                    max={3.5}
                    step={0.1}
                    decimals={1}
                    suffix="x"
                    onChange={v => {
                        settings.store.parallaxDepth = v;
                    }}
                />
                <ToggleCard settingKey="enableClickRipple"
                    label={t("Tactile Click Shockwave", "S\u00F3ng lan khi b\u1EA5m n\u00FAt")}
                    desc={t("Chromatic glass shockwave ripple on UI buttons & cards.", "S\u00F3ng t\u00E1n s\u1EAFc k\u00EDnh khi b\u1EA5m v\u00E0o n\u00FAt ho\u1EB7c th\u1EBB.")}
                    checked={Boolean(s.enableClickRipple)}
                    onToggle={v => { settings.store.enableClickRipple = v; }}
                />
            </div>

            <PlaybackSection>
            <details className="vc-vw-accordion">
                <summary className="vc-vw-accordion-sum">
                    <span>{t("Fine-Tune Backdrop Optics, Framing & Audio", "Tinh ch\u1EC9nh s\u00E2u B\u1ED9 l\u1ECDc n\u1EC1n, Khung h\u00ECnh & \u00C2m thanh")}</span>
                    <span className="vc-vw-subcopy">{t("Click to expand sliders", "B\u1EA5m \u0111\u1EC3 m\u1EDF r\u1ED9ng thanh tr\u01B0\u1EE3t")}</span>
                </summary>

            <div className="vc-vw-settings-grid">
                <RangeCard settingKey="brightness" label={t("Brightness", "\u0110\u1ED9 s\u00E1ng")} desc={t("Lower keeps text crisp over glass.", "Gi\u1EA3m \u0111\u1EC3 ch\u1EEF chat n\u1ED5i b\u1EADt h\u01A1n.")} value={Number(s.brightness)} min={0.2} max={1.3} step={0.05} onChange={v => { settings.store.brightness = v;  }} />
                <RangeCard settingKey="contrast" label={t("Contrast", "T\u01B0\u01A1ng ph\u1EA3n")} desc={t("Video / backdrop contrast.", "T\u01B0\u01A1ng ph\u1EA3n h\u00ECnh n\u1EC1n.")} value={Number(s.contrast)} min={0.7} max={1.5} step={0.05} onChange={v => { settings.store.contrast = v;  }} />
                <RangeCard settingKey="saturate" label={t("Saturation", "\u0110\u1ED9 b\u00E3o h\u00F2a m\u00E0u")} desc={t("Color vibrancy (0 = grayscale).", "\u0110\u1ED9 r\u1EF1c m\u00E0u (0 = \u0111en tr\u1EAFng).")} value={Number(s.saturate)} min={0} max={1.8} step={0.05} onChange={v => { settings.store.saturate = v;  }} />
                <RangeCard settingKey="hueRotate" label={t("Hue Shift", "Xoay t\u00F4ng m\u00E0u")} desc={t("Shift palette in degrees.", "Xoay b\u1EA3ng m\u00E0u theo \u0111\u1ED9.")} value={Number(s.hueRotate)} min={0} max={360} step={5} decimals={0} suffix="deg" onChange={v => { settings.store.hueRotate = v;  }} />
                <RangeCard settingKey="blur" label={t("Pre-Blur", "M\u1EDD n\u1EC1n (Pre-Blur)")} desc={t("Soften busy wallpaper details.", "L\u00E0m d\u1ECBu chi ti\u1EBFt n\u1EC1n g\u1ED1c.")} value={Number(s.blur)} min={0} max={24} step={0.5} decimals={1} suffix="px" onChange={v => { settings.store.blur = v;  }} />
                <RangeCard settingKey="videoOpacity" label={t("Layer Opacity", "\u0110\u1ED9 hi\u1EC3n th\u1ECB n\u1EC1n")} desc={t("Master opacity of active wallpaper.", "\u0110\u1ED9 \u0111\u1EE5c hi\u1EC3n th\u1ECB h\u00ECnh n\u1EC1n.")} value={Number(s.videoOpacity)} min={0.1} max={1.0} step={0.05} onChange={v => { settings.store.videoOpacity = v;  }} />
                <RangeCard settingKey="tintOpacity" label={t("Contrast Scrim", "M\u00E0n ph\u1EE7 t\u0103ng t\u01B0\u01A1ng ph\u1EA3n")} desc={t("Extra neutral scrim over wallpaper.", "L\u1EDBp ph\u1EE7 m\u1ECFng gi\u00FAp d\u1EC5 \u0111\u1ECDc h\u01A1n.")} value={Number(s.tintOpacity)} min={0} max={0.65} step={0.02} onChange={v => { settings.store.tintOpacity = v;  }} />
                <RangeCard settingKey="vignette" label={t("Edge Vignette", "T\u1ED1i vi\u1EC1n m\u00E0n h\u00ECnh")} desc={t("Frames server rail and member sidebar.", "L\u00E0m t\u1ED1i nh\u1EB9 vi\u1EC1n \u0111\u1EC3 thanh b\u00EAn n\u1ED5i b\u1EADt.")} value={Number(s.vignette)} min={0} max={0.7} step={0.02} onChange={v => { settings.store.vignette = v;  }} />
                <RangeCard settingKey="playbackRate" label={t("Playback Speed", "T\u1ED1c \u0111\u1ED9 ph\u00E1t")} desc={t("0.5x - 0.8x creates calm ambient motion.", "0.5x - 0.8x t\u1EA1o nh\u1ECBp chuy\u1EC3n \u0111\u1ED9ng \u00EAm.")} value={Number(s.playbackRate)} min={0.25} max={2.0} step={0.05} suffix="x" onChange={v => { settings.store.playbackRate = v;  }} />
                <RangeCard settingKey="scale" label={t("Overscan Zoom", "Ph\u00F3ng to (Overscan)")} desc={t("Crop out corner watermarks or black bars.", "C\u1EAFt b\u1ECF vi\u1EC1n \u0111en ho\u1EB7c logo g\u00F3c.")} value={Number(s.scale)} min={1.0} max={1.35} step={0.01} suffix="x" onChange={v => { settings.store.scale = v;  }} />
                <RangeCard settingKey="wallpaperVolume" label={t("Wallpaper Volume", "\u00C2m l\u01B0\u1EE3ng h\u00ECnh n\u1EC1n")} desc={t("Background audio volume (0 = muted).", "\u00C2m l\u01B0\u1EE3ng ph\u00E1t t\u1EEB h\u00ECnh n\u1EC1n (0 = t\u1EAFt).")} value={Number(s.wallpaperVolume) || 0} min={0} max={1.0} step={0.05} onChange={v => { settings.store.wallpaperVolume = v; updatePlaybackState(); }} />
                <SelectCard settingKey="objectPosition"
                    label={t("Focal Alignment", "Neo t\u00E2m khung h\u00ECnh")}
                    desc={t("Which region stays anchored in Cover mode.", "V\u00F9ng h\u00ECnh \u0111\u01B0\u1EE3c gi\u1EEF khi c\u1EAFt Cover.")}
                    value={s.objectPosition || "center"}
                    options={[
                        { label: t("Center", "Gi\u1EEFa"), value: "center" },
                        { label: t("Top", "Tr\u00EAn"), value: "top" },
                        { label: t("Bottom", "D\u01B0\u1EDBi"), value: "bottom" },
                        { label: t("Left", "Tr\u00E1i"), value: "left" },
                        { label: t("Right", "Ph\u1EA3i"), value: "right" }
                    ]}
                    onChange={v => { settings.store.objectPosition = v;  }}
                />
                <ToggleCard settingKey="mirror"
                    label={t("Horizontal Mirror", "L\u1EADt ngang h\u00ECnh")}
                    desc={t("Flip framing left/right around chat.", "L\u1EADt nh\u00E2n v\u1EADt sang b\u00EAn tho\u00E1ng m\u1EAFt h\u01A1n.")}
                    checked={Boolean(s.mirror)}
                    onToggle={v => { settings.store.mirror = v;  }}
                />
                <ToggleCard settingKey="fadeTransition"
                    label={t("Smooth Fade-In", "Hi\u1EC7n m\u01B0\u1EE3t khi t\u1EA3i")}
                    desc={t("Fade transition after switching wallpapers.", "Chuy\u1EC3n c\u1EA3nh m\u01B0\u1EE3t khi \u0111\u1ED5i h\u00ECnh n\u1EC1n.")}
                    checked={Boolean(s.fadeTransition)}
                    onToggle={v => { settings.store.fadeTransition = v;  }}
                />
            </div>

            </details>
            </PlaybackSection>

            <WebGlSection>
            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("WebWallGL Quality, Monitor & Smart Auto-Pause", "Ch\u1EA5t l\u01B0\u1EE3ng WebGL, M\u00E0n h\u00ECnh & T\u1EF1 t\u1EA1m d\u1EEBng")}
                </span>
            </div>

            <WebGlProfileBar t={t} />

            <details className="vc-vw-accordion">
                <summary className="vc-vw-accordion-sum">
                    <span>{t("Fine-Tune WebGL Quality, Rotation & Auto-Pause", "Tinh ch\u1EC9nh s\u00E2u WebGL, Xoay v\u00F2ng & T\u1EF1 t\u1EA1m d\u1EEBng")}</span>
                    <span className="vc-vw-subcopy">{t("Managed automatically by Balanced/Eco/Ultra profiles", "T\u1EF1 \u0111\u1ED9ng ch\u1EC9nh theo c\u1EA5u h\u00ECnh \u0111\u1ED3 h\u1ECDa")}</span>
                </summary>

            <div className="vc-vw-settings-grid">
                <SelectCard settingKey="weMonitor"
                    label={t("Target WE Monitor", "M\u00E0n h\u00ECnh \u0111\u1ED3ng b\u1ED9 WE")}
                    desc={t("Choose which monitor config.json reads active wallpapers from.", "Ch\u1ECDn m\u00E0n h\u00ECnh Wallpaper Engine \u0111\u1EC3 \u0111\u1ED3ng b\u1ED9.")}
                    value={s.weMonitor || "auto"}
                    options={monitorOptions}
                    onChange={v => {
                        settings.store.weMonitor = v;
                        void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                    }}
                />
                <SelectCard settingKey="weRotationMinutes"
                    label={t("Auto-Rotate Library Timer", "T\u1EF1 xoay v\u00F2ng h\u00ECnh n\u1EC1n")}
                    desc={t("Cycle through scanned Wallpaper Engine items on a schedule.", "T\u1EF1 \u0111\u1ED5i h\u00ECnh n\u1EC1n trong th\u01B0 vi\u1EC7n WE theo chu k\u1EF3.")}
                    value={Number(s.weRotationMinutes) || 0}
                    options={[
                        { label: t("Off (Manual)", "T\u1EAFt (Th\u1EE7 c\u00F4ng)"), value: 0 },
                        { label: t("Every 15 Minutes", "M\u1ED7i 15 ph\u00FAt"), value: 15 },
                        { label: t("Every 30 Minutes", "M\u1ED7i 30 ph\u00FAt"), value: 30 },
                        { label: t("Every 1 Hour", "M\u1ED7i 1 gi\u1EDD"), value: 60 },
                        { label: t("Every 3 Hours", "M\u1ED7i 3 gi\u1EDD"), value: 180 }
                    ]}
                    onChange={v => {
                        settings.store.weRotationMinutes = Number(v);
                        syncWeRotationTimer();
                    }}
                />
                <ToggleCard settingKey="weRotationShuffle"
                    label={t("Shuffle Rotation", "X\u00E1o tr\u1ED9n khi \u0111\u1ED5i")}
                    desc={t("Pick random non-repeating wallpapers during auto-rotation.", "Ch\u1ECDn ng\u1EABu nhi\u00EAn kh\u00F4ng l\u1EB7p khi t\u1EF1 \u0111\u1ED5i.")}
                    checked={Boolean(s.weRotationShuffle)}
                    onToggle={v => { settings.store.weRotationShuffle = v; }}
                />
                <ToggleCard settingKey="weRotationFavoritesOnly"
                    label={t("Rotate Favorites Only", "Ch\u1EC9 xoay trong M\u1EE5c Y\u00EAu th\u00EDch")}
                    desc={t("Cycle only across wallpapers starred in your library.", "Ch\u1EC9 \u0111\u1ED5i lu\u00E2n phi\u00EAn gi\u1EEFa c\u00E1c h\u00ECnh n\u1EC1n b\u1EA1n \u0111\u00E3 g\u1EAFn sao \u2605.")}
                    checked={Boolean(s.weRotationFavoritesOnly)}
                    onToggle={v => { settings.store.weRotationFavoritesOnly = v; }}
                />
                <SelectCard settingKey="webglFps"
                    label={t("WebGL Frame Rate", "Gi\u1EDBi h\u1EA1n FPS WebGL")}
                    desc={t("Frame rate cap for interactive scenes.", "Gi\u1EDBi h\u1EA1n FPS cho scene WebGL t\u01B0\u01A1ng t\u00E1c.")}
                    value={Number(s.webglFps) || 60}
                    options={[
                        { label: t("60 FPS (Smooth)", "60 FPS (M\u01B0\u1EE3t)"), value: 60 },
                        { label: t("30 FPS (Balanced)", "30 FPS (C\u00E2n b\u1EB1ng)"), value: 30 },
                        { label: t("15 FPS (Power Saver)", "15 FPS (Ti\u1EBFt ki\u1EC7m pin)"), value: 15 }
                    ]}
                    onChange={v => { settings.store.webglFps = Number(v); }}
                />
                <SelectCard settingKey="webglRenderScale"
                    label={t("WebGL Render Scale", "T\u1EF7 l\u1EC7 Render WebGL")}
                    desc={t("Internal canvas resolution multiplier.", "\u0110\u1ED9 ph\u00E2n gi\u1EA3i n\u1ED9i b\u1ED9 c\u1EE7a scene WebGL.")}
                    value={Number(s.webglRenderScale) || 0}
                    options={[
                        { label: t("Auto (Display DPR)", "T\u1EF1 \u0111\u1ED9ng (Theo m\u00E0n h\u00ECnh)"), value: 0 },
                        { label: "0.75x (Eco)", value: 0.75 },
                        { label: "1.0x (Standard HD)", value: 1 },
                        { label: "1.5x (Sharp HiDPI)", value: 1.5 },
                        { label: "2.0x (Ultra)", value: 2 }
                    ]}
                    onChange={v => { settings.store.webglRenderScale = Number(v); }}
                />
                <SelectCard settingKey="webglVideoTexScale"
                    label={t("Video Texture Scale", "T\u1EF7 l\u1EC7 texture video")}
                    desc={t("Resolution scale for video layers inside scenes.", "\u0110\u1ED9 ph\u00E2n gi\u1EA3i texture video b\u00EAn trong scene.")}
                    value={Number(s.webglVideoTexScale) || 0}
                    options={[
                        { label: t("Auto (Adaptive)", "T\u1EF1 \u0111\u1ED9ng"), value: 0 },
                        { label: "1.0x", value: 1 },
                        { label: "0.75x", value: 0.75 },
                        { label: "0.5x", value: 0.5 }
                    ]}
                    onChange={v => { settings.store.webglVideoTexScale = Number(v); }}
                />
                <SelectCard settingKey="webglParticles"
                    label={t("Particle Density", "M\u1EADt \u0111\u1ED9 h\u1EA1t hi\u1EC7u \u1EE9ng")}
                    desc={t("Snow, embers, dust, and bokeh density.", "M\u1EADt \u0111\u1ED9 tuy\u1EBFt, t\u00E0n l\u1EEDa v\u00E0 bokeh.")}
                    value={s.webglParticles || "high"}
                    options={[
                        { label: t("High", "Cao"), value: "high" },
                        { label: t("Medium", "Trung b\u00ECnh"), value: "medium" },
                        { label: t("Low", "Th\u1EA5p"), value: "low" },
                        { label: t("Off", "T\u1EAFt"), value: "off" }
                    ]}
                    onChange={v => { settings.store.webglParticles = v; }}
                />
                <SelectCard settingKey="webglPostProcessing"
                    label={t("Post-Processing & Bloom", "H\u1EADu k\u1EF3 & Bloom")}
                    desc={t("Shader glow and bloom pass quality.", "Ch\u1EA5t l\u01B0\u1EE3ng \u00E1nh s\u00E1ng bloom shader.")}
                    value={s.webglPostProcessing || "high"}
                    options={[
                        { label: t("High", "Cao"), value: "high" },
                        { label: t("Medium", "Trung b\u00ECnh"), value: "medium" },
                        { label: t("Low", "Th\u1EA5p"), value: "low" },
                        { label: t("Off", "T\u1EAFt"), value: "off" }
                    ]}
                    onChange={v => { settings.store.webglPostProcessing = v; }}
                />
                <SelectCard settingKey="webglAntiAliasing"
                    label={t("Anti-Aliasing", "Kh\u1EED r\u0103ng c\u01B0a")}
                    desc={t("Edge smoothing for 3D scene layers.", "L\u00E0m m\u1ECBn c\u1EA1nh trong scene WebGL.")}
                    value={s.webglAntiAliasing || "off"}
                    options={[
                        { label: t("Off (Fastest)", "T\u1EAFt (Nhanh nh\u1EA5t)"), value: "off" },
                        { label: "FXAA", value: "fxaa" },
                        { label: "MSAA 2x", value: "msaa2" }
                    ]}
                    onChange={v => { settings.store.webglAntiAliasing = v; }}
                />
                <ToggleCard settingKey="liveUiGuard" label={t("UI Thread Stall Guard", "B\u1EA3o v\u1EC7 \u0111\u1ED9 m\u01B0\u1EE3t Discord")} desc={t("Briefly throttle WebGL while scrolling fast.", "T\u1EF1 gi\u1EA3m nh\u1ECBp WebGL l\u00FAc cu\u1ED9n chat nhanh.")} checked={Boolean(s.liveUiGuard)} onToggle={v => { settings.store.liveUiGuard = v; }} />
                <ToggleCard settingKey="weAllowScenePreview" label={t("Allow Scene / Web Wallpapers", "Cho ph\u00E9p Scene / Web WE")} desc={t("Enable full shader & HTML wallpaper playback.", "B\u1EADt h\u1ED7 tr\u1EE3 wallpaper Scene & Web g\u1ED1c.")} checked={Boolean(s.weAllowScenePreview)} onToggle={v => { settings.store.weAllowScenePreview = v; }} />
                <ToggleCard settingKey="weAudioSync" label={t("WASAPI Live Audio Sync", "\u0110\u1ED3ng b\u1ED9 nh\u1EA1c WASAPI")} desc={t("Stream real desktop audio spectrum to scenes.", "Truy\u1EC1n ph\u1ED5 \u00E2m thanh Windows v\u00E0o scene.")} checked={Boolean(s.weAudioSync)} onToggle={v => { settings.store.weAudioSync = v; void syncAudioSidecarState(true); }} />
                <ToggleCard settingKey="weMediaSync" label={t("Now Playing Media Sync", "\u0110\u1ED3ng b\u1ED9 b\u00E0i h\u00E1t \u0111ang ph\u00E1t")} desc={t("Forward Spotify / SMTC track & album art.", "G\u1EEDi t\u00EAn b\u00E0i h\u00E1t & \u1EA3nh b\u00ECa v\u00E0o wallpaper.")} checked={Boolean(s.weMediaSync)} onToggle={v => { settings.store.weMediaSync = v; pushCurrentMediaSnapshot(true); }} />
                <AutoPauseSection t={t} />
                <SelectCard settingKey="uiLanguage"
                    label={t("Interface Language", "Ng\u00F4n ng\u1EEF giao di\u1EC7n")}
                    desc={t("Follow Discord locale or lock English / Ti\u1EBFng Vi\u1EC7t.", "Theo ng\u00F4n ng\u1EEF Discord ho\u1EB7c ch\u1ECDn c\u1ED1 \u0111\u1ECBnh Anh / Vi\u1EC7t.")}
                    value={s.uiLanguage || "auto"}
                    options={[
                        { label: t("Auto (Discord Locale)", "T\u1EF1 \u0111\u1ED9ng (Theo Discord)"), value: "auto" },
                        { label: "English", value: "en" },
                        { label: "Ti\u1EBFng Vi\u1EC7t", value: "vi" }
                    ]}
                    onChange={v => { settings.store.uiLanguage = v; }}
                />
            </div>
            </details>

            </WebGlSection>

            <PlaybackSection>
            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("Custom URLs & Paths", "URL T\u00F9y ch\u1EC9nh & \u0110\u01B0\u1EDDng d\u1EABn")}
                </span>
            </div>

            <div className="vc-vw-settings-grid">
                <TextCard settingKey="videoUrl"
                    label={t("Dark / Fallback Video URL", "URL Video T\u1ED1i / M\u1EB7c \u0111\u1ECBnh")}
                    desc={t("Used when not overriding via local file or Wallpaper Engine.", "D\u00F9ng khi kh\u00F4ng b\u1EADt video n\u1ED9i b\u1ED9 ho\u1EB7c Wallpaper Engine.")}
                    value={s.videoUrl || ""}
                    placeholder="https://.../wallpaper.mp4"
                    onChange={v => { settings.store.videoUrl = v; }}
                />
                <TextCard settingKey="lightVideoUrl"
                    label={t("Light Theme Video URL", "URL Video Giao di\u1EC7n S\u00E1ng")}
                    desc={t("Optional separate video URL when Discord uses Light mode.", "T\u00F9y ch\u1ECDn URL ri\u00EAng khi Discord d\u00F9ng ch\u1EBF \u0111\u1ED9 S\u00E1ng.")}
                    value={s.lightVideoUrl || ""}
                    placeholder={t("Leave blank to reuse main URL", "\u0110\u1EC3 tr\u1ED1ng n\u1EBFu d\u00F9ng chung")}
                    onChange={v => { settings.store.lightVideoUrl = v; }}
                />
                <TextCard settingKey="weCustomPath"
                    label={t("Custom Wallpaper Engine Path", "\u0110\u01B0\u1EDDng d\u1EABn Wallpaper Engine ri\u00EAng")}
                    desc={t("Path to wallpaper_engine folder or config.json (blank = Steam auto-detect).", "Tr\u1ECF t\u1EDBi th\u01B0 m\u1EE5c wallpaper_engine ho\u1EB7c config.json.")}
                    value={s.weCustomPath || ""}
                    placeholder="C:\\Program Files (x86)\\Steam\\steamapps\\common\\wallpaper_engine"
                    onChange={v => { settings.store.weCustomPath = v; syncWeAutoWatcher(); }}
                />
                <TextCard settingKey="extraScanPaths"
                    label={t("Extra Scan Folders / Media Paths", "Th\u01B0 M\u1EE5c / \u0110\u01B0\u1EDDng D\u1EABn Qu\u00E9t Th\u00EAm")}
                    desc={t("Additional folders or media files to scan (separated by ';' or newline).", "Th\u00EAm th\u01B0 m\u1EE5c ho\u1EB7c file media b\u1EA5t k\u1EF3 c\u1EA7n qu\u00E9t (ng\u0103n c\u00E1ch b\u1EB1ng ';' ho\u1EB7c xu\u1ED1ng d\u00F2ng).")}
                    value={s.extraScanPaths || ""}
                    placeholder="D:\\Wallpapers; C:\\Users\\...\\Videos"
                    onChange={v => { settings.store.extraScanPaths = v; }}
                />
                <ToggleCard settingKey="crawlAllUserPaths"
                    label={t("Crawl All User Paths", "C\u00E0o To\u00E0n B\u1ED9 Th\u01B0 M\u1EE5c User")}
                    desc={t("Recursively scan Videos, Pictures, Downloads, Desktop, OneDrive, Lively & Sucrose for loose videos and images.", "T\u1EF1 qu\u00E9t \u0111\u1EC7 quy Videos, Pictures, Downloads, Desktop, OneDrive, Lively v\u00E0 Sucrose \u0111\u1EC3 l\u1EA5y to\u00E0n b\u1ED9 video/\u1EA3nh.")}
                    checked={Boolean(s.crawlAllUserPaths)}
                    onToggle={v => { settings.store.crawlAllUserPaths = v; }}
                />
                <div className="vc-vw-setting-card">
                    <div className="vc-vw-setting-head">
                        <span className="vc-vw-setting-title">{t("Browse Scan Folders", "Ch\u1ECDn Th\u01B0 M\u1EE5c T\u1EEB M\u00E1y")}</span>
                    </div>
                    <span className="vc-vw-setting-desc">{t("Pick one or more folders anywhere on your drives to include in Library.", "Ch\u1ECDn th\u01B0 m\u1EE5c tr\u00EAn b\u1EA5t k\u1EF3 \u1ED5 \u0111\u0129a n\u00E0o \u0111\u1EC3 \u0111\u01B0a v\u00E0o th\u01B0 vi\u1EC7n.")}</span>
                    <div className="vc-vw-actions">
                        <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                                if (!Native?.pickWallpaperScanFolders) return;
                                void Native.pickWallpaperScanFolders().then(picked => {
                                    if (!picked?.length) return;
                                    const cur = String(settings.store.extraScanPaths || "")
                                        .split(/[\r\n;]+/)
                                        .map(x => x.trim())
                                        .filter(Boolean);
                                    const merged = [...cur];
                                    for (const p of picked) {
                                        if (!merged.some(x => x.toLowerCase() === p.toLowerCase())) merged.push(p);
                                    }
                                    settings.store.extraScanPaths = merged.join("; ");
                                    showToast({ text: t(`Added ${picked.length} folder(s)`, `\u0110\u00E3 th\u00EAm ${picked.length} th\u01B0 m\u1EE5c`), variant: "success" });
                                });
                            }}
                        >
                            {t("+ Add Folder...", "+ Th\u00EAm Th\u01B0 M\u1EE5c...")}
                        </Button>
                    </div>
                </div>
            </div>

            </PlaybackSection>

            <UpdateDiagnosticsSection>
            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("Cache & Runtime Diagnostics", "B\u1ED9 nh\u1EDB \u0111\u1EC7m & Ch\u1EA9n \u0111o\u00E1n Runtime")}
                </span>
            </div>

            <div className="vc-vw-perf-bar">
                <span className="vc-vw-subcopy">
                    {cacheInfo
                        ? `${t("GPU Snapshots", "\u1EA2nh \u0111\u1EC7m GPU")}: ${cacheInfo.snapshotCount} (${formatBytes(cacheInfo.snapshotBytes)}) | ${t("Workshop Downloads", "T\u1EA3i Workshop")}: ${cacheInfo.workshopCount} (${formatBytes(cacheInfo.workshopBytes)})`
                        : t("Checking cache usage...", "\u0110ang ki\u1EC3m tra dung l\u01B0\u1EE3ng \u0111\u1EC7m...")}
                </span>
                <div className="vc-vw-actions">
                    <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                            if (!Native?.clearVideoWallpaperCache) return;
                            void Native.clearVideoWallpaperCache().then(r => {
                                showToast({
                                    text: `${t("Cleared decoded & snapshot cache", "\u0110\u00E3 d\u1ECDn s\u1EA1ch b\u1ED9 nh\u1EDB \u0111\u1EC7m")} (${r?.snapshotsRemoved ?? 0})`,
                                    variant: "success"
                                });
                                void refreshCacheInfo();
                            });
                        }}
                    >
                        {t("Clear Cache", "D\u1ECDn Cache")}
                    </Button>
                    <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                            void syncAudioSidecarState(true).then(() => {
                                showToast({ text: t("Refreshed WASAPI audio sidecar", "\u0110\u00E3 l\u00E0m m\u1EDBi WASAPI sidecar"), variant: "default" });
                            });
                        }}
                    >
                        {t("Restart WASAPI Audio", "Kh\u1EDFi \u0111\u1ED9ng l\u1EA1i WASAPI")}
                    </Button>
                        <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                                const shell = getStandaloneShellInfo();
                                const live = getSnapshot();
                                const source = live.weOverride?.title || live.localMeta?.name || live.activeSource || settings.store.videoUrl || "None";
                                const mode = live.weOverride?.isWebWallGl
                                    ? "Live WebGL"
                                    : live.weOverride?.weType || (live.localMeta ? "Local video" : "Video URL");
                                const wasapi = !live.audioSyncAvailable
                                    ? "Unavailable"
                                    : live.audioSyncRunning ? "Running" : "Available, stopped";
                                const lines = [
                                    `VideoWallpaper v${VW_PLUGIN_VERSION}`,
                                    `Wallpaper: ${source}`,
                                    `Mode: ${mode}`,
                                    `Resolution: ${live.resolution || "Unknown"}`,
                                    `Live FPS: ${live.liveFps === null ? "Unknown" : live.liveFps}`,
                                    `GPU adapter: ${vwState.gpuAdapterSummary || "Unknown"}`,
                                    `WASAPI: ${wasapi}`,
                                    `Standalone shell: ${shell.active ? "Active" : "Inactive"} (${shell.mode})`
                                ];
                                void copyTextToClipboard(lines.join("\n")).then(() => {
                                    showToast({ text: t("Diagnostics copied", "\u0110\u00E3 sao ch\u00E9p ch\u1EA9n \u0111o\u00E1n"), variant: "success" });
                                }).catch(() => {
                                    showToast({ text: t("Could not copy diagnostics", "Kh\u00F4ng th\u1EC3 sao ch\u00E9p ch\u1EA9n \u0111o\u00E1n"), variant: "critical" });
                                });
                            }}
                        >
                            {t("Copy Diagnostics", "Sao ch\u00E9p ch\u1EA9n \u0111o\u00E1n")}
                        </Button>
                </div>
            </div>

            <div className="vc-vw-studio-section">
                <div className="vc-vw-studio-header">
                    <div>
                        <div className="vc-vw-studio-title">{t(`Auto-Updater & Release (v${VW_PLUGIN_VERSION})`, `T\u1EF1 \u0110\u1ED9ng C\u1EADp Nh\u1EADt (v${VW_PLUGIN_VERSION})`)}</div>
                        <div className="vc-vw-studio-desc">
                            {vwState.updateInfo?.hasUpdate
                                ? t(
                                    `New version v${vwState.updateInfo.latestVersion} is ready (${vwState.updateInfo.publishedAt?.slice(0, 10) || "latest"}). Click below to sync, rebuild, and restart Discord automatically.`,
                                    `C\u00F3 b\u1EA3n m\u1EDBi v${vwState.updateInfo.latestVersion} (${vwState.updateInfo.publishedAt?.slice(0, 10) || "latest"}). B\u1EA5m b\u00EAn d\u01B0\u1EDBi \u0111\u1EC3 t\u1EA3i, build l\u1EA1i v\u00E0 kh\u1EDFi \u0111\u1ED9ng l\u1EA1i Discord t\u1EF1 \u0111\u1ED9ng.`
                                )
                                : t(
                                    "Checks GitHub Releases automatically, updates Theme & Audio Sidecar, and rebuilds your Equicord plugin.",
                                    "T\u1EF1 ki\u1EC3m tra GitHub Releases, c\u1EADp nh\u1EADt Theme & WASAPI Sidecar, r\u1ED3i t\u1EF1 build l\u1EA1i plugin Equicord."
                                )}
                        </div>
                    </div>
                </div>
                <ToggleCard settingKey="autoCheckUpdates"
                    label={t("Auto Check Updates on Startup", "T\u1EF1 Ki\u1EC3m Tra B\u1EA3n M\u1EDBi Khi M\u1EDF Discord")}
                    desc={t("Check GitHub Releases silently 8s after launch and show an update banner when ready.", "T\u1EF1 \u0111\u1ED9ng ki\u1EC3m tra GitHub Releases sau khi m\u1EDF Discord 8s.")}
                    checked={settings.store.autoCheckUpdates !== false}
                    onToggle={v => { settings.store.autoCheckUpdates = v; }}
                />
                <ToggleCard settingKey="autoInstallUpdates"
                    label={t("Auto Install Updates Silently", "T\u1EF1 C\u00E0i \u0110\u1EB7t Khi C\u00F3 B\u1EA3n M\u1EDBi")}
                    desc={t("Automatically download, rebuild Equicord, and relaunch Discord without asking first.", "T\u1EF1 \u0111\u1ED9ng t\u1EA3i b\u1EA3n c\u1EADp nh\u1EADt, build l\u1EA1i Equicord v\u00E0 kh\u1EDFi \u0111\u1ED9ng l\u1EA1i Discord.")}
                    checked={Boolean(settings.store.autoInstallUpdates)}
                    onToggle={v => { settings.store.autoInstallUpdates = v; }}
                />
                <TextCard settingKey="equicordDir"
                    label={t("Equicord Source Folder Override", "Th\u01B0 M\u1EE5c M\u00E3 Ngu\u1ED3n Equicord")}
                    desc={t("Optional path to your local Equicord clone for in-place source rebuilds (leave empty for auto-detect).", "\u0110\u01B0\u1EDDng d\u1EABn th\u01B0 m\u1EE5c Equicord \u0111\u1EC3 t\u1EF1 build l\u1EA1i (\u0111\u1EC3 tr\u1ED1ng \u0111\u1EC3 t\u1EF1 nh\u1EADn di\u1EC7n).")}
                    value={settings.store.equicordDir || ""}
                    placeholder="C:\\path\\to\\Equicord"
                    onChange={v => { settings.store.equicordDir = v; }}
                />
                <div className="vc-vw-studio-btnrow">
                    <Button
                        variant="secondary"
                        size="xs"
                        disabled={vwState.updateInProgress}
                        onClick={() => void checkPluginUpdate(false)}
                    >
                        {t("Check for Updates", "Ki\u1EC3m Tra B\u1EA3n M\u1EDBi")}
                    </Button>
                    <Button
                        variant={vwState.updateInfo?.hasUpdate ? "primary" : "secondary"}
                        size="xs"
                        disabled={vwState.updateInProgress}
                        onClick={() => void installPluginUpdate()}
                    >
                        {vwState.updateInProgress
                            ? t("Updating...", "\u0110ang c\u1EADp nh\u1EADt...")
                            : vwState.updateInfo?.hasUpdate
                                ? t(`Update to v${vwState.updateInfo.latestVersion} & Restart`, `C\u1EADp Nh\u1EADt L\u00EAn v${vwState.updateInfo.latestVersion}`)
                                : t("Reinstall / Sync Latest", "C\u00E0i L\u1EA1i / \u0110\u1ED3ng B\u1ED9 M\u1EDBi Nh\u1EA5t")}
                    </Button>
                </div>
                <VersionSwitcherCard t={t} />
            </div>
            </UpdateDiagnosticsSection>
        </div>
    );
}

let cachedMemoEngineSettingsTab: React.ComponentType<React.ComponentProps<typeof EngineSettingsTab>> | null = null;
export function getMemoEngineSettingsTab() {
    return cachedMemoEngineSettingsTab || (cachedMemoEngineSettingsTab = React.memo(EngineSettingsTab, (prev, next) =>
        prev.t === next.t
        && prev.snap.uiSignature === next.snap.uiSignature
        && prev.snap.weStatus.monitor === next.snap.weStatus.monitor
        && prev.snap.weStatus.monitors.join("\u0000") === next.snap.weStatus.monitors.join("\u0000")
    ));
}

interface PreparedWorkshopItem {
    item: SteamWorkshopItem;
    searchText: string;
    kind: string;
    localFolderLower: string;
    displaySize: string;
}

function WorkshopResultCard({
    prepared,
    state,
    t,
    onApply,
    onDelete
}: {
    prepared: PreparedWorkshopItem;
    state?: SteamWorkshopDownloadState;
    t: TranslateFn;
    onApply: (item: SteamWorkshopItem) => void;
    onDelete: (item: SteamWorkshopItem) => void;
}) {
    const { item } = prepared;
    const isManagedLocal = Boolean(item.isInstalled && prepared.localFolderLower.includes("videowallpaper"));
    const isInstalled = item.isInstalled || state === "installed";
    const btnLabel = isInstalled
        ? t("Apply", "\u00C1p d\u1EE5ng")
        : state === "busy"
            ? "..."
            : state === "downloading"
                ? t("Steam DL...", "Steam \u0111ang t\u1EA3i...")
                : state === "waiting"
                    ? t("Waiting Steam", "Ch\u1EDD Subscribe")
                    : item.hasDirectFileUrl
                        ? t("Download", "T\u1EA3i tr\u1EF1c ti\u1EBFp")
                        : t("Get via Steam", "T\u1EA3i qua Steam");

    return (
        <div className="vc-vw-ws-card" data-installed={isInstalled}>
            <div className="vc-vw-we-thumb-wrap">
                {item.previewUrl && (
                    <img className="vc-vw-we-thumb" src={item.previewUrl} alt="" loading="lazy" decoding="async" />
                )}
                <span className="vc-vw-we-kind" data-kind={prepared.kind}>
                    {isInstalled ? t("SAVED", "\u0110\u00C3 C\u00D3") : item.weType.toUpperCase()}
                </span>
            </div>
            <div className="vc-vw-ws-body">
                <span className="vc-vw-lib-name" title={item.title}>{item.title}</span>
                <span className="vc-vw-ws-sub">{prepared.displaySize}#{item.id}</span>
                <div className="vc-vw-ws-actions">
                    <Button
                        variant={isInstalled ? "positive" : state ? "secondary" : "primary"}
                        size="xs"
                        onClick={() => onApply(item)}
                    >
                        {btnLabel}
                    </Button>
                    {isManagedLocal && (
                        <Button variant="dangerSecondary" size="xs" onClick={() => onDelete(item)}>
                            x
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
}

let cachedMemoWorkshopCard: React.ComponentType<React.ComponentProps<typeof WorkshopResultCard>> | null = null;
function getMemoWorkshopCard() {
    return cachedMemoWorkshopCard || (cachedMemoWorkshopCard = React.memo(WorkshopResultCard));
}

function WorkshopSearchInput({
    t,
    value,
    loading,
    onSearch
}: {
    t: TranslateFn;
    value: string;
    loading: boolean;
    onSearch: (query: string) => void;
}) {
    const [draft, setDraft] = React.useState(value);
    React.useEffect(() => setDraft(value), [value]);
    const submit = () => onSearch(draft);
    return (
        <div className="vc-vw-search-control" style={{ display: "flex", gap: 6, flex: "1 1 280px", minWidth: 0 }}>
            <input
                className="vc-vw-name-input"
                type="text"
                placeholder={t("Keyword, Workshop ID, or steamcommunity.com URL...", "T\u1EEB kh\u00F3a, Workshop ID ho\u1EB7c link Steam...")}
                value={draft}
                style={{ flex: 1, minWidth: 0 }}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") submit(); }}
            />
            <button
                type="button"
                className="vc-vw-search-clear"
                aria-label={t("Clear search", "X\u00F3a t\u00ECm ki\u1EBFm")}
                title={t("Clear search", "X\u00F3a t\u00ECm ki\u1EBFm")}
                disabled={!draft}
                style={{ border: 0, background: "transparent", color: "inherit", cursor: draft ? "pointer" : "default", fontSize: 18, width: 24 }}
                onClick={() => {
                    setDraft("");
                    onSearch("");
                }}
            >
                x
            </button>
            <Button variant="primary" size="xs" onClick={submit}>
                {loading ? "..." : t("Search", "T\u00ECm")}
            </Button>
        </div>
    );
}

/** Online Steam Workshop browser and direct downloader / Steam auto-importer for Wallpaper Engine. */
export function SteamWorkshopTab({
    t,
    s: _settingsSnapshot,
    onLibraryUpdated
}: {
    t: TranslateFn;
    s: VwSettingsSnapshot;
    onLibraryUpdated: () => Promise<void>;
}) {
    const s = settings.use(["weCustomPath", "weMonitor"]);
    void _settingsSnapshot;
    const [query, setQuery] = React.useState("");
    const [sort, setSort] = React.useState<SteamWorkshopSort>("trend");
    const [wsTag, setWsTag] = React.useState("");
    const [page, setPage] = React.useState(1);
    const [loading, setLoading] = React.useState(false);
    const [items, setItems] = React.useState<SteamWorkshopItem[]>([]);
    const [errorMsg, setErrorMsg] = React.useState("");
    const [dlState, setDlState] = React.useState<Record<string, SteamWorkshopDownloadState>>(() =>
        Object.fromEntries(Object.entries(getSteamWorkshopDownloadStates()).map(([id, info]) => [id, info.state]))
    );
    const [steamCmdInfo, setSteamCmdInfo] = React.useState<SteamCmdStatusResult | null>(null);
    const [steamCmdBusy, setSteamCmdBusy] = React.useState(false);
    const [showSteamCmdAuth, setShowSteamCmdAuth] = React.useState(false);
    const [steamUser, setSteamUser] = React.useState("");
    const [steamPass, setSteamPass] = React.useState("");
    const [steamGuard, setSteamGuard] = React.useState("");
    const [qrState, setQrState] = React.useState<DepotQrState | null>(null);
    const loadedOnceRef = React.useRef(false);
    const searchReqSeq = React.useRef(0);

    const refreshSteamCmdInfo = React.useCallback(async () => {
        if (!Native?.getSteamCmdInfo) return;
        try {
            const info = await Native.getSteamCmdInfo();
            if (info) {
                setSteamCmdInfo(info);
                if (info.cachedUser && !steamUser) setSteamUser(info.cachedUser);
            }
        } catch {}
    }, [steamUser]);

    React.useEffect(() => {
        void refreshSteamCmdInfo();
    }, []);

    React.useEffect(() => {
        if (!qrState || (qrState.status !== "starting" && qrState.status !== "qr_ready")) return;
        const timer = window.setInterval(() => {
            if (!Native?.getSteamWorkshopQrLoginStatus) return;
            void Native.getSteamWorkshopQrLoginStatus().then(next => {
                if (!next) return;
                setQrState(next);
                if (next.status === "authenticated") {
                    setShowSteamCmdAuth(false);
                    void refreshSteamCmdInfo();
                    showToast({ text: next.message || t("Steam QR signed in!", "\u0110\u0103ng nh\u1EADp QR Steam th\u00E0nh c\u00F4ng!"), variant: "success" });
                }
            }).catch(() => {});
        }, 1200);
        return () => window.clearInterval(timer);
    }, [qrState?.status, refreshSteamCmdInfo, t]);

    const runSearch = React.useCallback(async (targetPage = page, targetSort = sort, targetTag = wsTag, targetQuery = query) => {
        const requestId = ++searchReqSeq.current;
        if (!Native?.browseSteamWorkshop) {
            setErrorMsg(t("Native bridge unavailable (rebuild Equicord Desktop).", "Native bridge kh\u00F4ng kh\u1EA3 d\u1EE5ng (c\u1EA7n build l\u1EA1i Equicord Desktop)."));
            return;
        }
        setLoading(true);
        setErrorMsg("");
        try {
            const res = await Native.browseSteamWorkshop(targetQuery, targetSort, targetPage, s.weCustomPath, targetTag);
            if (requestId !== searchReqSeq.current) return;
            if (!res?.ok) {
                setErrorMsg(res?.error || t("Failed to reach Steam Workshop.", "Kh\u00F4ng k\u1EBFt n\u1ED1i \u0111\u01B0\u1EE3c Steam Workshop."));
            } else {
                setItems(res.items || []);
                setPage(res.page || targetPage);
            }
        } catch (err) {
            if (requestId === searchReqSeq.current) setErrorMsg(String(err));
        } finally {
            if (requestId === searchReqSeq.current) setLoading(false);
        }
    }, [query, sort, wsTag, page, s.weCustomPath, t]);

    React.useEffect(() => {
        if (!loadedOnceRef.current) {
            loadedOnceRef.current = true;
            void runSearch(1, sort);
        }
        return () => {
            searchReqSeq.current++;
        };
    }, []);

    const refreshDownloadState = React.useCallback(() => {
        const next = Object.fromEntries(Object.entries(getSteamWorkshopDownloadStates()).map(([id, info]) => [id, info.state]));
        setDlState(prev => {
            const prevKeys = Object.keys(prev);
            const nextKeys = Object.keys(next);
            if (prevKeys.length === nextKeys.length && nextKeys.every(id => prev[id] === next[id])) return prev;
            return next;
        });
    }, []);

    React.useEffect(() => {
        statusListeners.add(refreshDownloadState);
        refreshDownloadState();
        return () => { statusListeners.delete(refreshDownloadState); };
    }, [refreshDownloadState]);

    const applyInstalledFolder = React.useCallback(async (folderPath: string, itemTitle?: string) => {
        if (!Native?.resolveWallpaperEngineMediaUrl) return;
        const resolved = await Native.resolveWallpaperEngineMediaUrl(folderPath, s.weCustomPath, s.weMonitor);
        if (resolved?.ok && resolved.item) {
            await applyWallpaperEngineItem(resolved.item, false);
            await onLibraryUpdated();
            showToast({
                text: `${t("Applied downloaded wallpaper", "\u0110\u00E3 t\u1EA3i & \u00E1p d\u1EE5ng")}: ${itemTitle || resolved.item.title}`,
                variant: "success"
            });
        }
    }, [s.weCustomPath, s.weMonitor, onLibraryUpdated, t]);

    const handleDownloadOrApply = React.useCallback(async (item: SteamWorkshopItem) => {
        if (item.isInstalled && item.localFolder) {
            await applyInstalledFolder(item.localFolder, item.title);
            return;
        }
        const watched = getSteamWorkshopDownloadStates()[item.id];
        if (watched?.state === "installed" && watched.folderPath) {
            await applyInstalledFolder(watched.folderPath, item.title);
            return;
        }
        if (!Native?.downloadSteamWorkshopWallpaper) return;
        setDlState(prev => ({ ...prev, [item.id]: "busy" }));
        try {
            const mode = steamCmdInfo?.installed ? "steamcmd" : "auto";
            const res = await Native.downloadSteamWorkshopWallpaper(item.id, s.weCustomPath, mode);
            if (res?.ok && res.status === "installed" && res.folderPath) {
                setDlState(prev => {
                    const next = { ...prev };
                    delete next[item.id];
                    return next;
                });
                setItems(prev => prev.map(x => (x.id === item.id ? { ...x, isInstalled: true, localFolder: res.folderPath } : x)));
                await applyInstalledFolder(res.folderPath, item.title);
            } else if (res?.status === "needs_login") {
                setDlState(prev => {
                    const next = { ...prev };
                    delete next[item.id];
                    return next;
                });
                setShowSteamCmdAuth(true);
                showToast({
                    text: res.error || t(
                        "Valve blocks anonymous SteamCMD on App 431960. Sign in once below (no Steam window needed) or use Open in Steam.",
                        "Valve ch\u1EB7n t\u1EA3i \u1EA9n danh cho App 431960. H\u00E3y \u0111\u0103ng nh\u1EADp SteamCMD 1 l\u1EA7n b\u00EAn tr\u00EAn (kh\u00F4ng c\u1EA7n m\u1EDF Steam) ho\u1EB7c m\u1EDF Steam."
                    ),
                    variant: "default"
                });
            } else if (res?.ok && res.status === "waiting_steam") {
                setDlState(prev => ({ ...prev, [item.id]: "waiting" }));
                showToast({
                    text: t(
                        "Opened in Steam - click Subscribe and Discord will auto-import & apply as soon as it finishes downloading.",
                        "\u0110\u00E3 m\u1EDF trong Steam - b\u1EA5m Subscribe, plugin s\u1EBD t\u1EF1 nh\u1EADp & \u00E1p d\u1EE5ng ngay khi Steam t\u1EA3i xong."
                    ),
                    variant: "default"
                });
                watchSteamWorkshopDownload(item.id, item.title, s.weCustomPath);
            } else {
                setDlState(prev => {
                    const next = { ...prev };
                    delete next[item.id];
                    return next;
                });
                showToast({ text: res?.error || t("Download failed", "T\u1EA3i th\u1EA5t b\u1EA1i"), variant: "critical" });
            }
        } catch (err) {
            setDlState(prev => {
                const next = { ...prev };
                delete next[item.id];
                return next;
            });
            showToast({ text: String(err), variant: "critical" });
        }
    }, [s.weCustomPath, steamCmdInfo?.installed, applyInstalledFolder, t]);

    const handleDelete = React.useCallback((item: SteamWorkshopItem) => {
        if (!Native?.deleteDownloadedWorkshopItem) return;
        void Native.deleteDownloadedWorkshopItem(item.id).then(r => {
            if (r?.ok) {
                clearSteamWorkshopDownloadState(item.id);
                setItems(prev => prev.map(x => (x.id === item.id ? { ...x, isInstalled: false, localFolder: undefined } : x)));
                void onLibraryUpdated();
            } else if (r?.error) {
                showToast({ text: r.error, variant: "critical" });
            }
        });
    }, [onLibraryUpdated]);

    const preparedItems = React.useMemo(() => items.map(item => ({
        item,
        searchText: `${item.title} ${item.id}`.toLowerCase(),
        kind: item.weType === "video" ? "video" : item.weType === "web" ? "web" : "image",
        localFolderLower: item.localFolder?.toLowerCase() || "",
        displaySize: item.fileSize > 0 ? `${formatBytes(item.fileSize)} | ` : ""
    })), [items]);

    const lang = getUiLang();

    return (
        <div className="vc-vw-surface">
            <div className="vc-vw-we-head">
                <div className="vc-vw-we-status">
                    <span className="vc-vw-we-title">
                        {t("Steam Workshop Browser (App 431960)", "Duy\u1EC7t & T\u1EA3i t\u1EEB Steam Workshop (App 431960)")}
                    </span>
                    <span className="vc-vw-we-sub">
                        {t(
                            "Direct CDN items download instantly. For SteamPipe items without Steam open (Win/macOS/Linux), enable DepotDownloader + QR login below.",
                            "Item CDN t\u1EA3i tr\u1EF1c ti\u1EBFp. V\u1EDBi item SteamPipe kh\u00F4ng c\u1EA7n m\u1EDF app Steam (Win/macOS/Linux), h\u00E3y b\u1EADt DepotDownloader & Qu\u00E9t m\u00E3 QR b\u00EAn d\u01B0\u1EDBi."
                        )}
                    </span>
                </div>
                <div className="vc-vw-actions">
                    {!steamCmdInfo?.installed ? (
                        <Button
                            variant="secondary"
                            size="xs"
                            disabled={steamCmdBusy}
                            onClick={() => {
                                if (!Native?.installHeadlessSteamCmd) return;
                                setSteamCmdBusy(true);
                                void Native.installHeadlessSteamCmd().then(res => {
                                    setSteamCmdInfo(res);
                                    if (res?.ok && res.installed) {
                                        setShowSteamCmdAuth(true);
                                        showToast({ text: t("DepotDownloader ready!", "DepotDownloader \u0111\u00E3 s\u1EB5n s\u00E0ng!"), variant: "success" });
                                    } else {
                                        showToast({ text: res?.error || t("Setup failed", "C\u00E0i \u0111\u1EB7t th\u1EA5t b\u1EA1i"), variant: "critical" });
                                    }
                                }).finally(() => setSteamCmdBusy(false));
                            }}
                        >
                            {steamCmdBusy ? t("Downloading Engine...", "\u0110ang t\u1EA3i DepotDownloader...") : t("Setup Cross-OS Downloader", "C\u00E0i B\u1ED9 T\u1EA3i Workshop")}
                        </Button>
                    ) : (
                        <>
                            <span className="vc-vw-chip">
                                {steamCmdInfo.hasCachedLogin
                                    ? `${steamCmdInfo.backend === "steamcmd" ? "SteamCMD" : "DepotDownloader"}: ${steamCmdInfo.cachedUser}`
                                    : t("Engine Ready (Sign In / QR 1x)", "S\u1EB5n s\u00E0ng (Qu\u00E9t QR / \u0110\u0103ng nh\u1EADp 1 l\u1EA7n)")}
                            </span>
                            <Button variant="secondary" size="xs" onClick={() => setShowSteamCmdAuth(v => !v)}>
                                {steamCmdInfo.hasCachedLogin ? t("Account", "T\u00E0i kho\u1EA3n") : t("Sign In / QR", "\u0110\u0103ng Nh\u1EADp / QR")}
                            </Button>
                        </>
                    )}
                </div>
            </div>

            {showSteamCmdAuth && (
                <div className="vc-vw-setting-card">
                    <div className="vc-vw-setting-head">
                        <span className="vc-vw-setting-title">
                            {t("Steam Workshop Session (QR or Account)", "Phi\u00EAn \u0110\u0103ng Nh\u1EADp Workshop (Qu\u00E9t QR ho\u1EB7c T\u00E0i Kho\u1EA3n)")}
                        </span>
                        <div className="vc-vw-actions">
                            {Native?.startSteamWorkshopQrLogin && (
                                <Button
                                    variant="secondary"
                                    size="xs"
                                    disabled={steamCmdBusy}
                                    onClick={() => {
                                        if (qrState?.status === "qr_ready" || qrState?.status === "starting") {
                                            void Native?.cancelSteamWorkshopQrLogin?.().then(setQrState);
                                        } else {
                                            void Native?.startSteamWorkshopQrLogin?.().then(setQrState);
                                        }
                                    }}
                                >
                                    {qrState?.status === "qr_ready" || qrState?.status === "starting"
                                        ? t("Cancel QR", "H\u1EE7y QR")
                                        : t("Sign In via Steam QR", "Qu\u00E9t M\u00E3 QR Steam")}
                                </Button>
                            )}
                            {steamCmdInfo?.hasCachedLogin && (
                                <Button
                                    variant="dangerSecondary"
                                    size="xs"
                                    disabled={steamCmdBusy}
                                    onClick={() => {
                                        if (!Native?.logoutSteamCmd) return;
                                        setSteamCmdBusy(true);
                                        void Native.logoutSteamCmd().then(res => {
                                            setSteamCmdInfo(res);
                                            showToast({ text: t("Cleared cached Steam session", "\u0110\u00E3 x\u00F3a phi\u00EAn \u0111\u0103ng nh\u1EADp Steam"), variant: "default" });
                                        }).finally(() => setSteamCmdBusy(false));
                                    }}
                                >
                                    {t("Sign Out", "\u0110\u0103ng Xu\u1EA5t")}
                                </Button>
                            )}
                        </div>
                    </div>
                    {qrState && (qrState.status === "starting" || qrState.status === "qr_ready" || qrState.status === "error") && (
                        <div className="vc-vw-qr-wrap">
                            {qrState.qrLines.length > 0 ? (
                                <pre className="vc-vw-qr-box">{qrState.qrLines.join("\n")}</pre>
                            ) : (
                                <span className="vc-vw-setting-desc">{qrState.error || qrState.message}</span>
                            )}
                            <span className="vc-vw-setting-desc">
                                {qrState.status === "qr_ready"
                                    ? t("Open Steam Mobile App -> Guard -> Scan QR Code above.", "M\u1EDF app Steam tr\u00EAn \u0111i\u1EC7n tho\u1EA1i -> Guard -> Qu\u00E9t m\u00E3 QR \u1EDF tr\u00EAn.")
                                    : (qrState.error || qrState.message)}
                            </span>
                        </div>
                    )}
                    <span className="vc-vw-setting-desc">
                        {t(
                            "Password is never stored by Discord; Valve steamcmd.exe saves an encrypted token once in config.vdf so future downloads run silently without opening Steam.",
                            "M\u1EADt kh\u1EA9u kh\u00F4ng bao gi\u1EDD \u0111\u01B0\u1EE3c l\u01B0u trong Discord; steamcmd.exe c\u1EE7a Valve ch\u1EC9 l\u01B0u token m\u00E3 h\u00F3a 1 l\u1EA7n trong config.vdf \u0111\u1EC3 l\u1EA7n sau t\u1EA3i ng\u1EA7m kh\u00F4ng c\u1EA7n m\u1EDF app Steam."
                        )}
                    </span>
                    <div className="vc-vw-actions">
                        <input
                            className="vc-vw-prop-input"
                            type="text"
                            placeholder={t("Steam username", "T\u00EAn \u0111\u0103ng nh\u1EADp Steam")}
                            value={steamUser}
                            onChange={e => setSteamUser(e.target.value)}
                        />
                        <input
                            className="vc-vw-prop-input"
                            type="password"
                            placeholder={t("Password (not stored)", "M\u1EADt kh\u1EA9u (kh\u00F4ng l\u01B0u)")}
                            value={steamPass}
                            onChange={e => setSteamPass(e.target.value)}
                        />
                        <input
                            className="vc-vw-prop-input"
                            type="text"
                            placeholder={t("Steam Guard code (if needed)", "M\u00E3 Steam Guard (n\u1EBFu c\u00F3)")}
                            value={steamGuard}
                            onChange={e => setSteamGuard(e.target.value)}
                        />
                        <Button
                            variant="primary"
                            size="xs"
                            disabled={steamCmdBusy || !steamUser.trim()}
                            onClick={() => {
                                if (!Native?.loginSteamCmd) return;
                                setSteamCmdBusy(true);
                                void Native.loginSteamCmd(steamUser.trim(), steamPass, steamGuard.trim()).then(res => {
                                    setSteamCmdInfo(res);
                                    setSteamPass("");
                                    if (res?.ok && res.hasCachedLogin) {
                                        setSteamGuard("");
                                        setShowSteamCmdAuth(false);
                                        showToast({ text: t("SteamCMD signed in! You can now download without Steam.", "\u0110\u0103ng nh\u1EADp SteamCMD th\u00E0nh c\u00F4ng! Gi\u1EDD t\u1EA3i Workshop kh\u00F4ng c\u1EA7n m\u1EDF Steam."), variant: "success" });
                                    } else {
                                        showToast({ text: res?.error || t("Login failed", "\u0110\u0103ng nh\u1EADp th\u1EA5t b\u1EA1i"), variant: res?.needsSteamGuard ? "default" : "critical" });
                                    }
                                }).finally(() => setSteamCmdBusy(false));
                            }}
                        >
                            {steamCmdBusy ? t("Signing in...", "\u0110ang \u0111\u0103ng nh\u1EADp...") : t("Sign In SteamCMD", "\u0110\u0103ng Nh\u1EADp")}
                        </Button>
                    </div>
                </div>
            )}

            <div className="vc-vw-we-toolbar">
                <WorkshopSearchInput
                    t={t}
                    value={query}
                    loading={loading}
                    onSearch={nextQuery => {
                        setQuery(nextQuery);
                        void runSearch(1, sort, wsTag, nextQuery);
                    }}
                />
                <div className="vc-vw-segmented">
                    {([
                        ["trend", lang === "vi" ? "Th\u1ECBnh h\u00E0nh" : "Trending"],
                        ["toprated", lang === "vi" ? "Top \u0111\u00E1nh gi\u00E1" : "Top Rated"],
                        ["totaluniquesubscribers", lang === "vi" ? "Ph\u1ED5 bi\u1EBFn" : "Most Sub"],
                        ["mostrecent", lang === "vi" ? "M\u1EDBi nh\u1EA5t" : "Newest"]
                    ] as const).map(([val, lbl]) => (
                        <button
                            key={val}
                            type="button"
                            className="vc-vw-seg-btn"
                            data-active={sort === val}
                            onClick={() => {
                                setSort(val);
                                void runSearch(1, val, wsTag);
                            }}
                        >
                            {lbl}
                        </button>
                    ))}
                </div>
            </div>

            <div className="vc-vw-tag-row">
                {([
                    ["", t("All Types", "M\u1ECDi lo\u1EA1i")],
                    ["Scene", "Scene"],
                    ["Video", "Video"],
                    ["Web", "Web"],
                    ["3840 x 2160", "4K"],
                    ["Audio responsive", t("Audio Responsive", "Nh\u1EA3y theo nh\u1EA1c")],
                    ["Anime", "Anime"],
                    ["Cyberpunk", "Cyberpunk"]
                ] as const).map(([tagVal, tagLbl]) => (
                    <button
                        key={tagLbl}
                        type="button"
                        className="vc-vw-tag-chip"
                        data-active={wsTag === tagVal}
                        onClick={() => {
                            const nextTag = wsTag === tagVal ? "" : tagVal;
                            setWsTag(nextTag);
                            void runSearch(1, sort, nextTag);
                        }}
                    >
                        {tagLbl}
                    </button>
                ))}
            </div>

            {errorMsg && <div className="vc-vw-empty-box"><span>{errorMsg}</span></div>}

            {items.length > 0 ? (
                <div className="vc-vw-we-grid vc-vw-scroll">
                    {preparedItems.map(prepared => {
                        const CardComp = getMemoWorkshopCard();
                        return (
                            <CardComp
                                key={prepared.item.id}
                                prepared={prepared}
                                state={dlState[prepared.item.id]}
                                t={t}
                                onApply={handleDownloadOrApply}
                                onDelete={handleDelete}
                            />
                        );
                    })}
                </div>
            ) : (
                !errorMsg && (
                    <div className="vc-vw-empty-box">
                        <span>{loading ? t("Loading Steam Workshop...", "\u0110ang t\u1EA3i Steam Workshop...") : t("No Workshop items found.", "Kh\u00F4ng t\u00ECm th\u1EA5y h\u00ECnh n\u1EC1n n\u00E0o.")}</span>
                    </div>
                )
            )}

            <div className="vc-vw-we-toolbar">
                <Button variant="secondary" size="xs" onClick={() => { if (page > 1) void runSearch(page - 1, sort, wsTag); }}>
                    {t("Prev Page", "Trang tr\u01B0\u1EDBc")}
                </Button>
                <span className="vc-vw-subcopy">{t("Page", "Trang")} {page}</span>
                <Button variant="secondary" size="xs" onClick={() => void runSearch(page + 1, sort, wsTag)}>
                    {t("Next Page", "Trang sau")}
                </Button>
            </div>
        </div>
    );
}

let cachedMemoSteamWorkshopTab: React.ComponentType<React.ComponentProps<typeof SteamWorkshopTab>> | null = null;
export function getMemoSteamWorkshopTab() {
    return cachedMemoSteamWorkshopTab || (cachedMemoSteamWorkshopTab = React.memo(SteamWorkshopTab, (prev, next) =>
        prev.t === next.t
        && prev.s.weCustomPath === next.s.weCustomPath
        && prev.s.weMonitor === next.s.weMonitor
        && prev.onLibraryUpdated === next.onLibraryUpdated
    ));
}
