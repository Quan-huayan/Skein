# Skein

本地优先的概念地图笔记本。Tauri + Cordis，一切皆插件。

## 先读

- [设计](docs/design.md)
- [实施记录](docs/implementation.md)
- [架构](docs/architecture.md)
- [笔记形态](docs/note-forms.md)
- [演示 vault](docs/demo-vault.md)

## 怎么跑

```bash
pnpm install     # 没有 pnpm：npm install -g pnpm@12.21.0（WSL 见下面说明）
pnpm test        # 183 tests（另：cargo test 3 tests）
pnpm typecheck
pnpm dev         # http://127.0.0.1:5173（浏览器 dev harness）
```

 > 本机这台 WSL 的 `$HOME` / `/run/user` 是只读的，`pnpm install` 前先
> `export XDG_RUNTIME_DIR=/tmp/runtime`，否则会报
> `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`。WSL 里如果 `pnpm` 指向 Windows 的
> shim（`/mnt/c/...`），它在本机跑不起来，用 `corepack pnpm` 代替；Tauri 的
> before 脚本会自动挑。

## 演示 vault

仓库自带一份可以直接打开的微积分概念地图：

```bash
# 浏览器：把 vault 装进 localStorage，适合录 demo
pnpm dev
# http://127.0.0.1:5173/?vault=calculus&no-intro

# Tauri：直接读写 vault 目录
SKEIN_VAULT="$PWD/vaults/calculus" bash scripts/run-tauri-wslg.sh
```

28 篇笔记覆盖极限、导数、积分、级数、多元函数与微分方程；画布上另有 10 个「连接短语」节点和 37 条有向边。布局由 `node scripts/build-demo-vault.mjs` 生成，笔记正文仍是普通 Markdown。细节与录屏顺序见 [演示 vault](docs/demo-vault.md)。

## 安装包

`v0.0.1-alpha` 的 Release 附件包含：

- Linux x64：`Skein_0.0.1-alpha_amd64.deb`
- Windows x64：`Skein_0.0.1-alpha_x64-setup.exe`

构建步骤、产物路径和校验和见 [发布与安装包](docs/release.md)。

## 在 Windows 里跑

1. **原生 Windows 构建（目标形态）**

   Windows 侧需要：Rust MSVC 工具链（VS Build Tools 勾「使用 C++ 的桌面开发」）、
   WebView2 Runtime（Win10/11 一般自带）、Node 22+。然后：

   ```powershell
   npm install -g pnpm@12.21.0    # 没有 corepack 也行
   pnpm install
   scripts\tauri-windows.cmd build   # 产物在 src-tauri\target\release\bundle\nsis
   scripts\tauri-windows.cmd dev     # 开发模式：起 Vite + 开窗口
   ```

   Windows 默认只打 NSIS（`tauri.windows.conf.json`，产出 `-setup.exe`，不依赖 VBSCRIPT）。
   要 MSI 加 `--bundles msi`：MSI 需要 Windows 的 VBSCRIPT 可选功能，失败时通常是
   `failed to run light.exe`。首次打包会自动下载 NSIS；NSIS 默认在线下载 WebView2，
   离线分发把 `bundle.windows.webviewInstallMode` 设成 `offlineInstaller`。
   图标（含 `icon.ico`）、Tauri 2 的 capabilities 都已配好；`beforeDevCommand` /
   `beforeBuildCommand` 走 `scripts/tauri-before.mjs`，自动在 `pnpm` 和 `corepack pnpm`
   之间挑一个可用的，cwd 固定仓库根，不依赖 `sh`，也不要求 corepack。

   `scripts\tauri-windows.cmd` 负责进 VS 开发者环境（`vcvars64`）并把 `CC` / `CXX`
   钉到 `cl.exe`：cc-rs 目前认不出 VS 18 / MSVC 14.51，只跑 vcvars 还是会找不到编译器。

2. **WSLg 里看窗口（当前开发机）**：`bash scripts/run-tauri-wslg.sh`。这是 Linux 二进制渲染到
   Windows 桌面，不是 Windows 程序。中文若显示方框，`scripts/setup-linux-tauri.sh` 会尝试复制
   Windows 字体；也可手动把 `C:\Windows\Fonts\msyh.ttc` 拷到 `~/.local/share/fonts` 后 `fc-cache -f`。

