# 发布与安装包

## v0.0.1-alpha

Release 附件：

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Linux x64 | `Skein_0.0.1-alpha_amd64.deb` | Debian / Ubuntu，依赖 `libwebkit2gtk-4.1-0`、`libgtk-3-0` |
| Windows x64 | `Skein_0.0.1-alpha_x64-setup.exe` | NSIS 安装包，Windows 10/11 一般自带 WebView2 |

校验和见同一目录的 `SHA256SUMS.txt`。

## 本地构建

### Linux（deb）

```bash
source ~/.local/skein-env.sh
cd packages/host
pnpm tauri build --bundles deb
```

产物：

```text
packages/host/src-tauri/target/release/bundle/deb/Skein_0.0.1-alpha_amd64.deb
```

### Windows（NSIS）

源码同步到 `D:\Projects\Skein`，在 Windows 侧执行：

```cmd
cd /d D:\Projects\Skein
pnpm install --frozen-lockfile
scripts\tauri-windows.cmd build
```

产物：

```text
packages\host\src-tauri\target\release\bundle\nsis\Skein_0.0.1-alpha_x64-setup.exe
```

`scripts\tauri-windows.cmd` 负责进入 Visual Studio 开发者环境，并把 `CC` / `CXX` 固定到 `cl.exe`。该脚本必须以 CRLF 行尾保存，仓库通过 `.gitattributes` 保证这一点。

### AppImage

当前 WSL 环境没有可用的 FUSE，`linuxdeploy` 无法运行，因此首发只提供 `.deb`。有 FUSE 的 Linux 桌面可自行执行：

```bash
APPIMAGE_EXTRACT_AND_RUN=1 pnpm tauri build --bundles appimage
```

## 收集附件

```bash
mkdir -p release/v0.0.1-alpha
cp packages/host/src-tauri/target/release/bundle/deb/Skein_0.0.1-alpha_amd64.deb release/v0.0.1-alpha/
cp /mnt/d/Projects/Skein/packages/host/src-tauri/target/release/bundle/nsis/Skein_0.0.1-alpha_x64-setup.exe release/v0.0.1-alpha/
cd release/v0.0.1-alpha && sha256sum * > SHA256SUMS.txt
```

`release/` 已加入 `.gitignore`，安装包只作为 GitHub Release 附件上传，不进入源码仓库。
