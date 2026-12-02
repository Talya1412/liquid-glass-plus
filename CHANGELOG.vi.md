# Nhật ký thay đổi

[English](CHANGELOG.md) • **Tiếng Việt**

## v3.2.0 — Tương Thích Đa Hệ Điều Hành & Đa Client, Custom Màn Hình Khởi Động Discord, DepotDownloader + Quét QR, Thiết Kế Lại Studio & Nâng Cấp Lõi Rust
- **Sửa Triệt Để Lỗi Đổi Phiên Bản & Hỗ Trợ Đa Client (`updaterBridge.ts`, `clientPaths.ts`, `zipExtract.ts`)**:
  - Thay thế PowerShell `Expand-Archive` bằng bộ giải nén ZIP thuần Node (`zipExtract.ts`), dọn sạch file thừa giữa các phiên bản (`v2.x` <-> `v3.x`), sao lưu & tự rollback nếu build lỗi, và build đồng bộ `pnpm build` trước khi khởi động lại Discord.
  - Tự động nhận diện **Equicord**, **Vencord**, **Vesktop**, **Equibop** và **Legcord** trên Windows, macOS và Linux.
- **Tùy Biến Màn Hình Khởi Động Discord (`splashBridge.ts`, `vwStudioControls.tsx`, `themes/LiquidGlass-Plus.theme.css`)**:
  - Ra mắt **Custom Discord Boot Splash Studio** với bản xem trước trực quan, 4 giao diện kính quang học (`Obsidian Prism`, `Liquid Aurora`, `Crimson Prism`, `Minimal Glass`), tiêu đề/phụ đề tùy chỉnh, đóng gói ASAR kèm tính lại checksum `SHA-256` & khôi phục 1-chạm `.lg-backup`, hỗ trợ thêm Vesktop/Equibop và màn hình chờ kính trong app.
