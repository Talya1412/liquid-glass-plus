/*
 * Equicord UserPlugin: VideoWallpaper (Optical Filter & Look Presets)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { FilterSnapshot, FitMode, LookPreset, UiLang } from "./vwTypes";

export const DEFAULT_FILTERS: FilterSnapshot = {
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

export const LOOK_PRESETS: LookPreset[] = [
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

type LocalizedLookCopy = {
    titles: Record<string, string>;
    hints: Record<string, string>;
    tooltips: Record<string, string>;
    fitTooltips: Record<FitMode, string>;
    sceneModeTooltips: Record<"webgl" | "living" | "animated" | "static", string>;
};

const localizedLookCopyCache = new WeakMap<(en: string, vi: string) => string, LocalizedLookCopy>();

export function getLocalizedLookCopy(t: (en: string, vi: string) => string): LocalizedLookCopy {
    const cached = localizedLookCopyCache.get(t);
    if (cached) return cached;

    const titles: Record<string, string> = {
        crystal: t("Crystal Clear", "Trong Su\u1ED1t"),
        frosted: t("Cinematic Frosted", "\u0110i\u1EC7n \u1EA2nh M\u1EDD"),
        ambient: t("Ambient Slow-Mo", "Ch\u1EADm D\u1ECBu Nh\u1EB9"),
        night: t("Night Focus", "T\u1EADp Trung \u0110\u00EAm")
    };

    const hints: Record<string, string> = {
        crystal: t("Sharp glass", "S\u1EAFc n\u00E9t"),
        frosted: t("Soft blur", "M\u1EDD d\u1ECBu"),
        ambient: t("0.5x calm", "0.5x \u00EAm \u00E1i"),
        night: t("Low glare", "Gi\u1EA3m ch\u00F3i")
    };

    const tooltips: Record<string, string> = {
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

    const copy = { titles, hints, tooltips, fitTooltips, sceneModeTooltips };
    localizedLookCopyCache.set(t, copy);
    return copy;
}

export type { UiLang };
