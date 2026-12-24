# 收纳、排布与视图

> 当前模型：画布 / 列表是节点图里的视图节点；收纳状态归 organize；视图切换与整理不写笔记正文。

## 1. 设计原则

- **视图非破坏**：切换画布 / 列表只换呈现，不改内容节点、路径、形态或正文。
- **收纳归插件**：停靠栏属于 workbench 核心；可收起的收纳槽属于 `@skein/plugin-organize`。
- **整理由用户发起**：不自动重排；整理前记住位置，提供一次撤销。
- **角色由上下文派生**：同一内容节点在画布是 card，在列表是 row，在工具栏 / 停靠栏是 shortcut；节点数据不存 role。

## 2. 数据模型

### 2.1 视图节点

workbench 拥有 `canvas` 与 `list` 节点：

```json
{
  "id": "canvas-1",
  "owner": "workbench",
  "data": {
    "kind": "canvas",
    "items": [{ "node": "note-1", "x": 120, "y": 80 }],
    "camera": { "x": 0, "y": 0, "zoom": 1 },
    "dock": { "mode": "panel", "x": 24, "y": 24, "w": 760, "h": 56 },
    "docked": [],
    "active": true
  }
}
```

- `list` 节点存 `{ kind: "list", source: canvasId, active? }`，视图切换只读写它。
- 画布 / 列表的切换状态存在 list 节点，旧 `canvas.view` 在启动时迁移。
- 多个 canvas 节点各自持有 items / camera / dock / active；同一时间只渲染 active canvas。

### 2.2 停靠栏与收纳槽

- **停靠栏**：`CanvasData.dock` 与 `docked`，属于 workbench 核心，不依赖 organize。停靠项仍是 `canvas.items` 中的节点，连接继续绘制。
- **收纳槽**：organize 维护 `organize-stow` 节点（owner `organize`，`{ kind: "stow", items }`），决定画布隐藏、列表「收纳槽」分组与行内收纳动作。
- 停靠栏默认 `{ mode: "panel", x: 24, y: 24, w: 760, h: 56 }`，随画布相机移动；`window` 模式固定在窗口位置。可拖 bar 背景、缩放手柄、切换 pin。

### 2.3 角色

| 位置 | 角色 |
| --- | --- |
| 画布卡片 | note / block / relation 的 `card` |
| 列表 | note / block / relation 的 `row` |
| 工具栏、停靠栏 | 各协议的 `shortcut` |

新增的 `row` 只是角色，不是新的节点形态；`data.form` 仍只决定画布呈现。

## 3. 交互

- **顶栏「视图」**：切换画布 / 列表；打开整理面板；整理后显示一次撤销。
- **列表**：单列纵向滚动；笔记、block、连接短语各自的 row 内容；收纳槽中的节点单独分组。
- **停靠栏**：拖卡片 / chip 进入或拖出；点击打开；拖到工具栏保持原 role；停靠栏内容过多时滚动或换行。
- **收纳槽**：可收起；拖入 / 取出只改 `organize-stow` 节点与画布 items，不改内容节点；插件卸载后 provider 清空、节点恢复显示，重装按节点恢复。
- **整理画布**：按当前阅读顺序做书架式换行，只移动参与整理的节点；快照只保留一层，用于命令 `organize.undo`。

## 4. 命令

| 命令 | 作用 |
| --- | --- |
| `organize.open` | 打开视图 / 整理面板（顶栏贡献） |
| `organize.view` | 切换画布 / 列表 |
| `organize.arrange` | 整理当前画布 |
| `organize.undo` | 撤销上次整理 |
| `organize.stow` / `organize.unstow` | 收纳 / 取出节点 |

## 5. 明确不做

- 不默认自动布局；不做智能重排开关。
- 不做画布分组章节、自由 draw 或看板。
- 不把收纳状态写进 md。
- 列表目前一次性渲染全部行；10k 级列表虚拟化后置。
