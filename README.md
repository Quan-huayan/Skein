# Skein

本地优先的概念地图笔记本。Tauri + Cordis，一切皆插件。

> **2026-12-19：主 app 默认已切到 v2。** v2 节点只存 `id / owner / data`，由 owner 插件的协议解释；旧 UI 保留在 `?legacy` 作为回退。功能迁移已完成：note / label / entry / workbench / Flowing UI（多 desk、tab、浮窗、停靠、分栏）/ Live Preview + 文件历史 / 草稿 / Undo / 设置 / 外观 / 搜索 / TODO / 日程 / AI / PDF / 宏 / 帮助 / 命令面板 / 顶栏分组 / 开场与开发者 HUD，以及深/浅主题、1440×900、760×820 和 axe WCAG AA。**Flowing UI 第一层地基已落地**：`@skein/plugin-stage` 拥有 `stage-main` 节点，workbench / toolbar / editor desk / statusbar 通过 `surface` role 挂载，应用壳只挂舞台与 screen；13 个可选扩展插件默认关闭。表面拖动 / 缩放 / 停靠、工具栏成员拖入拖出 / 换位与自适应宽度、工具栏 surface 四边停靠 / 缩放、状态栏作为 surface 进入 stage、editor 几何交给舞台、设置 / 待办 / 日程 / 仓库 / AI / MCP / 导出预览 / PDF 文献库与阅读器 / 宏与宏编辑器面板节点化、列表独立视图节点与 organize 收纳 provider、多画布 / 多舞台节点实例与 active 切换、帮助 / 命令面板 / 搜索 / markdown-view 浮层与 popover / toolbar 菜单走 screen、v2 固定顶栏清理已落地；旧 UI 停靠栏改为 workbench 画布世界容器（默认随面板，可钉窗口，停靠节点保留连接）。本轮目标项已收尾；同时挂载多个舞台 / 画布、list 独立 stage surface、内部 mount 入口保留见 §6 后续增强。见 [舞台与表面](docs/stage.md)。逐项功能见 [UI 对齐进度](docs/ui-parity.md)。

## 先读

- [设计](docs/design.md)
- [实施记录](docs/implementation.md)
- [架构](docs/architecture.md)
- [笔记形态](docs/note-forms.md)
- [视图与整理](docs/organize-views.md)
- [多仓库](docs/multi-vault.md)
- [AI 助手](docs/ai.md)
- [状态栏与 TODO / 日程](docs/status.md)
- [PDF 文献与导出](docs/pdf.md)
- [宏系统](docs/macro.md)
- [入口](docs/entries.md)
- [节点、插件与阐释协议（目标架构）](docs/node-protocol.md)
- [Cordis 执行语义与可选插件](docs/cordis.md)
- [舞台与表面（stage / surface）](docs/stage.md)
- [协议驱动的 UI / workspace（v2 重写）](docs/protocol-ui.md)
- [UI 对齐进度：旧 UI vs v2](docs/ui-parity.md)
- [Markdown 代码块](docs/markdown-code.md)
- [演示 vault](docs/demo-vault.md)

## 怎么跑

```bash
pnpm install     # 没有 pnpm：npm install -g pnpm@12.21.0（WSL 见下面说明）
pnpm test        # 327 tests（另：cargo test 3 tests）
pnpm typecheck
pnpm dev         # http://127.0.0.1:5173（浏览器 dev harness）
```

 > 本机这台 WSL 的 `$HOME` / `/run/user` 是只读的，`pnpm install` 前先
> `export XDG_RUNTIME_DIR=/tmp/runtime`，否则会报
> `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`。WSL 里如果 `pnpm` 指向 Windows 的
> shim（`/mnt/c/...`），它在本机跑不起来，用 `corepack pnpm` 代替；Tauri 的
> before 脚本会自动挑。

## v2 当前能力（默认）

