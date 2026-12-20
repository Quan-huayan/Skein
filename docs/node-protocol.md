# 节点、插件与阐释协议（目标架构）

> 状态：目标设计，直接重写进行中（2026-12-18）。`NodeRecord`、owner/protocol 注册表、节点持久化已落地；旧节点数据与兼容层已决定丢弃。
> 当前代码仍大量使用旧模型（`node.type`、`label/ref/children`、`edges`）；本文描述迁移目标，不把它写成已完成的事实。协议驱动的新 UI 方案见 [协议驱动的 UI / workspace](protocol-ui.md)。

## 0. 一句话

**Node 是唯一原语。** Node 只持久化 `id / owner / data`。节点之间的组织不是父子包含、不是边、不是独立的 Relation，而是 `data` 中对其他节点或外部资源的引用自然形成的图。插件拥有自己 spawn 的节点，并通过阐释协议读取它。协议相当于节点类型，但**不写在节点上**；UI 用 role 向协议提出呈现需求。

## 1. 不变量

1. 节点不存 `type` / `protocol`。节点属于哪个插件，由持久化的 `owner` 表示；owner 插件可以提供一个或多个协议，由插件自己决定某个节点用哪个协议。
2. 没有 `children`、`edges`、`parent`、独立 `Relation`。没有谁包含谁。一个节点可以被任意多个节点引用，允许循环引用；这是图，不强行当树。
3. 文本不强制独立成节点。字面量可以直接留在 `data` 里；`label`、Markdown、文件名、标题、段落不是核心类型。
4. 外部资源可以作为节点数据里的引用。把外部文件 / 服务 / MCP 对象包装成可交互节点时，节点数据引用外部资源，协议负责把它解释成 UI 和动作。
5. 插件拥有它 spawn 的节点。其他插件可以引用该节点，但默认没有解释权，也不能把它“换成自己的协议”。
6. 一个插件可以提供多个协议。节点不存协议名，插件自行按数据 / ID / 自己的规则区分。
7. role 是视图向协议提出的呈现上下文（卡片、列表行、工具栏快捷项……），不是节点类型，也不由父节点派生。协议声明自己支持哪些 role。
8. 没有 owner 插件 / 没有匹配协议时，节点数据仍保留，只是没有解释。

## 2. Node

```ts
interface Node {
  id: NodeId
  owner: PluginId
  data: NodeData
}

type NodeData = JsonValue // 协议定义结构；可以嵌入节点 ID 或外部资源引用
```

- `id`：全局唯一。
- `owner`：spawn 该节点的插件 id，持久化，创建后不迁移给别的插件。
- `data`：协议自己的数据。可以是字面量、对象、数组、对其他节点的引用、对文件 / URL / MCP 等外部对象的引用。
- 现有 `node.type`、`label`、`ref`、`children`、`state` 都不属于这个目标模型。

节点身份不依赖内容：节点被引用多少次、被哪个视图呈现、用哪个 protocol，都不改变它的身份。

## 3. 归属与插件

- 插件 spawn 节点时，节点就绑定到该插件；`owner` 写入节点。
- 插件负责其节点的创建、更新、删除、持久化数据格式，以及节点到协议的匹配。
- 插件可以提供一个或多个协议。核心不存、不猜、不强制协议；owner 插件自己决定节点归哪个协议。它可以使用 `data` 里的字段、ID、内部映射或任何自己的规则。
- 其他插件可以通过引用或读取 `data` 使用这个节点；解释与呈现仍归 owner 插件。跨插件引用不得导致 owner 变化。
- 插件卸载 / 停用时，它拥有的节点仍留在数据里，但失去解释；重新安装并加载插件后可以恢复解释。
- 节点的展示口径由 owner 插件负责；不存在一个全局“节点类型”注册表来抢占解释权。

## 4. 协议与 role

协议是插件提供的阐释：

- 语义：`data` 怎样被读；引用是什么；一个节点在某个角色下表现为什么。
- 展示 / 交互：某个 role 下的呈现、测量、动作。
- 它可以读取引用、展开引用、展示引用指向的节点，但那是协议自己的行为，不是核心的 containment。
- 协议是“类型”的等价物，但类型不落节点；节点的解释在读取时由 owner 插件决定。因此同一个节点可以在数据不变的情况下被 plugin 升级、调整、切换它的协议实现。

role 是视图侧的调用上下文：

```text
canvas 视图：按 card 请求这个节点
list 视图：按 row 请求这个节点
toolbar：按 shortcut 请求这个节点
```

- 协议声明支持的 role 列表；视图按 role 来调用。
- role 不写在节点上，也不是由父节点 / 容器类型派生出来的。
- role 支持声明属于协议：协议没声明支持某个 role 时，视图不能假设它有；回退到协议的默认呈现或未解释占位。
- role 与协议有重叠，是因为 owner 插件既要解释语义，也要实现对应的 role 呈现；但这两件事在接口上分开：协议是语义 / 解释与能力，role 是调用上下文。

## 5. 核心边界

