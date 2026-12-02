/*
 * Equicord UserPlugin: VideoWallpaper (Bilingual EN / VI Localization)
 * SPDX-License-Identifier: GPL-3.0-or-later
 * All Vietnamese strings are encoded as \uXXXX escapes for the pure-ASCII CI check.
 */

import { sendBotMessage as sendBotMessageRaw } from "@api/Commands";
import { showToast as showToastRaw } from "@webpack/common";
import type { UiLang } from "./vwTypes";

let langPreferenceGetter: () => string = () => "auto";

export function setUiLangResolver(getter: () => string) {
    langPreferenceGetter = getter;
}

export function getUiLang(): UiLang {
    let pref = "auto";
    try {
        pref = langPreferenceGetter() || "auto";
    } catch {
        pref = "auto";
    }
    if (pref === "vi") return "vi";
    if (pref === "en") return "en";
    const docLang = typeof document !== "undefined" ? (document.documentElement?.lang || "") : "";
    const navLang = typeof navigator !== "undefined" ? (navigator.language || "") : "";
    return /^vi\b/i.test(docLang) || /^vi\b/i.test(navLang) ? "vi" : "en";
}

export function tr(lang: UiLang, en: string, vi: string): string {
    return lang === "vi" ? vi : en;
}

type ViSettingDefs = Record<string, { d: string; o?: Record<string, string>; }>;
let viSettingsCache: ViSettingDefs | undefined;

