#!/usr/bin/env bash
# 在 WSLg 的 Windows 桌面上打开 Tauri 窗口。
# 依赖 scripts/setup-linux-tauri.sh 生成的本地 sysroot + proot。
set -euo pipefail

ENV_FILE="${SKEIN_TAURI_ENV:-$HOME/.local/skein-env.sh}"
[ -f "$ENV_FILE" ] || { echo "先跑 bash scripts/setup-linux-tauri.sh"; exit 1; }
# shellcheck disable=SC1090
source "$ENV_FILE"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="$ROOT/packages/host/src-tauri/target/debug/skein-host"
HELPERS="$SKEIN_SYSROOT/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1"
PROOT="$SKEIN_SYSROOT/usr/bin/proot"

[ -x "$BIN" ] || { echo "构建 Tauri host（首次较慢）"; (cd "$ROOT/packages/host/src-tauri" && cargo build); }
[ -x "$PROOT" ] || { echo "缺少 proot；重跑 setup 脚本或 apt-get download proot 解到 sysroot"; exit 1; }
[ -d "$HELPERS" ] || { echo "缺少 WebKit helper：$HELPERS"; exit 1; }

export SKEIN_VAULT="${SKEIN_VAULT:-$HOME/SkeinVault}"
mkdir -p "$SKEIN_VAULT"
# 容器/WSLg 里的 WebKit 需要关掉沙箱与 DMA-BUF，仅开发用。
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export LIBGL_ALWAYS_SOFTWARE=1

if [ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
  echo "警告：没有 DISPLAY/WAYLAND_DISPLAY；WSLg 未就绪时窗口不会出现。"
fi

exec "$PROOT" -b "$HELPERS:/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1" "$BIN"
