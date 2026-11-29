# Nhật ký thay đổi

[English](CHANGELOG.md) • **Tiếng Việt**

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
