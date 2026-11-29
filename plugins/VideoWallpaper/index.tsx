/*
 * Equicord UserPlugin: VideoWallpaper
 * Copyright (c) 2026 Talya1412 & contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import {
    ApplicationCommandInputType,
    ApplicationCommandOptionType,
    findOption,
    sendBotMessage as sendBotMessageRaw
} from "@api/Commands";
import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { GithubIcon, WebsiteIcon } from "@components/Icons";
import { Notice } from "@components/Notice";
import { Paragraph } from "@components/Paragraph";
import { getTheme, Theme } from "@utils/discord";
import definePlugin, { OptionType, PluginNative } from "@utils/types";
import {
    AccessibilityStore,
    MaskedLink,
    Menu,
    PresenceStore,
    React,
    ReactDOM,
    showToast as showToastRaw,
    SpotifyStore,
    StreamerModeStore,
    ThemeStore,
    Tooltip,
    UserStore,
    WindowStore
} from "@webpack/common";

import type { WallpaperEngineImportedSettings, WallpaperEngineItem } from "./native";
import { weEvalCondition } from "./weCond";

const Native = typeof VencordNative !== "undefined"
    ? (VencordNative?.pluginHelpers?.VideoWallpaper as PluginNative<typeof import("./native")> | undefined)
    : undefined;

const VIDEO_ID = "equicord-video-wallpaper";
const IMAGE_ID = "equicord-video-wallpaper-image";
const WEB_ID = "equicord-video-wallpaper-web";
const SCENE_AUDIO_ID = "equicord-video-wallpaper-scene-audio";
const BACKDROP_ID = "equicord-video-wallpaper-backdrop";
const SCRIM_ID = "equicord-video-wallpaper-scrim";
const FX_CANVAS_ID = "equicord-video-wallpaper-fx";
const STYLE_ID = "equicord-video-wallpaper-style";
const ACCENT_STYLE_ID = "equicord-video-wallpaper-accent";
const MATERIAL_STYLE_ID = "equicord-video-wallpaper-material";
const SDF_SVG_ID = "equicord-vw-sdf-svg";
const LOCAL_VIDEO_KEY = "VideoWallpaper_localVideo";
const LIBRARY_KEY = "VideoWallpaper_library";
const WE_SYNC_KEY = "VideoWallpaper_weOverride";
const WE_PROP_OVERRIDES_KEY = "VideoWallpaper_wePropertyOverrides";
const DEFAULT_VIDEO_URL = "https://v1.pinimg.com/videos/iht/expMp4/45/da/55/45da55b6bb1e2758e51fb1c9446d8a8e_720w.mp4";
const REPO_URL = "https://github.com/Talya1412/liquid-glass-plus";
const PLUGIN_SOURCE_URL = "https://github.com/Talya1412/liquid-glass-plus/tree/main/plugins/VideoWallpaper";

type FitMode = "cover" | "contain" | "fill";
type FocalPosition = "center" | "top" | "bottom" | "left" | "right";
type PlaybackStatus = "playing" | "paused" | "loading" | "error";
type StageKind = "video" | "image" | "web";
type UiLang = "en" | "vi";
type StandaloneMode = "auto" | "on" | "off";

function getUiLang(): UiLang {
    let pref = "auto";
    try {
        pref = settings.store.uiLanguage || "auto";
    } catch {
        pref = "auto";
    }
    if (pref === "vi") return "vi";
    if (pref === "en") return "en";
    const docLang = document.documentElement?.lang || "";
    const navLang = typeof navigator !== "undefined" ? navigator.language || "" : "";
    return /^vi\b/i.test(docLang) || /^vi\b/i.test(navLang) ? "vi" : "en";
}

function tr(lang: UiLang, en: string, vi: string): string {
    return lang === "vi" ? vi : en;
}

function localizeStatusDetail(detail: string, lang: UiLang): string {
    if (lang !== "vi") return detail;
    const map: Record<string, string> = {
        "Playing": "\u0110ang ph\u00E1t",
        "Paused": "\u0110\u00E3 t\u1EA1m d\u1EEBng",
        "Paused (Reduce Motion)": "T\u1EA1m d\u1EEBng (Gi\u1EA3m chuy\u1EC3n \u0111\u1ED9ng)",
        "Paused (Fullscreen)": "T\u1EA1m d\u1EEBng (To\u00E0n m\u00E0n h\u00ECnh)",
        "Paused (Streamer Mode)": "T\u1EA1m d\u1EEBng (Streamer Mode)",
        "Paused (Unfocused)": "T\u1EA1m d\u1EEBng (M\u1EA5t focus)",
        "Loading...": "\u0110ang t\u1EA3i...",
        "Live Scene (WebGL)": "Scene tr\u1EF1c ti\u1EBFp (WebGL)",
        "Living Frame (4K)": "Khung h\u00ECnh s\u1ED1ng (4K)",
        "Web Wallpaper": "H\u00ECnh n\u1EC1n Web",
        "Static Image": "\u1EA2nh t\u0129nh",
        "Error": "L\u1ED7i",
        "Idle": "\u0110ang ch\u1EDD",
        "Stopped": "\u0110\u00E3 d\u1EEBng"
    };
    return map[detail] || localizeRuntime(detail);
}

// <VI-I18N-BEGIN> (generated; Vietnamese stays as \uXXXX escapes for the pure-ASCII CI check)
const VI_SETTINGS: Record<string, { d: string; o?: Record<string, string>; }> = {
    videoUrl: { d: "Link video l\u1EB7p (mp4/webm) d\u00F9ng cho ch\u1EBF \u0111\u1ED9 T\u1ED1i v\u00E0 l\u00E0m d\u1EF1 ph\u00F2ng" },
    lightVideoUrl: { d: "Link video ri\u00EAng khi Discord \u1EDF giao di\u1EC7n S\u00E1ng (\u0111\u1EC3 tr\u1ED1ng s\u1EBD d\u00F9ng chung video ch\u00EDnh)" },
    brightness: { d: "\u0110\u1ED9 s\u00E1ng video (gi\u1EA3m xu\u1ED1ng gi\u00FAp ch\u1EEF tr\u00EAn k\u00EDnh d\u1EC5 \u0111\u1ECDc h\u01A1n)" },
    contrast: { d: "\u0110\u1ED9 t\u01B0\u01A1ng ph\u1EA3n video" },
    saturate: { d: "\u0110\u1ED9 \u0111\u1EADm m\u00E0u video (0 = \u0111en tr\u1EAFng, 1.05 = t\u01B0\u01A1i t\u1EF1 nhi\u00EAn)" },
    hueRotate: { d: "Xoay s\u1EAFc \u0111\u1ED9 (0 \u0111\u1EBFn 360 \u0111\u1ED9) \u0111\u1EC3 h\u00F2a h\u1EE3p v\u1EDBi m\u00E0u nh\u1EA5n c\u1EE7a b\u1EA1n" },
    blur: { d: "L\u00E0m m\u1EDD video s\u1EB5n (px) \u0111\u1EC3 n\u1EC1n ambient m\u1EC1m m\u1EA1i h\u01A1n" },
    videoOpacity: { d: "\u0110\u1ED9 \u0111\u1EE5c c\u1EE7a l\u1EDBp video (gi\u1EA3m xu\u1ED1ng s\u1EBD l\u1ED9 h\u00ECnh n\u1EC1n t\u0129nh b\u00EAn d\u01B0\u1EDBi)" },
    tintOpacity: { d: "L\u1EDBp ph\u1EE7 t\u1ED1i/s\u00E1ng t\u1EF1 th\u00EDch \u1EE9ng ph\u00EDa tr\u00EAn video \u0111\u1EC3 ch\u1EEF d\u1EC5 \u0111\u1ECDc h\u01A1n" },
    vignette: { d: "Vi\u1EC1n t\u1ED1i nh\u1EB9 \u1EDF r\u00ECa m\u00E0n h\u00ECnh \u0111\u1EC3 sidebar v\u00E0 dock n\u1ED5i b\u1EADt h\u01A1n" },
    playbackRate: { d: "T\u1ED1c \u0111\u1ED9 ph\u00E1t (0.5x \u0111\u1EBFn 0.8x t\u1EA1o c\u1EA3m gi\u00E1c slow-motion \u00EAm d\u1ECBu)" },
    wallpaperVolume: { d: "\u00C2m l\u01B0\u1EE3ng c\u1EE7a h\u00ECnh n\u1EC1n (0 = t\u1EAFt ti\u1EBFng, m\u1EB7c \u0111\u1ECBnh)" },
    scale: { d: "Ph\u00F3ng to / c\u1EAFt r\u00ECa (h\u1EEFu \u00EDch \u0111\u1EC3 che vi\u1EC1n \u0111en ho\u1EB7c watermark \u1EDF g\u00F3c)" },
    mirror: { d: "L\u1EADt ngang video (gi\u00FAp \u0111\u1EB7t nh\u00E2n v\u1EADt ch\u00EDnh xa kh\u1ECFi sidebar)" },
    fitMode: { d: "C\u00E1ch video l\u1EA5p \u0111\u1EA7y c\u1EEDa s\u1ED5 Discord", o: {
        "cover": "Ph\u1EE7 k\u00EDn - To\u00E0n m\u00E0n h\u00ECnh (Khuy\u00EAn d\u00F9ng)",
        "contain": "V\u1EEBa khung - Gi\u1EEF nguy\u00EAn khung (Vi\u1EC1n s\u00E1ng ambient)",
        "fill": "K\u00E9o gi\u00E3n - L\u1EA5p \u0111\u00FAng k\u00EDch th\u01B0\u1EDBc c\u1EEDa s\u1ED5"
    } },
    objectPosition: { d: "V\u1ECB tr\u00ED ti\u00EAu \u0111i\u1EC3m khi c\u1EAFt h\u00ECnh \u1EDF ch\u1EBF \u0111\u1ED9 Ph\u1EE7 k\u00EDn", o: {
        "center": "Gi\u1EEFa",
        "top": "Tr\u00EAn",
        "bottom": "D\u01B0\u1EDBi",
        "left": "Tr\u00E1i",
        "right": "Ph\u1EA3i"
    } },
    fadeTransition: { d: "M\u1EDD d\u1EA7n video v\u00E0o tr\u00EAn h\u00ECnh n\u1EC1n t\u0129nh sau khi \u0111\u00E3 t\u1EA3i xong" },
    pauseWhenUnfocused: { d: "T\u1EF1 t\u1EA1m d\u1EEBng video khi Discord m\u1EA5t focus ho\u1EB7c b\u1ECB thu nh\u1ECF" },
    pauseDuringFullscreen: { d: "T\u1EF1 t\u1EA1m d\u1EEBng video n\u1EC1n khi b\u1EA1n xem stream ho\u1EB7c video to\u00E0n m\u00E0n h\u00ECnh" },
    pauseDuringStreamerMode: { d: "T\u1EF1 t\u1EA1m d\u1EEBng h\u00ECnh n\u1EC1n khi Streamer Mode c\u1EE7a Discord \u0111ang b\u1EADt" },
    respectReducedMotion: { d: "T\u1EA1m d\u1EEBng video khi Discord ho\u1EB7c h\u1EC7 \u0111i\u1EC1u h\u00E0nh b\u1EADt Gi\u1EA3m chuy\u1EC3n \u0111\u1ED9ng" },
    paused: { d: "T\u1EA1m d\u1EEBng h\u00ECnh n\u1EC1n video th\u1EE7 c\u00F4ng" },
    weAutoSync: { d: "T\u1EF1 \u0111\u1ED3ng b\u1ED9 khi h\u00ECnh n\u1EC1n \u0111ang ch\u1EA1y trong Wallpaper Engine thay \u0111\u1ED5i" },
    weAllowScenePreview: { d: "Cho ph\u00E9p \u0111\u1ED3ng b\u1ED9 h\u00ECnh n\u1EC1n Scene / Web c\u1EE7a Wallpaper Engine (engine WebGL th\u1EDDi gian th\u1EF1c ho\u1EB7c \u1EA3nh preview d\u1EF1 ph\u00F2ng)" },
    weSceneMode: { d: "C\u00E1ch hi\u1EC3n th\u1ECB h\u00ECnh n\u1EC1n Shader / Scene t\u01B0\u01A1ng t\u00E1c b\u00EAn trong Discord", o: {
        "webgl": "Live WebGL - Shader & chuy\u1EC3n \u0111\u1ED9ng t\u01B0\u01A1ng t\u00E1c (Khuy\u00EAn d\u00F9ng)",
        "living": "Living 4K - MP4 nh\u00FAng / chuy\u1EC3n \u0111\u1ED9ng tranh, t\u1ED1n \u00EDt CPU",
        "animated": "V\u00F2ng l\u1EB7p \u0111\u1ED9ng - \u1EA2nh \u0111\u1ED9ng preview.gif",
        "static": "T\u0129nh 4K - Ch\u1EC9 \u1EA3nh g\u1ED1c \u0111\u1ED9 ph\u00E2n gi\u1EA3i \u0111\u1EA7y \u0111\u1EE7"
    } },
    webglFps: { d: "Gi\u1EDBi h\u1EA1n FPS cho h\u00ECnh n\u1EC1n Live WebGL & Web (FPS th\u1EA5p gi\u00FAp gi\u1EA3m t\u1EA3i GPU)", o: {
        "15": "15 FPS (Ti\u1EBFt ki\u1EC7m \u0111i\u1EC7n)",
        "30": "30 FPS (C\u00E2n b\u1EB1ng GPU)",
        "60": "60 FPS (M\u01B0\u1EE3t)"
    } },
    webglRenderScale: { d: "T\u1EF7 l\u1EC7 render n\u1ED9i b\u1ED9 (DPR) cho h\u00ECnh n\u1EC1n Live WebGL Scene", o: {
        "0": "T\u1EF1 \u0111\u1ED9ng (Theo DPR m\u00E0n h\u00ECnh)",
        "1": "1.0x (HD chu\u1EA9n)",
        "2": "2.0x (C\u1EF1c n\u00E9t)",
        "0.75": "0.75x (Ti\u1EBFt ki\u1EC7m hi\u1EC7u n\u0103ng)",
        "1.5": "1.5x (S\u1EAFc n\u00E9t HiDPI)"
    } },
    webglVideoTexScale: { d: "T\u1EF7 l\u1EC7 \u0111\u1ED9 ph\u00E2n gi\u1EA3i cho texture video nh\u00FAng trong h\u00ECnh n\u1EC1n WebGL Scene", o: {
        "0": "T\u1EF1 \u0111\u1ED9ng (Th\u00EDch \u1EE9ng)",
        "1": "1.0x (Ch\u1EA5t l\u01B0\u1EE3ng g\u1ED1c)",
        "0.75": "0.75x (C\u00E2n b\u1EB1ng VRAM)",
        "0.5": "0.5x (N\u1EEDa \u0111\u1ED9 ph\u00E2n gi\u1EA3i, ti\u1EBFt ki\u1EC7m)"
    } },
    webglParticles: { d: "M\u1EADt \u0111\u1ED9 h\u1EA1t cho h\u00ECnh n\u1EC1n Live WebGL Scene (tuy\u1EBFt, t\u00E0n l\u1EEDa, bokeh)", o: {
        "high": "Cao (G\u1ED1c)",
        "medium": "V\u1EEBa",
        "low": "Th\u1EA5p",
        "off": "T\u1EAFt"
    } },
    webglPostProcessing: { d: "Ch\u1EA5t l\u01B0\u1EE3ng bloom & h\u1EADu k\u1EF3 shader cho h\u00ECnh n\u1EC1n Live WebGL Scene", o: {
        "high": "Cao (\u0110\u1EA7y \u0111\u1EE7 hi\u1EC7u \u1EE9ng)",
        "medium": "V\u1EEBa",
        "low": "Th\u1EA5p",
        "off": "T\u1EAFt (Nhanh nh\u1EA5t)"
    } },
    webglAntiAliasing: { d: "Ch\u1EBF \u0111\u1ED9 kh\u1EED r\u0103ng c\u01B0a cho h\u00ECnh n\u1EC1n Live WebGL Scene", o: {
        "off": "T\u1EAFt (Nhanh nh\u1EA5t)",
        "fxaa": "FXAA (Vi\u1EC1n m\u01B0\u1EE3t)",
        "msaa2": "MSAA 2x (H\u00ECnh kh\u1ED1i s\u1EAFc n\u00E9t)"
    } },
    weSyncAccentColor: { d: "\u0110\u1ED3ng b\u1ED9 m\u00E0u nh\u1EA5n Liquid Glass+ (--dapple-accent) theo schemecolor c\u1EE7a t\u1EEBng h\u00ECnh n\u1EC1n WE" },
    weAudioSync: { d: "B\u1EAFt \u00E2m thanh th\u1EADt c\u1EE7a m\u00E1y t\u00EDnh Windows qua Rust WASAPI loopback cho scene nh\u1EA1y theo \u00E2m thanh" },
    weMediaSync: { d: "Chuy\u1EC3n b\u00E0i h\u00E1t, \u1EA3nh b\u00ECa v\u00E0 tr\u1EA1ng th\u00E1i ph\u00E1t t\u1EEB Spotify / Discord Now Playing sang h\u00ECnh n\u1EC1n WE" },
    weRotationMinutes: { d: "T\u1EF1 \u0111\u1ED9ng xoay v\u00F2ng c\u00E1c h\u00ECnh n\u1EC1n trong th\u01B0 vi\u1EC7n Wallpaper Engine theo th\u1EDDi gian", o: {
        "0": "T\u1EAFt (Th\u1EE7 c\u00F4ng)",
        "15": "M\u1ED7i 15 ph\u00FAt",
        "30": "M\u1ED7i 30 ph\u00FAt",
        "60": "M\u1ED7i 1 gi\u1EDD",
        "180": "M\u1ED7i 3 gi\u1EDD"
    } },
    weRotationShuffle: { d: "Ch\u1ECDn ng\u1EABu nhi\u00EAn, kh\u00F4ng l\u1EB7p l\u1EA1i khi t\u1EF1 xoay v\u00F2ng h\u00ECnh n\u1EC1n" },
    parallaxDepth: { d: "Hi\u1EC7u \u1EE9ng chi\u1EC1u s\u00E2u 3D nh\u1EB9 theo chu\u1ED9t cho h\u00ECnh n\u1EC1n (0 = t\u1EAFt, t\u1ED1t nh\u1EA5t cho GPU)" },
    cursorFx: { d: "L\u1EDBp hi\u1EC7u \u1EE9ng ph\u1EA3n h\u1ED3i con tr\u1ECF chu\u1ED9t tr\u00EAn Discord", o: {
        "ripple": "G\u1EE3n s\u00F3ng quang h\u1ECDc khi click",
        "trail": "V\u1EC7t sao ch\u1ED5i ph\u00E1t s\u00E1ng",
        "both": "G\u1EE3n s\u00F3ng + V\u1EC7t sao ch\u1ED5i",
        "off": "T\u1EAFt"
    } },
    liveUiGuard: { d: "T\u1EF1 gi\u1EA3m FPS scene WebGL trong th\u1EDDi gian ng\u1EAFn khi Discord b\u1ECB \u0111\u1EE9ng lu\u1ED3ng ch\u00EDnh ho\u1EB7c cu\u1ED9n nhanh" },
    dominantAccentFallback: { d: "Tr\u00EDch m\u00E0u nh\u1EA5n Liquid Glass s\u1ED1ng \u0111\u1ED9ng t\u1EEB khung h\u00ECnh h\u00ECnh n\u1EC1n b\u1EB1ng Rust WASM khi WE kh\u00F4ng c\u00F3 schemecolor" },
    glassMaterial: { d: "Ch\u1EA5t li\u1EC7u k\u00EDnh Apple Liquid Glass: Th\u01B0\u1EDDng (th\u1EA5u k\u00EDnh m\u1EDD \u01B0u ti\u00EAn d\u1EC5 \u0111\u1ECDc) ho\u1EB7c Trong (k\u00EDnh media trong su\u1ED1t cao)", o: {
        "regular": "Th\u01B0\u1EDDng - Th\u1EA5u k\u00EDnh m\u1EDD c\u00E2n b\u1EB1ng (Khuy\u00EAn d\u00F9ng)",
        "clear": "Trong - K\u00EDnh media trong su\u1ED1t cao"
    } },
    enableSdfRefraction: { d: "B\u1EADt th\u1EA5u k\u00EDnh kh\u00FAc x\u1EA1 vi\u1EC1n SVG (Rust WASM) tr\u00EAn c\u00E1c vi\u00EAn k\u00EDnh v\u00E0 menu (t\u1EAFt s\u1EBD c\u1EA3i thi\u1EC7n hi\u1EC7u n\u0103ng GPU r\u00F5 r\u1EC7t)" },
    enableClickRipple: { d: "Hi\u1EC7n g\u1EE3n s\u00F3ng s\u1ED1c m\u00E0u khi click tr\u00EAn giao di\u1EC7n Discord & Control Deck" },
    weMonitor: { d: "ID m\u00E0n h\u00ECnh Wallpaper Engine c\u1EA7n d\u00F9ng (\u0111\u1EC3 'auto' ho\u1EB7c nh\u1EADp v\u00ED d\u1EE5 Monitor0, Monitor1)" },
    weCustomPath: { d: "\u0110\u01B0\u1EDDng d\u1EABn t\u00F9y ch\u1ECDn t\u1EDBi th\u01B0 m\u1EE5c Wallpaper Engine ho\u1EB7c config.json (\u0111\u1EC3 tr\u1ED1ng \u0111\u1EC3 t\u1EF1 d\u00F2 theo Steam)" },
    standaloneGlassShell: { d: "\u0110\u1ED9 trong su\u1ED1t k\u00EDnh Liquid Glass t\u00EDch h\u1EE3p khi kh\u00F4ng d\u00F9ng theme k\u00EDnh b\u00EAn ngo\u00E0i (Dapple / LiquidGlass-Plus)", o: {
        "auto": "T\u1EF1 \u0111\u1ED9ng - T\u1EF1 b\u1EADt khi kh\u00F4ng c\u00F3 theme trong su\u1ED1t n\u00E0o (Khuy\u00EAn d\u00F9ng)",
        "on": "Lu\u00F4n b\u1EADt - Lu\u00F4n d\u00F9ng c\u00E1c khung k\u00EDnh m\u1EDD t\u00EDch h\u1EE3p",
        "off": "T\u1EAFt - Ch\u1EC9 hi\u1EC7n h\u00ECnh n\u1EC1n (d\u00F9ng theme ri\u00EAng c\u1EE7a b\u1EA1n)"
    } },
    uiLanguage: { d: "Ng\u00F4n ng\u1EEF giao di\u1EC7n Control Deck & h\u01B0\u1EDBng d\u1EABn khi tr\u1ECF chu\u1ED9t (T\u1EF1 \u0111\u1ED9ng theo ng\u00F4n ng\u1EEF Discord, ho\u1EB7c ch\u1ECDn English / Ti\u1EBFng Vi\u1EC7t)", o: {
        "auto": "T\u1EF1 \u0111\u1ED9ng (Theo h\u1EC7 th\u1ED1ng / Discord)",
        "en": "English",
        "vi": "Ti\u1EBFng Vi\u1EC7t"
    } }
};

const VI_EXACT: Record<string, string> = {
    "Initializing": "\u0110ang kh\u1EDFi t\u1EA1o",
    "Buffering...": "\u0110ang \u0111\u1EC7m...",
    "WE Live WebGL": "WE Live WebGL",
    "WE Web Live": "WE Web tr\u1EF1c ti\u1EBFp",
    "WE Video": "WE Video",
    "WE Synced": "WE \u0111\u00E3 \u0111\u1ED3ng b\u1ED9",
    "WE GIF Loop": "WE GIF l\u1EB7p",
    "Living Scene": "Scene s\u1ED1ng \u0111\u1ED9ng",
    "Load failed": "T\u1EA3i th\u1EA5t b\u1EA1i",
    "WebGL Error": "L\u1ED7i WebGL",
    "Loading WebGL Scene...": "\u0110ang t\u1EA3i Scene WebGL...",
    "Loading WE Web...": "\u0110ang t\u1EA3i WE Web...",
    "No video source": "Ch\u01B0a c\u00F3 ngu\u1ED3n video",
    "WebGL scene failed to load": "Kh\u00F4ng t\u1EA3i \u0111\u01B0\u1EE3c scene WebGL",
    "Wallpaper Engine preview image failed to load.": "Kh\u00F4ng t\u1EA3i \u0111\u01B0\u1EE3c \u1EA3nh preview c\u1EE7a Wallpaper Engine.",
    "Local video could not be decoded. Try an H.264 MP4 or VP9 WebM file.": "Kh\u00F4ng gi\u1EA3i m\u00E3 \u0111\u01B0\u1EE3c video n\u1ED9i b\u1ED9. H\u00E3y th\u1EED file MP4 H.264 ho\u1EB7c WebM VP9.",
    "Video failed to load (blocked by CSP, expired URL, or unsupported format). Check Host Permissions or choose a local file.": "Kh\u00F4ng t\u1EA3i \u0111\u01B0\u1EE3c video (b\u1ECB CSP ch\u1EB7n, link h\u1EBFt h\u1EA1n ho\u1EB7c \u0111\u1ECBnh d\u1EA1ng kh\u00F4ng h\u1ED7 tr\u1EE3). H\u00E3y ki\u1EC3m tra Host Permissions ho\u1EB7c ch\u1ECDn file t\u1EEB m\u00E1y.",
    "Cleared Wallpaper Engine sync override": "\u0110\u00E3 t\u1EAFt ch\u1EBF \u0111\u1ED9 \u0111\u1ED3ng b\u1ED9 Wallpaper Engine",
    "Native bridge unavailable (requires Equicord Desktop rebuild)": "Kh\u00F4ng c\u00F3 Native bridge (c\u1EA7n build l\u1EA1i Equicord Desktop)",
    "No active wallpaper found in Wallpaper Engine config": "Kh\u00F4ng t\u00ECm th\u1EA5y h\u00ECnh n\u1EC1n \u0111ang ch\u1EA1y trong c\u1EA5u h\u00ECnh Wallpaper Engine",
    "No playable Wallpaper Engine wallpapers found to rotate": "Kh\u00F4ng c\u00F3 h\u00ECnh n\u1EC1n Wallpaper Engine n\u00E0o ph\u00E1t \u0111\u01B0\u1EE3c \u0111\u1EC3 xoay v\u00F2ng",
    "Switched back to remote Video URL": "\u0110\u00E3 chuy\u1EC3n l\u1EA1i v\u1EC1 link video tr\u1EF1c tuy\u1EBFn",
    "Local video data unavailable": "Kh\u00F4ng c\u00F3 d\u1EEF li\u1EC7u video n\u1ED9i b\u1ED9",
    "Set a Video URL or pick a local file first": "H\u00E3y nh\u1EADp link video ho\u1EB7c ch\u1ECDn file t\u1EEB m\u00E1y tr\u01B0\u1EDBc",
    "No valid URL presets found in file": "Kh\u00F4ng t\u00ECm th\u1EA5y preset URL h\u1EE3p l\u1EC7 trong file",
    "Reset VideoWallpaper visual filters": "\u0110\u00E3 \u0111\u1EB7t l\u1EA1i b\u1ED9 l\u1ECDc h\u00ECnh \u1EA3nh VideoWallpaper",
    "Wallpaper Engine installation or config.json not found.": "Kh\u00F4ng t\u00ECm th\u1EA5y b\u1EA3n c\u00E0i Wallpaper Engine ho\u1EB7c config.json.",
    "Wallpaper Engine folder not found.": "Kh\u00F4ng t\u00ECm th\u1EA5y th\u01B0 m\u1EE5c Wallpaper Engine.",
    "Synced Wallpaper Engine folder/file no longer exists on disk.": "Th\u01B0 m\u1EE5c/file Wallpaper Engine \u0111\u00E3 \u0111\u1ED3ng b\u1ED9 kh\u00F4ng c\u00F2n t\u1ED3n t\u1EA1i tr\u00EAn \u1ED5 \u0111\u0129a.",
    "File is not an allowed Wallpaper Engine video or image asset.": "File n\u00E0y kh\u00F4ng ph\u1EA3i video ho\u1EB7c \u1EA3nh Wallpaper Engine \u0111\u01B0\u1EE3c cho ph\u00E9p.",
    "Unsupported media control action": "Thao t\u00E1c \u0111i\u1EC1u khi\u1EC3n media kh\u00F4ng \u0111\u01B0\u1EE3c h\u1ED7 tr\u1EE3",
    "Media key trigger unavailable": "Kh\u00F4ng th\u1EC3 g\u1EEDi ph\u00EDm media",
    "VideoWallpaper paused.": "VideoWallpaper \u0111\u00E3 t\u1EA1m d\u1EEBng.",
    "VideoWallpaper resumed.": "VideoWallpaper \u0111\u00E3 ph\u00E1t ti\u1EBFp.",
    "Syncing active Wallpaper Engine wallpaper...": "\u0110ang \u0111\u1ED3ng b\u1ED9 h\u00ECnh n\u1EC1n Wallpaper Engine \u0111ang ch\u1EA1y...",
    "Switching to next Wallpaper Engine wallpaper...": "\u0110ang chuy\u1EC3n sang h\u00ECnh n\u1EC1n Wallpaper Engine k\u1EBF ti\u1EBFp...",
    "Custom Video URL": "Link video t\u00F9y ch\u1EC9nh",
    "Pause Video Wallpaper": "T\u1EA1m d\u1EEBng h\u00ECnh n\u1EC1n video",
    "Auto-Pause When Unfocused": "T\u1EF1 t\u1EA1m d\u1EEBng khi m\u1EA5t focus",
    "Auto-Sync Wallpaper Engine": "T\u1EF1 \u0111\u1ED3ng b\u1ED9 Wallpaper Engine",
    "Sync from Wallpaper Engine": "\u0110\u1ED3ng b\u1ED9 t\u1EEB Wallpaper Engine",
    "Next Wallpaper Engine Scene": "Scene Wallpaper Engine k\u1EBF ti\u1EBFp",
    "Saved Video Wallpapers": "H\u00ECnh n\u1EC1n video \u0111\u00E3 l\u01B0u"
};

const VI_PATTERNS: Array<[RegExp, string]> = [
    [new RegExp("^Restored WE properties for (.+)$"), "\u0110\u00E3 kh\u00F4i ph\u1EE5c thu\u1ED9c t\u00EDnh WE cho $1"],
    [new RegExp("^WebGL fallback for \"(.+)\": switched to (.+)$"), "WebGL kh\u00F4ng kh\u1EA3 d\u1EE5ng cho \"$1\": \u0111\u00E3 chuy\u1EC3n sang $2"],
    [new RegExp("^Wallpaper \"(.+)\" has no supported video or preview asset$"), "H\u00ECnh n\u1EC1n \"$1\" kh\u00F4ng c\u00F3 video ho\u1EB7c \u1EA3nh preview \u0111\u01B0\u1EE3c h\u1ED7 tr\u1EE3"],
    [new RegExp("^Synced WE: (.+) \\((.+)\\)$"), "\u0110\u00E3 \u0111\u1ED3ng b\u1ED9 WE: $1 ($2)"],
    [new RegExp("^\"(.+)\" is a (\\w+) wallpaper\\. Enable Scene/Web syncing or pick a WE Video wallpaper\\.$"), "\"$1\" l\u00E0 h\u00ECnh n\u1EC1n $2. H\u00E3y b\u1EADt \u0111\u1ED3ng b\u1ED9 Scene/Web ho\u1EB7c ch\u1ECDn h\u00ECnh n\u1EC1n WE d\u1EA1ng Video."],
    [new RegExp("^Updated WE wallpaper: (.+)$"), "\u0110\u00E3 c\u1EADp nh\u1EADt h\u00ECnh n\u1EC1n WE: $1"],
    [new RegExp("^Already synced: (.+)$"), "\u0110\u00E3 \u0111\u1ED3ng b\u1ED9 s\u1EB5n: $1"],
    [new RegExp("^Wallpaper Engine sync error: (.+)$"), "L\u1ED7i \u0111\u1ED3ng b\u1ED9 Wallpaper Engine: $1"],
    [new RegExp("^Loaded local video: (.+)$"), "\u0110\u00E3 n\u1EA1p video t\u1EEB m\u00E1y: $1"],
    [new RegExp("^Saved preset: (.+)$"), "\u0110\u00E3 l\u01B0u preset: $1"],
    [new RegExp("^Switched wallpaper: (.+)$"), "\u0110\u00E3 chuy\u1EC3n h\u00ECnh n\u1EC1n: $1"],
    [new RegExp("^Exported (\\d+) preset\\(s\\)$"), "\u0110\u00E3 xu\u1EA5t $1 preset"],
    [new RegExp("^Imported (\\d+) preset\\(s\\)$"), "\u0110\u00E3 nh\u1EADp $1 preset"],
    [new RegExp("^Switched Wallpaper Engine scene mode to `(.+)`\\.$"), "\u0110\u00E3 chuy\u1EC3n ch\u1EBF \u0111\u1ED9 scene Wallpaper Engine sang `$1`."]
];

function localizeRuntime(text: string): string {
    if (typeof text !== "string" || !text || getUiLang() !== "vi") return text;
    const exact = VI_EXACT[text];
    if (exact) return exact;
    for (const [re, tpl] of VI_PATTERNS) {
        if (re.test(text)) return text.replace(re, tpl);
    }
    return text;
}

function localizeSettingDefs() {
    const defs = (settings as any).def as Record<string, any>;
    for (const [key, vi] of Object.entries(VI_SETTINGS)) {
        const def = defs?.[key];
        if (!def || def.__vwLocalized) continue;
        const enDesc = def.description;
        Object.defineProperty(def, "description", {
            configurable: true,
            enumerable: true,
            get: () => (getUiLang() === "vi" ? vi.d : enDesc)
        });
        if (Array.isArray(def.options) && vi.o) {
            for (const opt of def.options) {
                const viLabel = vi.o[String(opt.value)];
                if (!viLabel) continue;
                const enLabel = opt.label;
                Object.defineProperty(opt, "label", {
                    configurable: true,
                    enumerable: true,
                    get: () => (getUiLang() === "vi" ? viLabel : enLabel)
                });
            }
        }
        def.__vwLocalized = true;
    }
}

type ToastOptions = Parameters<typeof showToastRaw>[0];

function showToast(opts: ToastOptions) {
    const o = opts as any;
    showToastRaw(o && typeof o.text === "string" ? { ...o, text: localizeRuntime(o.text) } : opts);
}

function sendBotMessage(channelId: string, message: Parameters<typeof sendBotMessageRaw>[1]) {
    const m = message as any;
    return sendBotMessageRaw(channelId, m && typeof m.content === "string" ? { ...m, content: localizeRuntime(m.content) } : message);
}
// <VI-I18N-END>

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

interface StoredLocalVideo {
    name: string;
    type: string;
    size: number;
    blob: Blob;
}

interface FilterSnapshot {
    brightness: number;
    contrast: number;
    saturate: number;
    blur: number;
    tintOpacity: number;
    vignette: number;
    hueRotate: number;
    videoOpacity: number;
    playbackRate: number;
    scale: number;
    mirror: boolean;
    fitMode: FitMode;
    objectPosition: FocalPosition;
}

interface LibraryPreset {
    id: string;
    name: string;
    kind: "url" | "local";
    url?: string;
    lightUrl?: string;
    fileName?: string;
    fileSize?: number;
    blob?: Blob;
    filters: FilterSnapshot;
    createdAt: number;
}

interface ExportablePreset {
    name: string;
    url: string;
    lightUrl?: string;
    filters: Partial<FilterSnapshot>;
}

interface StoredWeOverride {
    itemId: string;
    title: string;
    weType: string;
    mediaKind: StageKind;
    mediaPath: string;
    folderPath: string;
    fileSize: number;
    previewUrl?: string;
    isWebWallGl?: boolean;
    livingDrift?: boolean;
    hasAnimatedPreview?: boolean;
    hasEmbeddedMp4?: boolean;
    sceneAudioUrl?: string;
    sceneResolution?: string;
    slideUrls?: string[];
    slideIntervalMs?: number | null;
    importedSettings?: WallpaperEngineImportedSettings;
}

interface WeStatusInfo {
    found: boolean;
    monitor: string;
    monitors: string[];
    activeTitle: string;
    activeType: string;
    error?: string;
}

interface StatusSnapshot {
    status: PlaybackStatus;
    detail: string;
    localMeta: { name: string; size: number; } | null;
    weOverride: StoredWeOverride | null;
    weStatus: WeStatusInfo;
    activeAccentColor: string | null;
    activePropOverrides: Record<string, boolean | number | string>;
    activeSource: string;
    activeMediaKind: StageKind;
    errorMessage: string | null;
    resolution: string | null;
    liveFps: number | null;
    activePresetId: string | null;
    library: LibraryPreset[];
    audioSyncAvailable: boolean;
    audioSyncRunning: boolean;
}

interface LookPreset {
    id: string;
    label: string;
    filters: Partial<FilterSnapshot>;
}

const LOOK_PRESETS: LookPreset[] = [
    {
        id: "crystal",
        label: "Crystal Clear",
        filters: {
            brightness: 0.85,
            contrast: 1.02,
            saturate: 1.12,
            blur: 0,
            tintOpacity: 0,
            vignette: 0.14,
            hueRotate: 0,
            videoOpacity: 1,
            playbackRate: 1.0
        }
    },
    {
        id: "frosted",
        label: "Cinematic Frosted",
        filters: {
            brightness: 0.65,
            contrast: 1.06,
            saturate: 1.18,
            blur: 6,
            tintOpacity: 0.12,
            vignette: 0.24,
            videoOpacity: 1,
            playbackRate: 0.75
        }
    },
    {
        id: "ambient",
        label: "Ambient Slow-Mo",
        filters: {
            brightness: 0.75,
            contrast: 1.04,
            saturate: 1.1,
            blur: 2,
            tintOpacity: 0.08,
            vignette: 0.18,
            videoOpacity: 1,
            playbackRate: 0.5
        }
    },
    {
        id: "night",
        label: "Night Focus",
        filters: {
            brightness: 0.48,
            contrast: 1.08,
            saturate: 0.96,
            blur: 8,
            tintOpacity: 0.26,
            vignette: 0.34,
            videoOpacity: 1
        }
    }
];

let isPluginRunning = false;
let loadGeneration = 0;
let localBlobUrl: string | null = null;
let localMeta: { name: string; size: number; } | null = null;
let currentStatus: PlaybackStatus = "loading";
let currentDetail = "Initializing";
let currentError: string | null = null;
let currentActiveSource = "";
let currentActiveKind: StageKind = "video";
let currentResolution: string | null = null;
let currentLiveFps: number | null = null;
let activePresetId: string | null = null;
let libraryPresets: LibraryPreset[] = [];
let activeWeOverride: StoredWeOverride | null = null;
let activeWeStreamUrl = "";
let weLastMtime = 0;
let weStatusInfo: WeStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "" };
let weWatchTimer: number | null = null;
let wePropOverrides: Record<string, Record<string, boolean | number | string>> = {};
let wePropsSaveTimer: number | null = null;
let activeAccentColor: string | null = null;
let isLivingDriftActive = false;
let reducedMotionQuery: MediaQueryList | null = null;
let ambientTimer: number | null = null;
let isContainGapVisible = false;
const failedWebglFolders = new Set<string>();
let activeSceneItemCache: WallpaperEngineItem | null = null;
let activeSceneLoadId = "";
let pointerRafId: number | null = null;
let pendingPointerCoords: { u: number; v: number; buttons: number; } | null = null;
let retireStageTimer: number | null = null;
let videoFpsTimer: number | null = null;
let prevVideoFrames = 0;
let prevVideoFpsAt = 0;
let warmSlot: { url: string; el: HTMLVideoElement; timer: number; } | null = null;
let warmHoverTimer: number | null = null;
let contextLostRetries = 0;
let mediaSyncTimer: number | null = null;
let smtcPollInFlight = false;
let cachedSmtcMedia: NowPlayingMediaPayload | null = null;
let occlusionTimer: number | null = null;
let occlusionGen = 0;
let lastOcclusionActive = false;
let lastMediaSignature = "";
let weLibraryCache: WallpaperEngineItem[] = [];
let weRotationTimer: number | null = null;
let weRotationInFlight = false;
let activeSlideIndex = 0;
let activeSlideTimer: number | null = null;
let extractedDominantColor: string | null = null;
let analyzedColorKey = "";
let isOverLightBackdrop = false;
let activeLightAngle = 135;
let sdfLensesInjected = false;
let snapshotCaptureTimer: number | null = null;
let isUiPressureThrottled = false;
let uiPressureTimer: number | null = null;
let longTaskScore = 0;
let longTaskWindowAt = 0;
let longTaskObserver: PerformanceObserver | null = null;
let scrollBusyTimer: number | null = null;
let parallaxRafId: number | null = null;
let parallaxTargetX = 0;
let parallaxTargetY = 0;
let parallaxCurX = 0;
let parallaxCurY = 0;
let parallaxLastAt = 0;
let fxRafId: number | null = null;
let fxLastX = -9999;
let fxLastY = -9999;
const fxTrailPoints: Array<{ x: number; y: number; t: number; }> = [];
const fxBurstRings: Array<{ x: number; y: number; t: number; }> = [];
let gpuAdapterSummary = "";
let isSoftwareWebGl = false;
let activeRippleCount = 0;
let pointerDownAtMs = 0;
let delayedPointerUpTimer: number | null = null;
let focusLastHostEl: HTMLElement | null = null;
let focusLastUseAt = 0;
let focusLastGestureAt = 0;
let focusLastHandbackAt = 0;
let focusHandbackTimer: number | null = null;
let cachedPaused = false;
let cachedVw = typeof window !== "undefined" ? (window.innerWidth || 1) : 1920;
let cachedVh = typeof window !== "undefined" ? (window.innerHeight || 1) : 1080;
let backdropCtx: CanvasRenderingContext2D | null = null;
let lastWebNonTimelineSig = "";

const DEFAULT_FILTERS: FilterSnapshot = {
    brightness: 0.7,
    contrast: 1.0,
    saturate: 1.05,
    blur: 0,
    tintOpacity: 0,
    vignette: 0.18,
    hueRotate: 0,
    videoOpacity: 1.0,
    playbackRate: 1.0,
    scale: 1.0,
    mirror: false,
    fitMode: "cover",
    objectPosition: "center"
};

const statusListeners = new Set<() => void>();

function notifyUi() {
    for (const cb of statusListeners) cb();
}

function getSnapshot(): StatusSnapshot {
    const folderKey = activeWeOverride?.folderPath?.toLowerCase() || "";
    return {
        status: currentStatus,
        detail: currentDetail,
        localMeta,
        weOverride: activeWeOverride,
        weStatus: weStatusInfo,
        activeAccentColor,
        activePropOverrides: folderKey && wePropOverrides[folderKey] ? wePropOverrides[folderKey] : {},
        activeSource: currentActiveSource,
        activeMediaKind: currentActiveKind,
        errorMessage: currentError,
        resolution: currentResolution,
        liveFps: currentLiveFps,
        activePresetId,
        library: libraryPresets,
        audioSyncAvailable,
        audioSyncRunning: Boolean(currentAudioUrl)
    };
}

function formatBytes(bytes: number): string {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isLightTheme(): boolean {
    return ThemeStore.theme === "light";
}

function captureFilters(): FilterSnapshot {
    return {
        brightness: settings.store.brightness,
        contrast: settings.store.contrast,
        saturate: settings.store.saturate,
        blur: settings.store.blur,
        tintOpacity: settings.store.tintOpacity,
        vignette: settings.store.vignette,
        hueRotate: settings.store.hueRotate,
        videoOpacity: settings.store.videoOpacity,
        playbackRate: settings.store.playbackRate,
        scale: settings.store.scale,
        mirror: settings.store.mirror,
        fitMode: settings.store.fitMode as FitMode,
        objectPosition: settings.store.objectPosition as FocalPosition
    };
}

function applyFilterValues(partial: Partial<FilterSnapshot>) {
    if (partial.brightness !== undefined) settings.store.brightness = partial.brightness;
    if (partial.contrast !== undefined) settings.store.contrast = partial.contrast;
    if (partial.saturate !== undefined) settings.store.saturate = partial.saturate;
    if (partial.blur !== undefined) settings.store.blur = partial.blur;
    if (partial.tintOpacity !== undefined) settings.store.tintOpacity = partial.tintOpacity;
    if (partial.vignette !== undefined) settings.store.vignette = partial.vignette;
    if (partial.hueRotate !== undefined) settings.store.hueRotate = partial.hueRotate;
    if (partial.videoOpacity !== undefined) settings.store.videoOpacity = partial.videoOpacity;
    if (partial.playbackRate !== undefined) settings.store.playbackRate = partial.playbackRate;
    if (partial.scale !== undefined) settings.store.scale = partial.scale;
    if (partial.mirror !== undefined) settings.store.mirror = partial.mirror;
    if (partial.fitMode !== undefined) settings.store.fitMode = partial.fitMode;
    if (partial.objectPosition !== undefined) settings.store.objectPosition = partial.objectPosition;
}

function rgbTripletToHex(val: unknown): string {
    if (typeof val !== "string") return "#000000";
    const parts = val.trim().split(/\s+/).map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return "#000000";
    return "#" + parts
        .map(n => Math.max(0, Math.min(255, Math.round(n <= 1 ? n * 255 : n))).toString(16).padStart(2, "0"))
        .join("");
}

function hexToRgbTriplet(hex: string): string {
    const clean = hex.replace(/^#/, "");
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "0 0 0";
    const r = (Number.parseInt(clean.slice(0, 2), 16) / 255).toFixed(3);
    const g = (Number.parseInt(clean.slice(2, 4), 16) / 255).toFixed(3);
    const b = (Number.parseInt(clean.slice(4, 6), 16) / 255).toFixed(3);
    return `${r} ${g} ${b}`;
}

function getEffectiveWeRawProperties(override: StoredWeOverride | null = activeWeOverride): Record<string, boolean | number | string> | undefined {
    const base = override?.importedSettings?.rawProperties;
    const folderKey = override?.folderPath?.toLowerCase() || "";
    const userOv = folderKey ? wePropOverrides[folderKey] : undefined;
    if (!base && !userOv) return undefined;
    return { ...(base || {}), ...(userOv || {}) };
}

function syncGlassMaterialVars() {
    if (!isPluginRunning || !document.head) return;
    const mat = (settings.store.glassMaterial || "regular") as "regular" | "clear";
    const blurScale = mat === "clear" ? "0.35" : "1";
    const baseDim = mat === "clear" ? 0.14 : (isOverLightBackdrop ? 0.08 : 0);
    const sdfEnabled = Boolean(settings.store.enableSdfRefraction) && sdfLensesInjected;
    const light = isLightTheme();
    const lensOverride = sdfEnabled
        ? [
            `  --dp-control-filter: url("#vw-sdf-tool") blur(calc(8px * var(--lg-blur-scale, 1))) saturate(calc(${light ? "2.0" : "2.15"} * var(--dp-sat))) !important;`,
            `  --dp-control-filter-tall: url("#vw-sdf-composer") blur(calc(10px * var(--lg-blur-scale, 1))) saturate(calc(${light ? "1.95" : "2.1"} * var(--dp-sat))) !important;`,
            `  --dp-chip-filter: url("#vw-sdf-tool") blur(calc(${light ? "12px" : "11px"} * var(--lg-blur-scale, 1))) saturate(calc(${light ? "1.95" : "2.05"} * var(--dp-sat))) !important;`,
            `  --dp-menu-filter: url("#vw-sdf-glass") blur(calc(16px * var(--lg-blur-scale, 1))) saturate(calc(${light ? "1.9" : "2.05"} * var(--dp-sat))) !important;`
        ].join("\n")
        : "";
    const css = [
        "html:root:root {",
        `  --lg-blur-scale: ${blurScale} !important;`,
        `  --lg-dim: ${baseDim.toFixed(2)} !important;`,
        `  --lg-light-angle: ${activeLightAngle}deg !important;`,
        lensOverride,
        "}"
    ].filter(Boolean).join("\n");

    let el = document.getElementById(MATERIAL_STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
        el = document.createElement("style");
        el.id = MATERIAL_STYLE_ID;
        document.head.appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
}

function updateBackdropLuminanceHysteresis(luma: number, lightAngle?: number) {
    let changed = false;
    if (Number.isFinite(lightAngle)) {
        const nextAngle = Math.round(Number(lightAngle)) % 360;
        if (Math.abs(nextAngle - activeLightAngle) >= 4) {
            activeLightAngle = (nextAngle + 360) % 360;
            changed = true;
        }
    }
    if (Number.isFinite(luma)) {
        if (!isOverLightBackdrop && luma >= 0.60) {
            isOverLightBackdrop = true;
            changed = true;
        } else if (isOverLightBackdrop && luma <= 0.45) {
            isOverLightBackdrop = false;
            changed = true;
        }
    }
    if (changed) syncGlassMaterialVars();
}

async function ensureSdfSvgLenses() {
    if (!isPluginRunning || !settings.store.enableSdfRefraction || sdfLensesInjected || !document.body || !Native?.generateSdfLensDataUri) return;
    try {
        const [composerUri, toolUri, glassUri] = await Promise.all([
            Native.generateSdfLensDataUri(240, 84, 28, 20, 0.78),
            Native.generateSdfLensDataUri(220, 44, 22, 14, 0.72),
            Native.generateSdfLensDataUri(220, 160, 22, 18, 0.65)
        ]);
        if (!isPluginRunning || !composerUri || !toolUri || !glassUri || !document.body) return;

        let svg = document.getElementById(SDF_SVG_ID) as SVGSVGElement | null;
        if (!svg) {
            const ns = "http://www.w3.org/2000/svg";
            svg = document.createElementNS(ns, "svg") as SVGSVGElement;
            svg.id = SDF_SVG_ID;
            svg.setAttribute("width", "0");
            svg.setAttribute("height", "0");
            svg.setAttribute("aria-hidden", "true");
            Object.assign(svg.style, {
                position: "fixed",
                width: "0px",
                height: "0px",
                opacity: "0",
                pointerEvents: "none"
            });

            const addFilter = (id: string, href: string, scale: number) => {
                const filter = document.createElementNS(ns, "filter");
                filter.id = id;
                filter.setAttribute("filterUnits", "objectBoundingBox");
                filter.setAttribute("x", "0%");
                filter.setAttribute("y", "0%");
                filter.setAttribute("width", "100%");
                filter.setAttribute("height", "100%");
                filter.setAttribute("color-interpolation-filters", "sRGB");

                const feImg = document.createElementNS(ns, "feImage");
                feImg.setAttribute("x", "0");
                feImg.setAttribute("y", "0");
                feImg.setAttribute("width", "100%");
                feImg.setAttribute("height", "100%");
                feImg.setAttribute("preserveAspectRatio", "none");
                feImg.setAttribute("href", href);
                feImg.setAttribute("result", "sdfmap");

                const feDisp = document.createElementNS(ns, "feDisplacementMap");
                feDisp.setAttribute("in", "SourceGraphic");
                feDisp.setAttribute("in2", "sdfmap");
                feDisp.setAttribute("scale", String(scale));
                feDisp.setAttribute("xChannelSelector", "R");
                feDisp.setAttribute("yChannelSelector", "G");

                filter.appendChild(feImg);
                filter.appendChild(feDisp);
                svg!.appendChild(filter);
            };

            addFilter("vw-sdf-composer", composerUri, 30);
            addFilter("vw-sdf-tool", toolUri, 24);
            addFilter("vw-sdf-glass", glassUri, 20);
            document.body.appendChild(svg);
        }
        sdfLensesInjected = true;
        syncGlassMaterialVars();
    } catch {
        // fallback cleanly to inline CSS SVG filters
    }
}

function syncDynamicAccent() {
    const rawProps = getEffectiveWeRawProperties();
    const rawScheme = rawProps?.schemecolor ?? rawProps?.schemeColor;
    const explicitColor = rawScheme !== undefined
        ? rgbTripletToHex(rawScheme)
        : (activeWeOverride?.importedSettings?.schemeColor || null);
    const normalizedExplicit = explicitColor && explicitColor.toLowerCase() !== "#000000" ? explicitColor : null;
    activeAccentColor = normalizedExplicit || (settings.store.dominantAccentFallback ? extractedDominantColor : null);

    const existing = document.getElementById(ACCENT_STYLE_ID) as HTMLStyleElement | null;
    if (!isPluginRunning || !settings.store.weSyncAccentColor || !activeAccentColor) {
        existing?.remove();
        return;
    }
    const styleEl = existing || (() => {
        const el = document.createElement("style");
        el.id = ACCENT_STYLE_ID;
        document.head.appendChild(el);
        return el;
    })();
    const css = `html:root:root { --dapple-accent: ${activeAccentColor} !important; }`;
    if (styleEl.textContent !== css) styleEl.textContent = css;
}

function getWallpaperSnapshotKey(): string {
    if (activeWeOverride) return `we:${activeWeOverride.folderPath.toLowerCase()}`;
    if (localMeta?.name) return `local:${localMeta.name}:${localMeta.size}`;
    const url = settings.store.videoUrl?.trim();
    return url ? `url:${url}` : "";
}

async function analyzeAndCacheMediaFrame(sourceEl: HTMLVideoElement | HTMLImageElement, colorKey: string, snapshotKey: string) {
    if (!isPluginRunning || !colorKey || !Native?.analyzeRgbaDominantColor) return;
    if (analyzedColorKey === colorKey) return;
    analyzedColorKey = colorKey;
    try {
        const cvs64 = document.createElement("canvas");
        cvs64.width = 64;
        cvs64.height = 64;
        const ctx64 = cvs64.getContext("2d", { willReadFrequently: true });
        if (!ctx64) return;
        ctx64.drawImage(sourceEl, 0, 0, 64, 64);
        const rgba = ctx64.getImageData(0, 0, 64, 64).data;
        const res = await Native.analyzeRgbaDominantColor(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), 64, 64);
        if (isPluginRunning && res?.ok && analyzedColorKey === colorKey) {
            updateBackdropLuminanceHysteresis(res.luma, res.lightAngle);
            if (res.vivid) {
                extractedDominantColor = res.hex;
                syncDynamicAccent();
            }
        }
        if (snapshotKey && Native?.saveWallpaperSnapshot && sourceEl instanceof HTMLVideoElement) {
            const w = 320;
            const vh = sourceEl.videoHeight || 180;
            const vw = sourceEl.videoWidth || 320;
            const h = Math.max(90, Math.round((vh / vw) * w));
            const snapCvs = document.createElement("canvas");
            snapCvs.width = w;
            snapCvs.height = h;
            const sctx = snapCvs.getContext("2d");
            if (sctx) {
                sctx.drawImage(sourceEl, 0, 0, w, h);
                const dataUrl = snapCvs.toDataURL("image/jpeg", 0.8);
                void Native.saveWallpaperSnapshot(snapshotKey, dataUrl);
            }
        }
    } catch {
        // ignore cross-origin or tainted canvas frame
    }
}

async function paintCachedSnapshotBackdrop(cacheKey: string, expectedSource: string) {
    if (!cacheKey || !Native?.getWallpaperSnapshot) return;
    try {
        const dataUrl = await Native.getWallpaperSnapshot(cacheKey);
        if (!dataUrl || !isPluginRunning || currentActiveSource !== expectedSource) return;
        const backdrop = document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null;
        if (!backdrop) return;
        const poster = new Image();
        poster.onload = () => {
            if (!isPluginRunning || currentActiveSource !== expectedSource) return;
            if (!backdropCtx) backdropCtx = backdrop.getContext("2d", { alpha: false });
            if (backdropCtx) {
                backdropCtx.drawImage(poster, 0, 0, backdrop.width, backdrop.height);
                if (!expectedSource && backdrop.style.display === "none") {
                    backdrop.style.display = "block";
                    backdrop.style.opacity = String(settings.store.videoOpacity);
                }
            }
        };
        poster.src = dataUrl;
    } catch {
        // ignore missing snapshot
    }
}

function handleVisualSettingChange() {
    apply();
}

function toWireProps(flat: Record<string, boolean | number | string>): Record<string, { value: boolean | number | string; }> {
    const wire: Record<string, { value: boolean | number | string; }> = {};
    for (const [k, v] of Object.entries(flat)) {
        wire[k] = { value: v };
    }
    return wire;
}

function updateWePropertyValue(propKey: string, value: boolean | number | string) {
    if (!activeWeOverride) return;
    const folderKey = activeWeOverride.folderPath.toLowerCase();
    wePropOverrides[folderKey] = {
        ...(wePropOverrides[folderKey] || {}),
        [propKey]: value
    };

    if (wePropsSaveTimer !== null) window.clearTimeout(wePropsSaveTimer);
    wePropsSaveTimer = window.setTimeout(() => {
        wePropsSaveTimer = null;
        void DataStore.set(WE_PROP_OVERRIDES_KEY, wePropOverrides);
    }, 220);

    const merged = getEffectiveWeRawProperties();
    if (merged) {
        if (activeWeOverride.isWebWallGl) {
            postToWebFrame({ type: "vw:props", properties: merged });
        } else if (currentActiveKind === "web") {
            postToWebFrame({ __we: 1, op: "applyProps", props: toWireProps(merged) });
        }
    }
    if (propKey.toLowerCase() === "schemecolor") {
        syncDynamicAccent();
    }
    notifyUi();
}

async function resetWePropertyOverrides() {
    if (!activeWeOverride) return;
    const folderKey = activeWeOverride.folderPath.toLowerCase();
    delete wePropOverrides[folderKey];
    if (wePropsSaveTimer !== null) {
        window.clearTimeout(wePropsSaveTimer);
        wePropsSaveTimer = null;
    }
    await DataStore.set(WE_PROP_OVERRIDES_KEY, wePropOverrides);
    const baseProps = activeWeOverride.importedSettings?.rawProperties || {};
    if (activeWeOverride.isWebWallGl) {
        postToWebFrame({ type: "vw:props", properties: baseProps });
    } else if (currentActiveKind === "web") {
        postToWebFrame({ __we: 1, op: "applyProps", props: toWireProps(baseProps) });
    }
    syncDynamicAccent();
    notifyUi();
    showToast({ text: `Restored WE properties for ${activeWeOverride.title}`, variant: "success" });
}

function resolveTargetMedia(): { url: string; kind: StageKind; livingDrift?: boolean; } {
    if (activeWeOverride && activeWeStreamUrl) {
        const slides = activeWeOverride.slideUrls;
        const slideUrl = slides && slides.length > 1
            ? slides[activeSlideIndex % slides.length]
            : activeWeStreamUrl;
        return {
            url: slideUrl || activeWeStreamUrl,
            kind: activeWeOverride.mediaKind,
            livingDrift: Boolean(activeWeOverride.livingDrift)
        };
    }
    if (localBlobUrl) return { url: localBlobUrl, kind: "video" };
    const lightUrl = settings.store.lightVideoUrl?.trim();
    if (isLightTheme() && lightUrl) return { url: lightUrl, kind: "video" };
    return { url: settings.store.videoUrl?.trim() || "", kind: "video" };
}

function syncSlideTimer() {
    if (activeSlideTimer !== null) {
        window.clearInterval(activeSlideTimer);
        activeSlideTimer = null;
    }
    const slides = activeWeOverride?.slideUrls;
    if (!isPluginRunning || !slides || slides.length < 2) return;
    const interval = Math.max(5000, Number(activeWeOverride?.slideIntervalMs) || 60_000);
    activeSlideTimer = window.setInterval(() => {
        if (!isPluginRunning || cachedPaused || !activeWeOverride?.slideUrls?.length) return;
        activeSlideIndex = (activeSlideIndex + 1) % activeWeOverride.slideUrls.length;
        apply();
    }, interval);
}

function resolveTargetSource(): string {
    return resolveTargetMedia().url;
}

function buildFilterCss(): string {
    const { brightness, contrast, saturate, blur, hueRotate } = settings.store;
    const parts = [
        `brightness(${brightness})`,
        `contrast(${contrast})`,
        `saturate(${saturate})`
    ];
    if (hueRotate > 0) parts.push(`hue-rotate(${hueRotate}deg)`);
    if (blur > 0) parts.push(`blur(${blur}px)`);
    return parts.join(" ");
}

function buildTransformCss(): string {
    const { scale, mirror, blur, fitMode } = settings.store;
    const parallaxDepth = Number(settings.store.parallaxDepth) || 0;
    const parallaxPad = parallaxDepth > 0 && fitMode !== "contain" ? 1 + parallaxDepth * 0.024 : 1;
    const minBlurScale = blur > 0 && fitMode !== "contain" ? 1 + blur * 0.004 : 1;
    const effectiveScale = Math.max(scale, minBlurScale, parallaxPad);
    const ops: string[] = [];
    if (mirror) ops.push("scaleX(-1)");
    if (effectiveScale > 1.001) ops.push(`scale(${effectiveScale.toFixed(3)})`);
    return ops.length ? ops.join(" ") : "none";
}

function buildScrimStyle(): string {
    const { tintOpacity, vignette } = settings.store;
    const tint = tintOpacity > 0
        ? (isLightTheme() ? `rgba(245, 248, 255, ${tintOpacity})` : `rgba(8, 10, 18, ${tintOpacity})`)
        : "transparent";
    if (vignette <= 0) return tint;
    const edgeColor = isLightTheme()
        ? `rgba(215, 224, 242, ${vignette})`
        : `rgba(0, 0, 0, ${vignette})`;
    return `radial-gradient(ellipse at center, ${tint} 45%, ${edgeColor} 100%)`;
}

function shouldPause(): { paused: boolean; reason: string; } {
    if (settings.store.paused) {
        return { paused: true, reason: "Paused" };
    }
    if (settings.store.respectReducedMotion && (AccessibilityStore.useReducedMotion || reducedMotionQuery?.matches)) {
        return { paused: true, reason: "Paused (Reduce Motion)" };
    }
    if (settings.store.pauseDuringFullscreen && document.fullscreenElement) {
        return { paused: true, reason: "Paused (Fullscreen)" };
    }
    if (settings.store.pauseDuringStreamerMode && StreamerModeStore?.enabled) {
        return { paused: true, reason: "Paused (Streamer Mode)" };
    }
    if (settings.store.pauseWhenUnfocused && (!WindowStore.isFocused() || document.visibilityState === "hidden")) {
        return { paused: true, reason: "Paused (Unfocused)" };
    }
    return { paused: false, reason: "Playing" };
}

function hasExternalGlassTheme(): boolean {
    const root = document.documentElement;
    if (!root) return false;
    const cs = getComputedStyle(root);
    return Boolean(
        cs.getPropertyValue("--dp-panel-bg").trim() ||
        cs.getPropertyValue("--dp-panel-filter").trim() ||
        cs.getPropertyValue("--dapple-bg").trim()
    );
}

function getStandaloneShellInfo(): { active: boolean; mode: StandaloneMode; externalTheme: boolean; } {
    const root = document.documentElement;
    const mode = (settings?.store?.standaloneGlassShell || "auto") as StandaloneMode;
    const externalTheme = hasExternalGlassTheme();
    const active = Boolean(root?.getAttribute("data-vw-standalone") === "true");
    return { active, mode, externalTheme };
}

function syncStandaloneShellState() {
    const root = document.documentElement;
    if (!root) return;
    if (!isPluginRunning || !currentActiveSource || currentError) {
        root.removeAttribute("data-vw-standalone");
        return;
    }

    const mode = (settings?.store?.standaloneGlassShell || "auto") as StandaloneMode;
    if (mode === "off") {
        root.removeAttribute("data-vw-standalone");
        return;
    }
    if (mode === "on") {
        root.setAttribute("data-vw-standalone", "true");
        return;
    }

    if (hasExternalGlassTheme()) {
        root.removeAttribute("data-vw-standalone");
        return;
    }

    if (root.getAttribute("data-vw-standalone") !== "true") {
        const bgLayer = document.querySelector('#app-mount > [class*="bg_"], [class*="app_"] > [class*="bg_"]') as HTMLElement | null;
        if (bgLayer) {
            const bgCs = getComputedStyle(bgLayer);
            const isTransparent = (bgCs.backgroundColor === "transparent" || /^rgba\([^)]+,\s*0(?:\.0+)?\)$/i.test(bgCs.backgroundColor))
                && bgCs.backgroundImage === "none";
            if (isTransparent) {
                root.removeAttribute("data-vw-standalone");
                return;
            }
        }
    }

    root.setAttribute("data-vw-standalone", "true");
}

function syncRootAttributes(paused: boolean) {
    const root = document.documentElement;
    if (!root) return;
    if (currentActiveSource && !currentError) {
        root.setAttribute("data-vw-active", "true");
        root.setAttribute("data-vw-paused", String(paused));
    } else {
        root.removeAttribute("data-vw-active");
        root.removeAttribute("data-vw-paused");
    }
    syncStandaloneShellState();
}

function paintAmbientFrame() {
    if (currentActiveKind === "web") return;
    const backdrop = backdropCtx?.canvas?.isConnected
        ? backdropCtx.canvas
        : (document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null);
    if (!backdrop || currentError || settings.store.fitMode !== "contain") {
        return;
    }
    if (!backdropCtx || backdropCtx.canvas !== backdrop) {
        backdropCtx = backdrop.getContext("2d", { alpha: false });
    }
    const ctx = backdropCtx;
    if (!ctx) return;
    try {
        const { brightness, contrast, saturate, blur, hueRotate } = settings.store;
        const blurPx = Math.max(2, Math.min(6, Math.round((blur + 24) / 14)));
        const parts = [
            `brightness(${Math.max(0.35, brightness * 0.86).toFixed(2)})`,
            `contrast(${contrast})`,
            `saturate(${Math.min(1.65, saturate * 1.12).toFixed(2)})`,
            `blur(${blurPx}px)`
        ];
        if (hueRotate > 0) parts.push(`hue-rotate(${hueRotate}deg)`);
        const nextFilter = parts.join(" ");
        if (ctx.filter !== nextFilter) ctx.filter = nextFilter;

        if (currentActiveKind === "image") {
            const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
            if (img && img.complete && img.naturalWidth > 0) {
                ctx.drawImage(img, 0, 0, backdrop.width, backdrop.height);
            }
            return;
        }
        const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
        if (video && video.readyState >= 2) {
            ctx.drawImage(video, 0, 0, backdrop.width, backdrop.height);
        }
    } catch {
        // Fallback solid backdrop color remains visible if drawing fails
    }
}

function syncAmbientLoop(paused: boolean) {
    const backdrop = backdropCtx?.canvas?.isConnected
        ? backdropCtx.canvas
        : (document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null);
    const useAmbient = Boolean(
        isPluginRunning
        && currentActiveKind !== "web"
        && settings.store.fitMode === "contain"
        && isContainGapVisible
        && currentActiveSource
        && !currentError
    );

    if (backdrop) {
        const nextDisplay = useAmbient ? "block" : "none";
        if (backdrop.style.display !== nextDisplay) backdrop.style.display = nextDisplay;
        const nextOpacity = useAmbient ? String(settings.store.videoOpacity) : "0";
        const nextBg = isLightTheme() ? "#dfe7f5" : "#0b0e18";
        if (backdrop.style.opacity !== nextOpacity) backdrop.style.opacity = nextOpacity;
        if (backdrop.style.background !== nextBg) backdrop.style.background = nextBg;
    }

    if (ambientTimer !== null) {
        window.clearInterval(ambientTimer);
        ambientTimer = null;
    }

    if (useAmbient) {
        paintAmbientFrame();
        if (!paused) {
            if (currentActiveKind === "image") {
                if (/\.(gif|webp)(?:$|\?)/i.test(currentActiveSource)) {
                    ambientTimer = window.setInterval(paintAmbientFrame, 650);
                }
            } else {
                ambientTimer = window.setInterval(paintAmbientFrame, 600);
            }
        }
    }
}

function syncContainLayout(mediaEl: HTMLElement, intrinsicWidth: number, intrinsicHeight: number) {
    const mode = settings.store.fitMode as FitMode;
    const vw = cachedVw || window.innerWidth || 1;
    const vh = cachedVh || window.innerHeight || 1;

    if (mode === "contain" && intrinsicWidth > 0 && intrinsicHeight > 0) {
        const videoRatio = intrinsicWidth / intrinsicHeight;
        const winRatio = vw / vh;

        if (videoRatio < winRatio * 0.85) {
            isContainGapVisible = true;
            const targetWidth = Math.min(vw, Math.ceil(vh * videoRatio));
            mediaEl.style.width = `${targetWidth}px`;
            mediaEl.style.height = "100%";
            mediaEl.style.margin = "auto";
            mediaEl.style.objectFit = "fill";
            const mask = "linear-gradient(to right, transparent 0%, #000 11%, #000 89%, transparent 100%)";
            if (mediaEl.style.maskImage !== mask) {
                mediaEl.style.maskImage = mask;
                mediaEl.style.webkitMaskImage = mask;
            }
            return;
        }

        if (videoRatio > winRatio * 1.28) {
            isContainGapVisible = true;
            const targetHeight = Math.min(vh, Math.ceil(vw / videoRatio));
            mediaEl.style.width = "100%";
            mediaEl.style.height = `${targetHeight}px`;
            mediaEl.style.margin = "auto";
            mediaEl.style.objectFit = "fill";
            const mask = "linear-gradient(to bottom, transparent 0%, #000 11%, #000 89%, transparent 100%)";
            if (mediaEl.style.maskImage !== mask) {
                mediaEl.style.maskImage = mask;
                mediaEl.style.webkitMaskImage = mask;
            }
            return;
        }
    }

    isContainGapVisible = false;
    const effectiveFit = mode === "contain" ? "cover" : mode;
    if (mediaEl.style.width !== "100%") mediaEl.style.width = "100%";
    if (mediaEl.style.height !== "100%") mediaEl.style.height = "100%";
    if (mediaEl.style.margin !== "0px" && mediaEl.style.margin !== "0") mediaEl.style.margin = "0";
    if (mediaEl.style.objectFit !== effectiveFit) mediaEl.style.objectFit = effectiveFit;
    if (mediaEl.style.maskImage) {
        mediaEl.style.maskImage = "";
        mediaEl.style.webkitMaskImage = "";
    }
}

function postToWebFrame(payload: Record<string, unknown>) {
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!web?.contentWindow || currentActiveKind !== "web" || !currentActiveSource) return;
    try {
        const origin = new URL(currentActiveSource, location.href).origin;
        web.contentWindow.postMessage(payload, origin);
    } catch {
        // ignore invalid origin
    }
}

function getWebWallGlFit(resHint?: string): "cover" | "contain" | "stretch" {
    const mode = settings.store.fitMode;
    if (mode === "fill") return "stretch";
    if (mode === "contain") {
        const raw = resHint || activeSceneItemCache?.sceneResolution || activeWeOverride?.sceneResolution || currentResolution || "";
        const m = /(\d+)\s*x\s*(\d+)/i.exec(raw);
        if (m) {
            const sw = Number(m[1]);
            const sh = Number(m[2]);
            const vw = cachedVw || window.innerWidth || 1;
            const vh = cachedVh || window.innerHeight || 1;
            if (sw > 0 && sh > 0) {
                const sceneRatio = sw / sh;
                const winRatio = vw / vh;
                if (sceneRatio >= winRatio * 0.85 && sceneRatio <= winRatio * 1.28) {
                    return "cover";
                }
            }
        } else {
            return "cover";
        }
        return "contain";
    }
    return "cover";
}

function disposeWarmVideo() {
    if (warmHoverTimer !== null) {
        window.clearTimeout(warmHoverTimer);
        warmHoverTimer = null;
    }
    const w = warmSlot;
    warmSlot = null;
    if (!w) return;
    window.clearTimeout(w.timer);
    try {
        w.el.removeAttribute("src");
        w.el.load();
    } catch {
        // ignore cleanup error
    }
}

function scheduleWarmVideo(url: string, delayMs = 120) {
    if (!isPluginRunning || !url) return;
    if (warmSlot && warmSlot.url === url) return;
    if (warmHoverTimer !== null) {
        window.clearTimeout(warmHoverTimer);
        warmHoverTimer = null;
    }
    const startWarm = () => {
        warmHoverTimer = null;
        if (!isPluginRunning) return;
        if (warmSlot && warmSlot.url === url) return;
        disposeWarmVideo();
        try {
            const el = document.createElement("video");
            el.preload = "metadata";
            el.muted = true;
            el.loop = true;
            el.autoplay = false;
            el.playsInline = true;
            el.src = url;
            const timer = window.setTimeout(() => {
                if (warmSlot && warmSlot.el === el) disposeWarmVideo();
            }, 18000);
            warmSlot = { url, el, timer };
        } catch {
            // ignore prewarm failure
        }
    };
    if (delayMs <= 0) startWarm();
    else warmHoverTimer = window.setTimeout(startWarm, delayMs);
}

function syncVideoFpsSampler(paused: boolean) {
    if (videoFpsTimer !== null) {
        window.clearInterval(videoFpsTimer);
        videoFpsTimer = null;
    }
    prevVideoFrames = 0;
    prevVideoFpsAt = 0;
    if (!isPluginRunning || paused || currentActiveKind !== "video") return;

    const sample = () => {
        const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
        if (!video || currentActiveKind !== "video" || video.paused || document.visibilityState === "hidden") return;
        const q = typeof video.getVideoPlaybackQuality === "function" ? video.getVideoPlaybackQuality() : null;
        const frames = q ? Number(q.totalVideoFrames) : 0;
        const now = performance.now();
        if (prevVideoFpsAt > 0 && frames >= prevVideoFrames) {
            const dt = (now - prevVideoFpsAt) / 1000;
            if (dt > 0.25) {
                const fps = Math.max(0, Math.round((frames - prevVideoFrames) / dt));
                if (fps !== currentLiveFps) {
                    currentLiveFps = fps;
                    notifyUi();
                }
            }
        }
        prevVideoFrames = frames;
        prevVideoFpsAt = now;
    };

    videoFpsTimer = window.setInterval(sample, 1000);
}

function retireInactiveStages(keep: StageKind) {
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!video || !img || !web) return;

    if (retireStageTimer !== null) {
        window.clearTimeout(retireStageTimer);
        retireStageTimer = null;
    }

    if (keep !== "video") {
        video.style.opacity = "0";
        if (!video.paused) video.pause();
    }
    if (keep !== "image") {
        img.style.opacity = "0";
        img.classList.remove("vw-living-drift");
    }
    if (keep !== "web") {
        web.style.opacity = "0";
    }

    const delayMs = settings.store.fadeTransition ? 480 : 0;
    const clearUnused = () => {
        retireStageTimer = null;
        if (currentActiveKind !== "video") {
            if (video.src) {
                video.pause();
                video.removeAttribute("src");
                video.load();
            }
            video.style.display = "none";
        }
        if (currentActiveKind !== "image") {
            if (img.src) img.removeAttribute("src");
            img.style.display = "none";
        }
        if (currentActiveKind !== "web") {
            if (web.src) web.removeAttribute("src");
            web.style.display = "none";
        }
    };
    if (delayMs === 0) clearUnused();
    else retireStageTimer = window.setTimeout(clearUnused, delayMs);
}

let currentAudioUrl: string | null = null;
let audioSyncAvailable = false;

async function syncAudioSidecarState(pushToScene = true) {
    if (!Native?.setWallpaperEngineAudioSync) {
        currentAudioUrl = null;
        audioSyncAvailable = false;
        notifyUi();
        return;
    }
    try {
        const enabled = Boolean(settings.store.weAudioSync);
        const res = await Native.setWallpaperEngineAudioSync(enabled);
        audioSyncAvailable = Boolean(res?.available);
        currentAudioUrl = res?.running && res.audioUrl ? res.audioUrl : null;
    } catch {
        currentAudioUrl = null;
    }
    notifyUi();
    if (pushToScene && currentActiveKind === "web" && activeWeOverride?.isWebWallGl) {
        syncSceneFrameState();
    }
}

function getEffectiveVolume(): number {
    const v = Number(settings.store.wallpaperVolume);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

function getWebWallGlOptions() {
    const baseFps = Number(settings.store.webglFps) || 60;
    const guardActive = settings.store.liveUiGuard && (isUiPressureThrottled || scrollBusyTimer !== null);
    const fps = guardActive ? Math.min(baseFps, 15) : baseFps;
    const rawDpr = Number(settings.store.webglRenderScale) || 0;
    const renderDpr = rawDpr > 0 ? rawDpr : Math.min(window.devicePixelRatio || 1, 1.0);
    const videoTexScale = Number(settings.store.webglVideoTexScale) || 0;
    const antiAliasing = (settings.store.webglAntiAliasing || "off") as "off" | "fxaa" | "msaa2";
    const particles = (settings.store.webglParticles || "high") as "high" | "medium" | "low" | "off";
    const postProcessing = (settings.store.webglPostProcessing || "high") as "high" | "medium" | "low" | "off";
    return {
        fps,
        renderDpr,
        videoTexScale,
        quality: { antiAliasing, particles, postProcessing }
    };
}

interface NowPlayingMediaPayload {
    hasMedia: boolean;
    playing: boolean;
    state: 0 | 1 | 2;
    title: string;
    artist: string;
    album: string;
    albumArtist: string;
    position: number;
    duration: number;
    thumbnail?: string;
}

function readActiveMediaSession(): NowPlayingMediaPayload {
    if (!settings.store.weMediaSync) {
        return { hasMedia: false, playing: false, state: 0, title: "", artist: "", album: "", albumArtist: "", position: 0, duration: 0 };
    }
    try {
        const spTrack = SpotifyStore?.getTrack?.() as any;
        if (spTrack && spTrack.name) {
            const playing = Boolean((SpotifyStore as any)?.isPlaying);
            const durSec = Math.max(0, Math.round((Number(spTrack.duration) || 0) / 1000));
            const rawPos = Number((SpotifyStore as any)?.position ?? (SpotifyStore as any)?.mPosition ?? 0) || 0;
            const posSec = Math.max(0, Math.min(durSec || 999999, Math.round(rawPos / 1000)));
            const artists = Array.isArray(spTrack.artists)
                ? spTrack.artists.map((a: any) => a?.name).filter(Boolean).join(", ")
                : "";
            return {
                hasMedia: true,
                playing,
                state: playing ? 1 : 2,
                title: String(spTrack.name || ""),
                artist: artists,
                album: String(spTrack.album?.name || ""),
                albumArtist: artists,
                position: posSec,
                duration: durSec,
                thumbnail: spTrack.album?.image?.url ? String(spTrack.album.image.url) : undefined
            };
        }
    } catch {
        // fallback to PresenceStore
    }
    try {
        const uid = UserStore?.getCurrentUser?.()?.id;
        const acts = uid ? (PresenceStore?.getActivities?.(uid) as any[]) : null;
        if (Array.isArray(acts)) {
            const musicAct = acts.find(a => a && a.type === 2 && (a.details || a.name));
            if (musicAct) {
                const start = Number(musicAct.timestamps?.start) || 0;
                const end = Number(musicAct.timestamps?.end) || 0;
                const durSec = end > start ? Math.round((end - start) / 1000) : 0;
                const posSec = start > 0 ? Math.max(0, Math.round((Date.now() - start) / 1000)) : 0;
                let thumb: string | undefined;
                const lgImg = String(musicAct.assets?.large_image || "");
                if (lgImg.startsWith("spotify:")) {
                    thumb = `https://i.scdn.co/image/${lgImg.slice("spotify:".length)}`;
                } else if (lgImg.startsWith("mp:external/")) {
                    const httpsIdx = lgImg.indexOf("/https/");
                    if (httpsIdx >= 0) thumb = `https://${lgImg.slice(httpsIdx + 7)}`;
                }
                return {
                    hasMedia: true,
                    playing: true,
                    state: 1,
                    title: String(musicAct.details || musicAct.name || ""),
                    artist: String(musicAct.state || ""),
                    album: String(musicAct.assets?.large_text || ""),
                    albumArtist: String(musicAct.state || ""),
                    position: durSec > 0 ? Math.min(durSec, posSec) : posSec,
                    duration: durSec,
                    thumbnail: thumb
                };
            }
        }
    } catch {
        // ignore presence read errors
    }
    if (cachedSmtcMedia?.hasMedia) {
        return cachedSmtcMedia;
    }
    return { hasMedia: false, playing: false, state: 0, title: "", artist: "", album: "", albumArtist: "", position: 0, duration: 0 };
}

async function refreshNativeSmtcCache() {
    if (!isPluginRunning || !settings.store.weMediaSync || smtcPollInFlight || !Native?.getWallpaperEngineNowPlaying) {
        return;
    }
    smtcPollInFlight = true;
    try {
        const res = await Native.getWallpaperEngineNowPlaying();
        if (!isPluginRunning) return;
        if (res && res.hasMedia) {
            cachedSmtcMedia = {
                hasMedia: true,
                playing: Boolean(res.playing),
                state: res.state === 1 ? 1 : res.state === 2 ? 2 : 0,
                title: String(res.title || ""),
                artist: String(res.artist || ""),
                album: String(res.album || ""),
                albumArtist: String(res.artist || ""),
                position: Number(res.position) || 0,
                duration: Number(res.duration) || 0,
                thumbnail: res.thumbnail ? String(res.thumbnail) : undefined
            };
        } else {
            cachedSmtcMedia = null;
        }
        pushCurrentMediaSnapshot(false);
    } catch {
        // ignore native SMTC poll failure
    } finally {
        smtcPollInFlight = false;
    }
}

function syncSceneAudioFallback(paused: boolean) {
    const audioUrl = !activeWeOverride?.isWebWallGl && currentActiveKind !== "video"
        ? (activeWeOverride?.sceneAudioUrl || "")
        : "";
    let el = document.getElementById(SCENE_AUDIO_ID) as HTMLAudioElement | null;
    if (!audioUrl) {
        if (el) {
            el.pause();
            el.removeAttribute("src");
            el.load();
            el.remove();
        }
        return;
    }
    if (!el) {
        el = document.createElement("audio");
        el.id = SCENE_AUDIO_ID;
        el.loop = true;
        el.preload = "auto";
        el.style.display = "none";
        document.body?.appendChild(el);
    }
    if (el.getAttribute("data-src") !== audioUrl) {
        el.setAttribute("data-src", audioUrl);
        el.src = audioUrl;
    }
    const vol = paused ? 0 : getEffectiveVolume();
    try {
        el.volume = vol;
        el.muted = vol <= 0;
    } catch {
        el.muted = true;
    }
    if (paused || vol <= 0) {
        if (!el.paused) el.pause();
    } else if (el.paused) {
        void el.play().catch(() => {});
    }
}

function pollOverlayOcclusion() {
    if (!isPluginRunning || currentActiveKind !== "web" || !activeWeOverride?.isWebWallGl || cachedPaused) {
        if (lastOcclusionActive) {
            lastOcclusionActive = false;
            postToWebFrame({ type: "vw:occlusion", occlusion: null });
        }
        return;
    }
    const selectors = '[class*="standardSidebarView_"], [class*="carouselModal_"], [class*="mediaModal_"]';
    if (!document.querySelector(selectors)) {
        if (lastOcclusionActive) {
            lastOcclusionActive = false;
            postToWebFrame({ type: "vw:occlusion", occlusion: null });
        }
        return;
    }
    const vw = cachedVw || window.innerWidth || 1;
    const vh = cachedVh || window.innerHeight || 1;
    const areaThreshold = vw * vh * 0.72;
    const occluders: Array<[number, number, number, number]> = [];
    try {
        const nodes = document.querySelectorAll(selectors);
        nodes.forEach(node => {
            if (!(node instanceof HTMLElement)) return;
            if (node.querySelector(".vc-vw-panel")) return;
            const rect = node.getBoundingClientRect();
            if (rect.width * rect.height < areaThreshold) return;
            const style = window.getComputedStyle(node);
            if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity || "1") < 0.5) return;
            occluders.push([
                Math.max(0, Math.round(rect.left)),
                Math.max(0, Math.round(rect.top)),
                Math.min(vw, Math.round(rect.width)),
                Math.min(vh, Math.round(rect.height))
            ]);
        });
    } catch {
        // ignore layout inspection error
    }
    if (occluders.length > 0) {
        lastOcclusionActive = true;
        postToWebFrame({
            type: "vw:occlusion",
            occlusion: { occluders, epoch: 1, gen: ++occlusionGen }
        });
    } else if (lastOcclusionActive) {
        lastOcclusionActive = false;
        postToWebFrame({ type: "vw:occlusion", occlusion: null });
    }
}

function pushCurrentMediaSnapshot(force = false) {
    if (!isPluginRunning || currentActiveKind !== "web") return;
    const media = readActiveMediaSession();
    const nonTimelineSig = `${media.hasMedia}|${media.state}|${media.title}|${media.artist}|${media.album}|${media.thumbnail || ""}`;
    const sig = `${nonTimelineSig}|${Math.floor(media.position)}|${media.duration}`;
    if (!force && sig === lastMediaSignature) return;
    lastMediaSignature = sig;

    if (activeWeOverride?.isWebWallGl) {
        postToWebFrame({ type: "vw:media", media });
        return;
    }

    if (force || nonTimelineSig !== lastWebNonTimelineSig) {
        lastWebNonTimelineSig = nonTimelineSig;
        postToWebFrame({
            __we: 1,
            op: "media",
            ev: { op: "status", enabled: media.hasMedia }
        });
        postToWebFrame({
            __we: 1,
            op: "media",
            ev: { op: "playback", state: media.state }
        });
        postToWebFrame({
            __we: 1,
            op: "media",
            ev: {
                op: "properties",
                title: media.title,
                artist: media.artist,
                album: media.album,
                albumArtist: media.albumArtist
            }
        });
        if (media.thumbnail) {
            postToWebFrame({
                __we: 1,
                op: "media",
                ev: { op: "thumbnail", thumbnail: media.thumbnail }
            });
        }
    }
    postToWebFrame({
        __we: 1,
        op: "media",
        ev: { op: "timeline", position: media.position, duration: media.duration }
    });
}

function syncSceneFrameState(overridePause?: boolean) {
    if (currentActiveKind !== "web") return;
    const paused = overridePause ?? shouldPause().paused;
    const opts = getWebWallGlOptions();
    const vol = paused ? 0 : getEffectiveVolume();
    const props = getEffectiveWeRawProperties();

    if (activeWeOverride?.isWebWallGl) {
        postToWebFrame({
            type: "vw:state",
            paused,
            volume: vol,
            fit: getWebWallGlFit(activeSceneItemCache?.sceneResolution || activeWeOverride?.sceneResolution),
            fps: opts.fps,
            renderDpr: opts.renderDpr,
            videoTexScale: opts.videoTexScale,
            quality: opts.quality,
            audioUrl: currentAudioUrl,
            properties: props
        });
        return;
    }

    postToWebFrame({ __we: 1, op: "setPaused", v: paused });
    postToWebFrame({ __we: 1, op: "setFps", n: opts.fps });
    postToWebFrame({ __we: 1, op: "setVolume", v: vol });
    if (props && Object.keys(props).length > 0) {
        postToWebFrame({ __we: 1, op: "applyProps", props: toWireProps(props) });
    }
}

function kickParallaxLoop(targetX: number, targetY: number) {
    parallaxTargetX = targetX;
    parallaxTargetY = targetY;
    if (parallaxRafId !== null) return;
    parallaxLastAt = performance.now();
    const step = (now: number) => {
        const dt = Math.min(48, Math.max(1, now - parallaxLastAt));
        parallaxLastAt = now;
        const alpha = 1 - Math.exp(-dt / 85);
        parallaxCurX += (parallaxTargetX - parallaxCurX) * alpha;
        parallaxCurY += (parallaxTargetY - parallaxCurY) * alpha;

        const dx = Math.abs(parallaxTargetX - parallaxCurX);
        const dy = Math.abs(parallaxTargetY - parallaxCurY);
        const settled = dx < 0.08 && dy < 0.08;
        const px = settled && Math.abs(parallaxTargetX) < 0.08 ? 0 : Number(parallaxCurX.toFixed(2));
        const py = settled && Math.abs(parallaxTargetY) < 0.08 ? 0 : Number(parallaxCurY.toFixed(2));
        const val = px === 0 && py === 0 ? "0px 0px" : `${px}px ${py}px`;

        const stages = [VIDEO_ID, IMAGE_ID, WEB_ID, BACKDROP_ID];
        for (const id of stages) {
            const el = document.getElementById(id) as HTMLElement | null;
            if (el && el.style.translate !== val) el.style.translate = val;
        }

        if (settled || cachedPaused || !isPluginRunning) {
            parallaxCurX = px;
            parallaxCurY = py;
            parallaxRafId = null;
            return;
        }
        parallaxRafId = window.requestAnimationFrame(step);
    };
    parallaxRafId = window.requestAnimationFrame(step);
}

function getOrCreateFxCanvas(): HTMLCanvasElement | null {
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    if (!isPluginRunning || (fxMode !== "trail" && fxMode !== "both")) return null;
    let cvs = document.getElementById(FX_CANVAS_ID) as HTMLCanvasElement | null;
    if (!cvs && document.body) {
        cvs = document.createElement("canvas");
        cvs.id = FX_CANVAS_ID;
        cvs.setAttribute("aria-hidden", "true");
        Object.assign(cvs.style, {
            position: "fixed",
            inset: "0",
            width: "100vw",
            height: "100vh",
            zIndex: "0",
            pointerEvents: "none",
            mixBlendMode: "screen",
            contain: "strict"
        });
        document.body.appendChild(cvs);
    }
    return cvs;
}

function kickFxLoop() {
    if (fxRafId !== null || !isPluginRunning || cachedPaused) return;
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    if (fxMode !== "trail" && fxMode !== "both") return;

    const tick = (now: number) => {
        fxRafId = null;
        if (!isPluginRunning || cachedPaused) return;
        const cvs = getOrCreateFxCanvas();
        if (!cvs) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const vw = cachedVw || window.innerWidth || 1;
        const vh = cachedVh || window.innerHeight || 1;
        const targetW = Math.max(1, Math.round(vw * dpr));
        const targetH = Math.max(1, Math.round(vh * dpr));
        if (cvs.width !== targetW || cvs.height !== targetH) {
            cvs.width = targetW;
            cvs.height = targetH;
        }
        const ctx = cvs.getContext("2d");
        if (!ctx) return;

        while (fxTrailPoints.length > 0 && now - fxTrailPoints[0].t > 360) fxTrailPoints.shift();
        while (fxBurstRings.length > 0 && now - fxBurstRings[0].t > 540) fxBurstRings.shift();

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, vw, vh);
        const accent = activeAccentColor || "#58b8ff";

        if (fxTrailPoints.length > 1) {
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            const bands = 4;
            const n = fxTrailPoints.length - 1;
            for (let b = 0; b < bands; b++) {
                const start = Math.floor((b * n) / bands);
                const end = Math.floor(((b + 1) * n) / bands);
                if (end <= start) continue;
                const progress = (b + 1) / bands;
                ctx.beginPath();
                ctx.moveTo(fxTrailPoints[start].x, fxTrailPoints[start].y);
                for (let i = start + 1; i <= end; i++) {
                    ctx.lineTo(fxTrailPoints[i].x, fxTrailPoints[i].y);
                }
                ctx.strokeStyle = accent;
                ctx.globalAlpha = progress * 0.42;
                ctx.lineWidth = 1.2 + progress * 3.8;
                ctx.stroke();
            }
        }

        for (let i = 0; i < fxBurstRings.length; i++) {
            const r = fxBurstRings[i];
            const age = (now - r.t) / 540;
            if (age < 0 || age >= 1) continue;
            const ease = 1 - Math.pow(1 - age, 3);
            ctx.beginPath();
            ctx.arc(r.x, r.y, 8 + ease * 46, 0, Math.PI * 2);
            ctx.strokeStyle = accent;
            ctx.globalAlpha = (1 - age) * 0.55;
            ctx.lineWidth = 2.2 * (1 - age * 0.65);
            ctx.stroke();
        }
        ctx.globalAlpha = 1;

        if (fxTrailPoints.length > 0 || fxBurstRings.length > 0) {
            fxRafId = window.requestAnimationFrame(tick);
        }
    };
    fxRafId = window.requestAnimationFrame(tick);
}

function noteUiScrollActivity() {
    if (!settings.store.liveUiGuard || currentActiveKind !== "web" || cachedPaused) return;
    if (scrollBusyTimer !== null) {
        window.clearTimeout(scrollBusyTimer);
    } else {
        syncSceneFrameState();
    }
    scrollBusyTimer = window.setTimeout(() => {
        scrollBusyTimer = null;
        if (settings.store.liveUiGuard && currentActiveKind === "web") {
            syncSceneFrameState();
        }
    }, 170);
}

function startLongTaskGuard() {
    if (longTaskObserver || typeof PerformanceObserver === "undefined") return;
    try {
        longTaskObserver = new PerformanceObserver(list => {
            if (!isPluginRunning || !settings.store.liveUiGuard || cachedPaused) return;
            const now = performance.now();
            if (now - longTaskWindowAt > 6000) {
                longTaskScore = 0;
                longTaskWindowAt = now;
            }
            for (const entry of list.getEntries()) {
                if (entry.duration >= 150) {
                    longTaskScore += entry.duration;
                }
            }
            if (longTaskScore >= 380) {
                longTaskScore = 0;
                if (!isUiPressureThrottled) {
                    isUiPressureThrottled = true;
                    if (currentActiveKind === "web") syncSceneFrameState();
                }
                if (uiPressureTimer !== null) window.clearTimeout(uiPressureTimer);
                uiPressureTimer = window.setTimeout(() => {
                    uiPressureTimer = null;
                    isUiPressureThrottled = false;
                    if (currentActiveKind === "web") syncSceneFrameState();
                }, 10_000);
            }
        });
        longTaskObserver.observe({ entryTypes: ["longtask"] });
    } catch {
        longTaskObserver = null;
    }
}

function handlePointerMoveForScene(e: MouseEvent, overrideButtons?: number) {
    if (!isPluginRunning || cachedPaused) return;
    const parallaxDepth = Number(settings.store.parallaxDepth) || 0;
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    const wantTrail = fxMode === "trail" || fxMode === "both";
    const wantParallax = parallaxDepth > 0 && settings.store.fitMode !== "contain";
    if (!wantParallax && !wantTrail && currentActiveKind !== "web") return;

    const vw = cachedVw || window.innerWidth || 1;
    const vh = cachedVh || window.innerHeight || 1;

    if (wantParallax) {
        const nx = (e.clientX / vw - 0.5) * 2;
        const ny = (e.clientY / vh - 0.5) * 2;
        const maxShift = Math.min(vw, vh) * (parallaxDepth * 0.011);
        kickParallaxLoop(-nx * maxShift, -ny * maxShift);
    }

    if (wantTrail && overrideButtons === undefined) {
        const dx = e.clientX - fxLastX;
        const dy = e.clientY - fxLastY;
        if (dx * dx + dy * dy >= 16) {
            fxLastX = e.clientX;
            fxLastY = e.clientY;
            fxTrailPoints.push({ x: e.clientX, y: e.clientY, t: performance.now() });
            if (fxTrailPoints.length > 72) fxTrailPoints.shift();
            kickFxLoop();
        }
    }

    if (currentActiveKind !== "web") return;
    const isWebGl = Boolean(activeWeOverride?.isWebWallGl);
    pendingPointerCoords = {
        u: isWebGl ? Math.max(0, Math.min(1, e.clientX / vw)) : e.clientX,
        v: isWebGl ? Math.max(0, Math.min(1, e.clientY / vh)) : e.clientY,
        buttons: overrideButtons !== undefined ? overrideButtons : (e.buttons || 0)
    };
    if (pointerRafId !== null) return;
    pointerRafId = window.requestAnimationFrame(() => {
        pointerRafId = null;
        if (!pendingPointerCoords) return;
        if (activeWeOverride?.isWebWallGl) {
            postToWebFrame({
                type: "vw:pointer",
                u: pendingPointerCoords.u,
                v: pendingPointerCoords.v,
                buttons: pendingPointerCoords.buttons
            });
        } else {
            postToWebFrame({
                __we: 1,
                op: "pointer",
                x: pendingPointerCoords.u,
                y: pendingPointerCoords.v,
                b: pendingPointerCoords.buttons,
                m: 0
            });
        }
    });
}

function handlePointerDownForScene(e: MouseEvent) {
    focusLastGestureAt = Date.now();
    handleGlassClickRipple(e);
    if (e.button !== 0) return;
    pointerDownAtMs = Date.now();
    if (delayedPointerUpTimer !== null) {
        window.clearTimeout(delayedPointerUpTimer);
        delayedPointerUpTimer = null;
    }
    handlePointerMoveForScene(e, 1);
}

function handleGlassClickRipple(e: MouseEvent) {
    if (!isPluginRunning || cachedPaused) return;
    const fxMode = (settings.store.cursorFx || "ripple") as string;
    if (fxMode === "off") return;

    if (fxMode === "trail" || fxMode === "both") {
        fxBurstRings.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        if (fxBurstRings.length > 16) fxBurstRings.shift();
        kickFxLoop();
    }
    if ((fxMode !== "ripple" && fxMode !== "both") || !settings.store.enableClickRipple) return;
    if (activeRippleCount >= 2) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    const hit = t.closest('button, [role="button"], [role="tab"], .vc-vw-we-card, .vc-vw-preset-card, [class*="link_"], [class*="centerButton_"]');
    if (!hit || !document.body) return;

    activeRippleCount++;
    const ripple = document.createElement("div");
    ripple.className = "vc-lg-ripple";
    ripple.style.setProperty("--lg-rx", `${Math.round(e.clientX)}px`);
    ripple.style.setProperty("--lg-ry", `${Math.round(e.clientY)}px`);
    let removed = false;
    const remove = () => {
        if (removed) return;
        removed = true;
        activeRippleCount = Math.max(0, activeRippleCount - 1);
        ripple.remove();
    };
    ripple.addEventListener("animationend", remove, { once: true });
    window.setTimeout(remove, 520);
    document.body.appendChild(ripple);
}

function detectGpuAdapterOnce() {
    if (gpuAdapterSummary) return;
    try {
        const c = document.createElement("canvas");
        c.width = 1;
        c.height = 1;
        const gl = c.getContext("webgl2") || c.getContext("webgl");
        if (!gl) {
            isSoftwareWebGl = true;
            gpuAdapterSummary = "WebGL Unavailable";
            return;
        }
        let renderer = "";
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        if (ext) {
            renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "");
        }
        if (!renderer) {
            renderer = String(gl.getParameter(gl.RENDERER) || "WebGL GPU");
        }
        // Clean verbose ANGLE wrapper text for display
        const clean = renderer.replace(/^ANGLE \([^,]+,\s*/i, "").replace(/,\s*OpenGL.*|\)\s*$/i, "").trim();
        gpuAdapterSummary = clean.slice(0, 48) || "Hardware WebGL2";
        isSoftwareWebGl = /swiftshader|llvmpipe|softpipe|microsoft basic render|software/i.test(renderer);
        const lose = gl.getExtension("WEBGL_lose_context");
        lose?.loseContext();
    } catch {
        gpuAdapterSummary = "WebGL Ready";
    }
}

