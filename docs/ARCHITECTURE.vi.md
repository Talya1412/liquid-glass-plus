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
        WASM["texDecoder.wasm (Rust #![no_std] 14.2 KB)"]
        AUDIO["vw-audio-sidecar.exe (Rust WASAPI + FFT 1024 điểm)"]
    end

    subgraph RENDER["Renderer Discord (index.tsx)"]
        DECK["Control Deck 3 tab + weCond.ts + i18n EN/VI"]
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
| `plugins/VideoWallpaper/native.ts` + các module native | Điểm vào Electron IPC gọn nhẹ ủy quyền cho `weDiscovery.ts`, `workshopBridge.ts` (tìm kiếm Steam Workshop, tải CDN trực tiếp & theo dõi Steam Subscribe tự động), `updaterBridge.ts` (kiểm tra GitHub Releases, cập nhật theme/sidecar & tự rebuild Equicord + khởi động lại Discord), `mediaServer.ts`, `pkgReader.ts`, `texCodec.ts`, `audioSidecar.ts`, `smtcBridge.ts` và `nativeTypes.ts` | Node.js / Electron |
| `plugins/VideoWallpaper/rust-wasm/` | Bộ giải mã `#![no_std]` `wasm32-unknown-unknown` cho LZ4 + DXT1/DXT3/DXT5/RGBA/RG88/R8, thu nhỏ box, màu chủ đạo 4096 bucket + độ sáng + vector ánh sáng định hướng, tạo PNG SDF squircle $p=4$ liên tục $G^2$, CRC32 PNG | Rust (`.wasm` `14.2 KB`) |
| `plugins/VideoWallpaper/rust-audio/` | Máy chủ HTTP loopback tạm thời + FFT 1024 điểm từ WASAPI loopback của Windows (`bass`/`mid`/`treble`/`beat`) + điều khiển `VK_MEDIA` phần cứng | Rust + `ole32` / `user32` |
| `plugins/VideoWallpaper/sceneRunner.js` | Bộ chuyển cho WebWallGL v3.1.1 (poll audio có lùi khi im lặng, media, wheel, pointer, guard DPR/FPS, tự ẩn `Simple_Audio_Bars`) | Vanilla JS |
| `plugins/VideoWallpaper/weCond.ts` | Bộ đánh giá biểu thức AST an toàn cho thuộc tính có điều kiện của Wallpaper Engine | TypeScript |
| `plugins/VideoWallpaper/mp4Vfs.ts` | Bố cục Range ảo không sao chép, dời atom `moov` của MP4 để stream faststart | TypeScript |
| `themes/LiquidGlass-Plus.theme.css` | Viền Fresnel cong 1px (`--lg-light-angle`), quang học kính một lớp, viền bóng kép, làm mờ dần mép cuộn, biến `Regular`/`Clear`, không tốn paint lúc rảnh | CSS |

## Ngôn ngữ giao diện (i18n)

- `uiLanguage` (`auto` / `en` / `vi`) quyết định ngôn ngữ; `auto` đọc `document.documentElement.lang` hoặc `navigator.language`.
- Chuỗi Control Deck dùng `t(en, vi)`. Thông báo toast, trạng thái, lỗi và tin nhắn bot đi qua `localizeRuntime()` (bảng khớp chính xác + mẫu regex).
- Mô tả và nhãn lựa chọn của setting được gắn getter bởi `localizeSettingDefs()` nên đổi ngôn ngữ có hiệu lực khi giao diện vẽ lại.
- Toàn bộ chuỗi Tiếng Việt trong mã nguồn plugin được viết bằng `\uXXXX` để CI pure-ASCII luôn đạt.

## Standalone Glass Shell

- `syncStandaloneShellState()` đặt `data-vw-standalone="true"` trên `<html>` chỉ khi có hình nền đang chạy và (`standaloneGlassShell` = `on`, hoặc `auto` mà không phát hiện theme kính ngoài như Dapple / LiquidGlass-Plus).
- CSS được giới hạn trong `html[data-vw-active='true'][data-vw-standalone='true']`: làm trong suốt khung ứng dụng và thêm panel kính mờ một lớp (`backdrop-filter`) cho sidebar, chat, danh sách thành viên, ô soạn tin, menu và modal, hỗ trợ cả `theme-light`.
