# 发布与安装包

## v0.0.1-alpha

Release 附件：

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Linux x64 | `Skein_0.0.1-alpha_amd64.deb` | Debian / Ubuntu，依赖 `libwebkit2gtk-4.1-0`、`libgtk-3-0` |
| Windows x64 | `Skein_0.0.1-alpha_x64-setup.exe` | NSIS 安装包，Windows 10/11 一般自带 WebView2 |
| Android | `Skein_0.0.1-alpha_arm64-v8a.apk` | 绝大多数手机；arm64-v8a，minSdk 24 |
| Android | `Skein_0.0.1-alpha_universal.apk` | 四 ABI 通用包（arm64-v8a / armeabi-v7a / x86 / x86_64），体积大一些 |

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

### Android（APK）

构建环境全部落在仓库的 `.cache/`（不进 git，也不写系统目录）：

- JDK 21（系统 `/usr/lib/jvm/java-21-openjdk-amd64`）
- Android SDK：cmdline-tools 19、platform-tools、`platforms;android-37.0`、`build-tools;37.0.0`
- NDK 27.2.12479018
- Rust android targets：`aarch64-linux-android`、`armv7-linux-androideabi`、`i686-linux-android`、`x86_64-linux-android`
- Gradle 9.6.1：`services.gradle.org` 会跳到 GitHub，本网络不可用，发行版从腾讯镜像下载后放进 wrapper 缓存

```bash
source .cache/android-env.sh          # ANDROID_HOME / NDK_HOME / JAVA_HOME / GRADLE_USER_HOME / CARGO_HOME / RUSTUP_HOME
cd packages/host
./node_modules/.bin/tauri android build --apk                    # universal
./node_modules/.bin/tauri android build --apk --target aarch64   # 只打 arm64
```

产物：

```text
packages/host/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk
```

签名：自签名 keystore 在 `release/android/skein-release.jks`，alias `skein`，口令在
`release/android/.storepass`；`gen/android/keystore.properties` 指向它。**升级安装必须用同一份
keystore**，丢了就只能卸载重装（应用数据会一起没）。

`gen/android` 由 `tauri android init` 生成，没有入库。里面有三处本地改动，重新 init 之后要补回来：

1. `app/build.gradle.kts`：读 `keystore.properties`，给 release 加 `signingConfig`。
2. `buildSrc/.../BuildTask.kt`：把 `node tauri` 换成 `packages/host/node_modules/.bin/tauri` 的绝对路径。
   直接用 `./node_modules/.bin/tauri android build` 时 CLI 的 argv[0] 是 node，生成器会写出
   `node tauri`，Gradle 在 `src-tauri` 里解析不到这个脚本。
3. `app/src/main/java/dev/skein/host/MainActivity.kt`：把系统栏 / 刘海 / 输入法的 inset 转成
   content 容器的 padding。Android 15+ 强制 edge-to-edge，不加这层顶栏会被状态栏盖住、
   软键盘会压住编辑器。

其它：

- APK 是自签名，安装时需要在系统里允许「安装未知来源应用」。
- vault 在应用私有目录 `/data/data/dev.skein.host/files/SkeinVault`，卸载应用会一起删除；
  目前没有导入 / 导出入口。
- 窄屏首次启动时写作面板会铺满视口（`seedDeskPlacement`），桌面仍用默认的右侧位置。

## 收集附件

```bash
mkdir -p release/v0.0.1-alpha
cp packages/host/src-tauri/target/release/bundle/deb/Skein_0.0.1-alpha_amd64.deb release/v0.0.1-alpha/
cp /mnt/d/Projects/Skein/packages/host/src-tauri/target/release/bundle/nsis/Skein_0.0.1-alpha_x64-setup.exe release/v0.0.1-alpha/
cp packages/host/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk \
   release/v0.0.1-alpha/Skein_0.0.1-alpha_universal.apk
# arm64 包要单独跑一次 `--target aarch64`，产物路径同上，先复制再跑 universal，
# 否则会被 universal 覆盖：
# ./node_modules/.bin/tauri android build --apk --target aarch64
# cp .../app-universal-release.apk release/v0.0.1-alpha/Skein_0.0.1-alpha_arm64-v8a.apk
cd release/v0.0.1-alpha && sha256sum * > SHA256SUMS.txt
```

`release/` 已加入 `.gitignore`，安装包只作为 GitHub Release 附件上传，不进入源码仓库。
