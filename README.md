# Skein

本地优先的概念地图笔记本。Tauri + Cordis，一切皆插件。

界面完全由节点、协议和舞台构成：节点只存 `id / owner / data`，由 owner 插件的协议解释；工作台、工具栏、状态栏、编辑器 desk 和各类面板通过 `surface` role 挂载到舞台，应用壳只负责启动、舞台和 screen 层。旧的 UI 模型与兼容壳已经移除。

## 先读

- [设计](docs/design.md)
- [实施记录](docs/implementation.md)
- [架构](docs/architecture.md)
- [节点、插件与阐释协议](docs/node-protocol.md)
- [Cordis 执行语义与可选插件](docs/cordis.md)
- [舞台与表面（stage / surface）](docs/stage.md)
- [协议驱动的 UI](docs/protocol-ui.md)
- [UI 能力对照与后续增强](docs/ui-parity.md)
- [笔记形态](docs/note-forms.md)
- [视图与整理](docs/organize-views.md)
- [多仓库](docs/multi-vault.md)
- [AI 助手](docs/ai.md)
- [状态栏与 TODO / 日程](docs/status.md)
- [PDF 文献与导出](docs/pdf.md)
- [宏系统](docs/macro.md)
- [入口](docs/entries.md)
- [Markdown 代码块](docs/markdown-code.md)
- [演示 vault](docs/demo-vault.md)

