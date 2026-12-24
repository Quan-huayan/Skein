# Changelog

## Unreleased — 2026-12-19

- 本轮 v2 迁移目标收尾：`docs/stage.md` §6 从“目前还没有做”改为“目标项收尾与后续增强”，所有目标项（状态栏 / 工具栏 dock-resize、面板节点化、列表视图与收纳 provider、多画布 / 多舞台节点实例、Phase 5 壳与浮层清理）已完成；同时挂载多个实例、list 独立 stage surface、内部 mount 入口作为后续可选增强保留。最终基线 361 tests。
- Phase 5 壳清理第二批：markdown-view 阅读 / 编辑对话框改走 `screen.overlay`（编辑取消 / 保存 / 替换用 suppress 标记避免 onClose 误触发）；label / entry 创建 popover 与 toolbar 更多菜单改挂 `screen.host()` 并设置 pointer-events，不再直接 append body。源码里直接 append body 的仅剩 ghost / 测量元素与 screen 服务自己的兜底 host。361 tests。
- Phase 5 壳清理第一批：帮助、命令面板、搜索的浮层改走 `screen.overlay`（不再直接 append body；Esc / 遮罩点击 / 焦点由 screen 统一处理），测试断言 `screen.overlays` 打开 / 关闭。v2 shell 不再依赖固定 `#topbar`：从 `index.html` 删除该元素，legacy shell 自己创建顶栏，v2 顶栏只由 toolbar surface 提供。361 tests。
- 多画布 / 多舞台实例：workbench 支持多个 canvas 节点（各自 items / camera / dock / active 标记与独立 list 节点），新增 `canvases()` / `createCanvas()` / `setCanvas()`；stage 支持多个 stage 节点（各自 items / active 标记），新增 `stages()` / `createStage()` / `setStage()`。只有激活 canvas 的 surface 进入舞台，只有激活 stage 挂载到宿主；切换时 stage 清理 `applies` 不再成立的表面 item，并改为先卸载旧表面再挂新表面，避免同一服务换宿主时旧 destroy 收走新 DOM。361 tests。
- 工作台列表视图节点化 / 收纳归 organize：canvas 数据不再有 `view` 字段；workbench 新增独立 `list` 视图节点（`{ kind:'list', source, active }`，旧 `view:'list'` 迁移为 active），`view()/setView()` 读写该节点。收纳状态改存 organize 自己的 `organize-stow` 节点（`{ kind:'stow', items }`）；workbench 新增 `WorkbenchStowProvider`（stowed / action / drop / release），画布、列表、停靠栏按 provider 过滤节点与给动作，`CanvasItem.hidden` 与工作台 `setStowed/unstowAll` 移除。organize 停用后 stow 节点保留、节点全部重新可见；重装按 stow 节点恢复。列表行 a11y role 由 button 改为 article，消除操作按钮嵌套交互。358 tests。
- 宏面板 / 宏编辑器节点化：`macro-panel`（order 78，box 620×640）与 `macro-editor-panel`（order 80，box 720×700，数据含 `macroId`）改为 stage surface，owner `macro` 下按 kind 与宏 / 命令节点分流；关闭保留节点 / DOM，重开复用（编辑器打开新宏时复用同一节点并重建步骤面板）；插件停用显示占位、重装按 macroId 恢复主面板与编辑器。顺带把宏卡片 a11y role 从 button 改为 article，消除 workbench 连接端口嵌套交互与 label-content-name-mismatch。357 tests。
- PDF 文献库 / 阅读器面板节点化：`pdf-library-panel`（order 74，box 760×680）与 `pdf-viewer-panel`（order 76，box 1040×760，数据含 `pdfId`）改为 stage surface；文献库关闭保留节点 / DOM、重开同 DOM；阅读器按 `pdfId` 在刷新 / 重装后重新读取文件并重建 iframe；打开文献时库面板隐藏、阅读器显示；无 stage 时回退浮层。顺带把 PDF 卡片 a11y role 从 button 改为 article，消除 workbench 连接端口嵌套交互与 label-content-name-mismatch。356 tests。
- 导出预览面板节点化：`export-panel`（owner `export-pdf`，protocol `export-panel`，order 72，默认 box x260/y64/920×760）改为 stage surface，节点数据 `{ kind, open, noteId }`；关闭隐藏保留节点 / DOM，重开复用外层面板 DOM，换笔记只替换内部内容；插件停用显示占位，重装按 `noteId` 重新加载笔记并重建预览；打印 iframe 在 surface 模式下挂到舞台容器。无 stage 时回退原浮层。355 tests。
- AI / MCP 面板节点化：`ai-panel`（owner `ai`，protocol `ai-panel`，order 68，默认 box x960/y64/480×760 避开顶栏）与 `ai-mcp-panel`（protocol `ai-mcp`，order 70，box 620×600）改为 stage surface；关闭隐藏保留节点 / DOM，重开同 DOM；AI 对话历史在同会话保留；插件停用显示未解释占位、重装恢复；无 stage `mount` 时回退 screen 浮层（stage 新增 `isMounted`）。354 tests。
- 仓库面板节点化：`apps/dev` 的 `registerVaultUi` 在 v2 下改为 `surface` 节点 `vaults-panel`（`{ kind, open }`），首次打开创建、关闭隐藏并保留节点 / DOM；默认 box 可拖 / 缩放 / 四边停靠，placement 与 open 状态写入节点并随刷新恢复；`?legacy` 无 stage 服务时仍走 screen 浮层。353 tests。
- 面板节点化（设置 / 待办 / 日程）：三者在 v2 改为 surface 节点（`settings-panel` / `todos-panel` / `schedule-panel`，`{ kind, open }`），首次打开创建、关闭只隐藏并保留节点与 DOM；默认 box 落位可拖 / 缩放 / 四边停靠，placement 与开关状态写入 nodes.json，重启恢复；可选插件停用时舞台显示未解释占位，重装后按 open 状态恢复。旧 `?legacy` 保持 screen 浮层。352 tests。
- 状态栏 / 工具栏表面：状态栏迁入 stage（`statusbar-main` 默认 dock bottom 30 / order 30，可拖 / 缩放 / 四边停靠，`status.visible` 走 `stage.setSurfaceHidden`，隐藏不卸载节点）；工具栏 surface 支持四边 dock / resize，box 横向缩放后写 `item.fitWidth=false` 固定宽度并持久化；从 anchor 直接停靠会保存拖动前视觉盒的 `restore`，收回不会变成满屏高度。stage 最小尺寸下限 40 → 24，与 30 高状态栏数据一致。348 tests。
- 公式：块级公式支持单行 `$$...$$`，不再被内联规则拆成 `$ + 公式 + $`；v2 编辑器补上 KaTeX 样式。344 tests。
- 停靠栏 / 连线：停靠栏被拖窄后，被裁掉的 chip 不再画出栏外的悬空连线；部分可见的 chip 端点贴可见边缘，滚动会触发重画；拉高后 chip 换行铺开，超出高度时滚动，不再只在垂直中间留一条。342 tests。
- 表面交互：stage 统一拖拽 / 8 向缩放 / 边缘停靠 / dock preview / 视口 clamp；拖拽按 grab 偏移跟随；停靠保留 `restore` 浮动大小，停靠表面提供舞台级 `↗` 收回按钮。editor desk 几何真正交给 stage，760 宽 demo 出屏修复。
- 工具栏：成员列表用户可编辑（`commands` + `known`），命令拖出到画布是移动且不会自动加回；任意 shortcut 节点可拖入工具栏，含 topbar shortcut 渲染与可拖 grip；stage 负责跨表面 drop。
- 停靠栏：改为 workbench **画布世界容器**；`CanvasData.dock` 持久化 `panel / window` 模式与 x/y/w/h（默认 `panel`，随面板相机移动）；可拖 bar 背景移动、拖右下角缩放、pin 切换窗口固定；停靠节点仍是图节点，连接继续绘制；移除额外标题/计数，只保留旧 UI 的「把卡片拖到这里」；organize-v2 不再注册 stow surface。
- 工具栏 / 拖拽：工具栏按钮可在栏内拖动换位（插入指示 + 持久化顺序）；box 模式 `fitWidth` + ResizeObserver，宽度随成员增减并写回 placement；toolbar → dock 会被正确收纳（不再落在停靠栏背后）；dock chip / 工具栏快捷项拖回画布时保留 command / card role。
- 拖拽自查：工具栏 / workbench 卡片 / 舞台表面 / 停靠栏 / dock chip / editor tab 全部改为越过阈值后 pointer capture，并处理 `buttons=0`、`lostpointercapture`、窗口失焦、pointercancel、pointerId 过滤；拖拽期间延后刷新；pointercancel 回滚；避免松手后继续拖动、ghost / 指示器残留和 click 丢失。327 tests。
- 停靠栏 / 工具栏 / 表面交互的真实 Chromium 1440 / 760 验收与 axe AA 0 violations；327 tests。
- Flowing UI 第一层地基：新增 `@skein/plugin-stage`（`stage-main` 节点 / 引用 / 放置 / 层序 / 占位）；协议 role 新增 `mount` 生命周期与 `surface` 元数据；workbench、editor desk、toolbar 改由 stage 的 `surface` role 挂载，v2 应用壳只挂 stage 与 screen。
- 13 个 v2 扩展插件默认关闭：`BundleEntry.defaultEnabled`；`bundle-v2` 变为 16 required / 13 optional，设置里仍可热开启。
- 新增 `nodes/changed` 事件；`workbench.reconcileNodes()` 用持久化 `seen` 解决启动重灌未放置 note 的问题。
- 耦合回归：`note` 不再反向注入 `editor`（打开 / 关闭走 `text.open` / `text.close`）；`note.delete` 不再硬编码清理 block / relation，改由各自监听节点删除。新增依赖图回归测试。327 tests。
- 无障碍：修复编辑器 tablist 的 `aria-required-children`；真实 Chromium（Playwright）1440/760 与 axe AA 0 violations。
- 插件边界回正：`bundle-v2` 改为 15 required / 13 optional；命令面板、帮助、标签、入口、搜索、视图与整理、状态栏、导出 PDF 全部非核心。Cordis boot 增加 fiber ACTIVE 验收；标签 / 入口创建 UI 从 dev 壳移回插件并用 `ctx.inject` 作为可选伴侣；`plugin.<id>` 设置现在立即热插拔 13 个可选插件（协议 / 命令 / 设置 / 浮层 / surface 全清理）。收纳槽 pill / 拖入目标从 workbench 移入 organize-v2 的 `WorkbenchSurface`；workbench 仍保留通用的 hidden 标记与列表隐藏项操作。311 tests。
- 默认入口切到 v2（旧 UI `?legacy`）；v2 恢复开场与开发者 HUD；note / topbar a11y 修复，axe 1440/760 深浅 0 violations。
- 顶栏分组 / 溢出：常用命令常驻，AI / 待办 / 日程 / 文献 / 导出 / 宏进「更多」菜单；窄屏图标化。
- v2 帮助 / 重载：新增 plugin-help-v2（快捷键 / 手势 / 当前命令 / 运行 / 重新加载）；状态栏显隐补即时 toast。300 tests。
- 窄屏顶栏：≤1000px 按钮图标化、≤760px 左对齐，修复 760 宽列表视图下「视图」按钮在视口外无法切回。
- v2 命令面板 / 拖顶栏：新增命令面板插件；顶栏命令可拖入画布成为 command 节点；workbench placeAtScreen。297 tests。
- v2 搜索 / 标签细节：搜索补齐分组 / 高亮 / 键盘 / 清空 / 计数 / 图标；标签支持内联改名与删除并清理引用。294 tests。
- v2 外观插件：v2 复用 plugin-appearance（主题 / 界面字体 / 正文字体 / 正文大小），移除 v2-main 自建主题分区；阅读视图消费 text font / size。292 tests。
- v2 desk / 浮窗 / 停靠协议角色：editor 协议暴露 panel / desk / float / overlay / dock / view roles；291 tests。
- v2 命令 / 状态项子节点：顶栏命令落成 toolbar-command-* 节点，状态贡献落成 status-* 节点；toolbar / statusbar 节点存列表，命令与状态变化同步节点。290 tests。
- v2 顶栏 / 状态栏节点：新增 toolbar-v2（toolbar-main 节点 + topbar 协议 role、标签/入口改命令贡献）；status-v2 增加 statusbar-main 节点 + statusbar/protocol role，显隐与节点数据联动。290 tests。
- v2 多仓库 / 演示 vault：v2 接入仓库面板与切换；演示 vault 生成 v2 nodes.json（note / relation / workbench / editor，note 直连 links），`?v2&vault=calculus` 可看完整概念图与默认编辑器。289 tests。
- v2 重命名 / 嵌入：note 服务新增 rename / embedHtml；编辑器路径内联重命名与 `text.rename`；note / heading / block / 图片嵌入进入编辑预览与 PDF 导出。288 tests。
- v2 导出 PDF：新增 `@skein/plugin-export-pdf-v2`，活跃笔记解析、打印预览、图片内联、A4 / Letter、顶栏命令与设置分区。284 tests。
- v2 国际化：v2 bundle 接入 `plugin-i18n`，补 v2 词典 / 动态规则 / 内容选择器；修复 legacy 多视图测试自动保存后的 tab 竞态。282 tests。
- v2 状态栏：新增 `@skein/plugin-status-v2`，复用待办 / 日程状态贡献，底部状态栏 + 设置显示开关。281 tests。
- v2 删除笔记 / 双击空白新建：卡片 hover ✕ 与 `text.delete` 带确认，清理文件 / 历史 / 草稿 / note 节点 / block / relation 引用并关闭编辑器视图；画布空白双击创建并放置未命名笔记。279 tests。
- v2 视图 / 列表 / 收纳 / 整理：workbench 支持 view + hidden；列表用 row role 投影，收纳槽可拖入，新增 `@skein/plugin-organize-v2` 顶栏「视图」面板和 organize 命令；整理按 measure 书架排布并保留一次撤销。276 tests。
- v2 Blocks 抽屉 / 块节点：编辑器底部 Blocks 栏列出块，点行定位、点放置生成 block 节点；新增 `@skein/plugin-block`，协议支持 block 卡片 / 行 / 快捷项，引用 note + 定位器并可跟随内容漂移。272 tests。
- v2 笔记形态：note 节点支持 card / compact / node / sticky / folder / preview / cover；card role 按形态 measure / 渲染；卡片 hover 形态按钮循环切换，形态只写节点数据。269 tests。
- v2 画布连线：新增 `@skein/plugin-relation`，关系节点 owner `relation`，协议声明 `connections`；workbench 绘 SVG 有向边、拖节点实时更新；节点右侧端口点选两端创建连接；新增 relation pill / tag / card 形态与双击编辑。workbench 清理失效 item。268 tests。
- v2 宏：新增 `@skein/plugin-macro-v2`；命令节点 / 宏节点 owner `macro`，协议 card / shortcut；步骤运行、命令节点克隆 / 放置、宏模板与从模板创建；复用旧宏面板 / 编辑器，旧 `MacroService` 增加 `getMacro`。266 tests。
- v2 PDF 文献：新增 `@skein/plugin-pdf-v2`；旧 PDF 服务抽成 `PdfServiceImpl + PdfHost`，v2 host 把 PDF 节点 / 文献笔记接入 v2 nodes、note 与 workbench，复用库面板 / 阅读器；PDF 协议支持 card / row / shortcut；263 tests。
- v2 desk 内拆分窗格：`text.split-pane` /「拆分窗格」；一个 desk 多个 tab pane，tab 可跨 pane 拖动；旧版 desk 节点自动迁成 pane 数据。
- v2 复制视图：同一篇笔记可开多个视图，共享同一个 `EditSession`（buffer / undo / dirty / 保存）；按钮 / `text.duplicate`，view 节点持久化。
- v2 Flowing UI 第一段：多 desk、可拖动 / 缩放的写作面板、左 / 右 / 下边缘停靠与内侧手柄调宽高、同边合并 tab、停靠收回浮窗、tab 拖到另一个 desk 或拖出成新浮窗、`text.split` / 「新建分栏」。
- desk 与 editor view 作为 v2 节点保存到 `.skein/nodes.json`（owner `editor`）；刷新后恢复 desk / tab / 停靠状态。
- 更新 [UI 对齐进度](docs/ui-parity.md) 与 README / STATE；261 tests。

