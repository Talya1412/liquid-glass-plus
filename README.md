<div align="center">

# Liquid Glass+ & VideoWallpaper

**A tactile macOS Liquid Glass+ UI overhaul paired with a full-featured animated `VideoWallpaper` userplugin for Equicord / Vencord.**

[![Theme: Liquid Glass+](https://img.shields.io/badge/Theme-Liquid_Glass%2B_v2.0-0a84ff?style=for-the-badge)](themes/LiquidGlass-Plus.theme.css)
[![Plugin: VideoWallpaper](https://img.shields.io/badge/Equicord_Plugin-VideoWallpaper-5e5ce6?style=for-the-badge)](plugins/VideoWallpaper/index.tsx)
[![License: MIT / GPLv3](https://img.shields.io/badge/License-MIT_%2F_GPL--3.0-30d158?style=for-the-badge)](LICENSE)

</div>

---

## Preview

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview-home-glass.jpg" alt="Liquid Glass+ v2.0 Home & Ambient Video Backdrop" />
      <br />
      <sub><b>Liquid Glass+ v2.0</b> — Optical SVG refraction, specular rims &amp; seamless ambient video backdrop</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview-videowallpaper-deck.jpg" alt="VideoWallpaper Control Deck & Synced Author" />
      <br />
      <sub><b>VideoWallpaper Control Deck</b> — Presets, local library, JSON backup &amp; live playback</sub>
    </td>
  </tr>
</table>

---

## Highlights

### 1. `Liquid Glass+` v2.0 (`themes/`)
Tuned for deep transparency, curved optical SVG refraction, specular edge highlights, and smooth spring motion without triggering Chromium backdrop-filter artifacts:

- **Stronger SVG Liquid Refraction & Specular Rim**: Tuned displacement lenses (`--dp-lens-composer`, `--dp-lens-tool`, `--dp-lens-glass`) and double-bevel specular edge highlights on floating composers, headers, popouts, tooltips, and pill controls.
- **Luminous Highlight Typography**: Subtle optical glow on key callouts, active channel names, unread/mention badges, timestamps, and selected tab pills.
- **Dark / Darker / Midnight & Light Parity**: Unified glass tokens (`--lg-card-bg`, `--lg-card-shadow`, `--lg-profile-shell-bg`) across DMs, server headers (`chatHeaderBar`), member lists, settings modals, user profile popouts, and full profile modals.
- **Clean Rounded Geometry & Fixes**:
  - Restores clean squircle/rounded framing on server & notification icons (fixes square corner clipping).
  - Fixes the Expression Picker (Emoji / Sticker / GIF) black bar and flicker caused by nested glass layers and forced wide sizing.
  - Preserves Discord's native floating Quest / Orbs card cleanly.
- **Backdrop-Safe Spring Motion**: GPU-composited hover lifts, spring press feedback, and smooth modal/popout transitions without animating `opacity`, `filter`, or `mask` on ancestors of `backdrop-filter` elements.

### 2. `VideoWallpaper` Equicord Userplugin (`plugins/VideoWallpaper/`)
100% English-localized Equicord / Vencord userplugin rendering a hardware-accelerated `<video>` background behind Discord's translucent glass shell:

- **Multi-Source Engine**: Supports direct video URLs (`https://...mp4`, `.webm`, `.mov`), local files via file picker or drag-and-drop, persistent IndexedDB storage via `@api/DataStore`, and **Wallpaper Engine Sync**.
- **Wallpaper Engine Integration (`native.ts` + WebWallGL + Rust Hybrid)**: Auto-detects Steam / Wallpaper Engine (`config.json` + Workshop `431960` + `projects`), renders interactive/shader `Scene` wallpapers (`scene.pkg` and unpacked `scene.json`) **live in real time** via the bundled MIT-licensed [`WebWallGL`](https://github.com/oneincase/webwallgl) WebGL engine with shared `<installDir>/assets` lookup, adaptive `PKGV` TOC reading, live FPS/resolution/particle/post-processing tuning, pointer interactivity forwarding, and automatic fallback to embedded MP4 or decoded 4K artwork if needed. Uses a **Rust `#![no_std]` WebAssembly decoder (`texDecoder.wasm`)** to accelerate `.pkg`/`.tex` (`LZ4` + `DXT1`/`DXT5`/`RG88`/`R8` + PNG scanline/CRC32) texture decoding, plus an optional **Rust Windows WASAPI Loopback + FFT Sidecar (`rust-audio/`)** streaming real-time 64-band desktop audio spectra (`weAudioSync`) to audio-reactive wallpapers (with zero-dependency fallback). Also streams local HD videos with **zero-copy MP4 faststart VFS** (`206 Partial Content`), injects the WE `window.wallpaperPropertyListener` + focus-guard shim into **Web HTML** wallpapers, includes an in-UI **WE Library Browser**, and **Auto-Syncs** live whenever you change wallpapers in Wallpaper Engine.
- **Conditional Wallpaper Properties Panel & Accent Sync**: Evaluates Wallpaper Engine `condition` expressions safely (`weCond.ts`) and renders each wallpaper's native `general.properties` controls (`bool` switches, `slider` ranges, `combo` dropdowns, `color` pickers, `textinput`, section headers) directly inside the Control Deck with live hot-updates to both `Scene` and `Web` wallpapers, reset-to-WE defaults, and optional `--dapple-accent` color sync from `schemecolor`.
- **Seamless `Contain` Ambient Melt**: Automatically matches aspect ratio and feathers `contain` edges smoothly into a live-sampled Ambient Glow `<canvas>` backdrop — zero black pillarbox bars or hard edge seams.
- **Saved Wallpaper Library**: Save, switch, preview, and manage multiple wallpapers right inside Discord plugin settings.
- **Look Presets**: One-click visual presets — `Crystal Clear`, `Cinematic Frosted`, `Ambient Slow-Mo`, and `Night Focus`.
- **Fine-Grained Visual & Framing Controls**: Adjust `videoOpacity`, playback speed, blur, brightness, contrast, saturation, grayscale, hue rotation, horizontal `mirror`, `objectPosition` (`center` / `top` / `bottom` / `left` / `right`), and fit mode.
- **Smart Auto-Pause**: Automatically pauses playback when Discord loses focus (`pauseWhenUnfocused`), enters fullscreen (`pauseDuringFullscreen`), or when reduced motion is enabled (`respectReducedMotion`).
- **JSON Preset Backup & Equicord Toolbox**: Export/import URL presets as JSON and toggle quickly from Equicord's toolbox menu.

---

## Repository Structure

```text
liquid-glass-plus/
├── plugins/
│   └── VideoWallpaper/
│       ├── index.tsx                      # Equicord userplugin frontend & Control Deck
│       ├── native.ts                      # Main-process Wallpaper Engine bridge & HTTP server
│       ├── mp4Vfs.ts                      # Zero-copy MP4 faststart virtual layout streamer
│       ├── weCond.ts                      # Safe WE property condition expression evaluator
│       ├── sceneLive.html                 # WebWallGL live scene adapter host page
│       ├── sceneRunner.js                 # Scene lifecycle, quality/DPR, telemetry & pointer bridge
│       ├── weWebShim.js                   # Extracted MIT WE web-wallpaper API shim
│       ├── weFocusGuard.js                # Focus-stealing guard for interactive Web wallpapers
│       ├── webwallgl.global.min.js        # Bundled WebWallGL v3.1.1 runtime (MIT)
│       ├── webwallgl.LICENSE.txt          # MIT license for WebWallGL
│       ├── texDecoder.wasm                # Rust wasm32-unknown-unknown LZ4/DXT/PNG decoder
│       ├── rust-wasm/                     # Rust #![no_std] WASM texture decoder source
│       ├── rust-audio/                    # Rust Windows WASAPI loopback + 64-band FFT sidecar
│       └── styles.css                     # Plugin settings panel & gallery styles
├── themes/
│   ├── LiquidGlass-Plus.theme.css         # Standalone Theme Link / Online Theme layer
│   └── QuickCSS-Snippet.css               # Raw QuickCSS paste-in snippet
├── scripts/
│   ├── install-plugin.ps1                 # Copies VideoWallpaper into Equicord & builds
│   └── install-sf-fonts.ps1               # Per-user Windows installer for SF Pro & SF Mono
├── .editorconfig
├── .gitignore
└── LICENSE
```

> **Privacy Note:** This repository intentionally omits personal `settings.json` files and private embedded base64 wallpapers.

---

## Installation

### Step 1 — Install `Liquid Glass+`

1. Enable a translucent base theme first in Equicord / Vencord **Themes -> Online Themes** (recommended base translucent layout & icon pack):
   ```text
   https://raw.githubusercontent.com/anthonyf2312/Dapple/main/dist/Dapple.theme.css
   ```
   *(Optional icon pack: `https://raw.githubusercontent.com/mudrhiod/VencordThemes/main/solar.css`)*

2. Add **`Liquid Glass+`** right below it in **Themes -> Online Themes**:
   ```text
   https://raw.githubusercontent.com/Talya1412/liquid-glass-plus/main/themes/LiquidGlass-Plus.theme.css
   ```
   **Alternative (QuickCSS):** Copy the contents of [`themes/QuickCSS-Snippet.css`](themes/QuickCSS-Snippet.css) into **Equicord -> QuickCSS**.

> Keep Discord's **Dark** (or Midnight / Light) theme active so the liquid glass blur and wallpaper layer shine through.

---

### Step 2 — Install `VideoWallpaper` Plugin (Equicord Source Build)

1. Clone or open your local **Equicord** source checkout.
2. Run the helper script from PowerShell:
   ```powershell
   .\scripts\install-plugin.ps1 -EquicordDir "C:\path\to\Equicord"
   ```
   Or copy `plugins\VideoWallpaper` manually into `<Equicord>\src\userplugins\VideoWallpaper` and run `pnpm build`.
3. Restart Discord/Equicord completely and enable **VideoWallpaper** in **Plugins**.

> **About Local Video Files & CSP:** Local files dropped or imported in `VideoWallpaper` are persisted via IndexedDB / `blob:`/`data:` URLs, which Equicord's CSP already permits in `media-src`. For remote URLs, use direct MP4/WebM links hosted on permissive CDN/CORS origins.

---

### Step 3 — (Optional on Windows) Install SF Pro & SF Mono Fonts

To enable Apple's **SF Pro** and **SF Mono** typography on Windows, run the per-user installer (no admin required):

```powershell
.\scripts\install-sf-fonts.ps1
```

Then restart Discord completely.

---

## Customization

You can override wallpaper or layout variables in **QuickCSS**:

```css
:root {
  /* Optional static fallback/custom image wallpapers (leave unset if using VideoWallpaper) */
  /* --dp-wallpaper-dark: url("https://example.com/dark-wallpaper.jpg"); */
  /* --dp-wallpaper-light: url("https://example.com/light-wallpaper.jpg"); */
}
```

---

## Credits & Licensing

- **Theme Layer & Scripts:** MIT License — Copyright (c) 2026 [Talya1412](https://github.com/Talya1412).
- **VideoWallpaper Plugin:** GPL-3.0-or-later (matching Equicord / Vencord plugin licensing).
- **Base Translucent Layout Compatibility:** [`anthonyf2312/Dapple`](https://github.com/anthonyf2312/Dapple) (MIT License).
- **SF Pro / SF Mono Mirror:** [`bradleyhodges/SFWindows`](https://github.com/bradleyhodges/SFWindows).
