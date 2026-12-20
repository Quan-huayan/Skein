# Tauri host

设计里 Host = Tauri 2 + Rust。Rust 侧 `cargo check` / `cargo test` / `cargo build` 通过；
`tauri build` 在 Linux 上已产出 `.deb`（验证了图标、capabilities、beforeBuildCommand 整条链路）。

## Windows

前置：Rust MSVC 工具链（VS Build Tools 勾「使用 C++ 的桌面开发」）、WebView2 Runtime
（Win10/11 一般自带）、Node 22+。

```powershell
npm install -g pnpm@12.21.0   # 没有 corepack 也行
pnpm install
scripts\tauri-windows.cmd dev      # 开发：起 Vite + 开窗口
scripts\tauri-windows.cmd build    # 产物：src-tauri\target\release\bundle\nsis
```

脚本会先用 `vswhere` 找 VS、跑 `vcvars64.bat`，再把 `CC` / `CXX` 显式设成
`cl.exe`。原因：cc-rs 的 MSVC 自动探测目前认不出 VS 18 / MSVC 14.51，只跑 vcvars
仍然会报找不到 cl.exe；两件事都做才稳。自定义 VS 位置用 `SKEIN_VCVARS` 指向
`vcvars64.bat`。如果你已经自己进过开发者环境，直接 `pnpm tauri build` 也行。

要点：

- Windows 默认只打 NSIS（`tauri.windows.conf.json` 把 `bundle.targets` 收成 `["nsis"]`）：
  产出 `-setup.exe`，不依赖 VBSCRIPT。要 MSI 加 `--bundles msi`。
- 首次打包会自动下载 NSIS；NSIS 默认在线下载
  WebView2，离线分发把 `bundle.windows.webviewInstallMode` 设成 `offlineInstaller`。
- 图标：`icons/` 下由 `tauri icon` 生成，含 `icon.ico`（6 个尺寸）与 `icon.icns`；`bundle.icon` 显式列出。
- 权限：`capabilities/default.json` 给主窗口 `core:default`。应用自己的 `fs_*` / `store_*` / `open_external` 命令不经过 ACL（没有 app 权限清单），不需要额外声明。
- 构建命令走 `scripts/tauri-before.mjs`：先探测 `pnpm`，没有再退到
  `corepack pnpm`，cwd 固定仓库根。Windows 的 `cmd` 和 WSL 都能跑，不依赖 `sh`。
- vault 默认：`%USERPROFILE%\Documents\SkeinVault`（`SKEIN_VAULT` 可覆盖）；SQLite 在 app-data，多仓库各用独立库。
- 未签名：SmartScreen 会拦，分发前需要签名。

## Linux / WSL（无 sudo）

```bash
bash scripts/setup-linux-tauri.sh     # 仓库根目录
source ~/.local/skein-env.sh
cd packages/host/src-tauri
cargo test && cargo build
```

脚本把 apt 里的 GTK / WebKitGTK / libxdo 等 196 个包解到
`~/.local/skein-sysroot`，重写 `.pc` 的 `/usr` 前缀，并借用 host 上已装的运行时
`.so`。它不是生产安装方式；有 sudo 的机器直接装系统依赖更简单。

## 能力

- `fs_read` / `fs_write` / `fs_rename` / `fs_delete` / `fs_list`
  - vault 相对路径；拒绝绝对路径与 `..`
  - 写入同目录临时文件，再 rename 作为提交点；Windows 上 rename 失败时用 `.bak` 备份-回滚，
    不会像以前那样先删后写导致丢文件
  - `notify` 递归 watch，向 WebView emit `fs/change`
- `store_get` / `store_set` / `store_delete` / `store_list`
  - app-data 下 SQLite WAL；`kv(scope, key, value)`；emit `store/change`
- `open_external`
  - 把经过入口层校验的 URL / Deep Link 交给系统默认应用；JS 与 Rust 两侧都拦脚本协议
- `vault_current` / `vault_create` / `vault_switch`
  - 列出 / 创建 / 切换仓库目录；默认仓库沿用 `skein.db`，其它仓库用 app-data 下独立的 `vault-<hash>.db`
  - 切换时同时替换目录指针、SQLite 连接和 notify watcher；目标目录不存在直接拒绝

## Rust 验证

```
cargo check   ✅
cargo test    ✅ 3 passed（路径校验 / 原子写 / 列表前缀）
cargo build   ✅ target/debug/skein-host（debug 约 200 MB）
tauri build   ✅ Linux deb 产出（49 MB，含图标与 capability 解析）
```

## 运行时：WSLg + proot（已跑通）

直接启动会停在找不到系统 WebKit helper：

```
Failed to spawn child process "/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitNetworkProcess"
```

用 proot 把 sysroot 里的 helper 映射到该路径即可。封装脚本：

```bash
bash scripts/run-tauri-wslg.sh
```

WSLg 会把 Tauri 窗口显示到 Windows 桌面。WSL 缺中文字体时文字会是方框；
`scripts/setup-linux-tauri.sh` 会尝试复制 `C:\Windows\Fonts` 的微软雅黑 / 宋体，
也可以手动复制到 `~/.local/share/fonts` 后 `fc-cache -f`。

窗口已实际打开并确认 HUD 显示 `host: tauri`（Linux 二进制，经 WSLg 显示）。
原生 Windows 上的构建与安装包仍待实机验证；CI 草稿在 `.github/workflows/windows.yml`。

## 前端接线

`apps/dev` 构建出的前端在 Tauri 里检测 `window.__TAURI_INTERNALS__`，通过
`@skein/host/tauri` 的 `createTauriHost({ invoke, listen })` 换成 Rust 原语；
浏览器里仍用 localStorage dev host。`tauri.conf.json` 的 `frontendDist` 指向
`apps/dev/dist`，`beforeDevCommand` / `beforeBuildCommand` 用
`scripts/tauri-before.mjs` 回到仓库根目录并挑一个可用的 pnpm，Linux / Windows 通用。