- **舞台 / surface role**：`stage-main` 节点引用 workbench / toolbar / editor desk；应用壳只挂 stage 与 screen；13 个可选扩展插件（命令面板 / 帮助 / 标签 / 入口 / 搜索 / 视图与整理 / 状态栏 / 导出 PDF / 待办 / 日程 / AI / PDF / 宏）默认关闭，可在设置里热开启。编辑器 desk 几何由舞台控制；表面可拖动 / 缩放 / 边缘停靠；工具栏成员可拖出 / 拖入，box 宽度随内容；左上角停靠栏是 workbench 核心的画布世界容器，停靠不依赖可选插件，停靠节点保留连接。见 [舞台与表面](docs/stage.md)。
- **笔记节点**：启动时扫描 vault 的 `.md` 文件，每个文件是一个 note 节点（只存路径引用）；workbench 用 card role 显示，点击打开 v2 编辑器。
- **编辑器**：Live Preview、编辑 / 分栏 / 预览三档、文件历史、崩溃草稿、Undo / Redo、自动保存、附件、任务写回、callout 折叠、图片灯箱。
- **Flowing UI**：多个 desk、tab、拖动 / 缩放桌面、三边停靠、拖 tab 到另一个 desk 或拖出成新浮窗；desk / view 是 `.skein/nodes.json` 里的节点，刷新后恢复。同一篇 note 的多个视图共享一个 `EditSession`（复制视图，buffer / undo / 保存同步）；desk 内可拆成多个 tab pane。
- **标签 / 入口节点**：标签可带 vault Markdown 说明；入口协议实现 card / row / shortcut 与点击打开，provider API 保留。
- **设置 / 外观 / TODO / 日程 / AI / PDF / 宏**：复用旧服务 / UI；v2 有自己的 commands / screen 基础设施与主题设置；PDF 节点由 `pdf` owner 协议渲染，宏 / 命令节点由 `macro` owner 协议渲染。
- **搜索**：Ctrl/⌘K 搜索标题、路径和正文；结果行复用 note row role。
- **工作台**：canvas 是普通节点，只存对其它节点的引用、位置和相机；按 role 向节点 owner 协议要呈现；拖动只更新 canvas 数据；拖背景平移，滚轮缩放。关系节点引用两端，workbench 从协议的 `connections` 能力绘有向边；节点右侧端口可点选两端创建连接。
- **笔记形态**：card / compact / node / sticky / folder / preview / cover 七种形态，形式按钮循环切换；形态只写节点数据，不改 Markdown。
- **Blocks 抽屉 / 块节点**：编辑器底部列出当前笔记的块，点行定位源码、点「放置」生成引用 note + 定位器的 block 节点；块内容改动可跟随，失效显示提示。
- **视图 / 列表 / 收纳 / 整理**：顶栏「视图」面板切换画布 / 列表；列表用协议 row role 投影并可逐行收纳；画布左上角收纳槽可拖入；整理按书架排布并保留一次撤销。
- **删除与新建**：卡片 hover ✕ 带确认删除，会清理源文件、历史、草稿、节点和 block / relation 引用；画布空白双击在点击处新建笔记。
- **状态栏**：新增 `plugin-status-v2`，底部状态栏承载待办 / 日程摘要，设置里有显示开关。
- **导出 PDF**：新增 `plugin-export-pdf-v2`，解析活跃编辑器笔记，渲染可打印预览，图片内联，A4 / Letter 纸张；打印 / 保存为 PDF。
- **重命名 / 嵌入**：编辑器路径可内联重命名（`text.rename`），只改 note path；v2 预览与 PDF 导出支持 note / heading / block / 图片嵌入。
- **插件热插拔**：设置里的 `plugin.<id>` 立即装卸 Cordis fiber；命令、协议、设置分区、浮层和插件 surface 随插件走；workbench 只提供 `registerSurface`，收纳槽 pill / 拖入目标与整理面板归 `organize-v2`。
- **多仓库 / 演示 vault**：v2 顶栏「仓库」面板可切换 / 新建仓库；`?vault=calculus` 载入演示 vault 的 v2 节点图（28 篇笔记、10 个连接短语、37 条边）和默认编辑器 desk。
- **顶栏 / 状态栏节点**：`toolbar-main` 与 `statusbar-main` 作为 v2 节点写入 nodes.json；两者都通过 surface role 挂载到 stage（顶栏可四边停靠 / 缩放，状态栏默认底部 dock）；顶栏协议 role 渲染命令贡献，状态栏协议 role + 服务渲染待办 / 日程摘要。
- **desk / 浮窗 / 停靠角色**：editor 协议暴露 `panel / desk / float / overlay / dock / view` roles，desk 与 editor view 节点可被其它视图解释。
- **外观**：v2 复用 `plugin-appearance`；主题 / 界面字体 / 正文字体 / 正文大小与旧 UI 共用设置分区，编辑器与阅读视图消费正文字体与字号。
- **搜索 / 标签**：v2 搜索补齐分组、匹配高亮、键盘上下 / Enter / Esc、清空、图标与结果计数；标签可双击内联改名、hover 删除，删除会清理 relation / note.links 引用。
- **命令面板 / 拖顶栏**：v2 新增 `plugin-command-palette-v2`（Ctrl/⌘+Shift+P，过滤 / 键盘 / 运行）；顶栏命令可拖入画布成为 command role 卡片，点击运行命令。
- **窄屏顶栏**：宽度 ≤1000px 时顶栏按钮收成图标，≤760px 时左对齐；760 宽下列表视图也能通过「视图」按钮打开面板切回画布。
- **顶栏分组**：常用命令（仓库 / 新建 / 视图 / 设置 / 命令 / 搜索 / 帮助 / 标签 / 入口）常驻；AI / 待办 / 日程 / 文献 / 导出 PDF / 宏进入「更多」菜单，不再无差别排开。
- **帮助 / 重新加载**：`plugin-help-v2` 的「帮助」面板列出快捷键、画布手势和当前命令，可直接运行；「重新加载应用」或命令面板「重新加载」会重载界面（vault / 设置不变）。
- **节点存储**：`ctx.nodes` 只保存 `id / owner / data` 到 `.skein/nodes.json`。
- **开场 / 开发者 HUD**：v2 恢复开场圆形揭示与 `?debug` / 设置里的开发者 HUD（节点 / owner / 工作台信息）。
- **旧 UI 回退**：`?legacy` 仍加载完整旧 UI；默认不再是旧 UI。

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

