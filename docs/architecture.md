# Skein 架构（2026-12-18）

> 2026-12-19：v2 默认入口的舞台 / surface 层已落地，见 [舞台与表面](stage.md)；本文以下仍主要是迁移前 / legacy 的结构地图。

> 目标节点模型（Node / owner / protocol / role）和重写计划见 [节点、插件与阐释协议](node-protocol.md)；协议驱动的新 UI 方案见 [协议驱动的 UI / workspace](protocol-ui.md)。本文件描述的是迁移前的代码结构。

> 这不是设计公理，是当前代码的地图：包边界、依赖方向、数据流、以及还没还的债。
> 公理与机制仍以 [design.md](design.md) 为准；这里只回答“今天代码长什么样、下一步往哪拆”。

## 1. 包与职责

```
@skein/protocol                 types-only：Storage / Meta / UI / Workspace / Screen / Commands / Settings
@skein/plugin-protocols         节点归属、owner 协议路由、role 支持声明与节点 store（新的节点内核）
@skein/core-capability-contract types-only：Index 能力契约
@skein/host                     Tauri app + bootstrap + Fs/Store 原语
@skein/plugin-storage-fs        storage provider
@skein/plugin-meta-sqlite       meta + index provider
@skein/plugin-ui                world UI Tree / 布局 / 角色 / 相机 / ScreenService
@skein/plugin-workspace         WorkspaceDoc 加载 / 保存 / 迁移 / 双根
@skein/plugin-text              notes 能力：md、ids、index、assets、history、drafts、note/block 卡片
@skein/plugin-editor            editor 视图、desk/浮窗 surface、ViewPool、Live Preview
@skein/plugin-organize          画布 / 列表视图、收纳槽命令、显式整理与一次撤销
@skein/plugin-status            状态栏：screen 树里的 statusbar / status 节点与贡献注册
@skein/plugin-todos             待办数据、面板与状态项
@skein/plugin-schedule          日程数据、面板与状态项
@skein/plugin-ai                API Key、Tool Use 循环、MCP 客户端与对话面板
@skein/plugin-pdf               PDF 文件 / 元数据、文献库、阅读器与 PDF 卡片
@skein/plugin-export-pdf        当前笔记的打印预览与 PDF 导出
@skein/plugin-macro             功能节点克隆、宏步骤 / 模板与模板化新建
@skein/plugin-entry             外部软件入口、URL / Deep Link 与入口 provider
@skein/plugin-commands          命令注册表
@skein/plugin-stage             舞台节点与 surface role 宿主（v2）
@skein/plugin-settings          设置分区 / app-data / 面板
@skein/plugin-search            搜索插件
@skein/bundle-default           组装顺序
```

依赖方向（只允许向下）：

```
bundle ─▶ editor ─▶ text ─▶ protocol / core-capability-contract
   │        │        └─▶ storage / meta / ui / workspace / commands
   │        └─▶ ui / screen / workspace / commands / settings / meta
   ├─▶ status ─▶ workspace / ui / meta / settings / commands
   ├─▶ todos / schedule ─▶ storage / commands / screen (status 可选)
   ├─▶ pdf ─▶ storage / ui / workspace / notes (status 可选)
   ├─▶ export-pdf ─▶ notes / storage / screen / meta / workspace / settings
   ├─▶ macro ─▶ storage / commands / notes / workspace / ui / screen
   ├─▶ protocols ─▶ protocol（types only）
   ├─▶ entry ─▶ ui / workspace / commands / screen + 可选插件注入
   └─▶ search / settings / workspace / ui / ...
```

`text` 不 import `editor`；`editor` 只通过 `NoteHost` 契约与 `ctx.notes` 拿内容。`editor` 不 import `storage`，读盘走 `NoteHost.readNote()`。

## 2. 三类状态

| 状态 | 例子 | 放哪 | 谁写 |
|---|---|---|---|
| 内容 Data | `notes/*.md`、`assets/`、`history/` | vault | text |
| 布局 Data | `workspace.json`：world 树、screen 树、desk/editor/浮窗 placement、tab 顺序 | vault | workspace |
| 设备状态 Metadata | 相机、world 视图（画布 / 列表）、光标、active desk/tab、callout 折叠 | app-data meta | ui / editor / text |

`WorkspaceDoc` 有两个根：

- `root`：world 树，画布；placement 是自由坐标。
- `screenRoot`：screen 树，viewport 相对；desk 与浮窗都是它的子节点。

两棵树由 `validate` 保证不重叠、无环、单父。

## 3. 内容面 vs 视图面

- **内容节点**：`type: 'note'` 卡片、`type: 'block'` 块卡片。`ref` 指向 md / block locator；一个 note 一个内容节点。
- **视图节点**：`type: 'editor'`，`ref: { type: 'note', id }`。它是“看这篇笔记的一个视图”，不是笔记本身。
- **容器节点**：`type: 'desk'`。children 是 editor；tab 顺序就是 children 顺序。

一个 note 卡片可以同时在画布上，并有一个 editor 视图；关闭 tab 只删 editor 节点，note 卡片不动。

`editor` 可以有两种父：

```
screenRoot
├─ desk-main          ← desk 容器
│   ├─ editor-A       ← tab
│   └─ editor-B
└─ editor-C           ← 浮窗（直接挂 screenRoot，placement 自由）
```

## 4. ViewPool：视图身份不跟容器走

`ViewPool` 用 **editor 节点 id** 缓存 `EditorView`：

