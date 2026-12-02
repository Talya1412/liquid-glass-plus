# Kiến trúc VideoWallpaper + Liquid Glass+

[English](ARCHITECTURE.md) • **Tiếng Việt**

## Luồng xử lý runtime từ đầu đến cuối

```mermaid
flowchart LR
    subgraph WE["Steam / Wallpaper Engine"]
        CFG["config.json (selected, wproperties)"]
        PKG["scene.pkg (PKGV + .tex + SceneScript)"]
        WEB["index.html (Hình nền Web)"]
        VID[".mp4 / .webm / ảnh preset"]
    end

    subgraph HOST["Tiến trình chính Equicord (native.ts)"]
        SRV["Máy chủ HTTP loopback 127.0.0.1 (pkgHeaderCache + webHtmlCache)"]
        VFS["mp4Vfs (Faststart 206 Range không sao chép)"]
        WASM["texDecoder.wasm (Rust #![no_std] SIMD128, 26.1 KB)"]
        AUDIO["vw-audio-sidecar (Windows WASAPI / Linux parec-pw-record + MPRIS / macOS osascript; no macOS loopback)"]
        SPLASH["splashBridge.ts (SHA-256 ASAR / Vesktop Boot Splash)"]
        DEPOT["depotDownloader.ts + updaterBridge.ts (Workshop đa OS + Đổi Phiên Bản)"]
    end

    subgraph RENDER["Renderer Discord (index.tsx)"]
        DECK["Control Deck 5 tab (ẩn Properties khi trống) + weCond.ts + i18n EN/VI"]
        STAGE["Cổng 2 lớp không nhấp nháy + ảnh GPU snapshot (_gpu.jpg)"]
        AMBIENT["Nền ctx.filter ngoài màn hình 48x27"]
        STORES["SpotifyStore / PresenceStore / StreamerMode"]
        CMD["Lệnh slash /wallpaper"]
        GLASS["LiquidGlass-Plus.theme.css hoặc Standalone Glass Shell + Regular/Clear & SDF tùy chọn"]
    end

    subgraph SCENE["Iframe sandbox"]
        SLIVE["sceneLive.html + sceneRunner.js + WebWallGL v3.1.1"]
        WSHIM["weWebShim.js + weFocusGuard.js"]
    end

    CFG --> SRV
    PKG --> WASM --> SRV
    VID --> VFS --> SRV
    WEB --> WSHIM --> SRV
    SRV --> SLIVE
    SRV --> WSHIM
    AUDIO -- "Phổ 64 băng L/R + VK_MEDIA" --> SLIVE
    STORES -- "vw:media (Đang phát)" --> SLIVE
    STORES -- "vw:media / hành động" --> WSHIM
    DECK --> STAGE
    STAGE --> AMBIENT
    STAGE --> GLASS
```

## Các thành phần

