/*
 * Equicord UserPlugin: VideoWallpaper (Liquid Glass 3-Tab Control Deck UI)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { GithubIcon, WebsiteIcon } from "@components/Icons";
import { Notice } from "@components/Notice";
import { getTheme, Theme } from "@utils/discord";
import { MaskedLink, React, ReactDOM, Tooltip } from "@webpack/common";
import type { WallpaperEngineItem, WePropertyDescriptor } from "./native";
import { getStandaloneShellInfo, syncStandaloneShellState } from "./vwGlass";
import { getUiLang, localizeRuntime, localizeStatusDetail, showToast, tr } from "./vwI18n";
import { syncAudioSidecarState } from "./vwMediaBridge";
import { getLocalizedLookCopy, LOOK_PRESETS } from "./vwPresets";
import { settings, type VwSettingsSnapshot } from "./vwSettings";
import { buildFilterCss, buildScrimStyle, buildTransformCss, resolveTargetMedia, scheduleWarmVideo } from "./vwStage";
import { applyFilterValues, formatBytes, getSnapshot, hexToRgbTriplet, notifyUi, rgbTripletToHex, statusListeners, vwState } from "./vwState";
import { getMemoEngineSettingsTab, getMemoSteamWorkshopTab } from "./vwStudioControls";
import { Native, PLUGIN_SOURCE_URL, REPO_URL, type FitMode, type FocalPosition, type StandaloneMode, type StatusSnapshot } from "./vwTypes";
import {
    activateLibraryPreset,
    applyWallpaperEngineItem,
    clearLocalVideo,
    clearWeOverride,
    deleteLibraryPreset,
    exportUrlPresets,
    getLibraryScanOptions,
    importUrlPresets,
    installPluginUpdate,
    isWeFavorite,
    reapplyCurrentWeWallpaper,
    resetVisualFilters,
    resetWePropertyOverrides,
    rotateNextWeWallpaper,
    saveCurrentToLibrary,
    saveLocalVideo,
    syncFromWallpaperEngine,
    syncWeAutoWatcher,
    toggleWeFavorite,
    updateWePropertyValue
} from "./vwWeManager";
import { weEvalCondition } from "./weCond";

type TranslateFn = (en: string, vi: string) => string;

interface PreparedWeLibraryItem {
    item: WallpaperEngineItem;
    folderLower: string;
    searchLower: string;
    isNativeVideo: boolean;
    isAnimated: boolean;
    hasAudio: boolean;
    badgeText: string;
    badgeKind: string;
    warmUrl: string;
    thumbUrl?: string;
    fileSizeLabel: string;
}

interface FilteredWeLibraryItem {
    prepared: PreparedWeLibraryItem;
    favorite: boolean;
}

function WeLibraryCard({
    prepared,
    favorite,
    selected,
    t
}: {
    prepared: PreparedWeLibraryItem;
    favorite: boolean;
    selected: boolean;
    t: TranslateFn;
}) {
    const { item } = prepared;
    return (
        <Tooltip text={`${item.title} [${prepared.badgeText}] - ${t("Click to apply immediately", "B\u1EA5m \u0111\u1EC3 \u00E1p d\u1EE5ng ngay")}`}>
            {tooltipProps => (
                <div {...tooltipProps} className="vc-vw-we-card" data-selected={selected}>
                    <button
                        type="button"
                        className="vc-vw-we-star"
                        data-fav={favorite}
                        aria-label={favorite ? t("Remove favorite", "B\u1ECF y\u00EAu th\u00EDch") : t("Favorite", "Y\u00EAu th\u00EDch")}
                        title={favorite ? t("Remove from favorites", "B\u1ECF kh\u1ECFi y\u00EAu th\u00EDch") : t("Pin to favorites", "Ghim v\u00E0o y\u00EAu th\u00EDch")}
                        onClick={event => {
                            event.stopPropagation();
                            toggleWeFavorite(item.folderPath, item.title);
                        }}
                    >
                        {favorite ? "\u2605" : "\u2606"}
                    </button>
                    <button
                        type="button"
                        className="vc-vw-we-card-main"
                        onMouseEnter={() => { if (prepared.warmUrl) scheduleWarmVideo(prepared.warmUrl, 120); }}
                        onPointerDown={() => { if (prepared.warmUrl) scheduleWarmVideo(prepared.warmUrl, 0); }}
                        onClick={() => void applyWallpaperEngineItem(item, false)}
                    >
                        <div className="vc-vw-we-thumb-wrap">
                            {prepared.thumbUrl && (
                                <img className="vc-vw-we-thumb" src={prepared.thumbUrl} alt="" loading="lazy" decoding="async" />
                            )}
                            <span className="vc-vw-we-kind" data-kind={prepared.badgeKind}>
                                {prepared.hasAudio ? `${prepared.badgeText} \u2022 AUDIO` : prepared.badgeText}
                            </span>
                        </div>
                        <div className="vc-vw-we-card-meta">
                            <span className="vc-vw-lib-name">{item.title}</span>
                            <span className="vc-vw-lib-sub">
                                {item.isActive ? t("Active - ", "\u0110ang d\u00F9ng - ") : ""}
                                {prepared.fileSizeLabel}
                            </span>
                        </div>
                    </button>
                </div>
            )}
        </Tooltip>
    );
}

let cachedMemoWeLibraryCard: React.ComponentType<React.ComponentProps<typeof WeLibraryCard>> | null = null;
function getMemoWeLibraryCard() {
    return cachedMemoWeLibraryCard || (cachedMemoWeLibraryCard = React.memo(WeLibraryCard));
}

function VwHintBadge({ text, label }: { text: string; label?: string; }) {
    return (
        <Tooltip text={text}>
            {tooltipProps => (
                <span
                    {...tooltipProps}
                    className="vc-vw-hint-badge"
                    tabIndex={0}
                    role="note"
                    aria-label={label || text}
                >
                    ?
                </span>
            )}
        </Tooltip>
    );
}

function VwTipWrap({ text, children }: { text: string; children: React.ReactNode; }) {
    return (
        <Tooltip text={text}>
            {tooltipProps => (
                <span {...tooltipProps} className="vc-vw-tip-wrap">
                    {children}
                </span>
            )}
        </Tooltip>
    );
}

function useLiveSnapshot() {
    const [snap, setSnap] = React.useState(getSnapshot());
    React.useEffect(() => {
        const refresh = () => setSnap(getSnapshot());
        statusListeners.add(refresh);
        refresh();
        return () => { statusListeners.delete(refresh); };
    }, []);
    return snap;
}

function DeckStatusBadge({ t, lang }: { t: TranslateFn; lang: "en" | "vi"; }) {
    const snap = useLiveSnapshot();
    const swTag = vwState.isSoftwareWebgl ? " SW" : "";
    const fpsTag = snap.liveFps !== null && snap.status === "playing" ? ` | ${snap.liveFps} FPS${swTag}` : "";
    return (
        <Tooltip text={t(
            "Live engine status & FPS. Auto-pauses when minimized, unfocused, in fullscreen apps, or Streamer Mode.",
            "Tr\u1EA1ng th\u00E1i ph\u00E1t & FPS th\u1EF1c. T\u1EF1 t\u1EA1m d\u1EEBng khi \u1EA9n c\u1EEDa s\u1ED5, m\u1EA5t focus, to\u00E0n m\u00E0n h\u00ECnh ho\u1EB7c Streamer Mode."
        )}>
            {tooltipProps => (
                <span {...tooltipProps} className="vc-vw-badge" data-state={snap.status}>
                    <span className="vc-vw-badge-dot" />
                    {localizeStatusDetail(snap.detail, lang)}
                    {fpsTag}
                </span>
            )}
        </Tooltip>
    );
}

function DeckTelemetry({ playbackRate }: { playbackRate: number; }) {
    const snap = useLiveSnapshot();
    const swTag = vwState.isSoftwareWebgl ? " SW" : "";
    const fpsTag = snap.liveFps !== null && snap.status === "playing" ? ` | ${snap.liveFps} FPS${swTag}` : "";
    const telemetry = snap.resolution
        ? `${snap.resolution}${fpsTag} | ${playbackRate}x`
        : `${playbackRate}x${fpsTag}`;
    return <span className="vc-vw-chip">{telemetry}</span>;
}

type WePropertyOption = NonNullable<WePropertyDescriptor["options"]>[number];

function WePropertyControl({
    prop,
    folderKey,
    curVal,
    visibleOptions
}: {
    prop: WePropertyDescriptor;
    folderKey: string;
    curVal: boolean | number | string;
    visibleOptions?: WePropertyOption[];
}) {
    if (prop.type === "text") {
        return <div className="vc-vw-prop-section">{prop.label}</div>;
    }
    if (prop.type === "bool") {
        const checked = Boolean(curVal);
        return (
            <label className="vc-vw-prop-row">
                <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                <button
                    type="button"
                    className="vc-vw-prop-switch"
                    data-checked={checked}
                    aria-pressed={checked}
                    aria-label={prop.label}
                    onClick={() => updateWePropertyValue(prop.key, !checked)}
                />
            </label>
        );
    }
    if (prop.type === "slider") {
        const num = Number.isFinite(Number(curVal)) ? Number(curVal) : 0;
        const min = prop.min ?? 0;
        const max = prop.max ?? Math.max(100, num);
        const step = prop.step && prop.step > 0 ? prop.step : 0.01;
        const decimals = step < 1 ? (prop.precision ?? 2) : 0;
        return (
            <div className="vc-vw-prop-row vc-vw-prop-row-col">
                <div className="vc-vw-prop-head">
                    <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                    <span className="vc-vw-prop-val">{num.toFixed(decimals)}</span>
                </div>
                <input
                    className="vc-vw-prop-range"
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={num}
                    onChange={e => updateWePropertyValue(prop.key, Number(e.target.value))}
                />
            </div>
        );
    }
    if (prop.type === "color") {
        const hex = rgbTripletToHex(curVal);
        return (
            <label className="vc-vw-prop-row">
                <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                <span className="vc-vw-prop-color-wrap">
                    <span className="vc-vw-prop-val">{hex.toUpperCase()}</span>
                    <input
                        className="vc-vw-prop-color"
                        type="color"
                        value={hex}
                        onChange={e => updateWePropertyValue(prop.key, hexToRgbTriplet(e.target.value))}
                    />
                </span>
            </label>
        );
    }
    if (prop.type === "combo" && prop.options && prop.options.length > 0) {
        const activeOpts = visibleOptions && visibleOptions.length > 0 ? visibleOptions : prop.options;
        const selectedIdx = Math.max(0, activeOpts.findIndex(opt => opt.value === curVal || String(opt.value) === String(curVal)));
        return (
            <label className="vc-vw-prop-row vc-vw-prop-row-col">
                <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                <select
                    className="vc-vw-prop-select"
                    value={String(selectedIdx)}
                    onChange={e => {
                        const opt = activeOpts[Number(e.target.value)];
                        if (opt) updateWePropertyValue(prop.key, opt.value);
                    }}
                >
                    {activeOpts.map((opt, idx) => (
                        <option key={`${folderKey}:${idx}:${opt.label}`} value={String(idx)}>
                            {opt.label}
                        </option>
                    ))}
                </select>
            </label>
        );
    }
    return (
        <label className="vc-vw-prop-row vc-vw-prop-row-col">
            <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
            <input
                className="vc-vw-prop-input"
                type="text"
                value={String(curVal ?? "")}
                onChange={e => updateWePropertyValue(prop.key, e.target.value)}
            />
        </label>
    );
}

let cachedMemoWePropertyControl: React.ComponentType<React.ComponentProps<typeof WePropertyControl>> | null = null;
function getMemoWePropertyControl() {
    return cachedMemoWePropertyControl || (cachedMemoWePropertyControl = React.memo(WePropertyControl, (prev, next) => {
        const prevOptions = prev.visibleOptions || [];
        const nextOptions = next.visibleOptions || [];
        return prev.prop === next.prop
            && prev.folderKey === next.folderKey
            && prev.curVal === next.curVal
            && prevOptions.length === nextOptions.length
            && prevOptions.every((option, index) => option === nextOptions[index]);
    }));
}

function WeLibraryTab({
    t,
    snap,
    s: _settingsSnapshot,
    favoriteKey,
    weStatusKey,
    weOverrideKey,
    selectedFolderKey,
    weItems,
    weLoading,
    weFilter,
    setWeFilter,
    weTag,
    setWeTag,
    loadWeLibrary,
    sceneModeTooltips
}: {
    t: TranslateFn;
    snap: StatusSnapshot;
    s: VwSettingsSnapshot;
    favoriteKey: string;
    weStatusKey: string;
    weOverrideKey: string;
    selectedFolderKey: string;
    weItems: WallpaperEngineItem[];
    weLoading: boolean;
    weFilter: "all" | "animated" | "video" | "audio" | "favorites";
    setWeFilter: (v: "all" | "animated" | "video" | "audio" | "favorites") => void;
    weTag: string;
    setWeTag: (v: string) => void;
    loadWeLibrary: (silent?: boolean) => Promise<void>;
    sceneModeTooltips: Record<"webgl" | "living" | "animated" | "static", string>;
}) {
    const s = settings.use(["weAutoSync", "weAudioSync", "weSceneMode", "weMonitor", "weCustomPath", "crawlAllUserPaths"]);
    void _settingsSnapshot;
    const [searchDraft, setSearchDraft] = React.useState("");
    const deferredSearch = React.useDeferredValue(searchDraft);
    const [visibleCount, setVisibleCount] = React.useState(60);
    const visibleCountRef = React.useRef(visibleCount);
    const gridLoadPendingRef = React.useRef(false);
    visibleCountRef.current = visibleCount;
    const preparedItems = React.useMemo(() => weItems.map(item => {
        const isNativeVideo = item.weType === "video" || item.hasEmbeddedMp4 || item.mediaKind === "web" || Boolean(item.sceneLiveUrl);
        const isAnimated = isNativeVideo || item.hasAnimatedPreview;
        const badgeText = item.weType === "video"
            ? "VIDEO"
            : item.weType === "web"
                ? "WEB LIVE"
                : item.hasEmbeddedMp4
                    ? "SCENE MP4"
                    : item.sceneLiveUrl
                        ? "WEBGL"
                        : item.hasAnimatedPreview
                            ? "GIF"
                            : "SCENE";
        return {
            item,
            folderLower: item.folderPath.toLowerCase(),
            searchLower: `${item.title} ${item.id} ${item.folderPath} ${(item.tags || []).join(" ")}`.toLowerCase(),
            isNativeVideo,
            isAnimated,
            hasAudio: Boolean(item.supportsAudio),
            badgeText,
            badgeKind: (item.weType === "video" || item.hasEmbeddedMp4)
                ? "video"
                : (item.weType === "web" || item.sceneLiveUrl)
                    ? "web"
                    : item.hasAnimatedPreview
                        ? "gif"
                        : "image",
            warmUrl: (item.weType === "video" ? item.streamUrl : item.hasEmbeddedMp4 ? item.sceneFullUrl : "") || "",
            thumbUrl: item.previewUrl,
            fileSizeLabel: formatBytes(item.fileSize)
        };
    }), [weItems]);
    const { favoriteByFolder, weVideoCount, weAnimCount, weAudioCount, weFavCount, topTags } = React.useMemo(() => {
        const tagCounts = new Map<string, number>();
        const favorites = new Map<string, boolean>();
        let videoCount = 0;
        let animCount = 0;
        let audioCount = 0;
        let favCount = 0;
        for (const prepared of preparedItems) {
            const { item } = prepared;
            if (Array.isArray(item.tags)) {
                for (const tg of item.tags) tagCounts.set(tg, (tagCounts.get(tg) || 0) + 1);
            }
            const fav = isWeFavorite(item.folderPath);
            favorites.set(prepared.folderLower, fav);
            if (prepared.isNativeVideo) videoCount++;
            if (prepared.isAnimated) animCount++;
            if (prepared.hasAudio) audioCount++;
            if (fav) favCount++;
        }
        const sortedTags = Array.from(tagCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 12)
            .map(([tag]) => tag);
        return { favoriteByFolder: favorites, weVideoCount: videoCount, weAnimCount: animCount, weAudioCount: audioCount, weFavCount: favCount, topTags: sortedTags };
    }, [preparedItems, favoriteKey]);
    const filteredWeItems = React.useMemo(() => {
        const q = deferredSearch.trim().toLowerCase();
        const filtered: FilteredWeLibraryItem[] = [];
        for (const prepared of preparedItems) {
            const { item } = prepared;
            const favorite = favoriteByFolder.get(prepared.folderLower) || false;
            if (weFilter === "favorites" && !favorite) continue;
            if (weFilter === "audio" && !prepared.hasAudio) continue;
            if (weFilter === "video" && !prepared.isNativeVideo) continue;
            if (weFilter === "animated" && !prepared.isAnimated) continue;
            if (weTag && (!item.tags || !item.tags.includes(weTag))) continue;
            if (q && !prepared.searchLower.includes(q)) continue;
            filtered.push({ prepared, favorite });
        }
        filtered.sort((a, b) => Number(b.favorite) - Number(a.favorite));
        return filtered;
    }, [preparedItems, favoriteByFolder, weFilter, weTag, deferredSearch]);
    React.useEffect(() => {
        visibleCountRef.current = 60;
        setVisibleCount(60);
    }, [weItems, weFilter, weTag, deferredSearch]);
    const handleGridScroll = React.useCallback((event: React.UIEvent<HTMLDivElement>) => {
        const element = event.currentTarget;
        if (
            gridLoadPendingRef.current
            || visibleCountRef.current >= filteredWeItems.length
            || element.scrollHeight - element.scrollTop - element.clientHeight > 240
        ) return;
        gridLoadPendingRef.current = true;
        setVisibleCount(count => Math.min(filteredWeItems.length, count + 48));
        window.requestAnimationFrame(() => { gridLoadPendingRef.current = false; });
    }, [filteredWeItems.length]);

    const hasNative = Boolean(vwState) && (typeof VencordNative !== "undefined" && Boolean((VencordNative as any)?.pluginHelpers?.VideoWallpaper?.getActiveWallpaperEngine));

    return (
        <div className="vc-vw-surface">
            <div className="vc-vw-we-head">
                <div className="vc-vw-we-status">
                    <span className="vc-vw-we-title">
                        {snap.activeAccentColor && (
                            <span className="vc-vw-accent-dot" style={{ background: snap.activeAccentColor }} title={`${t("Accent", "M\u00E0u nh\u1EA5n")}: ${snap.activeAccentColor}`} />
                        )}
                        {snap.weStatus.found
                            ? `${snap.weStatus.activeTitle} [${snap.weStatus.activeType.toUpperCase()}]`
                            : t("Wallpaper Engine Sync", "\u0110\u1ED3ng B\u1ED9 Wallpaper Engine")}
                        {snap.weStatus.found ? ` - ${snap.weStatus.monitor}` : ""}
                        <VwHintBadge
                            text={t(
                                "Connects directly to your running Steam Wallpaper Engine config.json and workshop folder - supports Video, Web, and native Scene (.pkg) wallpapers via WebWallGL.",
                                "K\u1EBFt n\u1ED1i tr\u1EF1c ti\u1EBFp v\u1EDBi Wallpaper Engine c\u1EE7a b\u1EA1n (Video, Web v\u00E0 c\u1EA3 file Scene .pkg qua engine WebWallGL t\u00EDch h\u1EE3p)."
                            )}
                        />
                    </span>
                    <span className="vc-vw-we-sub">
                        {snap.weStatus.found
                            ? t("Pick any wallpaper below or sync active monitor automatically", "Ch\u1ECDn h\u00ECnh n\u1EC1n b\u00EAn d\u01B0\u1EDBi ho\u1EB7c t\u1EF1 \u0111\u1ED9ng \u0111\u1ED3ng b\u1ED9 theo m\u00E0n h\u00ECnh ch\u00EDnh")
                            : hasNative
                                ? (snap.weStatus.error ? localizeRuntime(snap.weStatus.error) : "") || t("Click Sync Active to detect Wallpaper Engine", "B\u1EA5m \u0110\u1ED3ng b\u1ED9 \u0111\u1EC3 nh\u1EADn di\u1EC7n Wallpaper Engine")
                                : t("Native helper requires Equicord Desktop", "T\u00EDnh n\u0103ng n\u00E0y c\u1EA7n Equicord Desktop")}
                    </span>
                </div>
                <div className="vc-vw-we-controls">
                    <VwTipWrap text={t("Detect the wallpaper currently running on Wallpaper Engine and apply it to Discord right now.", "Nh\u1EADn di\u1EC7n v\u00E0 \u00E1p d\u1EE5ng ngay h\u00ECnh n\u1EC1n \u0111ang ch\u1EA1y trong Wallpaper Engine.")}>
                        <Button variant="primary" size="xs" onClick={() => void syncFromWallpaperEngine({ silent: false, forceRefresh: true })}>
                            {t("Sync Active", "\u0110\u1ED3ng b\u1ED9")}
                        </Button>
                    </VwTipWrap>
                    <VwTipWrap text={t("Jump to the next wallpaper in your scanned Wallpaper Engine library.", "Chuy\u1EC3n nhanh sang h\u00ECnh n\u1EC1n k\u1EBF ti\u1EBFp trong th\u01B0 vi\u1EC7n Wallpaper Engine.")}>
                        <Button variant="secondary" size="xs" onClick={() => void rotateNextWeWallpaper(false)}>
                            {t("Next", "K\u1EBF ti\u1EBFp")}
                        </Button>
                    </VwTipWrap>
                    <VwTipWrap text={t("When ON, whenever you switch wallpapers inside Wallpaper Engine, Discord automatically updates to match.", "Khi B\u1EACT, m\u1ED7i l\u1EA7n b\u1EA1n \u0111\u1ED5i h\u00ECnh n\u1EC1n trong Wallpaper Engine th\u00EC Discord c\u0169ng t\u1EF1 \u0111\u1ED5i theo.")}>
                        <Button
                            variant={s.weAutoSync ? "positive" : "secondary"}
                            size="xs"
                            onClick={() => {
                                const next = !s.weAutoSync;
                                settings.store.weAutoSync = next;
                                syncWeAutoWatcher();
                                if (next) void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                                else showToast({ text: t("Wallpaper Engine Auto-Sync turned off", "\u0110\u00E3 t\u1EAFt T\u1EF1 \u0111\u1ED9ng \u0111\u1ED3ng b\u1ED9 Wallpaper Engine"), variant: "default" });
                            }}
                        >
                            {s.weAutoSync ? t("Auto-Sync: ON", "T\u1EF1 \u0111\u1ED9ng: B\u1EACT") : t("Auto-Sync: OFF", "T\u1EF1 \u0111\u1ED9ng: T\u1EAET")}
                        </Button>
                    </VwTipWrap>
                    <VwTipWrap text={snap.audioSyncAvailable
                        ? t("Streams real-time Windows WASAPI audio spectrum (Rust sidecar) into audio-reactive WebGL scenes.", "Truy\u1EC1n ph\u1ED5 \u00E2m thanh Windows WASAPI th\u1EDDi gian th\u1EF1c (Rust sidecar) \u0111\u1EC3 scene WebGL nh\u1EA3y theo nh\u1EA1c.")
                        : t("Rust WASAPI audio sidecar not found (uses smooth simulated audio spectrum when enabled).", "Kh\u00F4ng t\u00ECm th\u1EA5y Rust WASAPI sidecar (s\u1EBD d\u00F9ng ph\u1ED5 \u00E2m thanh gi\u1EA3 l\u1EADp m\u01B0\u1EE3t).")}>
                        <Button
                            variant={snap.audioSyncRunning ? "positive" : "secondary"}
                            size="xs"
                            onClick={() => {
                                const next = !s.weAudioSync;
                                settings.store.weAudioSync = next;
                                void syncAudioSidecarState(true);
                                showToast({
                                    text: next
                                        ? t("Enabled live Windows WASAPI audio sync", "\u0110\u00E3 b\u1EADt \u0111\u1ED3ng b\u1ED9 \u00E2m thanh Windows WASAPI")
                                        : t("Switched to simulated audio fallback", "\u0110\u00E3 chuy\u1EC3n sang \u00E2m thanh gi\u1EA3 l\u1EADp"),
                                    variant: "default"
                                });
                            }}
                        >
                            {snap.audioSyncRunning
                                ? t("WASAPI Audio: ON", "\u00C2m thanh WASAPI: B\u1EACT")
                                : (s.weAudioSync && !snap.audioSyncAvailable
                                    ? t("Audio: Fallback", "\u00C2m thanh: Gi\u1EA3 l\u1EADp")
                                    : t("WASAPI Audio: OFF", "\u00C2m thanh WASAPI: T\u1EAET"))}
                        </Button>
                    </VwTipWrap>
                    {snap.weOverride && (
                        <>
                            <VwTipWrap text={t("Apply this active wallpaper to your Windows desktop Wallpaper Engine as well.", "\u00C1p d\u1EE5ng lu\u00F4n h\u00ECnh n\u1EC1n n\u00E0y ra m\u00E0n h\u00ECnh Desktop Windows trong Wallpaper Engine.")}>
                                <Button
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => {
                                        if (!snap.weOverride?.folderPath || !Native?.applyWallpaperToDesktopWe) return;
                                        void Native.applyWallpaperToDesktopWe(snap.weOverride.folderPath, s.weCustomPath).then(r => {
                                            if (r?.ok) {
                                                showToast({ text: `${t("Applied to desktop Wallpaper Engine", "\u0110\u00E3 \u00E1p d\u1EE5ng ra Desktop WE")}: ${snap.weOverride?.title}`, variant: "success" });
                                            } else if (r?.error) {
                                                showToast({ text: r.error, variant: "critical" });
                                            }
                                        });
                                    }}
                                >
                                    {t("Desktop WE", "Ra Desktop")}
                                </Button>
                            </VwTipWrap>
                            <VwTipWrap text={t("Open this wallpaper's Steam Workshop folder in Explorer.", "M\u1EDF th\u01B0 m\u1EE5c ch\u1EE9a h\u00ECnh n\u1EC1n n\u00E0y trong File Explorer.")}>
                                <Button
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => {
                                        if (!snap.weOverride?.folderPath || !Native?.openWallpaperEngineFolder) return;
                                        void Native.openWallpaperEngineFolder(snap.weOverride.folderPath, s.weCustomPath).then(r => {
                                            if (!r?.ok && r?.error) showToast({ text: r.error, variant: "critical" });
                                        });
                                    }}
                                >
                                    {t("Folder", "Th\u01B0 m\u1EE5c")}
                                </Button>
                            </VwTipWrap>
                            <VwTipWrap text={t("Stop using the Wallpaper Engine override and fall back to your local video or video URL.", "Tho\u00E1t ch\u1EBF \u0111\u1ED9 Wallpaper Engine v\u00E0 quay l\u1EA1i video n\u1ED9i b\u1ED9 ho\u1EB7c URL m\u1EB7c \u0111\u1ECBnh.")}>
                                <Button variant="dangerSecondary" size="xs" onClick={() => void clearWeOverride(false)}>
                                    {t("Exit WE", "Tho\u00E1t WE")}
                                </Button>
                            </VwTipWrap>
                        </>
                    )}
                </div>
            </div>

            <div className="vc-vw-we-toolbar">
                <div className="vc-vw-segmented">
                    {([
                        ["webgl", "Live WebGL"],
                        ["living", "Living 4K"],
                        ["animated", "GIF"],
                        ["static", t("Still", "\u1EA2nh t\u0129nh")]
                    ] as const).map(([modeVal, label]) => (
                        <Tooltip key={modeVal} text={sceneModeTooltips[modeVal]}>
                            {tooltipProps => (
                                <button
                                    {...tooltipProps}
                                    type="button"
                                    className="vc-vw-seg-btn"
                                    data-active={(s.weSceneMode || "webgl") === modeVal}
                                    onClick={() => {
                                        if ((s.weSceneMode || "webgl") === modeVal) return;
                                        settings.store.weSceneMode = modeVal;
                                        if (vwState.activeWeOverride) void reapplyCurrentWeWallpaper(false);
                                    }}
                                >
                                    {label}
                                </button>
                            )}
                        </Tooltip>
                    ))}
                </div>
                {snap.weStatus.monitors.length > 1 && snap.weStatus.monitors.map(mon => (
                    <VwTipWrap key={mon} text={t(`Sync from Wallpaper Engine ${mon}`, `\u0110\u1ED3ng b\u1ED9 Wallpaper Engine t\u1EEB m\u00E0n h\u00ECnh ${mon}`)}>
                        <Button
                            variant={(s.weMonitor === mon || (s.weMonitor === "auto" && snap.weStatus.monitor === mon)) ? "primary" : "secondary"}
                            size="xs"
                            onClick={() => {
                                settings.store.weMonitor = mon;
                                void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                            }}
                        >
                            {mon}
                        </Button>
                    </VwTipWrap>
                ))}
            </div>

            <div className="vc-vw-we-toolbar">
                <div className="vc-vw-search-control" style={{ display: "flex", gap: 6, flex: "1 1 260px", minWidth: 0 }}>
                <input
                    className="vc-vw-name-input"
                    type="text"
                    placeholder={t("Search Wallpaper Engine library...", "T\u00ECm trong th\u01B0 vi\u1EC7n Wallpaper Engine...")}
                    value={searchDraft}
                    style={{ flex: 1, minWidth: 0 }}
                    onChange={e => setSearchDraft(e.target.value)}
                />
                <button
                    type="button"
                    className="vc-vw-search-clear"
                    aria-label={t("Clear search", "X\u00F3a t\u00ECm ki\u1EBFm")}
                    title={t("Clear search", "X\u00F3a t\u00ECm ki\u1EBFm")}
                    disabled={!searchDraft}
                    style={{ border: 0, background: "transparent", color: "inherit", cursor: searchDraft ? "pointer" : "default", fontSize: 18, width: 24 }}
                    onClick={() => setSearchDraft("")}
                >
                    x
                </button>
                </div>
                <VwTipWrap text={t("Show every scanned Wallpaper Engine item", "Hi\u1EC3n th\u1ECB t\u1EA5t c\u1EA3 h\u00ECnh n\u1EC1n trong th\u01B0 vi\u1EC7n")}>
                    <Button variant={weFilter === "all" ? "primary" : "secondary"} size="xs" onClick={() => setWeFilter("all")}>
                        {t("All", "T\u1EA5t c\u1EA3")} ({weItems.length})
                    </Button>
                </VwTipWrap>
                <VwTipWrap text={t("Filter to animated, video, or interactive items", "Ch\u1EC9 l\u1ECDc c\u00E1c h\u00ECnh n\u1EC1n c\u00F3 chuy\u1EC3n \u0111\u1ED9ng")}>
                    <Button variant={weFilter === "animated" ? "primary" : "secondary"} size="xs" onClick={() => setWeFilter("animated")}>
                        {t("Animated", "Chuy\u1EC3n \u0111\u1ED9ng")} ({weAnimCount})
                    </Button>
                </VwTipWrap>
                <VwTipWrap text={t("Filter to 60fps Video, Web, or Live WebGL Scene wallpapers", "Ch\u1EC9 l\u1ECDc c\u00E1c h\u00ECnh n\u1EC1n Video / Web / Live WebGL")}>
                    <Button variant={weFilter === "video" ? "primary" : "secondary"} size="xs" onClick={() => setWeFilter("video")}>
                        WebGL/Video ({weVideoCount})
                    </Button>
                </VwTipWrap>
                <VwTipWrap text={t("Show only your starred favorite wallpapers", "Ch\u1EC9 hi\u1EC3n th\u1ECB h\u00ECnh n\u1EC1n \u0111\u00E3 g\u1EAFn sao y\u00EAu th\u00EDch")}>
                    <Button variant={weFilter === "favorites" ? "primary" : "secondary"} size="xs" onClick={() => setWeFilter("favorites")}>
                        {t("Favorites", "Y\u00EAu th\u00EDch")} ({weFavCount})
                    </Button>
                </VwTipWrap>
                <VwTipWrap text={t("Filter to audio-reactive wallpapers supporting WASAPI sound spectrum", "Ch\u1EC9 l\u1ECDc c\u00E1c h\u00ECnh n\u1EC1n nh\u1EA3y theo nh\u1EA1c WASAPI")}>
                    <Button variant={weFilter === "audio" ? "primary" : "secondary"} size="xs" onClick={() => setWeFilter("audio")}>
                        {t("Audio", "Nh\u1EA1c")} ({weAudioCount})
                    </Button>
                </VwTipWrap>
                <VwTipWrap text={t("Rescan Steam workshop & Wallpaper Engine folders", "Qu\u00E9t l\u1EA1i th\u01B0 m\u1EE5c Wallpaper Engine tr\u00EAn \u1ED5 \u0111\u0129a")}>
                    <Button variant="secondary" size="xs" onClick={() => void loadWeLibrary(false)}>
                        {weLoading ? "..." : t("Refresh", "L\u00E0m m\u1EDBi")}
                    </Button>
                </VwTipWrap>
                <VwTipWrap text={t("Recursively crawl Videos, Pictures, Downloads, Desktop & OneDrive for loose video/image wallpapers", "T\u1EF1 \u0111\u1ED9ng c\u00E0o Videos, Pictures, Downloads, Desktop & OneDrive \u0111\u1EC3 t\u00ECm video/\u1EA3nh l\u00E0m h\u00ECnh n\u1EC1n")}>
                    <Button
                        variant={s.crawlAllUserPaths ? "primary" : "secondary"}
                        size="xs"
                        onClick={() => {
                            settings.store.crawlAllUserPaths = !settings.store.crawlAllUserPaths;
                            void loadWeLibrary(false);
                        }}
                    >
                        {t("Crawl User Folders", "C\u00E0o Th\u01B0 M\u1EE5c User")}
                    </Button>
                </VwTipWrap>
                <VwTipWrap text={t("Pick any folder on your PC to add into Library scan", "Ch\u1ECDn b\u1EA5t k\u1EF3 th\u01B0 m\u1EE5c n\u00E0o tr\u00EAn m\u00E1y \u0111\u1EC3 th\u00EAm v\u00E0o th\u01B0 vi\u1EC7n")}>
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
                                for (const p of picked) {
                                    if (!cur.some(x => x.toLowerCase() === p.toLowerCase())) cur.push(p);
                                }
                                settings.store.extraScanPaths = cur.join("; ");
                                void loadWeLibrary(false);
                            });
                        }}
                    >
                        {t("+ Folder", "+ Th\u01B0 M\u1EE5c")}
                    </Button>
                </VwTipWrap>
            </div>

            {topTags.length > 0 && (
                <div className="vc-vw-tag-row">
                    <button
                        type="button"
                        className="vc-vw-tag-chip"
                        data-active={!weTag}
                        onClick={() => setWeTag("")}
                    >
                        {t("All Tags", "T\u1EA5t c\u1EA3 th\u1EBB")}
                    </button>
                    {topTags.map(tag => (
                        <button
                            key={tag}
                            type="button"
                            className="vc-vw-tag-chip"
                            data-active={weTag === tag}
                            onClick={() => setWeTag(weTag === tag ? "" : tag)}
                        >
                            {tag}
                        </button>
                    ))}
                </div>
            )}

            {weItems.length > 0 ? (
                <>
                    <div className="vc-vw-we-grid vc-vw-scroll" onScroll={handleGridScroll}>
                        {filteredWeItems.slice(0, visibleCount).map(({ prepared, favorite }) => {
                            const CardComp = getMemoWeLibraryCard();
                            return (
                                <CardComp
                                    key={prepared.item.folderPath}
                                    prepared={prepared}
                                    favorite={favorite}
                                    selected={selectedFolderKey === prepared.folderLower}
                                    t={t}
                                />
                            );
                        })}
                    </div>
                    {filteredWeItems.length > visibleCount && (
                        <div className="vc-vw-actions">
                            <Button variant="secondary" size="xs" onClick={() => setVisibleCount(count => Math.min(filteredWeItems.length, count + 48))}>
                                {t(`Load More (${visibleCount} of ${filteredWeItems.length})`, `T\u1EA3i Th\u00EAm (${visibleCount}/${filteredWeItems.length})`)}
                            </Button>
                        </div>
                    )}
                </>
            ) : (
                <div className="vc-vw-empty-box">
                    <span>
                        {weLoading
                            ? t("Scanning Wallpaper Engine folders...", "\u0110ang qu\u00E9t th\u01B0 m\u1EE5c Wallpaper Engine...")
                            : t("No wallpapers loaded yet.", "Ch\u01B0a t\u1EA3i h\u00ECnh n\u1EC1n n\u00E0o.")}
                    </span>
                    {!weLoading && (
                        <Button variant="secondary" size="xs" onClick={() => void loadWeLibrary(false)}>
                            {t("Scan Wallpaper Engine Library", "Qu\u00E9t th\u01B0 vi\u1EC7n Wallpaper Engine")}
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}

let cachedMemoWeLibraryTab: React.ComponentType<React.ComponentProps<typeof WeLibraryTab>> | null = null;
function getMemoWeLibraryTab() {
    return cachedMemoWeLibraryTab || (cachedMemoWeLibraryTab = React.memo(WeLibraryTab, (prev, next) =>
        prev.t === next.t
        && prev.weItems === next.weItems
        && prev.weLoading === next.weLoading
        && prev.weFilter === next.weFilter
        && prev.weTag === next.weTag
        && prev.setWeFilter === next.setWeFilter
        && prev.setWeTag === next.setWeTag
        && prev.loadWeLibrary === next.loadWeLibrary
        && prev.sceneModeTooltips === next.sceneModeTooltips
        && prev.favoriteKey === next.favoriteKey
        && prev.weStatusKey === next.weStatusKey
        && prev.weOverrideKey === next.weOverrideKey
        && prev.selectedFolderKey === next.selectedFolderKey
        && prev.snap.activeAccentColor === next.snap.activeAccentColor
        && prev.snap.audioSyncAvailable === next.snap.audioSyncAvailable
        && prev.snap.audioSyncRunning === next.snap.audioSyncRunning
    ));
}

function WePropertiesTab({
    t,
    snap,
    folderKey,
    visibleProps,
    interactivePropsCount,
    hasPropOverrides,
    propOverrides,
    mergedPropValues,
    conditionKey
}: {
    t: TranslateFn;
    snap: StatusSnapshot;
    folderKey: string;
    visibleProps: WePropertyDescriptor[];
    interactivePropsCount: number;
    hasPropOverrides: boolean;
    propOverrides: Record<string, boolean | number | string>;
    mergedPropValues: Record<string, unknown>;
    conditionKey: string;
}) {
    const visibleOptionsByKey = React.useMemo(() => {
        const map = new Map<string, WePropertyOption[]>();
        for (const prop of visibleProps) {
            if (prop.type !== "combo" || !prop.options) continue;
            map.set(prop.key, prop.options.filter(option => weEvalCondition(option.condition, mergedPropValues)));
        }
        return map;
    }, [visibleProps, conditionKey]);
    return (
        <div className="vc-vw-surface">
            {snap.weOverride && visibleProps.length > 0 ? (
                <>
                    <div className="vc-vw-we-head">
                        <div className="vc-vw-we-status">
                            <span className="vc-vw-we-title">
                                {snap.activeAccentColor && (
                                    <span className="vc-vw-accent-dot" style={{ background: snap.activeAccentColor }} title={`${t("Scheme Color", "M\u00E0u ch\u1EE7 \u0111\u1EA1o")}: ${snap.activeAccentColor}`} />
                                )}
                                {snap.weOverride.title}
                                <VwHintBadge
                                    text={t(
                                        "Native User Properties imported directly from this wallpaper's project.json. Edits apply live and save per wallpaper.",
                                        "Thu\u1ED9c t\u00EDnh g\u1ED1c t\u1EEB project.json c\u1EE7a Wallpaper Engine. M\u1ECDi ch\u1EC9nh s\u1EEDa \u00E1p d\u1EE5ng tr\u1EF1c ti\u1EBFp v\u00E0 t\u1EF1 l\u01B0u ri\u00EAng theo t\u1EEBng h\u00ECnh n\u1EC1n."
                                    )}
                                />
                            </span>
                            <span className="vc-vw-we-sub">
                                {t(
                                    `${interactivePropsCount} native Wallpaper Engine properties (changes apply live)`,
                                    `${interactivePropsCount} thu\u1ED9c t\u00EDnh Wallpaper Engine g\u1ED1c (\u00E1p d\u1EE5ng tr\u1EF1c ti\u1EBFp)`
                                )}
                            </span>
                        </div>
                        {hasPropOverrides && (
                            <VwTipWrap text={t("Restore all custom properties back to Wallpaper Engine defaults", "Kh\u00F4i ph\u1EE5c m\u1ECDi thu\u1ED9c t\u00EDnh v\u1EC1 gi\u00E1 tr\u1ECB g\u1ED1c")}>
                                <Button variant="secondary" size="xs" onClick={() => void resetWePropertyOverrides()}>
                                    {t("Reset WE Props", "\u0110\u1EB7t l\u1EA1i thu\u1ED9c t\u00EDnh")}
                                </Button>
                            </VwTipWrap>
                        )}
                    </div>

                    <div className="vc-vw-props-grid vc-vw-scroll">
                        {visibleProps.map(prop => {
                            const curVal = prop.key in propOverrides ? propOverrides[prop.key] : prop.value;
                            const ControlComp = getMemoWePropertyControl();
                            return (
                                <ControlComp
                                    key={`${folderKey}:${prop.type === "text" ? "sec:" : ""}${prop.key}`}
                                    prop={prop}
                                    folderKey={folderKey}
                                    curVal={curVal}
                                    visibleOptions={visibleOptionsByKey.get(prop.key)}
                                />
                            );
                        })}
                    </div>
                </>
            ) : (
                <div className="vc-vw-empty-box">
                    <span>
                        {snap.weOverride
                            ? t(
                                `"${snap.weOverride.title}" has no configurable Wallpaper Engine properties.`,
                                `"${snap.weOverride.title}" kh\u00F4ng c\u00F3 thu\u1ED9c t\u00EDnh t\u00F9y ch\u1EC9nh n\u00E0o.`
                            )
                            : t(
                                "Sync a Wallpaper Engine wallpaper to customize its native properties here.",
                                "H\u00E3y \u0111\u1ED3ng b\u1ED9 m\u1ED9t h\u00ECnh n\u1EC1n Wallpaper Engine \u0111\u1EC3 t\u00F9y ch\u1EC9nh thu\u1ED9c t\u00EDnh t\u1EA1i \u0111\u00E2y."
                            )}
                    </span>
                    {!snap.weOverride && (
                        <Button variant="primary" size="xs" onClick={() => void syncFromWallpaperEngine({ silent: false, forceRefresh: true })}>
                            {t("Sync Active Wallpaper", "\u0110\u1ED3ng b\u1ED9 h\u00ECnh n\u1EC1n hi\u1EC7n t\u1EA1i")}
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}

let cachedMemoWePropertiesTab: React.ComponentType<React.ComponentProps<typeof WePropertiesTab>> | null = null;
function getMemoWePropertiesTab() {
    return cachedMemoWePropertiesTab || (cachedMemoWePropertiesTab = React.memo(WePropertiesTab, (prev, next) =>
        prev.t === next.t
        && prev.snap.weOverride === next.snap.weOverride
        && prev.snap.weOverride?.title === next.snap.weOverride?.title
        && prev.snap.weOverride?.folderPath === next.snap.weOverride?.folderPath
        && prev.snap.weOverride?.mediaPath === next.snap.weOverride?.mediaPath
        && prev.snap.weOverrideSignature === next.snap.weOverrideSignature
        && prev.snap.activeAccentColor === next.snap.activeAccentColor
        && prev.folderKey === next.folderKey
        && prev.visibleProps === next.visibleProps
        && prev.interactivePropsCount === next.interactivePropsCount
        && prev.hasPropOverrides === next.hasPropOverrides
        && prev.propOverrides === next.propOverrides
        && prev.conditionKey === next.conditionKey
    ));
}

function LooksLibraryTab({
    t,
    snap,
    importInputRef
}: {
    t: TranslateFn;
    snap: StatusSnapshot;
    importInputRef: React.RefObject<HTMLInputElement | null>;
}) {
    const s = settings.use(["webglFps", "webglRenderScale"]);
    const [presetName, setPresetName] = React.useState("");
    const lookCopy = getLocalizedLookCopy(t);
    return (
        <div className="vc-vw-surface">
            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("Look Presets for Liquid Glass+", "B\u1ED9 l\u1ECDc nhanh cho Liquid Glass+")}
                    <VwHintBadge
                        text={t(
                            "One-click optical filter presets tuning brightness, blur, contrast, vignette, and speed for readability over glass.",
                            "B\u1ED9 l\u1ECDc quang h\u1ECDc 1 ch\u1EA1m gi\u00FAp c\u00E2n ch\u1EC9nh s\u00E1ng, m\u1EDD n\u1EC1n, vi\u1EC1n t\u1ED1i v\u00E0 t\u1ED1c \u0111\u1ED9 \u0111\u1EC3 ch\u1EEF chat d\u1EC5 \u0111\u1ECDc nh\u1EA5t."
                        )}
                    />
                </span>
            </div>
            <div className="vc-vw-looks-grid">
                {LOOK_PRESETS.map(preset => (
                    <Tooltip key={preset.id} text={lookCopy.tooltips[preset.id] || preset.label}>
                        {tooltipProps => (
                            <button
                                {...tooltipProps}
                                type="button"
                                className="vc-vw-look-btn"
                                onClick={() => {
                                    applyFilterValues(preset.filters);
                                    const title = lookCopy.titles[preset.id] || preset.label;
                                    showToast({ text: `${t("Applied look", "\u0110\u00E3 \u00E1p d\u1EE5ng")}: ${title}`, variant: "success" });
                                }}
                            >
                                <span className="vc-vw-look-title">{lookCopy.titles[preset.id] || preset.label}</span>
                                <span className="vc-vw-look-hint">{lookCopy.hints[preset.id] || t("Preset", "M\u1EABu c\u00F3 s\u1EB5n")}</span>
                            </button>
                        )}
                    </Tooltip>
                ))}
            </div>

            <div className="vc-vw-perf-bar">
                <div className="vc-vw-perf-group">
                    <Tooltip text={t(
                        "Cap frame rate of Live WebGL scenes. Lowering to 30 FPS halves GPU usage while staying smooth.",
                        "Gi\u1EDBi h\u1EA1n FPS c\u1EE7a scene Live WebGL. Ch\u1ECDn 30 FPS s\u1EBD gi\u1EA3m m\u1ED9t n\u1EEDa t\u1EA3i GPU m\u00E0 v\u1EABn m\u01B0\u1EE3t."
                    )}>
                        {tooltipProps => (
                            <span {...tooltipProps} className="vc-vw-perf-label">
                                WebGL FPS <span className="vc-vw-hint-inline">?</span>
                            </span>
                        )}
                    </Tooltip>
                    <div className="vc-vw-segmented">
                        {([60, 30, 15] as const).map(fpsVal => (
                            <button
                                key={fpsVal}
                                type="button"
                                className="vc-vw-seg-btn"
                                data-active={(Number(s.webglFps) || 60) === fpsVal}
                                onClick={() => {
                                    settings.store.webglFps = fpsVal;
                                }}
                            >
                                {fpsVal}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="vc-vw-perf-group">
                    <Tooltip text={t(
                        "Internal WebGL resolution scale. Using 0.75x keeps shaders soft behind frosted glass while drastically saving GPU power.",
                        "T\u1EF7 l\u1EC7 ph\u00E2n gi\u1EA3i n\u1ED9i b\u1ED9 WebGL. M\u1EE9c 0.75x cho \u0111\u1ED9 m\u01B0\u1EE3t cao sau l\u1EDBp k\u00EDnh m\u1EDD v\u00E0 ti\u1EBFt ki\u1EC7m GPU r\u1EA5t t\u1ED1t."
                    )}>
                        {tooltipProps => (
                            <span {...tooltipProps} className="vc-vw-perf-label">
                                {t("Render Scale", "T\u1EF7 l\u1EC7 Render")} <span className="vc-vw-hint-inline">?</span>
                            </span>
                        )}
                    </Tooltip>
                    <div className="vc-vw-segmented">
                        {([
                            [0, t("Auto", "T\u1EF1 \u0111\u1ED9ng")],
                            [1, "1.0x"],
                            [0.75, "0.75x"]
                        ] as const).map(([dprVal, lbl]) => (
                            <button
                                key={String(dprVal)}
                                type="button"
                                className="vc-vw-seg-btn"
                                data-active={(Number(s.webglRenderScale) || 0) === dprVal}
                                onClick={() => {
                                    settings.store.webglRenderScale = dprVal;
                                }}
                            >
                                {lbl}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            <div className="vc-vw-section-header">
                <span className="vc-vw-section-label">
                    {t("Saved Presets", "Preset \u0111\u00E3 l\u01B0u")} ({snap.library.length})
                    <VwHintBadge
                        text={t(
                            "Save your favorite wallpaper URL or local video together with custom filter settings, or export/import presets as JSON files.",
                            "L\u01B0u l\u1EA1i URL h\u00ECnh n\u1EC1n ho\u1EB7c video n\u1ED9i b\u1ED9 k\u00E8m b\u1ED9 l\u1ECDc hi\u1EC7n t\u1EA1i, ho\u1EB7c xu\u1EA5t/nh\u1EADp file JSON \u0111\u1EC3 chia s\u1EBB."
                        )}
                    />
                </span>
                <div className="vc-vw-actions">
                    <VwTipWrap text={t("Download saved presets as a shareable .json file", "T\u1EA3i xu\u1ED1ng c\u00E1c preset \u0111\u00E3 l\u01B0u d\u1EA1ng file .json")}>
                        <Button variant="secondary" size="xs" onClick={exportUrlPresets}>{t("Export JSON", "Xu\u1EA5t JSON")}</Button>
                    </VwTipWrap>
                    <VwTipWrap text={t("Load presets from a previously exported .json file", "N\u1EA1p th\u00EAm preset t\u1EEB file .json")}>
                        <Button variant="secondary" size="xs" onClick={() => importInputRef.current?.click()}>{t("Import JSON", "Nh\u1EADp JSON")}</Button>
                    </VwTipWrap>
                </div>
            </div>

            <div className="vc-vw-save-row">
                <input
                    className="vc-vw-name-input"
                    type="text"
                    placeholder={t("Preset name (leave blank to auto-name)...", "T\u00EAn preset (\u0111\u1EC3 tr\u1ED1ng s\u1EBD t\u1EF1 \u0111\u1EB7t)...")}
                    value={presetName}
                    onChange={e => setPresetName(e.target.value)}
                />
                <VwTipWrap text={t("Snapshot your active wallpaper source & current optical sliders into your preset library", "L\u01B0u ngu\u1ED3n h\u00ECnh n\u1EC1n hi\u1EC7n t\u1EA1i v\u00E0 to\u00E0n b\u1ED9 th\u00F4ng s\u1ED1 b\u1ED9 l\u1ECDc v\u00E0o th\u01B0 vi\u1EC7n")}>
                    <Button
                        variant="primary"
                        size="xs"
                        onClick={() => {
                            void saveCurrentToLibrary(presetName).then(() => setPresetName(""));
                        }}
                    >
                        {t("Save Current", "L\u01B0u hi\u1EC7n t\u1EA1i")}
                    </Button>
                </VwTipWrap>
            </div>

            {snap.library.length > 0 && (
                <div className="vc-vw-library">
                    {snap.library.map(item => (
                        <Tooltip key={item.id} text={t(`Click to switch to preset "${item.name}"`, `B\u1EA5m \u0111\u1EC3 \u00E1p d\u1EE5ng preset "${item.name}"`)}>
                            {tooltipProps => (
                                <div
                                    {...tooltipProps}
                                    className="vc-vw-lib-item"
                                    data-active={snap.activePresetId === item.id}
                                    onClick={() => void activateLibraryPreset(item)}
                                >
                                    <div className="vc-vw-lib-info">
                                        <span className="vc-vw-lib-name">{item.name}</span>
                                        <span className="vc-vw-lib-sub">
                                            {item.kind === "local" ? `${t("Local", "M\u00E1y")} - ${formatBytes(item.fileSize || 0)}` : t("Remote URL", "URL Tr\u1EF1c tuy\u1EBFn")}
                                        </span>
                                    </div>
                                    <button
                                        className="vc-vw-lib-del"
                                        type="button"
                                        aria-label={`${t("Delete", "X\u00F3a")} ${item.name}`}
                                        onClick={e => {
                                            e.stopPropagation();
                                            void deleteLibraryPreset(item.id);
                                        }}
                                    >
                                        x
                                    </button>
                                </div>
                            )}
                        </Tooltip>
                    ))}
                </div>
            )}
        </div>
    );
}

let cachedMemoLooksLibraryTab: React.ComponentType<React.ComponentProps<typeof LooksLibraryTab>> | null = null;
function getMemoLooksLibraryTab() {
    return cachedMemoLooksLibraryTab || (cachedMemoLooksLibraryTab = React.memo(LooksLibraryTab, (prev, next) =>
        prev.t === next.t
        && prev.snap.library === next.snap.library
        && prev.snap.activePresetId === next.snap.activePresetId
        && prev.importInputRef === next.importInputRef
    ));
}

function deckSnapshotChanged(previous: StatusSnapshot, next: StatusSnapshot) {
    const previousWeStatus = [
        previous.weStatus.found, previous.weStatus.monitor, previous.weStatus.monitors.join("\u0000"),
        previous.weStatus.activeTitle, previous.weStatus.activeType, previous.weStatus.error || ""
    ].join("\u0001");
    const nextWeStatus = [
        next.weStatus.found, next.weStatus.monitor, next.weStatus.monitors.join("\u0000"),
        next.weStatus.activeTitle, next.weStatus.activeType, next.weStatus.error || ""
    ].join("\u0001");
    const previousWeOverride = previous.weOverride
        ? [previous.weOverride.itemId, previous.weOverride.title, previous.weOverride.folderPath, previous.weOverride.mediaPath].join("\u0001")
        : "";
    const nextWeOverride = next.weOverride
        ? [next.weOverride.itemId, next.weOverride.title, next.weOverride.folderPath, next.weOverride.mediaPath].join("\u0001")
        : "";
    return previous.cachedPaused !== next.cachedPaused
        || previous.uiSignature !== next.uiSignature
        || previous.localMeta !== next.localMeta
        || previous.weOverrideSignature !== next.weOverrideSignature
        || previousWeStatus !== nextWeStatus
        || previousWeOverride !== nextWeOverride
        || previous.activeAccentColor !== next.activeAccentColor
        || previous.activePropOverrides !== next.activePropOverrides
        || previous.activeSource !== next.activeSource
        || previous.activeMediaKind !== next.activeMediaKind
        || previous.errorMessage !== next.errorMessage
        || previous.activePresetId !== next.activePresetId
        || previous.library !== next.library
        || previous.audioSyncAvailable !== next.audioSyncAvailable
        || previous.audioSyncRunning !== next.audioSyncRunning;
}

export function VideoWallpaperControlDeck({ studio = false }: { studio?: boolean; } = {}) {
    const fileInputRef = React.useRef<HTMLInputElement>(null);
    const importInputRef = React.useRef<HTMLInputElement>(null);
    const previewVideoRef = React.useRef<HTMLVideoElement>(null);
    const [isDragging, setIsDragging] = React.useState(false);
    const [isSavingLocalVideo, setIsSavingLocalVideo] = React.useState(false);
    const [savingLocalVideoSize, setSavingLocalVideoSize] = React.useState(0);
    const [activeTab, setActiveTab] = React.useState<"we" | "workshop" | "props" | "looks" | "engine">("we");
    const [weLoading, setWeLoading] = React.useState(false);
    const [weItems, setWeItems] = React.useState<WallpaperEngineItem[]>([]);
    const [weScannedOnce, setWeScannedOnce] = React.useState(false);
    const [weFilter, setWeFilter] = React.useState<"all" | "animated" | "video" | "audio" | "favorites">("all");
    const [weTag, setWeTag] = React.useState("");
    const [modalLinksEl, setModalLinksEl] = React.useState<HTMLElement | null>(null);
    const panelRef = React.useRef<HTMLDivElement | null>(null);
    const [, forceRender] = React.useReducer(x => x + 1, 0);
    const snapshotRef = React.useRef(getSnapshot());
    const refreshSnapshot = React.useCallback(() => {
        const previous = snapshotRef.current;
        const next = getSnapshot();
        if (next !== previous) {
            snapshotRef.current = next;
            if (deckSnapshotChanged(previous, next)) forceRender();
        }
    }, []);
    const s = settings.use([
        "videoUrl", "lightVideoUrl", "brightness", "contrast", "saturate", "blur", "tintOpacity", "vignette",
        "hueRotate", "videoOpacity", "playbackRate", "scale", "mirror", "fitMode", "objectPosition", "paused",
        "standaloneGlassShell", "uiLanguage"
    ]);
    const lang = getUiLang();
    const t = React.useCallback((en: string, vi: string) => tr(lang, en, vi), [lang]);
    const shellInfo = getStandaloneShellInfo();
    const { fitTooltips, sceneModeTooltips } = getLocalizedLookCopy(t);

    React.useEffect(() => {
        statusListeners.add(refreshSnapshot);
        const findModalLinks = () => {
            const modalRoot = panelRef.current?.closest('[role="dialog"], [class*="modal"]');
            const target = modalRoot?.querySelector(".vc-plugin-modal-links") as HTMLElement | null;
            if (target && !panelRef.current?.contains(target)) {
                setModalLinksEl(prev => (prev === target ? prev : target));
            }
        };
        findModalLinks();
        const raf = requestAnimationFrame(findModalLinks);
        const timer = window.setTimeout(findModalLinks, 120);
        return () => {
            statusListeners.delete(refreshSnapshot);
            cancelAnimationFrame(raf);
            window.clearTimeout(timer);
        };
    }, [refreshSnapshot]);

    const latestSnapshot = getSnapshot();
    if (latestSnapshot !== snapshotRef.current) snapshotRef.current = latestSnapshot;
    const snap = snapshotRef.current;
    const favoriteKey = Array.from(vwState.weFavorites).sort().join("\u0000");
    const weStatusKey = [
        snap.weStatus.found,
        snap.weStatus.monitor,
        snap.weStatus.monitors.join("\u0000"),
        snap.weStatus.activeTitle,
        snap.weStatus.activeType,
        snap.weStatus.error || ""
    ].join("\u0001");
    const weOverrideKey = snap.weOverride
        ? [snap.weOverride.itemId, snap.weOverride.title, snap.weOverride.folderPath, snap.weOverride.mediaPath].join("\u0001")
        : "";
    const selectedFolderKey = snap.weOverride?.folderPath?.toLowerCase() || "";
    const previewTarget = resolveTargetMedia();
    const previewSrc = snap.activeSource || previewTarget.url;
    const previewKind = snap.activeSource ? snap.activeMediaKind : previewTarget.kind;

    React.useEffect(() => {
        const el = previewVideoRef.current;
        if (!el || previewKind !== "video") return;
        el.playbackRate = s.playbackRate;
        if (snap.cachedPaused) el.pause();
        else void el.play().catch(() => {});
    }, [previewSrc, previewKind, s.playbackRate, snap.cachedPaused]);

    const loadWeLibrary = React.useCallback(async (silent = false) => {
        const nativeApi = typeof VencordNative !== "undefined" ? (VencordNative?.pluginHelpers?.VideoWallpaper as any) : undefined;
        if (!nativeApi?.listWallpaperEngineLibrary) {
            if (!silent) showToast({ text: t("Native bridge unavailable (rebuild Equicord Desktop)", "Kh\u00F4ng c\u00F3 Native bridge (c\u1EA7n build l\u1EA1i Equicord Desktop)"), variant: "critical" });
            return;
        }
        setWeLoading(true);
        try {
            const res = await nativeApi.listWallpaperEngineLibrary(
                settings.store.weCustomPath,
                settings.store.weMonitor,
                getLibraryScanOptions()
            );
            setWeScannedOnce(true);
            if (res.ok && res.found) {
                vwState.weLibraryCache = res.items;
                setWeItems(res.items);
            } else if (!silent) {
                showToast({ text: res.error || t("Wallpaper Engine library not found", "Kh\u00F4ng t\u00ECm th\u1EA5y th\u01B0 vi\u1EC7n Wallpaper Engine"), variant: "critical" });
            }
        } catch (err) {
            setWeScannedOnce(true);
            if (!silent) showToast({ text: `${t("Failed to read WE library", "L\u1ED7i \u0111\u1ECDc th\u01B0 vi\u1EC7n WE")}: ${String(err)}`, variant: "critical" });
        } finally {
            setWeLoading(false);
        }
    }, [t]);
    const handleLibraryUpdated = React.useCallback(async () => {
        await loadWeLibrary(true);
    }, [loadWeLibrary]);

    React.useEffect(() => {
        const nativeApi = typeof VencordNative !== "undefined" ? (VencordNative?.pluginHelpers?.VideoWallpaper as any) : undefined;
        if (activeTab === "we" && !weScannedOnce && !weLoading && nativeApi?.listWallpaperEngineLibrary) {
            void loadWeLibrary(true);
        }
    }, [activeTab, weScannedOnce, weLoading, loadWeLibrary]);

    const handleVideoFile = async (file?: File | null) => {
        if (!file) return;
        const allowedExt = /\.(mp4|webm|mov|m4v|mkv|ogv|ogg|ts|m2ts|wmv|avi|flv|jpg|jpeg|jfif|png|apng|webp|gif|avif|bmp|svg)$/i;
        if (!file.type.startsWith("video/") && !file.type.startsWith("image/") && !allowedExt.test(file.name)) {
            showToast({ text: t("Unsupported file. Pick a video (.mp4/.webm/.mkv/.mov) or image/GIF (.png/.jpg/.webp/.gif/.avif).", "File kh\u00F4ng h\u1ED7 tr\u1EE3. Ch\u1ECDn video (.mp4/.webm/.mkv/.mov) ho\u1EB7c \u1EA3nh/GIF."), variant: "critical" });
            return;
        }
        setSavingLocalVideoSize(file.size);
        setIsSavingLocalVideo(true);
        try {
            await saveLocalVideo(file);
        } catch (err) {
            if (err instanceof Error && err.name === "QuotaExceededError") {
                showToast({
                    text: `${t("Not enough local storage for this video", "Kh\u00F4ng \u0111\u1EE7 dung l\u01B0\u1EE3ng l\u01B0u video n\u1ED9i b\u1ED9")} (${formatBytes(file.size)}). ${t("Clear saved videos or free Discord storage space and try again.", "H\u00E3y x\u00F3a video \u0111\u00E3 l\u01B0u ho\u1EB7c gi\u1EA3i ph\u00F3ng dung l\u01B0\u1EE3ng Discord r\u1ED3i th\u1EED l\u1EA1i.")}`,
                    variant: "critical"
                });
            } else {
                showToast({ text: `${t("Could not save local video", "Kh\u00F4ng th\u1EC3 l\u01B0u video")}: ${String(err)}`, variant: "critical" });
            }
        } finally {
            setIsSavingLocalVideo(false);
            setSavingLocalVideoSize(0);
        }
    };

    const onFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        await handleVideoFile(file);
    };

    const onImportPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
            await importUrlPresets(file);
        } catch (err) {
            showToast({ text: `${t("Import failed", "Nh\u1EADp file th\u1EA5t b\u1EA1i")}: ${String(err)}`, variant: "critical" });
        }
    };

    const onDrop = async (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(false);
        await handleVideoFile(e.dataTransfer.files?.[0]);
    };

    const sourceLabel = snap.weOverride
        ? `WE (${snap.weOverride.weType}): ${snap.weOverride.title}`
        : snap.localMeta
            ? `${t("Local", "M\u00E1y")}: ${snap.localMeta.name} (${formatBytes(snap.localMeta.size)})`
            : previewSrc
                ? `URL: ${previewSrc}`
                : t("No video source set", "Ch\u01B0a ch\u1ECDn ngu\u1ED3n h\u00ECnh n\u1EC1n");

    const schema = snap.weOverride?.importedSettings?.propertiesSchema || [];
    const propOverrides = snap.activePropOverrides || {};
    const hasPropOverrides = Object.keys(propOverrides).length > 0;
    const folderKey = snap.weOverride?.folderPath?.toLowerCase() || "";
    const { mergedPropValues, visibleProps, interactivePropsCount } = React.useMemo(() => {
        const merged: Record<string, unknown> = {
            ...(snap.weOverride?.importedSettings?.rawProperties || {}),
            ...propOverrides
        };
        const visible = schema.filter(p => weEvalCondition(p.condition, merged));
        const interactiveCount = visible.filter(p => p.type !== "text").length;
        return { mergedPropValues: merged, visibleProps: visible, interactivePropsCount: interactiveCount };
    }, [schema, snap.weOverride?.importedSettings?.rawProperties, propOverrides]);
    const propConditionKey = Object.keys(mergedPropValues).sort()
        .map(key => `${key}:${typeof mergedPropValues[key]}:${String(mergedPropValues[key])}`)
        .join("\u0000");

    const shellBadgeLabel = shellInfo.externalTheme
        ? t("Theme Glass", "K\u00EDnh Theme")
        : shellInfo.active
            ? t("Standalone Glass", "K\u00EDnh \u0110\u1ED9c L\u1EADp")
            : t("Shell Off", "T\u1EAFt K\u00EDnh");

    const shellBadgeTooltip = shellInfo.externalTheme
        ? t(
            "External Liquid Glass+ theme detected. Built-in Standalone Glass Shell stays on standby automatically. Click to switch mode.",
            "\u0110\u00E3 ph\u00E1t hi\u1EC7n theme k\u00EDnh b\u00EAn ngo\u00E0i. L\u1EDBp K\u00EDnh \u0110\u1ED9c L\u1EADp t\u1EF1 \u0111\u1ED9ng nh\u01B0\u1EDDng quy\u1EC1n cho theme. B\u1EA5m \u0111\u1EC3 \u0111\u1ED5i ch\u1EBF \u0111\u1ED9."
        )
        : shellInfo.active
            ? t(
                `Standalone Glass Shell ACTIVE (${shellInfo.mode.toUpperCase()}): Makes vanilla Discord transparent with frosted Liquid Glass panels - no extra theme needed! Click to cycle Auto / On / Off.`,
                `K\u00EDnh \u0110\u1ED9c L\u1EADp \u0110ANG B\u1EACT (${shellInfo.mode.toUpperCase()}): T\u1EF1 l\u00E0m trong su\u1ED1t giao di\u1EC7n Discord g\u1ED1c v\u00E0 t\u1EA1o c\u00E1c khung k\u00EDnh m\u1EDD m\u00E0 kh\u00F4ng c\u1EA7n c\u00E0i th\u00EAm theme! B\u1EA5m \u0111\u1EC3 \u0111\u1ED5i Auto / B\u1EADt / T\u1EAFt.`
            )
            : t(
                "Standalone Glass Shell is OFF. Wallpaper sits behind Discord without changing opaque Discord panels. Click to re-enable Auto mode.",
                "\u0110ang T\u1EAET K\u00EDnh \u0110\u1ED9c L\u1EADp. N\u1EC1n v\u1EABn ch\u1EA1y ph\u00EDa sau nh\u01B0ng kh\u00F4ng l\u00E0m trong su\u1ED1t khung chat g\u1ED1c. B\u1EA5m \u0111\u1EC3 b\u1EADt l\u1EA1i Auto."
            );

    const cycleStandaloneMode = () => {
        const cur = (settings.store.standaloneGlassShell || "auto") as StandaloneMode;
        const next: StandaloneMode = cur === "auto" ? "on" : cur === "on" ? "off" : "auto";
        settings.store.standaloneGlassShell = next;
        syncStandaloneShellState();
        notifyUi();
        const msg = next === "auto"
            ? t("Glass Shell: Auto (enables automatically when no transparent theme is loaded)", "Ch\u1EBF \u0111\u1ED9 K\u00EDnh: T\u1EF1 \u0111\u1ED9ng (t\u1EF1 b\u1EADt khi kh\u00F4ng d\u00F9ng theme trong su\u1ED1t)")
            : next === "on"
                ? t("Glass Shell: Force On (built-in Liquid Glass UI always active)", "Ch\u1EBF \u0111\u1ED9 K\u00EDnh: Lu\u00F4n B\u1EADt (lu\u00F4n d\u00F9ng l\u1EDBp k\u00EDnh c\u1EE7a plugin)")
                : t("Glass Shell: Off", "Ch\u1EBF \u0111\u1ED9 K\u00EDnh: T\u1EAFt");
        showToast({ text: msg, variant: "default" });
    };

    const modalThemeClass = getTheme() !== Theme.Light ? "dark" : "light";

    return (
        <div ref={panelRef} className="vc-vw-panel">
            {!studio && modalLinksEl && ReactDOM.createPortal(
                <>
                    <Tooltip text={t("Website", "Trang web")}>
                        {props => (
                            <MaskedLink {...props} href={REPO_URL} className={`vc-settings-modal-link-button ${modalThemeClass}`}>
                                <WebsiteIcon aria-hidden className="vc-settings-modal-link-icon" />
                            </MaskedLink>
                        )}
                    </Tooltip>
                    <Tooltip text={t("Source Code", "M\u00E3 ngu\u1ED3n")}>
                        {props => (
                            <MaskedLink {...props} href={PLUGIN_SOURCE_URL} className={`vc-settings-modal-link-button ${modalThemeClass}`}>
                                <GithubIcon aria-hidden className="vc-settings-modal-link-icon" />
                            </MaskedLink>
                        )}
                    </Tooltip>
                </>,
                modalLinksEl
            )}
            <div className="vc-vw-header">
                <div className="vc-vw-header-copy">
                    <Heading tag="h5">{t("VideoWallpaper Control Deck", "B\u1EA3ng \u0110i\u1EC1u Khi\u1EC3n VideoWallpaper")}</Heading>
                    <span className="vc-vw-subcopy">
                        {t("Live Wallpaper Engine scenes, local HD video & optical glass filters.", "Scene Wallpaper Engine, video HD n\u1ED9i b\u1ED9 & b\u1ED9 l\u1ECDc k\u00EDnh quang h\u1ECDc.")}
                    </span>
                </div>
                <div className="vc-vw-header-right">
                    <Tooltip text={shellBadgeTooltip}>
                        {tooltipProps => (
                            <button
                                {...tooltipProps}
                                type="button"
                                className="vc-vw-shell-pill"
                                data-active={shellInfo.active || shellInfo.externalTheme}
                                data-external={shellInfo.externalTheme}
                                onClick={cycleStandaloneMode}
                            >
                                {shellBadgeLabel}
                            </button>
                        )}
                    </Tooltip>
                    <div className="vc-vw-lang-pill" role="group" aria-label={t("Language", "Ng\u00F4n ng\u1EEF")}>
                        <Tooltip text={t("Switch UI & guides to English", "Chuy\u1EC3n giao di\u1EC7n & h\u01B0\u1EDBng d\u1EABn sang Ti\u1EBFng Anh")}>
                            {tooltipProps => (
                                <button
                                    {...tooltipProps}
                                    type="button"
                                    className="vc-vw-lang-btn"
                                    data-active={lang === "en"}
                                    onClick={() => {
                                        settings.store.uiLanguage = "en";
                                        notifyUi();
                                    }}
                                >
                                    EN
                                </button>
                            )}
                        </Tooltip>
                        <Tooltip text={t("Switch UI & guides to Ti\u1EBFng Vi\u1EC7t", "Chuy\u1EC3n giao di\u1EC7n & h\u01B0\u1EDBng d\u1EABn sang Ti\u1EBFng Vi\u1EC7t")}>
                            {tooltipProps => (
                                <button
                                    {...tooltipProps}
                                    type="button"
                                    className="vc-vw-lang-btn"
                                    data-active={lang === "vi"}
                                    onClick={() => {
                                        settings.store.uiLanguage = "vi";
                                        notifyUi();
                                    }}
                                >
                                    VI
                                </button>
                            )}
                        </Tooltip>
                    </div>
                    <DeckStatusBadge t={t} lang={lang} />
                </div>
            </div>

            {vwState.updateInfo?.hasUpdate && (
                <div className="vc-vw-update-banner">
                    <div className="vc-vw-update-copy">
                        <div className="vc-vw-update-title">
                            {t(
                                `Update Available: v${vwState.updateInfo.latestVersion} (Current: v${vwState.updateInfo.currentVersion})`,
                                `C\u00F3 B\u1EA3n M\u1EDBi: v${vwState.updateInfo.latestVersion} (Hi\u1EC7n t\u1EA1i: v${vwState.updateInfo.currentVersion})`
                            )}
                        </div>
                        <div className="vc-vw-subcopy">
                            {vwState.updateInfo.equicordDir
                                ? t(
                                    "Click to download, sync plugin/theme/WASAPI, rebuild Equicord & restart Discord.",
                                    "B\u1EA5m \u0111\u1EC3 t\u1EA3i, \u0111\u1ED3ng b\u1ED9 plugin/theme/WASAPI, build l\u1EA1i Equicord & kh\u1EDFi \u0111\u1ED9ng l\u1EA1i Discord."
                                )
                                : t(
                                    "Updates Theme & WASAPI automatically (set Equicord Source folder in Studio tab for full source rebuild).",
                                    "T\u1EF1 \u0111\u1ED9ng c\u1EADp nh\u1EADt Theme & WASAPI (ho\u1EB7c ch\u1ECDn th\u01B0 m\u1EE5c Equicord trong tab Studio \u0111\u1EC3 build c\u1EA3 plugin)."
                                )}
                        </div>
                    </div>
                    <div className="vc-vw-studio-btnrow">
                        <Button
                            variant="primary"
                            size="xs"
                            disabled={vwState.updateInProgress}
                            onClick={() => void installPluginUpdate()}
                        >
                            {vwState.updateInProgress
                                ? t("Updating...", "\u0110ang c\u1EADp nh\u1EADt...")
                                : t("Update & Restart", "C\u1EADp Nh\u1EADt & M\u1EDF L\u1EA1i")}
                        </Button>
                        <MaskedLink href={vwState.updateInfo.releaseUrl || REPO_URL}>
                            <Button variant="secondary" size="xs">
                                {t("Release Notes", "Chi Ti\u1EBFt")}
                            </Button>
                        </MaskedLink>
                    </div>
                </div>
            )}

            <Tooltip text={t(
                "Live preview with your current optical filters applied. Drag & drop any .mp4, .webm, .mov, or .ogg file right here!",
                "Xem tr\u01B0\u1EDBc tr\u1EF1c ti\u1EBFp k\u00E8m c\u00E1c b\u1ED9 l\u1ECDc hi\u1EC7n t\u1EA1i. B\u1EA1n c\u00F3 th\u1EC3 k\u00E9o th\u1EA3 file .mp4, .webm, .mov ho\u1EB7c .ogg v\u00E0o \u0111\u00E2y!"
            )}>
                {tooltipProps => (
                    <div
                        {...tooltipProps}
                        className="vc-vw-preview-box"
                        data-dragging={isDragging}
                        onDragOver={e => {
                            e.preventDefault();
                            if (!isDragging) setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={e => void onDrop(e)}
                    >
                        {previewSrc && previewKind === "video" && (
                            <video
                                ref={previewVideoRef}
                                className="vc-vw-preview-video"
                                src={previewSrc}
                                muted
                                loop
                                autoPlay={!snap.cachedPaused}
                                playsInline
                                style={{
                                    objectFit: s.fitMode as FitMode,
                                    objectPosition: s.objectPosition as FocalPosition,
                                    opacity: s.videoOpacity,
                                    filter: buildFilterCss(),
                                    transform: buildTransformCss()
                                }}
                            />
                        )}
                        {previewSrc && previewKind === "web" && !snap.cachedPaused && (
                            snap.weOverride?.previewUrl ? (
                                <img
                                    className="vc-vw-preview-video"
                                    src={snap.weOverride.previewUrl}
                                    alt=""
                                    style={{
                                        objectFit: s.fitMode as FitMode,
                                        objectPosition: s.objectPosition as FocalPosition,
                                        opacity: s.videoOpacity,
                                        filter: buildFilterCss(),
                                        transform: buildTransformCss()
                                    }}
                                />
                            ) : (
                                <iframe
                                    className="vc-vw-preview-video"
                                    src={previewSrc}
                                    sandbox="allow-scripts allow-same-origin"
                                    style={{
                                        border: 0,
                                        opacity: s.videoOpacity,
                                        filter: buildFilterCss(),
                                        transform: buildTransformCss()
                                    }}
                                />
                            )
                        )}
                        {previewSrc && previewKind === "web" && snap.cachedPaused && (
                            <div className="vc-vw-empty-box">
                                <span>{t("Preview paused", "\u0110\u00E3 t\u1EA1m d\u1EEBng xem tr\u01B0\u1EDBc")}</span>
                            </div>
                        )}
                        {previewSrc && previewKind === "image" && (
                            <img
                                className="vc-vw-preview-video"
                                src={previewSrc}
                                alt=""
                                style={{
                                    objectFit: s.fitMode as FitMode,
                                    objectPosition: s.objectPosition as FocalPosition,
                                    opacity: s.videoOpacity,
                                    filter: buildFilterCss(),
                                    transform: buildTransformCss()
                                }}
                            />
                        )}
                        <div className="vc-vw-preview-scrim" style={{ background: buildScrimStyle() }} />
                        {isDragging && (
                            <div className="vc-vw-preview-drop-hint">
                                {t("Drop video file here (.mp4 / .webm / .mov / .ogg)", "Th\u1EA3 file video v\u00E0o \u0111\u00E2y (.mp4 / .webm / .mov / .ogg)")}
                            </div>
                        )}
                        <div className="vc-vw-preview-meta">
                            <span className="vc-vw-chip" title={sourceLabel}>{sourceLabel}</span>
                            <DeckTelemetry playbackRate={Number(s.playbackRate) || 1} />
                        </div>
                    </div>
                )}
            </Tooltip>

            {snap.errorMessage && <Notice variant="danger">{localizeRuntime(snap.errorMessage)}</Notice>}

            <div className="vc-vw-toolbar-row">
                <input ref={fileInputRef} className="vc-vw-hidden-input" type="file" accept="video/*,image/*,.mp4,.webm,.mov,.m4v,.mkv,.ogv,.ts,.m2ts,.wmv,.avi,.flv,.jpg,.jpeg,.jfif,.png,.apng,.webp,.gif,.avif,.bmp,.svg" onChange={e => void onFilePicked(e)} />
                <input ref={importInputRef} className="vc-vw-hidden-input" type="file" accept="application/json,.json" onChange={e => void onImportPicked(e)} />
                <div className="vc-vw-actions">
                    <VwTipWrap text={t("Pick any local video (.mp4, .webm, .mov, .mkv) or image/GIF/WebP from your PC.", "Ch\u1ECDn b\u1EA5t k\u1EF3 file video (.mp4, .webm, .mov, .mkv) ho\u1EB7c \u1EA3nh/GIF/WebP t\u1EEB m\u00E1y.")}>
                        <Button
                            variant={isSavingLocalVideo ? "secondary" : "primary"}
                            size="xs"
                            disabled={isSavingLocalVideo}
                            onClick={() => {
                                if (Native?.pickLocalWallpaperFile) {
                                    void Native.pickLocalWallpaperFile().then(res => {
                                        if (res?.ok && res.streamUrl) {
                                            void clearWeOverride(true);
                                            settings.store.videoUrl = res.streamUrl;
                                            showToast({
                                                text: t("Loaded local wallpaper via zero-copy stream", "\u0110\u00E3 n\u1EA1p h\u00ECnh n\u1EC1n n\u1ED9i b\u1ED9 m\u01B0\u1EE3t m\u00E0"),
                                                variant: "success"
                                            });
                                        }
                                    }).catch(() => fileInputRef.current?.click());
                                    return;
                                }
                                fileInputRef.current?.click();
                            }}
                        >
                            {isSavingLocalVideo
                                ? `${t("Saving", "\u0110ang l\u01B0u")} (${formatBytes(savingLocalVideoSize)})...`
                                : t("Local Media...", "Ch\u1ECDn Video / \u1EA2nh...")}
                        </Button>
                    </VwTipWrap>
                    {snap.localMeta && (
                        <VwTipWrap text={t("Remove the currently stored local video and revert to your URL or Wallpaper Engine source.", "X\u00F3a video n\u1ED9i b\u1ED9 hi\u1EC7n t\u1EA1i v\u00E0 quay v\u1EC1 ngu\u1ED3n URL ho\u1EB7c Wallpaper Engine.")}>
                            <Button variant="dangerSecondary" size="xs" onClick={() => {
                                void clearLocalVideo().catch(err => {
                                    showToast({ text: `${t("Could not clear local video", "Kh\u00F4ng th\u1EC3 x\u00F3a video n\u1ED9i b\u1ED9")}: ${String(err)}`, variant: "critical" });
                                });
                            }}>
                                {t("Clear Local", "X\u00F3a Video")}
                            </Button>
                        </VwTipWrap>
                    )}
                    <VwTipWrap text={t("Pause or resume background playback immediately to save GPU or focus.", "T\u1EA1m d\u1EEBng ho\u1EB7c ph\u00E1t ti\u1EBFp h\u00ECnh n\u1EC1n ngay l\u1EADp t\u1EE9c \u0111\u1EC3 ti\u1EBFt ki\u1EC7m GPU.")}>
                        <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                                settings.store.paused = !settings.store.paused;
                            }}
                        >
                            {s.paused ? t("Resume", "Ti\u1EBFp t\u1EE5c") : t("Pause", "T\u1EA1m d\u1EEBng")}
                        </Button>
                    </VwTipWrap>
                    <VwTipWrap text={t("Reset brightness, contrast, blur, tint, vignette, hue, opacity, playback speed, zoom, and mirror back to defaults.", "\u0110\u1EB7t l\u1EA1i \u0111\u1ED9 s\u00E1ng, t\u01B0\u01A1ng ph\u1EA3n, m\u1EDD, ph\u1EE7 m\u00E0u, vi\u1EC1n t\u1ED1i, t\u1ED1c \u0111\u1ED9 ph\u00E1t v\u00E0 thu ph\u00F3ng v\u1EC1 m\u1EB7c \u0111\u1ECBnh.")}>
                        <Button variant="secondary" size="xs" onClick={resetVisualFilters}>
                            {t("Reset Filters", "\u0110\u1EB7t l\u1EA1i b\u1ED9 l\u1ECDc")}
                        </Button>
                    </VwTipWrap>
                </div>

                <div className="vc-vw-segmented">
                    {(["cover", "contain", "fill"] as const).map(mode => (
                        <Tooltip key={mode} text={fitTooltips[mode]}>
                            {tooltipProps => (
                                <button
                                    {...tooltipProps}
                                    type="button"
                                    className="vc-vw-seg-btn"
                                    data-active={s.fitMode === mode}
                                    onClick={() => {
                                        settings.store.fitMode = mode;
                                    }}
                                >
                                    {mode === "cover" ? t("Cover", "Ph\u1EE7 k\u00EDn") : mode === "contain" ? t("Contain", "V\u1EEBa khung") : t("Stretch", "K\u00E9o gi\u00E3n")}
                                </button>
                            )}
                        </Tooltip>
                    ))}
                </div>
            </div>

            <div className="vc-vw-tabs" role="tablist">
                <Tooltip text={t("Browse your Steam Wallpaper Engine workshop items, pick render modes (WebGL / 4K / GIF / Still), and sync live monitor wallpaper.", "Duy\u1EC7t th\u01B0 vi\u1EC7n Wallpaper Engine t\u1EEB Steam, ch\u1ECDn ch\u1EBF \u0111\u1ED9 render (WebGL / 4K / GIF / T\u0129nh) v\u00E0 \u0111\u1ED3ng b\u1ED9 tr\u1EF1c ti\u1EBFp.")}>
                    {tooltipProps => (
                        <button {...tooltipProps} type="button" role="tab" className="vc-vw-tab" data-active={activeTab === "we"} aria-selected={activeTab === "we"} onClick={() => setActiveTab("we")}>
                            <span>Wallpaper Engine</span>
                            {weItems.length > 0 && <span className="vc-vw-tab-count">{weItems.length}</span>}
                        </button>
                    )}
                </Tooltip>
                <Tooltip text={t("Browse Steam Workshop online and download or auto-import Wallpaper Engine items inside Discord.", "Duy\u1EC7t & t\u1EA3i h\u00ECnh n\u1EC1n t\u1EEB Steam Workshop tr\u1EF1c ti\u1EBFp ngay trong Discord.")}>
                    {tooltipProps => (
                        <button {...tooltipProps} type="button" role="tab" className="vc-vw-tab" data-active={activeTab === "workshop"} aria-selected={activeTab === "workshop"} onClick={() => setActiveTab("workshop")}>
                            <span>{t("Steam Workshop", "T\u1EA3i Steam Workshop")}</span>
                        </button>
                    )}
                </Tooltip>
                {(interactivePropsCount > 0 || activeTab === "props") && (
                    <Tooltip text={t("Customize the active Wallpaper Engine wallpaper's own sliders, switches, colors, and dropdowns live inside Discord.", "Ch\u1EC9nh c\u00E1c thanh tr\u01B0\u1EE3t, c\u00F4ng t\u1EAFc, m\u00E0u s\u1EAFc v\u00E0 thu\u1ED9c t\u00EDnh ri\u00EAng c\u1EE7a Wallpaper Engine ngay trong Discord.")}>
                        {tooltipProps => (
                            <button {...tooltipProps} type="button" role="tab" className="vc-vw-tab" data-active={activeTab === "props"} aria-selected={activeTab === "props"} onClick={() => setActiveTab("props")}>
                                <span>{t("Properties", "Thu\u1ED9c t\u00EDnh")}</span>
                                {interactivePropsCount > 0 && <span className="vc-vw-tab-count">{interactivePropsCount}</span>}
                            </button>
                        )}
                    </Tooltip>
                )}
                <Tooltip text={t("One-click optical Look Presets, WebGL FPS & Render Scale tuning, and personal preset save/export library.", "B\u1ED9 l\u1ECDc nhanh 1 ch\u1EA1m, tinh ch\u1EC9nh FPS & \u0111\u1ED9 ph\u00E2n gi\u1EA3i WebGL, v\u00E0 l\u01B0u/xu\u1EA5t th\u01B0 vi\u1EC7n preset c\u00E1 nh\u00E2n.")}>
                    {tooltipProps => (
                        <button {...tooltipProps} type="button" role="tab" className="vc-vw-tab" data-active={activeTab === "looks"} aria-selected={activeTab === "looks"} onClick={() => setActiveTab("looks")}>
                            <span>{t("Looks & Library", "B\u1ED9 l\u1ECDc & Th\u01B0 vi\u1EC7n")}</span>
                            {snap.library.length > 0 && <span className="vc-vw-tab-count">{snap.library.length}</span>}
                        </button>
                    )}
                </Tooltip>
                <Tooltip text={t("Tune Liquid Glass+ material (Regular / Clear), SDF refraction, parallax, WebGL quality, monitors, and auto-pause.", "Tinh ch\u1EC9nh k\u00EDnh Regular / Clear, kh\u00FAc x\u1EA1 SDF, parallax, ch\u1EA5t l\u01B0\u1EE3ng WebGL, m\u00E0n h\u00ECnh v\u00E0 t\u1EF1 t\u1EA1m d\u1EEBng.")}>
                    {tooltipProps => (
                        <button {...tooltipProps} type="button" role="tab" className="vc-vw-tab" data-active={activeTab === "engine"} aria-selected={activeTab === "engine"} onClick={() => setActiveTab("engine")}>
                            <span>{t("Engine & Optics", "C\u1EA5u h\u00ECnh & Quang h\u1ECDc")}</span>
                        </button>
                    )}
                </Tooltip>
            </div>

            {activeTab === "we" && (() => {
                const WeTabComp = getMemoWeLibraryTab();
                return (
                    <WeTabComp
                        t={t}
                        snap={snap}
                        s={settings.store}
                        favoriteKey={favoriteKey}
                        weStatusKey={weStatusKey}
                        weOverrideKey={weOverrideKey}
                        selectedFolderKey={selectedFolderKey}
                        weItems={weItems}
                        weLoading={weLoading}
                        weFilter={weFilter}
                        setWeFilter={setWeFilter}
                        weTag={weTag}
                        setWeTag={setWeTag}
                        loadWeLibrary={loadWeLibrary}
                        sceneModeTooltips={sceneModeTooltips}
                    />
                );
            })()}

            {activeTab === "workshop" && (() => {
                const WorkshopTabComp = getMemoSteamWorkshopTab();
                return <WorkshopTabComp t={t} s={settings.store} onLibraryUpdated={handleLibraryUpdated} />;
            })()}

            {activeTab === "props" && (() => {
                const PropsTabComp = getMemoWePropertiesTab();
                return (
                    <PropsTabComp
                        t={t}
                        snap={snap}
                        folderKey={folderKey}
                        visibleProps={visibleProps}
                        interactivePropsCount={interactivePropsCount}
                        hasPropOverrides={hasPropOverrides}
                        propOverrides={propOverrides}
                        mergedPropValues={mergedPropValues}
                        conditionKey={propConditionKey}
                    />
                );
            })()}

            {activeTab === "looks" && (() => {
                const LooksTabComp = getMemoLooksLibraryTab();
                return <LooksTabComp t={t} snap={snap} importInputRef={importInputRef} />;
            })()}

            {activeTab === "engine" && (() => {
                const EngineTabComp = getMemoEngineSettingsTab();
                return <EngineTabComp t={t} s={settings.store} snap={snap} />;
            })()}

            <div className="vc-vw-footer">
                <span className="vc-vw-footer-meta">
                    VideoWallpaper + Liquid Glass+ | {vwState.gpuAdapterSummary || "WebWallGL Engine (MIT)"}{vwState.isSoftwareWebGl ? t(" [Software GPU]", " [GPU ph\u1EA7n m\u1EC1m]") : ""}
                </span>
            </div>
        </div>
    );
}

/** Dedicated full-page Wallpaper Engine Studio registered inside Equicord Settings. */
export function WallpaperEngineSettingsPage() {
    return (
        <div className="vc-vw-studio-wrap">
            <VideoWallpaperControlDeck studio />
        </div>
    );
}
