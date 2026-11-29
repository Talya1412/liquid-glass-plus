# VideoWallpaper + Liquid Glass+ Architecture

## End-to-End Runtime Pipeline

```mermaid
flowchart LR
    subgraph WE["Steam / Wallpaper Engine"]
        CFG["config.json (selected, wproperties)"]
        PKG["scene.pkg (PKGV + .tex + SceneScript)"]
        WEB["index.html (Web Wallpapers)"]
        VID[".mp4 / .webm"]
    end

    subgraph HOST["Equicord Main Process (native.ts)"]
        SRV["127.0.0.1 HTTP Loopback Server"]
        VFS["mp4Vfs (Zero-Copy Faststart 206 Range)"]
        WASM["texDecoder.wasm (Rust #![no_std] LZ4/DXT/PNG)"]
        AUDIO["vw-audio-sidecar.exe (Rust WASAPI + 1024-pt FFT)"]
    end

    subgraph RENDER["Discord Renderer (index.tsx)"]
        DECK["3-Tab Control Deck + Conditional WE Properties"]
        STAGE["Dual-Stage Flicker-Free Gate"]
        STORES["SpotifyStore / PresenceStore / StreamerMode"]
        CMD["/wallpaper Slash Command"]
        GLASS["LiquidGlass-Plus.theme.css (@property --dapple-accent)"]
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
    STAGE --> GLASS
```

## Components

| Component | Role | Tech |
| --- | --- | --- |
| `plugins/VideoWallpaper/index.tsx` | Stage controller, 3-Tab Control Deck, conditional WE properties, ambient contain canvas, `/wallpaper` slash commands, focus handback | TypeScript + React |
| `plugins/VideoWallpaper/native.ts` | Wallpaper Engine auto-discovery, HTTP Range server, `PKGV` parser, WASM bridge, WASAPI process manager | Node.js / Electron |
| `plugins/VideoWallpaper/rust-wasm/` | `no_std` `wasm32-unknown-unknown` LZ4 block + DXT1/DXT3/DXT5/RGBA/RG88/R8 + PNG scanline/CRC32 accelerator | Rust (7.6 KB `.wasm`) |
| `plugins/VideoWallpaper/rust-audio/` | Ephemeral loopback HTTP server + Windows WASAPI loopback FFT + hardware `VK_MEDIA` trigger | Rust + `ole32` / `user32` |
| `plugins/VideoWallpaper/sceneRunner.js` | Adapter around WebWallGL v3.1.1 (audio, media, wheel, pointer, FPS/DPR/quality, `Simple_Audio_Bars` auto-hide) | Vanilla JS |
| `themes/LiquidGlass-Plus.theme.css` | Curved optical SVG refraction lenses, specular rims, Houdini `--dapple-accent` morphing, spring motion | CSS |
