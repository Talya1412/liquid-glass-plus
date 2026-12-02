#!/usr/bin/env bash
set -euo pipefail

# Cross-platform installer for Liquid Glass+ & VideoWallpaper (Linux / macOS)
# Supports Equicord, Vencord, Vesktop, Equibop, Legcord, and BetterDiscord.

usage() {
    cat <<'EOF'
Usage: ./scripts/install.sh [--client-dir <path>] [--skip-build]

Options:
  --client-dir <path>   Path to local Equicord / Vencord / Vesktop source repo
  --skip-build          Copy plugin and themes without running pnpm build
  -h, --help            Show this help message
EOF
}

CLIENT_DIR=""
SKIP_BUILD=0

while [ $# -gt 0 ]; do
    case "$1" in
        --client-dir|--equicord-dir)
            CLIENT_DIR="${2:-}"
            shift 2
            ;;
        --skip-build)
            SKIP_BUILD=1
            shift
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "Unknown option: $1" >&2
            usage
            exit 1
            ;;
    esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SRC_PLUGIN="$REPO_ROOT/plugins/VideoWallpaper"
SRC_THEME="$REPO_ROOT/themes/LiquidGlass-Plus.theme.css"
SRC_QUICK="$REPO_ROOT/themes/QuickCSS-Snippet.css"

OS_NAME="$(uname -s)"
if [ "$OS_NAME" = "Darwin" ]; then
    CFG_BASE="$HOME/Library/Application Support"
else
    CFG_BASE="${XDG_CONFIG_HOME:-$HOME/.config}"
fi

# 1. Sync themes to every installed Discord mod client folder
THEME_DIRS=(
    "$CFG_BASE/Equicord/themes"
    "$CFG_BASE/Vencord/themes"
    "$CFG_BASE/vesktop/themes"
    "$CFG_BASE/Vesktop/themes"
    "$CFG_BASE/Equibop/themes"
    "$CFG_BASE/legcord/themes"
    "$CFG_BASE/BetterDiscord/themes"
)

if [ "$OS_NAME" = "Linux" ]; then
    THEME_DIRS+=(
        "$HOME/.var/app/dev.vencord.Vesktop/config/vesktop/themes"
        "$HOME/.var/app/org.equicord.equibop/config/Equibop/themes"
        "$HOME/.var/app/com.discordapp.Discord/config/Equicord/themes"
        "$HOME/.var/app/com.discordapp.Discord/config/Vencord/themes"
    )
fi

SYNCED_THEMES=0
for td in "${THEME_DIRS[@]}"; do
    parent_dir="$(dirname "$td")"
    if [ -d "$parent_dir" ]; then
        mkdir -p "$td"
        cp -f "$SRC_THEME" "$td/LiquidGlass-Plus.theme.css"
        if [ -f "$SRC_QUICK" ]; then
            cp -f "$SRC_QUICK" "$td/QuickCSS-Snippet.css"
        fi
        echo "Synced theme -> $td/LiquidGlass-Plus.theme.css"
        SYNCED_THEMES=$((SYNCED_THEMES + 1))
    fi
done

if [ "$SYNCED_THEMES" -eq 0 ]; then
    mkdir -p "$CFG_BASE/Vencord/themes"
    cp -f "$SRC_THEME" "$CFG_BASE/Vencord/themes/LiquidGlass-Plus.theme.css"
    echo "Installed default theme -> $CFG_BASE/Vencord/themes/LiquidGlass-Plus.theme.css"
fi

# 2. Auto-detect Equicord / Vencord source clone if --client-dir not specified
if [ -z "$CLIENT_DIR" ]; then
    for cand in \
        "$HOME/Equicord" \
        "$HOME/Vencord" \
        "$HOME/Projects/Equicord" \
        "$HOME/Projects/Vencord" \
        "$HOME/Documents/Equicord" \
        "$HOME/Documents/Vencord" \
        "$HOME/src/Equicord" \
        "$HOME/src/Vencord"
    do
        if [ -f "$cand/package.json" ] && [ -f "$cand/scripts/build/build.mjs" ]; then
            CLIENT_DIR="$cand"
            break
        fi
    done
fi

if [ -z "$CLIENT_DIR" ]; then
    echo "No Equicord/Vencord source directory detected; theme installation completed."
    echo "Re-run with --client-dir /path/to/Equicord-or-Vencord to install VideoWallpaper plugin."
    exit 0
fi

if [ ! -f "$CLIENT_DIR/package.json" ]; then
    echo "Invalid client source directory (missing package.json): $CLIENT_DIR" >&2
    exit 1
fi

DEST_PLUGIN="$CLIENT_DIR/src/userplugins/VideoWallpaper"
mkdir -p "$DEST_PLUGIN"

# Remove stale source files from previous versions while keeping Rust target cache
find "$DEST_PLUGIN" -maxdepth 1 -mindepth 1 \
    ! -name 'rust-audio' \
    ! -name 'rust-wasm' \
    -exec rm -rf {} +

cp -R "$SRC_PLUGIN"/* "$DEST_PLUGIN/"
rm -rf "$DEST_PLUGIN/rust-wasm/target" "$DEST_PLUGIN/rust-audio/target" 2>/dev/null || true

# Persist client source marker for VideoWallpaper Version Switcher
for client_data in "$CFG_BASE/Equicord" "$CFG_BASE/Vencord" "$CFG_BASE/vesktop" "$CFG_BASE/Equibop"; do
    if [ -d "$client_data" ]; then
        mkdir -p "$client_data/VideoWallpaper"
        printf "%s" "$(cd "$CLIENT_DIR" && pwd)" > "$client_data/VideoWallpaper/client-source-dir.txt"
    fi
done

# 3. Build native Rust audio sidecar if cargo is available
if [ -d "$HOME/.cargo/bin" ]; then
    export PATH="$HOME/.cargo/bin:$PATH"
fi

if command -v cargo >/dev/null 2>&1 && [ -f "$SRC_PLUGIN/rust-audio/Cargo.toml" ]; then
    echo "Building native Rust audio sidecar..."
    if cargo build --manifest-path "$SRC_PLUGIN/rust-audio/Cargo.toml" --release; then
        BIN_PATH="$SRC_PLUGIN/rust-audio/target/release/vw-audio-sidecar"
        if [ -f "$BIN_PATH" ]; then
            cp -f "$BIN_PATH" "$DEST_PLUGIN/vw-audio-sidecar"
            chmod +x "$DEST_PLUGIN/vw-audio-sidecar"
            echo "Installed vw-audio-sidecar -> $DEST_PLUGIN/vw-audio-sidecar"
        fi
    else
        echo "Warning: rust-audio build failed; continuing without native audio sidecar." >&2
    fi
fi

# 4. Build client mod bundle
if [ "$SKIP_BUILD" -eq 0 ]; then
    echo "Building client mod in $CLIENT_DIR..."
    (cd "$CLIENT_DIR" && pnpm --config.verify-deps-before-run=false build)
    echo "Build completed cleanly!"
fi
