<div align="center">

# Liquid Glass+ & VideoWallpaper

**Theme macOS Liquid Glass+ đầy cảm giác chạm, kết hợp cầu nối Wallpaper Engine (Rust WASM, âm thanh đa OS & WebWallGL) cho Equicord.**

[English](README.md) • **Tiếng Việt**

[![CI](https://img.shields.io/github/actions/workflow/status/Talya1412/liquid-glass-plus/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Talya1412/liquid-glass-plus/actions)
[![Release](https://img.shields.io/github/v/release/Talya1412/liquid-glass-plus?style=for-the-badge&color=0a84ff)](https://github.com/Talya1412/liquid-glass-plus/releases/latest)
[![Engine](https://img.shields.io/badge/Engine-WebWallGL_v3.1.1-5e5ce6?style=for-the-badge)](plugins/VideoWallpaper/webwallgl.LICENSE.txt)
[![Rust](https://img.shields.io/badge/Hybrid-Rust_WASM_%2B_Cross-OS_Audio-dea584?style=for-the-badge)](docs/ARCHITECTURE.vi.md)
[![License](https://img.shields.io/badge/License-MIT_%2F_GPL--3.0-30d158?style=for-the-badge)](LICENSE)

[Xem trước](#xem-trước) • [Tính năng](#tính-năng) • [Cài đặt nhanh](#cài-đặt-nhanh) • [Tinh chỉnh](#hiệu-năng--tinh-chỉnh-hình-ảnh) • [Lệnh Slash](#lệnh-slash) • [Kiến trúc](docs/ARCHITECTURE.vi.md) • [Nhật ký thay đổi](CHANGELOG.vi.md)

</div>

---

## Xem trước

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview-home-regular.png" alt="Liquid Glass+ Trang chủ chế độ Thường" />
      <br />
      <sub><b>Trang chủ — Chế độ Thường (Regular)</b> — Thấu kính mờ cân bằng giúp chữ luôn sắc nét, dễ đọc</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview-home-clear.png" alt="Liquid Glass+ Trang chủ chế độ Trong" />
      <br />
      <sub><b>Trang chủ — Chế độ Trong (Clear)</b> — Kính media trong suốt cao, làm nổi bật hình nền động phía sau</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview-chat-regular.png" alt="Liquid Glass+ Kênh chat chế độ Thường" />
      <br />
      <sub><b>Kênh chat — Chế độ Thường (Regular)</b> — Viền Fresnel cong, thanh tìm kiếm nổi &amp; danh sách thành viên mờ dịu</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview-chat-clear.png" alt="Liquid Glass+ Kênh chat chế độ Trong" />
      <br />
      <sub><b>Kênh chat — Chế độ Trong (Clear)</b> — Lớp kính siêu trong xuyên thấu hình nền Wallpaper Engine</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="docs/preview-settings.gif" alt="GIF minh họa Control Deck &amp; Cài đặt VideoWallpaper" width="64%" />
      <br />
      <sub><b>Minh họa Control Deck &amp; Cài đặt VideoWallpaper</b> — Thư viện Wallpaper Engine, thuộc tính live, tooltip hướng dẫn, chuyển chế độ <code>Regular</code> / <code>Clear</code> &amp; nút <code>EN / VI</code></sub>
    </td>
  </tr>
</table>

---

## Tính năng

<table>
  <tr>
    <td width="50%" valign="top">

### Theme Liquid Glass+ (`themes/`)
- **Viền Fresnel theo hướng sáng, Ánh xiên & Viền Prism bám chuột**: viền pha lê chéo cong `1px` (`--lg-fresnel-edge`), ánh sáng định hướng `172deg` (`--lg-sheen`), viền khắc đáy (`--lg-edge-bottom`), viền tán sắc Prism bám vị trí chuột (`--vw-px` / `--vw-py`) không gây reflow trên khung chat & thẻ Studio, kèm đường cong spring (`--lg-spring-indicator`).
- **Chất liệu Thường & Trong (`glassMaterial`)**: thấu kính mờ cân bằng `Regular` hoặc kính media trong suốt cao `Clear`, dùng độ trễ (hysteresis) độ sáng khung hình do Rust WASM tính (`0.45` / `0.60`).
- **Chuyển động GPU mượt & Quang học chạm (học từ `TSN_Misono`)**: Hệ thống đường cong chuyển động `--lg-curve-snappy` / `--lg-curve-slash` / `--lg-curve-bounce`, hiệu ứng chiều sâu khi mở Modal (Focus Depth `0.982`), bật cửa sổ Settings `lg-layer-pop`, trượt mượt khi gửi tin nhắn, bỏ backdrop-filter lồng nhau ở thanh hover và làm mờ dần mép cuộn.
- **Đồng nhất Dark, Darker, Midnight & Light**: cân bằng độ tương phản trên mọi theme Discord, kèm tinh chỉnh Expression Picker và Profile Popout.

    </td>
    <td width="50%" valign="top">

### Plugin VideoWallpaper (`plugins/VideoWallpaper/`)
- **VideoWallpaper Studio, Đổi Mọi Phiên Bản & Trình Quét Đa Phương Tiện**: Tích hợp tab **VideoWallpaper** đồng nhất trong **Equicord Settings** với 5 tab: thư viện **Wallpaper Engine & User Media** (cache `mtimeMs`, nút **Cào Thư Mục User** + `+ Thư Mục` hỗ trợ cả video/ảnh rời `.mp4/.mkv/.mov/.ts/.wmv/.avi/.apng/.webp/.gif/.avif/.svg`, Lively/Sucrose, sao Yêu thích, lọc Nhạc, **Ra Desktop**), **Steam Workshop** (CDN, **DepotDownloader / Headless SteamCMD**, đăng nhập QR Steam), **Thuộc tính** live, **Bộ lọc & Thư viện**, và **Cấu hình & Quang học** (Live Tuner `--lg-accent`/`--lg-gap`/`--lg-corners`, GPU Profile 1 chạm, Sao chép chẩn đoán & **Đổi Bất Kỳ Phiên Bản** nào từ GitHub Releases; xem trước/tùy biến màn hình khởi động Discord).
- **Duyệt & Tải Steam Workshop Không Cần Mở Steam (App `431960`)**: Duyệt Steam Workshop (`Thịnh hành` / `Top đánh giá` / `Phổ biến` / `Mới nhất`) qua Chromium `net.fetch`. Tự tải thẳng HTTPS khi có `file_url`, hỗ trợ đăng nhập QR Steam qua DepotDownloader, tải ngầm item SteamPipe không mở cửa sổ Steam qua **Headless SteamCMD** (chỉ cần đăng nhập 1 lần vào token Valve `config.vdf`), hoặc mở `steam://` dự phòng.
- **Giữ Hình Nền Đóng Băng Khi Mất Focus & Chống Khựng GPU**: Cô lập `#equicord-video-wallpaper-stage`, tự chụp khung hình WebGL đóng băng đồng bộ khi cửa sổ mất focus (`pauseWhenUnfocused`) giúp hình nền đứng yên **hiển thị 100% ở mức 0% GPU** thay vì bị ẩn đen, kết hợp snapshot GPU tức thì và tự hạ `30`/`15 FPS` nếu WebGL phần mềm.
- **Scene Live WebGL, Video, GIF & Web**: chạy tương tác các hình nền Steam Wallpaper Engine `scene.pkg` / `scene.json` qua **WebWallGL v3.1.1**, giữ nguyên xung click (`>= 20ms`), cuộn chuột và cơ chế trả focus thông minh.
- **Lõi Rust kết hợp**:
  - [`texDecoder.wasm`](plugins/VideoWallpaper/rust-wasm/src/lib.rs) (`26.1 KB`, `#![no_std]` + WASM `simd128`): tăng tốc giải mã `LZ4` theo khối + lõi `DXT1`/`DXT3`/`DXT5`/`RGBA`/`RG88`/`R8`, thu nhỏ SIMD128 2×, trích màu chủ đạo 4096 bucket + độ sáng + góc sáng, đạo hàm giải tích thấu kính SDF $p=4$ liên tục $G^2$ và CRC32.
  - [`vw-audio-sidecar`](plugins/VideoWallpaper/rust-audio/src/main.rs): FFT Hann 1024 điểm dùng chung (`bass`/`mid`/`treble`/`beat`); loopback Windows bằng `WASAPI` + `VK_MEDIA_*`, Linux qua `parec` / `pw-record` + `playerctl` / MPRIS, và điều khiển media Spotify/Music trên macOS bằng `osascript` (macOS chưa có loopback capture).
- **Runtime ưu tiên GPU & điều khiển**: nền ambient `contain` kích thước `48x27` ngoài màn hình (`filter: none` trong DOM), siết ngân sách WebGL Auto `DPR × TexScale`, `liveUiGuard` theo LongTask, giảm tải khi có modal che, chuyển video không reset kép, thuộc tính WE cache LRU (`weCond.ts`) và lệnh `/wallpaper`.
- **Liquid Glass+ Độc Lập 100% & Hỗ trợ truy cập**: cả theme [`themes/LiquidGlass-Plus.theme.css`](themes/LiquidGlass-Plus.theme.css) (`@version 3.2.0`, không phụ thuộc bất kỳ theme ngoài nào) lẫn **Kính Độc Lập** tích hợp sẵn trong `VideoWallpaper` đều dùng hệ biến `--lg-*` (`--lg-accent`, `--lg-gap`, `--lg-corners`, `--lg-light-angle`), viền specular hai cực, làm mờ dần mép cuộn, tự giảm chói chế độ `Clear` và fallback cho `prefers-reduced-transparency` / `prefers-reduced-motion`. Setting `standaloneGlassShell`: `auto` (mặc định) / `on` / `off`.
- **Hướng dẫn khi trỏ chuột & giao diện Tiếng Việt**: mọi nút, chế độ, look preset và mục trong Control Deck đều có tooltip giải thích. Đổi nhanh **EN / VI** ngay trên header Control Deck (setting `uiLanguage`: `auto` / `en` / `vi`). Mô tả các setting, Settings Studio, menu toolbox, lệnh `/wallpaper`, thông báo toast và trạng thái đều có Tiếng Việt.

    </td>
  </tr>
</table>

---

## Cài đặt nhanh

### 1. Tải bản phát hành dựng sẵn *(Khuyên dùng)*
Tải **`VideoWallpaper-Win64-vX.Y.Z.zip`** (hoặc bản đầy đủ **`LiquidGlass-Plus-vX.Y.Z.zip`**) tại [GitHub Releases](https://github.com/Talya1412/liquid-glass-plus/releases/latest) — đã kèm sẵn `texDecoder.wasm` và `vw-audio-sidecar.exe`.

### 2. Cài theme (`Liquid Glass+`) *(không bắt buộc nếu dùng Kính độc lập)*
1. Chép [`themes/LiquidGlass-Plus.theme.css`](themes/LiquidGlass-Plus.theme.css) vào thư mục **Themes** của Equicord (hoặc dán [`themes/QuickCSS-Snippet.css`](themes/QuickCSS-Snippet.css) vào QuickCSS).
2. *(Tùy chọn)* Chạy [`scripts/install-sf-fonts.ps1`](scripts/install-sf-fonts.ps1) trên Windows để dùng font Apple SF Pro & SF Mono:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\install-sf-fonts.ps1
   ```

### 3. Cài plugin `VideoWallpaper` (từ mã nguồn — Windows / macOS / Linux)
- **Windows (PowerShell — Equicord / Vencord):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\install-plugin.ps1 -EquicordDir "C:\duong\dan\toi\Equicord"
  ```
- **macOS / Linux (Bash — Equicord / Vencord / Vesktop / Equibop):**
  ```bash
  chmod +x ./scripts/install.sh
  ./scripts/install.sh --client-dir ~/Equicord
  ```
Trên Windows, Discord sẽ **tự động khởi động lại** ngay sau khi `pnpm build` xong (thêm `-SkipRestart` nếu muốn tắt). Sau đó bật **`VideoWallpaper`** tại **Settings -> Plugins -> VideoWallpaper**, hoặc mở thẳng **Cài đặt Equicord / Vencord -> VideoWallpaper** để dùng Studio, **Tùy Biến Màn Hình Khởi Động Discord**, **Steam Workshop + Quét Mã QR**, và **Đổi Phiên Bản**!

> **Lưu ý:** Cả [`scripts/install-plugin.ps1`](scripts/install-plugin.ps1) lẫn [`scripts/install.sh`](scripts/install.sh) đều tự đồng bộ theme sang Equicord, Vencord, Vesktop, Equibop, Legcord và dựng `texDecoder.wasm` / `vw-audio-sidecar` khi có Rust `cargo`.

### 4. Đổi ngôn ngữ sang Tiếng Việt
Mở **Settings -> Plugins -> VideoWallpaper**, bấm **VI** ở góc trên Control Deck (hoặc đặt `uiLanguage` = `Tiếng Việt`). Mặc định `Auto` sẽ tự theo ngôn ngữ Discord / hệ thống.

---

## Hiệu năng & tinh chỉnh hình ảnh

| Setting | Mặc định | Ghi chú |
| --- | --- | --- |
| **Chất liệu kính** (`glassMaterial`) | `Regular` | `Regular` ưu tiên chữ dễ đọc; `Clear` tăng độ trong suốt của media sau lớp kính |
| **Khúc xạ viền SDF** (`enableSdfRefraction`) | `Off` | Khúc xạ viền `<feDisplacementMap>` bằng Rust WASM cho viên kính/menu (để `Off` cho FPS cao nhất) |
| **Độ sâu parallax** (`parallaxDepth`) | `0` | Tăng (`0.5`–`1.5`) để có hiệu ứng 3D nhẹ theo chuột; `0` tránh phải làm mờ lại toàn bộ nền khi di chuột |
| **Tỷ lệ render WebGL** (`webglRenderScale`) | `Auto (<= 1.0x)` | Auto giới hạn DPR ở `1.0x` sau các panel Discord mờ; chọn `1.5x` hoặc `2.0x` thủ công trên GPU HiDPI |
| **Live UI Guard** (`liveUiGuard`) | `On` | Tạm giảm FPS scene xuống `15 FPS` khi cuộn chat nặng hoặc luồng chính Discord bị đứng |
| **Kính độc lập** (`standaloneGlassShell`) | `Auto` | Tự bật khi không có theme kính ngoài; `On` luôn bật, `Off` chỉ hiện hình nền |
| **Ngôn ngữ giao diện** (`uiLanguage`) | `Auto` | `Auto` theo Discord/hệ thống; hoặc ép `English` / `Tiếng Việt` |

---

## Lệnh Slash

Điều khiển hình nền từ bất kỳ ô chat Discord nào bằng **`/wallpaper`**:

| Lệnh | Tác dụng |
| --- | --- |
| `/wallpaper action:Status` | Hiện hình nền đang dùng, độ phân giải, FPS thực và trạng thái audio sidecar |
| `/wallpaper action:Pause` / `Resume` | Tạm dừng / phát tiếp hình nền ngay lập tức |
| `/wallpaper action:Sync Wallpaper Engine` | Đồng bộ lại từ màn hình Steam Wallpaper Engine đang chạy |
| `/wallpaper action:Next Wallpaper` | Chuyển (hoặc xáo trộn) sang scene/preset Wallpaper Engine kế tiếp |
| `/wallpaper action:Mode: ...` | Chuyển giữa `Live WebGL`, `Living 4K`, `GIF Loop` và `Still 4K` |

> Tên lệnh và lựa chọn hiển thị song ngữ English / Tiếng Việt.

---

## Cấu trúc thư mục

```text
liquid-glass-plus/
├── .github/
│   ├── workflows/ci.yml               # CI: kiểm tra pure-ASCII, cân bằng ngoặc CSS theme & crate Rust
│   ├── ISSUE_TEMPLATE/                # Mẫu báo lỗi & đề xuất tính năng
│   └── PULL_REQUEST_TEMPLATE.md
├── docs/
│   ├── ARCHITECTURE.md                # Luồng dữ liệu runtime & sơ đồ Mermaid (English)
│   ├── ARCHITECTURE.vi.md             # Bản Tiếng Việt
│   └── preview-*.*                    # Ảnh chụp và GIF minh họa
├── plugins/
│   └── VideoWallpaper/
│       ├── index.tsx                  # Điểm vào plugin, lệnh slash /wallpaper & menu toolbox
│       ├── vwControlDeck.tsx          # Control Deck Liquid Glass 5 tab dạng module
│       ├── vwStage.ts                 # Vòng đời phát 2 lớp, nền ambient & reveal gate
│       ├── vwGlass.ts                 # Quang học Regular/Clear, độ trễ độ sáng, SDF & Kính Độc Lập
│       ├── vwMediaBridge.ts           # Đồng bộ audio sidecar, Now Playing Spotify/SMTC & occlusion
│       ├── vwInteraction.ts           # Parallax spring, vệt con trỏ/ripple, UI guard & trả focus
│       ├── vwWeManager.ts             # Đồng bộ Wallpaper Engine, thuộc tính live, xoay vòng & preset
│       ├── vwSettings.ts / vwState.ts / vwPresets.ts / vwI18n.ts / vwTypes.ts
│       ├── native.ts                  # Đầu mối IPC Electron ủy quyền cho các module native
│       ├── clientPaths.ts / splashBridge.ts / depotDownloader.ts / zipExtract.ts / updaterBridge.ts
│       ├── texCodec.ts / pkgReader.ts / mediaServer.ts / weDiscovery.ts / workshopBridge.ts / smtcBridge.ts / audioSidecar.ts / nativeTypes.ts
│       ├── texDecoder.wasm            # Module Rust #![no_std] WASM dựng sẵn (26.1 KB, SIMD128)
│       ├── rust-wasm/                 # Crate Rust wasm32-unknown-unknown
│       ├── rust-audio/                # Sidecar đa OS: Windows WASAPI, Linux parec/pw-record + MPRIS, macOS osascript media controls
│       ├── sceneLive.html             # Host scene WebWallGL trong sandbox
│       ├── sceneRunner.js             # Bộ chuyển WebWallGL (audio, media, wheel, pointer, guard)
│       ├── mp4Vfs.ts                  # Dựng range MP4 faststart không sao chép
│       ├── weCond.ts                  # Bộ đánh giá điều kiện thuộc tính Wallpaper Engine an toàn
│       ├── weWebShim.js               # Shim API cho hình nền web của Wallpaper Engine
│       ├── weFocusGuard.js            # Chống chiếm focus cho scene web tương tác
│       ├── webwallgl.global.min.js    # WebWallGL v3.1.1 đi kèm (MIT)
│       ├── webwallgl.LICENSE.txt
│       └── styles.css                 # Style Liquid Glass cho Control Deck
├── scripts/
│   ├── install-plugin.ps1             # Cài Equicord trên Windows + dựng Rust WASM/WASAPI
│   ├── install.sh                     # Cài Equicord/Vencord trên Linux/macOS + dựng Rust
│   └── install-sf-fonts.ps1           # Cài SF Pro / SF Mono cho Windows
├── themes/
│   ├── LiquidGlass-Plus.theme.css     # Theme đầy đủ cho Equicord / Vencord / BetterDiscord
│   └── QuickCSS-Snippet.css           # Bản QuickCSS dán trực tiếp
├── CHANGELOG.md                       # Nhật ký thay đổi (English)
├── CHANGELOG.vi.md                    # Nhật ký thay đổi (Tiếng Việt)
└── LICENSE
```

> **Quyền riêng tư:** các file `settings.json` cá nhân và hình nền cục bộ riêng tư được loại trừ qua `.gitignore`.

---

## Ghi công & giấy phép

- **Theme UI & cầu nối đa Client**: `Talya1412` ([MIT / GPL-3.0](LICENSE))
- **Engine scene trực tiếp**: [`oneincase/webwallgl`](https://github.com/oneincase/webwallgl) ([MIT](plugins/VideoWallpaper/webwallgl.LICENSE.txt))
- **Cảm hứng Workshop & giao diện quang học**: [`elysia395/dsh-wallpaper-engine`](https://github.com/elysia395/dsh-wallpaper-engine) & [`RMvdesi/obsidian-prism`](https://github.com/RMvdesi/obsidian-prism)