- 主 app 默认恢复完整旧 UI（`bundle-default` + Flowing UI 外壳）；v2 留在 `?v2` 预览。默认与 v2 各自加载 CSS，不再让 v2 的简化壳替代旧体验。
- 新增 [UI 对齐进度](docs/ui-parity.md)：旧 UI ↔ v2 的逐项检查表、v2 相对旧 UI 的设计目标（「好的软件，没有边界」）和切默认验收条件。
- v2 编辑器：复用旧 `EditSession` / Live Preview，支持 Live Preview、编辑 / 分栏 / 预览、文件历史、崩溃草稿、Undo / Redo、自动保存、附件粘贴、任务写回、callout 折叠与图片灯箱；新增 `@skein/plugin-editor-v2`。
- v2 基础设施：新增 `@skein/plugin-commands-v2`（无旧 UI 依赖的命令与顶栏贡献）和 `@skein/plugin-screen-v2`（唯一浮层栈 / toast）。
- v2 接入：settings / meta / TODO / 日程 / AI 迁入 v2 bundle；AI 增加 v2 笔记本工具（list / read / create / search）；note 服务增加条件写、历史快照、草稿、附件与链接解析。
- v2 设置：增加外观（主题随系统 / 深 / 浅）与插件开关分区；主题值存 app-data。
- 修复：v2 双击卡片时并发 `open` 生成两个编辑器视图；v2 note 扫描会误把 `history/` 里的 Markdown 当笔记。

