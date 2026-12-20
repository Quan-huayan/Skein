# 舞台与表面（stage / surface，2026-12-19）

> 范围：v2 默认 bundle。旧 UI 仍走 `?legacy` / `bundle-default`。
> 设计文档 §13 里的 `screenRoot` / dock 是旧 workspace 模型；v2 用 `stage-main` + `surface` role，不恢复 `screenRoot` / children。
> 这是 Flowing UI 改造的第一层地基：**屏幕组合本身是节点**，有状态表面通过协议 role 挂载。

## 1. 为什么

改造前，真正决定屏幕上有哪些界面的，是 `apps/dev` 的 DOM 和几段 `mount()`：

- `#stage` 直接挂 workbench；
- `#topbar` 直接挂 toolbar；
- 编辑器 desk 由 `DeskSurface` 直接 append 到 screen host；
- 顶栏 / 状态栏虽然有节点，但位置由 CSS 固定，节点不是它们的渲染来源。

因此，“节点”只是内容账本；有状态界面仍然各自另起 DOM。`stage` 把这一层收回来。

## 2. 数据模型

`@skein/plugin-stage` 拥有 `stage-main` 节点：

```json
{
  "id": "stage-main",
  "owner": "stage",
  "data": {
    "kind": "stage",
    "items": [
      { "node": "canvas-…", "placement": { "kind": "fill" }, "order": 10 },
      { "node": "desk-…", "placement": { "kind": "dock", "edge": "left", "size": 626 }, "order": 20, "restore": { "x": 740, "y": 122, "w": 626, "h": 686 } },
      { "node": "toolbar-main", "placement": { "kind": "anchor", "at": "top-right" }, "order": 100 }
    ]
  }
}
```

- `items` 是**引用**，不是 `children`；表面节点仍归各自的 owner 插件。
- `placement` 支持 `fill` / `anchor`（四角）/ `box`（用户移动后的 x/y/w/h）/ `dock`（top / right / bottom / left + size）。
- `order` 是默认层序，值大的在上；拖拽开始会把表面提到最前并写回。
- 停靠会保留 `restore`（停靠前的浮动大小）；拖离停靠边时恢复，不会变成一个贴满屏幕的巨型窗。
- 舞台按当前视口 clamp box / dock；这只影响显示，不改数据，缩回小窗口时桌面仍可见。
- 节点消失时（owner 删除了它）item 会被清掉；插件被停用但节点还在时，item 保留并显示“没有可用协议”的占位。
- `stage` 节点的种子来自当前**支持 `surface` role 的节点**：workbench（order 10）、editor desk（20）、toolbar（100）。
- workbench 的 canvas 数据另有 `dock: { mode, x, y, w, h }`；默认 `{ mode: 'panel', x: 24, y: 24, w: 760, h: 56 }`。这是停靠栏的几何 / 模式，不是另一个 stage surface。

## 3. surface role

新增的 role 契约在 `@skein/plugin-protocols`：

```ts
interface NodeProtocolRole {
  // 有状态表面：把 DOM 放进 context.element，返回生命周期句柄。
  mount?(node, context): {
    focus?()
    update?(node)
    destroy?()
    // 舞台是几何真相；表面可以用 place 把最终 placement 镜像到自己的数据。
    place?(placement: SurfacePlacement): void
    // 接收从别处拖来的节点（工具栏等）。
    drop?(input: { nodeId: NodeId; clientX?: number; clientY?: number }): boolean | void
  } | null
  // 仅 surface role 使用：默认落位、层序、能力声明、节点过滤。
  surface?: {
    order?: number
    placement?: SurfacePlacement | ((node) => SurfacePlacement)
    capabilities?: { move?; resize?; dock?; close?; copy?; drop?; minW?; minH?; fitWidth? }
    dragHandle?: string
    applies?(node): boolean
  }
  // 轻量预览继续用 render（card / row / shortcut），不混用。
  render?(node, context): void
}
```

要点：

- `surface` role 只挂“有状态界面”；卡片 / 列表行 / 快捷项继续用 `render`，不用背生命周期。
- 舞台只管理外层 wrapper 的几何、层级与生命周期；插件负责内部 DOM。
- 换容器 / 重新挂载时移动的是同一个 wrapper，不重建内部状态（例如编辑器 desk 的 `DeskSurface` 元素）。
- `placement` 可以是函数：editor 根据 desk 数据的 dock / rect 给出 box / dock 默认落位，舞台后续不再问插件。
- `dragHandle` 限定可拖区域：editor 从 `.v2-desk-tabbar` 空白处拖；toolbar 从 `.topbar` 的空隙或新增的 grip 拖。按钮、tab 等交互控件不会触发表面拖动。
- `applies` 用于一个协议里只有部分节点是表面的情况：toolbar 只接受 topbar 节点，editor 只接受 desk（不含 view）。
- 舞台先建好并连接 wrapper，再调用 `mount`，所以插件可以在挂载时检查 `isConnected`。

