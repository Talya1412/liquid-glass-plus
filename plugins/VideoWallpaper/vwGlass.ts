/*
 * Equicord UserPlugin: VideoWallpaper (Liquid Glass Material, Squircle SDF & Standalone Shell)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { settings } from "./vwSettings";
import {
    getEffectiveWeRawProperties,
    isLightTheme,
    rgbTripletToHex,
    vwState
} from "./vwState";
import {
    ACCENT_STYLE_ID,
    BACKDROP_ID,
    IMAGE_ID,
    MATERIAL_STYLE_ID,
    Native,
    SDF_SVG_ID,
    VIDEO_ID,
    WEB_ID,
    type StandaloneMode
} from "./vwTypes";

let analysisCanvas: HTMLCanvasElement | null = null;
let analysisContext: CanvasRenderingContext2D | null = null;
let snapshotCanvas: HTMLCanvasElement | null = null;
let snapshotContext: CanvasRenderingContext2D | null = null;
let externalThemeProbeAt = 0;
let externalThemeProbeResult = false;
let externalThemeProbeRoot: HTMLElement | null = null;
let externalThemeProbeObserver: MutationObserver | null = null;
let transparentShellProbeAt = 0;
let transparentShellProbeResult = false;
let materialStyleCaptured = false;
let previousMaterialStyle: { element: HTMLStyleElement; parent: Node; nextSibling: Node | null; text: string; } | null = null;

type GlassStoreOverrides = {
    glassAccentMode?: unknown;
    customGlassAccent?: unknown;
    glassPanelGap?: unknown;
    glassPanelCorners?: unknown;
};

function getGlassStoreOverrides() {
    return settings.store as typeof settings.store & GlassStoreOverrides;
}

function normalizeCustomAccent(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const color = value.trim();
    if (!color || /[;{}]/.test(color)) return null;
    if (typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("color", color)) return color;
    return /^#[0-9a-f]{3,8}$/i.test(color) ? color : null;
}

/** Build the scoped CSS for vanilla Discord/Equicord when Standalone Glass Shell is active. */
export function buildStandaloneStageCss(): string {
    return [
        "#app-mount { position: relative; z-index: 1; }",
        "html[data-vw-active='true'] body { background: #070910 !important; background-image: none !important; }",
        "html.theme-light[data-vw-active='true'] body { background: #dde5f2 !important; background-image: none !important; }",
        "html[data-vw-active='true'][data-vw-standalone='true'] {",
        "  --background-base-lowest: transparent !important;",
        "  --background-base-lower: rgba(14, 17, 26, calc(0.42 + var(--lg-dim, 0))) !important;",
        "  --background-base-low: rgba(18, 22, 34, calc(0.48 + var(--lg-dim, 0))) !important;",
        "  --bg-overlay-app-frame: transparent !important;",
        "  --bg-base-tertiary: transparent !important;",
        "  --bg-base-secondary: rgba(14, 17, 26, calc(0.44 + var(--lg-dim, 0))) !important;",
        "  --bg-base-primary: rgba(14, 17, 26, calc(0.48 + var(--lg-dim, 0))) !important;",
        "  --chat-background-default: transparent !important;",
        "}",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] {",
        "  --background-base-lowest: transparent !important;",
        "  --background-base-lower: rgba(242, 246, 255, calc(0.56 + var(--lg-dim, 0))) !important;",
        "  --background-base-low: rgba(246, 249, 255, calc(0.64 + var(--lg-dim, 0))) !important;",
        "  --bg-overlay-app-frame: transparent !important;",
        "  --bg-base-tertiary: transparent !important;",
        "  --bg-base-secondary: rgba(242, 246, 255, calc(0.54 + var(--lg-dim, 0))) !important;",
        "  --bg-base-primary: rgba(246, 249, 255, calc(0.60 + var(--lg-dim, 0))) !important;",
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
        "  background: linear-gradient(var(--lg-light-angle, 135deg), rgba(255, 255, 255, 0.16) 0%, transparent 45%, rgba(255, 255, 255, 0.05) 100%), rgba(11, 14, 22, calc(0.40 + var(--lg-dim, 0))) !important;",
        "  backdrop-filter: blur(calc(10px * var(--lg-blur-scale, 1))) saturate(1.75) !important;",
        "  border-right: 1px solid rgba(255, 255, 255, 0.11) !important;",
        "}",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='guilds_'] {",
        "  background: linear-gradient(var(--lg-light-angle, 135deg), rgba(255, 255, 255, 0.56) 0%, rgba(255, 255, 255, 0.14) 55%, rgba(255, 255, 255, 0.24) 100%), rgba(244, 247, 255, calc(0.56 + var(--lg-dim, 0))) !important;",
        "  border-right: 1px solid rgba(15, 25, 45, 0.11) !important;",
        "}",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebarList_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='privateChannels_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='chatContent_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='peopleColumn_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='nowPlayingColumn_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='membersWrap_'] {",
        "  background: linear-gradient(var(--lg-light-angle, 135deg), rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.03) 38%, rgba(255, 255, 255, 0.06) 100%), rgba(14, 18, 28, calc(0.40 + var(--lg-dim, 0))) !important;",
        "  backdrop-filter: blur(calc(12px * var(--lg-blur-scale, 1))) saturate(1.8) !important;",
        "  border: 1px solid rgba(255, 255, 255, 0.12) !important;",
        "  box-shadow: inset 0 1.25px 0 rgba(255, 255, 255, 0.24), inset 0 -0.8px 0 rgba(255, 255, 255, 0.10) !important;",
        "}",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebarList_'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='privateChannels_'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='chatContent_'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='peopleColumn_'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='nowPlayingColumn_'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='membersWrap_'] {",
        "  background: linear-gradient(var(--lg-light-angle, 135deg), rgba(255, 255, 255, 0.56) 0%, rgba(255, 255, 255, 0.14) 45%, rgba(255, 255, 255, 0.24) 100%), rgba(244, 248, 255, calc(0.56 + var(--lg-dim, 0))) !important;",
        "  border: 1px solid rgba(15, 25, 45, 0.11) !important;",
        "  box-shadow: inset 0 1.25px 0 rgba(255, 255, 255, 0.85), inset 0 -0.8px 0 rgba(255, 255, 255, 0.50) !important;",
        "}",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebarList_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='privateChannels_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='chatContent_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='membersWrap_'] {",
        "  border-radius: 16px !important;",
        "  overflow: hidden;",
        "}",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebarList_'] [class*='scroller_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='membersWrap_'] [class*='scroller_'] {",
        "  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 10px, #000 calc(100% - 14px), transparent 100%);",
        "  mask-image: linear-gradient(to bottom, transparent 0%, #000 10px, #000 calc(100% - 14px), transparent 100%);",
        "}",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='panels_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='channelTextArea_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [role='menu'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [data-mana-component$='modal'] {",
        "  position: relative;",
        "  background: linear-gradient(172deg, rgba(255, 255, 255, 0.05) 0%, transparent 38%), linear-gradient(var(--lg-light-angle, 140deg), rgba(255, 255, 255, 0.18) 0%, rgba(255, 255, 255, 0.04) 40%, rgba(255, 255, 255, 0.08) 100%), rgba(16, 20, 32, calc(0.56 + var(--lg-dim, 0))) !important;",
        "  backdrop-filter: blur(calc(14px * var(--lg-blur-scale, 1))) saturate(1.85) !important;",
        "  border: 1px solid rgba(255, 255, 255, 0.16) !important;",
        "  box-shadow: inset 0 1.25px 0 rgba(255, 255, 255, 0.28), inset 0 -1px 0 rgba(0, 0, 0, 0.30), 0 10px 28px rgba(0, 0, 0, 0.34) !important;",
        "}",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='channelTextArea_']::before {",
        "  content: '';",
        "  position: absolute;",
        "  inset: 0;",
        "  border-radius: inherit;",
        "  padding: 1px;",
        "  pointer-events: none;",
        "  z-index: 6;",
        "  opacity: 0;",
        "  background: radial-gradient(220px circle at var(--vw-px, 50%) var(--vw-py, 50%), rgba(255, 255, 255, 0.90) 0%, color-mix(in srgb, var(--lg-accent, #0071e3) 82%, #0071e3) 28%, #9b72cb 56%, #d96570 80%, transparent 100%);",
        "  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);",
        "  -webkit-mask-composite: xor;",
        "  mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);",
        "  mask-composite: exclude;",
        "  transition: opacity 220ms ease;",
        "}",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='channelTextArea_']:hover::before,",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='channelTextArea_']:focus-within::before { opacity: 0.78; }",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='panels_'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='channelTextArea_'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [role='menu'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [data-mana-component$='modal'] {",
        "  background: linear-gradient(var(--lg-light-angle, 140deg), rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0.22) 45%, rgba(255, 255, 255, 0.32) 100%), rgba(248, 250, 255, calc(0.72 + var(--lg-dim, 0))) !important;",
        "  border: 1px solid rgba(15, 25, 45, 0.13) !important;",
        "  box-shadow: inset 0 1.25px 0 rgba(255, 255, 255, 0.90), inset 0 -0.8px 0 rgba(255, 255, 255, 0.56), 0 10px 24px rgba(15, 25, 45, 0.14) !important;",
        "}",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='base_'] > [class*='bar_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] [class*='titleBar_'],",
        "html[data-vw-active='true'][data-vw-standalone='true'] section[class*='title_'] {",
        "  background: rgba(12, 15, 24, calc(0.36 + var(--lg-dim, 0))) !important;",
        "  backdrop-filter: blur(calc(10px * var(--lg-blur-scale, 1))) saturate(1.65) !important;",
        "}",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='base_'] > [class*='bar_'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='titleBar_'],",
        "html.theme-light[data-vw-active='true'][data-vw-standalone='true'] section[class*='title_'] {",
        "  background: rgba(244, 247, 255, calc(0.52 + var(--lg-dim, 0))) !important;",
        "}",
        "@media (prefers-reduced-transparency: reduce) {",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='guilds_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebarList_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='privateChannels_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='chatContent_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='peopleColumn_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='nowPlayingColumn_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='membersWrap_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='panels_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='channelTextArea_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [role='menu'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [data-mana-component$='modal'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='base_'] > [class*='bar_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] [class*='titleBar_'],",
        "  html[data-vw-active='true'][data-vw-standalone='true'] section[class*='title_'] {",
        "    backdrop-filter: none !important;",
        "    -webkit-backdrop-filter: none !important;",
        "    background: rgba(18, 22, 32, 0.94) !important;",
        "  }",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='guilds_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='sidebarList_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='privateChannels_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='chatContent_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='peopleColumn_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='nowPlayingColumn_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='membersWrap_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='panels_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='channelTextArea_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [role='menu'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [data-mana-component$='modal'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='base_'] > [class*='bar_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] [class*='titleBar_'],",
        "  html.theme-light[data-vw-active='true'][data-vw-standalone='true'] section[class*='title_'] {",
        "    background: rgba(244, 247, 255, 0.95) !important;",
        "  }",
        "}",
        "@keyframes vw-living-drift {",
        "  0%, 100% { transform: scale(1.035) translate3d(0, 0, 0); }",
        "  33% { transform: scale(1.065) translate3d(-1.1%, -0.7%, 0); }",
        "  66% { transform: scale(1.055) translate3d(1.1%, 0.6%, 0); }",
        "}",
        "#equicord-video-wallpaper-image.vw-living-drift { animation: vw-living-drift 22s ease-in-out infinite; }",
        "html[data-vw-paused='true'] #equicord-video-wallpaper-image.vw-living-drift,",
        "html:not(.app-focused) #equicord-video-wallpaper-image.vw-living-drift { animation-play-state: paused !important; }",
        "html:root {",
        "  --lg-curve-snappy: cubic-bezier(0.05, 0.9, 0.1, 1.05);",
        "  --lg-curve-slash: cubic-bezier(0.5, 0, 0.1, 1);",
        "  --lg-curve-bounce: cubic-bezier(0.5, 0, 0.1, 1.05);",
        "  --lg-spring-indicator: cubic-bezier(0.22, 1.25, 0.36, 1);",
        "}",
        "@keyframes lg-fade-in { from { opacity: 0; } }",
        "@keyframes lg-sheet-spring {",
        "  0% { opacity: 0; transform: translate3d(0, 10px, 0) scale(0.962); }",
        "  100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }",
        "}",
        "@keyframes lg-layer-pop {",
        "  0% { opacity: 0; transform: translate3d(0, 8px, 0) scale(0.955); }",
        "  100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }",
        "}",
        "@keyframes lg-msg-glide {",
        "  0% { opacity: 0; transform: translate3d(-10px, 0, 0); }",
        "  100% { opacity: 1; transform: translate3d(0, 0, 0); }",
        "}",
        "@keyframes lg-badge-pop {",
        "  0% { transform: scale(0.7); }",
        "  65% { transform: scale(1.12); }",
        "  100% { transform: scale(1); }",
        "}",
        "div[class*='appAsidePanelWrapper_'] div[class*='notAppAsidePanel_'] > div[class*='app_'] {",
        "  transition: transform 360ms var(--lg-curve-bounce);",
        "  transform-origin: center center;",
        "}",
        "div[class*='appAsidePanelWrapper_'] div[class*='notAppAsidePanel_']:not(:has(div[id^='popout_'])):has(div[class*='layerContainer_'] div[aria-modal='true']) > div[class*='app_'],",
        "div[class*='appAsidePanelWrapper_'] div[class*='notAppAsidePanel_']:has(div[class*='layerContainer_'] div[class*='carouselModal_']) > div[class*='app_'] {",
        "  transform: scale(0.982);",
        "}",
        "[class*='layers_'] > [class*='layer_']:not([class*='baseLayer_']) {",
        "  animation: lg-layer-pop 280ms var(--lg-curve-snappy);",
        "  transform-origin: center center;",
        "}",
        "[data-mana-component$='modal'],",
        ".vc-notification-root,",
        "[class*='toast_'],",
        "[class*='quickswitcher_'] {",
        "  animation: lg-sheet-spring 260ms var(--lg-curve-snappy);",
        "}",
        "[role='menu'], [role='tooltip'] {",
        "  animation: lg-fade-in 150ms var(--lg-curve-snappy);",
        "}",
        "[data-list-id='chat-messages'] > [class*='messageListItem_']:has([class*='isSending_']) {",
        "  transform: translate3d(-10px, 0, 0);",
        "  opacity: 0.72;",
        "  transition: transform 220ms var(--lg-curve-snappy), opacity 220ms ease;",
        "}",
        "[data-list-id='chat-messages'] > [class*='messageListItem_']:not(:has([class*='isSending_'])) {",
        "  animation: lg-msg-glide 190ms var(--lg-curve-snappy);",
        "}",
        "[class*='numberBadge_'], [class*='mentionsBar_'] { animation: lg-badge-pop 240ms var(--lg-spring-indicator); }",
        "[class*='containerDefault_'] [class*='link_'], [class*='member_'], [class*='reaction_'], [class*='reactionInner_'] {",
        "  transition: transform 180ms var(--lg-curve-snappy), background-color 140ms var(--lg-curve-slash), border-color 140ms ease;",
        "}",
        "[class*='reaction_']:hover, [class*='reactionInner_']:hover { transform: translateY(-1px) scale(1.04); }",
        "[class*='reaction_']:active, [class*='reactionInner_']:active,",
        "[class*='containerDefault_'] [class*='link_']:active, [class*='member_']:active {",
        "  transform: scale(0.972);",
        "  transition-duration: 85ms;",
        "}",
        "@media (prefers-reduced-motion: reduce) {",
        "  #equicord-video-wallpaper-image.vw-living-drift { animation: none !important; }",
        "  div[class*='appAsidePanelWrapper_'] div[class*='notAppAsidePanel_'] > div[class*='app_'] { transform: none !important; }",
        "  * { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }",
        "}",
        "html.reduce-motion #equicord-video-wallpaper-image.vw-living-drift { animation: none !important; }",
        "html.reduce-motion div[class*='appAsidePanelWrapper_'] div[class*='notAppAsidePanel_'] > div[class*='app_'] { transform: none !important; }",
        "html.reduce-motion * { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }"
    ].join("\n");
}

/** Sync Regular/Clear material blur scale, adaptive bright-backdrop dimming, light angle, and opt-in SDF lenses. */
export function syncGlassMaterialVars() {
    if (!vwState.isPluginRunning || !document.head) return;
    syncDynamicAccent();
    const overrides = getGlassStoreOverrides();
    const gapValue = Number(overrides.glassPanelGap);
    const cornersValue = Number(overrides.glassPanelCorners);
    const gap = Number.isFinite(gapValue) ? Math.max(0, Math.min(48, gapValue)) : null;
    const corners = Number.isFinite(cornersValue) ? Math.max(0, Math.min(64, cornersValue)) : null;
    const mat = (settings.store.glassMaterial || "regular") as "regular" | "clear";
    const blurScale = mat === "clear" ? "0.35" : "1";
    const baseDim = mat === "clear"
        ? (vwState.isOverLightBackdrop ? 0.26 : 0.14)
        : (vwState.isOverLightBackdrop ? 0.08 : 0);
    const sdfEnabled = Boolean(settings.store.enableSdfRefraction) && vwState.sdfLensesInjected;
    const light = isLightTheme();
    const lensOverride = sdfEnabled
        ? [
            `  --lg-control-filter: url("#vw-sdf-tool") blur(calc(8px * var(--lg-blur-scale, 1))) saturate(calc(${light ? "2.0" : "2.15"} * var(--lg-sat, 1))) !important;`,
            `  --lg-control-filter-tall: url("#vw-sdf-composer") blur(calc(10px * var(--lg-blur-scale, 1))) saturate(calc(${light ? "1.95" : "2.1"} * var(--lg-sat, 1))) !important;`,
            `  --lg-chip-filter: url("#vw-sdf-tool") blur(calc(${light ? "12px" : "11px"} * var(--lg-blur-scale, 1))) saturate(calc(${light ? "1.95" : "2.05"} * var(--lg-sat, 1))) !important;`,
            `  --lg-menu-filter: url("#vw-sdf-glass") blur(calc(16px * var(--lg-blur-scale, 1))) saturate(calc(${light ? "1.9" : "2.05"} * var(--lg-sat, 1))) !important;`
        ].join("\n")
        : "";
    const css = [
        "html:root:root {",
        `  --lg-blur-scale: ${blurScale} !important;`,
        `  --lg-dim: ${baseDim.toFixed(2)} !important;`,
        `  --lg-light-angle: ${vwState.activeLightAngle}deg !important;`,
        gap === null ? "" : `  --lg-gap: ${gap}px !important;`,
        corners === null ? "" : `  --lg-corners: ${corners}px !important;`,
        lensOverride,
        "}"
    ].filter(Boolean).join("\n");

    let el = document.getElementById(MATERIAL_STYLE_ID) as HTMLStyleElement | null;
    if (!materialStyleCaptured) {
        previousMaterialStyle = el?.parentNode
            ? { element: el, parent: el.parentNode, nextSibling: el.nextSibling, text: el.textContent || "" }
            : null;
        materialStyleCaptured = true;
    }
    if (!el) {
        el = document.createElement("style");
        el.id = MATERIAL_STYLE_ID;
        document.head.appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
}

export function restoreGlassMaterialVars() {
    if (!materialStyleCaptured) return;
    const current = document.getElementById(MATERIAL_STYLE_ID);
    if (previousMaterialStyle) {
        if (current && current !== previousMaterialStyle.element) current.remove();
        previousMaterialStyle.element.textContent = previousMaterialStyle.text;
        if (!previousMaterialStyle.element.isConnected) {
            const next = previousMaterialStyle.nextSibling?.parentNode === previousMaterialStyle.parent
                ? previousMaterialStyle.nextSibling
                : null;
            previousMaterialStyle.parent.insertBefore(previousMaterialStyle.element, next);
        }
    } else {
        current?.remove();
    }
    materialStyleCaptured = false;
    previousMaterialStyle = null;
}

/** Update luminance hysteresis (0.45 / 0.60) and light direction vector from Rust WASM analysis. */
export function updateBackdropLuminanceHysteresis(luma: number, lightAngle?: number) {
    let changed = false;
    if (Number.isFinite(lightAngle)) {
        const nextAngle = Math.round(Number(lightAngle)) % 360;
        if (Math.abs(nextAngle - vwState.activeLightAngle) >= 4) {
            vwState.activeLightAngle = (nextAngle + 360) % 360;
            changed = true;
        }
    }
    if (Number.isFinite(luma)) {
        if (!vwState.isOverLightBackdrop && luma >= 0.60) {
            vwState.isOverLightBackdrop = true;
            changed = true;
        } else if (vwState.isOverLightBackdrop && luma <= 0.45) {
            vwState.isOverLightBackdrop = false;
            changed = true;
        }
    }
    if (changed) syncGlassMaterialVars();
}

export async function ensureSdfSvgLenses() {
    if (!vwState.isPluginRunning || !settings.store.enableSdfRefraction || vwState.sdfLensesInjected || !document.body || !Native?.generateSdfLensDataUri) {
        return;
    }
    try {
        const [composerUri, toolUri, glassUri] = await Promise.all([
            Native.generateSdfLensDataUri(240, 84, 28, 20, 0.78),
            Native.generateSdfLensDataUri(220, 44, 22, 14, 0.72),
            Native.generateSdfLensDataUri(220, 160, 22, 18, 0.65)
        ]);
        if (!vwState.isPluginRunning || !composerUri || !toolUri || !glassUri || !document.body) return;

        let svg = document.getElementById(SDF_SVG_ID) as unknown as SVGSVGElement | null;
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
        vwState.sdfLensesInjected = true;
        syncGlassMaterialVars();
    } catch {
        // fallback cleanly to inline CSS filters
    }
}

export function removeSdfSvgLenses() {
    vwState.sdfLensesInjected = false;
    document.getElementById(SDF_SVG_ID)?.remove();
    syncGlassMaterialVars();
}

export function syncDynamicAccent() {
    const overrides = getGlassStoreOverrides();
    const customAccent = overrides.glassAccentMode === "custom"
        ? normalizeCustomAccent(overrides.customGlassAccent)
        : null;
    const rawProps = getEffectiveWeRawProperties();
    const rawScheme = rawProps?.schemecolor ?? rawProps?.schemeColor;
    const explicitColor = rawScheme !== undefined
        ? rgbTripletToHex(rawScheme)
        : (vwState.activeWeOverride?.importedSettings?.schemeColor || null);
    const normalizedExplicit = explicitColor && explicitColor.toLowerCase() !== "#000000" ? explicitColor : null;
    vwState.activeAccentColor = customAccent
        || normalizedExplicit
        || (settings.store.dominantAccentFallback ? vwState.extractedDominantColor : null);

    const existing = document.getElementById(ACCENT_STYLE_ID) as HTMLStyleElement | null;
    if (!vwState.isPluginRunning || (!customAccent && !settings.store.weSyncAccentColor) || !vwState.activeAccentColor) {
        existing?.remove();
        return;
    }
    const styleEl = existing || (() => {
        const el = document.createElement("style");
        el.id = ACCENT_STYLE_ID;
        document.head.appendChild(el);
        return el;
    })();
    applyDynamicAccentCss(styleEl, vwState.activeAccentColor);
}

function applyDynamicAccentCss(styleEl: HTMLStyleElement, accent: string) {
    const css = `html:root:root { --lg-accent: ${accent} !important; }`;
    if (styleEl.textContent !== css) styleEl.textContent = css;
}

export function getWallpaperSnapshotKey(): string {
    if (vwState.activeWeOverride) return `we:${vwState.activeWeOverride.folderPath.toLowerCase()}`;
    if (vwState.localMeta?.name) return `local:${vwState.localMeta.name}:${vwState.localMeta.size}`;
    const url = settings.store.videoUrl?.trim();
    return url ? `url:${url}` : "";
}

export async function analyzeAndCacheMediaFrame(
    sourceEl: HTMLVideoElement | HTMLImageElement,
    colorKey: string,
    snapshotKey: string
) {
    if (!vwState.isPluginRunning || !colorKey || !Native?.analyzeRgbaDominantColor) return;
    if (vwState.analyzedColorKey === colorKey) return;
    vwState.analyzedColorKey = colorKey;
    try {
        if (!analysisCanvas) {
            analysisCanvas = document.createElement("canvas");
            analysisCanvas.width = 64;
            analysisCanvas.height = 64;
            analysisContext = analysisCanvas.getContext("2d", { willReadFrequently: true });
        }
        const ctx64 = analysisContext;
        if (!ctx64) return;
        ctx64.drawImage(sourceEl, 0, 0, 64, 64);
        const rgba = ctx64.getImageData(0, 0, 64, 64).data;
        const res = await Native.analyzeRgbaDominantColor(
            new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
            64,
            64
        );
        if (vwState.isPluginRunning && res?.ok && vwState.analyzedColorKey === colorKey) {
            updateBackdropLuminanceHysteresis(res.luma, res.lightAngle);
            if (res.vivid) {
                vwState.extractedDominantColor = res.hex;
                syncDynamicAccent();
            }
        }
        if (snapshotKey && Native?.saveWallpaperSnapshot && sourceEl instanceof HTMLVideoElement) {
            const w = 320;
            const vh = sourceEl.videoHeight || 180;
            const vw = sourceEl.videoWidth || 320;
            const h = Math.max(90, Math.round((vh / vw) * w));
            if (!snapshotCanvas) snapshotCanvas = document.createElement("canvas");
            if (snapshotCanvas.width !== w) snapshotCanvas.width = w;
            if (snapshotCanvas.height !== h) snapshotCanvas.height = h;
            if (!snapshotContext || snapshotContext.canvas !== snapshotCanvas) {
                snapshotContext = snapshotCanvas.getContext("2d");
            }
            const sctx = snapshotContext;
            if (sctx) {
                sctx.drawImage(sourceEl, 0, 0, w, h);
                const dataUrl = snapshotCanvas.toDataURL("image/jpeg", 0.8);
                void Native.saveWallpaperSnapshot(snapshotKey, dataUrl);
            }
        }
    } catch {
        // ignore cross-origin or tainted canvas frame
    }
}

export async function paintCachedSnapshotBackdrop(cacheKey: string, expectedSource: string) {
    if (!cacheKey || !Native?.getWallpaperSnapshot) return;
    try {
        const dataUrl = await Native.getWallpaperSnapshot(cacheKey);
        if (!dataUrl || !vwState.isPluginRunning || vwState.currentActiveSource !== expectedSource) return;
        const backdrop = document.getElementById(BACKDROP_ID) as HTMLCanvasElement | null;
        if (!backdrop) return;
        const poster = new Image();
        poster.onload = () => {
            if (!vwState.isPluginRunning || vwState.currentActiveSource !== expectedSource) return;
            if (!vwState.backdropCtx) vwState.backdropCtx = backdrop.getContext("2d", { alpha: false });
            if (vwState.backdropCtx) {
                vwState.backdropCtx.drawImage(poster, 0, 0, backdrop.width, backdrop.height);
                const hasVisibleStageMedia = Boolean(
                    (document.getElementById(VIDEO_ID)?.style.opacity || "0") !== "0"
                    || (document.getElementById(IMAGE_ID)?.style.opacity || "0") !== "0"
                    || (document.getElementById(WEB_ID)?.style.opacity || "0") !== "0"
                );
                if (!hasVisibleStageMedia && vwState.currentStatus === "loading" && backdrop.style.display === "none") {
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

export function hasExternalGlassTheme(): boolean {
    const root = document.documentElement;
    if (!root) return false;
    const now = Date.now();
    if (externalThemeProbeRoot !== root) {
        externalThemeProbeRoot = root;
        externalThemeProbeAt = 0;
        externalThemeProbeObserver?.disconnect();
        externalThemeProbeObserver = null;
    }
    if (!externalThemeProbeObserver && typeof MutationObserver !== "undefined") {
        try {
            externalThemeProbeObserver = new MutationObserver(() => {
                externalThemeProbeAt = 0;
                transparentShellProbeAt = 0;
            });
            externalThemeProbeObserver.observe(root, {
                attributes: true,
                attributeFilter: ["class", "style", "data-theme"]
            });
            if (document.body) {
                externalThemeProbeObserver.observe(document.body, {
                    attributes: true,
                    attributeFilter: ["class", "style", "data-theme"]
                });
            }
        } catch {
            externalThemeProbeObserver = null;
        }
    }
    if (externalThemeProbeAt > 0 && now - externalThemeProbeAt < 500) {
        return externalThemeProbeResult;
    }
    const cs = getComputedStyle(root);
    externalThemeProbeResult = Boolean(
        cs.getPropertyValue("--lg-panel-bg").trim()
        || cs.getPropertyValue("--lg-panel-filter").trim()
    );
    externalThemeProbeAt = now;
    return externalThemeProbeResult;
}

export function getStandaloneShellInfo(): { active: boolean; mode: StandaloneMode; externalTheme: boolean; } {
    const root = document.documentElement;
    const mode = (settings?.store?.standaloneGlassShell || "auto") as StandaloneMode;
    const externalTheme = hasExternalGlassTheme();
    const active = Boolean(root?.getAttribute("data-vw-standalone") === "true");
    return { active, mode, externalTheme };
}

export function syncStandaloneShellState() {
    const root = document.documentElement;
    if (!root) return;
    if (!vwState.isPluginRunning || !vwState.currentActiveSource || vwState.currentError) {
        if (root.hasAttribute("data-vw-standalone")) root.removeAttribute("data-vw-standalone");
        return;
    }

    const mode = (settings?.store?.standaloneGlassShell || "auto") as StandaloneMode;
    if (mode === "off") {
        if (root.hasAttribute("data-vw-standalone")) root.removeAttribute("data-vw-standalone");
        return;
    }
    if (mode === "on") {
        if (root.getAttribute("data-vw-standalone") !== "true") root.setAttribute("data-vw-standalone", "true");
        return;
    }

    if (hasExternalGlassTheme()) {
        if (root.hasAttribute("data-vw-standalone")) root.removeAttribute("data-vw-standalone");
        return;
    }

    if (root.getAttribute("data-vw-standalone") !== "true") {
        const now = Date.now();
        if (transparentShellProbeAt > 0 && now - transparentShellProbeAt < 500) {
            if (transparentShellProbeResult) {
                if (root.hasAttribute("data-vw-standalone")) root.removeAttribute("data-vw-standalone");
            } else if (root.getAttribute("data-vw-standalone") !== "true") {
                root.setAttribute("data-vw-standalone", "true");
            }
            return;
        }
        const bgLayer = document.querySelector('#app-mount > [class*="bg_"], [class*="app_"] > [class*="bg_"]') as HTMLElement | null;
        const bgCs = bgLayer ? getComputedStyle(bgLayer) : null;
        transparentShellProbeResult = Boolean(bgCs
            && (bgCs.backgroundColor === "transparent" || /^rgba\([^)]+,\s*0(?:\.0+)?\)$/i.test(bgCs.backgroundColor))
            && bgCs.backgroundImage === "none");
        transparentShellProbeAt = now;
        if (transparentShellProbeResult) {
            if (root.hasAttribute("data-vw-standalone")) root.removeAttribute("data-vw-standalone");
            return;
        }
    }

    if (root.getAttribute("data-vw-standalone") !== "true") root.setAttribute("data-vw-standalone", "true");
}
