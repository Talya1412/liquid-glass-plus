# Changelog

## v3.2.0 — Cross-OS & Cross-Client Engine, Custom Discord Splash Studio, DepotDownloader + QR Auth, Obsidian-Prism UI Redesign & Rust Core Upgrades
- **Reliable Cross-Client Version Switcher (`updaterBridge.ts`, `clientPaths.ts`, `zipExtract.ts`)**:
  - Replaced Windows PowerShell `Expand-Archive` with a zero-dependency cross-platform ZIP extractor (`zipExtract.ts`, `zlib.inflateRawSync` with central-directory & zip-slip safety), added clean plugin source swap + backup rollback (`rollbackPluginDir`) eliminating stale files when downgrading or upgrading across `v2.x`–`v3.x`, and verified synchronous `pnpm build` before relaunching Discord.
  - Added auto-detection across **Equicord**, **Vencord**, **Vesktop**, **Equibop**, and **Legcord** on Windows, macOS, and Linux.
- **Custom Discord Boot Splash Studio (`splashBridge.ts`, `vwStudioControls.tsx`, `themes/LiquidGlass-Plus.theme.css`)**:
  - Added **Discord Splash Screen Customizer** with live preview, editable title/subtitle, 4 curated Obsidian-Prism/Liquid Glass+ splash themes (`Obsidian Prism`, `Liquid Aurora`, `Crimson Prism`, `Minimal Glass`), pure-Node ASAR repacker recomputing SHA-256 block integrity with automatic `.lg-backup` 1-click restore, Vesktop/Equibop splash config theming, and an in-app glass connecting curtain.