function getViSettings(): ViSettingDefs {
    return viSettingsCache || (viSettingsCache = {
    videoUrl: { d: "Link video l\u1EB7p (mp4/webm/ogg) d\u00F9ng cho ch\u1EBF \u0111\u1ED9 T\u1ED1i v\u00E0 l\u00E0m d\u1EF1 ph\u00F2ng" },
    lightVideoUrl: { d: "Link video ri\u00EAng khi Discord \u1EDF giao di\u1EC7n S\u00E1ng (\u0111\u1EC3 tr\u1ED1ng s\u1EBD d\u00F9ng chung video ch\u00EDnh)" },
    performanceProfile: { d: "C\u1EA5u h\u00ECnh \u0111\u1ED3 h\u1ECDa / GPU h\u1EE3p nh\u1EA5t (t\u1EF1 \u0111\u1ED3ng ch\u1EC9nh FPS, \u0111\u1ED9 ph\u00E2n gi\u1EA3i WebGL, h\u1EA1t & shader)", o: {
        "performance": "Ti\u1EBFt ki\u1EC7m (15 FPS - Nh\u1EB9 GPU/Pin nh\u1EA5t)",
        "balanced": "C\u00E2n b\u1EB1ng (30 FPS - M\u01B0\u1EE3t v\u00E0 M\u00E1t, Khuy\u00EAn d\u00F9ng)",
        "ultra": "Si\u00EAu n\u00E9t (60 FPS - \u0110\u1ED9 ph\u00E2n gi\u1EA3i & hi\u1EC7u \u1EE9ng t\u1ED1i \u0111a)",
        "custom": "T\u00F9y ch\u1EC9nh (Gi\u1EEF c\u00E1c thanh tr\u01B0\u1EE3t n\u00E2ng cao)"
    } },
    motionPreset: { d: "Ch\u1EBF \u0111\u1ED9 Chuy\u1EC3n \u0111\u1ED9ng & Quang h\u1ECDc K\u00EDnh h\u1EE3p nh\u1EA5t (parallax, g\u1EE3n s\u00F3ng click, v\u1EC7t s\u00E1ng & kh\u00FAc x\u1EA1 SDF)", o: {
        "off": "T\u1EAFt (K\u00EDnh t\u0129nh s\u1EAFc n\u00E9t)",
        "minimal": "T\u1ED1i gi\u1EA3n (Ch\u1EC9 g\u1EE3n s\u00F3ng khi click)",
        "prism": "Prism (Parallax nh\u1EB9 + g\u1EE3n s\u00F3ng quang h\u1ECDc, Khuy\u00EAn d\u00F9ng)",
        "vivid": "R\u1EF1c r\u1EE1 (Parallax \u0111\u1EA7y \u0111\u1EE7 + V\u1EC7t sao ch\u1ED5i + Kh\u00FAc x\u1EA1 WASM SDF)"
    } },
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
    weSyncAccentColor: { d: "\u0110\u1ED3ng b\u1ED9 m\u00E0u nh\u1EA5n Liquid Glass+ (--lg-accent) theo schemecolor c\u1EE7a t\u1EEBng h\u00ECnh n\u1EC1n WE" },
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
    weRotationFavoritesOnly: { d: "Ch\u1EC9 xoay v\u00F2ng trong c\u00E1c h\u00ECnh n\u1EC1n Wallpaper Engine \u0111\u00E3 g\u1EAFn sao y\u00EAu th\u00EDch" },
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
    glassAccentMode: { d: "T\u1EF1 \u0111\u1ED9ng l\u1EA5y m\u00E0u nh\u1EA5n t\u1EEB Wallpaper Engine ho\u1EB7c t\u1EF1 ch\u1ECDn m\u00E0u Liquid Glass+", o: {
        "auto": "T\u1EF1 \u0111\u1ED9ng (Khuy\u00EAn d\u00F9ng)",
        "custom": "T\u00F9y ch\u1ECDn"
    } },
    customGlassAccent: { d: "M\u00E0u nh\u1EA5n Liquid Glass+ t\u00F9y ch\u1ECDn theo \u0111\u1ECBnh d\u1EA1ng #RRGGBB" },
    glassPanelGap: { d: "Kho\u1EA3ng c\u00E1ch gi\u1EEFa c\u00E1c khung k\u00EDnh Liquid Glass+ (pixel)" },
    glassPanelCorners: { d: "B\u00E1n k\u00EDnh g\u00F3c c\u1EE7a c\u00E1c khung k\u00EDnh Liquid Glass+ (pixel)" },
    enableSdfRefraction: { d: "B\u1EADt th\u1EA5u k\u00EDnh kh\u00FAc x\u1EA1 vi\u1EC1n SVG (Rust WASM) tr\u00EAn c\u00E1c vi\u00EAn k\u00EDnh v\u00E0 menu (t\u1EAFt s\u1EBD c\u1EA3i thi\u1EC7n hi\u1EC7u n\u0103ng GPU r\u00F5 r\u1EC7t)" },
    enableClickRipple: { d: "Hi\u1EC7n g\u1EE3n s\u00F3ng s\u1ED1c m\u00E0u khi click tr\u00EAn giao di\u1EC7n Discord & Control Deck" },
    weMonitor: { d: "ID m\u00E0n h\u00ECnh Wallpaper Engine c\u1EA7n d\u00F9ng (\u0111\u1EC3 'auto' ho\u1EB7c nh\u1EADp v\u00ED d\u1EE5 Monitor0, Monitor1)" },
    weCustomPath: { d: "\u0110\u01B0\u1EDDng d\u1EABn t\u00F9y ch\u1ECDn t\u1EDBi th\u01B0 m\u1EE5c Wallpaper Engine ho\u1EB7c config.json (\u0111\u1EC3 tr\u1ED1ng \u0111\u1EC3 t\u1EF1 d\u00F2 theo Steam)" },
    extraScanPaths: { d: "C\u00E1c th\u01B0 m\u1EE5c ho\u1EB7c file media t\u00F9y ch\u1ECDn c\u1EA7n qu\u00E9t th\u00EAm (ng\u0103n c\u00E1ch b\u1EB1ng ';' ho\u1EB7c xu\u1ED1ng d\u00F2ng)" },
    crawlAllUserPaths: { d: "C\u00E0o to\u00E0n b\u1ED9 th\u01B0 m\u1EE5c ng\u01B0\u1EDDi d\u00F9ng (Videos, Pictures, Downloads, Desktop, OneDrive, Lively/Sucrose) \u0111\u1EC3 t\u00ECm video/\u1EA3nh l\u00E0m h\u00ECnh n\u1EC1n" },
    standaloneGlassShell: { d: "\u0110\u1ED9 trong su\u1ED1t k\u00EDnh Liquid Glass t\u00EDch h\u1EE3p khi kh\u00F4ng d\u00F9ng theme k\u00EDnh b\u00EAn ngo\u00E0i", o: {
        "auto": "T\u1EF1 \u0111\u1ED9ng - T\u1EF1 b\u1EADt khi kh\u00F4ng c\u00F3 theme trong su\u1ED1t n\u00E0o (Khuy\u00EAn d\u00F9ng)",
        "on": "Lu\u00F4n b\u1EADt - Lu\u00F4n d\u00F9ng c\u00E1c khung k\u00EDnh m\u1EDD t\u00EDch h\u1EE3p",
        "off": "T\u1EAFt - Ch\u1EC9 hi\u1EC7n h\u00ECnh n\u1EC1n (d\u00F9ng theme ri\u00EAng c\u1EE7a b\u1EA1n)"
    } },
    uiLanguage: { d: "Ng\u00F4n ng\u1EEF giao di\u1EC7n Control Deck & h\u01B0\u1EDBng d\u1EABn khi tr\u1ECF chu\u1ED9t (T\u1EF1 \u0111\u1ED9ng theo ng\u00F4n ng\u1EEF Discord, ho\u1EB7c ch\u1ECDn English / Ti\u1EBFng Vi\u1EC7t)", o: {
        "auto": "T\u1EF1 \u0111\u1ED9ng (Theo h\u1EC7 th\u1ED1ng / Discord)",
        "en": "English",
        "vi": "Ti\u1EBFng Vi\u1EC7t"
    } },
    autoCheckUpdates: { d: "T\u1EF1 \u0111\u1ED9ng ki\u1EC3m tra b\u1EA3n c\u1EADp nh\u1EADt VideoWallpaper & Liquid Glass+ t\u1EEB GitHub khi kh\u1EDFi \u0111\u1ED9ng Discord" },
    autoInstallUpdates: { d: "T\u1EF1 \u0111\u1ED9ng t\u1EA3i v\u1EC1, build l\u1EA1i Equicord v\u00E0 kh\u1EDFi \u0111\u1ED9ng l\u1EA1i Discord ngay khi ph\u00E1t hi\u1EC7n c\u1EADp nh\u1EADt m\u1EDBi" },
    equicordDir: { d: "\u0110\u01B0\u1EDDng d\u1EABn th\u01B0 m\u1EE5c m\u00E3 ngu\u1ED3n Equicord / Vencord tr\u00EAn m\u00E1y \u0111\u1EC3 auto-update build l\u1EA1i (\u0111\u1EC3 tr\u1ED1ng \u0111\u1EC3 t\u1EF1 d\u00F2)" }
    });
}