- 打开 tab、拆成浮窗、拖回 desk，都只是把同一个 DOM 元素换父容器；
- undo 栈、光标、未保存 buffer 不重建；
- 关闭 tab / 浮窗才 `pool.dispose(id)`；
- 视图标题、dirty dot 从 pool 读，不复制状态。

`DeskSurface` 只负责 tab 条与挂载；`FloatSurface` 只负责浮窗位置 / 缩放 / 拖拽；`ViewHost` 负责 sync doc → surfaces → pool。

## 5. 自由度今天到哪

已经可以：

- desk 内多 tab、关闭 / 切换、保存 / 历史 / 查找 / 撤销；
- 同一 note 多个 editor：共享 `EditSession`（EditorState / dirty / undo / 保存 / 草稿）；
- 头部 `⎘` 复制视图；`▥` 在 desk 内拆 split-pane；`⧉` 分离 / 收回浮窗；
- 拖 tab 到另一个 desk / pane，或拖到空白生成浮窗；同 desk / pane 内可重排；
- 浮窗自由拖动、缩放，placement 进 `workspace.json`；
- 任意插件通过 `ctx.views.register` 注册视图类型，desk / pane / 浮窗只认 `ViewHandle`；
- note 卡片永远留在画布，不被“打开”搬走。

还不能：

- screen 树已经投影成 UI role 树（`screen` / `panel` / `split` / `stack` / `view`），并由 `ScreenRenderer` 按 node id 增量 reconcile；`UiService.mountScreen` 是唯一挂载入口，ViewHost 通过它挂 desk / 浮窗。desk 内部（split / pane / tab）是 opaque island，role 已投影，DOM 仍由 PaneSurface / SplitSurface 管理；
- topbar / HUD 仍是 dev 壳的固定 DOM，不在 screen 树里；
- 浮窗里的通用视图没有独立 session 概念（只有 editor 有 EditSession）。

## 6. 为什么 screen 还没进 UI Tree

`plugin-ui` 的 world 渲染是 `applyDoc → project → 整棵重建 DOM`。这对卡片可以（culling + cheap DOM），对 CodeMirror 不行：每次整树重建都会销毁 undo / 光标 / IME。

所以 screen 层暂时是独立的 `ViewHost`：doc 是真相，surface 做增量 reconcile，pool 保证视图身份。代价是 screen 不是通用 role 树，desk/editor 不能像 note 卡片那样随便换角色。

目标态（未做）：

```
UI.applyDoc(doc)
 ├─ project(worldRoot)  → world DOM（现状）
 └─ project(screenRoot) → screen DOM（增量 reconcile）
      desk role: stack（tabs）
      split role: flex
      editor role: pane
```

关键前置是 **增量 DOM reconcile**（按 node id 复用 element，不整棵 replace），否则 screen role 一接进来就会丢编辑器状态。这是下一步最值得投的基础设施。

## 7. 已知债

1. **ViewHost 仍保留命令 / pool / active 协调**（DOM 已归 ScreenRenderer；命名可以下一步再收）：`screen` / `panel` 已由 `ScreenRenderer` 增量渲染；`split` / `pane` / tab 虽然也已投影成 role，DOM 仍由 `PaneSurface` / `SplitSurface` 管理。下一步把 desk 内部也交给 role renderer，删掉 surface。
2. **topbar / HUD**：v2 的 topbar 已归 `stage`；HUD 仍是 `apps/dev` 的固定 DOM。状态栏 / 面板尚未表面节点化。
3. **`screenRoot` 是 WorkspaceDoc 的特例字段**；更彻底的做法是 `roots: { world, screen }` 或两个 doc。screen 树现在可被插件按 `node.type` 通过 `ctx.ui.registerScreenType` 接管（statusbar 用到了），但 dock/split/pane 仍由 ScreenRenderer 统一处理，类型接管不是第二套渲染器。
4. **测试位置**：editor 的 DOM 测试还在 `plugin-text/test`，应迁到 `plugin-editor/test`。
5. **Mermaid / KaTeX 体积**：首屏不背，但首次公式 / 图仍要拉大 chunk；Mermaid 已做“滚到附近才下载”。
6. **浮窗通用视图**：`ViewHandle` 没有 session / dirty 契约；非 editor 浮窗不参与自动保存。

## 8. 迁移顺序

**P0（已做）**
- text / editor 拆包；`ctx.notes` 契约；`readNote` 隔离 storage。
- ViewPool + DeskSurface + FloatSurface + ViewHost。
- 分离 / 收回、跨 desk 拖 tab、窄屏堆叠。
- 共享 `EditSession`、同 note 多视图、同 desk tab 重排。
- desk 内 split / pane；`ctx.views.register` 通用视图。

**P1（下一步）**
- UI 增量 reconcile；screenRoot 进 UI Tree，desk/split/pane/editor 拿到 role。
- 把 editor / screen 测试迁到 `plugin-editor/test`。

**P2**
- topbar / HUD 变成 screen 树节点。
- `screenRoot` 从特例字段变成 `roots`。
- 通用视图的 session / dirty 契约（非 editor 视图也能保存）。

## 9. 判据

每次改动先问三句：

1. 改的是内容、布局还是设备状态？放错层就会在同步 / 冲突 / 迁移时还债。
2. 这个视图的身份是节点 id 还是 note id？视图可以多，内容只能一个。
3. 换容器时会不会重建 DOM？会重建就会丢 undo / 光标，必须先过 ViewPool。