function handlePointerUpForScene(e: MouseEvent) {
    focusLastGestureAt = Date.now();
    if (e.button !== 0) return;
    const elapsed = Date.now() - pointerDownAtMs;
    if (elapsed < 16) {
        const cx = e.clientX;
        const cy = e.clientY;
        delayedPointerUpTimer = window.setTimeout(() => {
            delayedPointerUpTimer = null;
            handlePointerMoveForScene({ clientX: cx, clientY: cy, buttons: 0 } as MouseEvent, 0);
        }, 20);
        return;
    }
    handlePointerMoveForScene(e, 0);
}

function handleWheelForScene(e: WheelEvent) {
    if (!isPluginRunning) return;
    noteUiScrollActivity();
    if (currentActiveKind !== "web" || cachedPaused) return;
    if (activeWeOverride?.isWebWallGl) {
        postToWebFrame({
            type: "vw:wheel",
            dx: e.deltaX,
            dy: e.deltaY,
            mode: e.deltaMode,
            mods: 0
        });
    } else {
        postToWebFrame({
            __we: 1,
            op: "wheel",
            x: e.clientX,
            y: e.clientY,
            dx: e.deltaX,
            dy: e.deltaY,
            mode: e.deltaMode,
            mods: 0
        });
    }
}

function handleFocusInForHandback(e: FocusEvent) {
    const el = e.target as HTMLElement | null;
    if (!el || el === document.body || el === document.documentElement) return;
    if (el.id === WEB_ID) return;
    focusLastHostEl = el;
    focusLastUseAt = Date.now();
}