export const VI_SETTINGS: ViSettingDefs = new Proxy({} as ViSettingDefs, {
    get: (_target, key) => getViSettings()[String(key)],
    has: (_target, key) => String(key) in getViSettings(),
    ownKeys: () => Reflect.ownKeys(getViSettings()),
    getOwnPropertyDescriptor: (_target, key) => {
        const value = getViSettings()[String(key)];
        return value ? { configurable: true, enumerable: true, value } : undefined;
    }
});

let viExactCache: Record<string, string> | undefined;
function getViExact(): Record<string, string> {
    return viExactCache || (viExactCache = {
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
    "Local video could not be decoded. Try an H.264 MP4 or VP9 WebM file.": "Kh\u00F4ng gi\u1EA3i m\u00E3 \u0111\u01B0\u1EE3c video n\u1ED9i b\u1ED9. H\u00E3y th\u1EED file MP4 H.264, WebM VP9 ho\u1EB7c Ogg.",
    "Local video could not be decoded. Try an H.264 MP4, VP9 WebM, or Ogg file.": "Kh\u00F4ng gi\u1EA3i m\u00E3 \u0111\u01B0\u1EE3c video n\u1ED9i b\u1ED9. H\u00E3y th\u1EED file MP4 H.264, WebM VP9 ho\u1EB7c Ogg.",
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
    "Saved Video Wallpapers": "H\u00ECnh n\u1EC1n video \u0111\u00E3 l\u01B0u",
    "Checking...": "\u0110ang ki\u1EC3m tra...",
    "Checking for updates...": "\u0110ang ki\u1EC3m tra c\u1EADp nh\u1EADt...",
    "Update available": "C\u00F3 b\u1EA3n c\u1EADp nh\u1EADt m\u1EDBi",
    "Up to date": "\u0110ang d\u00F9ng b\u1EA3n m\u1EDBi nh\u1EA5t",
    "Failed to check updates": "Kh\u00F4ng th\u1EC3 ki\u1EC3m tra c\u1EADp nh\u1EADt",
    "Downloading VideoWallpaper update & rebuilding Equicord...": "\u0110ang t\u1EA3i c\u1EADp nh\u1EADt VideoWallpaper v\u00E0 build l\u1EA1i Equicord...",
    "Update started. Discord will restart shortly.": "C\u1EADp nh\u1EADt \u0111\u00E3 b\u1EAFt \u0111\u1EA7u. Discord s\u1EBD kh\u1EDFi \u0111\u1ED9ng l\u1EA1i trong gi\u00E2y l\u00E1t.",
    "Update failed": "C\u1EADp nh\u1EADt th\u1EA5t b\u1EA1i"
    });
}