- **Cross-Platform Workshop DepotDownloader + Steam QR Login (`depotDownloader.ts`, `workshopBridge.ts`, `weDiscovery.ts`)**:
  - Adapted [`dsh-wallpaper-engine`](https://github.com/elysia395/dsh-wallpaper-engine) DepotDownloader 3.4.0 integration with pinned SHA-256 verification across Windows (`x64`/`arm64`), macOS (`x64`/`arm64`), and Linux (`x64`/`arm64`/`arm`), live **Steam Mobile QR Code** sign-in in UI, multi-tag filtering, and Linux (Native/Flatpak/Snap) + macOS Steam/media discovery.
- **Obsidian-Prism Studio UI Redesign & Consolidated Presets (`vwSettings.ts`, `vwControlDeck.tsx`, `vwStudioControls.tsx`, `styles.css`)**:
  - Consolidated 40+ fine-grained plugin settings behind unified **Performance (`Eco | Balanced | Ultra`)** and **Motion & Optical FX (`Static | Minimal | Prism | Vivid`)** presets + collapsible `<details>` studio accordions, OS/Client runtime badge strip, and native OS zero-copy local file picker (`pickLocalWallpaperFile`).
  - Added synchronous `localStorage` cold-boot accent/theme prime (`primeColdBootSurface`) and `requestIdleCallback` startup staging for instant initial paint.
- **Rust WASM & Cross-OS Audio Sidecar Upgrades (`rust-wasm/src/lib.rs`, `rust-audio/src/`)**:
  - Enabled WASM `simd128` via `.cargo/config.toml`, added native Wasm `f32x4_sqrt` + flat-core interior fast-out in `wasm_generate_sdf_lens_rgba` (skipping inner pixels with zero displacement), and added `wasm_wcag_contrast_milli`.
  - Refactored `rust-audio` into shared `DspPipeline` + Windows `WASAPI`, Linux **PipeWire/PulseAudio (`parec` / `pw-record` + `playerctl` MPRIS2)**, and macOS **`osascript`** backends with bounded HTTP worker concurrency.
- **Cross-Platform Installers & Updated CI (`scripts/install.sh`, `scripts/install-plugin.ps1`, `.github/workflows/ci.yml`)**:
  - Added `scripts/install.sh` for macOS & Linux, updated `install-plugin.ps1` for multi-client sync, and expanded CI to verify Linux + Windows Rust audio builds, shell syntax, and CSS theme sync.

## v3.1.0 — Smoothness Recovery, Freeze-Frame Unfocus Pause, Version Switcher, Headless SteamCMD & Smart Multi-Path Media Crawler
- **Fix Unfocus Wallpaper Disappearing (`sceneRunner.js`, `vwStage.ts`, `vwMediaBridge.ts`)**:
  - When Windows/Discord loses focus (`pauseWhenUnfocused`), `sceneRunner.js` now captures a synchronous 2D freeze-frame `<canvas>` overlay right before calling `scene.pause()`, keeping the paused wallpaper crisp and **100% visible** on screen at `0%` WebGL GPU usage instead of letting Chromium clear the unpreserved WebGL swapchain to blank/transparent. Cold-boot paused scenes render an initial frame before freezing cleanly.
  - Preserved video/image/web opacity while paused and immediately stopped WASAPI audio/media/occlusion background polling while paused or hidden.
- **Fix v3.0.0 Smoothness & `15 FPS` Lockdown (`sceneRunner.js`, `vwInteraction.ts`, `vwMediaBridge.ts`, `themes/LiquidGlass-Plus.theme.css`, `plugins/VideoWallpaper/styles.css`)**:
  - Fixed adaptive WebGL scaling locking at `15`/`30` FPS with an unreachable `>= 48 FPS` recovery check, added a 5s Discord boot LongTask warmup grace window, and throttled non-software UI pressure gracefully to `min(baseFps, 30)` instead of `15 FPS`.
  - Eliminated heavy CSS scroll regressions from `themes/LiquidGlass-Plus.theme.css`: removed the stacked `.subtitleContainer_::after` blur pass, backward `:has(+ listItem_:hover)` dock invalidation, root `div.app_` double-`:has()` scale reflow, virtual-list `:has([class*="isSending_"])` + scroll-replayed glide animations, per-message scroll text shadows, and full-screen radial bokeh overlays.
  - Added `content-visibility: auto` on Library/Workshop grid cards and `ResizeObserver` caching on Prism rims.
- **Rust WASM BC2/DXT3 Fix, Memory Cap & Async Non-Blocking Backend (`rust-wasm/src/lib.rs`, `texCodec.ts`, `pkgReader.ts`, `mediaServer.ts`, `workshopBridge.ts`)**:
  - Split `format 6` (`DXT3`/BC2 explicit 4-bit alpha) from `DXT5`/BC3 with fast unchecked interior paths, fast R8/RG88 paths, a hard `128 MiB` cumulative WASM heap cap, libuv worker-pool `zlib.deflate` async PNG encoding (`getDecodedPngFromPkgAsync`) with in-flight decode coalescing, early `If-None-Match` `304` handling before decompression, and Chromium `net.fetch` transport in `workshopBridge.ts`.
- **Switch Any Release Version (`updaterBridge.ts`, `vwStudioControls.tsx`, `vwWeManager.ts`)**:
  - Added **Version Switcher** (`listVideoWallpaperReleases` + `installReleaseUpdate(..., targetTag)`) listing all GitHub Releases (`v2.4.0`–`v3.1.0`) for 1-click upgrade, downgrade/rollback, or reinstall with theme/sidecar sync and Equicord rebuild.
- **Headless No-Steam Workshop Downloader (`workshopBridge.ts`, `vwStudioControls.tsx`)**:
  - Added optional **Headless SteamCMD Engine** (`%APPDATA%\Equicord\VideoWallpaper\steamcmd\`) so public & account-licensed `431960` SteamPipe wallpapers download silently (`windowsHide: true`, zero Steam client window) after an optional one-time SteamCMD login (password never saved; Valve `config.vdf` token only), keeping direct CDN HTTPS downloads and `steam://` fallback intact.
- **Broader Multimedia Support & Smart Full-User Path Crawler (`weDiscovery.ts`, `nativeTypes.ts`, `vwStage.ts`, `vwControlDeck.tsx`, `vwSettings.ts`)**:
  - Expanded supported formats across scanning, local picker, and URL playback: `.ts`, `.m2ts`, `.wmv`, `.avi`, `.flv`, `.3gp`, `.f4v`, `.jfif`, `.apng`, `.svg`, `.ico`, `.tiff`, and `AUDIO_EXTS`, plus `LivelyInfo.json` & folderless loose media.
  - Upgraded discovery to scan all Windows drives `C:`–`Z:`, Uninstall/Steam registry (`App 431960`), `libraryfolders.vdf`, Lively/Sucrose, user-picked `extraScanPaths`, and opt-in **Crawl All User Paths** (`crawlAllUserPaths`) indexing `Videos`, `Pictures`, `Downloads`, `Desktop`, and `OneDrive` folders recursively.

## v3.0.0 — Full-Stack Hardware Optimization, 100% Standalone Liquid Glass+ Theme & Pure `--lg-*` Token Architecture
- **100% Standalone Liquid Glass+ Theme (`themes/LiquidGlass-Plus.theme.css`, `themes/QuickCSS-Snippet.css`, `plugins/VideoWallpaper/styles.css`, `vwGlass.ts`)**:
  - Removed all `Dapple` branding and `--dapple-*` / `--dp-*` variables across the theme, plugin CSS, runtime controllers, and settings UI. Replaced with unified pure `--lg-*` tokens (`--lg-accent`, `--lg-gap`, `--lg-corners`, `--lg-brand`, `--lg-panel-bg`, `--lg-panel-filter`, etc.).
  - Embedded full standalone floating-pane grid transparency, typography, semantic surface/contrast ramps, traffic-light window controls, squircle dock, scroll-edge feathering, and popover/modal sheets directly inside [`themes/LiquidGlass-Plus.theme.css`](themes/LiquidGlass-Plus.theme.css) (`@version 3.0.0`) so Discord needs **zero external third-party theme** while eliminating heavy `filter: blur()` popup animations and grid-card compositor layer explosion.
- **100% Hardware Rust Core (`rust-wasm/src/lib.rs`, `rust-audio/src/main.rs`)**:
  - **WASM SIMD128 & Zero-Waste Loops (`texDecoder.wasm`, `17,780 B`)**: Added `simd128` 2×2 box downsampling + precomputed bilinear spans, bulk `copy_within` & doubling overlap LZ4 decompression, unchecked interior 4×4 DXT1/DXT5 block decoding, integer-tracked `dominant_color` scanning, and analytical $p=4$ superellipse SDF gradients (5× fewer SDF evaluations per pixel).
  - **Event-Driven WASAPI & Non-Blocking Spectrum (`vw-audio-sidecar.exe`)**: Replaced fixed `15ms` polling sleep with Windows `CreateEventW` + `SetEventHandle` event-driven loopback capture (graceful shared-mode fallback), reused FFT scratch buffers, and `try_lock` snapshots so `/health` & `/spectrum` HTTP requests never stall real-time audio capture.
- **Non-Blocking Native Backend & Streaming Bridges (`mediaServer.ts`, `mp4Vfs.ts`, `pkgReader.ts`, `texCodec.ts`, `weDiscovery.ts`, `updaterBridge.ts`, `workshopBridge.ts`, `smtcBridge.ts`)**:
  - Converted synchronous `statSync`/`existsSync` `/media` and WE discovery hot paths to async `fs.promises`, cached negative `kind: "none"` MP4 probes, fixed RFC suffix `Range: bytes=-N` parsing, raised stream `highWaterMark` to `512 KiB`, incrementally extended `scene.pkg` header reads, raised WE metadata LRU to `1,024`, streamed GitHub/Workshop `.zip` archives directly to disk with single-flight + `20s` failure cooldown, and reused persistent PowerShell worker shells for extraction & media transport keys.
- **Silky GPU Stage, WebGL & Pointer Runtime (`vwStage.ts`, `vwMediaBridge.ts`, `vwInteraction.ts`, `vwWeManager.ts`, `sceneRunner.js`, `weWebShim.js`, `vwGlass.ts`)**:
  - Eliminated double `<video>` decoder resets on wallpaper swap, guarded unchanged layout/playback/loop timer writes, added immediate cold-start cached wallpaper application before async native discovery, enforced combined WebGL `DPR × TexScale` hardware budgets, cached stage parallax element refs & composer `DOMRect` geometry with rAF coalescing, moved FX particles to circular ring buffers, and reused persistent capture/FFT buffers inside `sceneRunner.js` & `weWebShim.js`.
- **Lean React Studio UI & Caches (`vwControlDeck.tsx`, `vwStudioControls.tsx`, `index.tsx`, `vwSettings.ts`, `vwState.ts`, `vwI18n.ts`, `weCond.ts`)**:
  - Split monolithic 40-key `settings.use(...)` subscriptions per tab/preview, memoized `WeLibraryCard` / Workshop cards with precomputed search strings and incremental 60-item pagination, rAF-coalesced slider applies, removed duplicate `contain` preview image, added `searchReqSeq` race guards for Steam Workshop search, and upgraded `weCond.ts` & `vwI18n.ts` to bounded O(1) LRU caches.

## v2.16.1 — Built-in Plugin Motion Injection, Reduced-Motion Fix & Automatic QuickCSS Sync
- **Root-Cause Fix (`vwGlass.ts`, `LiquidGlass-Plus.theme.css`, `styles.css`, `install-plugin.ps1`, `updaterBridge.ts`)**:
  - Embedded the full GPU Motion Choreography (Focus Depth `scale(0.982)`, `lg-layer-pop`, `lg-sheet-spring`, `lg-msg-glide` + `.isSending_`, `lg-badge-pop`, and spring hover/press curves) directly inside `vwGlass.ts` (`buildStandaloneStageCss`) so all Discord/Equicord users receive every animation cleanly even when using third-party themes (`Dapple`) without manually updating `QuickCSS`.
  - Replaced `html:not(.full-motion)` with `html.reduce-motion` so Discord setups where `.full-motion` is omitted no longer suppress all animations (`0.01ms`).
  - Added automatic `Liquid Glass+` QuickCSS sync in `install-plugin.ps1` and `updaterBridge.ts` whenever `%APPDATA%\Equicord\settings\quickCss.css` holds `@name Liquid Glass+`.

## v2.16.0 — Comprehensive GPU Animation, Motion Curves & Optical Effects Upgrade (TSN_Misono-Inspired)
- **Kinetic Motion Curves & GPU Choreography (`themes/LiquidGlass-Plus.theme.css`, `themes/QuickCSS-Snippet.css`)**:
  - Introduced `TSN_Misono`-inspired motion curve tokens (`--lg-curve-snappy`, `--lg-curve-slash`, `--lg-curve-bounce`, `--lg-t-fast/med/slow`) across menus, tooltips, popouts, reactions, and navigation items.
  - Added GPU-composited **Modal Focus Depth** (`scale(0.982)` smooth app recess behind modals and media carousels), **Overlay Layer Pop-In** (`lg-layer-pop` for Settings/overlay sheets), **Chat Message Micro-Glide & Send State** (`lg-msg-glide` + `.isSending_` offset without virtual-list jump), and **Unread Badge Pop** (`lg-badge-pop`), all gated safely behind `prefers-reduced-motion` and `html:not(.full-motion)`.
- **VideoWallpaper Studio & Cursor Effects Polish (`plugins/VideoWallpaper/styles.css`, `vwStage.ts`, `vwInteraction.ts`)**:
  - Added `vw-surface-enter` tab transition, `vw-dot-pulse` loading indicator, spring press feedback, and `prefers-reduced-motion` guards in `styles.css`.
  - Upgraded stage crossfade (`520ms` cubic-bezier) in `vwStage.ts` and upgraded canvas pointer trails to quadratic-Bezier spline smoothing + dual-ring harmonic shockwaves in `vwInteraction.ts`.

## v2.15.0 — WE Library Caching, Software-WebGL CPU Guard, Snapshot Cold-Boot & Audio Filter
- **Fast Wallpaper Engine Library Rescans (`weDiscovery.ts`)**:
  - Added bounded `weResolvedItemCache` (keyed by folder + `project.json`/`scene.pkg` `mtimeMs`) so reopening Settings or syncing avoids re-parsing unchanged `project.json` and `scene.pkg` / `.tex` headers, while keeping live monitor `isActive` and `wproperties` fresh. Cleared cleanly on `invalidateDiscoveryCache()`.
- **Software WebGL Guard & Cold-Boot Snapshot Underlay (`sceneRunner.js`, `vwStage.ts`, `vwMediaBridge.ts`, `vwGlass.ts`, `vwState.ts`)**:
  - Added WebGL renderer detection (`SwiftShader` / `Microsoft Basic Render Driver` / `llvmpipe` / `ANGLE (Software`) in `sceneRunner.js`; automatically caps WebGL FPS to `15 FPS` under `liveUiGuard` and tags `(SW)` telemetry if software rendering is active.
  - Fixed cold-boot snapshot backdrop condition in `vwGlass.ts` (`paintCachedSnapshotBackdrop`) so cached GPU snapshots display immediately during cold WebGL boot when no active stage media is visible, then hide once first frames arrive.
- **Audio-Reactive Filter & CSS Polish (`vwControlDeck.tsx`, `styles.css`)**:
  - Added 1-click **`Audio`** (`AUDIO`) library filter pill in `WeLibraryTab` using `supportsAudio` metadata.
  - Replaced `transition: all` on `.vc-vw-tag-chip` with explicit compositor properties (`background-color`, `border-color`, `color`, `transform`).

## v2.14.2 — Fix WebWallGL Scene `ReferenceError: alive` Hang & Adopt `dsh-wallpaper-engine` Budget Scaling
- **Fixed Stuck Scene / WebGL Wallpapers (`plugins/VideoWallpaper/sceneRunner.js`)**:
  - Declared missing `let alive = true` (cleaned up on `pagehide`), which previously threw `ReferenceError: alive is not defined` inside `announceReady()` after `scene.load()` resolved — preventing `vw:scene-event ready`, FPS telemetry, and WASAPI audio spectrum syncing from ever firing on `scene` wallpapers (`WEBGL` and `SCENE MP4` running in Live WebGL mode).
  - Wrapped `announceReady()` in `try/catch` forwarding failures cleanly to `fail(err)` so exceptions no longer die silently inside `requestAnimationFrame`.
  - Respected optional `?autoq=0` flag (`dsh-wallpaper-engine` `lib/webwallgl/renderer.js` pattern) instead of hardcoding `autoQuality: true`.
- **Size-Scaled First-Frame Watchdog (`plugins/VideoWallpaper/vwStage.ts`)**:
  - Adopted `dsh-wallpaper-engine` (`src/live-layer/probe.js`) package-size budget scaling in `armStageReadyWatchdog` (`24s..64s` scaled by `fileSize` MB) so large 300MB+ `.pkg` scenes are not aborted prematurely.

## v2.14.1 — Stage Stacking Isolation Fix (Keep Wallpaper Strictly Behind Discord UI)
- **Fixed Stage Z-Index Stacking Context (`vwStage.ts`, `vwInteraction.ts`, `vwTypes.ts`)**:
  - Mounted all wallpaper stage layers (`backdrop`, `img`, `video`, `web`, `scrim`, `fxCanvas`) inside an isolated stacking container (`#equicord-video-wallpaper-stage`, `z-index: 0; isolation: isolate`) inserted before `#app-mount`, preventing `promoteStageLayer` (`z-index: 1..3`) from painting over Discord's `#app-mount` (`z-index: 1`) while preserving flicker-free layer ordering during wallpaper switches.
  - Added synchronous-readiness reveal fallbacks for paused/ready `<video>` and `<img>` elements inside `armStageReadyWatchdog`.

## v2.14.0 — Transition Stuck-Wallpaper Fix, Built-in Auto-Updater & Wallpaper Engine Parser Upgrades
- **Fixed Stuck Previous Wallpaper When Switching (`vwStage.ts`, `vwWeManager.ts`, `vwState.ts`)**:
  - Replaced equal `zIndex: 0` sibling stacking with dynamic layer elevation (`promoteStageLayer`), guaranteeing incoming `video`, `img`, or `web` stages sit strictly above outgoing layers and retiring inactive layers cleanly.
  - Fixed stalled transitions when `<video>` is paused (`paused` / unfocused / reduced motion) so `revealVideoStage` no longer waits indefinitely on `requestVideoFrameCallback`.
  - Flushed `<video>` / `<img>` buffers cleanly (`removeAttribute("src"); load()`) between same-element switches, added a parent-side `stageReadyWatchdogTimer`, and enforced monotonic `loadId` generation so rapid switches or `weAutoSync` polling (`weLastDesktopDir`) never revert or stick on a prior wallpaper.
- **Built-in One-Click Auto-Updater (`updaterBridge.ts`, `native.ts`, `vwStudioControls.tsx`, `vwControlDeck.tsx`, `install-plugin.ps1`)**:
  - Added automatic GitHub Releases update detection (`autoCheckUpdates` on startup, optional silent `autoInstallUpdates`, configurable `equicordDir`, and live Control Deck update banner).
  - Automatically syncs local `LiquidGlass-Plus.theme.css`, updates `vw-audio-sidecar.exe`, and triggers a detached Equicord source sync + `pnpm build` + clean Discord restart via `Update.exe` (with auto-detected clone path saved via `equicord-dir.txt`).
- **Wallpaper Engine Open-Source Learnings (`weDiscovery.ts`, `nativeTypes.ts`, `vwControlDeck.tsx`)**:
  - Inspired by `linux-wallpaperengine`, added `supportsAudio` detection (`general.supportsaudioprocessing` / `Audio responsive` tags) with `[AUDIO]` library card badges, plus `file`, `directory`, and `usershortcut` property normalization in `extractImportedWeSettings()`.

## v2.13.0 — Comprehensive Performance Pass, Favorites Rotation, Desktop WE Sync & Cache Diagnostics
- **Wallpaper Engine Favorites & Desktop Sync (`vwWeManager.ts`, `vwControlDeck.tsx`, `weDiscovery.ts`, `native.ts`)**:
  - Added per-wallpaper Star/Favorite pinning (`WE_FAVORITES_KEY`), pinned sorting + **Favorites** library filter chip, and **`weRotationFavoritesOnly`** auto-rotation setting (EN/VI localized).
  - Added 1-click **`Desktop WE`** button invoking `wallpaper64.exe`/`wallpaper32.exe -control openWallpaper` so active Discord wallpapers can be synced back to Windows Desktop immediately.
- **Steam Workshop UX & Cache Diagnostics (`workshopBridge.ts`, `vwStudioControls.tsx`, `mediaServer.ts`, `pkgReader.ts`, `texCodec.ts`)**:
  - Added Steam Workshop category/tag filter chips (`All Types`, `Scene`, `Video`, `Web`, `4K`, `Audio Responsive`, `Anime`, `Cyberpunk`) and safe one-click uninstall for managed downloads (`deleteDownloadedWorkshopItem`).
  - Added `Cache & Runtime Diagnostics` panel displaying GPU Snapshot & Managed Workshop disk usage with 1-click **`Clear Cache`** (snapshots, PKG/TEX decoded caches, web/HTML cache, discovery cache) and **`Restart WASAPI Audio`**.
  - Added `decoding="async"` on Workshop & Steam grid thumbnails, hardened `mediaServer.ts` against transient missing files (`404` instead of `500`), and removed `corner-shape: squircle` from Quick Switcher results + added `contain: layout style` on `.vc-addon-card` in `LiquidGlass-Plus.theme.css` & `QuickCSS-Snippet.css` (`@version 2.13.0`).

## v2.12.0 — Steam Workshop Browser & Downloader, Flicker-Free Scrolling & Unified VideoWallpaper Naming
- **Direct Steam Workshop Integration (`plugins/VideoWallpaper/workshopBridge.ts`, `vwStudioControls.tsx`, `native.ts`)**:
  - Added online **Steam Workshop** tab (`App 431960`) supporting keyword search, sorting (`Trending`, `Top Rated`, `Most Subscribed`, `Newest`), pagination, and direct Workshop ID / URL paste (`steamcommunity.com/sharedfiles/filedetails/?id=...`).
  - Downloads direct Steam CDN assets straight into Discord's managed workshop library (`%APPDATA%\Equicord\VideoWallpaper\workshop`) or opens `steam://url/CommunityFilePage/<id>` and auto-imports + applies the wallpaper immediately when Steam finishes subscribing.
  - Added Steam thumbnail hosts (`images.steamusercontent.com`, `steamuserimages-a.akamaihd.net`) to `CspPolicies`.
- **Fixed Scroll Flicker in Wallpaper Engine Grid & Studio (`styles.css`, `vwControlDeck.tsx`, `vwStudioControls.tsx`)**:
  - Removed variable-height `content-visibility: auto`, per-card `backdrop-filter: blur(8px)`, experimental `corner-shape: squircle` inside overflow scrollers, and outer `.vc-vw-panel` / `.vc-vw-setting-card` `::before` mask repaints; added compositor layer containment (`contain: layout paint`, `overscroll-behavior: contain`, `transform: translateZ(0)`).
- **Unified Settings Name & 5-Tab Studio (`index.tsx`, `vwControlDeck.tsx`)**:
  - Renamed the Equicord Settings sidebar entry from `Wallpaper Engine` to **`VideoWallpaper`** (`panelTitle: "VideoWallpaper Studio"`) and exposed all 5 Studio tabs identically in both **Equicord Settings -> VideoWallpaper** and **Plugins -> VideoWallpaper**.

## v2.11.0 — Full Equicord Wallpaper Engine Studio, Obsidian-Prism Optics, Modular Refactor & Auto-Restart
- **Native Equicord Settings Integration (`plugins/VideoWallpaper/index.tsx`, `vwControlDeck.tsx`, `vwStudioControls.tsx`)**:
  - Registered a dedicated **Wallpaper Engine** tab directly inside **Equicord Settings** (`SettingsPlugin.customEntries`) hosting the full 4-tab Studio (`Wallpaper Engine` Workshop + tag chips + folder open action, `Properties`, `Looks & Library`, and inline `Engine & Optics` studio settings).
  - Extracted Wallpaper Engine tags (`weDiscovery.ts`, `nativeTypes.ts`) and added safe Explorer folder opening (`openWallpaperEngineFolder`).
- **Obsidian-Prism Optical & Spring Physics Upgrades (`LiquidGlass-Plus.theme.css`, `QuickCSS-Snippet.css`, `vwGlass.ts`, `vwInteraction.ts`, `styles.css`)**:
  - Added directional `172deg` top-edge sheen (`--lg-sheen`), `1px` bottom inner etch (`--lg-edge-bottom`), sunken wells (`--lg-sunken-inset`), pointer-tracking `1px` XOR-masked Spectral Prism Rims (`--vw-px` / `--vw-py`) on Discord composer & Studio cards with full `prefers-reduced-motion` fallback, and spring indicator curves (`--lg-spring-indicator`).
- **Build & Auto-Restart Pipeline (`scripts/install-plugin.ps1`)**:
  - Updated `install-plugin.ps1` to pass `--config.verify-deps-before-run=false` cleanly to `pnpm build` and automatically restart running Discord / Equicord processes via `Update.exe` (with optional `-SkipRestart`).
- **Modular Plugin Refactor (`plugins/VideoWallpaper/`)**:
  - Split `index.tsx` (5,654 lines -> 350 lines) into focused renderer modules (`vwTypes.ts`, `vwPresets.ts`, `vwI18n.ts`, `vwSettings.ts`, `vwState.ts`, `vwGlass.ts`, `vwMediaBridge.ts`, `vwInteraction.ts`, `vwStage.ts`, `vwWeManager.ts`, `vwControlDeck.tsx`, `vwStudioControls.tsx`).
  - Split `native.ts` (3,234 lines -> 147 lines) into focused Electron/Node modules (`nativeTypes.ts`, `texCodec.ts`, `pkgReader.ts`, `mediaServer.ts`, `audioSidecar.ts`, `weDiscovery.ts`, `smtcBridge.ts`), consolidating duplicated HTTP `Range` parsing & PNG chunk assembly and fixing concurrent SMTC worker boot races.
- **Liquid Glass Optical & Apple HIG Upgrades**:
  - Upgraded Rust WASM `wasm_generate_sdf_lens_rgba` (`plugins/VideoWallpaper/rust-wasm/src/lib.rs`) to a G²-continuous $p=4$ superellipse squircle SDF (`sdf_squircle_box`) and rebuilt `texDecoder.wasm` (`14.2 KB`).
  - Added Clear-mode bright-backdrop adaptive dimming (`0.26` over bright scenes vs `0.14`) in `vwGlass.ts`.
  - Upgraded Standalone Glass Shell with directional `--lg-light-angle` sheen, dual-lobe specular bevels, scroll-edge feathering masks, and full `prefers-reduced-transparency` / `prefers-reduced-motion` fallbacks.
- **Release & Docs Cleanup**: Removed `VideoWallpaper-ControlDeck-Demo.mp4` from `v2.10.1` release assets and updated `README.md`, `README.vi.md`, `docs/ARCHITECTURE.md`, and `docs/ARCHITECTURE.vi.md`.

## v2.10.1 — Full Vietnamese Localization & Vietnamese Documentation
- **Complete Vietnamese Coverage (`plugins/VideoWallpaper/index.tsx`)**:
  - Localized all 47 plugin setting descriptions & dropdown option labels (`localizeSettingDefs()`), updating live inside Discord's plugin modal whenever `uiLanguage` (`Auto` / `English` / `Tiếng Việt`) or the Control Deck `EN | VI` toggle changes.
  - Localized runtime `showToast` notifications, status/playback/error messages, Wallpaper Engine fallback alerts (`localizeRuntime()`), toolbox right-click menu items, plugin description, and `/wallpaper` slash commands + bot replies.
- **Vietnamese Documentation Suite**:
  - Added [`README.vi.md`](README.vi.md), [`docs/ARCHITECTURE.vi.md`](docs/ARCHITECTURE.vi.md), and [`CHANGELOG.vi.md`](CHANGELOG.vi.md) with cross-links from [`README.md`](README.md) and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## v2.10.0 — Standalone Glass Shell, Hover Guides & Vietnamese UI
- **Standalone Glass Shell (`plugins/VideoWallpaper/index.tsx`)**: `VideoWallpaper` now looks right on vanilla Discord/Equicord without Dapple / LiquidGlass-Plus. New `syncStandaloneShellState()` sets `data-vw-standalone="true"` on `<html>` (only while a wallpaper is active) and scoped CSS makes the app frame transparent and adds single-pass frosted panels for sidebar, chat, members, composer, menus and modals (dark + `theme-light`). New setting `standaloneGlassShell`: `auto` (default; yields to external glass themes) / `on` / `off`. A header pill in the Control Deck shows the current state and cycles the mode on click.
- **Hover Guides**: Tooltips on every Control Deck button, fit mode, tab, scene mode, filter, look preset, WebGL FPS / Render Scale control and library action, plus `?` hint badges on section headers.
- **Vietnamese Language Option**: New setting `uiLanguage` (`auto` / `en` / `vi`) and an `EN | VI` switcher in the Control Deck header. Covers UI labels, tooltips, look presets, status pills, empty states and toasts. All Vietnamese strings are `\uXXXX` escapes so the pure-ASCII CI check still passes.

## v2.9.1 — Edge-to-Edge Fit Tolerance & Top/Bottom Border Bleed Fix
- **Fixed Top & Bottom Edge Letterbox Bleed (`plugins/VideoWallpaper/index.tsx`)**:
  - Updated `syncContainLayout()` and `getWebWallGlFit()` so `fitMode: "contain"` cleanly fills edge-to-edge (`cover`, zero top/bottom letterbox gap or mask fade) for widescreen/near-aspect wallpapers (`0.85x .. 1.28x` of window aspect ratio, such as `16:9` inside taskbar-sized or `16:10` Discord windows), while preserving ambient side-fill for portrait `9:16` media.
  - Switched fixed stage layers (`backdrop`, `img`, `video`, `web`) from `100vw` / `100vh` to `100%` so fractional Windows DPI scaling (`125%` / `150%`) never leaves a hairline `1px` edge seam.
- **Static Body Wallpaper Bleed Suppression (`LiquidGlass-Plus.theme.css`, `VideoWallpaper`)**:
  - Forced `body { background-image: none }` while `html[data-vw-active="true"]` so Dapple's static base64 wallpaper never bleeds through along top/bottom borders behind `VideoWallpaper`.

## v2.9.0 — Squircle Corner Parity, Apple Spring Motion & Instant-Boot Loading
- **Comprehensive Squircle & Radius Audit (`LiquidGlass-Plus.theme.css`, `styles.css`)**:
  - Added missing `border-radius: var(--dp-r-row)` + `corner-shape: squircle` on Discord channel rows (`containerDefault_ .link_`), squircle banner headers (`bannerImg_`), `.panels_` dock buttons (`12px`), top search bar (`--dp-capsule`), Composer capsule (`24px`), menus/menuitems/tooltips/modals, code blocks (`15px`), media players/GIFs/stickers (`16px`), Quick Switcher inputs/results (`16px`/`13px`), and modal inputs (`14px`).
  - Rounded all remaining tight corners in Control Deck (`styles.css`: preview box `16px`, tabs `14px`/`11px`, surface panels `16px`, WE cards `14px`, look buttons `13px`, property rows & library items `12px`).
- **GPU-Composited Apple Spring Motion (`LiquidGlass-Plus.theme.css`, `styles.css`)**:
  - Added `@keyframes lg-sheet-spring` for modals, toasts, and Spotlight Quick Switcher; added `@keyframes vw-surface-enter` for Control Deck tab switching; added spring lift/squash (`translateY` + `scale`) on server dock icons, sidebar row icon tilts, emoji grid hover zooms, Control Deck WE/look cards, and bouncy toggle thumbs (strictly `transform`/`opacity` + interaction-triggered so idle GPU remains at `0%`).
- **Faster Startup, PKG Lookups & Scene Loading (`native.ts`, `index.tsx`)**:
  - Added O(1) `entryMap` inside `parsePkgHeader()` / `pkgHeaderCache`, cached parsed `config.json` by `mtimeMs` (`weConfigCache`), coalesced concurrent `discoverPaths()` calls (`discoveryInFlight`) with standard Steam path probing before spawning `reg.exe`, and added `warmVideoWallpaperRuntime()` to initialize TCP + Rust WASM + config in parallel at plugin startup.
  - Pre-rendered cached GPU poster snapshots (`paintCachedSnapshotBackdrop`) and wallpaper accent tinting immediately on tick 1 before IPC resolves, and deferred `detectGpuAdapterOnce()` ANGLE probing off initial mount.

## v2.8.1 — Adaptive Caustic Vibrancy, Zero Scroll DOM Churn & Popout Polish
- **Adaptive Caustic Glint & Text Halo (`LiquidGlass-Plus.theme.css`)**: Added `--lg-caustic-top` modulated by Rust-computed `--lg-dim` so top bevel highlights automatically soften over bright backdrops, plus a subtle `0 1px 2px` legibility halo on channel titles & chat timestamps over active wallpapers in dark modes.
- **Zero Wheel-Scroll & Pointer DOM Churn (`plugins/VideoWallpaper/index.tsx`)**: Removed unused `data-lg-scrolling` / `data-vw-ui-busy` root `<html>` attribute writes on every wheel/longtask tick, gated `noteUiScrollActivity()` cleanly to active `liveUiGuard` Web/WebGL scenes, and added an early return on `handlePointerMoveForScene()` when parallax/trails/web-scenes are inactive.
- **Popout, Forum Tags & Control Deck Polish (`LiquidGlass-Plus.theme.css`, `styles.css`)**: Extended curved Fresnel glass styling to Inbox/Recent Mentions containers, Forum `.pill_` tags, and active Settings navigation pills (`itemContainer_`), and added top caustic glints + hover accent borders to Control Deck look buttons and library items.

## v2.8.0 — Directional Light Fresnel Rims, Rust WASM Light-Vector & Zero-Nested-Readback Polish
- **Rust WASM Directional Light-Vector Extraction (`wasm_analyze_dominant_color`)**: Extended `#![no_std]` `texDecoder.wasm` (`13.5 KB`) with single-pass brightness-weighted centroid coordinates and fast polynomial `atan2_f32_deg` (`out_meta_ptr[4]`), computing each wallpaper's dominant light direction (`--lg-light-angle`) once per frame load in `native.ts` & `index.tsx` so glass highlights align physically with the scene's light source.
- **Curved 1px Diagonal Fresnel Crystal Bevels (`--lg-fresnel-edge`)**: Upgraded embeds, attachments, polls, waveforms, active-now cards, forum/addon cards, profile widgets, and Control Deck panels (`styles.css`) to use `background-clip: padding-box, border-box` crystal gradient rims around rounded corners with zero extra compositor cost.
- **Nested Backdrop-Filter & Paint Churn Elimination (`LiquidGlass-Plus.theme.css`)**:
  - Removed nested `backdrop-filter` readback on message hover action bars (`buttonsInner_`) while keeping frosted menu glass and dual-lobe specular bevels.
  - Replaced infinite `lg-unread-pulse` animations inside frosted sidebars and non-composited `box-shadow` voice speaking loops (`lg-speaking-ring`) with static luminous glow rings, and removed `box-shadow` transitions from scrollbar thumbs.
  - Added frosted Liquid Glass capsule styling to `.jumpToPresentBar_` and `.newMessagesBar_`.

## v2.7.1 — Zero-Idle-GPU Performance Pass & GitHub Reformat
- **Theme GPU Streamlining (`LiquidGlass-Plus.theme.css`, `QuickCSS-Snippet.css`)**: Removed Houdini `@property --dapple-accent` global transitions, redundant `contrast()/brightness()` filter passes, infinite idle ambient bokeh keyframe animations, and hover SVG color-matrix filters in favor of fast single-pass `blur() saturate()` glass tokens + pure CSS `drop-shadow` highlights. Updated theme metadata to `@version 2.7.1`.
- **VideoWallpaper Runtime Optimizations (`plugins/VideoWallpaper/index.tsx`)**:
  - Made Rust WASM DOM SVG 2D SDF refraction lenses (`#vw-sdf-*`) opt-in via **`enableSdfRefraction`** (`default: false`), automatically cleaning `#equicord-vw-sdf-svg` when toggled off.
  - Replaced the fullscreen CSS `blur(44px)` shader on the `contain` ambient backdrop canvas with offscreen `48x27` `ctx.filter` pre-blur at `600ms` intervals (`650ms` for GIF/WebP), setting DOM `filter: none`.
  - Capped Auto WebGL DPR (`webglRenderScale: 0`) at `Math.min(window.devicePixelRatio || 1, 1.0)`, defaulted `parallaxDepth` to `0`, hid inactive stage layers with `display: none`, and capped simultaneous `.vc-lg-ripple` rings to `2`.
- **GitHub & CI Hygiene**: Reformatted `README.md` and `docs/ARCHITECTURE.md` to reflect actual binary sizes (`13.1 KB` `texDecoder.wasm`), performance tuning knobs, and consistent release packaging; added CSS brace validation to `.github/workflows/ci.yml`.

## v2.7.0 — 2D SDF Optical Lenses, Dual-Lobe Specular Rims & Regular/Clear Materials
- **True 2D SDF Refraction Lenses (`wasm_generate_sdf_lens_rgba`)**: Added a `#![no_std]` Rust WASM 2D Rounded-Rect Signed Distance Field displacement PNG generator using gravitational inverse-power bezel compression (`(1 + 4t)^(-2)`) and normal-aligned edge vectors, injected as `<feImage>` DOM SVG filters (`#vw-sdf-composer`, `#vw-sdf-tool`, `#vw-sdf-glass`) with `color-interpolation-filters="sRGB"` to refract all 4 sides and rounded corners in Chromium.
- **Symmetric Dual-Lobe Specular Rims & Progressive Scroll Edge (`LiquidGlass-Plus.theme.css`)**: Upgraded panel/control bevels to directional lit top-left specular rims + internal bottom-right back-wall reflections + diagonal sheen gradients, and added progressive scroll-edge feather blur behind the floating chat header.
- **Apple `Regular` / `Clear` Glass Materials & Luminance Hysteresis (`glassMaterial`)**: Added selectable `Regular` (`blurScale: 1`) vs `Clear` (`blurScale: 0.35`, `dim: 0.14`) surface presets plus EMA-style hysteresis thresholds (`0.45` / `0.60`) driven by Rust WASM frame luminance analysis to prevent flicker near light/dark thresholds.
- **Native Server, Scene & Runtime Optimizations**: Added bounded `pkgHeaderCache` (`parsePkgHeader`) and `webHtmlCache` (`serveFolderAsset`), wired Rust WASM `wasm_downsample_rgba` directly inside `.tex` PNG decoding for ultra-4K textures, added silence-backoff (`25ms -> 160ms`) audio polling in `sceneRunner.js`, and gated `mediaSyncTimer` / `paintAmbientFrame` to skip idle work.

## v2.6.0 — Rust WASM/WASAPI Upgrade, Anti-Flicker Engine, Parallax & Theme Polish
- **Floating User Panel & Scroll Jank Fixes (`LiquidGlass-Plus.theme.css`)**:
  - Sealed floating `.panels_` (`overflow: clip`, `isolation: isolate`) and rounded Quest / Activity / RPC / Nameplate layers cleanly inside `var(--dp-r-card)` corners.
  - Replaced heavy `dp-materialize` (`filter: blur` + `scale`) menu/tooltip/popout animations with flicker-free opacity fades (`lg-fade-in`) and shrunk offscreen SVG displacement lens buffers (`--dp-lens-composer`, `--dp-lens-tool`, `--dp-lens-glass`).
  - Removed SVG displacement & hover transform jumps from message hover action bars (`buttonsInner_`) and embeds/attachments; isolated `[data-list-id="chat-messages"]` compositor layers and paused ambient bokeh drift during scrolling/UI bursts.
- **Supercharged Rust Core (`rust-wasm`, `rust-audio`, `install-plugin.ps1`)**:
  - Added `#![no_std]` `wasm_analyze_dominant_color` (4096-bucket HSL-shaped accent quantization + WCAG luminance) and `wasm_downsample_rgba` to `texDecoder.wasm`.
  - Expanded `vw-audio-sidecar.exe` with Rust-side `bass`/`mid`/`treble`/`rms` energy bands, spectral-flux `beat` detection, WASAPI `deviceGen` hot-swap tracking, `/health` telemetry, and `/spectrum-v2` binary framing.
  - Updated `install-plugin.ps1` to auto-build and deploy both `texDecoder.wasm` and `vw-audio-sidecar.exe`.
- **VideoWallpaper Stability & Visual Upgrades**:
  - Added anti-flicker content reveal gates (`requestVideoFrameCallback`, `img.decode()`, dual-`rAF` `sceneRunner.js` ready signal) and LRU GPU poster snapshots (`_gpu.jpg`).
  - Added `PerformanceObserver('longtask')` + scroll UI-pressure FPS guard (`liveUiGuard`), 3D mouse depth parallax (`parallaxDepth`), batched canvas cursor comet/ring FX (`cursorFx`), Rust WASM dominant accent extraction (`dominantAccentFallback`), and Wallpaper Engine `preset` picture/slideshow crossfade rotation.

## v2.5.0 — Loop 3: Click Shockwave Ripple, Soft Scroller Masks, Playlist Rotation & GPU Guard
- **Optical Click Shockwave Ripple (`enableClickRipple`)**: Spawns a transient chromatic refraction ring (`.vc-lg-ripple`) with cyan/magenta dispersion at cursor click coordinates across Discord buttons, channel pills, and Control Deck cards (max 4 simultaneous rings, zero idle cost).
- **Masked Soft Edge Scrollers**: Vertical linear mask feathering along Discord channel lists and member sidebars so scrolling melts smoothly underneath frosted headers.
- **Wallpaper Engine Auto-Rotation & Shuffle (`weRotationMinutes`, `weRotationShuffle`)**: Timed playlist cycling (`15m` / `30m` / `1h` / `3h`), one-click **`Next`** button in Control Deck & Toolbox, plus `/wallpaper action:Next Wallpaper` slash command.
- **GPU Adapter Diagnostic Guard (`detectGpuAdapterOnce`)**: Inspects active WebGL2 adapter (`WEBGL_debug_renderer_info`) safely and surfaces GPU/Software renderer info directly in the Control Deck footer.

## v2.4.0 — Loop 2: Universal Now Playing, Fallback BGM, Occlusion & Optical Theme FX
- **Native Windows SMTC Now Playing (`getWallpaperEngineNowPlaying`)**: Persistent Windows Runtime session bridge feeds live title, artist, album, timeline, and cover artwork thumbnails from any desktop/browser player (YouTube Music, Chrome/Edge, Apple Music, VLC, Spotify) cleanly to WebWallGL and Web wallpapers.
- **Fallback Scene BGM Audio (`sceneAudioUrl`)**: Extracts `.mp3`/`.ogg`/`.wav` audio tracks from packed `scene.pkg` files and streams them via `206 Partial Content` cleanly when running scenes in `Living 4K` / `GIF` / `Still` fallback modes.
- **Opaque Modal & Lightbox Occlusion Throttling (`vw:occlusion`)**: Automatically throttles background WebGL rendering when fullscreen Discord Settings or media lightbox modals obscure >= 72% of the viewport (while keeping previews live inside VideoWallpaper Settings).
- **Liquid Glass+ Theme Optical Overhaul (Section 16)**:
  - Smooth GPU scrolling (`scroll-behavior: smooth`, `overscroll-behavior-y: contain`) & glowing scrollbar thumbs.
  - Multi-layer drifting bokeh particles behind frosted panels (auto-pauses when unfocused/paused/reduced motion).
  - Real SVG RGB chromatic aberration (`--dp-lens-chroma`) and cyan/magenta prismatic edge dispersion.
  - Tactile spring press squash (`scale(0.958)`) and radial hover feedback across buttons, dock controls, and Control Deck cards.

## v2.3.0 — Comprehensive Loop Upgrade & Repository Overhaul
- **Spotify & Rich Presence Now Playing (`weMediaSync`)**: Real-time track, artist, album, cover art, progress, and playback state forwarded to both WebGL `scene.setMedia()` and Web HTML `weWebShim` wallpapers, with two-way playback controls (`play`, `pause`, `skipNext`, `skipPrevious`) backed by `SpotifyStore` and Rust hardware `VK_MEDIA_*` keys.
- **Rust Decoder & Audio Expansion**: Added **DXT3 (`format === 6`)** decoding in `texDecoder.wasm` & `native.ts`, plus `/media-control` endpoint in `vw-audio-sidecar.exe`.
- **Interactive Input & Focus Safety**: Added mouse click pulse preservation (`>= 20ms` up edge), mouse `wheel` forwarding (`vw:wheel`), **Smart Focus Handback** for rogue Web wallpapers, **`Simple_Audio_Bars`** idle layer suppression, Streamer Mode auto-pause, `webglVideoTexScale`, and `/wallpaper` Discord slash commands.
- **Optical Glass Theme Upgrade**: Added CSS Houdini `@property --dapple-accent` smooth `420ms` color interpolation across Discord surfaces when switching WE themes.
- **PluginModal Footer Integration**: Added native Equicord `Website` and `Source Code` tooltip icon links directly alongside the Favorite star button.

## v2.2.0 — WebWallGL + Rust Hybrid Engine
- Embedded MIT-licensed `WebWallGL v3.1.1` for real-time interactive Wallpaper Engine `scene.pkg` / `scene.json` shaders and particles.
- Added `#![no_std]` Rust `texDecoder.wasm` (`LZ4`, `DXT1`, `DXT5`, `RGBA8888`, `RG88`, `R8`, 2x downsample, PNG CRC32).
- Added native Windows Rust `vw-audio-sidecar.exe` (`WASAPI` loopback + 1024-pt Hann FFT) for live desktop audio-reactive wallpapers.
- Fixed legacy default scenes (`audiophile`, `techno`) lacking explicit `"type"` in `project.json`.

## v2.1.0 — Conditional WE Properties & Control Deck Redesign
- Redesigned UI into a 3-tab Liquid Glass Control Deck (`Wallpaper Engine`, `Properties`, `Looks & Library`).
- Ported safe WE `condition` evaluator (`weCond.ts`), zero-copy MP4 faststart (`mp4Vfs.ts`), WE web shim (`weWebShim.js`), focus guard (`weFocusGuard.js`), and flicker-free stage switching.
