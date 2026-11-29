<div align="center">

# Liquid Glass+ & VideoWallpaper

**Tactile macOS Liquid Glass+ UI overhaul paired with a high-performance WebGL, WASM, and Rust-powered Wallpaper Engine bridge for Equicord.**

[![CI](https://img.shields.io/github/actions/workflow/status/Talya1412/liquid-glass-plus/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Talya1412/liquid-glass-plus/actions)
[![Release](https://img.shields.io/github/v/release/Talya1412/liquid-glass-plus?style=for-the-badge&color=0a84ff)](https://github.com/Talya1412/liquid-glass-plus/releases)
[![WebWallGL](https://img.shields.io/badge/Engine-WebWallGL_v3.1.1-5e5ce6?style=for-the-badge)](plugins/VideoWallpaper/webwallgl.LICENSE.txt)
[![Rust](https://img.shields.io/badge/Hybrid-Rust_WASM_%2B_WASAPI-dea584?style=for-the-badge)](docs/ARCHITECTURE.md)
[![License](https://img.shields.io/badge/License-MIT_%2F_GPL--3.0-30d158?style=for-the-badge)](LICENSE)

[Features](#features) • [Preview](#preview) • [Quick Start](#quick-start) • [Architecture](docs/ARCHITECTURE.md) • [Changelog](CHANGELOG.md)

</div>

---

## Preview

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview-home-glass.jpg" alt="Liquid Glass+ Home and Ambient Backdrop" />
      <br />
      <sub><b>Liquid Glass+ UI</b> — Optical SVG refraction lenses, specular rims &amp; smooth accent morphing</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview-videowallpaper-deck.jpg" alt="VideoWallpaper 3-Tab Control Deck" />
      <br />
      <sub><b>VideoWallpaper Control Deck</b> — WE Library, Conditional Properties &amp; Live Audio/Media Sync</sub>
    </td>
  </tr>
</table>

---

## Features

<table>
  <tr>
    <td width="50%" valign="top">

### Liquid Glass+ Theme (`themes/`)
- **Optical SVG Refraction & Chromatic Aberration**: True 2D SDF lens displacement filters (`#vw-sdf-composer`, `#vw-sdf-tool`, `#vw-sdf-glass` powered by Rust WASM `<feImage>` maps + pure CSS fallback), dual-lobe symmetric specular rims (`135deg` diagonal sheen), progressive chat scroll-edge feathering, and `Regular` / `Clear` glass materials.
- **Ambient Bokeh Particles & Optical Feedback**: Dual-layer drifting bokeh stardust behind frosted glass panels, scroll-aware compositor isolation (`contain: layout style`), soft-masked sidebar edges, spring press squash, and flicker-free opacity transitions across menus/tooltips/panels.
- **Smooth `--dapple-accent` Morphing**: CSS Houdini `@property` interpolates theme tints smoothly over `420ms` whenever switching Wallpaper Engine scenes.
- **Full Theme Parity**: Balanced contrast tokens across `Dark`, `Darker`, `Midnight`, and `Light` Discord modes plus Expression Picker & Profile Popout fixes.

    </td>
    <td width="50%" valign="top">

### VideoWallpaper Plugin (`plugins/VideoWallpaper/`)
- **Live WebGL Scenes**: Runs packed `scene.pkg` and unpacked `scene.json` wallpapers interactively via **WebWallGL v3.1.1**, preserving click pulses (`>= 20ms`), scroll wheels, and smart focus handback.
- **Hybrid Rust Core**:
  - `texDecoder.wasm` (**13.1 KB** `#![no_std]`): Accelerates `LZ4` + `DXT1`/`DXT3`/`DXT5`/`RGBA`/`RG88`/`R8`, box downsampling, 4096-bucket dominant-color & luminance analysis, 2D SDF PNG lens generation, and PNG CRC32.
  - `vw-audio-sidecar.exe`: Captures live Windows `WASAPI` loopback + 1024-pt Hann FFT with `bass`/`mid`/`treble`/`beat` telemetry and hardware media keys.
- **Anti-Flicker Gate, Parallax, Slideshows & Control Deck**: Frame-verified stage reveal + GPU poster snapshots (`_gpu.jpg`), LongTask UI-pressure FPS throttling (`liveUiGuard`), 3D depth parallax, WE `preset` slideshows, `cursorFx` trails/ripples, modal occlusion throttling (`vw:occlusion`), conditional WE `general.properties` UI (`weCond.ts`), and `/wallpaper` slash commands.

    </td>
  </tr>
</table>

---

## Quick Start

### 1. Download Ready-to-Use Release *(Recommended)*
Grab **`VideoWallpaper-Win64.zip`** (or the full **`LiquidGlass-Plus.zip`**) from [GitHub Releases](https://github.com/Talya1412/liquid-glass-plus/releases) — includes prebuilt `texDecoder.wasm` and `vw-audio-sidecar.exe`.

### 2. Install Theme (`Liquid Glass+`)
1. Copy [`themes/LiquidGlass-Plus.theme.css`](themes/LiquidGlass-Plus.theme.css) into your Equicord **Themes** folder (or import the raw link into Online Themes).
2. *(Optional)* Run [`scripts/install-sf-fonts.ps1`](scripts/install-sf-fonts.ps1) on Windows for authentic Apple SF Pro & SF Mono typography:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\install-sf-fonts.ps1
   ```

### 3. Install `VideoWallpaper` Userplugin (From Source)
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-plugin.ps1 -EquicordDir "C:\path\to\Equicord"
```
Then restart Discord / Equicord and enable **`VideoWallpaper`** in **Settings -> Plugins**.

> **Optional Rust Sidecar Build:** `install-plugin.ps1` automatically builds and installs `vw-audio-sidecar.exe` to `%APPDATA%\Equicord\bin\` if `cargo` is available. Otherwise, the plugin runs cleanly with built-in WebWallGL simulated spectrum fallback.

---

## Slash Commands

Control playback directly from any Discord chat bar with **`/wallpaper`**:

| Option | Effect |
| --- | --- |
| `/wallpaper action:Status` | Shows active wallpaper, resolution, live FPS, and WASAPI audio state |
| `/wallpaper action:Pause` / `Resume` | Toggles wallpaper rendering pause immediately |
| `/wallpaper action:Sync Wallpaper Engine` | Re-syncs from your active Steam Wallpaper Engine monitor |
| `/wallpaper action:Next Wallpaper` | Advances or shuffles to the next Wallpaper Engine item |
| `/wallpaper action:Mode: ...` | Switches between `Live WebGL`, `Living 4K`, `GIF Loop`, and `Still 4K` |

---

## Repository Layout

```text
liquid-glass-plus/
├── .github/
│   ├── workflows/ci.yml               # Pure-ASCII hygiene + Rust crate CI checks
│   ├── ISSUE_TEMPLATE/                # Bug report & feature request forms
│   └── PULL_REQUEST_TEMPLATE.md
├── docs/
│   ├── ARCHITECTURE.md                # System data-flow & Mermaid component diagram
│   └── preview-*.jpg                  # Showcase screenshots
├── plugins/
│   └── VideoWallpaper/
│       ├── index.tsx                  # Plugin frontend, Control Deck, Media & Commands
│       ├── native.ts                  # Electron IPC bridge, HTTP server, WASM & WASAPI host
│       ├── texDecoder.wasm            # Prebuilt Rust wasm32-unknown-unknown texture decoder
│       ├── rust-wasm/                 # Rust #![no_std] WASM crate
│       ├── rust-audio/                # Rust Windows WASAPI loopback + FFT + VK_MEDIA sidecar
│       ├── sceneLive.html             # Sandboxed WebWallGL scene host
│       ├── sceneRunner.js             # WebWallGL adapter (audio, media, wheel, pointer, bars)
│       ├── mp4Vfs.ts                  # Zero-copy MP4 faststart range layout
│       ├── weCond.ts                  # Safe WE property condition evaluator
│       ├── weWebShim.js               # Wallpaper Engine web wallpaper API shim
│       ├── weFocusGuard.js            # Focus-steal protection for interactive web scenes
│       ├── webwallgl.global.min.js    # Bundled WebWallGL v3.1.1 (MIT)
│       ├── webwallgl.LICENSE.txt
│       └── styles.css                 # Liquid Glass Control Deck styles
├── scripts/
│   ├── install-plugin.ps1             # Equicord installer + optional Rust sidecar builder
│   └── install-sf-fonts.ps1           # Windows SF Pro / SF Mono installer
├── themes/
│   ├── LiquidGlass-Plus.theme.css     # Full theme file (@updateUrl enabled)
│   └── QuickCSS-Snippet.css           # Direct QuickCSS paste snippet
├── CHANGELOG.md
└── LICENSE
```

> **Privacy:** Personal `settings.json` exports and private local wallpapers are excluded via `.gitignore`.

---

## Credits & Licenses
- **UI Theme & Equicord Bridge**: `Talya1412` ([MIT / GPL-3.0](LICENSE))
- **Live Scene Engine**: [`oneincase/webwallgl`](https://github.com/oneincase/webwallgl) ([MIT](plugins/VideoWallpaper/webwallgl.LICENSE.txt))
- **Architecture Inspiration**: [`elysia395/dsh-wallpaper-engine`](https://github.com/elysia395/dsh-wallpaper-engine)