let viPatternsCache: Array<[RegExp, string]> | undefined;
function getViPatterns(): Array<[RegExp, string]> {
    return viPatternsCache || (viPatternsCache = [
    [/^Restored WE properties for (.+)$/, "\u0110\u00E3 kh\u00F4i ph\u1EE5c thu\u1ED9c t\u00EDnh WE cho $1"],
    [/^WebGL fallback for "(.+)": switched to (.+)$/, "WebGL kh\u00F4ng kh\u1EA3 d\u1EE5ng cho \"$1\": \u0111\u00E3 chuy\u1EC3n sang $2"],
    [/^Wallpaper "(.+)" has no supported video or preview asset$/, "H\u00ECnh n\u1EC1n \"$1\" kh\u00F4ng c\u00F3 video ho\u1EB7c \u1EA3nh preview \u0111\u01B0\u1EE3c h\u1ED7 tr\u1EE3"],
    [/^Synced WE: (.+) \((.+)\)$/, "\u0110\u00E3 \u0111\u1ED3ng b\u1ED9 WE: $1 ($2)"],
    [/^"(.+)" is a (\w+) wallpaper\. Enable Scene\/Web syncing or pick a WE Video wallpaper\.$/, "\"$1\" l\u00E0 h\u00ECnh n\u1EC1n $2. H\u00E3y b\u1EADt \u0111\u00F2ng b\u1ED9 Scene/Web ho\u1EB7c ch\u1ECDn h\u00ECnh n\u1EC1n WE d\u1EA1ng Video."],
    [/^Updated WE wallpaper: (.+)$/, "\u0110\u00E3 c\u1EADp nh\u1EADt h\u00ECnh n\u1EC1n WE: $1"],
    [/^Already synced: (.+)$/, "\u0110\u00E3 \u0111\u1ED3ng b\u1ED9 s\u1EB5n: $1"],
    [/^Wallpaper Engine sync error: (.+)$/, "L\u1ED7i \u0111\u1ED3ng b\u1ED9 Wallpaper Engine: $1"],
    [/^Loaded local video: (.+)$/, "\u0110\u00E3 n\u1EA1p video t\u1EEB m\u00E1y: $1"],
    [/^Saved preset: (.+)$/, "\u0110\u00E3 l\u01B0u preset: $1"],
    [/^Switched wallpaper: (.+)$/, "\u0110\u00E3 chuy\u1EC3n h\u00ECnh n\u1EC1n: $1"],
    [/^Exported (\d+) preset\(s\)$/, "\u0110\u00E3 xu\u1EA5t $1 preset"],
    [/^Imported (\d+) preset\(s\)$/, "\u0110\u00E3 nh\u1EADp $1 preset"],
    [/^Added to WE favorites: (.+)$/, "\u0110\u00E3 th\u00EAm v\u00E0o y\u00EAu th\u00EDch WE: $1"],
    [/^Removed from WE favorites: (.+)$/, "\u0110\u00E3 b\u1ECF kh\u1ECFi y\u00EAu th\u00EDch WE: $1"],
    [/^Switched Wallpaper Engine scene mode to `(.+)`\.$/, "\u0110\u00E3 chuy\u1EC3n ch\u1EBF \u0111\u1ED9 scene Wallpaper Engine sang `$1`."],
    [/^Applied downloaded wallpaper: (.+)$/, "\u0110\u00E3 \u00E1p d\u1EE5ng h\u00ECnh n\u1EC1n v\u1EEBa t\u1EA3i: $1"],
    [/^Update available: v(.+)$/, "C\u00F3 b\u1EA3n c\u1EADp nh\u1EADt m\u1EDBi: v$1"],
    [/^You are on the latest version \(v(.+)\)$/, "B\u1EA1n \u0111ang d\u00F9ng b\u1EA3n m\u1EDBi nh\u1EA5t (v$1)"],
    [/^Downloading & building v(.+)\.\.\. Discord will restart automatically\.$/, "\u0110ang t\u1EA3i v\u00E0 build v$1... Discord s\u1EBD t\u1EF1 kh\u1EDFi \u0111\u1ED9ng l\u1EA1i."],
    [/^Updated Theme\/Sidecar for v(.+)\. Set Equicord Folder in Settings to enable auto-rebuild\.$/, "\u0110\u00E3 c\u1EADp nh\u1EADt Theme/Sidecar l\u00EAn v$1. H\u00E3y ch\u1ECDn th\u01B0 m\u1EE5c Equicord trong C\u00E0i \u0111\u1EB7t \u0111\u1EC3 b\u1EADt t\u1EF1 build l\u1EA1i."]
    ]);
}

