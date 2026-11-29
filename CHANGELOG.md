# Changelog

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
