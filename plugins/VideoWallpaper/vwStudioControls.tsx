/*
 * Equicord UserPlugin: VideoWallpaper (Inline Settings & Optics Studio Controls)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { React } from "@webpack/common";
import type { SteamWorkshopItem, SteamWorkshopSort } from "./native";
import { getUiLang, showToast } from "./vwI18n";
import {
    ensureSdfSvgLenses,
    removeSdfSvgLenses,
    syncDynamicAccent,
    syncGlassMaterialVars,
    syncStandaloneShellState
} from "./vwGlass";
import { pushCurrentMediaSnapshot, syncAudioSidecarState, syncSceneFrameState } from "./vwMediaBridge";
import { settings, type VwSettingsSnapshot } from "./vwSettings";
import { clearFxVisuals } from "./vwInteraction";
import { updatePlaybackState } from "./vwStage";
import { formatBytes, vwState } from "./vwState";
import { Native, VW_PLUGIN_VERSION, type StatusSnapshot } from "./vwTypes";
import {
    applyWallpaperEngineItem,
    checkPluginUpdate,
    installPluginUpdate,
    reapplyCurrentWeWallpaper,
    resetVisualFilters,
    syncFromWallpaperEngine,
    syncWeAutoWatcher,
    syncWeRotationTimer
} from "./vwWeManager";

type TranslateFn = (en: string, vi: string) => string;

interface RangeCardProps {
    label: string;
    desc: string;
    value: number;
    min: number;
    max: number;
    step: number;
    decimals?: number;
    suffix?: string;
    onChange: (v: number) => void;
}

function RangeCard({ label, desc, value, min, max, step, decimals = 2, suffix = "", onChange }: RangeCardProps) {
    const safeVal = Number.isFinite(value) ? value : min;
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
    onToggle: (next: boolean) => void;
}

function ToggleCard({ label, desc, checked, onToggle }: ToggleCardProps) {
    return (
        <div className="vc-vw-setting-card">
            <div className="vc-vw-setting-head">
                <span className="vc-vw-setting-title">{label}</span>
                <button
                    type="button"
                    className="vc-vw-prop-switch"
                    data-checked={checked}
                    aria-pressed={checked}
                    aria-label={label}
                    onClick={() => onToggle(!checked)}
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
    options,
    onChange
}: {
    label: string;
    desc: string;
    value: T;
    options: ReadonlyArray<SelectOption<T>>;
    onChange: (v: T) => void;
}) {
    const idx = Math.max(0, options.findIndex(o => o.value === value || String(o.value) === String(value)));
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
    placeholder,
    onChange
}: {
    label: string;
    desc: string;
    value: string;
    placeholder: string;
    onChange: (v: string) => void;
}) {
    return (
        <label className="vc-vw-setting-card">
            <span className="vc-vw-setting-title">{label}</span>
            <input
                className="vc-vw-prop-input"
                type="text"
                placeholder={placeholder}
                value={value}
                onChange={e => onChange(e.target.value)}
            />
            <span className="vc-vw-setting-desc">{desc}</span>
        </label>
    );
}

/** Full inline Wallpaper Engine & Liquid Glass+ settings studio rendered inside Equicord Settings. */
export function EngineSettingsTab(props: { t: TranslateFn; s: VwSettingsSnapshot; snap: StatusSnapshot; }) {
    const { t, snap } = props;
    const s = settings.use([
        "glassMaterial", "standaloneGlassShell", "enableSdfRefraction", "weSyncAccentColor", "dominantAccentFallback",
        "cursorFx", "parallaxDepth", "enableClickRipple", "brightness", "contrast", "saturate", "hueRotate", "blur",
        "videoOpacity", "tintOpacity", "vignette", "playbackRate", "scale", "wallpaperVolume", "objectPosition",
        "mirror", "fadeTransition", "weMonitor", "weRotationMinutes", "weRotationShuffle", "weRotationFavoritesOnly",
        "webglFps", "webglRenderScale", "webglVideoTexScale", "webglParticles", "webglPostProcessing",
        "webglAntiAliasing", "liveUiGuard", "weAllowScenePreview", "weAudioSync", "weMediaSync", "pauseWhenUnfocused",
        "pauseDuringFullscreen", "pauseDuringStreamerMode", "respectReducedMotion", "uiLanguage", "videoUrl",
        "lightVideoUrl", "weCustomPath", "autoCheckUpdates", "autoInstallUpdates", "equicordDir"
    ]);
    const monitors = snap.weStatus.monitors || [];
    const monitorOptions: Array<SelectOption<string>> = [
        { label: t("Auto (Primary Monitor)", "T\u1EF1 \u0111\u1ED9ng (M\u00E0n ch\u00EDnh)"), value: "auto" },
        ...monitors.map(m => ({ label: m, value: m }))
    ];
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
    }, [refreshCacheInfo]);

    return (
        <div className="vc-vw-surface">
            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("Liquid Glass+ Material & Obsidian-Prism Optics", "V\u1EADt li\u1EC7u Liquid Glass+ & Quang h\u1ECDc Prism")}
                </span>
                <Button variant="secondary" size="xs" onClick={resetVisualFilters}>
                    {t("Reset Optical Filters", "\u0110\u1EB7t l\u1EA1i b\u1ED9 l\u1ECDc")}
                </Button>
            </div>

            <div className="vc-vw-settings-grid">
                <SelectCard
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
                <SelectCard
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
                <ToggleCard
                    label={t("Rust WASM SDF Refraction", "Kh\u00FAc x\u1EA1 vi\u1EC1n SDF (Rust)")}
                    desc={t("Squircle edge refraction lenses on pills & menus (off saves GPU on light rigs).", "Th\u1EA5u k\u00EDnh kh\u00FAc x\u1EA1 vi\u1EC1n cong tr\u00EAn pill & menu.")}
                    checked={Boolean(s.enableSdfRefraction)}
                    onToggle={v => {
                        settings.store.enableSdfRefraction = v;
                        if (v) void ensureSdfSvgLenses();
                        else removeSdfSvgLenses();
                    }}
                />
                <ToggleCard
                    label={t("Dynamic Scheme Accent Sync", "\u0110\u1ED3ng b\u1ED9 m\u00E0u nh\u1EA5n")}
                    desc={t("Adapts Discord --lg-accent from Wallpaper Engine color or frame luminance.", "T\u1EF1 l\u1EA5y m\u00E0u nh\u1EA5n t\u1EEB Wallpaper Engine ho\u1EB7c khung h\u00ECnh.")}
                    checked={Boolean(s.weSyncAccentColor)}
                    onToggle={v => {
                        settings.store.weSyncAccentColor = v;
                        syncDynamicAccent();
                    }}
                />
                <ToggleCard
                    label={t("Rust Dominant Accent Fallback", "T\u00E1ch m\u00E0u ch\u1EE7 \u0111\u1EA1o b\u1EB1ng Rust")}
                    desc={t("Uses SIMD Rust color clustering when a wallpaper has no explicit schemecolor.", "D\u00F9ng Rust WASM t\u00E1ch m\u00E0u ch\u1EE7 \u0111\u1EA1o n\u1EBFu scene kh\u00F4ng ghi s\u1EB5n m\u00E0u.")}
                    checked={Boolean(s.dominantAccentFallback)}
                    onToggle={v => {
                        settings.store.dominantAccentFallback = v;
                        syncDynamicAccent();
                    }}
                />
                <SelectCard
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
                <RangeCard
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
                <ToggleCard
                    label={t("Tactile Click Shockwave", "S\u00F3ng lan khi b\u1EA5m n\u00FAt")}
                    desc={t("Chromatic glass shockwave ripple on UI buttons & cards.", "S\u00F3ng t\u00E1n s\u1EAFc k\u00EDnh khi b\u1EA5m v\u00E0o n\u00FAt ho\u1EB7c th\u1EBB.")}
                    checked={Boolean(s.enableClickRipple)}
                    onToggle={v => { settings.store.enableClickRipple = v; }}
                />
            </div>

            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("Backdrop Optics, Framing & Audio", "B\u1ED9 l\u1ECDc n\u1EC1n, Khung h\u00ECnh & \u00C2m thanh")}
                </span>
            </div>

            <div className="vc-vw-settings-grid">
                <RangeCard label={t("Brightness", "\u0110\u1ED9 s\u00E1ng")} desc={t("Lower keeps text crisp over glass.", "Gi\u1EA3m \u0111\u1EC3 ch\u1EEF chat n\u1ED5i b\u1EADt h\u01A1n.")} value={Number(s.brightness)} min={0.2} max={1.3} step={0.05} onChange={v => { settings.store.brightness = v;  }} />
                <RangeCard label={t("Contrast", "T\u01B0\u01A1ng ph\u1EA3n")} desc={t("Video / backdrop contrast.", "T\u01B0\u01A1ng ph\u1EA3n h\u00ECnh n\u1EC1n.")} value={Number(s.contrast)} min={0.7} max={1.5} step={0.05} onChange={v => { settings.store.contrast = v;  }} />
                <RangeCard label={t("Saturation", "\u0110\u1ED9 b\u00E3o h\u00F2a m\u00E0u")} desc={t("Color vibrancy (0 = grayscale).", "\u0110\u1ED9 r\u1EF1c m\u00E0u (0 = \u0111en tr\u1EAFng).")} value={Number(s.saturate)} min={0} max={1.8} step={0.05} onChange={v => { settings.store.saturate = v;  }} />
                <RangeCard label={t("Hue Shift", "Xoay t\u00F4ng m\u00E0u")} desc={t("Shift palette in degrees.", "Xoay b\u1EA3ng m\u00E0u theo \u0111\u1ED9.")} value={Number(s.hueRotate)} min={0} max={360} step={5} decimals={0} suffix="deg" onChange={v => { settings.store.hueRotate = v;  }} />
                <RangeCard label={t("Pre-Blur", "M\u1EDD n\u1EC1n (Pre-Blur)")} desc={t("Soften busy wallpaper details.", "L\u00E0m d\u1ECBu chi ti\u1EBFt n\u1EC1n g\u1ED1c.")} value={Number(s.blur)} min={0} max={24} step={0.5} decimals={1} suffix="px" onChange={v => { settings.store.blur = v;  }} />
                <RangeCard label={t("Layer Opacity", "\u0110\u1ED9 hi\u1EC3n th\u1ECB n\u1EC1n")} desc={t("Master opacity of active wallpaper.", "\u0110\u1ED9 \u0111\u1EE5c hi\u1EC3n th\u1ECB h\u00ECnh n\u1EC1n.")} value={Number(s.videoOpacity)} min={0.1} max={1.0} step={0.05} onChange={v => { settings.store.videoOpacity = v;  }} />
                <RangeCard label={t("Contrast Scrim", "M\u00E0n ph\u1EE7 t\u0103ng t\u01B0\u01A1ng ph\u1EA3n")} desc={t("Extra neutral scrim over wallpaper.", "L\u1EDBp ph\u1EE7 m\u1ECFng gi\u00FAp d\u1EC5 \u0111\u1ECDc h\u01A1n.")} value={Number(s.tintOpacity)} min={0} max={0.65} step={0.02} onChange={v => { settings.store.tintOpacity = v;  }} />
                <RangeCard label={t("Edge Vignette", "T\u1ED1i vi\u1EC1n m\u00E0n h\u00ECnh")} desc={t("Frames server rail and member sidebar.", "L\u00E0m t\u1ED1i nh\u1EB9 vi\u1EC1n \u0111\u1EC3 thanh b\u00EAn n\u1ED5i b\u1EADt.")} value={Number(s.vignette)} min={0} max={0.7} step={0.02} onChange={v => { settings.store.vignette = v;  }} />
                <RangeCard label={t("Playback Speed", "T\u1ED1c \u0111\u1ED9 ph\u00E1t")} desc={t("0.5x - 0.8x creates calm ambient motion.", "0.5x - 0.8x t\u1EA1o nh\u1ECBp chuy\u1EC3n \u0111\u1ED9ng \u00EAm.")} value={Number(s.playbackRate)} min={0.25} max={2.0} step={0.05} suffix="x" onChange={v => { settings.store.playbackRate = v;  }} />
                <RangeCard label={t("Overscan Zoom", "Ph\u00F3ng to (Overscan)")} desc={t("Crop out corner watermarks or black bars.", "C\u1EAFt b\u1ECF vi\u1EC1n \u0111en ho\u1EB7c logo g\u00F3c.")} value={Number(s.scale)} min={1.0} max={1.35} step={0.01} suffix="x" onChange={v => { settings.store.scale = v;  }} />
                <RangeCard label={t("Wallpaper Volume", "\u00C2m l\u01B0\u1EE3ng h\u00ECnh n\u1EC1n")} desc={t("Background audio volume (0 = muted).", "\u00C2m l\u01B0\u1EE3ng ph\u00E1t t\u1EEB h\u00ECnh n\u1EC1n (0 = t\u1EAFt).")} value={Number(s.wallpaperVolume) || 0} min={0} max={1.0} step={0.05} onChange={v => { settings.store.wallpaperVolume = v; updatePlaybackState(); }} />
                <SelectCard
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
                <ToggleCard
                    label={t("Horizontal Mirror", "L\u1EADt ngang h\u00ECnh")}
                    desc={t("Flip framing left/right around chat.", "L\u1EADt nh\u00E2n v\u1EADt sang b\u00EAn tho\u00E1ng m\u1EAFt h\u01A1n.")}
                    checked={Boolean(s.mirror)}
                    onToggle={v => { settings.store.mirror = v;  }}
                />
                <ToggleCard
                    label={t("Smooth Fade-In", "Hi\u1EC7n m\u01B0\u1EE3t khi t\u1EA3i")}
                    desc={t("Fade transition after switching wallpapers.", "Chuy\u1EC3n c\u1EA3nh m\u01B0\u1EE3t khi \u0111\u1ED5i h\u00ECnh n\u1EC1n.")}
                    checked={Boolean(s.fadeTransition)}
                    onToggle={v => { settings.store.fadeTransition = v;  }}
                />
            </div>

            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("WebWallGL Quality, Monitor & Smart Auto-Pause", "Ch\u1EA5t l\u01B0\u1EE3ng WebGL, M\u00E0n h\u00ECnh & T\u1EF1 t\u1EA1m d\u1EEBng")}
                </span>
            </div>

            <div className="vc-vw-settings-grid">
                <SelectCard
                    label={t("Target WE Monitor", "M\u00E0n h\u00ECnh \u0111\u1ED3ng b\u1ED9 WE")}
                    desc={t("Choose which monitor config.json reads active wallpapers from.", "Ch\u1ECDn m\u00E0n h\u00ECnh Wallpaper Engine \u0111\u1EC3 \u0111\u1ED3ng b\u1ED9.")}
                    value={s.weMonitor || "auto"}
                    options={monitorOptions}
                    onChange={v => {
                        settings.store.weMonitor = v;
                        void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                    }}
                />
                <SelectCard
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
                <ToggleCard
                    label={t("Shuffle Rotation", "X\u00E1o tr\u1ED9n khi \u0111\u1ED5i")}
                    desc={t("Pick random non-repeating wallpapers during auto-rotation.", "Ch\u1ECDn ng\u1EABu nhi\u00EAn kh\u00F4ng l\u1EB7p khi t\u1EF1 \u0111\u1ED5i.")}
                    checked={Boolean(s.weRotationShuffle)}
                    onToggle={v => { settings.store.weRotationShuffle = v; }}
                />
                <ToggleCard
                    label={t("Rotate Favorites Only", "Ch\u1EC9 xoay trong M\u1EE5c Y\u00EAu th\u00EDch")}
                    desc={t("Cycle only across wallpapers starred in your library.", "Ch\u1EC9 \u0111\u1ED5i lu\u00E2n phi\u00EAn gi\u1EEFa c\u00E1c h\u00ECnh n\u1EC1n b\u1EA1n \u0111\u00E3 g\u1EAFn sao \u2605.")}
                    checked={Boolean(s.weRotationFavoritesOnly)}
                    onToggle={v => { settings.store.weRotationFavoritesOnly = v; }}
                />
                <SelectCard
                    label={t("WebGL Frame Rate", "Gi\u1EDBi h\u1EA1n FPS WebGL")}
                    desc={t("Frame rate cap for interactive scenes.", "Gi\u1EDBi h\u1EA1n FPS cho scene WebGL t\u01B0\u01A1ng t\u00E1c.")}
                    value={Number(s.webglFps) || 60}
                    options={[
                        { label: t("60 FPS (Smooth)", "60 FPS (M\u01B0\u1EE3t)"), value: 60 },
                        { label: t("30 FPS (Balanced)", "30 FPS (C\u00E2n b\u1EB1ng)"), value: 30 },
                        { label: t("15 FPS (Power Saver)", "15 FPS (Ti\u1EBFt ki\u1EC7m pin)"), value: 15 }
                    ]}
                    onChange={v => { settings.store.webglFps = Number(v); syncSceneFrameState(); }}
                />
                <SelectCard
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
                    onChange={v => { settings.store.webglRenderScale = Number(v); syncSceneFrameState(); }}
                />
                <SelectCard
                    label={t("Video Texture Scale", "T\u1EF7 l\u1EC7 texture video")}
                    desc={t("Resolution scale for video layers inside scenes.", "\u0110\u1ED9 ph\u00E2n gi\u1EA3i texture video b\u00EAn trong scene.")}
                    value={Number(s.webglVideoTexScale) || 0}
                    options={[
                        { label: t("Auto (Adaptive)", "T\u1EF1 \u0111\u1ED9ng"), value: 0 },
                        { label: "1.0x", value: 1 },
                        { label: "0.75x", value: 0.75 },
                        { label: "0.5x", value: 0.5 }
                    ]}
                    onChange={v => { settings.store.webglVideoTexScale = Number(v); syncSceneFrameState(); }}
                />
                <SelectCard
                    label={t("Particle Density", "M\u1EADt \u0111\u1ED9 h\u1EA1t hi\u1EC7u \u1EE9ng")}
                    desc={t("Snow, embers, dust, and bokeh density.", "M\u1EADt \u0111\u1ED9 tuy\u1EBFt, t\u00E0n l\u1EEDa v\u00E0 bokeh.")}
                    value={s.webglParticles || "high"}
                    options={[
                        { label: t("High", "Cao"), value: "high" },
                        { label: t("Medium", "Trung b\u00ECnh"), value: "medium" },
                        { label: t("Low", "Th\u1EA5p"), value: "low" },
                        { label: t("Off", "T\u1EAFt"), value: "off" }
                    ]}
                    onChange={v => { settings.store.webglParticles = v; syncSceneFrameState(); }}
                />
                <SelectCard
                    label={t("Post-Processing & Bloom", "H\u1EADu k\u1EF3 & Bloom")}
                    desc={t("Shader glow and bloom pass quality.", "Ch\u1EA5t l\u01B0\u1EE3ng \u00E1nh s\u00E1ng bloom shader.")}
                    value={s.webglPostProcessing || "high"}
                    options={[
                        { label: t("High", "Cao"), value: "high" },
                        { label: t("Medium", "Trung b\u00ECnh"), value: "medium" },
                        { label: t("Low", "Th\u1EA5p"), value: "low" },
                        { label: t("Off", "T\u1EAFt"), value: "off" }
                    ]}
                    onChange={v => { settings.store.webglPostProcessing = v; syncSceneFrameState(); }}
                />
                <SelectCard
                    label={t("Anti-Aliasing", "Kh\u1EED r\u0103ng c\u01B0a")}
                    desc={t("Edge smoothing for 3D scene layers.", "L\u00E0m m\u1ECBn c\u1EA1nh trong scene WebGL.")}
                    value={s.webglAntiAliasing || "off"}
                    options={[
                        { label: t("Off (Fastest)", "T\u1EAFt (Nhanh nh\u1EA5t)"), value: "off" },
                        { label: "FXAA", value: "fxaa" },
                        { label: "MSAA 2x", value: "msaa2" }
                    ]}
                    onChange={v => { settings.store.webglAntiAliasing = v; syncSceneFrameState(); }}
                />
                <ToggleCard label={t("UI Thread Stall Guard", "B\u1EA3o v\u1EC7 \u0111\u1ED9 m\u01B0\u1EE3t Discord")} desc={t("Briefly throttle WebGL while scrolling fast.", "T\u1EF1 gi\u1EA3m nh\u1ECBp WebGL l\u00FAc cu\u1ED9n chat nhanh.")} checked={Boolean(s.liveUiGuard)} onToggle={v => { settings.store.liveUiGuard = v; }} />
                <ToggleCard label={t("Allow Scene / Web Wallpapers", "Cho ph\u00E9p Scene / Web WE")} desc={t("Enable full shader & HTML wallpaper playback.", "B\u1EADt h\u1ED7 tr\u1EE3 wallpaper Scene & Web g\u1ED1c.")} checked={Boolean(s.weAllowScenePreview)} onToggle={v => { settings.store.weAllowScenePreview = v; }} />
                <ToggleCard label={t("WASAPI Live Audio Sync", "\u0110\u1ED3ng b\u1ED9 nh\u1EA1c WASAPI")} desc={t("Stream real desktop audio spectrum to scenes.", "Truy\u1EC1n ph\u1ED5 \u00E2m thanh Windows v\u00E0o scene.")} checked={Boolean(s.weAudioSync)} onToggle={v => { settings.store.weAudioSync = v; void syncAudioSidecarState(true); }} />
                <ToggleCard label={t("Now Playing Media Sync", "\u0110\u1ED3ng b\u1ED9 b\u00E0i h\u00E1t \u0111ang ph\u00E1t")} desc={t("Forward Spotify / SMTC track & album art.", "G\u1EEDi t\u00EAn b\u00E0i h\u00E1t & \u1EA3nh b\u00ECa v\u00E0o wallpaper.")} checked={Boolean(s.weMediaSync)} onToggle={v => { settings.store.weMediaSync = v; pushCurrentMediaSnapshot(true); }} />
                <ToggleCard label={t("Pause When Unfocused", "T\u1EA1m d\u1EEBng khi \u1EA9n Discord")} desc={t("Save GPU when Discord loses window focus.", "Ti\u1EBFt ki\u1EC7m GPU khi b\u1EA1n \u0111ang d\u00F9ng app kh\u00E1c.")} checked={Boolean(s.pauseWhenUnfocused)} onToggle={v => { settings.store.pauseWhenUnfocused = v; updatePlaybackState(); }} />
                <ToggleCard label={t("Pause In Fullscreen", "T\u1EA1m d\u1EEBng khi Fullscreen")} desc={t("Pause wallpaper during fullscreen streams.", "T\u1EA1m d\u1EEBng khi xem stream ho\u1EB7c video to\u00E0n m\u00E0n.")} checked={Boolean(s.pauseDuringFullscreen)} onToggle={v => { settings.store.pauseDuringFullscreen = v; updatePlaybackState(); }} />
                <ToggleCard label={t("Pause In Streamer Mode", "T\u1EA1m d\u1EEBng khi Streamer Mode")} desc={t("Hide/pause animated backdrop while streaming.", "T\u1EA1m d\u1EEBng n\u1EC1n \u0111\u1ED9ng khi b\u1EADt ch\u1EBF \u0111\u1ED9 Streamer.")} checked={Boolean(s.pauseDuringStreamerMode)} onToggle={v => { settings.store.pauseDuringStreamerMode = v; updatePlaybackState(); }} />
                <ToggleCard label={t("Respect Reduce Motion", "Tu\u00E2n th\u1EE7 Gi\u1EA3m chuy\u1EC3n \u0111\u1ED9ng")} desc={t("Follow Windows / Discord Reduce Motion setting.", "T\u1EA1m d\u1EEBng n\u1EBFu h\u1EC7 th\u1ED1ng b\u1EADt Gi\u1EA3m chuy\u1EC3n \u0111\u1ED9ng.")} checked={Boolean(s.respectReducedMotion)} onToggle={v => { settings.store.respectReducedMotion = v; updatePlaybackState(); }} />
                <SelectCard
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

            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("Custom URLs & Paths", "URL T\u00F9y ch\u1EC9nh & \u0110\u01B0\u1EDDng d\u1EABn")}
                </span>
            </div>

            <div className="vc-vw-settings-grid">
                <TextCard
                    label={t("Dark / Fallback Video URL", "URL Video T\u1ED1i / M\u1EB7c \u0111\u1ECBnh")}
                    desc={t("Used when not overriding via local file or Wallpaper Engine.", "D\u00F9ng khi kh\u00F4ng b\u1EADt video n\u1ED9i b\u1ED9 ho\u1EB7c Wallpaper Engine.")}
                    value={s.videoUrl || ""}
                    placeholder="https://.../wallpaper.mp4"
                    onChange={v => { settings.store.videoUrl = v; }}
                />
                <TextCard
                    label={t("Light Theme Video URL", "URL Video Giao di\u1EC7n S\u00E1ng")}
                    desc={t("Optional separate video URL when Discord uses Light mode.", "T\u00F9y ch\u1ECDn URL ri\u00EAng khi Discord d\u00F9ng ch\u1EBF \u0111\u1ED9 S\u00E1ng.")}
                    value={s.lightVideoUrl || ""}
                    placeholder={t("Leave blank to reuse main URL", "\u0110\u1EC3 tr\u1ED1ng n\u1EBFu d\u00F9ng chung")}
                    onChange={v => { settings.store.lightVideoUrl = v; }}
                />
                <TextCard
                    label={t("Custom Wallpaper Engine Path", "\u0110\u01B0\u1EDDng d\u1EABn Wallpaper Engine ri\u00EAng")}
                    desc={t("Path to wallpaper_engine folder or config.json (blank = Steam auto-detect).", "Tr\u1ECF t\u1EDBi th\u01B0 m\u1EE5c wallpaper_engine ho\u1EB7c config.json.")}
                    value={s.weCustomPath || ""}
                    placeholder="C:\\Program Files (x86)\\Steam\\steamapps\\common\\wallpaper_engine"
                    onChange={v => { settings.store.weCustomPath = v; syncWeAutoWatcher(); }}
                />
            </div>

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
                <ToggleCard
                    label={t("Auto Check Updates on Startup", "T\u1EF1 Ki\u1EC3m Tra B\u1EA3n M\u1EDBi Khi M\u1EDF Discord")}
                    desc={t("Check GitHub Releases silently 8s after launch and show an update banner when ready.", "T\u1EF1 \u0111\u1ED9ng ki\u1EC3m tra GitHub Releases sau khi m\u1EDF Discord 8s.")}
                    checked={settings.store.autoCheckUpdates !== false}
                    onToggle={v => { settings.store.autoCheckUpdates = v; }}
                />
                <ToggleCard
                    label={t("Auto Install Updates Silently", "T\u1EF1 C\u00E0i \u0110\u1EB7t Khi C\u00F3 B\u1EA3n M\u1EDBi")}
                    desc={t("Automatically download, rebuild Equicord, and relaunch Discord without asking first.", "T\u1EF1 \u0111\u1ED9ng t\u1EA3i b\u1EA3n c\u1EADp nh\u1EADt, build l\u1EA1i Equicord v\u00E0 kh\u1EDFi \u0111\u1ED9ng l\u1EA1i Discord.")}
                    checked={Boolean(settings.store.autoInstallUpdates)}
                    onToggle={v => { settings.store.autoInstallUpdates = v; }}
                />
                <TextCard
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
            </div>
        </div>
    );
}

