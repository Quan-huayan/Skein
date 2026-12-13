#!/usr/bin/env bash
# 在无 sudo 的 Ubuntu 24.04 / WSL 上准备 Tauri 2 构建环境：
# - rustup（stable，minimal）
# - 把 GTK / WebKitGTK / libxdo 等 dev 包解到 ~/.local/skein-sysroot
# - 生成 ~/.local/skein-env.sh（PKG_CONFIG_PATH / LIBRARY_PATH / LD_LIBRARY_PATH）
#
# 这不是推荐的生产安装方式；生产机器应直接用系统包管理器装
# libwebkit2gtk-4.1-dev / libgtk-3-dev / libayatana-appindicator3-dev。
set -euo pipefail

SYSROOT="${SKEIN_SYSROOT:-$HOME/.local/skein-sysroot}"
[ -n "${SYSROOT:-}" ] && [ "$SYSROOT" != "/" ] || { echo "拒绝使用空 sysroot 或 /"; exit 1; }
DEBS="${SKEIN_DEBS:-$HOME/.local/skein-debs}"
ENV_FILE="${SKEIN_TAURI_ENV:-$HOME/.local/skein-env.sh}"
PKGS=(libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev file pkg-config proot)
HOST_LIB_DIRS=(/usr/lib/x86_64-linux-gnu /lib/x86_64-linux-gnu)

if ! command -v cargo >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs -o /tmp/rustup-init.sh
  sh /tmp/rustup-init.sh -y --profile minimal --default-toolchain stable --no-modify-path
fi

mkdir -p "$SYSROOT" "$DEBS"
apt-get install --print-uris -y --no-install-recommends "${PKGS[@]}" 2>/dev/null \
  | grep -o "http://[^']*\.deb" | sort -u > /tmp/skein-deb-urls.txt
echo "apt packages: $(wc -l < /tmp/skein-deb-urls.txt)"
xargs -P 8 -I{} sh -c 'f=$(basename "$1"); if [ ! -s "$2/$f" ]; then curl -fsSL --retry 3 "$1" -o "$2/$f.tmp" && mv "$2/$f.tmp" "$2/$f"; fi' _ {} "$DEBS" < /tmp/skein-deb-urls.txt
rm -rf "$SYSROOT"
mkdir -p "$SYSROOT"
for deb in "$DEBS"/*.deb; do dpkg-deb -x "$deb" "$SYSROOT"; done

# .pc 里的 /usr 指到本地 sysroot；host 上已装的包继续用 host 路径。
find "$SYSROOT" -name '*.pc' -type f -print0 | xargs -0 sed -i \
  -e "s|/usr/|@SKEIN_SYSROOT@/usr/|g" \
  -e "s|@SKEIN_SYSROOT@|$SYSROOT|g" \
  -e "s|^\([A-Za-z_][A-Za-z0-9_]*\)=/usr$|\1=$SYSROOT/usr|" \
  -e "s|^\([A-Za-z_][A-Za-z0-9_]*\)=/usr/|\1=$SYSROOT/usr/|"

# dev 包的 .so 指向运行时 .so.0；运行时包已在 host 上时借 host 的。
while IFS= read -r link; do
  target=$(readlink "$link")
  case "$target" in /*) ;; *) target="$(dirname "$link")/$target" ;; esac
  [ -e "$target" ] && continue
  base=$(basename "$target")
  for dir in "${HOST_LIB_DIRS[@]}"; do
    if [ -e "$dir/$base" ]; then ln -sfn "$dir/$base" "$link"; break; fi
  done
done < <(find "$SYSROOT/usr/lib" -type l)

cat > "$ENV_FILE" <<ENV
export SKEIN_SYSROOT="$SYSROOT"
export PATH="\$SKEIN_SYSROOT/usr/bin:\$HOME/.cargo/bin:\$PATH"
export LD_LIBRARY_PATH="\$SKEIN_SYSROOT/usr/lib/x86_64-linux-gnu:\$SKEIN_SYSROOT/usr/lib\${LD_LIBRARY_PATH:+:\$LD_LIBRARY_PATH}"
export LIBRARY_PATH="\$SKEIN_SYSROOT/usr/lib/x86_64-linux-gnu:\$SKEIN_SYSROOT/usr/lib\${LIBRARY_PATH:+:\$LIBRARY_PATH}"
export PKG_CONFIG_PATH="\$SKEIN_SYSROOT/usr/lib/x86_64-linux-gnu/pkgconfig:\$SKEIN_SYSROOT/usr/share/pkgconfig:\$SKEIN_SYSROOT/usr/lib/pkgconfig"
export CARGO_HTTP_MULTIPLEXING=false
ENV
# WSL 通常没有中文字体，WebKit 会把中文画成方框。
if [ -d /mnt/c/Windows/Fonts ] && ! fc-list :lang=zh 2>/dev/null | grep -q .; then
  mkdir -p "$HOME/.local/share/fonts"
  cp -f /mnt/c/Windows/Fonts/msyh.ttc /mnt/c/Windows/Fonts/msyhbd.ttc \
    /mnt/c/Windows/Fonts/simhei.ttf /mnt/c/Windows/Fonts/simsun.ttc \
    "$HOME/.local/share/fonts/" 2>/dev/null || true
  fc-cache -f >/dev/null 2>&1 || true
fi

echo "wrote $ENV_FILE"
echo "run: source $ENV_FILE && cd packages/host/src-tauri && cargo test && cargo build"
echo "WSLg window: bash scripts/run-tauri-wslg.sh"