function handleKeyUseForHandback(e: KeyboardEvent) {
    focusLastGestureAt = Date.now();
    const el = focusLastHostEl;
    if (!el || !(e.target instanceof Node)) return;
    if (e.target === el || el.contains(e.target)) {
        focusLastUseAt = Date.now();
    }
}

function handleFocusOutForHandback(e: FocusEvent) {
    if (!isPluginRunning || currentActiveKind !== "web") return;
    const prev = e.target as HTMLElement | null;
    if (!prev || prev !== focusLastHostEl) return;

    if (focusHandbackTimer !== null) {
        window.clearTimeout(focusHandbackTimer);
    }
    focusHandbackTimer = window.setTimeout(() => {
        focusHandbackTimer = null;
        if (!isPluginRunning) return;
        const active = document.activeElement;
        if (!active || active.id !== WEB_ID) return;
        const now = Date.now();
        if (now - focusLastGestureAt < 1000) return;
        if (!focusLastHostEl?.isConnected || now - focusLastUseAt > 120_000) return;
        if (now - focusLastHandbackAt < 300) return;
        focusLastHandbackAt = now;
        try {
            focusLastHostEl.focus({ preventScroll: true });
        } catch {
            // ignore focus restoration failure
        }
    }, 0);
}

function handlePointerLeaveForScene() {
    if (Number(settings.store.parallaxDepth) > 0) {
        kickParallaxLoop(0, 0);
    }
    if (!isPluginRunning || currentActiveKind !== "web") return;
    if (activeWeOverride?.isWebWallGl) {
        postToWebFrame({ type: "vw:pointer-leave" });
    } else {
        postToWebFrame({ __we: 1, op: "pointerLeave" });
    }
}