## Unreleased — 2026-12-18

- 关系节点直接插入并进入内联编辑，默认「关系」自动选中；双击可再改，支持 pill / tag / card 三种形态。
- Markdown 围栏代码块有语言标签、复制按钮和 highlight.js 按需高亮。
- 新插件：`@skein/plugin-ai`（API Key / Tool Use / MCP）、`@skein/plugin-status`（Flowing UI 状态栏）、`@skein/plugin-todos`、`@skein/plugin-schedule`、`@skein/plugin-pdf`、`@skein/plugin-export-pdf`、`@skein/plugin-macro`。
- 新插件：`@skein/plugin-entry`。顶栏「入口」把外部软件的 URL / Deep Link 做成可拖动、可连线的 `entry` 节点，支持自定义名称 / 图标 / 说明和任意自定义协议；入口类型可由其它插件通过 `ctx.entries` 注册。
- Tauri 端新增 `open_external` 宿主命令打开系统默认应用。
- 节点协议内核脚手架：`NodeRecord`（`id / owner / data`，不存 type/protocol）进入 core types；新增必需核心插件 `@skein/plugin-protocols`，提供 owner 路由、协议注册、role 支持声明与 `interpret` 解析；新增按 owner 绑定节点、只能由 owner 改删的节点 store，节点记录持久化到 `.skein/nodes.json`；旧节点数据与兼容层已决定丢弃。7 个协议核心测试。
- 协议驱动 v2：新增 `@skein/plugin-workbench`（canvas 是普通节点、只存节点引用和位置；视图按 role 向 owner 协议请求呈现）和 `@skein/plugin-label`（label 协议声明 card / row / shortcut role）；主 dev app 已切到 v2 bundle，可创建、拖动并渲染标签节点。旧 UI / 节点模型不再进入主 app，功能逐步迁回。
- 协议驱动 v2 继续落地：
  - 入口 protocol（provider API、URL/Deep Link、安全协议拦截、card/row/shortcut、点击 activate 打开）。
  - label 可选 Markdown 说明（外部 md 引用，点击 ◈ 打开共享阅读层）；共享 Markdown 阅读层按需加载 markdown-it。
  - note 协议扫描 vault `.md`，workbench 显示卡片、打开全文、基础原始 Markdown 编辑保存；主 app 自动放置 note。
  - workbench 支持拖背景平移、滚轮以指针为中心缩放，相机存 view node data。
  - v2 搜索插件：Ctrl/⌘K 命令面板按标题/路径/正文查 note；结果行复用 note row role。