3. **浏览器**：`pnpm dev` 后打开 http://localhost:5173。

数据位置：浏览器用 localStorage；Tauri 用 `SKEIN_VAULT`，未设置时 Windows 是
`%USERPROFILE%\Documents\SkeinVault`、Linux/macOS 是 `~/SkeinVault`；SQLite 在 app-data。
vault 内：`notes/*.md` 正文、`workspace.json` 布局（含 screen 层）、`.skein/ids.json`、`history/<uuid>/` 历史快照、`assets/` 附件。

## 编辑与画布

- **体积**：CodeMirror 与 KaTeX 都改成按需加载——首屏 `index` 约 226 KB（gzip 66 KB），编辑器 chunk 与数学 chunk 只在打开写作面 / 出现公式时加载。
- **编辑器**：screen 层的 desk（标签页容器）。双击卡片 / 搜索 Enter / `text.open` 会在 desk 里创建或聚焦一个 **editor 视图节点**（`type: editor`，`ref note`）；note 卡片不动、不复制。关闭 tab 只删视图，不删笔记。编辑 / 分栏 / 预览三档（`Mod+Shift+P` 循环），`editor.mode` 控制默认档位。CodeMirror 里有 Live Preview：任务 checkbox、图片、表格、callout 行样式，光标进入元素就露出源码。编辑器头部 `⋯` 视图菜单提供分离 / 收回浮窗、停靠到右侧 / 底部、拆分当前面板、复制视图（两个 editor 共享同一 buffer）与新建分栏；tab 可拖到另一个 desk / pane，拖到空白就变成该位置的浮窗。callout 支持 `> [!note]+/-` 折叠，折叠态进 Meta；`![[note#^id]]` 可嵌入目标笔记里的单个块（块末尾或单独一行写 `^id`，支持中文），失效时显示占位。「新建分栏」：宽屏左右各一个 desk，窄屏自动上下堆叠；两边各有自己的 tab，第二篇写回自己的文件。
- **笔记形态**：画布上的 note 节点有 `card / compact / node / sticky / folder / preview / cover` 七种形态，右上角按钮循环切换；形态写 `node.state.card.form`，切换时同步 placement 尺寸，不进 md。展开内容见 [笔记形态](docs/note-forms.md)。
- **停靠**：把 tab、desk 标题栏或浮窗标题栏拖到屏幕左 / 右 / 下边缘会出现停靠预览，松手后成为该边的停靠面板；同边已有面板则并成 tab。拖动内侧手柄调宽高，拖回画布变回浮窗。停靠状态写 `desk.state.panel.dock`，几何按视口计算，窗口缩放后仍贴边。
- **删除笔记**：卡片 footer 的 `✕` 或编辑器 `⋯` →「删除笔记」，确认后删除源文件、ids 映射、画布上的卡片/视图/block、历史快照、草稿与索引；不改其它笔记正文，附件不级联。命令 `text.delete { id, confirm: true }` 供自动化直接删除。详见 [删除笔记](docs/note-delete.md)。
- **保存与历史**：输入停止 900ms 自动保存（`editor.autosave` 可关），`Mod-S` 手动保存；每次保存把旧版本快照到 `history/<uuid>/`，头部 ◷ 打开历史浮层，可查看 / 恢复。dirty 时每 5 秒写草稿到 Meta，重开若发现草稿会提示恢复。
- **附件**：粘贴 / 拖入图片或文件，按内容哈希写入 `assets/<年-月>/<hash>.<ext>`，同内容去重；正文插入 `![](assets/...)`，预览用 Blob URL 渲染，点图开灯箱。Excel / 表格软件复制的 TSV 粘贴会自动生成 GFM 表格；表格里 Tab / Shift-Tab 跳单元格。
- **渲染**：`domain/markdown.ts` 是唯一管线（markdown-it + GFM 表格 / 任务 / 删除线 + footnote + KaTeX + Mermaid 懒加载），`html:false`、链接白名单；输出带 `data-line`，点预览可回源码行。
- **重命名**：点编辑器里的文件路径，输入新的相对路径（只写文件名会留在当前目录并补 `.md`）。
- **block 放置**：拖或点「放置」；有未保存内容时先写回再放置，避免定位失效。
- **概念连接**：点卡片右下角「连接」，再点目标卡片，输入连接短语（例如「包含」「导致」）；短语会成为图上的 `link` 节点，形成 `概念 → 连接短语 → 概念` 的有向图。连接短语节点上的「+」可以继续连到其它概念，所以一个短语可以分叉到多个目标；Shift+拖拽是同一流程的快捷方式。连接只进 `workspace.json`，不改 md；点连线删除。
- **搜索**：独立插件 `@skein/plugin-search`。顶栏「搜索」或 `Ctrl/Cmd+K` 打开搜索 / 快速切换，输入标题或正文关键词，Enter 打开笔记；结果带文件图标、路径、匹配高亮、结果计数与键盘提示，输入框可一键清空。它只消费 `index` 与 `commands`，不 import 其它插件；`plugin.search` 开关在设置的「插件」分区，关闭后下次启动不再加载。
- **设置**：独立插件 `@skein/plugin-settings`。插件在 `apply` 里 `ctx.settings.section(...)` 注册分区，声明式控件支持 boolean / text / number / select，复杂控件用 `control({ value, set })` 自带 DOM；值存 app-data，变更广播 `settings/changed`。外观由 `@skein/plugin-appearance` 注册「外观」分区（主题 / 界面字体 / 正文字体 / 正文字号）；app 壳注册「开发者」和「插件」分区：开发者分区开关开发者面板、在 debug 构建里重置 vault；插件分区可关闭可选插件（下次启动生效），核心插件锁定；`@skein/plugin-i18n` 注册「语言」分区，提供中文 / English / 跟随系统。
- **国际化**：`@skein/plugin-i18n` 提供 `ctx.i18n`（`t` / `locale` / `setLocale` / `available`）和「语言」设置；词典以中文源串为 key，旧界面 chrome 由 DOM 适配器统一翻译，正文、标题、路径、搜索命中不碰。详见 [国际化](docs/i18n.md)。
- **顶栏贡献**：顶栏不写死按钮。插件注册命令时带 `{ label, icon, placement: 'topbar', order?, description? }`，壳只渲染 `placement: 'topbar'` 的命令贡献并 `commands.run`；`settings.open` 的按钮由 settings 插件自己贡献，「新建笔记」由 text 插件贡献，「搜索」由 search 插件贡献。命令注册 / 注销广播 `commands/changed`。