function dispatchMediaControlAction(action: string) {
    if (action === "play" || action === "pause" || action === "playPause") {
        try {
            const sp = SpotifyStore as any;
            if (sp?.getTrack?.()) {
                const wantPlay = action === "play" ? true : action === "pause" ? false : !sp.isPlaying;
                if (typeof sp.setPlaying === "function") {
                    sp.setPlaying(wantPlay);
                    return;
                }
            }
        } catch {
            // fallback to native hardware media key
        }
    } else if (action === "skipNext" || action === "skipPrevious") {
        try {
            const sp = SpotifyStore as any;
            if (sp?.getTrack?.()) {
                if (action === "skipNext" && typeof sp.next === "function") {
                    sp.next();
                    return;
                }
                if (action === "skipPrevious" && typeof sp.prev === "function") {
                    sp.prev();
                    return;
                }
            }
        } catch {
            // fallback to native hardware media key
        }
    }
    void Native?.sendWallpaperEngineMediaControl?.(action);
}

function handleWebFrameMessage(ev: MessageEvent) {
    if (!isPluginRunning || typeof ev.origin !== "string" || !ev.origin.startsWith("http://127.0.0.1:")) return;
    const data = ev.data;
    if (!data || typeof data !== "object") return;
    if (activeSceneLoadId && data.loadId !== activeSceneLoadId) return;

    if (data.type === "vw:media-control" && typeof data.action === "string") {
        dispatchMediaControlAction(data.action);
        return;
    }

    if (data.type === "vw:stats") {
        if (currentActiveKind !== "web" || !activeWeOverride?.isWebWallGl) return;
        const fps = Number.isFinite(Number(data.fps)) ? Math.max(0, Math.round(Number(data.fps))) : null;
        if (fps !== currentLiveFps) {
            currentLiveFps = fps;
            notifyUi();
        }
        return;
    }

    if (data.type === "vw:snapshot" && typeof data.dataUrl === "string") {
        const snapKey = getWallpaperSnapshotKey();
        if (snapKey && data.dataUrl && Native?.saveWallpaperSnapshot) {
            void Native.saveWallpaperSnapshot(snapKey, data.dataUrl);
        }
        if (Array.isArray(data.rgba64) && settings.store.dominantAccentFallback && Native?.analyzeRgbaDominantColor) {
            const colorKey = `${snapKey}:${currentActiveSource}`;
            if (analyzedColorKey !== colorKey) {
                analyzedColorKey = colorKey;
                void Native.analyzeRgbaDominantColor(data.rgba64, 64, 64).then(res => {
                    if (isPluginRunning && res?.ok && analyzedColorKey === colorKey) {
                        updateBackdropLuminanceHysteresis(res.luma, res.lightAngle);
                        if (res.vivid) {
                            extractedDominantColor = res.hex;
                            syncDynamicAccent();
                        }
                    }
                }).catch(() => undefined);
            }
        }
        return;
    }

    if (data.type !== "vw:scene-event") return;

    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (data.status === "ready") {
        if (currentActiveKind !== "web") return;
        contextLostRetries = 0;
        currentError = null;
        const w = Number(data.width) || 0;
        const h = Number(data.height) || 0;
        currentResolution = w > 0 && h > 0 ? `${w}x${h} WebGL` : "Live WebGL";
        retireInactiveStages("web");
        if (web) web.style.opacity = String(settings.store.videoOpacity);
        syncSceneFrameState();
        pushCurrentMediaSnapshot(true);
        updatePlaybackState();
        if (snapshotCaptureTimer !== null) window.clearTimeout(snapshotCaptureTimer);
        const snapSource = currentActiveSource;
        snapshotCaptureTimer = window.setTimeout(() => {
            snapshotCaptureTimer = null;
            if (isPluginRunning && currentActiveKind === "web" && currentActiveSource === snapSource && !cachedPaused) {
                postToWebFrame({ type: "vw:capture" });
            }
        }, 1200);
        return;
    }

    if (data.status === "context-lost" && activeWeOverride?.isWebWallGl && web && currentActiveSource && contextLostRetries < 2) {
        contextLostRetries++;
        const reloadUrl = currentActiveSource;
        window.setTimeout(() => {
            if (isPluginRunning && currentActiveKind === "web" && currentActiveSource === reloadUrl) {
                web.src = reloadUrl;
            }
        }, 300);
        return;
    }

    if (data.status === "error" && activeWeOverride?.isWebWallGl) {
        const folderKey = activeWeOverride.folderPath.toLowerCase();
        failedWebglFolders.add(folderKey);
        const item = activeSceneItemCache;
        if (item && item.folderPath.toLowerCase() === folderKey) {
            const fallback = resolveWeMediaSelection(item, true);
            if (fallback) {
                activeWeOverride = {
                    ...activeWeOverride,
                    mediaKind: fallback.kind,
                    isWebWallGl: false,
                    livingDrift: fallback.livingDrift
                };
                activeWeStreamUrl = fallback.url;
                void DataStore.set(WE_SYNC_KEY, activeWeOverride);
                apply();
                showToast({
                    text: `WebGL fallback for "${item.title}": switched to ${fallback.modeTag}`,
                    variant: "default"
                });
                return;
            }
        }
        currentStatus = "error";
        currentDetail = "WebGL Error";
        currentError = typeof data.detail === "string" ? data.detail : "WebGL scene failed to load";
        notifyUi();
    }
}

