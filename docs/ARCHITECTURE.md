# VideoWallpaper + Liquid Glass+ Architecture

**English** • [Tiếng Việt](ARCHITECTURE.vi.md)

## End-to-End Runtime Pipeline

```mermaid
flowchart LR
    subgraph WE["Steam / Wallpaper Engine"]
        CFG["config.json (selected, wproperties)"]
        PKG["scene.pkg (PKGV + .tex + SceneScript)"]
        WEB["index.html (Web Wallpapers)"]
        VID[".mp4 / .webm / preset images"]
    end

    subgraph HOST["Client Mod Main Process (native.ts)"]
        SRV["127.0.0.1 HTTP Loopback Server (pkgHeaderCache + webHtmlCache)"]
        VFS["mp4Vfs (Zero-Copy Faststart 206 Range)"]
        WASM["texDecoder.wasm (Rust #![no_std] SIMD128, 26.1 KB)"]
        AUDIO["vw-audio-sidecar (Windows WASAPI / Linux parec-pw-record + MPRIS / macOS osascript controls; no macOS loopback)"]
        SPLASH["splashBridge.ts (SHA-256 ASAR / Vesktop Boot Splash)"]
        DEPOT["depotDownloader.ts + updaterBridge.ts (Cross-OS Workshop + Version Switcher)"]
    end

    subgraph RENDER["Discord Renderer (index.tsx)"]
        DECK["5-Tab Control Deck (Properties hidden when empty) + weCond.ts"]
        STAGE["Dual-Stage Flicker-Free Gate + GPU Snapshot (_gpu.jpg)"]
        AMBIENT["48x27 Offscreen ctx.filter Backdrop"]
        STORES["SpotifyStore / PresenceStore / StreamerMode"]
        CMD["/wallpaper Slash Command"]
        GLASS["LiquidGlass-Plus.theme.css + Regular/Clear & Opt-in SDF"]
    end

    subgraph SCENE["Sandbox Iframes"]
        SLIVE["sceneLive.html + sceneRunner.js + WebWallGL v3.1.1"]
        WSHIM["weWebShim.js + weFocusGuard.js"]
    end

    CFG --> SRV
    PKG --> WASM --> SRV
    VID --> VFS --> SRV
    WEB --> WSHIM --> SRV
    SRV --> SLIVE
    SRV --> WSHIM
    AUDIO -- "64-band L/R spectrum + VK_MEDIA" --> SLIVE
    STORES -- "vw:media (Now Playing)" --> SLIVE
    STORES -- "vw:media / actions" --> WSHIM
    DECK --> STAGE
    STAGE --> AMBIENT
    STAGE --> GLASS
```

## Components

| Component | Role | Tech |
| --- | --- | --- |
| `plugins/VideoWallpaper/index.tsx` + `vw*.ts(x)` | Modular renderer controller (`vwStage.ts`, `vwGlass.ts`, `vwMediaBridge.ts`, `vwInteraction.ts`, `vwWeManager.ts`, `vwControlDeck.tsx`, `vwStudioControls.tsx`, `vwSettings.ts`, `vwState.ts`, `vwI18n.ts`, `vwPresets.ts`, `vwTypes.ts`) registering unified **VideoWallpaper** Studio in `Equicord Settings`, Standalone Glass Shell, Steam Workshop browser UI, pointer-tracking Prism Rims, and `/wallpaper` commands | TypeScript + React |
| `plugins/VideoWallpaper/native.ts`, `clientPaths.ts`, `splashBridge.ts`, `depotDownloader.ts`, `zipExtract.ts` + native modules | Electron IPC entrypoint delegating to `weDiscovery.ts` (all-drive `C:`–`Z:` + registry + Lively/Sucrose + recursive `crawlAllUserPaths` multimedia scanner), `workshopBridge.ts` (Chromium `net.fetch` search, direct CDN HTTPS & Headless SteamCMD downloads), `updaterBridge.ts` (GitHub Releases checker, any-version switcher, theme/sidecar updater & Equicord rebuild), `mediaServer.ts`, `pkgReader.ts`, `texCodec.ts`, `audioSidecar.ts`, `smtcBridge.ts`, and `nativeTypes.ts` | Node.js / Electron |
| `plugins/VideoWallpaper/rust-wasm/` | `#![no_std]` `wasm32-unknown-unknown` + SIMD128 LZ4 bulk decompression, fast DXT1/DXT3/DXT5/RGBA/RG88/R8 decoders, `128 MiB` heap cap, SIMD 2× downsample, integer-tracked dominant color + luminance + light vector, analytical G² $p=4$ SDF PNG generator, PNG CRC32 | Rust (`.wasm`) |
| `plugins/VideoWallpaper/rust-audio/` | Shared 1024-pt FFT; Windows event-driven WASAPI loopback + `VK_MEDIA`, Linux `parec` / `pw-record` loopback + `playerctl` / MPRIS, macOS `osascript` media control (no macOS loopback capture) | Rust (`dsp.rs`, `win_wasapi.rs`, `unix_audio.rs`) |
| `plugins/VideoWallpaper/sceneRunner.js` | Adapter around WebWallGL v3.1.1 (synchronous freeze-frame canvas overlay on pause/unfocus, audio pause/visibility gating, media, wheel, pointer, DPR/FPS quality guard, `Simple_Audio_Bars` auto-hide) | Vanilla JS |
| `plugins/VideoWallpaper/weCond.ts` | Safe AST expression evaluator for Wallpaper Engine conditional properties | TypeScript |
| `plugins/VideoWallpaper/mp4Vfs.ts` | Zero-copy virtual Range layout relocating MP4 `moov` atoms for faststart streaming | TypeScript |
| `themes/LiquidGlass-Plus.theme.css` | Curved 1px Fresnel rims (`--lg-light-angle`), single-pass glass optics, dual-lobe specular rims, progressive scroll-edge feathering, `Regular`/`Clear` vars, zero idle paint churn | CSS |