- **Steam Workshop Đa Nền Tảng (DepotDownloader + Đăng Nhập Mã QR Steam) (`depotDownloader.ts`, `workshopBridge.ts`, `weDiscovery.ts`)**:
  - Tiếp thu kiến trúc từ [`dsh-wallpaper-engine`](https://github.com/elysia395/dsh-wallpaper-engine) với DepotDownloader 3.4.0 kiểm tra `SHA-256` cho Windows, macOS, Linux, hỗ trợ **Quét Mã QR Steam trên điện thoại**, lọc đa tag và tự quét Steam Native/Flatpak/Snap trên Linux & macOS.
- **Thiết Kế Lại UI/UX Control Deck & Gộp Setting Gọn Gàng (`vwSettings.ts`, `vwControlDeck.tsx`, `vwStudioControls.tsx`, `styles.css`)**:
  - Gộp hơn 40 tùy chọn rườm rà thành 2 bộ cấu hình thông minh **Hiệu Năng (`Eco | Balanced | Ultra`)** & **Chuyển Động (`Static | Minimal | Prism | Vivid`)** kết hợp khung accordion thu gọn theo phong cách [`obsidian-prism`](https://github.com/RMvdesi/obsidian-prism), thanh trạng thái OS/Client, bộ chọn file hệ điều hành zero-copy (`pickLocalWallpaperFile`), và nạp màu tức thì lúc khởi động (`primeColdBootSurface`).
- **Nâng Cấp Lõi Rust WASM & Audio Sidecar Đa Nền Tảng (`rust-wasm/src/lib.rs`, `rust-audio/src/`)**:
  - Bật `simd128` cho `wasm32`, bỏ qua vùng lõi phẳng trong `wasm_generate_sdf_lens_rgba` + dùng `f32x4_sqrt` phần cứng WASM và thêm `wasm_wcag_contrast_milli`.
  - Tái cấu trúc `rust-audio` dùng chung `DspPipeline` cho Windows **WASAPI**, Linux **PipeWire/PulseAudio (`parec` / `pw-record` + `playerctl` MPRIS2)** và macOS **`osascript`**, giới hạn luồng HTTP đồng thời.

## v3.1.0 — Khôi Phục Độ Mượt, Giữ Hình Nền Đóng Băng Khi Mất Focus, Đổi Bất Kỳ Phiên Bản, Tải Workshop Không Cần Mở Steam & Cào Toàn Bộ Path User
- **Sửa Lỗi Mất / Ẩn Hình Nền Khi Chuyển Cửa Sổ (`sceneRunner.js`, `vwStage.ts`, `vwMediaBridge.ts`)**:
  - Khi Windows/Discord mất focus (`pauseWhenUnfocused`), `sceneRunner.js` chụp tức thì khung hình WebGL hiện tại lên lớp `<canvas>` đóng băng đồng bộ trước khi gọi `scene.pause()`, giữ hình nền hiển thị **100%** ở mức `0%` GPU thay vì để trình duyệt xóa trắng swapchain WebGL khi dừng vẽ.
  - Giữ nguyên `opacity` video/ảnh/web khi tạm dừng và tắt toàn bộ polling âm thanh WASAPI / media / occlusion lúc nền bị ẩn hoặc tạm dừng.
- **Sửa Lỗi Khựng / Tụt `15 FPS` Sau Bản `v3.0.0` (`sceneRunner.js`, `vwInteraction.ts`, `vwMediaBridge.ts`, `themes/LiquidGlass-Plus.theme.css`, `plugins/VideoWallpaper/styles.css`)**:
  - Sửa logic adaptive WebGL bị kẹt cứng ở `15`/`30 FPS` (do ngưỡng hồi phục `>= 48 FPS` bất khả thi và long-task lúc Discord vừa mở), thêm 5 giây ân hạn khởi động, và chỉ giảm xuống `min(baseFps, 30)` khi gặp tải UI GPU phần cứng.
  - Gỡ bỏ các điểm nghẽn CSS nặng từ `themes/LiquidGlass-Plus.theme.css`: lớp blur thứ 3 ở `.subtitleContainer_::after`, selector `:has(+ listItem_:hover)` trên dock server, `div.app_` scale `:has(...)`, `:has([class*="isSending_"])` + animation lặp trong danh sách tin nhắn, `text-shadow` khi cuộn từng tin nhắn và 2 lớp bokeh cố định toàn màn hình.
  - Thêm `content-visibility: auto` cho card Thư viện/Workshop và `ResizeObserver` cho viền Prism.
- **Sửa Giải Mã Rust WASM BC2/DXT3, Giới Hạn Heap & Backend Bất Đồng Bộ (`rust-wasm/src/lib.rs`, `texCodec.ts`, `pkgReader.ts`, `mediaServer.ts`, `workshopBridge.ts`)**:
  - Tách giải mã DXT3/BC2 4-bit alpha chuẩn xác khỏi DXT5/BC3, tối ưu vòng lặp R8/RG88, giới hạn heap WASM `128 MiB`, chuyển nén PNG sang thread pool bất đồng bộ (`getDecodedPngFromPkgAsync`) kèm gộp request trùng, kiểm tra `ETag` `304` trước khi giải nén và dùng `net.fetch` của Chromium trong `workshopBridge.ts` để duyệt Workshop ổn định qua proxy/DNS hệ thống.
- **Đổi Sang Bất Kỳ Phiên Bản Nào (`updaterBridge.ts`, `vwStudioControls.tsx`, `vwWeManager.ts`)**:
  - Bổ sung bộ **Switch Any Version** trong thẻ Auto-Updater liệt kê toàn bộ các bản phát hành GitHub (`v2.4.0`–`v3.1.0`), cho phép nâng cấp, hạ cấp hoặc cài lại chỉ bằng 1 nút bấm kèm đồng bộ theme, sidecar và rebuild Equicord.
- **Tải Steam Workshop Ngầm Không Cần Mở Cửa Sổ Steam (`workshopBridge.ts`, `vwStudioControls.tsx`)**:
  - Tích hợp **Headless SteamCMD Engine** (`%APPDATA%\Equicord\VideoWallpaper\steamcmd\`): tải âm thầm trong nền (`windowsHide: true`, không bật cửa sổ Steam UI) sau khi đăng nhập 1 lần cho các item SteamPipe App `431960` (không lưu mật khẩu thô, chỉ dùng token `config.vdf` của Valve), đồng thời giữ nguyên tải trực tiếp CDN HTTPS và tùy chọn mở `steam://` dự phòng.
- **Hỗ Trợ Đa Phương Tiện Mở Rộng & Cào Toàn Bộ Path Người Dùng (`weDiscovery.ts`, `nativeTypes.ts`, `vwStage.ts`, `vwControlDeck.tsx`, `vwSettings.ts`)**:
  - Mở rộng định dạng video/ảnh/động/âm thanh (`.ts`, `.m2ts`, `.wmv`, `.avi`, `.flv`, `.3gp`, `.f4v`, `.jfif`, `.apng`, `.svg`, `.ico`, `.tiff`, `AUDIO_EXTS`), nhận diện thư mục Lively/Sucrose (`LivelyInfo.json`) và file media rời ngay cả khi chưa cài Wallpaper Engine.
  - Quét thông minh mọi ổ đĩa `C:`–`Z:`, Registry `Steam App 431960`, `libraryfolders.vdf`, danh sách thư mục tùy chỉnh (`extraScanPaths` kèm nút `+ Folder`), và chế độ **Crawl All User Paths** tự quét đệ quy `Videos`, `Pictures`, `Downloads`, `Desktop`, `OneDrive`.

## v3.0.0 — Đại Tu Tối Ưu Toàn Hệ Thống (100% Phần Cứng), Theme Liquid Glass+ Độc Lập & Chuẩn Hoá Biến `--lg-*`
- **Theme Liquid Glass+ Độc Lập 100% — Xoá Sạch Tên `Dapple` (`themes/LiquidGlass-Plus.theme.css`, `themes/QuickCSS-Snippet.css`, `plugins/VideoWallpaper/styles.css`, `vwGlass.ts`)**:
  - Xoá bỏ toàn bộ chuỗi `Dapple` và biến `--dapple-*` / `--dp-*` trên theme, plugin, UI cài đặt và tài liệu; chuyển đồng bộ sang hệ token thuần `--lg-*` (`--lg-accent`, `--lg-gap`, `--lg-corners`, `--lg-brand`, `--lg-panel-bg`, `--lg-panel-filter`, v.v.).
  - Tích hợp sẵn toàn bộ bộ token nền tảng, bố cục khung Discord nổi trong suốt, nút cửa sổ tối giản, dock squircle, bảng màu Light/Dark và scroll-edge blur trực tiếp vào [`themes/LiquidGlass-Plus.theme.css`](themes/LiquidGlass-Plus.theme.css) (`@version 3.0.0`) — **không cần cài thêm bất kỳ theme ngoài nào**, đồng thời loại bỏ animation blur nặng khi mở menu và giảm tải layer GPU cho lưới card.
- **Lõi Rust Tận Dụng 100% Phần Cứng (`rust-wasm/src/lib.rs`, `rust-audio/src/main.rs`)**:
  - **WASM SIMD128 & Tối ưu vòng lặp (`texDecoder.wasm`, `17,780 B`)**: Bổ sung SIMD128 `average_rgba_2x_pair_simd` cho thu nhỏ 2×, `copy_within` theo khối cho LZ4, giải mã DXT1/DXT5 vùng lõi không kiểm tra biên lặp lại, quét `dominant_color` theo tọa độ nguyên và đạo hàm giải tích trực tiếp cho thấu kính SDF $p=4$ (giảm 5 lần phép tính mỗi pixel).
  - **WASAPI Event-Driven & Không Nghẽn HTTP (`vw-audio-sidecar.exe`)**: Thay vòng lặp `sleep(15ms)` bằng sự kiện Windows WASAPI (`CreateEventW` + `SetEventHandle`), tái sử dụng buffer FFT và dùng `try_lock` khi trả `/health` & `/spectrum` để luồng âm thanh không bao giờ bị chặn.
- **Backend Node Bất Đồng Bộ & Streaming Tiết Kiệm RAM (`mediaServer.ts`, `mp4Vfs.ts`, `pkgReader.ts`, `texCodec.ts`, `weDiscovery.ts`, `updaterBridge.ts`, `workshopBridge.ts`, `smtcBridge.ts`)**:
  - Chuyển kiểm tra `/media` và quét Wallpaper Engine sang `fs.promises` bất đồng bộ, cache luôn cả MP4 không hợp lệ (`kind: "none"`), sửa chuẩn `Range: bytes=-N`, tăng buffer stream lên `512 KiB`, đọc tăng dần header `scene.pkg`, nâng cache thư viện lên `1,024` mục, stream thẳng file `.zip` khi auto-update / tải Steam Workshop xuống đĩa (kèm gộp request trùng & `cooldown 20s` khi lỗi) và tái sử dụng PowerShell worker khi giải nén / bấm phím media.
- **Tối Ưu Pipeline GPU, WebGL & Tương Tác Chuột (`vwStage.ts`, `vwMediaBridge.ts`, `vwInteraction.ts`, `vwWeManager.ts`, `sceneRunner.js`, `weWebShim.js`, `vwGlass.ts`)**:
  - Loại bỏ reset bộ giải mã `<video>` hai lần khi đổi hình nền, chặn ghi trùng thuộc tính CSS/playback/timer, render ngay từ cache khi vừa bật Discord trước khi IPC xong, siết ngân sách điểm ảnh `DPR × TexScale` của WebGL theo phần cứng, cache DOM parallax & khung `DOMRect` viền Prism kèm gom frame rAF, dùng vòng đệm tuần hoàn cho hạt con trỏ FX, tái sử dụng canvas & buffer âm thanh trong `sceneRunner.js` / `weWebShim.js`.
- **Giao Diện React Gọn Nhẹ & Cache LRU (`vwControlDeck.tsx`, `vwStudioControls.tsx`, `index.tsx`, `vwSettings.ts`, `vwState.ts`, `vwI18n.ts`, `weCond.ts`)**:
  - Tách nhỏ `settings.use(...)` theo từng tab/preview để kéo slider không render lại cả danh sách hình nền, bọc `React.memo` cho card thư viện & Workshop kèm phân trang cuộn mượt 60 mục, gom trượt slider qua `requestAnimationFrame`, chống đua kết quả tìm kiếm Workshop (`searchReqSeq`), bỏ thẻ `<img>` thừa trong khung xem trước và nâng bộ nhớ đệm `weCond.ts` / `vwI18n.ts` lên chuẩn LRU O(1).

## v2.16.1 — Tích Hợp Motion Trực Tiếp Vào Plugin, Sửa Lỗi `.full-motion` & Tự Đồng Bộ QuickCSS
- **Khắc phục triệt để (`vwGlass.ts`, `LiquidGlass-Plus.theme.css`, `styles.css`, `install-plugin.ps1`, `updaterBridge.ts`)**:
  - Nhúng trực tiếp bộ chuyển động GPU (Modal Focus Depth `scale(0.982)`, `lg-layer-pop`, `lg-sheet-spring`, trượt tin nhắn `lg-msg-glide` + `.isSending_`, `lg-badge-pop`, reaction/channel/member spring) vào `vwGlass.ts` để Discord tự nhận toàn bộ hiệu ứng kể cả khi chỉ dùng theme ngoài (`Dapple`).
  - Đổi bộ lọc tắt hiệu ứng từ `html:not(.full-motion)` sang `html.reduce-motion` (tránh trường hợp Discord không gắn `.full-motion` làm mọi animation bị rút về `0.01ms`).
  - `install-plugin.ps1` và `updaterBridge.ts` tự động cập nhật `%APPDATA%\Equicord\settings\quickCss.css` nếu phát hiện đang chứa `@name Liquid Glass+`.

## v2.16.0 — Nâng Cấp Toàn Diện Animation, Motion & Hiệu Ứng Quang Học (Học Từ TSN_Misono)
- **Hệ thống đường cong chuyển động GPU (`themes/LiquidGlass-Plus.theme.css`, `themes/QuickCSS-Snippet.css`)**:
  - Bổ sung bộ biến tốc độ & đường cong mượt học từ `TSN_Misono` (`--lg-curve-snappy`, `--lg-curve-slash`, `--lg-curve-bounce`, `--lg-t-fast/med/slow`) đồng bộ cho menu, tooltip, popout, reaction và danh sách kênh/thành viên.
  - Thêm hiệu ứng **Focus Depth** (`scale(0.982)` lùi nền mượt khi mở modal / xem ảnh toàn màn hình), **Layer Pop-In** (`lg-layer-pop` cho cửa sổ Settings), **Trượt tin nhắn & trạng thái gửi** (`lg-msg-glide` + `.isSending_` không gây giật khi cuộn), và badge pop (`lg-badge-pop`), đều tôn trọng `prefers-reduced-motion` và `html:not(.full-motion)`.
- **Nâng cấp chuyển động Studio & Hiệu ứng con trỏ (`plugins/VideoWallpaper/styles.css`, `vwStage.ts`, `vwInteraction.ts`)**:
  - Thêm hiệu ứng chuyển tab `vw-surface-enter`, chấm tải `vw-dot-pulse`, độ nảy khi bấm nút, và bảo vệ giảm chuyển động trong `styles.css`.
  - Làm mượt chuyển cảnh hình nền (`520ms` cubic-bezier) trong `vwStage.ts` và nâng cấp vệt sáng chuột dạng đường cong Bezier bậc 2 + vòng xung kép hài hòa trong `vwInteraction.ts`.

## v2.15.0 — Cache Thư Viện WE, Bảo Vệ CPU Khi WebGL Phần Mềm, Snapshot Cold-Boot & Bộ Lọc Nhạc
- **Tăng tốc quét thư viện Wallpaper Engine (`weDiscovery.ts`)**:
  - Bổ sung `weResolvedItemCache` theo dấu thời gian `mtimeMs` của `project.json` / `scene.pkg` giúp mở lại Control Deck hoặc đồng bộ lại không phải đọc/giải mã lại hàng trăm header `.pkg`/`.tex` chưa thay đổi, nhưng vẫn cập nhật tức thì `isActive` và `wproperties` theo màn hình. Tự xóa sạch khi `invalidateDiscoveryCache()`.
- **Chống treo UI khi WebGL phần mềm & Hiển thị Snapshot khi khởi động (`sceneRunner.js`, `vwStage.ts`, `vwMediaBridge.ts`, `vwGlass.ts`, `vwState.ts`)**:
  - Tự phát hiện GPU renderer phần mềm (`SwiftShader` / `Microsoft Basic Render Driver` / `llvmpipe`) trong `sceneRunner.js`, tự giới hạn WebGL xuống `15 FPS` khi bật `liveUiGuard` để giao diện Discord luôn mượt và gắn nhãn `SW` trên badge FPS.
  - Sửa điều kiện `paintCachedSnapshotBackdrop` trong `vwGlass.ts` để hiển thị ngay ảnh GPU snapshot đã lưu trong lúc khởi động lạnh WebGL trước khi khung hình 3D đầu tiên xuất hiện.
- **Lọc hình nền Nhảy Theo Nhạc & Tối ưu CSS (`vwControlDeck.tsx`, `styles.css`)**:
  - Thêm nút lọc **`Nhạc`** (`Audio`) ngay trên thanh công cụ thư viện Wallpaper Engine dựa trên trường `supportsAudio`.
  - Thay `transition: all` trên `.vc-vw-tag-chip` bằng thuộc tính GPU tường minh (`background-color`, `border-color`, `color`, `transform`).

## v2.14.2 — Sửa Lỗi Treo WebWallGL `ReferenceError: alive` & Học Hỏi `dsh-wallpaper-engine`
- **Sửa triệt để kẹt mọi scene `WEBGL` / `SCENE MP4` khi chuyển (`plugins/VideoWallpaper/sceneRunner.js`)**:
  - Khai báo biến `let alive = true` (tự tắt trong `pagehide`) vốn bị thiếu trước đó khiến `announceReady()` ném `ReferenceError: alive is not defined` ngay sau khi `scene.load()` xong — làm sự kiện `vw:scene-event ready`, đo FPS và đồng bộ phổ âm thanh WASAPI không bao giờ chạy và giữ nguyên hình nền cũ trên màn hình.
  - Bọc `announceReady()` trong `try/catch` gọi `fail(err)` để lỗi luôn được bắt và fallback ngay thay vì chết im trong `requestAnimationFrame`.
  - Hỗ trợ tham số `?autoq=0` học từ `dsh-wallpaper-engine` (`lib/webwallgl/renderer.js`).
- **Tỷ lệ thời gian chờ theo dung lượng gói `scene.pkg` (`plugins/VideoWallpaper/vwStage.ts`)**:
  - Học hỏi `dsh-wallpaper-engine` (`src/live-layer/probe.js`): `armStageReadyWatchdog` tự co giãn từ `24s` đến `64s` theo kích thước `fileSize` MB thay vì cố định `28s` cho các gói nặng >300 MB.

## v2.14.1 — Cô lập Tầng Hiển Thị Hình Nền (Luôn Nằm Sau Giao Diện Discord)
- **Sửa lỗi hình nền đè lên toàn bộ giao diện Discord (`vwStage.ts`, `vwInteraction.ts`, `vwTypes.ts`)**:
  - Gom toàn bộ các lớp hình nền (`backdrop`, `img`, `video`, `web`, `scrim`, `fxCanvas`) vào container cô lập `#equicord-video-wallpaper-stage` (`z-index: 0; isolation: isolate`) đặt ngay trước `#app-mount`, đảm bảo cơ chế nâng tầng `promoteStageLayer` (`z-index: 1..3`) chỉ xếp thứ tự nội bộ giữa các wallpaper và **không bao giờ** đè lên `#app-mount` (`z-index: 1`).
  - Bổ sung kiểm tra mở khóa hiển thị ngay cho `<video>` / `<img>` đã sẵn sàng trong `armStageReadyWatchdog`.

## v2.14.0 — Sửa Kẹt Hình Nền Khi Chuyển, Tự Động Cập Nhật (Auto-Updater) & Nâng Cấp Parser Wallpaper Engine
- **Sửa triệt để lỗi chuyển sang hình nền mới nhưng bị kẹt hình nền cũ (`vwStage.ts`, `vwWeManager.ts`, `vwState.ts`)**:
  - Thêm nâng tầng `promoteStageLayer` thay cho xếp lớp `zIndex: 0` đồng hạng để lớp đang chuyển vào (`video`, `img`, `web`) luôn nằm trên lớp cũ và thu dọn sạch lớp không dùng.
  - Sửa lỗi treo `requestVideoFrameCallback` khi `<video>` đang tạm dừng (`paused` / mất focus / giảm chuyển động), xả sạch buffer `<video>`/`<img>` giữa hai lần phát, thêm `stageReadyWatchdogTimer` chống treo và mã `loadId` tăng dần kèm `weLastDesktopDir` để `weAutoSync` không giật lùi về hình nền cũ.
- **Tính năng Tự Động Cập Nhật tích hợp sẵn (`updaterBridge.ts`, `native.ts`, `vwStudioControls.tsx`, `vwControlDeck.tsx`, `install-plugin.ps1`)**:
  - Tự kiểm tra GitHub Releases khi mở Discord (`autoCheckUpdates`), hiện banner cập nhật trong Control Deck và cho phép bật tự cài (`autoInstallUpdates`).
  - Tự cập nhật `LiquidGlass-Plus.theme.css`, `vw-audio-sidecar.exe` và chạy script nền đồng bộ mã nguồn vào Equicord, rebuild `pnpm build` và tự khởi động lại Discord qua `Update.exe` (tự nhận diện thư mục Equicord qua `equicord-dir.txt`).
- **Học hỏi từ mã nguồn mở Wallpaper Engine (`weDiscovery.ts`, `nativeTypes.ts`, `vwControlDeck.tsx`)**:
  - Học hỏi từ `linux-wallpaperengine`: nhận diện `general.supportsaudioprocessing` (hiển thị nhãn `AUDIO` trên thẻ thư viện) và hỗ trợ chuẩn hóa thuộc tính `file`, `directory`, `usershortcut` trong `extractImportedWeSettings()`.

## v2.13.0 — Tối ưu Toàn diện, Mục Yêu thích WE, Đồng bộ Ra Desktop & Quản lý Cache
- **Mục Yêu thích & Đồng bộ ra Desktop WE (`vwWeManager.ts`, `vwControlDeck.tsx`, `weDiscovery.ts`, `native.ts`)**:
  - Thêm ghim sao Yêu thích (`WE_FAVORITES_KEY`) trên từng thẻ hình nền, bộ lọc **Yêu thích** ưu tiên đầu danh sách và tùy chọn **`weRotationFavoritesOnly`** chỉ xoay vòng các hình nền đã gắn sao (Việt hóa đầy đủ).
  - Thêm nút **`Ra Desktop`** 1 chạm gọi CLI chính thức `wallpaper64.exe`/`wallpaper32.exe -control openWallpaper` để áp dụng thẳng hình nền đang dùng từ Discord ra màn hình Windows Desktop.
- **Nâng cấp Steam Workshop & Chẩn đoán Cache (`workshopBridge.ts`, `vwStudioControls.tsx`, `mediaServer.ts`, `pkgReader.ts`, `texCodec.ts`)**:
  - Thêm chip lọc thể loại Steam Workshop (`Scene`, `Video`, `Web`, `4K`, `Nhảy theo nhạc`, `Anime`, `Cyberpunk`) và nút gỡ bỏ an toàn các gói đã tải trong thư mục quản lý (`deleteDownloadedWorkshopItem`).
  - Thêm thanh **Bộ nhớ đệm & Chẩn đoán Runtime** hiển thị dung lượng cache snapshot GPU + thư mục tải Workshop, nút **`Dọn Cache`** và **`Khởi động lại WASAPI`**.
  - Thêm `decoding="async"` cho toàn bộ ảnh thu nhỏ trong lưới Workshop/Steam, bắt lỗi an toàn file bị xóa trên `mediaServer.ts` (trả `404` thay vì `500`), và tối ưu Quick Switcher / `.vc-addon-card` trong `LiquidGlass-Plus.theme.css` & `QuickCSS-Snippet.css` (`@version 2.13.0`).

## v2.12.0 — Duyệt & Tải Steam Workshop trực tiếp, Sửa Flicker khi Cuộn & Đồng bộ Tên VideoWallpaper
- **Tích hợp tải Steam Workshop trực tiếp (`plugins/VideoWallpaper/workshopBridge.ts`, `vwStudioControls.tsx`, `native.ts`)**:
  - Thêm tab **Tải Steam Workshop** (`App 431960`) hỗ trợ tìm từ khóa, lọc (`Thịnh hành`, `Top đánh giá`, `Phổ biến`, `Mới nhất`), chuyển trang và dán thẳng ID / URL Steam Workshop.
  - Tự tải trực tiếp file CDN về `%APPDATA%\Equicord\VideoWallpaper\workshop` khi có `file_url`, hoặc mở `steam://url/CommunityFilePage/<id>` rồi theo dõi tự động để nhập & áp dụng ngay khi Steam tải xong.
  - Bổ sung domain ảnh thumbnail Steam (`images.steamusercontent.com`, `steamuserimages-a.akamaihd.net`) vào `CspPolicies`.
- **Sửa lỗi nhấp nháy (flicker) khi cuộn (`styles.css`, `vwControlDeck.tsx`, `vwStudioControls.tsx`)**:
  - Gỡ `content-visibility: auto`, `backdrop-filter` lồng trong thẻ `.vc-vw-we-kind`, `corner-shape: squircle` trên container cuộn và bỏ mask `::before` khỏi thẻ/panel cuộn; thêm cô lập layer GPU (`contain: layout paint`, `overscroll-behavior: contain`, `transform: translateZ(0)`).
- **Đồng nhất tên & giao diện Studio 5 tab (`index.tsx`, `vwControlDeck.tsx`)**:
  - Đổi tên mục trong **Equicord Settings** từ `Wallpaper Engine` thành **`VideoWallpaper`** (`VideoWallpaper Studio`) và đồng bộ đầy đủ cả 5 tab ở cả **Equicord Settings -> VideoWallpaper** lẫn **Plugins -> VideoWallpaper**.

## v2.11.0 — Studio Wallpaper Engine trong Equicord Settings, Quang học Prism, Tái cấu trúc Module & Tự Restart
- **Tích hợp thẳng vào Equicord Settings (`plugins/VideoWallpaper/index.tsx`, `vwControlDeck.tsx`, `vwStudioControls.tsx`)**:
  - Đăng ký tab **Wallpaper Engine** chuyên biệt ngay dưới mục **Equicord Settings** (`SettingsPlugin.customEntries`) với Studio 4 tab hoàn chỉnh (Workshop + lọc thẻ tag + nút mở thư mục, `Thuộc tính`, `Bộ lọc & Thư viện`, và tab `Cấu hình & Quang học` chỉnh trực tiếp mọi thông số trong Discord).
  - Trích xuất tag Wallpaper Engine (`weDiscovery.ts`, `nativeTypes.ts`) và bổ sung nút mở thư mục an toàn (`openWallpaperEngineFolder`).
- **Nâng cấp quang học & Spring Physics học từ Obsidian-Prism (`LiquidGlass-Plus.theme.css`, `QuickCSS-Snippet.css`, `vwGlass.ts`, `vwInteraction.ts`, `styles.css`)**:
  - Bổ sung ánh sáng định hướng `172deg` (`--lg-sheen`), viền khắc đáy `1px` (`--lg-edge-bottom`), rãnh lõm (`--lg-sunken-inset`), viền tán sắc Prism bám chuột (`--vw-px` / `--vw-py`, mask `1px`) trên khung soạn chat & thẻ Studio kèm fallback `prefers-reduced-motion`, cùng đường cong spring `--lg-spring-indicator`.
- **Tự động restart sau khi build (`scripts/install-plugin.ps1`)**:
  - Cập nhật `install-plugin.ps1` chạy `pnpm --config.verify-deps-before-run=false build` ổn định và tự động restart Discord / Equicord qua `Update.exe` sau khi build xong (có cờ `-SkipRestart`).
- **Tái cấu trúc module plugin (`plugins/VideoWallpaper/`)**:
  - Tách `index.tsx` (5,654 dòng -> 350 dòng) thành các module chuyên trách (`vwTypes.ts`, `vwPresets.ts`, `vwI18n.ts`, `vwSettings.ts`, `vwState.ts`, `vwGlass.ts`, `vwMediaBridge.ts`, `vwInteraction.ts`, `vwStage.ts`, `vwWeManager.ts`, `vwControlDeck.tsx`, `vwStudioControls.tsx`).
  - Tách `native.ts` (3,234 dòng -> 147 dòng) thành các module native chuyên biệt (`nativeTypes.ts`, `texCodec.ts`, `pkgReader.ts`, `mediaServer.ts`, `audioSidecar.ts`, `weDiscovery.ts`, `smtcBridge.ts`), gộp logic trùng lặp khi parse HTTP `Range` & đóng gói PNG, đồng thời xử lý race condition khi khởi động SMTC worker đồng thời.
- **Nâng cấp quang học Liquid Glass & chuẩn Apple HIG**:
  - Nâng cấp `wasm_generate_sdf_lens_rgba` (`plugins/VideoWallpaper/rust-wasm/src/lib.rs`) sang SDF squircle siêu elip $p=4$ liên tục $G^2$ (`sdf_squircle_box`) và dựng lại `texDecoder.wasm` (`14.2 KB`).
  - Bổ sung giảm chói thích ứng cho chế độ `Clear` trên nền sáng (`0.26` thay vì `0.14`) trong `vwGlass.ts`.
  - Nâng cấp Standalone Glass Shell với ánh sáng định hướng `--lg-light-angle`, viền specular hai cực, mặt nạ mờ mép cuộn và fallback đầy đủ cho `prefers-reduced-transparency` / `prefers-reduced-motion`.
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