function handleWindowResize() {
    cachedVw = window.innerWidth || 1;
    cachedVh = window.innerHeight || 1;
    if (currentActiveKind === "image") {
        const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
        if (img) syncContainLayout(img, img.naturalWidth, img.naturalHeight);
        return;
    }
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    if (video) syncContainLayout(video, video.videoWidth, video.videoHeight);
}

function updatePlaybackState() {
    const video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    const img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    const web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!video || !img || !web) return;

    video.playbackRate = settings.store.playbackRate;

    if (currentError) {
        cachedPaused = true;
        currentStatus = "error";
        currentDetail = "Load failed";
        syncRootAttributes(true);
        syncAmbientLoop(true);
        syncVideoFpsSampler(true);
        notifyUi();
        return;
    }

    const { paused, reason } = shouldPause();
    cachedPaused = paused;
    syncSceneAudioFallback(paused);

    if (currentActiveKind === "web") {
        if (!video.paused) video.pause();
        const isWebGl = Boolean(activeWeOverride?.isWebWallGl);
        syncSceneFrameState(paused);
        currentStatus = paused ? "paused" : "playing";
        currentDetail = paused ? reason : isWebGl ? "WE Live WebGL" : "WE Web Live";
        syncRootAttributes(paused);
        syncAmbientLoop(true);
        syncVideoFpsSampler(true);
        notifyUi();
        return;
    }

    if (currentActiveKind === "image") {
        if (!video.paused) video.pause();
        const ready = img.complete && img.naturalWidth > 0;
        const useDrift = Boolean(isLivingDriftActive && settings.store.weSceneMode !== "static" && !paused);
        img.classList.toggle("vw-living-drift", useDrift);
        currentStatus = ready ? (paused ? "paused" : "playing") : "loading";
        currentDetail = paused
            ? reason
            : isLivingDriftActive
                ? "Living Scene"
                : activeWeOverride?.hasAnimatedPreview
                    ? "WE GIF Loop"
                    : "Playing";
        syncRootAttributes(paused);
        syncAmbientLoop(paused);
        syncVideoFpsSampler(true);
        notifyUi();
        return;
    }

    img.classList.remove("vw-living-drift");
    const targetVol = paused ? 0 : getEffectiveVolume();
    try {
        video.volume = targetVol;
        video.muted = targetVol <= 0;
    } catch {
        video.muted = true;
    }
    if (paused) {
        if (!video.paused) video.pause();
        currentStatus = "paused";
        currentDetail = reason;
    } else {
        if (video.paused && currentActiveSource) {
            void video.play().catch(() => {});
        }
        currentStatus = video.readyState >= 2 ? "playing" : "loading";
        currentDetail = video.readyState >= 2 ? (activeWeOverride ? "WE Video" : "Playing") : "Buffering...";
    }
    syncRootAttributes(paused);
    syncAmbientLoop(paused);
    syncVideoFpsSampler(paused);
    notifyUi();
}

function ensureDomElements(): { backdrop: HTMLCanvasElement; video: HTMLVideoElement; img: HTMLImageElement; web: HTMLIFrameElement; scrim: HTMLDivElement; } {
    if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = [
            "#app-mount { position: relative; z-index: 1; }",
            "html[data-vw-active='true'] body { background: #070910 !important; background-image: none !important; }",
            "html.theme-light[data-vw-active='true'] body { background: #dde5f2 !important; background-image: none !important; }",
            "html[data-vw-active='true'][data-vw-standalone='true'] {",
            "  --background-base-lowest: transparent !important;",
            "  --background-base-lower: rgba(14, 17, 26, 0.42) !important;",
            "  --background-base-low: rgba(18, 22, 34, 0.48) !important;",
            "  --bg-overlay-app-frame: transparent !important;",
            "  --bg-base-tertiary: transparent !important;",
            "  --bg-base-secondary: rgba(14, 17, 26, 0.44) !important;",
            "  --bg-base-primary: rgba(14, 17, 26, 0.48) !important;",
            "  --chat-background-default: transparent !important;",
            "}",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] {",
            "  --background-base-lowest: transparent !important;",
            "  --background-base-lower: rgba(242, 246, 255, 0.56) !important;",
            "  --background-base-low: rgba(246, 249, 255, 0.64) !important;",
            "  --bg-overlay-app-frame: transparent !important;",
            "  --bg-base-tertiary: transparent !important;",
            "  --bg-base-secondary: rgba(242, 246, 255, 0.54) !important;",
            "  --bg-base-primary: rgba(246, 249, 255, 0.60) !important;",
            "  --chat-background-default: transparent !important;",
            "}",
            "html[data-vw-active='true'][data-vw-standalone='true'] #app-mount,",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='appMount_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='app_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='bg_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='layers_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='layer_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='baseLayer_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='appAsidePanelWrapper_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='notAppAsidePanel_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [data-fullscreen],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [data-fullscreen] > [class*='content_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='page_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='page_'] > div,",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebar_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='channelArea_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='chat_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='container_'][class*='themed_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='tabBody_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='scroller_'] {",
            "  background: transparent !important;",
            "  background-color: transparent !important;",
            "}",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='guilds_'] {",
            "  background: rgba(11, 14, 22, 0.42) !important;",
            "  backdrop-filter: blur(calc(10px * var(--lg-blur-scale, 1))) saturate(1.55) !important;",
            "  border-right: 1px solid rgba(255, 255, 255, 0.09) !important;",
            "}",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='guilds_'] {",
            "  background: rgba(244, 247, 255, 0.56) !important;",
            "  border-right: 1px solid rgba(15, 25, 45, 0.1) !important;",
            "}",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebarList_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='privateChannels_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='chatContent_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='peopleColumn_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='nowPlayingColumn_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='membersWrap_'] {",
            "  background: rgba(14, 18, 28, 0.42) !important;",
            "  backdrop-filter: blur(calc(12px * var(--lg-blur-scale, 1))) saturate(1.65) !important;",
            "  border: 1px solid rgba(255, 255, 255, 0.11) !important;",
            "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16) !important;",
            "}",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebarList_'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='privateChannels_'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='chatContent_'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='peopleColumn_'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='nowPlayingColumn_'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='membersWrap_'] {",
            "  background: rgba(244, 248, 255, 0.56) !important;",
            "  border: 1px solid rgba(15, 25, 45, 0.11) !important;",
            "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.72) !important;",
            "}",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebarList_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='privateChannels_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='chatContent_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='membersWrap_'] {",
            "  border-radius: 16px !important;",
            "  overflow: hidden;",
            "}",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='panels_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='channelTextArea_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [role='menu'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [data-mana-component$='modal'] {",
            "  background: rgba(16, 20, 32, 0.58) !important;",
            "  backdrop-filter: blur(calc(14px * var(--lg-blur-scale, 1))) saturate(1.72) !important;",
            "  border: 1px solid rgba(255, 255, 255, 0.14) !important;",
            "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 10px 28px rgba(0, 0, 0, 0.34) !important;",
            "}",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='panels_'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='channelTextArea_'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [role='menu'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [data-mana-component$='modal'] {",
            "  background: rgba(248, 250, 255, 0.72) !important;",
            "  border: 1px solid rgba(15, 25, 45, 0.12) !important;",
            "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.85), 0 10px 24px rgba(15, 25, 45, 0.14) !important;",
            "}",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='base_'] > [class*='bar_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] [class*='titleBar_'],",
            "html[data-vw-active='true'][data-vw-standalone='true'] section[class*='title_'] {",
            "  background: rgba(12, 15, 24, 0.36) !important;",
            "  backdrop-filter: blur(calc(10px * var(--lg-blur-scale, 1))) saturate(1.5) !important;",
            "}",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='base_'] > [class*='bar_'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='titleBar_'],",
            "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] section[class*='title_'] {",
            "  background: rgba(244, 247, 255, 0.52) !important;",
            "}",
            "@keyframes vw-living-drift {",
            "  0%, 100% { transform: scale(1.035) translate3d(0, 0, 0); }",
            "  33% { transform: scale(1.065) translate3d(-1.1%, -0.7%, 0); }",
            "  66% { transform: scale(1.055) translate3d(1.1%, 0.6%, 0); }",
            "}",
            "#equicord-video-wallpaper-image.vw-living-drift { animation: vw-living-drift 22s ease-in-out infinite; }",
            "html[data-vw-paused='true'] #equicord-video-wallpaper-image.vw-living-drift,",
            "html:not(.app-focused) #equicord-video-wallpaper-image.vw-living-drift { animation-play-state: paused !important; }"
        ].join("\n");
        document.head.appendChild(style);
    }

    let backdrop = document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null;
    if (!backdrop) {
        backdrop = document.createElement("canvas");
        backdrop.id = BACKDROP_ID;
        backdrop.width = 48;
        backdrop.height = 27;
        backdrop.setAttribute("aria-hidden", "true");
        Object.assign(backdrop.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            zIndex: "0",
            pointerEvents: "none",
            display: "none",
            opacity: "0",
            contain: "strict",
            willChange: "opacity",
            filter: "none",
            transform: "scale(1.16)",
            transition: "opacity 450ms ease"
        });
        document.body.appendChild(backdrop);
    }

    let img = document.getElementById(IMAGE_ID) as HTMLImageElement | null;
    if (!img) {
        img = document.createElement("img");
        img.id = IMAGE_ID;
        img.setAttribute("aria-hidden", "true");
        img.alt = "";
        Object.assign(img.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            zIndex: "0",
            pointerEvents: "none",
            contain: "strict",
            willChange: "opacity",
            opacity: "0"
        });

        img.addEventListener("load", () => {
            if (currentActiveKind !== "image") return;
            currentError = null;
            if (img!.naturalWidth && img!.naturalHeight) {
                currentResolution = `${img!.naturalWidth}x${img!.naturalHeight}`;
            }
            const revealImg = () => {
                if (!isPluginRunning || currentActiveKind !== "image") return;
                retireInactiveStages("image");
                syncContainLayout(img!, img!.naturalWidth, img!.naturalHeight);
                img!.style.opacity = String(settings.store.videoOpacity);
                updatePlaybackState();
                if (settings.store.dominantAccentFallback) {
                    const snapKey = getWallpaperSnapshotKey();
                    void analyzeAndCacheMediaFrame(img!, `${snapKey}:${currentActiveSource}`, snapKey);
                }
            };
            if (typeof img!.decode === "function") {
                void img!.decode().then(revealImg).catch(revealImg);
            } else {
                revealImg();
            }
        });
        img.addEventListener("error", () => {
            if (currentActiveKind !== "image" || !currentActiveSource) return;
            img!.style.opacity = "0";
            currentResolution = null;
            currentError = "Wallpaper Engine preview image failed to load.";
            updatePlaybackState();
        });

        document.body.appendChild(img);
    }

    let video = document.getElementById(VIDEO_ID) as HTMLVideoElement | null;
    if (!video) {
        video = document.createElement("video");
        video.id = VIDEO_ID;
        video.setAttribute("aria-hidden", "true");
        video.muted = true;
        video.loop = true;
        video.autoplay = true;
        video.playsInline = true;
        video.disablePictureInPicture = true;
        video.disableRemotePlayback = true;
        video.preload = "auto";
        Object.assign(video.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            zIndex: "0",
            pointerEvents: "none",
            contain: "strict",
            willChange: "opacity",
            opacity: "0"
        });

        video.addEventListener("loadedmetadata", () => {
            if (currentActiveKind !== "video") return;
            if (video!.videoWidth && video!.videoHeight) {
                currentResolution = `${video!.videoWidth}x${video!.videoHeight}`;
                syncContainLayout(video!, video!.videoWidth, video!.videoHeight);
                notifyUi();
            }
        });
        const revealVideoStage = () => {
            if (!isPluginRunning || currentActiveKind !== "video") return;
            currentError = null;
            retireInactiveStages("video");
            syncContainLayout(video!, video!.videoWidth, video!.videoHeight);
            video!.style.opacity = String(settings.store.videoOpacity);
            updatePlaybackState();
            const snapKey = getWallpaperSnapshotKey();
            void analyzeAndCacheMediaFrame(video!, `${snapKey}:${currentActiveSource}`, snapKey);
        };
        video.addEventListener("loadeddata", () => {
            if (currentActiveKind !== "video") return;
            const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; }).requestVideoFrameCallback;
            if (typeof rvfc === "function") {
                rvfc.call(video, revealVideoStage);
            } else {
                window.requestAnimationFrame(revealVideoStage);
            }
        });
        video.addEventListener("canplay", () => {
            if (currentActiveKind !== "video" || video!.style.opacity !== "0") return;
            revealVideoStage();
        });
        video.addEventListener("playing", () => {
            if (currentActiveKind !== "video") return;
            currentError = null;
            currentStatus = "playing";
            currentDetail = activeWeOverride ? "WE Synced" : "Playing";
            syncRootAttributes(false);
            notifyUi();
        });
        video.addEventListener("error", () => {
            if (currentActiveKind !== "video") return;
            const src = currentActiveSource;
            if (!src) return;
            video!.style.opacity = "0";
            currentResolution = null;
            currentStatus = "error";
            currentDetail = "Load failed";
            currentError = src.startsWith("blob:")
                ? "Local video could not be decoded. Try an H.264 MP4 or VP9 WebM file."
                : "Video failed to load (blocked by CSP, expired URL, or unsupported format). Check Host Permissions or choose a local file.";
            syncRootAttributes(true);
            notifyUi();
        });

        document.body.appendChild(video);
    }

    let web = document.getElementById(WEB_ID) as HTMLIFrameElement | null;
    if (!web) {
        web = document.createElement("iframe");
        web.id = WEB_ID;
        web.setAttribute("aria-hidden", "true");
        web.setAttribute("sandbox", "allow-scripts allow-same-origin");
        Object.assign(web.style, {
            position: "fixed",
            inset: "0",
            width: "100%",
            height: "100%",
            border: "0",
            zIndex: "0",
            pointerEvents: "none",
            contain: "strict",
            willChange: "opacity",
            opacity: "0",
            transition: "opacity 450ms ease"
        });
        web.addEventListener("load", () => {
            if (currentActiveKind !== "web") return;
            if (activeWeOverride?.isWebWallGl) {
                syncSceneFrameState();
                return;
            }
            currentError = null;
            currentResolution = "Live HTML/WebGL";
            retireInactiveStages("web");
            web!.style.opacity = String(settings.store.videoOpacity);
            updatePlaybackState();
        });
        document.body.appendChild(web);
    }

    let scrim = document.getElementById(SCRIM_ID) as HTMLDivElement | null;
    if (!scrim) {
        scrim = document.createElement("div");
        scrim.id = SCRIM_ID;
        scrim.setAttribute("aria-hidden", "true");
        Object.assign(scrim.style, {
            position: "fixed",
            inset: "0",
            zIndex: "0",
            pointerEvents: "none",
            contain: "strict",
            transition: "background 250ms ease"
        });
        document.body.appendChild(scrim);
    }

    return { backdrop, video, img, web, scrim };
}

function setStyleProp(el: HTMLElement, prop: "filter" | "transform" | "transition" | "objectPosition" | "background", value: string) {
    if (el.style[prop] !== value) el.style[prop] = value;
}

function apply() {
    if (!isPluginRunning || !document.body) return;

    syncGlassMaterialVars();
    const { backdrop, video, img, web, scrim } = ensureDomElements();
    const target = resolveTargetMedia();
    const filterCss = buildFilterCss();
    const transformCss = buildTransformCss();
    const transitionCss = settings.store.fadeTransition
        ? "opacity 450ms ease, filter 180ms ease, transform 180ms ease"
        : "none";

    isLivingDriftActive = Boolean(target.livingDrift);

    setStyleProp(backdrop, "filter", "none");
    setStyleProp(backdrop, "transform", settings.store.mirror ? "scaleX(-1) scale(1.16)" : "scale(1.16)");

    setStyleProp(video, "objectPosition", settings.store.objectPosition);
    setStyleProp(video, "filter", filterCss);
    setStyleProp(video, "transform", transformCss);
    setStyleProp(video, "transition", transitionCss);
    if (video.playbackRate !== settings.store.playbackRate) {
        video.playbackRate = settings.store.playbackRate;
    }

    setStyleProp(img, "objectPosition", settings.store.objectPosition);
    setStyleProp(img, "filter", filterCss);
    setStyleProp(img, "transform", isLivingDriftActive ? "none" : transformCss);
    setStyleProp(img, "transition", transitionCss);

    setStyleProp(web, "filter", filterCss);
    setStyleProp(web, "transform", transformCss);
    setStyleProp(web, "transition", transitionCss);

    setStyleProp(scrim, "background", buildScrimStyle());

    if (target.kind === "web") {
        currentActiveKind = "web";
        isContainGapVisible = false;
        if (web.style.display !== "block") web.style.display = "block";

        if (target.url !== currentActiveSource) {
            currentActiveSource = target.url;
            currentError = null;
            currentLiveFps = null;
            contextLostRetries = 0;
            const isWebGl = Boolean(activeWeOverride?.isWebWallGl);
            currentResolution = isWebGl ? null : "Live HTML/WebGL";
            web.style.opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
            if (!settings.store.fadeTransition) retireInactiveStages("web");
            void paintCachedSnapshotBackdrop(getWallpaperSnapshotKey(), target.url);
            currentStatus = "loading";
            currentDetail = isWebGl ? "Loading WebGL Scene..." : "Loading WE Web...";
            web.src = target.url;
        } else {
            retireInactiveStages("web");
            web.style.opacity = String(settings.store.videoOpacity);
            syncSceneFrameState();
        }
        updatePlaybackState();
        return;
    }

    if (target.kind === "image") {
        currentActiveKind = "image";
        if (img.style.display !== "block") img.style.display = "block";
        syncContainLayout(img, img.naturalWidth, img.naturalHeight);
        if (target.url !== currentActiveSource) {
            currentActiveSource = target.url;
            currentError = null;
            currentResolution = null;
            currentLiveFps = null;
            img.style.opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
            if (!settings.store.fadeTransition) retireInactiveStages("image");
            currentStatus = "loading";
            currentDetail = "Loading...";
            img.src = target.url;
        } else if (img.complete && img.naturalWidth > 0 && !currentError) {
            retireInactiveStages("image");
            img.style.opacity = String(settings.store.videoOpacity);
        }
        updatePlaybackState();
        return;
    }

    currentActiveKind = "video";
    if (!target.url) {
        if (video.style.display !== "none") video.style.display = "none";
    } else if (video.style.display !== "block") {
        video.style.display = "block";
    }
    syncContainLayout(video, video.videoWidth, video.videoHeight);

    if (target.url !== currentActiveSource) {
        currentActiveSource = target.url;
        currentError = null;
        currentResolution = null;
        currentLiveFps = null;

        if (!target.url) {
            video.removeAttribute("src");
            video.load();
            retireInactiveStages("video");
            video.style.opacity = "0";
            currentStatus = "paused";
            currentDetail = "No video source";
            syncRootAttributes(true);
            syncAmbientLoop(true);
            syncVideoFpsSampler(true);
            notifyUi();
            return;
        }

        video.style.opacity = settings.store.fadeTransition ? "0" : String(settings.store.videoOpacity);
        if (!settings.store.fadeTransition) retireInactiveStages("video");
        currentStatus = "loading";
        currentDetail = "Loading...";
        video.src = target.url;
        video.load();
    } else if (video.readyState >= 2 && !currentError) {
        retireInactiveStages("video");
        video.style.opacity = String(settings.store.videoOpacity);
    }

    updatePlaybackState();
}

async function clearWeOverride(silent = true) {
    activeWeOverride = null;
    activeWeStreamUrl = "";
    activeSceneItemCache = null;
    activeSceneLoadId = "";
    activeSlideIndex = 0;
    extractedDominantColor = null;
    analyzedColorKey = "";
    activeLightAngle = 135;
    syncGlassMaterialVars();
    syncSlideTimer();
    syncDynamicAccent();
    await DataStore.del(WE_SYNC_KEY);
    if (!silent) {
        apply();
        showToast({ text: "Cleared Wallpaper Engine sync override", variant: "default" });
    }
    notifyUi();
}

function buildSceneLiveFrameUrl(item: WallpaperEngineItem): string {
    if (!item.sceneLiveUrl) return "";
    const fit = getWebWallGlFit(item.sceneResolution);
    const paused = shouldPause().paused ? "1" : "0";
    const opts = getWebWallGlOptions();
    const timeoutMs = Math.max(20000, Math.min(60000, 20000 + Math.round(((item.fileSize || 0) / (1024 * 1024)) * 120)));
    const loadId = item.id || item.folderPath.toLowerCase();
    const vol = shouldPause().paused ? 0 : getEffectiveVolume();
    let url = `${item.sceneLiveUrl.replace(/&audioUrl=[^&]*/g, "")}&fit=${fit}&fps=${opts.fps}&renderDpr=${opts.renderDpr}&videoTexScale=${opts.videoTexScale}&volume=${vol}`
        + `&aa=${opts.quality.antiAliasing}&particles=${opts.quality.particles}&post=${opts.quality.postProcessing}`
        + `&timeoutMs=${timeoutMs}&paused=${paused}&loadId=${encodeURIComponent(loadId)}`;
    if (currentAudioUrl) {
        url += `&audioUrl=${encodeURIComponent(currentAudioUrl)}`;
    }
    const folderKey = item.folderPath.toLowerCase();
    const mergedProps = {
        ...(item.importedSettings?.rawProperties || {}),
        ...(wePropOverrides[folderKey] || {})
    };
    if (Object.keys(mergedProps).length > 0) {
        const serialized = JSON.stringify(mergedProps);
        if (serialized.length <= 1600) {
            url += `&props=${encodeURIComponent(serialized)}`;
        }
    }
    return url;
}

function resolveWeMediaSelection(
    item: WallpaperEngineItem,
    skipWebgl = false
): { url: string; kind: StageKind; livingDrift: boolean; isWebWallGl?: boolean; modeTag: string; } | null {
    const sceneMode = (settings.store.weSceneMode || "webgl") as "webgl" | "living" | "animated" | "static";
    const folderKey = item.folderPath.toLowerCase();

    if (item.weType === "web" && item.webUrl) {
        return { url: item.webUrl, kind: "web", livingDrift: false, isWebWallGl: false, modeTag: "Live HTML/WebGL" };
    }

    if (item.weType === "video" && item.streamUrl) {
        return { url: item.streamUrl, kind: "video", livingDrift: false, isWebWallGl: false, modeTag: "HD Video" };
    }

    if (item.weType === "scene") {
        if (!skipWebgl && sceneMode === "webgl" && item.sceneLiveUrl && !failedWebglFolders.has(folderKey)) {
            return {
                url: buildSceneLiveFrameUrl(item),
                kind: "web",
                livingDrift: false,
                isWebWallGl: true,
                modeTag: "Live WebGL"
            };
        }

        if (item.hasEmbeddedMp4 && item.sceneFullUrl) {
            return {
                url: item.sceneFullUrl,
                kind: "video",
                livingDrift: false,
                isWebWallGl: false,
                modeTag: `Scene MP4 ${item.sceneResolution || ""}`.trim()
            };
        }

        if (sceneMode === "animated" && item.hasAnimatedPreview && item.previewUrl) {
            return { url: item.previewUrl, kind: "image", livingDrift: false, isWebWallGl: false, modeTag: "Animated GIF Preview" };
        }

        const fullUrl = item.sceneFullUrl || item.streamUrl || item.previewUrl;
        if (fullUrl) {
            const useDrift = sceneMode !== "static";
            return {
                url: fullUrl,
                kind: "image",
                livingDrift: useDrift,
                isWebWallGl: false,
                modeTag: useDrift
                    ? `Scene ${item.sceneResolution || "Artwork"} + Living Motion`
                    : `Scene ${item.sceneResolution || "Artwork"}`
            };
        }
    }

    if (item.mediaKind !== "unsupported" && item.streamUrl) {
        return {
            url: item.streamUrl,
            kind: item.mediaKind,
            livingDrift: item.mediaKind === "image" && !item.hasAnimatedPreview && sceneMode === "living",
            isWebWallGl: false,
            modeTag: item.hasAnimatedPreview ? "Animated GIF" : `${item.weType.toUpperCase()} Preview`
        };
    }

    return null;
}

async function applyWallpaperEngineItem(item: WallpaperEngineItem, silent = false) {
    const chosen = resolveWeMediaSelection(item);
    if (!chosen) {
        if (!silent) {
            showToast({ text: `Wallpaper "${item.title}" has no supported video or preview asset`, variant: "critical" });
        }
        return false;
    }

    activeSceneItemCache = item;
    activeSceneLoadId = chosen.isWebWallGl ? (item.id || item.folderPath.toLowerCase()) : "";

    const sameSelection = activeWeOverride
        && activeWeOverride.folderPath.toLowerCase() === item.folderPath.toLowerCase()
        && activeWeStreamUrl === chosen.url
        && activeWeOverride.mediaKind === chosen.kind
        && Boolean(activeWeOverride.isWebWallGl) === Boolean(chosen.isWebWallGl)
        && Boolean(activeWeOverride.livingDrift) === Boolean(chosen.livingDrift);
    if (sameSelection) return true;

    const override: StoredWeOverride = {
        itemId: item.id,
        title: item.title,
        weType: item.weType,
        mediaKind: chosen.kind,
        mediaPath: item.mediaPath,
        folderPath: item.folderPath,
        fileSize: item.fileSize,
        previewUrl: item.previewUrl || item.sceneFullUrl || undefined,
        isWebWallGl: Boolean(chosen.isWebWallGl),
        livingDrift: chosen.livingDrift,
        hasAnimatedPreview: item.hasAnimatedPreview,
        hasEmbeddedMp4: item.hasEmbeddedMp4,
        sceneAudioUrl: item.sceneAudioUrl,
        sceneResolution: item.sceneResolution,
        slideUrls: item.slideUrls,
        slideIntervalMs: item.slideIntervalMs,
        importedSettings: item.importedSettings
    };

    await DataStore.set(WE_SYNC_KEY, override);
    activeWeOverride = override;
    activeWeStreamUrl = chosen.url;
    activePresetId = null;
    activeSlideIndex = 0;
    extractedDominantColor = null;
    analyzedColorKey = "";

    syncSlideTimer();
    syncDynamicAccent();
    apply();
    notifyUi();

    if (!silent) {
        showToast({ text: `Synced WE: ${item.title} (${chosen.modeTag})`, variant: "success" });
    }
    return true;
}

async function reapplyCurrentWeWallpaper(silent = true): Promise<boolean> {
    if (!activeWeOverride) return false;
    const folderKey = activeWeOverride.folderPath.toLowerCase();
    if (activeSceneItemCache && activeSceneItemCache.folderPath.toLowerCase() === folderKey) {
        return await applyWallpaperEngineItem(activeSceneItemCache, silent);
    }
    if (!Native?.resolveWallpaperEngineMediaUrl) return false;
    const resolved = await Native.resolveWallpaperEngineMediaUrl(
        activeWeOverride.folderPath || activeWeOverride.mediaPath,
        settings.store.weCustomPath,
        settings.store.weMonitor
    );
    if (resolved.item) {
        return await applyWallpaperEngineItem(resolved.item, silent);
    }
    return false;
}