let statusDetailViCache: Record<string, string> | undefined;
function getStatusDetailVi(): Record<string, string> {
    return statusDetailViCache || (statusDetailViCache = {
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
    });
}

const LOCALIZATION_CACHE_LIMIT = 256;
const runtimeLocalizationCache = new Map<string, string>();
const statusLocalizationCache = new Map<string, string>();

function readLruCache(cache: Map<string, string>, key: string): string | undefined {
    if (!cache.has(key)) return undefined;
    const value = cache.get(key)!;
    cache.delete(key);
    cache.set(key, value);
    return value;
}

function writeLruCache(cache: Map<string, string>, key: string, value: string): string {
    if (cache.has(key)) cache.delete(key);
    else if (cache.size >= LOCALIZATION_CACHE_LIMIT) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(key, value);
    return value;
}

export function localizeStatusDetail(detail: string, lang: UiLang): string {
    const key = `${lang}\u0000${detail}`;
    const cached = readLruCache(statusLocalizationCache, key);
    if (cached !== undefined) return cached;
    const localized = lang === "vi"
        ? getStatusDetailVi()[detail] || localizeRuntimeForLang(detail, lang)
        : detail;
    return writeLruCache(statusLocalizationCache, key, localized);
}

function localizeRuntimeForLang(text: string, lang: UiLang): string {
    if (typeof text !== "string") return text;
    const key = `${lang}\u0000${text}`;
    const cached = readLruCache(runtimeLocalizationCache, key);
    if (cached !== undefined) return cached;
    let localized = text;
    if (lang === "en" && text === "Local video could not be decoded. Try an H.264 MP4 or VP9 WebM file.") {
        localized = "Local video could not be decoded. Try an H.264 MP4, VP9 WebM, or Ogg file.";
    } else if (text && lang === "vi") {
        const exact = getViExact()[text];
        if (exact) localized = exact;
        else {
            for (const [re, tpl] of getViPatterns()) {
                if (re.test(text)) {
                    localized = text.replace(re, tpl);
                    break;
                }
            }
        }
    }
    return writeLruCache(runtimeLocalizationCache, key, localized);
}

export function localizeRuntime(text: string): string {
    return localizeRuntimeForLang(text, getUiLang());
}

export function localizeSettingDefs(settingsObj: unknown) {
    const defs = (settingsObj as any)?.def as Record<string, any> | undefined;
    if (!defs) return;
    for (const [key, def] of Object.entries(defs)) {
        if (!def || def.__vwLocalized) continue;
        const enDesc = def.description;
        Object.defineProperty(def, "description", {
            configurable: true,
            enumerable: true,
            get: () => {
                if (getUiLang() !== "vi") return enDesc;
                const vi = getViSettings()[key];
                return vi?.d || enDesc;
            }
        });
        if (Array.isArray(def.options)) {
            for (const opt of def.options) {
                const enLabel = opt.label;
                Object.defineProperty(opt, "label", {
                    configurable: true,
                    enumerable: true,
                    get: () => {
                        if (getUiLang() !== "vi") return enLabel;
                        const viLabel = getViSettings()[key]?.o?.[String(opt.value)];
                        return viLabel || enLabel;
                    }
                });
            }
        }
        def.__vwLocalized = true;
    }
}

export type ToastOptions = Parameters<typeof showToastRaw>[0];

export function showToast(opts: ToastOptions) {
    const o = opts as any;
    showToastRaw(o && typeof o.text === "string" ? { ...o, text: localizeRuntime(o.text) } : opts);
}

export function sendBotMessage(channelId: string, message: Parameters<typeof sendBotMessageRaw>[1]) {
    const m = message as any;
    return sendBotMessageRaw(channelId, m && typeof m.content === "string" ? { ...m, content: localizeRuntime(m.content) } : message);
}
