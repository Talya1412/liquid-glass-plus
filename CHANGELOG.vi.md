# Nhật ký thay đổi

[English](CHANGELOG.md) • **Tiếng Việt**

## Chưa phát hành — Tái cấu trúc Module, Squircle SDF & Nâng cấp Apple HIG
- **Tái cấu trúc module plugin (`plugins/VideoWallpaper/`)**:
  - Tách `index.tsx` (5,654 dòng -> 338 dòng) thành các module chuyên trách (`vwTypes.ts`, `vwPresets.ts`, `vwI18n.ts`, `vwSettings.ts`, `vwState.ts`, `vwGlass.ts`, `vwMediaBridge.ts`, `vwInteraction.ts`, `vwStage.ts`, `vwWeManager.ts`, `vwControlDeck.tsx`).
  - Tách `native.ts` (3,234 dòng -> 139 dòng) thành các module native chuyên biệt (`nativeTypes.ts`, `texCodec.ts`, `pkgReader.ts`, `mediaServer.ts`, `audioSidecar.ts`, `weDiscovery.ts`, `smtcBridge.ts`), gộp logic trùng lặp khi parse HTTP `Range` & đóng gói PNG, đồng thời xử lý race condition khi khởi động SMTC worker đồng thời.
- **Nâng cấp quang học Liquid Glass & chuẩn Apple HIG**:
  - Nâng cấp `wasm_generate_sdf_lens_rgba` (`plugins/VideoWallpaper/rust-wasm/src/lib.rs`) sang SDF squircle siêu elip $p=4$ liên tục $G^2$ (`sdf_squircle_box`) và dựng lại `texDecoder.wasm` (`14.2 KB`).
  - Bổ sung giảm chói thích ứng cho chế độ `Clear` trên nền sáng (`0.26` thay vì `0.14`) trong `vwGlass.ts`.
  - Nâng cấp Standalone Glass Shell với ánh sáng định hướng `--lg-light-angle`, viền specular hai cực, mặt nạ mờ mép cuộn và fallback đầy đủ cho `prefers-reduced-transparency` / `prefers-reduced-motion` trong `vwGlass.ts`, `styles.css`, `LiquidGlass-Plus.theme.css` và `QuickCSS-Snippet.css`.
- **Dọn dẹp phát hành & tài liệu**: Gỡ `VideoWallpaper-ControlDeck-Demo.mp4` khỏi release `v2.10.1` và cập nhật `README.md`, `README.vi.md`, `docs/ARCHITECTURE.md`, `docs/ARCHITECTURE.vi.md`.

## v2.10.1 — Việt hóa toàn bộ Setting, Thông báo & Tài liệu Tiếng Việt
- **Việt hóa đầy đủ mọi phần trong plugin (`plugins/VideoWallpaper/index.tsx`)**:
  - Dịch toàn bộ 47 mô tả setting và nhãn lựa chọn (`localizeSettingDefs()`), cập nhật trực tiếp trong cửa sổ cài đặt plugin ngay khi đổi `uiLanguage` hoặc bấm nút **EN | VI**.
  - Dịch thông báo `showToast`, trạng thái phát / lỗi (`localizeRuntime()`), menu chuột phải Toolbox, mô tả plugin và lệnh slash `/wallpaper` (gồm cả phản hồi bot).
- **Bộ tài liệu Tiếng Việt đầy đủ**:
  - Thêm [`README.vi.md`](README.vi.md), [`docs/ARCHITECTURE.vi.md`](docs/ARCHITECTURE.vi.md) và [`CHANGELOG.vi.md`](CHANGELOG.vi.md), gắn liên kết chéo từ [`README.md`](README.md) và [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## v2.10.0 — Kính Độc Lập (Standalone Glass Shell), Tooltip Hướng dẫn & Tiếng Việt
- **Kính Độc Lập (`plugins/VideoWallpaper/index.tsx`)**: `VideoWallpaper` chạy đẹp ngay trên Discord/Equicord gốc mà không cần theme ngoài (`Dapple` / `LiquidGlass-Plus`). Tự động bật lớp kính mờ một lớp (`auto`), hoặc chỉnh `on` / `off` trong Control Deck & setting `standaloneGlassShell`.
- **Hướng dẫn khi trỏ chuột**: Thêm tooltip cho toàn bộ nút, chế độ vừa khung, tab, chế độ scene, bộ lọc, look preset, WebGL FPS / Render Scale, thư viện preset và badge `?`.
- **Tùy chọn Tiếng Việt**: Thêm `uiLanguage` (`auto` / `en` / `vi`) và công tắc **EN | VI** ở góc trên Control Deck.

## v2.9.1 — Sửa lọt viền trên/dưới & độ khít màn hình
- Cập nhật `syncContainLayout()` và `getWebWallGlFit()` để chế độ `contain` tự phủ tràn khi tỷ lệ gần màn hình (`0.85x .. 1.28x`), chuyển stage sang `100%` tránh hở `1px` khi Windows scale `125%`/`150%`, và ẩn hình nền tĩnh của `body` khi `VideoWallpaper` đang chạy.

## v2.9.0 — Đồng bộ bo góc Squircle, Chuyển động Spring & Tăng tốc tải
- Bổ sung bo góc squircle cho danh sách kênh, banner, `.panels_`, thanh tìm kiếm, khung chat, popout, modal và thẻ Control Deck; thêm chuyển động Apple spring nhẹ bằng GPU (`transform`/`opacity`); tối ưu cache `entryMap` PKG, `weConfigCache`, `discoveryInFlight` và khởi động song song `warmVideoWallpaperRuntime()`.