async function syncFromWallpaperEngine(opts?: { silent?: boolean; forceRefresh?: boolean; }) {
    const silent = opts?.silent ?? false;
    if (!Native?.getActiveWallpaperEngine) {
        if (!silent) {
            showToast({ text: "Native bridge unavailable (requires Equicord Desktop rebuild)", variant: "critical" });
        }
        return false;
    }

    try {
        const res = await Native.getActiveWallpaperEngine(
            settings.store.weCustomPath,
            settings.store.weMonitor,
            opts?.forceRefresh ? 0 : weLastMtime
        );

        if (!res.ok) {
            weStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "", error: res.error };
            notifyUi();
            if (!silent && res.error) showToast({ text: res.error, variant: "critical" });
            return false;
        }

        if (!res.found) {
            weStatusInfo = {
                found: false,
                monitor: "",
                monitors: [],
                activeTitle: "",
                activeType: "",
                error: res.error || "Wallpaper Engine not detected"
            };
            notifyUi();
            if (!silent) showToast({ text: weStatusInfo.error!, variant: "critical" });
            return false;
        }

        if (typeof res.mtimeMs === "number") weLastMtime = res.mtimeMs;
        if (res.unchanged) return true;

        const item = res.item;
        weStatusInfo = {
            found: true,
            monitor: res.selectedMonitor || res.monitors?.[0] || "Monitor0",
            monitors: res.monitors || [],
            activeTitle: item?.title || "No active wallpaper",
            activeType: item?.weType || "unknown"
        };

        if (!item) {
            notifyUi();
            if (!silent) showToast({ text: "No active wallpaper found in Wallpaper Engine config", variant: "critical" });
            return false;
        }

        if ((item.weType === "scene" || item.weType === "web") && !settings.store.weAllowScenePreview) {
            notifyUi();
            if (!silent) {
                showToast({
                    text: `"${item.title}" is a ${item.weType} wallpaper. Enable Scene/Web syncing or pick a WE Video wallpaper.`,
                    variant: "default"
                });
            }
            return false;
        }

        if (activeWeOverride?.folderPath?.toLowerCase() === item.folderPath.toLowerCase() && activeWeStreamUrl) {
            activeSceneItemCache = item;
            const chosen = resolveWeMediaSelection(item);
            const propsChanged = JSON.stringify(activeWeOverride.importedSettings || {}) !== JSON.stringify(item.importedSettings || {});
            const stripTransientParams = (u: string) => u.replace(/&(fit|paused|props|fps|renderDpr|videoTexScale|aa|particles|post|timeoutMs|audioUrl)=[^&]*/g, "");
            const sourceChanged = chosen
                ? (chosen.kind !== activeWeOverride.mediaKind
                    || Boolean(chosen.isWebWallGl) !== Boolean(activeWeOverride.isWebWallGl)
                    || Boolean(chosen.livingDrift) !== Boolean(activeWeOverride.livingDrift)
                    || stripTransientParams(chosen.url) !== stripTransientParams(activeWeStreamUrl))
                : false;

            if (chosen && (sourceChanged || propsChanged)) {
                activeSceneLoadId = chosen.isWebWallGl ? (item.id || item.folderPath.toLowerCase()) : "";
                activeWeOverride = {
                    ...activeWeOverride,
                    mediaKind: chosen.kind,
                    previewUrl: item.previewUrl || item.sceneFullUrl || activeWeOverride.previewUrl,
                    isWebWallGl: Boolean(chosen.isWebWallGl),
                    livingDrift: chosen.livingDrift,
                    hasAnimatedPreview: item.hasAnimatedPreview,
                    hasEmbeddedMp4: item.hasEmbeddedMp4,
                    importedSettings: item.importedSettings
                };
                if (sourceChanged) {
                    activeWeStreamUrl = chosen.url;
                }
                await DataStore.set(WE_SYNC_KEY, activeWeOverride);
                if (propsChanged) {
                    syncDynamicAccent();
                }
                apply();
                syncSceneFrameState();
                notifyUi();
                if (!silent) showToast({ text: `Updated WE wallpaper: ${item.title}`, variant: "success" });
                return true;
            }
            notifyUi();
            if (!silent) showToast({ text: `Already synced: ${item.title}`, variant: "default" });
            return true;
        }

        return await applyWallpaperEngineItem(item, silent);
    } catch (err) {
        weStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "", error: String(err) };
        notifyUi();
        if (!silent) showToast({ text: `Wallpaper Engine sync error: ${String(err)}`, variant: "critical" });
        return false;
    }
}

function handleVisibilityOrFocusSync() {
    updatePlaybackState();
    if (isPluginRunning && settings.store.weAutoSync && document.visibilityState === "visible") {
        void syncFromWallpaperEngine({ silent: true });
    }
}

function syncWeAutoWatcher() {
    if (weWatchTimer !== null) {
        window.clearInterval(weWatchTimer);
        weWatchTimer = null;
    }

    if (isPluginRunning && settings.store.weAutoSync && Native?.getActiveWallpaperEngine) {
        weWatchTimer = window.setInterval(() => {
            if (!isPluginRunning || !settings.store.weAutoSync || document.visibilityState === "hidden") return;
            void syncFromWallpaperEngine({ silent: true });
        }, 2500);
    }
}

async function rotateNextWeWallpaper(silent = false): Promise<boolean> {
    if (!isPluginRunning || weRotationInFlight) return false;
    weRotationInFlight = true;
    try {
        if (weLibraryCache.length === 0 && Native?.listWallpaperEngineLibrary) {
            const res = await Native.listWallpaperEngineLibrary(settings.store.weCustomPath, settings.store.weMonitor);
            if (res.ok && res.found && Array.isArray(res.items)) {
                weLibraryCache = res.items;
            }
        }
        const candidates = weLibraryCache.filter(it => it.mediaKind !== "unsupported");
        if (candidates.length === 0) {
            if (!silent) showToast({ text: "No playable Wallpaper Engine wallpapers found to rotate", variant: "default" });
            return false;
        }
        const currentFolder = activeWeOverride?.folderPath?.toLowerCase() || "";
        const pool = candidates.length > 1
            ? candidates.filter(it => it.folderPath.toLowerCase() !== currentFolder)
            : candidates;

        let next: WallpaperEngineItem;
        if (settings.store.weRotationShuffle !== false) {
            next = pool[Math.floor(Math.random() * pool.length)];
        } else {
            const curIdx = candidates.findIndex(it => it.folderPath.toLowerCase() === currentFolder);
            next = candidates[(curIdx + 1) % candidates.length];
        }
        return await applyWallpaperEngineItem(next, silent);
    } finally {
        weRotationInFlight = false;
    }
}

function syncWeRotationTimer() {
    if (weRotationTimer !== null) {
        window.clearInterval(weRotationTimer);
        weRotationTimer = null;
    }
    const mins = Number(settings.store.weRotationMinutes) || 0;
    if (!isPluginRunning || mins <= 0 || !Native?.listWallpaperEngineLibrary) return;
    weRotationTimer = window.setInterval(() => {
        if (!isPluginRunning || document.visibilityState === "hidden" || shouldPause().paused) return;
        void rotateNextWeWallpaper(true);
    }, mins * 60_000);
}

async function loadStoredData() {
    const gen = ++loadGeneration;
    try {
        const [stored, lib, weStored, propOverrides] = await Promise.all([
            DataStore.get<StoredLocalVideo>(LOCAL_VIDEO_KEY),
            DataStore.get<LibraryPreset[]>(LIBRARY_KEY),
            DataStore.get<StoredWeOverride>(WE_SYNC_KEY),
            DataStore.get<Record<string, Record<string, boolean | number | string>>>(WE_PROP_OVERRIDES_KEY)
        ]);
        if (!isPluginRunning || gen !== loadGeneration) return;

        if (localBlobUrl) {
            URL.revokeObjectURL(localBlobUrl);
            localBlobUrl = null;
        }

        if (stored?.blob instanceof Blob) {
            localBlobUrl = URL.createObjectURL(stored.blob);
            localMeta = { name: stored.name, size: stored.size };
        } else {
            localMeta = null;
        }

        libraryPresets = Array.isArray(lib) ? lib : [];
        wePropOverrides = propOverrides && typeof propOverrides === "object" ? propOverrides : {};

        if (weStored?.folderPath) {
            if (weStored.importedSettings?.schemeColor) {
                activeWeOverride = weStored;
                syncDynamicAccent();
            }
            if (document.body) ensureDomElements();
            void paintCachedSnapshotBackdrop(`we:${weStored.folderPath.toLowerCase()}`, "");
        }

        if ((weStored?.folderPath || weStored?.mediaPath) && Native?.resolveWallpaperEngineMediaUrl) {
            const resolved = await Native.resolveWallpaperEngineMediaUrl(
                weStored.folderPath || weStored.mediaPath,
                settings.store.weCustomPath,
                settings.store.weMonitor
            );
            if (!isPluginRunning || gen !== loadGeneration) return;
            if (resolved.item) {
                const chosen = resolveWeMediaSelection(resolved.item);
                if (chosen) {
                    activeSceneItemCache = resolved.item;
                    activeSceneLoadId = chosen.isWebWallGl ? (resolved.item.id || resolved.item.folderPath.toLowerCase()) : "";
                    activeWeOverride = {
                        itemId: resolved.item.id,
                        title: resolved.item.title,
                        weType: resolved.item.weType,
                        mediaKind: chosen.kind,
                        mediaPath: resolved.item.mediaPath,
                        folderPath: resolved.item.folderPath,
                        fileSize: resolved.item.fileSize,
                        previewUrl: resolved.item.previewUrl || resolved.item.sceneFullUrl || undefined,
                        isWebWallGl: Boolean(chosen.isWebWallGl),
                        livingDrift: chosen.livingDrift,
                        hasAnimatedPreview: resolved.item.hasAnimatedPreview,
                        hasEmbeddedMp4: resolved.item.hasEmbeddedMp4,
                        sceneAudioUrl: resolved.item.sceneAudioUrl,
                        sceneResolution: resolved.item.sceneResolution,
                        importedSettings: resolved.item.importedSettings
                    };
                    activeWeStreamUrl = chosen.url;
                }
            } else if (resolved.ok && resolved.streamUrl) {
                activeWeOverride = weStored;
                activeWeStreamUrl = resolved.streamUrl;
            }
        }
        syncSlideTimer();
        syncDynamicAccent();
    } catch {
        localMeta = null;
        libraryPresets = [];
        wePropOverrides = {};
    }

    apply();

    if (Native?.getActiveWallpaperEngine && isPluginRunning) {
        if (settings.store.weAutoSync) {
            void syncFromWallpaperEngine({ silent: true, forceRefresh: true });
        } else {
            void Native.getActiveWallpaperEngine(settings.store.weCustomPath, settings.store.weMonitor, 0).then(res => {
                if (!isPluginRunning) return;
                if (res.ok && res.found) {
                    weLastMtime = res.mtimeMs || 0;
                    weStatusInfo = {
                        found: true,
                        monitor: res.selectedMonitor || res.monitors?.[0] || "Monitor0",
                        monitors: res.monitors || [],
                        activeTitle: res.item?.title || "No active wallpaper",
                        activeType: res.item?.weType || "unknown"
                    };
                } else {
                    weStatusInfo = { found: false, monitor: "", monitors: [], activeTitle: "", activeType: "", error: res.error };
                }
                notifyUi();
            }).catch(() => {});
        }
    }
}

async function saveLocalVideo(file: File) {
    const gen = ++loadGeneration;
    const record: StoredLocalVideo = {
        name: file.name,
        type: file.type || "video/mp4",
        size: file.size,
        blob: file
    };
    await DataStore.set(LOCAL_VIDEO_KEY, record);
    if (!isPluginRunning || gen !== loadGeneration) return;

    await clearWeOverride(true);
    if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
    localBlobUrl = URL.createObjectURL(file);
    localMeta = { name: file.name, size: file.size };
    activePresetId = null;
    apply();
    showToast({ text: `Loaded local video: ${file.name}`, variant: "success" });
}

async function clearLocalVideo() {
    loadGeneration++;
    await DataStore.del(LOCAL_VIDEO_KEY);
    await clearWeOverride(true);
    if (localBlobUrl) {
        URL.revokeObjectURL(localBlobUrl);
        localBlobUrl = null;
    }
    localMeta = null;
    activePresetId = null;
    apply();
    showToast({ text: "Switched back to remote Video URL", variant: "default" });
}

async function saveCurrentToLibrary(customName: string) {
    const trimmedName = customName.trim();
    const isLocal = Boolean(localBlobUrl && localMeta);

    let preset: LibraryPreset;
    if (isLocal) {
        const stored = await DataStore.get<StoredLocalVideo>(LOCAL_VIDEO_KEY);
        if (!stored?.blob) {
            showToast({ text: "Local video data unavailable", variant: "critical" });
            return;
        }
        preset = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: trimmedName || stored.name.replace(/\.[^.]+$/, ""),
            kind: "local",
            fileName: stored.name,
            fileSize: stored.size,
            blob: stored.blob,
            filters: captureFilters(),
            createdAt: Date.now()
        };
    } else {
        const url = settings.store.videoUrl?.trim();
        if (!url) {
            showToast({ text: "Set a Video URL or pick a local file first", variant: "critical" });
            return;
        }
        let defaultName = "Remote Video";
        try {
            defaultName = new URL(url).hostname;
        } catch { /* fallback */ }
        preset = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: trimmedName || `${defaultName} #${libraryPresets.length + 1}`,
            kind: "url",
            url,
            lightUrl: settings.store.lightVideoUrl?.trim() || "",
            filters: captureFilters(),
            createdAt: Date.now()
        };
    }

    const next = [preset, ...libraryPresets];
    await DataStore.set(LIBRARY_KEY, next);
    libraryPresets = next;
    activePresetId = preset.id;
    notifyUi();
    showToast({ text: `Saved preset: ${preset.name}`, variant: "success" });
}

async function activateLibraryPreset(preset: LibraryPreset) {
    loadGeneration++;
    await clearWeOverride(true);
    applyFilterValues(preset.filters);

    if (preset.kind === "local" && preset.blob instanceof Blob) {
        const record: StoredLocalVideo = {
            name: preset.fileName || preset.name,
            type: preset.blob.type || "video/mp4",
            size: preset.fileSize || preset.blob.size,
            blob: preset.blob
        };
        await DataStore.set(LOCAL_VIDEO_KEY, record);
        if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
        localBlobUrl = URL.createObjectURL(preset.blob);
        localMeta = { name: record.name, size: record.size };
    } else {
        await DataStore.del(LOCAL_VIDEO_KEY);
        if (localBlobUrl) {
            URL.revokeObjectURL(localBlobUrl);
            localBlobUrl = null;
        }
        localMeta = null;
        if (preset.url) settings.store.videoUrl = preset.url;
        settings.store.lightVideoUrl = preset.lightUrl || "";
    }

    activePresetId = preset.id;
    apply();
    showToast({ text: `Switched wallpaper: ${preset.name}`, variant: "success" });
}

async function deleteLibraryPreset(id: string) {
    const next = libraryPresets.filter(item => item.id !== id);
    await DataStore.set(LIBRARY_KEY, next);
    libraryPresets = next;
    if (activePresetId === id) activePresetId = null;
    notifyUi();
}