- v2 界面按旧 UI 视觉语言重做：恢复完整深/浅主题 token；左上品牌 + 右上悬浮顶栏；标签/入口新建改为弹出式表单；note 卡片异步显示 H1 标题、三行摘要和路径；入口按 tone 着色并修好 hover；画布恢复细腻背景。
- 48 个测试文件 / 249 用例；typecheck、tsc -b、Vite build 通过；v2 首屏 JS 约 109 KB + CSS 9 KB（gzip 合计约 36 KB），markdown-it 为异步 chunk。

## v0.0.1-alpha — 2026-12-13

首个公开 alpha。Skein 是一个本地优先的概念地图笔记本：Markdown 是内容，`workspace.json` 是布局，界面本身也是可编辑的节点树。

### 包含

- **本地 vault**：纯 Markdown 笔记、内容寻址附件、文件历史与崩溃草稿；布局与内容分离，vault 目录可整体拷走。
- **概念地图**：画布卡片、七种笔记形态、概念连接短语节点、有向边、缩放与平移。
- **编辑器**：screen 层 desk / 浮窗 / 分栏，共享 `EditSession`（同一笔记多视图共享 buffer、undo、dirty），Live Preview，按需加载 CodeMirror 与 KaTeX。
- **Markdown**：GFM 表格 / 任务 / 删除线、脚注、KaTeX、Mermaid、callout、图片与笔记 / 标题 / 块嵌入。
- **界面**：`@skein/plugin-appearance` 主题与字体、`@skein/plugin-i18n` 中英文、`@skein/plugin-search` 搜索、`@skein/plugin-settings` 设置。
- **安装包**：Linux x64 `deb` 与 Windows x64 NSIS；构建步骤见 [发布与安装包](docs/release.md)。
- **演示 vault**：`vaults/calculus/`，28 篇笔记、10 个连接短语、37 条边，覆盖极限、导数、积分、级数、多元与微分方程。
- **浏览器演示**：`pnpm dev` 后打开 `/?vault=calculus&no-intro` 直接载入演示 vault。
- **测试**：183 个 Vitest 测试；Rust host 另有 `cargo test`。
- **修复**：拖动概念卡片或连接短语时，连线实时跟随，不再等松手后才更新。

### 已知限制

- 同步、账户、协作、移动端尚未实现。
- 演示地图按 1440 × 900 设计，小窗口需要缩放或平移。
- Windows 安装包链路已配置，仍建议在原生 Windows 实机上完整跑一遍 NSIS 打包。