> v2 重写期间 dev app 暂不读取旧 `workspace.json`，所以这份演示 vault 的画布/笔记还不会显示；等笔记、整理等协议迁回后恢复。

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
vault 内：`notes/*.md` 正文、`workspace.json` 布局（含 screen 层）、`.skein/ids.json`、`history/<uuid>/` 历史快照、`assets/` 附件。

## 编辑与画布

- **体积**：v2 主 app 首屏 `index` 约 102 KB（gzip 约 31 KB）；Markdown 渲染用懒加载 markdown-it，约 100 KB 的异步 chunk。旧 `bundle-default` 及其 CodeMirror / KaTeX / Mermaid 等重依赖仍在仓库里用于旧测试和后续迁移，但不再进入 v2 首屏。
- **编辑器**：screen 层的 desk（标签页容器）。双击卡片 / 搜索 Enter / `text.open` 会在 desk 里创建或聚焦一个 **editor 视图节点**（`type: editor`，`ref note`）；note 卡片不动、不复制。关闭 tab 只删视图，不删笔记。写作面直接就是 CodeMirror + Live Preview：代码块 / 表格 / callout / 公式 / 图片 / 嵌入在光标外整块渲染，标题、列表、行内强调、链接与脚注按行级渲染；不再有编辑 / 分栏 / 预览三档切换条。编辑器头部 `⋯` 视图菜单提供分离 / 收回浮窗、停靠到右侧 / 底部、拆分当前面板、复制视图（两个 editor 共享同一 buffer）与新建分栏；tab 可拖到另一个 desk / pane，拖到空白就变成该位置的浮窗。callout 支持 `> [!note]+/-` 折叠，折叠态进 Meta；`![[note#^id]]` 可嵌入目标笔记里的单个块（块末尾或单独一行写 `^id`，支持中文），失效时显示占位。「新建分栏」：宽屏左右各一个 desk，窄屏自动上下堆叠；两边各有自己的 tab，第二篇写回自己的文件。
- **笔记形态**：画布上的 note 节点有 `card / compact / node / sticky / folder / preview / cover` 七种形态，右上角按钮循环切换；形态写 `node.state.card.form`，切换时同步 placement 尺寸，不进 md。新笔记默认使用卡片，可在「设置 → 笔记」改默认形态；节点形态的删除 / 形态按钮只在 hover 或 focus 时露出，连接短语节点也改成更轻的标签样式。展开内容见 [笔记形态](docs/note-forms.md)。
- **视图与整理**：顶栏「视图」打开一个轻量面板，可在**画布 / 列表**之间切换。视图是 Meta 里的呈现选择，不改 `workspace.json`、位置或形态；列表是居中的单列阅读面，笔记、block 和连接短语各有 row 角色，行内 hover 可收纳 / 取出。左上「收纳槽」还是同一个 `dock` 容器：笔记、block、连接短语都可以拖进去变成 shortcut，拖出来原位置不变。面板里的「整理画布」按当前阅读顺序做一次显式书架式排布（只改位置），并提供一次「撤销上次整理」；不自动重排。见 [视图与整理](docs/organize-views.md)。
- **停靠**：把 tab、desk 标题栏或浮窗标题栏拖到屏幕左 / 右 / 下边缘会出现停靠预览，松手后成为该边的停靠面板；同边已有面板则并成 tab。拖动内侧手柄调宽高，拖回画布变回浮窗。停靠状态写 `desk.state.panel.dock`，几何按视口计算，窗口缩放后仍贴边。
- **删除笔记**：卡片 footer 的 `✕` 或编辑器 `⋯` →「删除笔记」，确认后删除源文件、ids 映射、画布上的卡片/视图/block、历史快照、草稿与索引；不改其它笔记正文，附件不级联。命令 `text.delete { id, confirm: true }` 供自动化直接删除。详见 [删除笔记](docs/note-delete.md)。
- **保存与历史**：输入停止 900ms 自动保存（`editor.autosave` 可关），`Mod-S` 手动保存；每次保存把旧版本快照到 `history/<uuid>/`，头部 ◷ 打开历史浮层，可查看 / 恢复。dirty 时每 5 秒写草稿到 Meta，重开若发现草稿会提示恢复。
- **附件**：粘贴 / 拖入图片或文件，按内容哈希写入 `assets/<年-月>/<hash>.<ext>`，同内容去重；正文插入 `![](assets/...)`，预览用 Blob URL 渲染，点图开灯箱。Excel / 表格软件复制的 TSV 粘贴会自动生成 GFM 表格；表格里 Tab / Shift-Tab 跳单元格。
- **渲染**：`domain/markdown.ts` 是唯一管线（markdown-it + GFM 表格 / 任务 / 删除线 + footnote + KaTeX + Mermaid 懒加载），`html:false`、链接白名单；输出带 `data-line`，点预览可回源码行。
- **代码块**：围栏代码块带语言标签和「复制」，按需加载 highlight.js 的常用语言集做着色；未知语言保留等宽源码。Live Preview、嵌入预览和导出预览共用这一条管线。细节见 [Markdown 代码块](docs/markdown-code.md)。
- **重命名**：点编辑器里的文件路径，输入新的相对路径（只写文件名会留在当前目录并补 `.md`）。
- **block 放置**：拖或点「放置」；有未保存内容时先写回再放置，避免定位失效。
- **概念连接**：点卡片右下角「连接」，再点目标卡片——关系节点会**直接插入**并进入内联编辑，默认短语「关系」已选中，直接打字即可（Enter / 失焦保存，Esc 取消）。双击已有的连接短语也能再次改名；节点上的 ◈ 在 pill / 标签 / 关系卡三种形态间切换。短语会成为图上的 `link` 节点，形成 `概念 → 连接短语 → 概念` 的有向图；点「+」继续分叉；Shift+拖拽是同一流程的快捷方式。连接只进 `workspace.json`，不改 md；点连线删除。
- **搜索**：独立插件 `@skein/plugin-search`。顶栏「搜索」或 `Ctrl/Cmd+K` 打开搜索 / 快速切换，输入标题或正文关键词，Enter 打开笔记；结果带文件图标、路径、匹配高亮、结果计数与键盘提示，输入框可一键清空。空查询只显示标题和路径，有查询时才带正文摘要；顶栏按钮的点击和拖动手势分开处理，不再被 `pointer capture` 吞掉。它只消费 `index` 与 `commands`，不 import 其它插件；`plugin.search` 开关在设置的「插件」分区，关闭后立即卸载。
- **设置**：独立插件 `@skein/plugin-settings`。插件在 `apply` 里 `ctx.settings.section(...)` 注册分区，声明式控件支持 boolean / text / number / select，复杂控件用 `control({ value, set })` 自带 DOM；值存 app-data，变更广播 `settings/changed`。外观由 `@skein/plugin-appearance` 注册「外观」分区（主题 / 界面字体 / 正文字体 / 正文字号）；app 壳注册「开发者」和「插件」分区：开发者分区开关开发者面板、在 debug 构建里重置 vault；插件分区可关闭可选插件（立即生效），核心插件锁定；`@skein/plugin-i18n` 注册「语言」分区，提供中文 / English / 跟随系统。
- **国际化**：`@skein/plugin-i18n` 提供 `ctx.i18n`（`t` / `locale` / `setLocale` / `available`）和「语言」设置；词典以中文源串为 key，旧 UI 与 v2 chrome 都由 DOM 适配器翻译，正文、标题、路径、block 内容不碰。详见 [国际化](docs/i18n.md)。
- **顶栏贡献**：顶栏不写死按钮。插件注册命令时带 `{ label, icon, placement: 'topbar', order?, description? }`，壳只渲染 `placement: 'topbar'` 的命令贡献并 `commands.run`；`settings.open` 的按钮由 settings 插件自己贡献，「新建笔记」由 text 插件贡献，「搜索」由 search 插件贡献，「仓库」由 app 组装层贡献。命令注册 / 注销广播 `commands/changed`。同一套机制还挂出了 AI、待办、日程、文献、导出 PDF、宏和外部软件入口。
- **多仓库**：顶栏「仓库」打开切换面板，可新建仓库或（原生宿主）打开已有文件夹。浏览器每个仓库使用独立的 localStorage 前缀；Tauri 每个仓库是独立目录，并各有一份 `skein.db`。切换时先 flush 并拆掉当前 Cordis root，再切换 Host 当前仓库并重新 boot 一棵全新根上下文，所以插件状态、meta、索引不会跨仓库泄漏；仓库列表与当前选择存在 app-data / localStorage。