当前实现：

| 节点 | 插件 | 表面 | 默认 |
| --- | --- | --- | --- |
| workbench canvas | `workbench` | `WorkbenchService.mount(wrapper)` | fill / order 10；不参与拖动 |
| editor desk | `editor` | `DeskSurface.element`，stage hosted | box 或 dock / order 20；可拖 / 缩放 / 左·右·底停靠 |
| toolbar topbar | `toolbar` | 新建 `.topbar` 并 attach 到 `ToolbarService` | top-right / order 100；可拖，暂未 dock |

## 4. 应用壳现在做什么

`apps/dev/src/v2-main.ts` 不再调用 `workbench.mount()` / `toolbar.mount()` / `DeskSurface`。它只做：

1. `stage.mount(#stage)`：挂唯一舞台；
2. `screen.mount(#stage)`：挂瞬态浮层 / toast 的 screen host；
3. 只做首次接纳的 note 种子：`workbench.reconcileNodes(...)`；
4. 壳保留开场 / HUD 这类非工作内容（它们不是工作表面）。

`#topbar` 在 v2 启动时移除；`?legacy` 继续用自己的固定壳。

### 4.1 扩展插件默认关闭

`BundleEntry` 新增 `defaultEnabled`（缺省 true）。`bundle-v2` 的 13 个可选插件全部显式 `defaultEnabled: false`：

- 命令面板 / 帮助 / 标签 / 入口 / 搜索 / 视图与整理 / 状态栏 / 导出 PDF / 待办 / 日程 / AI / PDF / 宏。

没有持久化的 `plugin.<id>` 时按 bundle 默认值；设置里仍可逐个热开启。核心插件（含新增的 `stage`）为 16 个，始终开启。

> 这是 v2 默认 bundle 的行为；`?legacy` 使用的 `bundle-default` 不在此次默认关闭范围内。

### 4.2 表面拖动 / 缩放 / 停靠

- 拖动按 pointer 相对 stage root 的坐标 + grab offset 跟随，不再用盒子的起点做相对位移；视口变化时会 clamp。
- 缩放提供 box 的 8 个方向 handle；dock 提供内侧边 handle（拖宽 / 拖高）。
- 拖到允许的边（editor 为左 / 右 / 下，stage 内核支持 top）显示 dock preview，松手写 `{ kind: 'dock', edge, size }`。
- 拖动开始会 raise 表面（order 提到最前）；拖到画布外、插件消失等情况按普通 DOM 生命周期清理。
- 停靠表面显示舞台级 `↗` 收回按钮（键盘可达）；点击后恢复 `restore` 的浮动 box，拖离停靠边也走同一路径。
- 编辑器 `DeskSurface` 进入 hosted 模式后不再自己做拖动 / 缩放 / 停靠；舞台把最终 placement 通过 `place` 写回 desk 数据，数据只作镜像。
- 760 宽 demo 的 editor desk 现在被 clamp 到视口内（x=184），不再出屏。

### 4.3 工具栏成员

`toolbar-main.commands` 从“命令贡献的只读投影”改成**用户可编辑的成员列表**：

- 命令贡献负责 materialize command 节点；`known` 记录已接纳过的 command。用户把按钮拖出后，`sync` 不会自动把它加回。
- 从工具栏拖到画布是**移动**：`placeAtScreen` 成功后才从成员里移除；不会出现同一个按钮既在工具栏又在画布上。
- 任意支持 `shortcut` role 的节点（note / label / entry / block / relation …）都能拖入工具栏；命令节点保持 command button 渲染，其他节点用 shortcut role 渲染。
- 顶栏加了可拖 grip；工具栏表面可移动（当前只做 move，不做 dock / resize）。
- 按钮可在工具栏内部拖动换位：显示插入指示，松手后写入 `commands` 顺序并持久化；拖到画布 / 停靠栏仍走移动语义。
- 所有指针拖拽统一在越过阈值后 pointer capture；处理 `buttons=0`、`lostpointercapture`、窗口失焦、pointercancel 和 pointerId 过滤；拖拽期间延后刷新，避免重绘打断或松手后继续。
- 工具栏 box 模式声明 `fitWidth`：宽度由内容决定，stage 用 ResizeObserver 把内容宽度写回 placement；成员增减时不会留下固定长度。单行高度仍由内容决定。
- 跨表面拖放走 stage 的通用 drop 路由：workbench 拖出卡片 → `skein:node-drop` 事件 → stage 找到指针下的表面 → 调用该表面的 `drop` handle（工具栏接纳并 move）。

### 4.4 左上角停靠栏：画布世界容器

停靠栏不是另一个工具栏，也不是固定在窗口的 chrome 条。它是 workbench 的**画布世界容器**：

