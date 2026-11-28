<div align="center">

# Dapple Liquid Glass+ & VideoWallpaper

**A tactile macOS Liquid Glass+ visual upgrade for [Dapple](https://github.com/anthonyf2312/Dapple) paired with a full-featured animated `VideoWallpaper` userplugin for Equicord / Vencord.**

[![Theme: Dapple Liquid Glass+](https://img.shields.io/badge/Theme-Dapple_Liquid_Glass%2B_v2.0-0a84ff?style=for-the-badge)](themes/Dapple-LiquidGlass-Plus.theme.css)
[![Plugin: VideoWallpaper](https://img.shields.io/badge/Equicord_Plugin-VideoWallpaper-5e5ce6?style=for-the-badge)](plugins/VideoWallpaper/index.tsx)
[![License: MIT / GPLv3](https://img.shields.io/badge/License-MIT_%2F_GPL--3.0-30d158?style=for-the-badge)](LICENSE)

</div>

---

## Highlights

### 1. `Dapple Liquid Glass+` v2.0 (`themes/`)
Designed as a modular enhancement layer on top of [`anthonyf2312/Dapple`](https://github.com/anthonyf2312/Dapple), tuned for deep transparency, curved refraction, clean readability, and smooth motion without triggering Chromium backdrop-filter artifacts:

- **Stronger SVG Liquid Refraction & Specular Rim**: Tuned displacement lenses (`--dp-lens-composer`, `--dp-lens-tool`, `--dp-lens-glass`) and double-bevel specular edge highlights on floating composers, headers, popouts, tooltips, and pill controls.
- **Luminous Highlight Typography**: Subtle optical glow on key callouts, active channel names, unread/mention badges, timestamps, and selected tab pills.
- **Dark / Darker / Midnight & Light Parity**: Unified glass tokens (`--dp-card-bg`, `--dp-card-shadow`, `--dp-profile-shell-bg`) across DMs, server headers (`chatHeaderBar`), member lists, settings modals, user profile popouts, and full profile modals.
- **Clean Rounded Geometry & Bug Fixes**:
  - Restores clean squircle/rounded framing on server & notification icons (fixes square corner clipping).
  - Fixes the Expression Picker (Emoji / Sticker / GIF) black bar and flicker caused by nested glass layers and forced wide sizing.
  - Preserves Discord's native floating Quest / Orbs card cleanly.
- **Backdrop-Safe Spring Motion**: GPU-composited hover lifts, spring press feedback, and smooth modal/popout transitions without animating `opacity`, `filter`, or `mask` on ancestors of `backdrop-filter` elements.

### 2. `VideoWallpaper` Equicord Userplugin (`plugins/VideoWallpaper/`)
100% English-localized Equicord/Vencord userplugin that renders an ultra-smooth hardware-accelerated `<video>` background behind Discord's transparent shell:

- **Multi-Source Engine**: Supports direct video URLs (`https://...mp4`, `.webm`, `.mov`), local files via file picker or drag-and-drop, and persistent IndexedDB storage via `@api/DataStore`.
- **Saved Wallpaper Library**: Save, switch, preview, and manage multiple wallpapers right inside Discord plugin settings.
- **Look Presets**: One-click visual presets — `Crystal Clear`, `Cinematic Frosted`, `Ambient Slow-Mo`, and `Night Focus`.
- **Fine-Grained Visual & Framing Controls**: Adjust opacity (`videoOpacity`), playback rate, blur, brightness, contrast, saturation, grayscale, hue rotation, horizontal `mirror`, `objectPosition` (`center` / `top` / `bottom` / `left` / `right`), and fit mode.
- **Smart Auto-Pause**: Automatically pauses playback when Discord loses focus (`pauseWhenUnfocused`), enters fullscreen (`pauseDuringFullscreen`), or when reduced motion is enabled (`respectReducedMotion`).
- **JSON Preset Backup & Equicord Toolbox**: Export/import URL presets as JSON and toggle quickly from Equicord's toolbox menu.

---

## Repository Structure

```text
dapple-liquid-glass-plus/
├── plugins/
│   └── VideoWallpaper/
│       ├── index.tsx                          # Equicord userplugin source (English UI)
│       └── styles.css                         # Plugin settings panel & video stage styles
├── themes/
│   ├── Dapple-LiquidGlass-Plus.theme.css      # Standalone Theme Link / Online Theme add-on
│   └── QuickCSS-Snippet.css                   # Raw QuickCSS paste-in snippet
├── scripts/
│   ├── install-plugin.ps1                     # Copies VideoWallpaper into Equicord & builds
│   └── install-sf-fonts.ps1                   # Per-user Windows installer for SF Pro & SF Mono
├── .editorconfig
├── .gitignore
└── LICENSE
```

> **Privacy Note:** This repository intentionally omits personal `settings.json` files and private embedded base64 wallpapers.

---

## Installation

### Step 1 — Install Base Dapple + `Dapple Liquid Glass+`

1. Enable **Dapple** (base theme) first in Equicord / Vencord **Themes -> Online Themes**:
   ```text
   https://raw.githubusercontent.com/anthonyf2312/Dapple/main/themes/Dapple.theme.css
   ```
   *(Recommended icon pack alongside Dapple: `solar.css` if desired.)*

2. Add **`Dapple Liquid Glass+`** right below it as an Online Theme:
   ```text
   https://raw.githubusercontent.com/Talya1412/dapple-liquid-glass-plus/main/themes/Dapple-LiquidGlass-Plus.theme.css
   ```
   **Alternative (QuickCSS):** Copy the contents of [`themes/QuickCSS-Snippet.css`](themes/QuickCSS-Snippet.css) into **Equicord -> QuickCSS**.

> Keep Discord's **Dark** (or Midnight / Light) theme active with Dapple's translucent theme base enabled so the liquid glass blur and wallpaper layer shine through.

---

### Step 2 — Install `VideoWallpaper` Plugin (Equicord Source Build)

1. Clone or open your local **Equicord** source checkout.
2. Run the helper script from PowerShell:
   ```powershell
   .\scripts\install-plugin.ps1 -EquicordDir "C:\path\to\Equicord"
   ```
   Or copy `plugins\VideoWallpaper` manually into `<Equicord>\src\userplugins\VideoWallpaper` and run `pnpm build`.
3. Restart Discord/Equicord and enable **VideoWallpaper** in **Plugins**.

> **About Local Video Files & CSP:** Local files dropped or imported in `VideoWallpaper` are persisted via IndexedDB / `blob:`/`data:` URLs, which Equicord's CSP already permits in `media-src`. For remote URLs, use direct MP4/WebM links hosted on permissive CDN/CORS origins.

---

### Step 3 — (Optional on Windows) Install SF Pro & SF Mono Fonts

Dapple uses Apple's **SF Pro** and **SF Mono** typefaces. On Windows, run our per-user installer (no admin required):

```powershell
.\scripts\install-sf-fonts.ps1
```

Then restart Discord completely.

---

## Customization

You can override wallpaper or lens tokens in **QuickCSS** below the theme import:

```css
:root {
  /* Optional static fallback/custom image wallpapers (leave unset if using VideoWallpaper) */
  /* --dp-wallpaper-dark: url("https://example.com/dark-wallpaper.jpg"); */
  /* --dp-wallpaper-light: url("https://example.com/light-wallpaper.jpg"); */
}
```

---

## Credits & Licensing

- **Upstream Theme:** [`anthonyf2312/Dapple`](https://github.com/anthonyf2312/Dapple) (MIT License) — Dapple Liquid Glass+ builds on top of Dapple's `--dp-*` token architecture.
- **Theme Add-on & Scripts:** MIT License — Copyright (c) 2026 [Talya1412](https://github.com/Talya1412).
- **VideoWallpaper Plugin:** GPL-3.0-or-later (matching Equicord / Vencord plugin licensing).
- **SF Pro / SF Mono Mirror:** [`bradleyhodges/SFWindows`](https://github.com/bradleyhodges/SFWindows).