function exportUrlPresets() {
    const exportable: ExportablePreset[] = libraryPresets
        .filter(item => item.kind === "url" && item.url)
        .map(item => ({
            name: item.name,
            url: item.url!,
            lightUrl: item.lightUrl,
            filters: item.filters
        }));

    if (exportable.length === 0 && settings.store.videoUrl?.trim()) {
        exportable.push({
            name: "Current VideoWallpaper",
            url: settings.store.videoUrl.trim(),
            lightUrl: settings.store.lightVideoUrl?.trim() || "",
            filters: captureFilters()
        });
    }

    const blob = new Blob([JSON.stringify(exportable, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "videowallpaper-presets.json";
    link.click();
    URL.revokeObjectURL(url);
    showToast({ text: `Exported ${exportable.length} preset(s)`, variant: "success" });
}

async function importUrlPresets(file: File) {
    const raw = await file.text();
    const parsed = JSON.parse(raw) as ExportablePreset[];
    if (!Array.isArray(parsed)) throw new Error("Invalid preset JSON format");

    const base = captureFilters();
    const imported: LibraryPreset[] = parsed
        .filter(item => item && typeof item.url === "string" && item.url.trim())
        .map((item, idx) => ({
            id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            name: (item.name || `Imported #${idx + 1}`).trim(),
            kind: "url",
            url: item.url.trim(),
            lightUrl: item.lightUrl?.trim() || "",
            filters: { ...base, ...item.filters },
            createdAt: Date.now()
        }));

    if (!imported.length) {
        showToast({ text: "No valid URL presets found in file", variant: "critical" });
        return;
    }

    const next = [...imported, ...libraryPresets];
    await DataStore.set(LIBRARY_KEY, next);
    libraryPresets = next;
    notifyUi();
    showToast({ text: `Imported ${imported.length} preset(s)`, variant: "success" });
}

function resetVisualFilters() {
    applyFilterValues({
        brightness: 0.7,
        contrast: 1.0,
        saturate: 1.05,
        blur: 0,
        tintOpacity: 0,
        vignette: 0.18,
        hueRotate: 0,
        videoOpacity: 1.0,
        playbackRate: 1.0,
        scale: 1.0,
        mirror: false,
        fitMode: "cover",
        objectPosition: "center"
    });
    apply();
    showToast({ text: "Reset VideoWallpaper visual filters", variant: "success" });
}

function cleanup() {
    isPluginRunning = false;
    loadGeneration++;

    WindowStore.removeChangeListener(updatePlaybackState);
    ThemeStore.removeChangeListener(apply);
    AccessibilityStore.removeChangeListener(updatePlaybackState);
    StreamerModeStore?.removeChangeListener?.(updatePlaybackState);
    SpotifyStore?.removeChangeListener?.(handleMediaStoreChange);
    PresenceStore?.removeChangeListener?.(handleMediaStoreChange);
    document.removeEventListener("visibilitychange", handleVisibilityOrFocusSync);
    document.removeEventListener("fullscreenchange", updatePlaybackState);
    document.removeEventListener("focusin", handleFocusInForHandback, true);
    document.removeEventListener("focusout", handleFocusOutForHandback, true);
    document.removeEventListener("keydown", handleKeyUseForHandback, true);
    window.removeEventListener("resize", handleWindowResize);
    window.removeEventListener("message", handleWebFrameMessage);
    window.removeEventListener("mousemove", handlePointerMoveForScene);
    window.removeEventListener("mousedown", handlePointerDownForScene, true);
    window.removeEventListener("mouseup", handlePointerUpForScene, true);
    window.removeEventListener("wheel", handleWheelForScene, true);
    document.removeEventListener("mouseleave", handlePointerLeaveForScene);
    window.removeEventListener("blur", handlePointerLeaveForScene);
    reducedMotionQuery?.removeEventListener("change", updatePlaybackState);
    reducedMotionQuery = null;

    longTaskObserver?.disconnect();
    longTaskObserver = null;
    isUiPressureThrottled = false;
    if (uiPressureTimer !== null) {
        window.clearTimeout(uiPressureTimer);
        uiPressureTimer = null;
    }
    if (scrollBusyTimer !== null) {
        window.clearTimeout(scrollBusyTimer);
        scrollBusyTimer = null;
    }
    if (parallaxRafId !== null) {
        window.cancelAnimationFrame(parallaxRafId);
        parallaxRafId = null;
    }
    parallaxTargetX = 0;
    parallaxTargetY = 0;
    parallaxCurX = 0;
    parallaxCurY = 0;
    if (fxRafId !== null) {
        window.cancelAnimationFrame(fxRafId);
        fxRafId = null;
    }
    fxTrailPoints.length = 0;
    fxBurstRings.length = 0;
    document.getElementById(SDF_SVG_ID)?.remove();
    document.getElementById(MATERIAL_STYLE_ID)?.remove();
    sdfLensesInjected = false;
    isOverLightBackdrop = false;
    activeLightAngle = 135;
    document.getElementById(FX_CANVAS_ID)?.remove();
    if (activeSlideTimer !== null) {
        window.clearInterval(activeSlideTimer);
        activeSlideTimer = null;
    }
    if (snapshotCaptureTimer !== null) {
        window.clearTimeout(snapshotCaptureTimer);
        snapshotCaptureTimer = null;
    }
    extractedDominantColor = null;
    analyzedColorKey = "";

    if (pointerRafId !== null) {
        window.cancelAnimationFrame(pointerRafId);
        pointerRafId = null;
    }
    if (delayedPointerUpTimer !== null) {
        window.clearTimeout(delayedPointerUpTimer);
        delayedPointerUpTimer = null;
    }
    if (focusHandbackTimer !== null) {
        window.clearTimeout(focusHandbackTimer);
        focusHandbackTimer = null;
    }
    if (mediaSyncTimer !== null) {
        window.clearInterval(mediaSyncTimer);
        mediaSyncTimer = null;
    }
    if (occlusionTimer !== null) {
        window.clearInterval(occlusionTimer);
        occlusionTimer = null;
    }
    focusLastHostEl = null;
    lastMediaSignature = "";
    lastWebNonTimelineSig = "";
    cachedSmtcMedia = null;
    lastOcclusionActive = false;
    backdropCtx = null;
    cachedPaused = false;
    void Native?.stopWallpaperEngineNowPlayingWorker?.().catch(() => undefined);
    const sceneAudioEl = document.getElementById(SCENE_AUDIO_ID) as HTMLAudioElement | null;
    if (sceneAudioEl) {
        sceneAudioEl.pause();
        sceneAudioEl.removeAttribute("src");
        sceneAudioEl.load();
        sceneAudioEl.remove();
    }
    pendingPointerCoords = null;
    activeSceneItemCache = null;
    activeSceneLoadId = "";
    currentAudioUrl = null;
    failedWebglFolders.clear();
    void Native?.setWallpaperEngineAudioSync?.(false).catch(() => undefined);

    if (localBlobUrl) {
        URL.revokeObjectURL(localBlobUrl);
        localBlobUrl = null;
    }
    localMeta = null;
    libraryPresets = [];
    activePresetId = null;
    activeWeOverride = null;
    activeWeStreamUrl = "";
    weLastMtime = 0;
    currentActiveSource = "";
    currentActiveKind = "video";
    currentResolution = null;
    currentLiveFps = null;
    currentError = null;
    syncRootAttributes(true);

    if (weWatchTimer !== null) {
        window.clearInterval(weWatchTimer);
        weWatchTimer = null;
    }
    if (weRotationTimer !== null) {
        window.clearInterval(weRotationTimer);
        weRotationTimer = null;
    }
    weLibraryCache = [];
    activeRippleCount = 0;
    document.querySelectorAll(".vc-lg-ripple").forEach(n => n.remove());

    if (ambientTimer !== null) {
        window.clearInterval(ambientTimer);
        ambientTimer = null;
    }

    if (retireStageTimer !== null) {
        window.clearTimeout(retireStageTimer);
        retireStageTimer = null;
    }

    if (videoFpsTimer !== null) {
        window.clearInterval(videoFpsTimer);
        videoFpsTimer = null;
    }

    disposeWarmVideo();

    if (wePropsSaveTimer !== null) {
        window.clearTimeout(wePropsSaveTimer);
        wePropsSaveTimer = null;
    }

    document.getElementById(VIDEO_ID)?.remove();
    document.getElementById(IMAGE_ID)?.remove();
    document.getElementById(WEB_ID)?.remove();
    document.getElementById(BACKDROP_ID)?.remove();
    document.getElementById(SCRIM_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(ACCENT_STYLE_ID)?.remove();
    isLivingDriftActive = false;
}

function VideoWallpaperControlDeck() {
    const fileInputRef = React.useRef<HTMLInputElement>(null);
    const importInputRef = React.useRef<HTMLInputElement>(null);
    const previewVideoRef = React.useRef<HTMLVideoElement>(null);
    const [presetName, setPresetName] = React.useState("");
    const [isDragging, setIsDragging] = React.useState(false);
    const [activeTab, setActiveTab] = React.useState<"we" | "props" | "looks">("we");
    const [weLoading, setWeLoading] = React.useState(false);
    const [weItems, setWeItems] = React.useState<WallpaperEngineItem[]>([]);
    const [weScannedOnce, setWeScannedOnce] = React.useState(false);
    const [weFilter, setWeFilter] = React.useState<"all" | "animated" | "video">("all");
    const [weSearch, setWeSearch] = React.useState("");
    const [modalLinksEl, setModalLinksEl] = React.useState<HTMLElement | null>(null);
    const panelRef = React.useRef<HTMLDivElement | null>(null);
    const [, forceRender] = React.useReducer(x => x + 1, 0);

    const s = settings.use([
        "videoUrl",
        "lightVideoUrl",
        "brightness",
        "contrast",
        "saturate",
        "blur",
        "tintOpacity",
        "vignette",
        "hueRotate",
        "videoOpacity",
        "playbackRate",
        "scale",
        "mirror",
        "fitMode",
        "objectPosition",
        "paused",
        "weAutoSync",
        "weAllowScenePreview",
        "weSceneMode",
        "webglFps",
        "webglRenderScale",
        "weSyncAccentColor",
        "weAudioSync",
        "weMonitor",
        "weCustomPath",
        "standaloneGlassShell",
        "uiLanguage"
    ]);
    const lang = getUiLang();
    const t = React.useCallback((en: string, vi: string) => tr(lang, en, vi), [lang]);
    const shellInfo = getStandaloneShellInfo();

    React.useEffect(() => {
        statusListeners.add(forceRender);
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
            statusListeners.delete(forceRender);
            cancelAnimationFrame(raf);
            window.clearTimeout(timer);
        };
    }, []);

    const snap = getSnapshot();
    const previewTarget = resolveTargetMedia();
    const previewSrc = snap.activeSource || previewTarget.url;
    const previewKind = snap.activeSource ? snap.activeMediaKind : previewTarget.kind;

    React.useEffect(() => {
        const el = previewVideoRef.current;
        if (!el || previewKind !== "video") return;
        el.playbackRate = s.playbackRate;
        if (s.paused) el.pause();
        else void el.play().catch(() => {});
    }, [previewSrc, previewKind, s.playbackRate, s.paused]);

    const loadWeLibrary = React.useCallback(async (silent = false) => {
        if (!Native?.listWallpaperEngineLibrary) {
            if (!silent) showToast({ text: t("Native bridge unavailable (rebuild Equicord Desktop)", "Kh\u00F4ng c\u00F3 Native bridge (c\u1EA7n build l\u1EA1i Equicord Desktop)"), variant: "critical" });
            return;
        }
        setWeLoading(true);
        try {
            const res = await Native.listWallpaperEngineLibrary(s.weCustomPath, s.weMonitor);
            setWeScannedOnce(true);
            if (res.ok && res.found) {
                weLibraryCache = res.items;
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
    }, [s.weCustomPath, s.weMonitor, t]);

    React.useEffect(() => {
        if (activeTab === "we" && !weScannedOnce && !weLoading && Native?.listWallpaperEngineLibrary) {
            void loadWeLibrary(true);
        }
    }, [activeTab, weScannedOnce, weLoading, loadWeLibrary]);

    const handleVideoFile = async (file?: File | null) => {
        if (!file) return;
        if (!file.type.startsWith("video/") && !/\.(mp4|webm|mov|ogg)$/i.test(file.name)) {
            showToast({ text: t("Please choose a valid video file (.mp4, .webm, .mov)", "Vui l\u00F2ng ch\u1ECDn file video h\u1EE3p l\u1EC7 (.mp4, .webm, .mov)"), variant: "critical" });
            return;
        }
        try {
            await saveLocalVideo(file);
        } catch (err) {
            showToast({ text: `${t("Could not save local video", "Kh\u00F4ng th\u1EC3 l\u01B0u video")}: ${String(err)}`, variant: "critical" });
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
        const file = e.dataTransfer.files?.[0];
        await handleVideoFile(file);
    };

    const sourceLabel = snap.weOverride
        ? `WE (${snap.weOverride.weType}): ${snap.weOverride.title}`
        : snap.localMeta
            ? `${t("Local", "M\u00E1y")}: ${snap.localMeta.name} (${formatBytes(snap.localMeta.size)})`
            : previewSrc
                ? `URL: ${previewSrc}`
                : t("No video source set", "Ch\u01B0a ch\u1ECDn ngu\u1ED3n h\u00ECnh n\u1EC1n");

    const fpsTag = snap.liveFps !== null && snap.status === "playing" ? ` | ${snap.liveFps} FPS` : "";
    const telemetryLabel = snap.resolution
        ? `${snap.resolution}${fpsTag} | ${s.playbackRate}x`
        : `${s.playbackRate}x${fpsTag}`;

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

    const { filteredWeItems, weVideoCount, weAnimCount } = React.useMemo(() => {
        const q = weSearch.trim().toLowerCase();
        const filtered: WallpaperEngineItem[] = [];
        let videoCount = 0;
        let animCount = 0;
        for (const item of weItems) {
            const isNative60 = item.weType === "video" || item.hasEmbeddedMp4 || item.mediaKind === "web" || Boolean(item.sceneLiveUrl);
            const isAnyAnimated = isNative60 || item.hasAnimatedPreview;
            if (isNative60) videoCount++;
            if (isAnyAnimated) animCount++;
            if (weFilter === "video" && !isNative60) continue;
            if (weFilter === "animated" && !isAnyAnimated) continue;
            if (q && !item.title.toLowerCase().includes(q) && !item.id.includes(q)) continue;
            filtered.push(item);
        }
        return { filteredWeItems: filtered, weVideoCount: videoCount, weAnimCount: animCount };
    }, [weItems, weFilter, weSearch]);

    const lookTitles: Record<string, string> = {
        crystal: t("Crystal Clear", "Trong Su\u1ED1t"),
        frosted: t("Cinematic Frosted", "\u0110i\u1EC7n \u1EA2nh M\u1EDD"),
        ambient: t("Ambient Slow-Mo", "Ch\u1EADm D\u1ECBu Nh\u1EB9"),
        night: t("Night Focus", "T\u1EADp Trung \u0110\u00EAm")
    };

    const lookHints: Record<string, string> = {
        crystal: t("Sharp glass", "S\u1EAFc n\u00E9t"),
        frosted: t("Soft blur", "M\u1EDD d\u1ECBu"),
        ambient: t("0.5x calm", "0.5x \u00EAm \u00E1i"),
        night: t("Low glare", "Gi\u1EA3m ch\u00F3i")
    };

    const lookTooltips: Record<string, string> = {
        crystal: t(
            "Crystal Clear: High clarity (85% brightness, 0px blur, 1.0x speed). Best for crisp, vibrant scenes.",
            "Trong Su\u1ED1t: Gi\u1EEF \u0111\u1ED9 n\u00E9t cao (85% \u0111\u1ED9 s\u00E1ng, kh\u00F4ng l\u00E0m m\u1EDD n\u1EC1n, t\u1ED1c \u0111\u1ED9 1.0x). Ph\u00F9 h\u1EE3p khi mu\u1ED1n n\u1EC1n s\u1EAFc n\u00E9t r\u1EF1c r\u1EE1."
        ),
        frosted: t(
            "Cinematic Frosted: Adds 6px background blur, soft vignette, and 0.75x speed so Discord text stands out clearly.",
            "\u0110i\u1EC7n \u1EA2nh M\u1EDD: L\u00E0m m\u1EDD n\u1EC1n 6px, t\u1ED1i nh\u1EB9 4 g\u00F3c v\u00E0 gi\u1EA3m t\u1ED1c 0.75x gi\u00FAp ch\u1EEF chat tr\u00EAn Discord d\u1EC5 \u0111\u1ECDc h\u01A1n."
        ),
        ambient: t(
            "Ambient Slow-Mo: Gentle 0.5x slow motion with 2px softening for relaxed listening or coding sessions.",
            "Ch\u1EADm D\u1ECBu Nh\u1EB9: Ch\u1EA1y slow-motion 0.5x k\u00E8m l\u00E0m m\u1EDD nh\u1EB9 2px, t\u1EA1o c\u1EA3m gi\u00E1c th\u01B0 gi\u00E3n d\u1EC5 ch\u1ECBu."
        ),
        night: t(
            "Night Focus: Lowers brightness to 48% with 8px blur & dark tint to reduce eye strain at night.",
            "T\u1EADp Trung \u0110\u00EAm: Gi\u1EA3m s\u00E1ng c\u00F2n 48%, m\u1EDD 8px v\u00E0 ph\u1EE7 t\u1ED1i nh\u1EB9 \u0111\u1EC3 \u0111\u1EE1 m\u1ECFi m\u1EAFt v\u00E0o ban \u0111\u00EAm."
        )
    };

    const fitTooltips: Record<FitMode, string> = {
        cover: t(
            "Cover: Scales wallpaper edge-to-edge without any bars, cropping slight excess edges if aspect ratios differ.",
            "Ph\u1EE7 k\u00EDn (Cover): Ph\u00F3ng to h\u00ECnh n\u1EC1n tr\u00E0n vi\u1EC1n kh\u00F4ng c\u00F3 d\u1EA3i \u0111en, c\u1EAFt b\u1EDBt r\u00ECa nh\u1EB9 n\u1EBFu kh\u00E1c t\u1EF7 l\u1EC7 m\u00E0n h\u00ECnh."
        ),
        contain: t(
            "Contain: Shows the entire wallpaper frame. Uses smart edge-to-edge stretch for close ratios or ambient blur fill for wide differences.",
            "V\u1EEBa khung (Contain): Gi\u1EEF nguy\u00EAn to\u00E0n b\u1ED9 khung h\u00ECnh g\u1ED1c, t\u1EF1 \u0111\u1ED9ng l\u1EA5p n\u1EC1n m\u1EDD th\u00F4ng minh khi t\u1EF7 l\u1EC7 ch\u00EAnh l\u1EC7ch l\u1EDBn."
        ),
        fill: t(
            "Stretch: Forces exact 100% width and height fill to match your Discord window dimensions.",
            "K\u00E9o gi\u00E3n (Stretch): \u00C9p kh\u00EDt 100% chi\u1EC1u r\u1ED9ng v\u00E0 chi\u1EC1u cao c\u1EEDa s\u1ED5 Discord."
        )
    };

    const sceneModeTooltips: Record<"webgl" | "living" | "animated" | "static", string> = {
        webgl: t(
            "Live WebGL: Renders interactive Wallpaper Engine scenes in real time (shaders, mouse parallax, audio sync, particle FX).",
            "Live WebGL: Render tr\u1EF1c ti\u1EBFp scene Wallpaper Engine theo th\u1EDDi gian th\u1EF1c (shader, hi\u1EC7u \u1EE9ng chu\u1ED9t, nh\u1EA1y \u00E2m thanh)."
        ),
        living: t(
            "Living 4K: Ultra-low GPU smooth panning/breathing animation over high-res preview when you want zero WebGL load.",
            "Living 4K: Hi\u1EC7u \u1EE9ng tr\u00F4i 4K m\u01B0\u1EE3t m\u00E0, c\u1EF1c nh\u1EB9 GPU khi kh\u00F4ng c\u1EA7n ch\u1EA1y WebGL n\u1EB7ng."
        ),
        animated: t(
            "GIF: Loops the wallpaper's animated GIF/WebP preview thumbnail cleanly with minimal CPU usage.",
            "GIF: Ph\u00E1t l\u1EB7p \u1EA3nh \u0111\u1ED9ng preview c\u1EE7a wallpaper, ti\u1EBFt ki\u1EC7m t\u00E0i nguy\u00EAn m\u00E1y."
        ),
        static: t(
            "Still: Freezes as a sharp static image with near-zero GPU & battery usage.",
            "\u1EA2nh t\u0129nh: D\u1EEBng \u1EDF m\u1ED9t khung h\u00ECnh t\u0129nh s\u1EAFc n\u00E9t, g\u1EA7n nh\u01B0 kh\u00F4ng t\u1ED1n GPU v\u00E0 pin."
        )
    };

    const shellBadgeLabel = shellInfo.externalTheme
        ? t("Theme Glass", "K\u00EDnh Theme")
        : shellInfo.active
            ? t("Standalone Glass", "K\u00EDnh \u0110\u1ED9c L\u1EADp")
            : t("Shell Off", "T\u1EAFt K\u00EDnh");

    const shellBadgeTooltip = shellInfo.externalTheme
        ? t(
            "External Liquid Glass theme detected (Dapple / LiquidGlass-Plus). Built-in Standalone Glass Shell stays on standby automatically. Click to switch mode.",
            "\u0110\u00E3 ph\u00E1t hi\u1EC7n theme k\u00EDnh b\u00EAn ngo\u00E0i (Dapple / LiquidGlass-Plus). L\u1EDBp K\u00EDnh \u0110\u1ED9c L\u1EADp t\u1EF1 \u0111\u1ED9ng nh\u01B0\u1EDDng quy\u1EC1n cho theme. B\u1EA5m \u0111\u1EC3 \u0111\u1ED5i ch\u1EBF \u0111\u1ED9."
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
            {modalLinksEl && ReactDOM.createPortal(
                <>
                    <Tooltip text={t("Website", "Trang web")}>
                        {props => (
                            <MaskedLink
                                {...props}
                                href={REPO_URL}
                                className={`vc-settings-modal-link-button ${modalThemeClass}`}
                            >
                                <WebsiteIcon aria-hidden className="vc-settings-modal-link-icon" />
                            </MaskedLink>
                        )}
                    </Tooltip>
                    <Tooltip text={t("Source Code", "M\u00E3 ngu\u1ED3n")}>
                        {props => (
                            <MaskedLink
                                {...props}
                                href={PLUGIN_SOURCE_URL}
                                className={`vc-settings-modal-link-button ${modalThemeClass}`}
                            >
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
                        {t(
                            "Live Wallpaper Engine scenes, local HD video & optical glass filters.",
                            "Scene Wallpaper Engine, video HD n\u1ED9i b\u1ED9 & b\u1ED9 l\u1ECDc k\u00EDnh quang h\u1ECDc."
                        )}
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
                    <div className="vc-vw-lang-pill" role="group" aria-label="Language">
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
                </div>
            </div>

            <Tooltip text={t(
                "Live preview with your current optical filters applied. Drag & drop any .mp4, .webm, or .mov file right here!",
                "Xem tr\u01B0\u1EDBc tr\u1EF1c ti\u1EBFp k\u00E8m c\u00E1c b\u1ED9 l\u1ECDc hi\u1EC7n t\u1EA1i. B\u1EA1n c\u00F3 th\u1EC3 k\u00E9o th\u1EA3 file .mp4, .webm ho\u1EB7c .mov v\u00E0o \u0111\u00E2y!"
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
                                autoPlay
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
                        {previewSrc && previewKind === "web" && (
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
                        {previewSrc && previewKind === "image" && (
                            <>
                                {s.fitMode === "contain" && (
                                    <img className="vc-vw-preview-bg" src={previewSrc} alt="" />
                                )}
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
                            </>
                        )}
                        <div className="vc-vw-preview-scrim" style={{ background: buildScrimStyle() }} />
                        {isDragging && (
                            <div className="vc-vw-preview-drop-hint">
                                {t("Drop video file here (.mp4 / .webm / .mov)", "Th\u1EA3 file video v\u00E0o \u0111\u00E2y (.mp4 / .webm / .mov)")}
                            </div>
                        )}
                        <div className="vc-vw-preview-meta">
                            <span className="vc-vw-chip" title={sourceLabel}>{sourceLabel}</span>
                            <span className="vc-vw-chip">{telemetryLabel}</span>
                        </div>
                    </div>
                )}
            </Tooltip>

            {snap.errorMessage && (
                <Notice variant="danger">{localizeRuntime(snap.errorMessage)}</Notice>
            )}

            <div className="vc-vw-toolbar-row">
                <input
                    ref={fileInputRef}
                    className="vc-vw-hidden-input"
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/ogg"
                    onChange={e => void onFilePicked(e)}
                />
                <input
                    ref={importInputRef}
                    className="vc-vw-hidden-input"
                    type="file"
                    accept="application/json,.json"
                    onChange={e => void onImportPicked(e)}
                />
                <div className="vc-vw-actions">
                    <VwTipWrap text={t(
                        "Pick a local .mp4, .webm, or .mov video from your PC. Stored offline inside Discord IndexedDB (no internet needed).",
                        "Ch\u1ECDn file video .mp4, .webm ho\u1EB7c .mov t\u1EEB m\u00E1y t\u00EDnh. \u0110\u01B0\u1EE3c l\u01B0u offline trong Discord, kh\u00F4ng c\u1EA7n m\u1EA1ng."
                    )}>
                        <Button variant="primary" size="xs" onClick={() => fileInputRef.current?.click()}>
                            {t("Local Video...", "Video T\u1EEB M\u00E1y...")}
                        </Button>
                    </VwTipWrap>
                    {snap.localMeta && (
                        <VwTipWrap text={t(
                            "Remove the currently stored local video and revert to your URL or Wallpaper Engine source.",
                            "X\u00F3a video n\u1ED9i b\u1ED9 hi\u1EC7n t\u1EA1i v\u00E0 quay v\u1EC1 ngu\u1ED3n URL ho\u1EB7c Wallpaper Engine."
                        )}>
                            <Button variant="dangerSecondary" size="xs" onClick={() => void clearLocalVideo()}>
                                {t("Clear Local", "X\u00F3a Video")}
                            </Button>
                        </VwTipWrap>
                    )}
                    <VwTipWrap text={t(
                        "Pause or resume background playback immediately to save GPU or focus.",
                        "T\u1EA1m d\u1EEBng ho\u1EB7c ph\u00E1t ti\u1EBFp h\u00ECnh n\u1EC1n ngay l\u1EADp t\u1EE9c \u0111\u1EC3 ti\u1EBFt ki\u1EC7m GPU."
                    )}>
                        <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                                settings.store.paused = !settings.store.paused;
                                apply();
                            }}
                        >
                            {s.paused ? t("Resume", "Ti\u1EBFp t\u1EE5c") : t("Pause", "T\u1EA1m d\u1EEBng")}
                        </Button>
                    </VwTipWrap>
                    <VwTipWrap text={t(
                        "Reset brightness, contrast, blur, tint, vignette, hue, opacity, playback speed, zoom, and mirror back to defaults.",
                        "\u0110\u1EB7t l\u1EA1i \u0111\u1ED9 s\u00E1ng, t\u01B0\u01A1ng ph\u1EA3n, m\u1EDD, ph\u1EE7 m\u00E0u, vi\u1EC1n t\u1ED1i, t\u1ED1c \u0111\u1ED9 ph\u00E1t v\u00E0 thu ph\u00F3ng v\u1EC1 m\u1EB7c \u0111\u1ECBnh."
                    )}>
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
                                        handleVisualSettingChange();
                                    }}
                                >
                                    {mode === "cover"
                                        ? t("Cover", "Ph\u1EE7 k\u00EDn")
                                        : mode === "contain"
                                            ? t("Contain", "V\u1EEBa khung")
                                            : t("Stretch", "K\u00E9o gi\u00E3n")}
                                </button>
                            )}
                        </Tooltip>
                    ))}
                </div>
            </div>

            <div className="vc-vw-tabs" role="tablist">
                <Tooltip text={t(
                    "Browse your Steam Wallpaper Engine workshop items, pick render modes (WebGL / 4K / GIF / Still), and sync live monitor wallpaper.",
                    "Duy\u1EC7t th\u01B0 vi\u1EC7n Wallpaper Engine t\u1EEB Steam, ch\u1ECDn ch\u1EBF \u0111\u1ED9 render (WebGL / 4K / GIF / T\u0129nh) v\u00E0 \u0111\u1ED3ng b\u1ED9 tr\u1EF1c ti\u1EBFp."
                )}>
                    {tooltipProps => (
                        <button
                            {...tooltipProps}
                            type="button"
                            role="tab"
                            className="vc-vw-tab"
                            data-active={activeTab === "we"}
                            aria-selected={activeTab === "we"}
                            onClick={() => setActiveTab("we")}
                        >
                            <span>Wallpaper Engine</span>
                            {weItems.length > 0 && <span className="vc-vw-tab-count">{weItems.length}</span>}
                        </button>
                    )}
                </Tooltip>
                <Tooltip text={t(
                    "Customize the active Wallpaper Engine wallpaper's own sliders, switches, colors, and dropdowns live inside Discord.",
                    "Ch\u1EC9nh c\u00E1c thanh tr\u01B0\u1EE3t, c\u00F4ng t\u1EAFc, m\u00E0u s\u1EAFc v\u00E0 thu\u1ED9c t\u00EDnh ri\u00EAng c\u1EE7a Wallpaper Engine ngay trong Discord."
                )}>
                    {tooltipProps => (
                        <button
                            {...tooltipProps}
                            type="button"
                            role="tab"
                            className="vc-vw-tab"
                            data-active={activeTab === "props"}
                            aria-selected={activeTab === "props"}
                            onClick={() => setActiveTab("props")}
                        >
                            <span>{t("Properties", "Thu\u1ED9c t\u00EDnh")}</span>
                            {interactivePropsCount > 0 && <span className="vc-vw-tab-count">{interactivePropsCount}</span>}
                        </button>
                    )}
                </Tooltip>
                <Tooltip text={t(
                    "One-click optical Look Presets, WebGL FPS & Render Scale tuning, and personal preset save/export library.",
                    "B\u1ED9 l\u1ECDc nhanh 1 ch\u1EA1m, tinh ch\u1EC9nh FPS & \u0111\u1ED9 ph\u00E2n gi\u1EA3i WebGL, v\u00E0 l\u01B0u/xu\u1EA5t th\u01B0 vi\u1EC7n preset c\u00E1 nh\u00E2n."
                )}>
                    {tooltipProps => (
                        <button
                            {...tooltipProps}
                            type="button"
                            role="tab"
                            className="vc-vw-tab"
                            data-active={activeTab === "looks"}
                            aria-selected={activeTab === "looks"}
                            onClick={() => setActiveTab("looks")}
                        >
                            <span>{t("Looks & Library", "B\u1ED9 l\u1ECDc & Th\u01B0 vi\u1EC7n")}</span>
                            {snap.library.length > 0 && <span className="vc-vw-tab-count">{snap.library.length}</span>}
                        </button>
                    )}
                </Tooltip>
            </div>

            {activeTab === "we" && (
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
                                    : Native?.getActiveWallpaperEngine
                                        ? (snap.weStatus.error ? localizeRuntime(snap.weStatus.error) : "") || t("Click Sync Active to detect Wallpaper Engine", "B\u1EA5m \u0110\u1ED3ng b\u1ED9 \u0111\u1EC3 nh\u1EADn di\u1EC7n Wallpaper Engine")
                                        : t("Native helper requires Equicord Desktop", "T\u00EDnh n\u0103ng n\u00E0y c\u1EA7n Equicord Desktop")}
                            </span>
                        </div>
                        <div className="vc-vw-we-controls">
                            <VwTipWrap text={t(
                                "Detect the wallpaper currently running on Wallpaper Engine and apply it to Discord right now.",
                                "Nh\u1EADn di\u1EC7n v\u00E0 \u00E1p d\u1EE5ng ngay h\u00ECnh n\u1EC1n \u0111ang ch\u1EA1y trong Wallpaper Engine."
                            )}>
                                <Button variant="primary" size="xs" onClick={() => void syncFromWallpaperEngine({ silent: false, forceRefresh: true })}>
                                    {t("Sync Active", "\u0110\u1ED3ng b\u1ED9")}
                                </Button>
                            </VwTipWrap>
                            <VwTipWrap text={t(
                                "Jump to the next wallpaper in your scanned Wallpaper Engine library.",
                                "Chuy\u1EC3n nhanh sang h\u00ECnh n\u1EC1n k\u1EBF ti\u1EBFp trong th\u01B0 vi\u1EC7n Wallpaper Engine."
                            )}>
                                <Button variant="secondary" size="xs" onClick={() => void rotateNextWeWallpaper(false)}>
                                    {t("Next", "K\u1EBF ti\u1EBFp")}
                                </Button>
                            </VwTipWrap>
                            <VwTipWrap text={t(
                                "When ON, whenever you switch wallpapers inside Wallpaper Engine, Discord automatically updates to match.",
                                "Khi B\u1EACT, m\u1ED7i l\u1EA7n b\u1EA1n \u0111\u1ED5i h\u00ECnh n\u1EC1n trong Wallpaper Engine th\u00EC Discord c\u0169ng t\u1EF1 \u0111\u1ED5i theo."
                            )}>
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
                                ? t(
                                    "Streams real-time Windows WASAPI audio spectrum (Rust sidecar) into audio-reactive WebGL scenes.",
                                    "Truy\u1EC1n ph\u1ED5 \u00E2m thanh Windows WASAPI th\u1EDDi gian th\u1EF1c (Rust sidecar) \u0111\u1EC3 scene WebGL nh\u1EA3y theo nh\u1EA1c."
                                )
                                : t(
                                    "Rust WASAPI audio sidecar not found (uses smooth simulated audio spectrum when enabled).",
                                    "Kh\u00F4ng t\u00ECm th\u1EA5y Rust WASAPI sidecar (s\u1EBD d\u00F9ng ph\u1ED5 \u00E2m thanh gi\u1EA3 l\u1EADp m\u01B0\u1EE3t)."
                                )}>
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
                                <VwTipWrap text={t(
                                    "Stop using the Wallpaper Engine override and fall back to your local video or video URL.",
                                    "Tho\u00E1t ch\u1EBF \u0111\u1ED9 Wallpaper Engine v\u00E0 quay l\u1EA1i video n\u1ED9i b\u1ED9 ho\u1EB7c URL m\u1EB7c \u0111\u1ECBnh."
                                )}>
                                    <Button variant="dangerSecondary" size="xs" onClick={() => void clearWeOverride(false)}>
                                        {t("Exit WE", "Tho\u00E1t WE")}
                                    </Button>
                                </VwTipWrap>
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
                                                if (activeWeOverride) void reapplyCurrentWeWallpaper(false);
                                            }}
                                        >
                                            {label}
                                        </button>
                                    )}
                                </Tooltip>
                            ))}
                        </div>
                        {snap.weStatus.monitors.length > 1 && snap.weStatus.monitors.map(mon => (
                            <VwTipWrap key={mon} text={t(
                                `Sync from Wallpaper Engine ${mon}`,
                                `\u0110\u1ED3ng b\u1ED9 Wallpaper Engine t\u1EEB m\u00E0n h\u00ECnh ${mon}`
                            )}>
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
                        <input
                            className="vc-vw-name-input"
                            type="text"
                            placeholder={t("Search Wallpaper Engine library...", "T\u00ECm trong th\u01B0 vi\u1EC7n Wallpaper Engine...")}
                            value={weSearch}
                            onChange={e => setWeSearch(e.target.value)}
                        />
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
                        <VwTipWrap text={t("Rescan Steam workshop & Wallpaper Engine folders", "Qu\u00E9t l\u1EA1i th\u01B0 m\u1EE5c Wallpaper Engine tr\u00EAn \u1ED5 \u0111\u0129a")}>
                            <Button variant="secondary" size="xs" onClick={() => void loadWeLibrary(false)}>
                                {weLoading ? "..." : t("Refresh", "L\u00E0m m\u1EDBi")}
                            </Button>
                        </VwTipWrap>
                    </div>

                    {weItems.length > 0 ? (
                        <div className="vc-vw-we-grid vc-vw-scroll">
                            {filteredWeItems.map(item => {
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
                                const badgeKind = (item.weType === "video" || item.hasEmbeddedMp4)
                                    ? "video"
                                    : (item.weType === "web" || item.sceneLiveUrl)
                                        ? "web"
                                        : item.hasAnimatedPreview
                                            ? "gif"
                                            : "image";
                                const warmUrl = item.weType === "video"
                                    ? item.streamUrl
                                    : item.hasEmbeddedMp4
                                        ? item.sceneFullUrl
                                        : "";
                                return (
                                    <Tooltip
                                        key={item.folderPath}
                                        text={`${item.title} [${badgeText}] - ${t("Click to apply immediately", "B\u1EA5m \u0111\u1EC3 \u00E1p d\u1EE5ng ngay")}`}
                                    >
                                        {tooltipProps => (
                                            <button
                                                {...tooltipProps}
                                                type="button"
                                                className="vc-vw-we-card"
                                                data-selected={snap.weOverride?.folderPath?.toLowerCase() === item.folderPath.toLowerCase()}
                                                onMouseEnter={() => { if (warmUrl) scheduleWarmVideo(warmUrl, 120); }}
                                                onPointerDown={() => { if (warmUrl) scheduleWarmVideo(warmUrl, 0); }}
                                                onClick={() => void applyWallpaperEngineItem(item, false)}
                                            >
                                                <div className="vc-vw-we-thumb-wrap">
                                                    {(item.previewUrl || item.sceneFullUrl) && (
                                                        <img className="vc-vw-we-thumb" src={item.previewUrl || item.sceneFullUrl} alt="" loading="lazy" />
                                                    )}
                                                    <span className="vc-vw-we-kind" data-kind={badgeKind}>{badgeText}</span>
                                                </div>
                                                <div className="vc-vw-we-card-meta">
                                                    <span className="vc-vw-lib-name">{item.title}</span>
                                                    <span className="vc-vw-lib-sub">
                                                        {item.isActive ? t("Active - ", "\u0110ang d\u00F9ng - ") : ""}
                                                        {formatBytes(item.fileSize)}
                                                    </span>
                                                </div>
                                            </button>
                                        )}
                                    </Tooltip>
                                );
                            })}
                        </div>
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
            )}

            {activeTab === "props" && (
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
                                    if (prop.type === "text") {
                                        return (
                                            <div key={`${folderKey}:sec:${prop.key}`} className="vc-vw-prop-section">
                                                {prop.label}
                                            </div>
                                        );
                                    }

                                    const curVal = prop.key in propOverrides ? propOverrides[prop.key] : prop.value;

                                    if (prop.type === "bool") {
                                        const checked = Boolean(curVal);
                                        return (
                                            <label key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row">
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
                                            <div key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row vc-vw-prop-row-col">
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
                                            <label key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row">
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
                                        const visOpts = prop.options.filter(opt => weEvalCondition(opt.condition, mergedPropValues));
                                        const activeOpts = visOpts.length > 0 ? visOpts : prop.options;
                                        const selectedIdx = Math.max(0, activeOpts.findIndex(opt => opt.value === curVal || String(opt.value) === String(curVal)));
                                        return (
                                            <label key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row vc-vw-prop-row-col">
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
                                                        <option key={`${idx}:${opt.label}`} value={String(idx)}>
                                                            {opt.label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                        );
                                    }

                                    return (
                                        <label key={`${folderKey}:${prop.key}`} className="vc-vw-prop-row vc-vw-prop-row-col">
                                            <span className="vc-vw-prop-label" title={prop.label}>{prop.label}</span>
                                            <input
                                                className="vc-vw-prop-input"
                                                type="text"
                                                value={String(curVal ?? "")}
                                                onChange={e => updateWePropertyValue(prop.key, e.target.value)}
                                            />
                                        </label>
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
            )}

            {activeTab === "looks" && (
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
                            <Tooltip key={preset.id} text={lookTooltips[preset.id] || preset.label}>
                                {tooltipProps => (
                                    <button
                                        {...tooltipProps}
                                        type="button"
                                        className="vc-vw-look-btn"
                                        onClick={() => {
                                            applyFilterValues(preset.filters);
                                            handleVisualSettingChange();
                                            const title = lookTitles[preset.id] || preset.label;
                                            showToast({ text: `${t("Applied look", "\u0110\u00E3 \u00E1p d\u1EE5ng")}: ${title}`, variant: "success" });
                                        }}
                                    >
                                        <span className="vc-vw-look-title">{lookTitles[preset.id] || preset.label}</span>
                                        <span className="vc-vw-look-hint">{lookHints[preset.id] || t("Preset", "M\u1EABu c\u00F3 s\u1EB5n")}</span>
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
                                            syncSceneFrameState();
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
                                            syncSceneFrameState();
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
            )}

            <div className="vc-vw-footer">
                <span className="vc-vw-footer-meta">
                    VideoWallpaper + Liquid Glass+ | {gpuAdapterSummary || "WebWallGL Engine (MIT)"}{isSoftwareWebGl ? t(" [Software GPU]", " [GPU ph\u1EA7n m\u1EC1m]") : ""}
                </span>
            </div>
        </div>
    );
}

const settings = definePluginSettings({
    videoUrl: {
        type: OptionType.STRING,
        description: "Direct URL to the looping video file (mp4/webm) for Dark mode and fallback",
        default: DEFAULT_VIDEO_URL,
        onChange: () => {
            activePresetId = null;
            void clearWeOverride(true);
            apply();
        }
    },
    lightVideoUrl: {
        type: OptionType.STRING,
        description: "Optional separate video URL when Discord is in Light theme (leave empty to reuse main video)",
        default: "",
        onChange: () => {
            activePresetId = null;
            void clearWeOverride(true);
            apply();
        }
    },
    brightness: {
        type: OptionType.SLIDER,
        description: "Video brightness (lower values improve text legibility over glass)",
        markers: [0.25, 0.4, 0.55, 0.7, 0.85, 1.0, 1.15],
        default: 0.7,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    contrast: {
        type: OptionType.SLIDER,
        description: "Video contrast",
        markers: [0.75, 0.9, 1.0, 1.1, 1.25, 1.4],
        default: 1.0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    saturate: {
        type: OptionType.SLIDER,
        description: "Video color saturation (0 = monochrome, 1.05 = natural vivid)",
        markers: [0, 0.5, 0.85, 1.05, 1.3, 1.6],
        default: 1.05,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    hueRotate: {
        type: OptionType.SLIDER,
        description: "Hue shift (0 to 360 deg) to harmonize with your accent color",
        markers: [0, 60, 120, 180, 240, 300, 360],
        default: 0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    blur: {
        type: OptionType.SLIDER,
        description: "Pre-blur on the video (px) for a softer ambient backdrop",
        markers: [0, 2, 4, 8, 12, 16, 20],
        default: 0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    videoOpacity: {
        type: OptionType.SLIDER,
        description: "Video layer opacity (lower values blend the static wallpaper underneath)",
        markers: [0.2, 0.4, 0.6, 0.8, 1.0],
        default: 1.0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    tintOpacity: {
        type: OptionType.SLIDER,
        description: "Adaptive dark/light scrim over the video for extra readability",
        markers: [0, 0.1, 0.2, 0.35, 0.5, 0.6],
        default: 0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    vignette: {
        type: OptionType.SLIDER,
        description: "Subtle radial vignette around screen edges so sidebars and dock pop",
        markers: [0, 0.12, 0.24, 0.36, 0.5, 0.65],
        default: 0.18,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    playbackRate: {
        type: OptionType.SLIDER,
        description: "Playback speed (0.5x to 0.8x creates a calm ambient slow-motion loop)",
        markers: [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0],
        default: 1.0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    wallpaperVolume: {
        type: OptionType.SLIDER,
        description: "Background wallpaper audio volume (0 = muted default)",
        markers: [0, 0.15, 0.35, 0.6, 1.0],
        default: 0,
        stickToMarkers: false,
        onChange: updatePlaybackState
    },
    scale: {
        type: OptionType.SLIDER,
        description: "Zoom / overscan crop (useful for hiding black bars or corner watermarks)",
        markers: [1.0, 1.05, 1.1, 1.15, 1.25],
        default: 1.0,
        stickToMarkers: false,
        onChange: handleVisualSettingChange
    },
    mirror: {
        type: OptionType.BOOLEAN,
        description: "Mirror video horizontally (useful to position focal subjects away from sidebars)",
        default: false,
        onChange: handleVisualSettingChange
    },
    fitMode: {
        type: OptionType.SELECT,
        description: "How the video fills the Discord window",
        options: [
            { label: "Cover - Full Screen (Recommended)", value: "cover", default: true },
            { label: "Contain - Fit Inside (Ambient Glow)", value: "contain" },
            { label: "Stretch - Fill Exact Bounds", value: "fill" }
        ],
        onChange: handleVisualSettingChange
    },
    objectPosition: {
        type: OptionType.SELECT,
        description: "Focal alignment when cropping with Cover fit mode",
        options: [
            { label: "Center", value: "center", default: true },
            { label: "Top", value: "top" },
            { label: "Bottom", value: "bottom" },
            { label: "Left", value: "left" },
            { label: "Right", value: "right" }
        ],
        onChange: handleVisualSettingChange
    },
    fadeTransition: {
        type: OptionType.BOOLEAN,
        description: "Smoothly fade in the video over the static wallpaper once buffered",
        default: true,
        onChange: apply
    },
    pauseWhenUnfocused: {
        type: OptionType.BOOLEAN,
        description: "Automatically pause video playback when Discord is unfocused or minimized",
        default: true,
        onChange: updatePlaybackState
    },
    pauseDuringFullscreen: {
        type: OptionType.BOOLEAN,
        description: "Automatically pause background video when watching a fullscreen stream or video",
        default: true,
        onChange: updatePlaybackState
    },
    pauseDuringStreamerMode: {
        type: OptionType.BOOLEAN,
        description: "Automatically pause background wallpaper when Discord Streamer Mode is active",
        default: false,
        onChange: updatePlaybackState
    },
    respectReducedMotion: {
        type: OptionType.BOOLEAN,
        description: "Pause video playback when Discord or OS Reduce Motion is enabled",
        default: true,
        onChange: updatePlaybackState
    },
    paused: {
        type: OptionType.BOOLEAN,
        description: "Manually pause the video wallpaper",
        default: false,
        onChange: updatePlaybackState
    },
    weAutoSync: {
        type: OptionType.BOOLEAN,
        description: "Auto-sync wallpaper whenever your active Wallpaper Engine wallpaper changes",
        default: false,
        onChange: () => {
            syncWeAutoWatcher();
            if (settings.store.weAutoSync) {
                void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
            }
        }
    },
    weAllowScenePreview: {
        type: OptionType.BOOLEAN,
        description: "Allow syncing Scene / Web Wallpaper Engine wallpapers (real-time WebGL engine or preview fallback)",
        default: true
    },
    weSceneMode: {
        type: OptionType.SELECT,
        description: "How Shader / Interactive Scene wallpapers are rendered inside Discord",
        options: [
            { label: "Live WebGL - Interactive Shaders & Motion (Recommended)", value: "webgl", default: true },
            { label: "Living 4K - Low-CPU Embedded MP4 / Artwork Motion", value: "living" },
            { label: "Animated Loop - preview.gif Animation", value: "animated" },
            { label: "Static 4K - Full-Res Artwork Only", value: "static" }
        ],
        onChange: () => {
            if (activeWeOverride) void reapplyCurrentWeWallpaper(true);
        }
    },
    webglFps: {
        type: OptionType.SELECT,
        description: "Frame rate limit for Live WebGL & Web wallpapers (lower FPS reduces GPU load)",
        options: [
            { label: "60 FPS (Smooth)", value: 60, default: true },
            { label: "30 FPS (Balanced GPU)", value: 30 },
            { label: "15 FPS (Power Saver)", value: 15 }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglRenderScale: {
        type: OptionType.SELECT,
        description: "Internal rendering scale (DPR) for Live WebGL Scene wallpapers",
        options: [
            { label: "Auto (Display DPR)", value: 0, default: true },
            { label: "1.0x (Standard HD)", value: 1 },
            { label: "0.75x (Eco Performance)", value: 0.75 },
            { label: "1.5x (Sharp HiDPI)", value: 1.5 },
            { label: "2.0x (Ultra Crisp)", value: 2 }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglVideoTexScale: {
        type: OptionType.SELECT,
        description: "Resolution scale for embedded video textures inside WebGL Scene wallpapers",
        options: [
            { label: "Auto (Adaptive)", value: 0, default: true },
            { label: "1.0x (Original Quality)", value: 1 },
            { label: "0.75x (Balanced VRAM)", value: 0.75 },
            { label: "0.5x (Half Resolution Eco)", value: 0.5 }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglParticles: {
        type: OptionType.SELECT,
        description: "Particle density for Live WebGL Scene wallpapers (snow, embers, bokeh)",
        options: [
            { label: "High (Original)", value: "high", default: true },
            { label: "Medium", value: "medium" },
            { label: "Low", value: "low" },
            { label: "Off", value: "off" }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglPostProcessing: {
        type: OptionType.SELECT,
        description: "Bloom & post-processing shader quality for Live WebGL Scene wallpapers",
        options: [
            { label: "High (Full Effects)", value: "high", default: true },
            { label: "Medium", value: "medium" },
            { label: "Low", value: "low" },
            { label: "Off (Fastest)", value: "off" }
        ],
        onChange: () => syncSceneFrameState()
    },
    webglAntiAliasing: {
        type: OptionType.SELECT,
        description: "Anti-aliasing mode for Live WebGL Scene wallpapers",
        options: [
            { label: "Off (Fastest)", value: "off", default: true },
            { label: "FXAA (Smooth Edges)", value: "fxaa" },
            { label: "MSAA 2x (Crisp Geometry)", value: "msaa2" }
        ],
        onChange: () => syncSceneFrameState()
    },
    weSyncAccentColor: {
        type: OptionType.BOOLEAN,
        description: "Sync Liquid Glass+ accent color (--dapple-accent) from each wallpaper's WE schemecolor",
        default: true,
        onChange: syncDynamicAccent
    },
    weAudioSync: {
        type: OptionType.BOOLEAN,
        description: "Capture real Windows desktop audio via Rust WASAPI loopback for audio-reactive scenes",
        default: true,
        onChange: () => {
            void syncAudioSidecarState(true);
        }
    },
    weMediaSync: {
        type: OptionType.BOOLEAN,
        description: "Forward Spotify / Discord Now Playing track, album cover, and playback state to WE wallpapers",
        default: true,
        onChange: () => pushCurrentMediaSnapshot(true)
    },
    weRotationMinutes: {
        type: OptionType.SELECT,
        description: "Automatically rotate across your Wallpaper Engine library on a timer",
        options: [
            { label: "Off (Manual)", value: 0, default: true },
            { label: "Every 15 Minutes", value: 15 },
            { label: "Every 30 Minutes", value: 30 },
            { label: "Every 1 Hour", value: 60 },
            { label: "Every 3 Hours", value: 180 }
        ],
        onChange: syncWeRotationTimer
    },
    weRotationShuffle: {
        type: OptionType.BOOLEAN,
        description: "Pick random non-repeating wallpapers when auto-rotating",
        default: true
    },
    parallaxDepth: {
        type: OptionType.SLIDER,
        description: "Subtle 3D mouse-driven depth parallax for background wallpapers (0 = off, best GPU performance)",
        markers: [0, 0.5, 1.0, 1.5, 2.5, 3.5],
        default: 0,
        stickToMarkers: false,
        onChange: () => {
            if (Number(settings.store.parallaxDepth) <= 0) kickParallaxLoop(0, 0);
            handleVisualSettingChange();
        }
    },
    cursorFx: {
        type: OptionType.SELECT,
        description: "Optical cursor feedback overlay over Discord",
        options: [
            { label: "Optical Click Ripple", value: "ripple", default: true },
            { label: "Luminous Comet Trail", value: "trail" },
            { label: "Ripple + Comet Trail", value: "both" },
            { label: "Off", value: "off" }
        ],
        onChange: () => {
            const m = settings.store.cursorFx;
            if (m !== "trail" && m !== "both") {
                fxTrailPoints.length = 0;
                fxBurstRings.length = 0;
                document.getElementById(FX_CANVAS_ID)?.remove();
            }
        }
    },
    liveUiGuard: {
        type: OptionType.BOOLEAN,
        description: "Auto-throttle WebGL scene FPS briefly during Discord main-thread stalls or fast scrolling",
        default: true
    },
    dominantAccentFallback: {
        type: OptionType.BOOLEAN,
        description: "Extract vibrant Liquid Glass accent color via Rust WASM from wallpaper frames when WE schemecolor is missing",
        default: true,
        onChange: syncDynamicAccent
    },
    glassMaterial: {
        type: OptionType.SELECT,
        description: "Apple Liquid Glass surface material: Regular (readability-first frosted lens) or Clear (high-transparency media glass)",
        options: [
            { label: "Regular - Balanced Frosted Lens (Recommended)", value: "regular", default: true },
            { label: "Clear - High-Transparency Media Glass", value: "clear" }
        ],
        onChange: syncGlassMaterialVars
    },
    enableSdfRefraction: {
        type: OptionType.BOOLEAN,
        description: "Enable Rust WASM SVG edge-refraction lenses on glass pills and menus (disabling greatly improves GPU performance)",
        default: false,
        onChange: () => {
            if (settings.store.enableSdfRefraction) {
                void ensureSdfSvgLenses();
            } else {
                sdfLensesInjected = false;
                document.getElementById(SDF_SVG_ID)?.remove();
                syncGlassMaterialVars();
            }
        }
    },
    enableClickRipple: {
        type: OptionType.BOOLEAN,
        description: "Show a tactile chromatic shockwave ripple on Discord UI & Control Deck clicks",
        default: true
    },
    weMonitor: {
        type: OptionType.STRING,
        description: "Target Wallpaper Engine monitor ID (leave as 'auto' or set e.g. Monitor0, Monitor1)",
        default: "auto"
    },
    weCustomPath: {
        type: OptionType.STRING,
        description: "Optional custom path to Wallpaper Engine folder or config.json (leave blank for Steam auto-detect)",
        default: ""
    },
    standaloneGlassShell: {
        type: OptionType.SELECT,
        description: "Built-in Liquid Glass UI transparency when no external glass theme (Dapple / LiquidGlass-Plus) is enabled",
        options: [
            { label: "Auto - Enable automatically when no transparent theme is active (Recommended)", value: "auto", default: true },
            { label: "Force On - Always apply built-in frosted glass panels", value: "on" },
            { label: "Off - Wallpaper only (use your own custom theme)", value: "off" }
        ],
        onChange: () => {
            syncStandaloneShellState();
            notifyUi();
        }
    },
    uiLanguage: {
        type: OptionType.SELECT,
        description: "Control Deck interface & hover guide language (Auto follows Discord locale, or force English / Ti\u1EBFng Vi\u1EC7t)",
        options: [
            { label: "Auto (System / Discord Locale)", value: "auto", default: true },
            { label: "English", value: "en" },
            { label: "Ti\u1EBFng Vi\u1EC7t (Vietnamese)", value: "vi" }
        ],
        onChange: () => {
            notifyUi();
        }
    }
});

localizeSettingDefs();

function handleMediaStoreChange() {
    pushCurrentMediaSnapshot(false);
}

export default definePlugin({
    name: "VideoWallpaper",
    get description() {
        return getUiLang() === "vi"
            ? "Ph\u00E1t video, \u1EA3nh \u0111\u1ED9ng ho\u1EB7c scene Wallpaper Engine ph\u00EDa sau Discord k\u00E8m l\u1EDBp K\u00EDnh \u0110\u1ED9c L\u1EADp, b\u1ED9 l\u1ECDc quang h\u1ECDc v\u00E0 t\u1EF1 t\u1EA1m d\u1EEBng th\u00F4ng minh"
            : "Plays a looping remote, local, or Wallpaper Engine video/preview behind Discord with optical controls, library presets, and smart auto-pause";
    },
    authors: [{ name: "talya1412", id: 935942283214344302n }],
    settings,
    settingsAboutComponent: VideoWallpaperControlDeck,
    commands: [
        {
            name: "wallpaper",
            description: "Inspect or control VideoWallpaper & Wallpaper Engine live playback / Xem ho\u1EB7c \u0111i\u1EC1u khi\u1EC3n VideoWallpaper & Wallpaper Engine",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [
                {
                    name: "action",
                    description: "Action to run / Thao t\u00E1c c\u1EA7n ch\u1EA1y (status, pause, resume, sync, webgl, living, animated, static)",
                    type: ApplicationCommandOptionType.STRING,
                    required: true,
                    choices: [
                        { label: "Status / Tr\u1EA1ng th\u00E1i", name: "Status / Tr\u1EA1ng th\u00E1i", value: "status" },
                        { label: "Pause / T\u1EA1m d\u1EEBng", name: "Pause / T\u1EA1m d\u1EEBng", value: "pause" },
                        { label: "Resume / Ph\u00E1t ti\u1EBFp", name: "Resume / Ph\u00E1t ti\u1EBFp", value: "resume" },
                        { label: "Sync Wallpaper Engine / \u0110\u1ED3ng b\u1ED9", name: "Sync Wallpaper Engine / \u0110\u1ED3ng b\u1ED9", value: "sync" },
                        { label: "Next Wallpaper / H\u00ECnh n\u1EC1n k\u1EBF ti\u1EBFp", name: "Next Wallpaper / H\u00ECnh n\u1EC1n k\u1EBF ti\u1EBFp", value: "next" },
                        { label: "Mode: Live WebGL / Ch\u1EBF \u0111\u1ED9 Live WebGL", name: "Mode: Live WebGL / Ch\u1EBF \u0111\u1ED9 Live WebGL", value: "webgl" },
                        { label: "Mode: Living 4K / Ch\u1EBF \u0111\u1ED9 Living 4K", name: "Mode: Living 4K / Ch\u1EBF \u0111\u1ED9 Living 4K", value: "living" },
                        { label: "Mode: GIF Loop / Ch\u1EBF \u0111\u1ED9 GIF l\u1EB7p", name: "Mode: GIF Loop / Ch\u1EBF \u0111\u1ED9 GIF l\u1EB7p", value: "animated" },
                        { label: "Mode: Still 4K / Ch\u1EBF \u0111\u1ED9 \u1EA3nh t\u0129nh 4K", name: "Mode: Still 4K / Ch\u1EBF \u0111\u1ED9 \u1EA3nh t\u0129nh 4K", value: "static" }
                    ]
                }
            ],
            execute(args, ctx) {
                const action = findOption<string>(args, "action", "status");
                if (action === "pause") {
                    settings.store.paused = true;
                    updatePlaybackState();
                    sendBotMessage(ctx.channel.id, { content: "VideoWallpaper paused." });
                    return;
                }
                if (action === "resume") {
                    settings.store.paused = false;
                    updatePlaybackState();
                    sendBotMessage(ctx.channel.id, { content: "VideoWallpaper resumed." });
                    return;
                }
                if (action === "sync") {
                    void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                    sendBotMessage(ctx.channel.id, { content: "Syncing active Wallpaper Engine wallpaper..." });
                    return;
                }
                if (action === "next") {
                    void rotateNextWeWallpaper(false);
                    sendBotMessage(ctx.channel.id, { content: "Switching to next Wallpaper Engine wallpaper..." });
                    return;
                }
                if (action === "webgl" || action === "living" || action === "animated" || action === "static") {
                    settings.store.weSceneMode = action;
                    if (activeWeOverride) void reapplyCurrentWeWallpaper(false);
                    sendBotMessage(ctx.channel.id, { content: `Switched Wallpaper Engine scene mode to \`${action}\`.` });
                    return;
                }
                const snap = getSnapshot();
                const title = localizeRuntime(snap.weOverride?.title || snap.localMeta?.name || "Custom Video URL");
                const fpsPart = snap.liveFps != null ? ` @ ${snap.liveFps} FPS` : "";
                const resPart = snap.resolution ? ` (${snap.resolution})` : "";
                const audioPart = snap.audioSyncRunning ? ` | ${tr(getUiLang(), "WASAPI Audio: ON", "\u00C2m thanh WASAPI: B\u1EACT")}` : "";
                sendBotMessage(ctx.channel.id, {
                    content: `**VideoWallpaper**: \`${title}\`${resPart}${fpsPart} - ${localizeStatusDetail(snap.detail, getUiLang())}${audioPart}`
                });
            }
        }
    ],

    toolboxActions() {
        const { paused, pauseWhenUnfocused, weAutoSync } = settings.use(["paused", "pauseWhenUnfocused", "weAutoSync"]);
        const snap = getSnapshot();

        return (
            <>
                <Menu.MenuCheckboxItem
                    id="video-wallpaper-pause-toggle"
                    label={localizeRuntime("Pause Video Wallpaper")}
                    checked={paused}
                    action={() => {
                        settings.store.paused = !paused;
                        updatePlaybackState();
                    }}
                />
                <Menu.MenuCheckboxItem
                    id="video-wallpaper-unfocus-toggle"
                    label={localizeRuntime("Auto-Pause When Unfocused")}
                    checked={pauseWhenUnfocused}
                    action={() => {
                        settings.store.pauseWhenUnfocused = !pauseWhenUnfocused;
                        updatePlaybackState();
                    }}
                />
                <Menu.MenuCheckboxItem
                    id="video-wallpaper-we-autosync-toggle"
                    label={localizeRuntime("Auto-Sync Wallpaper Engine")}
                    checked={weAutoSync}
                    action={() => {
                        const next = !weAutoSync;
                        settings.store.weAutoSync = next;
                        syncWeAutoWatcher();
                        if (next) void syncFromWallpaperEngine({ silent: false, forceRefresh: true });
                    }}
                />
                <Menu.MenuItem
                    id="video-wallpaper-we-sync-now"
                    label={localizeRuntime("Sync from Wallpaper Engine")}
                    action={() => void syncFromWallpaperEngine({ silent: false, forceRefresh: true })}
                />
                <Menu.MenuItem
                    id="video-wallpaper-we-next"
                    label={localizeRuntime("Next Wallpaper Engine Scene")}
                    action={() => void rotateNextWeWallpaper(false)}
                />
                {snap.library.length > 0 && (
                    <Menu.MenuItem id="video-wallpaper-presets" label={localizeRuntime("Saved Video Wallpapers")}>
                        {snap.library.map(item => (
                            <Menu.MenuRadioItem
                                key={item.id}
                                id={`vw-preset-${item.id}`}
                                group="vw-preset-group"
                                label={item.name}
                                checked={snap.activePresetId === item.id}
                                action={() => void activateLibraryPreset(item)}
                            />
                        ))}
                    </Menu.MenuItem>
                )}
            </>
        );
    },

    start() {
        isPluginRunning = true;
        reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        reducedMotionQuery.addEventListener("change", updatePlaybackState);

        WindowStore.addChangeListener(updatePlaybackState);
        ThemeStore.addChangeListener(apply);
        AccessibilityStore.addChangeListener(updatePlaybackState);
        StreamerModeStore?.addChangeListener?.(updatePlaybackState);
        SpotifyStore?.addChangeListener?.(handleMediaStoreChange);
        PresenceStore?.addChangeListener?.(handleMediaStoreChange);
        document.addEventListener("visibilitychange", handleVisibilityOrFocusSync);
        document.addEventListener("fullscreenchange", updatePlaybackState);
        document.addEventListener("focusin", handleFocusInForHandback, true);
        document.addEventListener("focusout", handleFocusOutForHandback, true);
        document.addEventListener("keydown", handleKeyUseForHandback, true);
        window.addEventListener("resize", handleWindowResize);
        window.addEventListener("message", handleWebFrameMessage);
        window.addEventListener("mousemove", handlePointerMoveForScene, { passive: true });
        window.addEventListener("mousedown", handlePointerDownForScene, { capture: true, passive: true });
        window.addEventListener("mouseup", handlePointerUpForScene, { capture: true, passive: true });
        window.addEventListener("wheel", handleWheelForScene, { capture: true, passive: true });
        document.addEventListener("mouseleave", handlePointerLeaveForScene);
        window.addEventListener("blur", handlePointerLeaveForScene);
        startLongTaskGuard();

        mediaSyncTimer = window.setInterval(() => {
            if (!isPluginRunning || currentActiveKind !== "web" || cachedPaused || !settings.store.weMediaSync) return;
            pushCurrentMediaSnapshot(false);
            if (!SpotifyStore?.getTrack?.()) {
                void refreshNativeSmtcCache();
            }
        }, 1800);

        occlusionTimer = window.setInterval(pollOverlayOcclusion, 1000);

        void Native?.warmVideoWallpaperRuntime?.(settings.store.weCustomPath);
        void loadStoredData();

        const init = () => {
            if (!isPluginRunning) return;
            cachedVw = window.innerWidth || 1;
            cachedVh = window.innerHeight || 1;
            window.setTimeout(() => {
                if (isPluginRunning) detectGpuAdapterOnce();
            }, 1400);
            syncGlassMaterialVars();
            if (settings.store.enableSdfRefraction) void ensureSdfSvgLenses();
            syncWeAutoWatcher();
            syncWeRotationTimer();
            void syncAudioSidecarState(true);
        };

        if (document.body) init();
        else document.addEventListener("DOMContentLoaded", init, { once: true });
    },

    stop: cleanup
});