## 扩展插件

v2 的 `bundle-v2` 是 15 个核心 + 13 个可选插件；命令面板、帮助、标签、入口、搜索、视图与整理、状态栏、导出 PDF、待办、日程、AI、PDF 文献、宏都能在「设置 → 插件」里即时装卸，Cordis 依赖语义见 [Cordis 执行语义](docs/cordis.md)。以下旧 UI 插件同样默认启用、同样可关：

- **AI 助手** `@skein/plugin-ai`：OpenAI 兼容接口；app-data 里的 API Key 管理、Tool Use 循环、MCP Streamable HTTP 工具接入，以及右侧对话面板。见 [AI 助手](docs/ai.md)。
- **状态栏** `@skein/plugin-status`（旧 UI）/ `@skein/plugin-status-v2`（v2）：旧 UI 是 screen 文档节点；v2 是 screen 层固定条，复用同一套贡献接口，待办 / 日程已接入。见 [状态栏](docs/status.md)。
- **待办 / 日程** `@skein/plugin-todos` / `@skein/plugin-schedule`：vault 内 JSON 数据 + 面板 + 状态栏摘要，状态栏停用时也能单独工作。
- **PDF 文献** `@skein/plugin-pdf`：把 PDF 放进 `library/`，用 `.skein/pdfs.json` 管理标题 / 作者 / 年份 / DOI / 标签，在库面板搜索、阅读、生成文献笔记，并自动放置 PDF 卡片。见 [PDF 文献](docs/pdf.md)。
- **导出 PDF** `@skein/plugin-export-pdf`（旧 UI）/ `@skein/plugin-export-pdf-v2`（v2）：把当前笔记渲染成打印预览，通过系统「另存为 PDF」保存；图片、代码高亮、表格、callout 都会进入打印页。
- **宏** `@skein/plugin-macro`：功能命令节点可以拖入画布、运行并克隆；宏节点把命令和 Markdown 笔记模板按顺序组合，支持保存为宏模板再按模板新建节点。见 [宏系统](docs/macro.md)。
- **入口** `@skein/plugin-entry`：顶栏「入口」把 URL / Deep Link 做成可拖动、可连线的节点，也允许插件注册新的入口类型；点击交给系统打开对应软件。见 [入口](docs/entries.md)。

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
