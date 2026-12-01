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

    subgraph HOST["Equicord Main Process (native.ts)"]
        SRV["127.0.0.1 HTTP Loopback Server (pkgHeaderCache + webHtmlCache)"]
        VFS["mp4Vfs (Zero-Copy Faststart 206 Range)"]
        WASM["texDecoder.wasm (Rust #![no_std] 14.2 KB)"]
        AUDIO["vw-audio-sidecar.exe (Rust WASAPI + 1024-pt FFT)"]
    end

    subgraph RENDER["Discord Renderer (index.tsx)"]
        DECK["3-Tab Control Deck + weCond.ts"]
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
| `plugins/VideoWallpaper/native.ts` + native modules | Thin Electron IPC entrypoint delegating to `weDiscovery.ts`, `workshopBridge.ts` (Steam Workshop search, `GetPublishedFileDetails`, direct CDN download & live subscription watcher), `updaterBridge.ts` (GitHub Releases checker, theme/sidecar updater & detached Equicord rebuild + restart), `mediaServer.ts`, `pkgReader.ts`, `texCodec.ts`, `audioSidecar.ts`, `smtcBridge.ts`, and `nativeTypes.ts` | Node.js / Electron |
| `plugins/VideoWallpaper/rust-wasm/` | `#![no_std]` `wasm32-unknown-unknown` LZ4 + DXT1/DXT3/DXT5/RGBA/RG88/R8 decoder, box downsample, 4096-bucket dominant color + luminance + directional light vector, G² $p=4$ squircle 2D SDF PNG generator, PNG CRC32 | Rust (`14.2 KB` `.wasm`) |
| `plugins/VideoWallpaper/rust-audio/` | Ephemeral loopback HTTP server + Windows WASAPI loopback 1024-pt FFT (`bass`/`mid`/`treble`/`beat`) + hardware `VK_MEDIA` triggers | Rust + `ole32` / `user32` |
| `plugins/VideoWallpaper/sceneRunner.js` | Adapter around WebWallGL v3.1.1 (audio silence-backoff polling, media, wheel, pointer, DPR/FPS quality guard, `Simple_Audio_Bars` auto-hide) | Vanilla JS |
| `plugins/VideoWallpaper/weCond.ts` | Safe AST expression evaluator for Wallpaper Engine conditional properties | TypeScript |
| `plugins/VideoWallpaper/mp4Vfs.ts` | Zero-copy virtual Range layout relocating MP4 `moov` atoms for faststart streaming | TypeScript |
| `themes/LiquidGlass-Plus.theme.css` | Curved 1px Fresnel rims (`--lg-light-angle`), single-pass glass optics, dual-lobe specular rims, progressive scroll-edge feathering, `Regular`/`Clear` vars, zero idle paint churn | CSS |