| Thành phần | Vai trò | Công nghệ |
| --- | --- | --- |
| `plugins/VideoWallpaper/index.tsx` + `vw*.ts(x)` | Bộ điều khiển renderer dạng module (`vwStage.ts`, `vwGlass.ts`, `vwMediaBridge.ts`, `vwInteraction.ts`, `vwWeManager.ts`, `vwControlDeck.tsx`, `vwStudioControls.tsx`, `vwSettings.ts`, `vwState.ts`, `vwI18n.ts`, `vwPresets.ts`, `vwTypes.ts`) gắn **VideoWallpaper Studio** đồng nhất vào **Equicord Settings**, Kính độc lập, giao diện Steam Workshop, viền Prism bám chuột và lệnh `/wallpaper` | TypeScript + React |
| `plugins/VideoWallpaper/native.ts` + `clientPaths.ts`, `splashBridge.ts`, `depotDownloader.ts`, `zipExtract.ts` + các module native | Điểm vào Electron IPC ủy quyền cho `weDiscovery.ts` (quét đa ổ `C:`–`Z:`, Registry, Lively/Sucrose & trình cào đệ quy đa phương tiện `crawlAllUserPaths`), `workshopBridge.ts` (duyệt Steam qua `net.fetch`, tải CDN & **Headless SteamCMD**), `updaterBridge.ts` (kiểm tra Release, đổi bất kỳ phiên bản, cập nhật theme/sidecar & rebuild Equicord), `mediaServer.ts`, `pkgReader.ts`, `texCodec.ts`, `audioSidecar.ts`, `smtcBridge.ts` và `nativeTypes.ts` | Node.js / Electron |
| `plugins/VideoWallpaper/rust-wasm/` | Bộ giải mã `#![no_std]` `wasm32-unknown-unknown` + SIMD128 cho LZ4 theo khối, DXT1/DXT3/DXT5/RGBA/RG88/R8, trần heap `128 MiB`, thu nhỏ SIMD 2×, màu chủ đạo + độ sáng + vector ánh sáng, đạo hàm giải tích PNG SDF $p=4$ liên tục $G^2$, CRC32 | Rust (`.wasm`) |
| `plugins/VideoWallpaper/rust-audio/` | FFT 1024 điểm dùng chung; Windows WASAPI loopback + `VK_MEDIA`; Linux `parec` / `pw-record` + `playerctl` / MPRIS; macOS `osascript` điều khiển media (chưa có loopback capture) | Rust (`dsp.rs`, `win_wasapi.rs`, `unix_audio.rs`) |
| `plugins/VideoWallpaper/sceneRunner.js` | Bộ chuyển WebWallGL v3.1.1 (canvas đóng băng đồng bộ khi tạm dừng/mất focus, dừng poll audio khi ẩn, media, wheel, pointer, guard DPR/FPS, tự ẩn `Simple_Audio_Bars`) | Vanilla JS |
| `plugins/VideoWallpaper/weCond.ts` | Bộ đánh giá biểu thức AST an toàn cho thuộc tính có điều kiện của Wallpaper Engine | TypeScript |
| `plugins/VideoWallpaper/mp4Vfs.ts` | Bố cục Range ảo không sao chép, dời atom `moov` của MP4 để stream faststart | TypeScript |
| `themes/LiquidGlass-Plus.theme.css` | Viền Fresnel cong 1px (`--lg-light-angle`), quang học kính một lớp, viền bóng kép, làm mờ dần mép cuộn, biến `Regular`/`Clear`, không tốn paint lúc rảnh | CSS |

## Ngôn ngữ giao diện (i18n)

- `uiLanguage` (`auto` / `en` / `vi`) quyết định ngôn ngữ; `auto` đọc `document.documentElement.lang` hoặc `navigator.language`.
- Chuỗi Control Deck dùng `t(en, vi)`. Thông báo toast, trạng thái, lỗi và tin nhắn bot đi qua `localizeRuntime()` (bảng khớp chính xác + mẫu regex).
- Mô tả và nhãn lựa chọn của setting được gắn getter bởi `localizeSettingDefs()` nên đổi ngôn ngữ có hiệu lực khi giao diện vẽ lại.
- Toàn bộ chuỗi Tiếng Việt trong mã nguồn plugin được viết bằng `\uXXXX` để CI pure-ASCII luôn đạt.

## Standalone Glass Shell

- `syncStandaloneShellState()` đặt `data-vw-standalone="true"` trên `<html>` chỉ khi có hình nền đang chạy và (`standaloneGlassShell` = `on`, hoặc `auto` mà không phát hiện theme kính ngoài sử dụng hệ `--lg-panel-bg` / `--lg-panel-filter`).
- CSS được giới hạn trong `html[data-vw-active='true'][data-vw-standalone='true']`: làm trong suốt khung ứng dụng và thêm panel kính mờ một lớp (`backdrop-filter`) cho sidebar, chat, danh sách thành viên, ô soạn tin, menu và modal, hỗ trợ cả `theme-light`.