type WorkshopDownloadState = "busy" | "waiting" | "downloading";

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
    state?: WorkshopDownloadState;
    t: TranslateFn;
    onApply: (item: SteamWorkshopItem) => void;
    onDelete: (item: SteamWorkshopItem) => void;
}) {
    const { item } = prepared;
    const isManagedLocal = Boolean(item.isInstalled && prepared.localFolderLower.includes("videowallpaper"));
    const btnLabel = item.isInstalled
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
        <div className="vc-vw-ws-card" data-installed={item.isInstalled}>
            <div className="vc-vw-we-thumb-wrap">
                {item.previewUrl && (
                    <img className="vc-vw-we-thumb" src={item.previewUrl} alt="" loading="lazy" decoding="async" />
                )}
                <span className="vc-vw-we-kind" data-kind={prepared.kind}>
                    {item.isInstalled ? t("SAVED", "\u0110\u00C3 C\u00D3") : item.weType.toUpperCase()}
                </span>
            </div>
            <div className="vc-vw-ws-body">
                <span className="vc-vw-lib-name" title={item.title}>{item.title}</span>
                <span className="vc-vw-ws-sub">{prepared.displaySize}#{item.id}</span>
                <div className="vc-vw-ws-actions">
                    <Button
                        variant={item.isInstalled ? "positive" : state ? "secondary" : "primary"}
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
    const [dlState, setDlState] = React.useState<Record<string, "busy" | "waiting" | "downloading">>({});
    const pollTimersRef = React.useRef<Record<string, number>>({});
    const loadedOnceRef = React.useRef(false);
    const searchReqSeq = React.useRef(0);

    const runSearch = React.useCallback(async (targetPage = page, targetSort = sort, targetTag = wsTag) => {
        const requestId = ++searchReqSeq.current;
        if (!Native?.browseSteamWorkshop) {
            setErrorMsg(t("Native bridge unavailable (rebuild Equicord Desktop).", "Native bridge kh\u00F4ng kh\u1EA3 d\u1EE5ng (c\u1EA7n build l\u1EA1i Equicord Desktop)."));
            return;
        }
        setLoading(true);
        setErrorMsg("");
        try {
            const res = await Native.browseSteamWorkshop(query, targetSort, targetPage, s.weCustomPath, targetTag);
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
            for (const tid of Object.values(pollTimersRef.current)) {
                window.clearTimeout(tid);
            }
            pollTimersRef.current = {};
        };
    }, []);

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

    const startWatchPoll = React.useCallback((id: string, title: string, attempt = 0) => {
        if (attempt >= 120) {
            setDlState(prev => {
                const next = { ...prev };
                delete next[id];
                return next;
            });
            return;
        }
        pollTimersRef.current[id] = window.setTimeout(async () => {
            if (!Native?.getSteamWorkshopDownloadStatus) return;
            const st = await Native.getSteamWorkshopDownloadStatus(id, s.weCustomPath);
            if (st?.status === "installed" && st.folderPath) {
                setDlState(prev => {
                    const next = { ...prev };
                    delete next[id];
                    return next;
                });
                setItems(prev => prev.map(x => (x.id === id ? { ...x, isInstalled: true, localFolder: st.folderPath } : x)));
                await applyInstalledFolder(st.folderPath, title);
                return;
            }
            if (st?.status === "downloading") {
                setDlState(prev => prev[id] === "downloading" ? prev : { ...prev, [id]: "downloading" });
            }
            startWatchPoll(id, title, attempt + 1);
        }, 1500);
    }, [s.weCustomPath, applyInstalledFolder]);

    const handleDownloadOrApply = React.useCallback(async (item: SteamWorkshopItem) => {
        if (item.isInstalled && item.localFolder) {
            await applyInstalledFolder(item.localFolder, item.title);
            return;
        }
        if (!Native?.downloadSteamWorkshopWallpaper) return;
        setDlState(prev => ({ ...prev, [item.id]: "busy" }));
        try {
            const res = await Native.downloadSteamWorkshopWallpaper(item.id, s.weCustomPath);
            if (res?.ok && res.status === "installed" && res.folderPath) {
                setDlState(prev => {
                    const next = { ...prev };
                    delete next[item.id];
                    return next;
                });
                setItems(prev => prev.map(x => (x.id === item.id ? { ...x, isInstalled: true, localFolder: res.folderPath } : x)));
                await applyInstalledFolder(res.folderPath, item.title);
            } else if (res?.ok && res.status === "waiting_steam") {
                setDlState(prev => ({ ...prev, [item.id]: "waiting" }));
                showToast({
                    text: t(
                        "Opened in Steam - click Subscribe and Discord will auto-import & apply as soon as it finishes downloading.",
                        "\u0110\u00E3 m\u1EDF trong Steam - b\u1EA5m Subscribe, plugin s\u1EBD t\u1EF1 nh\u1EADp & \u00E1p d\u1EE5ng ngay khi Steam t\u1EA3i xong."
                    ),
                    variant: "default"
                });
                startWatchPoll(item.id, item.title, 0);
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
    }, [s.weCustomPath, applyInstalledFolder, startWatchPoll, t]);

    const handleDelete = React.useCallback((item: SteamWorkshopItem) => {
        if (!Native?.deleteDownloadedWorkshopItem) return;
        void Native.deleteDownloadedWorkshopItem(item.id).then(r => {
            if (r?.ok) {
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
                            "Search Wallpaper Engine Workshop or paste an item ID / URL. Direct CDN assets download inside Discord; Steam UGC items auto-import upon Subscribe.",
                            "T\u00ECm h\u00ECnh n\u1EC1n ho\u1EB7c d\u00E1n ID / link Workshop. File CDN t\u1EA3i th\u1EB3ng; m\u1EE5c Steam UGC t\u1EF1 \u0111\u1ED3ng nh\u1EADp & \u00E1p d\u1EE5ng ngay sau khi Subscribe."
                        )}
                    </span>
                </div>
            </div>

            <div className="vc-vw-we-toolbar">
                <input
                    className="vc-vw-name-input"
                    type="text"
                    placeholder={t("Keyword, Workshop ID, or steamcommunity.com URL...", "T\u1EEB kh\u00F3a, Workshop ID ho\u1EB7c link Steam...")}
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") void runSearch(1, sort); }}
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
                <Button variant="primary" size="xs" onClick={() => void runSearch(1, sort, wsTag)}>
                    {loading ? "..." : t("Search", "T\u00ECm")}
                </Button>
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