## 怎么跑

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm dev         # http://127.0.0.1:5173（浏览器 dev harness）
```

 > 本机这台 WSL 的 `$HOME` / `/run/user` 是只读的，`pnpm install` 前先
> `export XDG_RUNTIME_DIR=/tmp/runtime`，否则会报
> `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`。WSL 里如果 `pnpm` 指向 Windows 的
> shim（`/mnt/c/...`），它在本机跑不起来，用 `corepack pnpm` 代替；Tauri 的
> before 脚本会自动挑。

## 当前能力

- **舞台 / surface role**：`stage-main` 节点引用 workbench / toolbar / editor desk / statusbar 与面板；应用壳只挂 stage 与 screen。表面可拖动 / 缩放 / 边缘停靠，布局写入 `.skein/nodes.json`。17 个核心插件常驻，13 个可选扩展默认关闭、可在设置里热开启。
- **笔记节点**：启动时扫描 vault 的 `.md` 文件，每个文件是一个 note 节点（只存路径引用）；运行期间外部新增 / 修改 / 删除 / 重命名会同步到节点，重命名保留节点 id、形态与画布位置。workbench 用 card role 显示，点击打开编辑器。
- **编辑器**：Live Preview、编辑 / 分栏 / 预览三档、文件历史、崩溃草稿、Undo / Redo、自动保存、附件、任务写回、callout 折叠、图片灯箱；多个 desk、tab、浮窗、停靠和 pane 内拆分；同一篇笔记的多个视图共享 `EditSession`。
- **工作台**：canvas 是普通节点，只存对其它节点的引用、位置和相机；按 role 向节点 owner 协议要呈现；拖动只更新 canvas 数据；拖背景平移，滚轮缩放。关系节点引用两端，workbench 从协议的 `connections` 能力绘有向边。
- **标签 / 入口节点**：标签可带 vault Markdown 说明；入口协议实现 card / row / shortcut 与点击打开，provider API 保留；入口管理面板可列出、编辑、删除入口，并提供常用软件预设。
- **设置 / 外观 / 笔记 / TODO / 日程 / AI / PDF / 宏**：主题、界面字体、正文字体与字号；新笔记默认形态；AI 对话与 MCP；PDF 文献库与阅读器；宏与命令节点。
- **搜索**：Ctrl/⌘K 搜索标题、路径和正文；搜索读取由 note 插件维护的 `index`，不每次全量读盘；结果行复用 note row role。
- **笔记形态**：card / compact / node / sticky / folder / preview / cover 七种形态，形式按钮循环切换；形态只写节点数据，不改 Markdown。
- **Blocks 抽屉 / 块节点**：编辑器底部列出当前笔记的块，点行定位源码、点「放置」生成引用 note + 定位器的 block 节点。
- **视图 / 列表 / 收纳 / 整理**：顶栏「视图」面板切换画布 / 列表；列表用协议 row role 投影并可逐行收纳；画布左上角收纳槽可拖入；整理按书架排布并保留一次撤销。
- **删除与新建**：卡片 hover ✕ 带确认删除，会清理源文件、历史、草稿、节点和 block / relation 引用；画布空白双击在点击处新建笔记。
- **状态栏**：`statusbar-main` 是 stage surface，承载待办 / 日程摘要，设置里有显示开关；插件停用时节点保留为未解释占位。
- **导出 PDF**：解析活跃编辑器笔记，渲染可打印预览，图片内联，A4 / Letter 纸张；打印 / 保存为 PDF。
- **重命名 / 嵌入**：编辑器路径可内联重命名，命令 `text.rename` / `text.rebind`；预览与 PDF 导出支持 note / heading / block / 图片嵌入。
- **插件热插拔**：设置里的 `plugin.<id>` 立即装卸 Cordis fiber；命令、协议、设置分区、浮层和插件 surface 随插件走。
- **多仓库 / 演示 vault**：顶栏「仓库」面板可切换 / 新建仓库；`?vault=calculus` 载入演示 vault 的节点图（28 篇笔记、10 个连接短语、37 条边）和默认编辑器 desk。
- **顶栏 / 状态栏节点**：`toolbar-main` 与 `statusbar-main` 写入 nodes.json；两者都通过 surface role 挂载到 stage，顶栏协议 role 渲染命令贡献。
- **外观**：主题 / 界面字体 / 正文字体 / 正文大小；编辑器与阅读视图消费正文字体与字号。
- **命令面板 / 拖顶栏**：Ctrl/⌘+Shift+P 打开命令面板；顶栏命令可拖入画布成为 command role 卡片，点击运行命令。
- **顶栏分组**：常用命令（仓库 / 新建 / 视图 / 设置 / 命令 / 搜索 / 帮助 / 标签 / 入口）常驻；AI / 待办 / 日程 / 文献 / 导出 PDF / 宏进入「更多」菜单。
- **帮助 / 重新加载**：帮助面板列出快捷键、画布手势和当前命令；「重新加载应用」会重载界面（vault / 设置不变）。
- **节点存储**：`ctx.nodes` 只保存 `id / owner / data` 到 `.skein/nodes.json`。
- **开场 / 开发者 HUD**：开场圆形揭示与 `?debug` / 设置里的开发者 HUD（节点 / owner / 工作台信息）。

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
- Android：`Skein_0.0.1-alpha_arm64-v8a.apk`（手机）、`Skein_0.0.1-alpha_universal.apk`（四 ABI 通用）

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
vault 内：`notes/*.md` 正文、`.skein/nodes.json` 节点图、`history/<id>/` 历史快照、`assets/` 附件。

## 扩展插件

`@skein/bundle` 是 17 个核心 + 13 个可选插件；命令面板、帮助、标签、入口、搜索、视图与整理、状态栏、导出 PDF、待办、日程、AI、PDF 文献、宏都能在「设置 → 插件」里即时装卸，Cordis 依赖语义见 [Cordis 执行语义](docs/cordis.md)。

- **AI 助手** `@skein/plugin-ai`：OpenAI 兼容接口；app-data 里的 API Key 管理、Tool Use 循环、MCP Streamable HTTP 工具接入，以及右侧对话面板。见 [AI 助手](docs/ai.md)。
- **状态栏** `@skein/plugin-status`：stage surface，复用贡献接口，待办 / 日程已接入。见 [状态栏](docs/status.md)。
- **待办 / 日程** `@skein/plugin-todos` / `@skein/plugin-schedule`：vault 内 JSON 数据 + 面板 + 状态栏摘要，状态栏停用时也能单独工作。
- **PDF 文献** `@skein/plugin-pdf`：把 PDF 放进 `library/`，用 `.skein/pdfs.json` 管理标题 / 作者 / 年份 / DOI / 标签，在库面板搜索、阅读、生成文献笔记，并自动放置 PDF 卡片。见 [PDF 文献](docs/pdf.md)。
- **导出 PDF** `@skein/plugin-export-pdf`：把当前笔记渲染成打印预览，通过系统「另存为 PDF」保存；图片、代码高亮、表格、callout 都会进入打印页。
- **宏** `@skein/plugin-macro`：功能命令节点可以拖入画布、运行并克隆；宏节点把命令和 Markdown 笔记模板按顺序组合，支持保存为宏模板再按模板新建节点。见 [宏系统](docs/macro.md)。
- **入口** `@skein/plugin-entry`：顶栏「入口」把 URL / Deep Link 做成可拖动、可连线的节点，也允许插件注册新的入口类型；点击交给系统打开对应软件。见 [入口](docs/entries.md)。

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