核心只负责：

- 节点身份、owner 绑定与数据持久化。
- 节点 / 插件 / 协议的基础注册与派发边界：owner 插件能向核心 / 视图暴露“这个节点由我用哪个协议解释”。
- 事务、校验、冲突、引用值与存储格式；保持 vault 自足。
- 通用的视图调用上下文（role）与屏幕 / 画布宿主。

核心不负责：

- `label` / `ref` / `children` 的语义。
- 父子包含、边、独立 Relation。
- 哪些协议存在、某个节点用哪个协议。
- 把某个软件入口、Markdown、文件夹、AI 对话、代码结构当特殊节点类型。

画布位置、列表顺序、工具条布局、视图状态可以留在对应协议的数据或视图状态里；它们不是 Node 的核心结构。界面层（画布 / 列表 / 工具条等）也可以由协议 / 插件解释，而不是写死为某种节点类型。

## 6. 外部软件与 MCP

- 外部软件可以有独立的 Skein plugin：它 spawn / 拥有节点，提供协议。
- 也可以用 MCP plugin 做统一适配：MCP 插件本身是一个 plugin，它 spawn 的节点归它；它可以在内部按外部软件、工具或返回类型再分协议。
- MCP 是接入方式，不是本模型的架构原语；有没有 MCP，节点、归属、协议、role 都不变。
- 外部资源可以保持为外部实体；节点只是引用它并把它解释为可交互节点（打开、读取、修改、展开……）。

## 7. 直接重写

2026-12-18 决定：不保留旧节点数据的兼容层。项目是 alpha，旧 workspace / 旧 UI / 旧插件模型可以被替换，不需要把旧 `type / label / ref / children / edges` 翻译进新模型。

### 7.1 迁移原则

1. 旧 `workspace.json` 的节点数据不迁移；启动时按新模型重新初始化。
2. 旧 Node/UI 模型、type 驱动的 role 解析、Node.children / edges / containment 不在新内核中保留。
3. 现有功能（笔记、编辑器、搜索、入口等）之后按协议模型重写；迁移期间允许功能暂时缺失。
4. 测试跟着新模型改，不为了旧测试保留旧接口。

### 7.2 重写顺序

| 阶段 | 内容 | 验收 |
|---|---|---|
| 0 | 设计落盘 | 本文档固定 Node / owner / protocol / role 边界 |
| 1 | 节点内核 | `NodeRecord`、owner/protocol 注册表、owner 绑定与节点持久化；完成 |
| 2 | 协议驱动 UI/workspace 内核 | 新 UI 只认节点数据、引用和协议；旧 UI 退役；label 能作为可见节点渲染 |
| 3 | label 协议 | label 可无 md / 可引用说明；节点不存 type/protocol；协议声明 role |
| 4 | entry 协议 | 外部入口节点由 entry 插件拥有；协议实现预览与打开，面板迁移 |
| 5 | 现有插件迁回 | 笔记、editor、搜索、PDF、宏等逐个改为协议，旧实现删除 |
| 6 | 清理 | 删除旧 Node / WorkspaceDoc / RoleAdapter by type / edges / children 等 |

### 7.3 当前进度（2026-12-18）

- 已加 target type：`NodeRecord { id, owner, data }`、`PluginId`、`NodeData`（JSON）。
- 已加必需核心插件 `@skein/plugin-protocols`（`ctx.protocols`）：
  - `registerOwner({ id, resolve })`：owner 插件自己决定 node → protocol；
  - `registerProtocol(owner, { id, roles })`：协议声明它支持的 role 和 role 实现；
  - `resolve(node)` / `interpret(node, role)`：core 不猜协议、不存协议；
  - 注册表按 owner 隔离、支持多协议、注销 owner 会清掉它的协议。
- 节点 store `ctx.nodes`：`spawn` 时绑定 owner，owner 不可变；`update` / `remove` 只有 owner 能做；节点记录持久化在 vault 的 `.skein/nodes.json`，重启后恢复。
- 7 个协议核心测试通过；workbench / note / label / entry / markdown-view / search 共 26 个测试；全量 48 个文件 / 249 用例通过。主 dev app 已切到 v2 bundle：node 节点自动扫描、只读/基础编辑、label md 说明、entry 外部打开、workbench 平移缩放和搜索面板都已落地。

## 8. 待落地的实现细节

这些不妨碍上面的本体判断，但还需要在迁移中钉住：

1. `data` 里节点引用 / 外部资源引用的序列化形状（协议可读，核心可识别；不能重新变成独立 Relation）。
2. 新 UI/workspace 如何选择 view 协议与 role、如何处理画布位置与多视图。
3. UI 如何在 canvas / list / toolbar 里按 role 调用协议；旧按父角色派生 role 的路径如何退役。
4. 协议除 role 呈现外还需要哪些能力（展开、菜单、拖放），以及 UI 如何暴露它们。
5. 节点删除、悬空引用、插件卸载后的引用语义。
6. MCP plugin 对外部软件的节点归属与协议划分。
