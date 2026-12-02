<div align="center">

# Liquid Glass+ & VideoWallpaper

**Tactile macOS Liquid Glass+ theme paired with a Rust WASM, cross-OS audio & WebWallGL Wallpaper Engine bridge for Equicord.**

**English** • [Tiếng Việt](README.vi.md)

[![CI](https://img.shields.io/github/actions/workflow/status/Talya1412/liquid-glass-plus/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Talya1412/liquid-glass-plus/actions)
[![Release](https://img.shields.io/github/v/release/Talya1412/liquid-glass-plus?style=for-the-badge&color=0a84ff)](https://github.com/Talya1412/liquid-glass-plus/releases/latest)
[![Engine](https://img.shields.io/badge/Engine-WebWallGL_v3.1.1-5e5ce6?style=for-the-badge)](plugins/VideoWallpaper/webwallgl.LICENSE.txt)
[![Rust](https://img.shields.io/badge/Hybrid-Rust_WASM_%2B_Cross-OS_Audio-dea584?style=for-the-badge)](docs/ARCHITECTURE.md)
[![License](https://img.shields.io/badge/License-MIT_%2F_GPL--3.0-30d158?style=for-the-badge)](LICENSE)

[Preview](#preview) • [Features](#features) • [Quick Start](#quick-start) • [Tuning](#performance--visual-tuning) • [Slash Commands](#slash-commands) • [Architecture](docs/ARCHITECTURE.md) • [Changelog](CHANGELOG.md)

</div>

---

## Preview

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview-home-regular.png" alt="Liquid Glass+ Home Regular Mode" />
      <br />
      <sub><b>Home — Regular Mode</b> — Balanced frosted lens (<code>glassMaterial: regular</code>) for crisp text legibility</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview-home-clear.png" alt="Liquid Glass+ Home Clear Mode" />
      <br />
      <sub><b>Home — Clear Mode</b> — High-transparency media glass (<code>glassMaterial: clear</code>) showcasing the live wallpaper</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview-chat-regular.png" alt="Liquid Glass+ Server Chat Regular Mode" />
      <br />
      <sub><b>Server Chat — Regular Mode</b> — Curved Fresnel rims, floating top capsule &amp; frosted member list</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview-chat-clear.png" alt="Liquid Glass+ Server Chat Clear Mode" />
      <br />
      <sub><b>Server Chat — Clear Mode</b> — Deep transparent glass over Wallpaper Engine background</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="docs/preview-settings.gif" alt="VideoWallpaper Control Deck &amp; Settings Animated Demo" width="64%" />
      <br />
      <sub><b>VideoWallpaper Control Deck &amp; Settings Walkthrough</b> — Wallpaper Engine workshop grid, live properties, hover tooltips, <code>Regular</code> / <code>Clear</code> switching &amp; <code>EN / VI</code> toggle</sub>
    </td>
  </tr>
</table>

---

## Features

<table>
  <tr>
    <td width="50%" valign="top">

### Liquid Glass+ Theme (`themes/`)
- **Directional Fresnel Rims, Sheen & Pointer-Tracking Prism Rim**: Curved `1px` `padding-box`/`border-box` diagonal crystal rims (`--lg-fresnel-edge`), `172deg` directional light sheen (`--lg-sheen`), bottom inner etch (`--lg-edge-bottom`), zero-layout-recalc pointer-tracking Spectral Prism Rim (`--vw-px` / `--vw-py`) on composer & studio cards, plus spring indicator curves (`--lg-spring-indicator`).
- **Regular & Clear Materials (`glassMaterial`)**: Balanced `Regular` frosted lens vs high-transparency `Clear` media glass with Rust WASM frame luminance hysteresis (`0.45` / `0.60`).
- **Misono-Inspired GPU Motion & Tactile Optics**: Crisp kinetic spring curves (`--lg-curve-snappy`, `--lg-curve-slash`, `--lg-curve-bounce`), GPU Modal Focus Depth (`0.982` app recess), overlay pop-ins, non-janky message send micro-glides, `lg-fade-in` popouts, nested blur removal, and progressive scroll-edge feathering.
- **Dark, Darker, Midnight & Light Parity**: Balanced contrast tokens across all Discord themes plus Expression Picker and Profile Popout polish.

    </td>
    <td width="50%" valign="top">

### VideoWallpaper Plugin (`plugins/VideoWallpaper/`)
- **Unified VideoWallpaper Studio & Any-Version Auto-Updater**: Registers a dedicated **VideoWallpaper** tab inside **Equicord Settings** and **Plugins -> VideoWallpaper** with 5 synchronized tabs: **Wallpaper Engine & User Media** library (`mtimeMs`-cached instant rescans, **Crawl All User Paths** toggle + `+ Folder` picker supporting loose videos/images across drives, favorites star & rotation filter, `Audio` filter & `AUDIO`-reactive badges, tags, monitor picker, **Desktop WE** sync CLI, Explorer folder open), **Steam Workshop** online browser/downloader (CDN direct HTTPS, **DepotDownloader / Headless SteamCMD**, Steam QR login, or Steam subscribe auto-import), live **Properties**, **Looks & Library** (`Local Media...` supporting videos & images/GIF/WebP), and inline **Engine & Optics** studio (Live `--lg-accent` / `--lg-gap` / `--lg-corners` Tuner, 1-Click GPU Profiles, Copy Diagnostics, cache stats + **GitHub Releases Auto-Updater & Any-Version Switcher** + Custom Discord Boot Splash preview/controls).
- **Direct Steam Workshop Browse & Headless No-Steam Download (App `431960`)**: Search Steam Workshop (`Trending` / `Top Rated` / `Most Subscribed` / `Newest`) or paste any Workshop ID / URL inside Discord via Chromium `net.fetch`. Downloads direct Steam CDN assets immediately, supports Steam QR authentication through DepotDownloader, downloads SteamPipe items silently without opening Steam GUI via optional **Headless SteamCMD** (`windowsHide: true`, 1x cached login), or launches `steam://url/CommunityFilePage/<id>` auto-import.
- **Flicker-Free Transition Gate, Unfocus Freeze-Frame & Software-GL Protection**: Dynamic stage z-index promotion, synchronous WebGL 2D freeze-frame canvas keeping paused/unfocused wallpapers **100% visible** at `0%` GPU instead of blanking on DWM unfocus, instant cold-boot GPU snapshot underlay, and automatic hardware/software WebGL (`30`/`15 FPS` under `liveUiGuard`) protection.
- **Live WebGL, Video, GIF & Web Scenes**: Runs Steam Wallpaper Engine `scene.pkg` / `scene.json` wallpapers interactively via **WebWallGL v3.1.1**, preserving click pulses (`>= 20ms`), mouse wheels, and smart focus handback.
- **Hybrid Rust Core**:
  - [`texDecoder.wasm`](plugins/VideoWallpaper/rust-wasm/src/lib.rs) (`26.1 KB`, `#![no_std]` + WASM `simd128`): Accelerates `LZ4` bulk decompression, fast-path `DXT1`/`DXT3`/`DXT5`/`RGBA`/`RG88`/`R8`, SIMD128 2× downsample + precomputed resize spans, integer-tracked dominant color/luminance/light-angle extraction, analytical G²-continuous $p=4$ superellipse SDF bevel PNG generation, and PNG CRC32.
  - [`vw-audio-sidecar`](plugins/VideoWallpaper/rust-audio/src/main.rs): Shared 1024-pt Hann FFT (`bass`/`mid`/`treble`/`beat`); Windows event-driven `WASAPI` loopback + `VK_MEDIA_*`, Linux `parec` / `pw-record` capture + `playerctl` / MPRIS, and macOS `osascript` Spotify/Music media controls (macOS loopback capture is not implemented).
- **GPU-First Runtime & Controls**: Offscreen `48x27` `ctx.filter` ambient `contain` backdrop (`filter: none` in DOM), hardware-budgeted Auto WebGL `DPR × TexScale`, LongTask `liveUiGuard`, modal occlusion throttling, LRU conditional WE properties (`weCond.ts`), single-reset `<video>` pipeline switching, and `/wallpaper` commands.
- **100% Standalone Liquid Glass+ & Accessibility**: Both `themes/LiquidGlass-Plus.theme.css` (`@version 3.2.0`, zero external dependencies) and `VideoWallpaper`'s built-in **Standalone Glass Shell** work seamlessly on vanilla Discord/Equicord with pure `--lg-*` tokens (`--lg-accent`, `--lg-gap`, `--lg-corners`, `--lg-light-angle`), dual-lobe specular bevels, scroll-edge masks, Clear-mode bright-backdrop dimming, and `prefers-reduced-transparency` / `prefers-reduced-motion` fallbacks. Setting `standaloneGlassShell`: `auto` (default) / `on` / `off`.
- **Hover Guides & Full Vietnamese UI**: Every Control Deck button, mode, look preset and section shows a hover tooltip explaining what it does. Switch between **EN / VI** live from the Control Deck header (`uiLanguage`: `auto` / `en` / `vi`) — covers Control Deck & Settings Studio controls, all setting descriptions/labels, tooltips, status pills, toast alerts, toolbox menu actions, `/wallpaper` slash commands, and documentation ([README.vi.md](README.vi.md), [ARCHITECTURE.vi.md](docs/ARCHITECTURE.vi.md), [CHANGELOG.vi.md](CHANGELOG.vi.md)).

    </td>
  </tr>
</table>

---

## Quick Start

### 1. Download Ready-to-Use Release *(Recommended)*
Grab **`VideoWallpaper-Win64-vX.Y.Z.zip`** (or the full **`LiquidGlass-Plus-vX.Y.Z.zip`**) from [GitHub Releases](https://github.com/Talya1412/liquid-glass-plus/releases/latest) — includes prebuilt `texDecoder.wasm` and `vw-audio-sidecar.exe`.

### 2. Install Theme (`Liquid Glass+`)
1. Copy [`themes/LiquidGlass-Plus.theme.css`](themes/LiquidGlass-Plus.theme.css) into your Equicord **Themes** folder (or paste [`themes/QuickCSS-Snippet.css`](themes/QuickCSS-Snippet.css) into QuickCSS).
2. *(Optional)* Run [`scripts/install-sf-fonts.ps1`](scripts/install-sf-fonts.ps1) on Windows for Apple SF Pro & SF Mono typography:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\install-sf-fonts.ps1
   ```

### 3. Install `VideoWallpaper` Plugin (From Source — Windows / macOS / Linux)
- **Windows (PowerShell — Equicord / Vencord):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\install-plugin.ps1 -EquicordDir "C:\path\to\Equicord"
  ```
- **macOS / Linux (Bash — Equicord / Vencord / Vesktop / Equibop):**
  ```bash
  chmod +x ./scripts/install.sh
  ./scripts/install.sh --client-dir ~/Equicord
  ```
Discord restarts automatically on Windows after `pnpm build` (pass `-SkipRestart` to skip auto-restart). Enable **`VideoWallpaper`** in **Settings -> Plugins -> VideoWallpaper**, or open **Equicord / Vencord Settings -> VideoWallpaper** directly for the Studio, **Custom Discord Boot Splash**, **Steam Workshop + QR Login**, and the built-in **Version Switcher**!

> **Note:** Both [`scripts/install-plugin.ps1`](scripts/install-plugin.ps1) and [`scripts/install.sh`](scripts/install.sh) sync themes across Equicord, Vencord, Vesktop, Equibop, and Legcord, and build `texDecoder.wasm` / `vw-audio-sidecar` when Rust `cargo` is available.

---

## Performance & Visual Tuning

| Setting | Default | Notes |
| --- | --- | --- |
| **Glass Material** (`glassMaterial`) | `Regular` | `Regular` prioritizes text readability; `Clear` increases media transparency behind glass |
| **SDF Edge Refraction** (`enableSdfRefraction`) | `Off` | Opt-in Rust WASM `<feDisplacementMap>` edge refraction on pills/menus (keep `Off` for maximum FPS) |
| **Parallax Depth** (`parallaxDepth`) | `0` | Increase (`0.5`–`1.5`) for subtle mouse 3D pan; `0` avoids full-screen backdrop re-blur on mouse move |
| **WebGL Render Scale** (`webglRenderScale`) | `Auto (<= 1.0x)` | Auto caps DPR at `1.0x` behind frosted Discord panels; choose `1.5x` or `2.0x` manually on HiDPI GPUs |
| **Live UI Guard** (`liveUiGuard`) | `On` | Briefly throttles scene FPS to `15 FPS` during heavy chat scrolling or Discord main-thread stalls |

---

## Slash Commands

Control playback from any Discord chat input with **`/wallpaper`**:

| Command | Action |
| --- | --- |
| `/wallpaper action:Status` | Shows active wallpaper, resolution, live FPS, and audio-sidecar state |
| `/wallpaper action:Pause` / `Resume` | Toggles wallpaper rendering immediately |
| `/wallpaper action:Sync Wallpaper Engine` | Re-syncs from your active Steam Wallpaper Engine monitor |
| `/wallpaper action:Next Wallpaper` | Advances or shuffles to the next Wallpaper Engine scene/preset |
| `/wallpaper action:Mode: ...` | Switches between `Live WebGL`, `Living 4K`, `GIF Loop`, and `Still 4K` |

---

## Repository Layout

```text
liquid-glass-plus/
├── .github/
│   ├── workflows/ci.yml               # Pure-ASCII, theme CSS braces & Rust crate CI checks
│   ├── ISSUE_TEMPLATE/                # Bug report & feature request forms
│   └── PULL_REQUEST_TEMPLATE.md
├── docs/
│   ├── ARCHITECTURE.md                # Runtime data-flow & Mermaid component diagram (English)
│   ├── ARCHITECTURE.vi.md             # Runtime data-flow & Mermaid diagram (Tiếng Việt)
│   └── preview-*.*                    # Showcase screenshots and GIF
├── plugins/
│   └── VideoWallpaper/
│       ├── index.tsx                  # Plugin entrypoint, /wallpaper commands & toolbox menu
│       ├── vwControlDeck.tsx          # Modular 5-tab Liquid Glass Control Deck UI
│       ├── vwStage.ts                 # Dual-stage playback lifecycle, ambient canvas & reveal gates
│       ├── vwGlass.ts                 # Regular/Clear optics, luminance hysteresis, SDF & Standalone Shell
│       ├── vwMediaBridge.ts           # Audio sidecar sync, Spotify/SMTC Now Playing & occlusion bridge
│       ├── vwInteraction.ts           # Parallax spring loop, cursor comet/ripple, UI guard & focus handback
│       ├── vwWeManager.ts             # Wallpaper Engine sync, live properties, auto-rotation & presets
│       ├── vwSettings.ts / vwState.ts / vwPresets.ts / vwI18n.ts / vwTypes.ts
│       ├── native.ts                  # Electron IPC surface delegating to modular native hosts
│       ├── clientPaths.ts / splashBridge.ts / depotDownloader.ts / zipExtract.ts / updaterBridge.ts
│       ├── texCodec.ts / pkgReader.ts / mediaServer.ts / weDiscovery.ts / workshopBridge.ts / smtcBridge.ts / audioSidecar.ts / nativeTypes.ts
│       ├── texDecoder.wasm            # Prebuilt Rust #![no_std] WASM module (26.1 KB, SIMD128)
│       ├── rust-wasm/                 # Rust wasm32-unknown-unknown crate
│       ├── rust-audio/                # Rust multi-OS sidecar: Windows WASAPI, Linux parec/pw-record + MPRIS, macOS osascript media controls
│       ├── sceneLive.html             # Sandboxed WebWallGL scene host
│       ├── sceneRunner.js             # WebWallGL adapter (audio, media, wheel, pointer, guard)
│       ├── mp4Vfs.ts                  # Zero-copy MP4 faststart range builder
│       ├── weCond.ts                  # Safe Wallpaper Engine property condition evaluator
│       ├── weWebShim.js               # Wallpaper Engine web wallpaper API shim
│       ├── weFocusGuard.js            # Focus-steal protection for interactive web scenes
│       ├── webwallgl.global.min.js    # Bundled WebWallGL v3.1.1 (MIT)
│       ├── webwallgl.LICENSE.txt
│       └── styles.css                 # Liquid Glass Control Deck styles
├── scripts/
│   ├── install-plugin.ps1             # Windows Equicord installer + Rust WASM/WASAPI builder
│   ├── install.sh                     # Linux/macOS Equicord/Vencord installer + Rust builder
│   └── install-sf-fonts.ps1           # Windows SF Pro / SF Mono installer
├── themes/
│   ├── LiquidGlass-Plus.theme.css     # Full Equicord / Vencord / BetterDiscord theme
│   └── QuickCSS-Snippet.css           # Direct QuickCSS snippet mirror
├── CHANGELOG.md
├── CHANGELOG.vi.md                    # Release changelog (Tiếng Việt)
├── README.vi.md                       # Documentation (Tiếng Việt)
└── LICENSE
```

> **Privacy:** Personal `settings.json` exports and private local wallpapers are excluded via `.gitignore`.

---

## Credits & Licenses

- **UI Theme & Cross-Client Bridge**: `Talya1412` ([MIT / GPL-3.0](LICENSE))
- **Live Scene Engine**: [`oneincase/webwallgl`](https://github.com/oneincase/webwallgl) ([MIT](plugins/VideoWallpaper/webwallgl.LICENSE.txt))
- **Workshop & Optical UI Inspirations**: [`elysia395/dsh-wallpaper-engine`](https://github.com/elysia395/dsh-wallpaper-engine) & [`RMvdesi/obsidian-prism`](https://github.com/RMvdesi/obsidian-prism)