## UI 即容器

- **world**：画布、note / block 卡片、自由节点；相机 transform，placement 进 `workspace.json`。
- **screen**：viewport 相对的 desk / overlay / dock；布局也进 `workspace.json`（`screenRoot`），滚动 / 光标 / 活跃 tab 进 Meta。
- **没有组件私有的全局层**：所有原本 `document.body.append(fixed)` 的浮层都走 `ctx.screen.overlay()`；搜索、设置、连接、灯箱、toast 共用一个 screen host 和一套 Esc / 焦点栈。
- **视图身份不跟容器走**：`ViewPool` 按 editor 节点缓存 `EditorView`；tab → 浮窗 → tab 只是换父容器，undo / 光标 / 未保存 buffer 不重建。
- **视图不是内容**：`note` 是内容卡片；`editor` 是引用 note 的视图节点。视图可以关，内容节点只有一个。
- **命令是动作层**：编辑器头部按钮只是 `commands` 的渲染；命令本身仍可拖成节点。

## 三条硬规则

1. Host 与 Runtime 之外，一切都是插件；没有 services / domain 分层。
2. 只有 storage 的 scope 能看到 vault fs；只有 meta 的 scope 能看到 app-data。
3. Data 自足，Metadata 可丢；bundle 只钉 package version。

## Rust / Tauri

```bash
bash scripts/setup-linux-tauri.sh          # 无 sudo 的 Ubuntu/WSL：本地 sysroot
bash scripts/run-tauri-wslg.sh             # 在 Windows 桌面打开 Tauri 窗口
source ~/.local/skein-env.sh
cd packages/host/src-tauri
cargo test && cargo build
cd .. && pnpm tauri build          # 真正打包（Linux 产出 deb/AppImage 等）
```

有系统工具链的机器直接装 `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev` 即可，不需要本地 sysroot。
