# 协议驱动的 UI / workspace（v2，重写中）

> 2026-12-18 决定：旧节点数据、旧 Node/UI 模型和兼容层直接丢弃，不再保留旧 `workspace.json` 节点数据的读入。现有 UI / 插件按 [节点、插件与阐释协议](node-protocol.md) 重写。
>
> 当前进度（2026-12-19）：v2 已是默认入口，`stage-main` 节点与 `surface` role 落地，workbench / toolbar / editor desk 通过 surface 挂载，壳只挂 stage 与 screen；13 个可选扩展插件默认关闭。旧 UI 保留在 `?legacy`。逐项差距见 [UI 对齐进度](ui-parity.md) 与 [舞台与表面](stage.md)。

## 0. 结论

v2 UI 不再维护“按 node.type 查找 RoleAdapter”的树；它只做两件事：

1. 从节点数据里的引用知道要显示哪些节点；
2. 用视图上下文里的 role，向节点 owner 插件要该节点的呈现与交互。

没有 parent / children / canvas root / dock 角色表。视图（workbench、canvas、list、toolbar……）自己就是节点或协议，它们把要展示的节点作为数据引用，再按 role 请求节点协议。

## 1. 最小视图模型

一个 **view node** 是普通 NodeRecord：

```json
{
  "id": "canvas-1",
  "owner": "workbench",
  "data": {
    "items": [
      { "node": "label-1", "x": 120, "y": 80 },
      { "node": "entry-1", "x": 120, "y": 260 }
    ]
  }
}
```

- `items` 是 view 自己的数据，不是核心 children。
- 位置属于这个视图；同一个节点可以在多个视图中出现，位置互不影响。
- 视图不拥有节点。删卡片、移动卡片只更新 view 数据；节点作为独立记录留在 node store。
- 视图的协议决定怎么显示 items；canvas 视图请求 `card` role，list 视图请求 `row` role，toolbar 视图请求 `shortcut` role。

## 2. 视图协议与 role

- **Node protocol**（owner 插件提供）：声明这个节点在哪些 role 下能呈现，以及呈现/交互实现。
- **Role**：视图提出的上下文，例如 `card`、`row`、`shortcut`；不写进节点，也不由父节点派生。
- **View**：数据的引用集合 + 布局/动作；它向 `ctx.protocols.interpret(node, role)` 要角色。
- 协议没有声明该 role 时，视图不能硬套；显示未解释占位或该协议的 fallback（由协议定义）。
- `NodeProtocolRole` 的 render context 不再依赖旧 `UI` 服务；v2 UI 自己提供元素/role/节点上下文。旧的 `RoleAdapter`、`RoleName` 容器 accept 表和屏幕树是 legacy，拆旧过程中删除。

## 3. 首个工作台（workbench）

目标先只做能验证模型的最小工作台：

- 一个 `workbench` 核心插件（v2）：
  - 维护/读取一个 canvas view node；
  - 在 DOM 里按 `items` 的 x/y 渲染卡片，支持拖动后回写 view 数据；
  - 点击卡片向对应节点协议要 `activate`；
  - 找不到协议或 role 时显示占位。
- 节点渲染只经 `ctx.protocols.interpret`。
- 节点持久化仍用 `ctx.nodes`（`.skein/nodes.json`），视图数据也在 node store 中作为普通节点。
- v2 的 app shell 直接挂这个 workbench；旧 `plugin-ui` / `plugin-workspace` / 旧 role 树不参与。

第一轮 vertical slice：

1. workbench + canvas view node；
2. note 协议（读 vault Markdown 全文）与共享阅读层；
3. label 协议（无 md / 带说明引用）；
4. entry 协议（打开外部软件）；
5. 再按协议迁回 editor（Live Preview / 分栏）等。

## 4. 旧模型处置

- 不迁移、不读取旧 `workspace.json` 的 `type/label/ref/children/state/placement` 节点数据。
- 旧 UI、旧 type→role 解析、旧 canvas/screen/dock/desk 角色、旧 Node 类型在重写完成后删除。
- label 与 entry 原来是 `entry` 插件里的 type 节点；重写后改为节点 owner + 协议，节点本身不存 type / protocol。
- 兼容性不是目标；alpha 数据直接重置。

## 5. 测试

- v2 视图测试不依赖旧 UI：给 fake nodes + protocols，验证 role 调用、未支持 role 的占位、拖动只改 view 数据、节点数据和 owner 不变。
- 协议测试验证：节点不存 type/protocol；同一节点被 canvas 请求 `card`、被 list 请求 `row`；插件可提供多个协议并自己区分。
- label / entry 测试用同一个 v2 workbench，不回到旧的 type/role 注册表。