- 停靠项仍然是 `canvas.items` 里的节点；`hidden` 只表示它在停靠栏里显示。workbench 根据 chip 的实际屏幕 box 反算世界坐标，继续绘制这些节点的连接，所以停靠后边不会消失。
- 默认 `mode: 'panel'`：位置 / 尺寸在画布世界坐标里，跟画布相机一起平移 / 缩放。`mode: 'window'` 时固定在窗口的给定位置；两种模式的 `x / y / w / h` 存在 `CanvasData.dock`，刷新后恢复。
- 交互：拖 bar 背景移动、拖右下角 handle 调整大小；pin 按钮在 panel / window 之间切换，切换时换算坐标，保持当前的屏幕位置和大小。关闭所有可选插件时它仍在。
- 视觉按旧 UI：透明虚线框，空态只显示「把卡片拖到这里」，不额外加标题 / 计数；hover 或 pinned 时显示 pin，hover 时显示 resize 角。
- 卡片拖入后变成停靠 chip；chip 可点击打开、拖回画布或拖到工具栏；停靠栏 / 工具栏的 chip 拖出时保留节点原来的 role（command / card）。
- `organize-v2` 仍负责视图 / 整理面板和 `stow` / `unstow` 命令，但不再注册自己的 stow surface；列表视图里仍有停靠分组。

## 5. 同时修掉的耦合 / 生命周期问题

- `note` 不再 `ctx.inject(['editor'])`，也不再直接保存 `NoteEditorHandle`。打开 / 关闭视图改走通用命令 `text.open` / `text.close`；没有编辑器时仍回退 Markdown 阅读。
- `note.delete` 不再硬编码删除 owner 为 `block` / `relation` 的节点；删除 note 后，block / relation 各自监听 `nodes/changed` 删除自己的引用节点。删除方不需要认识引用方的数据结构。
- 新增 `nodes/changed` 事件（spawn / update / remove）；stage 和引用清理都基于它做增量响应。
- `workbench.reconcileNodes()` 取代“每次启动把所有未放置 note 重放一遍”。它会持久化 `seen`：已接纳但被用户移出的节点不会被重开时灌回；新笔记仍会被接纳一次。
- `NodeProtocolRole` / protocol 校验仍不要求插件声明具体表面类型；stage 只依赖通用的 `surface` role。

服务依赖图现在的硬 + 可选边没有环（见 `apps/dev/test/coupling.spec.ts`）；package.json 的 dependencies / peerDependencies 也没有环。`note` 对 `editor` 的反向依赖被删除。

## 6. 目前还没有做

- 工具栏 surface 只支持 move；还没有 dock / resize（当前 `capabilities.dock` 未声明）。box 宽度已由内容决定。
- 工作台列表仍是 canvas 节点的 `view` 字段；列表独立为视图节点是后续阶段。
- 设置 / TODO / 日程 / AI / PDF / 宏等仍是模态浮层；面板节点化是 Phase 3。
- 状态栏仍是可选插件自己的 screen host 挂载；这次没有把它纳入 surface。
- 多画布 / 多舞台实例；当前 stage 服务仍假设一个舞台、workbench 仍假设一个 canvas 节点。

## 7. 测试

- `packages/plugin-stage/test/stage.spec.ts`：舞台种子、surface 挂载、toolbar 真实渲染、editor desk 真实 DOM、hosted / 几何镜像、dock placement、不可解释占位、placement 重启恢复。
- `packages/plugin-protocols/test/protocols.spec.ts`：`nodes/changed` 事件。
- `apps/dev/test/coupling.spec.ts`：包依赖与服务 inject 图不构成环；`note` 不反向依赖 `editor`。
- `packages/plugin-editor-v2/test/editor.spec.ts`：note 通过 `text.open` 命令打开、`text.close` 关闭。
- `packages/plugin-toolbar-v2/test/toolbar-v2.spec.ts`：拖出命令不会被自动加回；任意 shortcut 节点加入工具栏并激活；按钮顺序可重排。
- `packages/plugin-workbench/test/workbench.spec.ts`：停靠栏 chips / 取出、默认 panel / 窗口模式与 placement、停靠后连接仍绘制。
- 全量 67 文件 / 327 用例通过（含 legacy）；另见 `docs/implementation.md`。
- 真实 Chromium（Playwright）1440×900 / 760×820 验证：v2 只有 stage 根；可选插件全部关闭；workbench、editor desk、toolbar 都在 stage 内；demo 37 条边；设置面板可打开；editor 拖 / 缩放 / 停靠 / 停靠边缩放 / 拖出恢复；command 拖出不复制；note 拖入拖出工具栏；工具栏 surface 拖动且 box 宽度随成员变化；工具栏按钮拖动换位、松手后不继续拖动；停靠栏随画布平移 / 缩放、可 pin 到窗口、可拖 / 可缩放；停靠后连接图仍保留；卡片拖入 / 拖出停靠栏；axe WCAG AA 0 violations。

相关：[设计](./design.md)、[节点与阐释协议](./node-protocol.md)、[协议驱动的 UI](./protocol-ui.md)、[UI 对齐进度](./ui-parity.md)、[Cordis 执行语义](./cordis.md)。
