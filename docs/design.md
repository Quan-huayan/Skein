# Skein 设计

> 历史设计文档：文中早期的 workspace 模型、旧界面与迁移章节只作为设计背景；当前实现以 [architecture.md](architecture.md)、[node-protocol.md](node-protocol.md) 与 [stage.md](stage.md) 为准。

> 状态：v3（在 基础上把 §13 / §14 从“固定壳 / 按钮优先”改成直接操作；§6.2 / §6.3 补齐 screen 角色与统一拖拽协议）。§0–§11 的骨架不变，§12–§16 见各节。U1–U14 已定，§10.2 无未决。V0–V4 已落地；Tauri 壳已编译、cargo test 通过，GUI 经 WSLg 在 Windows 桌面打开，见 [implementation.md](implementation.md)。本文件即 `design.md`，v1 设计已删除，git 历史可追。
> 约定：标"未决"的不是已定；全文只有一个未决清单，在文末。

> 全文分三层，后一层只能引用前一层：**公理**（不可协商的判断，§1）→ **机制**（服务公理的运行时结构，§4–§6）→ **实现**（契约、包、代码规范，§7–§9）。旧文里的 L1 / L3 不再使用。

## 0. 一页纸

### 0.1 是什么

本地优先的概念地图笔记本，**界面没有固定区域**。三句话：

- 一切皆节点：笔记、block、命令、搜索结果、状态项，都是可拖的节点。item 与 container 是描述，不是两种类型。
- 没有容器类型：有子节点的节点就是容器，怎么排由角色声明；角色由上下文派生——同一张笔记可以是画布上的卡片、工具栏上的按钮、侧栏里的一行。
- 笔记是磁盘上的纯文件，工作区是一份可版本化的文档；两者都是 Data，其余都是派生。

### 0.2 论点

现有工具把界面当外壳：sidebar 放导航，toolbar 放动作，中间放内容。信息架构被焊进像素，于是空间是死的——用户只能在别人划好的格子里摆自己的东西；角色也是死的——笔记只能当笔记，命令只能待在菜单里。

Flowing UI 把外壳拆掉。就三条：

1. **没有固定区域**：sidebar / toolbar / 状态栏是种子文档里的容器，不是代码里的区域。
2. **一切皆节点**：角色由上下文派生，不由类型决定；拖到哪就长成哪，数据一行不动。
3. **布局即文档**：结构本身可编辑、可版本化、可迁移。

一句话：**结构、角色、区域的决定权，从代码转移到用户。** 这就是"空间自由化"——不是画布更大，也不是动效更炫。

它和"持久化"不是一回事。Obsidian 的 canvas 也是一份持久化的 JSON；持久化是入场券，不是差异化。差异在于那份 JSON 描述的是**固定外壳里的一张画布**，还是**外壳本身**。

所以卖点排序是：

1. **空间自由化**（Flowing UI）——结构、角色、区域由你决定。
2. **内容仍是纯文件**——自由不以锁进私有格式为代价。
3. **布局也是 Data**——自由可回退、可迁移、可被别的工具读懂。这是安全网，不是卖点。

### 0.3 给谁

长期用白板、画布或双链工具组织思路，并且被固定布局硌到过的人。他们不缺笔记工具，缺的是一个"怎么摆由我说了算"的地方；而且已经为"摆"投入过时间，换工具的机会成本很高。

ICP：**迁移者为基，原生为增量**。先从 Obsidian Canvas / Heptabase 这类工具迁移过来的人切入——他们有存量痛点、有现成内容，缺的是"怎么摆由我说了算"；原生用户是第二波，靠自由化本身吸引，不靠模板。迁移入口是直接打开现成 vault，不是导入向导。

### 0.4 赌什么

1. 用户想要的是"按自己的想法组织"，而不是"更多现成模板"。
2. 拆掉固定区域之后，用户仍然找得到东西——自由不以迷失为代价。
3. 插件化能撑住这种自由度，而不只是架构洁癖。

三条都可能错。第 1 条错了，产品退化成可换肤的笔记工具；第 2 条错了，固定导航会被加回来，Flowing UI 降级成一层皮肤；第 3 条错了，架构要回退成单体。

### 0.5 不做什么

- 不是可换肤的 Obsidian：换主题、加视图不算自由化。
- 不是有动画的 Canvas：动效不是卖点；自由是结构上的，不是视觉上的。
- 不是云笔记：同步后置，且不改变自足性。
- v1 不做：历史、账户、边语义、block 独立身份、嵌套 free 渲染、插件市场、运行时安装、移动端、协作、同步、AI、PDF、查询语言、沙箱。

## 1. 公理

五条不可协商的判断。每条写三件事：判断、推论、**因此放弃了什么**。不写代价的公理是口号。

### 1.1 A1 空间是一等的

界面结构不是代码里的外壳，而是可编辑、可保存、可迁移的对象。工作区布局是一份 Data 文档：节点 + 引用 + 位置，与内容分离——正文在文件里，位置在文档里。两者都进 repo、都可版本化、都可迁移。

分开的理由是变更特征不同：内容按文件改，冲突粒度是文件；布局按一次拖动改，冲突粒度是节点。混在一起，改位置要动正文，改正文会碰布局。

- 推论：结构、角色、区域都能被用户改；布局文档损坏不伤内容；内容被删，布局留占位。
- 放弃：放弃固定 shell——sidebar / toolbar 是种子文档里的容器，不是代码里的区域；放弃"布局是视图状态、重开自动排"；放弃把位置信息塞进 markdown frontmatter。

### 1.2 A2 角色由上下文派生

同一份内容在不同容器里呈现不同、行为不同，但数据一行不动。角色不是节点的属性，是 `(父角色, 类型)` 的函数。

这也是为什么 UI Tree 可以整棵丢掉、从 doc 重建：它和角色一样，都是派生。

容器也不例外：它不是类型。有 `children` 的节点戴上声明了 `layout` 的角色就是容器。地图缩成卡片时，它的 children 还在 doc 里，只是不渲染。

- 推论：拖动只改父节点与位置，换呈现不改数据；同一类型可注册多种角色，父角色的 `accept` 是有序候选、第一个是默认；UI Tree / index / adapter 都可整层重建，不写回 doc。
- 放弃：放弃 `node.role` 字段；放弃"每种呈现一份数据副本"；放弃按类型写死的控件；放弃在 UI 组件里存业务状态。

### 1.3 A3 空间主权归用户

空间记忆一旦被系统搬动，就不再是记忆。系统不自动重排、不预设区域；自动布局只能**提议**，显式"整理"才执行。

- 推论：没有全局自动整理；没有默认开启的"智能排列"；导入外部内容也不许静默改动画布；默认布局只是种子。
- 放弃：放弃"一键整理成思维导图"作为默认行为；放弃用算法维持"整洁"。

### 1.4 A4 自足：repo 拷走就能读

把 vault 目录拷到新机器，没有账户、没有配置、没有索引，内容与布局仍能被完整读出（可以更慢）。

- 推论：Metadata 可丢；索引可重建；账户只是便利层。
- 放弃：放弃"必须先登录"；放弃"必须先建索引才能用"。
- 边界：自足 ≠ 自解释。没有 map 插件，地图数据还在，但读不懂。这是可接受的——数据在，解释权在插件。

### 1.5 A5 核心纯，效应在边界

domain 是纯函数与不可变值；IO、时间、随机、fs 通过参数与 Cordis 注入。可测、可推导、可重放。

- 推论：编辑是 `(doc, op) → doc`；Service 只做"校验 → 纯函数 → 落 IO"；热路径例外要显式白名单。
- 放弃：放弃 OO 领域模型（没有 Entity 基类、没有聚合根）；放弃自造 DI 框架（Cordis 已经在边界上）。

### 1.6 公理是判据

| 公理 | 保护的资产 | 因此放弃 | 主要机制 |
|---|---|---|---|
| A1 | 结构可编辑、可迁移 | 固定 shell、布局当视图状态 | WorkspaceDoc、Node |
| A2 | 同一内容多角色 | `node.role`、数据副本 | 角色派生、adapter、投影 |
| A3 | 空间主权 | 自动整理、预设区域 | placement、free 容器、种子文档 |
| A4 | repo 自足 | 必须登录 / 必须先建索引 | Data / Metadata 分离、内容哈希 |
| A5 | 可推导性 | OO 领域模型、DI 框架 | 纯函数 domain、Service 边界 |

判据的用法：后面每一节都要能回答"它服务哪条公理"。答不上的内容，要么进附录，要么删掉。审稿时先问这一句，比逐条争措辞有效。

## 2. 概念模型

### 2.1 同一份东西的两个视图

**磁盘上**——关机之后还剩什么：

```
vault/
├─ notes/*.md         Note 正文（md 是 codec，不是身份）
├─ workspace.json     WorkspaceDoc（节点 + 引用 + 位置）
├─ .skein/ids.json    path ↔ UUID 映射（Data）
└─ history/           （后置）文件快照
```

**内存里**——开机之后谁听谁的：

```
WorkspaceDoc ──applyDoc──▶ UI Tree ──(type, role)──▶ Adapter ──▶ 屏幕
WorkspaceDoc ◀──move-intent── UI Tree
```

两张图说的是同一件事。左边回答"什么是事实"，右边回答"事实怎么变成像素"。

`applyDoc` 的入参可以退化成 `LayoutSnapshot`，让 ui 连 `EntityRef` 都不认识；v1 直接用 `WorkspaceDoc`，因为结构一致，少一层映射。

### 2.2 一个节点

文档里只有一种节点。item / container 不是两种东西，是同一个 `Node` 的内容面（`ref`）、结构面（`children`）与地图内文本面（`label`）。

```ts
interface Node {
  id: NodeId
  type: string                     // 插件定义
  ref?: EntityRef | CommandRef     // 内容面：引用外部内容实体
  children?: NodeId[]              // 结构面：容器
  label?: string                   // 地图内文本面：概念标签 / 连接短语
  placement?: Box                  // 位置：free 布局用
  state?: Record<RoleName, unknown>
}

interface RoleAdapter {
  layout?: 'dock' | 'free' | 'flow' | 'overlay'  // 声明了才排子节点
  accept?: RoleName[]                            // 子角色候选，第一个是默认
  // measure / render / activate / menu / anchors / a11y
}
```

- `ref` / `children` / `label` 三者互斥：一个节点只有一个内容面。这是模型规则，不是 v1 限制。"笔记即画布"用 `group` 包一个 note 节点表达，不把两者塞进同一个节点。
- `ref` 有两种：`EntityRef` 存"是什么"——内容实体，行为由 adapter 的 `activate` 给；`CommandRef` 存"做什么"——动作，呈现由命令注册表给。它们互为镜像，不是两种节点。
- `label` 是地图内的短文本，不落 md 文件：概念名、连接短语（例如 `包含`）都用它。它仍是 doc 里的 Data，跟 `workspace.json` 走。
- `placement` 只在 `layout: 'free'` 下被读取；换角色时保留，回到 free 布局时恢复。
- **角色决定 children 是否可见**：没有 `layout` 的角色（卡片、按钮、行）不遍历 children。children 留在 doc 里，换回容器角色就重新出现——地图能缩成按钮，展开还是那张地图。
- 容器不是类型：有 `children` 的节点就是容器；怎么排、子节点是什么角色，全由角色的 `layout` / `accept` 决定。

合与留的判据：**解引用之后是不是同一类东西**。item / container 都解引用成节点，合；ref / children / label 都解引用成内容面，合；entity / command 分别解引用成内容与处理器，留。

### 2.3 概念表

| 概念 | 是什么 | 归谁 | Data |
|---|---|---|---|
| Vault | 一个自足的目录 | 用户 / OS | — |
| File | 一个文件：路径 + 字节 | storage | 是 |
| Note | 一种内容实体，正文在 md 文件里 | text 插件解释 | 是 |
| Block | Note 内部的渲染与选择单元；可单独放到画布 | text 插件 | 是（结构定位引用，不写 md） |
| Map | 一个 free 布局的节点及其 children | workspace | 是（在 doc 里） |
| WorkspaceDoc | 节点树：引用 + 子节点 + 位置 | workspace | 是 |
| Node | `type` + `content`（ref 或 children）+ `placement?` + `state?` | doc 里 | 是 |
| Layout | dock / free / flow / overlay，由角色声明 | 角色 | 否 |
| Role | 呈现与行为契约；声明 `layout` / `accept` 的角色即可容纳子节点 | ui 运行时解析 | 否 |
| EntityRef | 名词引用：指向内容实体 | doc 里 | 是 |
| CommandRef | 动词引用：指向命令 | doc 里 / adapter | 是 |
| Link | 连接短语节点：`type: link` + `label`，把一边的语义补成命题 | ui / workspace，普通节点 | 是（在 doc 里） |
| Hash | 每个文件的内容哈希 | storage 计算 | 否（推导） |
| UI Tree | WorkspaceDoc 的运行时投影 | ui | 否 |
| ViewState | 相机 / 窗口 / 滚动 | meta | 否 |

### 2.4 三条关系规则

1. **引用，不内嵌。** doc 里对内容的引用只能是 `EntityRef`，正文永远在文件里。所以工作区文档可以随便版本化，不会把笔记正文复制 N 份。
2. **派生，不写回。** Role、Layout、UI Tree、Index 都是派生，不写回 doc。想换呈现就换父节点，不给 node 加字段。
3. **身份不是路径。** storage 只认路径，路径是组织方式；Note 的稳定身份是 repo 内 `.skein/ids.json` 里的 UUID，由 text 插件分配与解析，ref 只存 UUID。

### 2.5 一条 note 的一生

1. **创建**：新建笔记 → text 插件生成 UUID、写 `notes/x.md`，把 path → UUID 记进 `.skein/ids.json`；workspace 在 doc 里加 `Node { type: 'note', ref }`，放进当前父节点。两步共享一个 operation 边界。
2. **呈现**：ui 投影时，按父角色给出的 role 找 `(note, card)` adapter，渲染成卡片。
3. **移动**：拖到工具栏。只改 doc——父节点变了、placement 删了；role 重新解析成 `shortcut`。Note 本身一个字节没动。
4. **编辑正文**：text 插件写文件，doc 不变，内容哈希变。
5. **删文件**：storage 发 delete；`EntityRef` 变 unresolved；节点变占位。doc 仍可打开、仍可回滚。
6. **缺插件**：map 插件没装。地图数据还在，渲染成占位——这就是 A4 的"自足 ≠ 自解释"。

每一步都能指出"谁改了哪份 Data"。指不出来的步骤，就是设计漏了。

### 2.6 刻意不存在的东西

边界靠"没有什么"定义得更清楚：

- **没有全局图对象。** 全局图是 index 上的派生视图（后置）；v1 的图就是 free 布局节点的集合，不存在一个独立于节点的 graph 实体。
- **没有 `item` / `container` 两个类型。** 一个是内容面，一个是结构面；有 `children` 的节点就是容器，排布与子角色由角色的 `layout` / `accept` 声明。
- **没有 `concept` 类型。** concept 就是节点，是产品词不是类型；v1 每个内容节点 ref 一个文件——先建文件，再建节点，不存在"无文件的 concept"。
- **没有 `node.role`。** 角色是 `(父角色, type)` 的函数，不是节点的属性。
- **没有框架层的 `Note` 类型。** protocol 里只有 `EntityRef` 和 `type: string`；Note 是 text 插件的事，不是框架的特权类型。
- **没有 doc 之外的隐式布局状态。** 相机、滚动、窗口都在 ViewState，不进 doc；doc 里也没有"当前选中"这种会话态。

### 2.7 §0–§2 留下的未决

U1–U6 已全部定，见 §10.1。

### 2.8 相对旧文改了什么

- **卖点重排**：Flowing UI（空间自由化）提到 §0 的中心，持久化从卖点降为安全网。公理相应改成 A1 空间是一等的 / A2 角色派生 / A3 空间主权。
- **节点只剩一种**：删掉 `Container` / `Item` 两个类型，`item` / `container` 降为同一个 `Node` 的内容面与结构面。`Container.kind` → `Role.layout`，`Container.role` + `accept` → `Role.accept`（有序，首个为默认）。
- 用公理层替代旧文散落的三份清单：§1.2 原则、§3.8 不变量、§11 规则、§14 决策记录。
- 三层（公理 / 机制 / 实现）替代旧文从未定义的 L1 / L3。
- "三个物质"改成 Data / Metadata / Derived，UI 不再与 Data 并列（旧 §5）。
- A4 把"自足 ≠ 自解释"从旧 §5.1 末尾一句，升为公理边界的一部分。
- 新增 §2.6「刻意不存在的东西」，用否定式锁边界。
- 未决收敛成一张带默认答案的表（旧文散在 §1.1 / §1.3 / §4 / §12）。

## 3. 三类东西

### 3.1 一把刀切两次

系统里的状态只有三类，由两个问题决定：

1. **它是权威吗？** 丢了会不会改变"事实"。
2. **它可重建吗？** 能不能从别的东西算回来。

| | 可重建 | 不可重建 |
|---|---|---|
| **权威** | —— 不存在 | Data |
| **非权威** | Derived | Metadata |

- **Data**：唯一真相，进 repo，丢了不可接受。
- **Metadata**：不是真相，但也算不回来，所以得存；放 repo 外，可同步、可丢。
- **Derived**：不是真相，随时能算回来，所以不存，或只当缓存。

"权威且可重建"这一格是空的，而且必须空着：一段状态如果能从别处算回来，它就不该是权威——否则同一件事有两个来源，迟早打架。这条排除项本身就是一条设计规则。

分类只管"这是什么"，不管"谁提供"。**core 只提供能力，不提供实现**（core = Host + Runtime + protocol）：账户、索引都不是 core 的一部分。账户由账户插件 provide；索引的存储与查询由 meta 存储插件 provide，抽取由懂格式的插件提供。同一个插件可以同时承载不同类的东西——meta 存储插件既存 Metadata，也存 Derived 的索引缓存。**类别看数据，不看容器。**

### 3.2 Data

**定义**：repo 内的内容，丢了不可接受；读它不依赖 repo 外的任何东西。

- repo 是文件系统目录。storage 的文件模型是 Obsidian 式的：`File(path, stat, bytes)` + `create / modify / delete / rename` 事件。storage 不发 id：路径是组织方式，不是身份。Note 的 UUID 由 text 插件记进 `.skein/ids.json`（repo 内，Data）；ref 只存 UUID，md 不被改写。
- UUID 映射：`.skein/ids.json` 记 path ↔ UUID，是 Data——ref 解析依赖它，丢了就断。首次索引时给缺映射的文件补写（只写 sidecar），幂等。重复 id 只在合并 vault 或恢复旧映射时出现：警告，后到的重新分配；只读 vault 不补写，引用降级为路径并标注。
- Block 不单独发 UUID：放置到画布时，ref 记 `(note UUID, heading 路径, 序号, 短哈希)`，存在 doc 里；md 不改。
- 每个文件算内容哈希。索引里是缓存，历史里是留档。用途：变更检测、条件写、去重 / 内容寻址、增量索引、完整性、同步冲突。**不用**它自动推断 rename，也不自动改引用。
- 外部编辑：支持，但不建议。主路径（app 内操作）由拥有引用格式的插件维护引用；兜底只做三件事：重读内容、让索引失效、把引用标成 unresolved。app 内 rename 由 text 更新映射，ref 不断；外部 rename 映射对不上就 unresolved，修复方式见 P1。
- 历史（后置）：独立插件。消费 storage 事件，按 hash 存 blob，写进 repo——历史也是 Data。用 operation 分组多文件改动，用 origin 跳过自己的写入。不改引用、不懂格式。
- WorkspaceDoc 是 Data：它跟 repo 走；history 在的话，按普通文件给它做版本。

### 3.3 Metadata

**定义**：说明 Data 是什么、或记录"这台设备怎么看"的信息。实际判定标准是：不需要放在 repo 里、可同步、可丢。

- 内容：配置、ViewState（相机 / 窗口 / 滚动），以及 Derived 的持久化缓存（索引、embedding）。账户是账户插件的事（后置）；meta 只存它要缓存的部分。
- 能力是**服务契约**：`get / set / delete` + change 事件；值是不透明 JSON；不含 schema，不含查询。
- 按调用者的 ctx / fiber 分片；vault / account 这种维度用 `ctx.isolate('meta')` 切开，不用 key 前缀。
- 实现是插件：`meta-sqlite` / `meta-memory` / `meta-remote`，由 bundle 选。
- 插件自己的配置优先走 Cordis 的 `Schema` / `intercept`；用户级偏好才落 meta。
- 权威性：repo 不依赖它。删掉只损失时间与便利，不损失事实。

### 3.4 Derived

**定义**：不是真相，能从 Data + Metadata 算回来；可以整层丢掉重算。

- UI Tree 是 WorkspaceDoc 的投影；索引是 Data 的投影；搜索结果、box、adapter 输出都是派生。
- 不写回 Data，不进 repo。持久化只能是缓存：删掉不能影响正确性，只影响速度。
- 缓存放 meta 的存储里，或放进程内；失效 = 重算，不是错误。
- 升格规则：一个 Derived 被多个插件查询、且重建很贵时，才升格为能力。否则留在插件内部，不设服务。
- `index` 就是这种能力，但不是 core 的：meta 存储插件提供存储与查询底座（SQLite / FTS5），格式插件提供抽取（text 给词项与链接）。这样 meta 不认识 md，只认识条目。

### 3.5 边界案例

| 东西 | 类 | 谁提供 | 理由 |
|---|---|---|---|
| Note 正文 | Data | text | 文件 |
| Block | Data | text | 正文在 md；引用是结构定位，不写 md |
| WorkspaceDoc | Data | workspace | 布局是用户创作（A1） |
| ID map（`.skein/ids.json`） | Data | text | ref 解析依赖它，丢了 ref 断 |
| Map | Data | map | doc 里的节点 |
| 历史 | Data（后置） | history | 写进 repo |
| 配置 | Metadata | meta | 不能从 repo 重建 |
| ViewState | Metadata | ui → meta | 不能从 repo 重建，且 per-device |
| 账户 | Metadata（后置） | account → meta | 本地缓存；事实在远端 |
| 索引 / embedding | Derived（缓存进 meta） | meta 提供底座，text 提供抽取 | 能从 Data 重算 |
| UI Tree / box | Derived | ui | 投影，每帧可丢 |
| 种子文档 | 代码资源 | bundle | 首次运行拷进 repo 后变成 Data |
| 插件包 / bundle | 代码 | — | 不是状态，三类之外 |

这张表是审稿工具：任何新东西加进来，先填"类"和"谁提供"。填不出来的，先别加。

### 3.6 自足测试

把 repo 拷到新机器，没有账户、配置、索引缓存：

- Data 完整：内容与布局都能读出。
- Derived 重建：慢一点，但结果一致。
- Metadata 丢失：相机位置没了、账户要重登，事实不受伤。

**自足 ≠ 自解释**：没有 map 插件，地图数据还在，但读不懂。数据在，解释权在插件。

这条测试是 A4 的操作化定义。任何东西进 Data 之前，先问一句："拷走之后还能读吗？"

### 3.7 未决

U7–U8 已定，见 §10.1。

### 3.8 相对旧文改了什么

- "三个物质"改成三类状态，分类标准明确为**权威 × 可重建**。旧文 Data / Metadata 按可丢失性切、UI 按派生性切，用了两把刀，所以 Index 无处安放。
- UI 从第三类降为 Derived 的一个实例；Index 与 UI 归位。
- 索引不再属于 Metadata；落在 Metadata 的是它的**持久化缓存**。
- 自足测试从"能读"细化为"Data 完整 / Derived 重建 / Metadata 丢失"。
- **core 只提供能力，不提供实现**：账户归账户插件，索引归 meta 存储插件（底座）+ 格式插件（抽取）。
- 历史明确为 Data 的边界案例（后置），不占正文篇幅。
- 旧 §5.3 的 UI 机制（几何、Camera、图层）挪到 §6 核心机制，不在 §3 展开。

## 4. 运行时

### 4.1 只有两层不是插件

- **Host**：Tauri / Rust。窗口、IPC、vault fs、app-data、插件资源服务。只暴露原语，不懂笔记。
- **Runtime**：Cordis 根。插件树、fiber、inject / provide、events、isolate、intercept、loader。

其余全是插件。没有 "Services 层"，也没有 "Domain 层"。

### 4.2 core 只提供能力

core = Host + Runtime + protocol。**Cordis 管流程，插件管实现**：scope、inject、生命周期、加载顺序都归 Runtime；插件只写实现。

- **原语能力**：`fs`（vault 目录）、`store`（app-data）、`ipc`、`window`、`assets`。Host 实现。
- **域能力**：`storage`、`meta`、`index`、`commands`、`ui`、`workspace`、`account`。全部由插件 provide。
- 判据：core 里出现 note / block / map 这类词，就是越界。

"能力"就是 protocol 里的一个接口名 + 一组事件，不额外造 capability 抽象。bootstrap 只声明原语能力在哪个 scope 里可用；scope 的创建与加载顺序由 Cordis 执行。

### 4.3 能力隔离

Cordis 的 `inject` 是声明，不是权限。要真做到"只有 storage 碰 vault fs"，就把 `fs` 只 provide 在 `isolate('fs')` 的 scope 里，把 storage-fs 加载在那个 scope 下；`store` 同理。这样其他插件在服务图里根本看不到 `fs`。

- 这不是安全沙箱（v1 不做沙箱），是**依赖卫生**：看不见就不会误用。
- provider 可替换：在 isolate 出来的 scope 里 provide 另一个实现，bundle 决定装哪个。替换 `meta-sqlite` 为 `meta-memory`，`meta` 的消费者一行不改。依赖是否必需由 `inject` 声明；缺席时 Cordis 不注入，依赖它的功能不出现，消费者不写分支。

### 4.4 插件图

`inject` 是消费，`provide` 是提供；`fs` / `store` 只在对应的 isolate scope 内可见。

| plugin | inject | provide | 说明 |
|---|---|---|---|
| storage-fs | `fs`（isolate `fs`） | `storage` | 唯一碰 vault fs |
| meta-sqlite | `store`（isolate `store`） | `meta`, `index` | app-data；索引底座 |
| text | `storage`, `ui`, `workspace`, `commands`, `index`, `settings` | — | md codec + card / block view；UUID 映射；首次铺卡；`note.*` 命令 |
| commands | `ui` | `commands` | ref ↔ handler 注册表；注册命令的角色适配器 |
| ui | `meta` | `ui` | UI Tree、布局、角色、拖拽、几何 |
| workspace | `storage`, `meta`, `ui`, `commands` | `workspace` | 拥有 WorkspaceDoc |
| map | `ui`, `storage`, `meta` | — | canvas 视图 |
| explorer | `ui`, `storage`, `workspace` | — | 文件树 / 侧栏 |
| search | `index`, `commands` | — | 搜索 / 快速切换；toolbar 命令贡献 |
| account（后置） | — | `account` | 登录 / 身份 |
| history（后置） | `storage` | — | 快照 / 对账 |

### 4.5 通信

- protocol：types-only。`Context` / `Events` 声明合并、`RoleName`、`DragPayload`、`CommandRef`、`EntityRef`。
- bundle：组装清单，钉包版本、加载顺序与可关闭标记。
- 插件之间只通过 `inject` / `provide` / events 通信，不 import 彼此。
- origin 不需要传参：Cordis 的 traceable service 会把调用者的 `ctx` 绑到 `this.ctx`，`this.ctx.fiber` 就是 origin。
- 多文件操作分组用 `ctx.extend({ operation })`，不传 `operationId` 参数。
- 没有 command bus；命令是**可序列化的 ref + 注册表**（`commands` 服务），只做查找与执行，不做拦截管线。
- Host ↔ Runtime 的 IPC 类型用纯 TS 定义 + 手写校验；codegen 后置。

### 4.6 两条硬规则

1. 依赖只指向能力名，不指向包名（protocol 的类型除外）。
2. 一个插件只承担一个域的实现；换实现 = 换包。契约在 protocol / capability 包时消费者不改；契约在插件包时（如 index）换 provider 需要迁移消费者。

第 2 条有一个例外要说清：`meta-sqlite` 同时 provide `meta` 和 `index`，因为两者是同一个 SQLite 的两个视图。这不违反规则——域是"存储"，能力名是它暴露的两个面。

### 4.7 未决

U9 已定，见 §10.1。

### 4.8 相对旧文改了什么

- 把"只有两个非插件层"提到章首，并补上 core 只提供能力。
- 插件图更新：`meta-sqlite` provide `meta` + `index`；`text` 向 `index` 提供抽取；`account` 占位。
- 明确原语能力 / 域能力的区分；isolate 是依赖卫生，不是沙箱。
- 把 provider 替换从旧 §6.5 并进来。
- 帧循环归 `ui`：ui 是插件，旧文"帧循环归渲染插件"落实为它，不再单列 renderer。
- 补 `search` 插件与 `commands` 的 ui 依赖：v1 的搜索 item 与命令按钮需要归属。

## 5. 端到端主脊

前面四节是静态的。这一节把系统跑一遍，检查每一环的所有者是否唯一。场景：打开 vault，把一张笔记卡从画布拖进工具栏。

### 5.1 启动与装载

1. **Host** 开窗、起 WebView、给出 vault 路径与 bundle；只暴露原语。
2. **Cordis** 按 bundle 顺序装插件。bootstrap 声明 `fs` 在 `isolate('fs')`、`store` 在 `isolate('store')`；storage-fs 在 fs scope 里 provide `storage`，meta-sqlite 在 store scope 里 provide `meta` + `index`。
3. **workspace** 的 inject 齐了：读 `workspace.json` → schema 迁移 → 得到 `WorkspaceDoc`。此刻它手里只有 type / ref / children / placement / state，没有任何 role。

### 5.2 投影

4. workspace 调 `ui.applyDoc(doc)`。ui 建 retained 树，对每个节点按"父角色的 `accept` × 子节点类型的 `supports`"解析 role。
5. free 布局读 placement；flow 布局跑 measure / arrange。角色有 `layout` 才遍历 children——没有的话，children 留在数据里但不渲染。
6. ui 按 `(type, role)` 找 adapter：text 注册了 `(note, card)`，commands 注册了 `(command, button)`。adapter 画自己，不碰 doc。
7. ui 从 meta 读 ViewState（相机 / 窗口 / 滚动），恢复视口。这些值不进 doc。

### 5.3 拖动

8. 用户拖动卡片。ui 做 hitTest、拖影、落点预览（问目标角色的 `accept`），指针抬起时只发一条 `ui/move-intent { nodeId, target, placement }`——**不改树**。
9. workspace 收到 intent，用纯函数 `apply(doc, { op: 'move', ... })` 得到新 doc；合法性在这里再判一次，因为 doc 是真相。一次拖拽 = 一个 operation 边界。
10. workspace 调 `ui.applyDoc(newDoc)` 重投影：同一份数据，新的父节点，role 重新解析成 `shortcut`，卡片变成工具栏按钮。数据一行没动。

全量投影在 10k 节点量级靠结构共享 + diff 扛；目标是 <0.5s（§9.3）。拖拽预览只动一个节点，按 16ms 帧预算算。

11. workspace 防抖写盘：`storage.write(path, bytes, { expectedHash })`。写盘后 storage 发事件；text 消费事件、抽取词项与链接，喂给 `index`。

operation 边界是给 undo 插件用的接口，不是 core 的功能。

### 5.4 失败路径

- **写盘冲突**：hash 不匹配 → v1 进只读冲突态，不覆盖。
- **插件缺失**：未知 type → 占位节点，显示 ref + "缺少插件"；doc 里那一行不动。
- **文件被外部删除**：ref 变 unresolved → 节点占位；doc 仍可打开、仍可回滚。
- **doc schema 太新**：迁移失败 → 只读占位，不丢数据。
- **role 解析不到**：该节点占位，其余照常渲染。

### 5.5 谁拥有什么

| 环节 | 所有者 | 不做的事 |
|---|---|---|
| 进程 / 窗口 | Host | 不懂笔记 |
| 能力装配 | Cordis | 不实现域 |
| 字节 | storage | 不认识 doc |
| doc | workspace | 不画像素 |
| 树 / 布局 / 角色 | ui | 不持有 doc |
| 像素 | adapter | 不改 doc |
| 索引 | index | 不写 Data |
| 设备态 | meta | 不进 doc |

这张表是判"两个插件该不该共享状态"的标准：每一行只有一个所有者；出现第二个写者，就是设计漏了。

### 5.6 三处单向性

1. **doc → tree 单向**：tree 只发 intent。
2. **Data → Derived 单向**：Derived 不写回。
3. **core → 能力单向**：插件不反向要求 core 认识域。

这三条一旦双向，系统就开始有两份真相；所有"同步问题"几乎都是这里破的。

### 5.7 相对旧文改了什么

- 旧文没有这一节；端到端链路散在 §3.5 / §3.6 / §10.5，读者要自己拼。
- 补上旧文缺的投影入口：`applyDoc`（doc → tree）与 `move-intent`（tree → doc）。
- "一次拖拽 = 一个 operation"从风险清单移到这里，和写盘、失败路径放在一起。
- 失败路径从"风险"变成可检查的步骤。

## 6. 核心机制

§5 是骨架；这一节拆开骨架里的四个机制：编辑、角色解析、拖拽、布局与持久化。每个机制只回答一件事，并且能指回它服务的公理。

### 6.1 编辑是纯函数

```ts
type DocOp =
  | { op: 'place'; node: Node; parent: NodeId; placement?: Box }
  | { op: 'move'; id: NodeId; parent: NodeId; index?: number; placement?: Box }
  | { op: 'remove'; id: NodeId }
  | { op: 'setPlacement'; id: NodeId; box: Partial<Box> | null }
  | { op: 'setLabel'; id: NodeId; label: string }
  | { op: 'setState'; id: NodeId; role: RoleName; patch: unknown }

apply(doc: WorkspaceDoc, op: DocOp): Result<WorkspaceDoc, DocError>
```

- `apply` 不改参数，返回新 doc；预期失败返回 `Err`，不 throw。
- `move` 是唯一会间接改角色的操作：父变，role 重新解析；节点数据不动。
- `move` 到自己的后代 → `Err(cycle)`；删根 → `Err(immutable_root)`；目标不接受 → `Err(not_accepted)`。
- `remove` 级联删除子树。删一个节点与删一个内容引用是两件事：后者走 ref unresolved，不删节点。
- `setPlacement` 只是写字段；只有 free 角色读它。`ui.setBox` 是运行时 API，在非 free 下直接报错。
- 一次交互 = 一个 operation 边界；一个 operation 里可以有多个 op（新建笔记 + 放进画布）。operation 不是 doc 的一部分。

这条机制服务 A1 与 A5：布局是文档，编辑可推导、可重放。

### 6.2 角色解析

```
role = first r in parent.accept where node.type.supports(r)
```

- `accept` 有序，第一个是默认角色；没有交集就不收。
- 根没有父，v1 固定角色 `canvas`。
- 容器节点本身也有类型：v1 用 ui 提供的 `group`，它 support `canvas` / `dock` / `flow` / `overlay`。
- 为使 `dock` 可达：解析公式只看 `(父角色, 类型)`，`group` 在 canvas 的 `accept` 下总是解析成 `canvas`。所以 ui 另提供容器类型 `dock`（supports 只有 `dock`），种子里的工具栏用它。类型仍只是 supports 声明，不是容器类型。
- 解析不到（插件缺失、旧数据）→ 该节点用占位角色渲染，其余照常；doc 不动。
- `(type, role)` 重复注册直接报错，跟 Cordis 的 `provide` 一样。
- 角色专属持久状态放 `state[role]`，不污染别的角色。

容器角色的 `accept` 默认包含 `canvas` / `dock` / `flow` / `overlay`，所以容器可以装容器（U5）。

core 与 screen 层实际用到的角色：

| 角色 | layout | 典型 item | 说明 |
|---|---|---|---|
| `card` | — | note | 画布上的卡片 |
| `shortcut` | — | note, command | 工具栏按钮 |
| `button` | — | command | 纯动作 |
| `canvas` | free | group, map | 自由画布 / 根 |
| `dock` | dock | group | 工具栏 / 侧栏 |
| `screen` | overlay | screen | viewport 根；子节点是 desk / 浮窗 |
| `panel` | overlay | desk | 可放置的写作面板外壳 |
| `stack` | overlay | pane | tab 条 + 内容体；子节点是 view |
| `split` | overlay | split | 同 panel 内的方向分割 |
| `view` | — | editor / command / block | screen 内容叶子 |

`screen` / `panel` / `stack` / `split` 是 screen 层结构角色：`layout` 只表示“遍历 children”，实际几何由 screen renderer 处理，不走 world 的 free/dock 布局。`view` 没有 `layout`，由 `(type, view)` adapter 渲染；editor、通用注册视图都落到这个角色。

`desk` 的屏幕边缘停靠放在 `state.panel.dock = { edge: left | right | bottom, size }`：它描述“贴哪条边、多大”，不是绝对位置；具体 box 由 screen surface 按视口计算，窗口缩放后仍贴边。`placement` 保留，用来在拖回画布时恢复浮窗位置。

block 放到画布不换渲染器：同一个 `(block, card)` adapter，换的只是父容器与 role。block ref 是结构定位，不是独立实体。

note 在画布上仍是 `(note, card)`，但可以有 `card / compact / node / sticky / folder / preview / cover` 七种形态；形态存在 `node.state.card.form`，`measure` 按形态取尺寸，切换时同步 placement。形态不是 role，也不是新节点——拖进 toolbar 仍然解析成 `shortcut`。

**换角色的三个坑**

- 尺寸约束会变：free 的 box 留在 placement，dock 里由 adapter 的 `measure` 决定；回 free 用 placement 恢复。
- 拖拽预览不跑完整 adapter，用轻量角色。
- a11y：adapter 必须给 label；键盘激活走 `activate`。

### 6.3 拖拽

拖拽只产生 intent，不改树。payload 分两类，但走同一个 `DragPayload`：

1. **节点 / 内容**：`{ kind: 'move', id }`；`{ kind: 'entity', type, ref }` / `{ kind: 'text', text }` / `{ kind: 'file', path }`；`{ kind: 'command', ref }`。
2. **布局**：`{ kind: 'tab', id, from }`；`{ kind: 'connect', from, port }`；`{ kind: 'resize', id, edge }`。

布局 payload 不直接改树，也不由 surface 自己 apply；它们和内容拖拽一样只发 intent，由 ui 在 pointerup 时合成 `DocOp[]`，一个 operation 提交。

落点判定按顺序：

1. 目标角色有 `accept`，且 payload 的 type 能解析出可接受的 role → 创建子节点。
2. 否则问目标 adapter 的 `acceptsDrop(payload)`：它返回 `DropPlan`（插入文本、建链接、嵌入）就照做。
3. 都不行 → 拒收，预览显示不可放。

落点容器取指针下深度最深、且 `accept` 能解析出非占位角色的容器；free 目标写 placement，dock / flow / overlay 目标保留 placement（自由位置记忆）。

两条路径改的东西不同：结构落在 doc 的 `children`，内容落在目标节点的 ref 里。**一次拖拽的所有写入共享一个 operation 边界。**

| payload \ 目标 | `canvas`（free） | `dock` | note 正文 |
|---|---|---|---|
| note | card | shortcut | 链接 / 嵌入 |
| block | card | — | 嵌入 |
| command | button | button | 行内动作 |
| 搜索结果 | card | — | 引用 |
| 文本 | 文本卡 | — | 插入文本 |

布局拖拽的落点单独定义，但复用同一套 `DropZone`：

| payload | 落点 | 结果 |
|---|---|---|
| tab | 同 stack 的 tab 条 | reorder |
| tab | stack 的左 / 右 / 上 / 下边缘 | 新建 split + pane |
| tab | 另一个 stack 的 body | 换父容器 |
| tab | desk 外的 screen 空白 | 变成浮窗 |
| tab | screen 左 / 右 / 下边缘 | 停靠到该边；同边已有面板则并成 tab |
| tab 所在 desk / 浮窗的标题栏 | screen 左 / 右 / 下边缘 | 整个面板停靠 / 浮窗收回停靠 |
| tab + Alt / ⌘ | 任意 tab / 空白 | 复制 view（共享 EditSession） |
| resize | panel / float 边缘、splitter | 改 placement / ratio |
| connect | 卡片 port → 目标卡片 | 建 edge（可带 link 短语） |

`tab` / `connect` / `resize` 也是 `DragPayload`；落点判定仍先问角色 `accept`，再由 adapter 的 `acceptsDrop` 给 `DropPlan`。没有 drop plan 的落点必须显示不可放。

### 6.4 布局

- **flow**：子节点由布局流水排；位置由布局拥有。
- **free**：位置来自 placement；布局不碰；`setBox` 只在这里合法。
- **布局流水**：`measure / arrange` 产出 box，只跑 flow 子树。时间**不进** layout：布局只在树或约束变化时提交一次；`sample(t)` 只做两次已提交布局之间的插值，是纯函数。
- **帧循环归 ui**：没有 transition 时零帧；settle 由 ui 的渲染部分判断。逐帧重排（力导向、物理）是插件的特殊模式，不是默认。
- **Camera**：free 角色的视口变换；运行时由 ui 持有，初值来自 meta 的 ViewState；不进 doc。
- **几何 API**：`box / absolute / setBox / setTransform / toLocal / toWorld / hitTest / query / invalidate / sample`。
- **节点 hook**：`measure / hitTest / visualBounds / render / anchors`。box 是布局契约，不是控件的真实边界；容器默认不裁剪，裁剪要显式声明。
- **z 序**：兄弟顺序；ui 不提供图层 API，拖影、tooltip 放根级 overlay 容器。
- **嵌套 free**：每个 free 容器有自己的 camera；hit-test 递归 transform；不做静态预览降级。

### 6.5 持久化

- WorkspaceDoc 是 Data（A1）。v1 单文件 `workspace.json`；文档带 `schema`，加载时迁移，失败进只读占位，不丢数据。
- 写入原子：临时文件 + rename；条件写带 `expectedHash`，不匹配即冲突，v1 进只读冲突态，不覆盖。
- 写入防抖；关闭前 flush；一次拖拽产生的写入属于同一个 operation。
- 跨 Data 写入的顺序：先写文件，后写 doc；doc 写成功是提交点。失败时用 operation 的 effect 清理临时文件；启动时对账——孤儿文件可收养，悬空 ref 变占位。
- 分片：v1 单文件；schema 不假设单文件，加载层可换成分片；有写放大实测再分。
- 设备状态（相机、窗口、滚动）是 meta 的 ViewState，不进 doc。
- 种子文档是代码资源，首次运行拷进 repo 后变成 Data。

### 6.6 不变量

1. doc 是树：单根、无环、每个节点只有一个父。
2. `ref` 与 `children` 互斥：一个节点要么引用内容，要么容纳子节点。
3. doc 是布局的唯一真相；tree 是它的运行时投影。
4. 编辑是纯函数；tree 只发 intent。
5. role 由 `(父角色, type)` 派生，不写进 doc。
6. 角色声明了 `layout` 才遍历 children；否则 children 留在数据里但不渲染。
7. 布局只跑 flow；free 用 placement；`sample(t)` 不跑 layout。
8. placement 是自由位置记忆：离开 free 保留，回到 free 恢复。
9. 写盘原子；schema 可迁移；失败进只读占位。

### 6.7 未决

U10–U12 已定，见 §10.1。

### 6.8 相对旧文改了什么

- 旧 §3 按"角色 / 拖拽 / 落点 / 持久化"平铺；新 §6 按"编辑 → 解析 → 拖拽 → 布局 → 持久化"串成因果链。
- `Container | Item` 删除后，角色解析从 `(容器, type)` 改为 `(父角色, type)`；`Container.role` 与 `accept` 合并为 `accept`。
- `setBox` 的合法性从"free 容器"改为"`role.layout === 'free'`"。
- 拖拽落点矩阵保留，列从"free / dock / 笔记"改成"`canvas` / `dock` / note 正文"。
- 持久化从"存哪"扩成"写盘 + 冲突 + 迁移 + 失败"。
- 旧 §3.8 的不变量并入 §6.6，只留机制级的；公理级的在 §1。

## 7. 契约

### 7.1 契约的落点

`@skein/protocol` 只放 **core / 框架自己必须知道的契约**（Host 原语、Cordis 声明、真正跨域的顶层类型）。插件自己的领域 API 跟着插件包走；不要把所有 API 都塞进 protocol。

- 目前 `storage / meta / commands / ui / workspace / settings` 仍在 protocol，属于历史落点；按同一规则逐步迁移。
- `index` 契约在 `@skein/core-capability-contract`：`Index` / `IndexEntry` / `IndexHit` / `IndexQuery` 与 `ctx.index` 都在这个 types-only 包里；`plugin-meta-sqlite` 实现，text / search 只 type-only 依赖契约包。
- 代价是多一个 types-only 包、多一层版本协调；换来的是 index provider 可替换、消费者不改。**只有承诺可替换的核心能力才值得这层包。**

服务通过 `Context` 声明合并挂到 ctx 上：插件用 `ctx.storage` / `ctx.ui` 访问。方法只做三件事：校验 → 调 domain 纯函数 → 落 IO。

### 7.2 storage

```ts
interface Storage {
  read(path: string): Promise<{ bytes: Uint8Array; hash: Hash } | null>
  write(path: string, bytes: Uint8Array, opts?: { expectedHash?: Hash }): Promise<{ hash: Hash }>
  rename(from: string, to: string): Promise<void>
  delete(path: string): Promise<void>
  list(prefix: string): Promise<Entry[]>
  watch(pattern: string): AsyncIterable<StorageEvent>
}

type StorageEvent =
  | { type: 'create' | 'modify'; path: string; hash: Hash; origin?: FiberId; operation?: string }
  | { type: 'delete'; path: string; origin?: FiberId; operation?: string }
  | { type: 'rename'; from: string; to: string; origin?: FiberId; operation?: string }
```

- 路径是 vault 相对路径；拒绝 `..` 与绝对路径。
- 写入原子（临时文件 + rename）；`expectedHash` 不匹配抛 `ConflictError`，不覆盖。
- 事件是提示，hash 才是真相；外部改动可能漏事件，靠 watch + 定期 rescan 兜底。
- `origin` 是写入者的 fiber；订阅者据此跳过自己的写入。`operation` 是 `ctx.extend` 注入的符号键分组 id，history / undo 用它合并多文件写入。

### 7.3 meta

```ts
interface Meta {
  get<T>(key: string): Promise<T | undefined>
  set<T>(key: string, value: T): Promise<void>
  delete(key: string): Promise<void>
  watch(): AsyncIterable<MetaEvent>
}
```

- 无 namespace 参数：按调用者 ctx / fiber 分片。
- 值是结构化克隆的不透明 JSON；无 schema、无查询。
- repo 不依赖它；删掉只损失时间与便利。

### 7.4 index

```ts
// 由 @skein/core-capability-contract 导出；不在 protocol
interface Index {
  put(entries: IndexEntry[]): Promise<void>
  delete(keys: string[]): Promise<void>
  query(q: IndexQuery): Promise<IndexHit[]>
}

interface IndexEntry {
  key: string          // 稳定键：UUID（note 或 block）
  kind: string         // note / block / ...
  text: string
  title?: string       // 可选短标题
  links?: string[]
  meta?: Record<string, unknown>
}

interface IndexQuery {
  text?: string
  linkTo?: string
  kind?: string
  limit?: number
}

interface IndexHit {
  key: string
  kind: string
  text: string
  title?: string
  score?: number       // provider-defined；线性实现可不填
  links?: string[]     // 与 IndexEntry.links 对称
  meta?: Record<string, unknown>
}
```

- 谁喂：懂格式的插件（text）。谁存：meta 存储插件。**契约归 index 域，不归 protocol。**
- `index` 是 Derived：删掉能重建，重建来源是 Data。
- `linkTo` 查 backlinks；`IndexHit.links` 给出链，两个方向都不需要消费者自己翻 `IndexEntry`。
- 只提供全文与链接查询，不提供任意 SQL。

### 7.5 commands

```ts
interface CommandContribution {
  label: string
  icon?: string
  placement?: string
  order?: number
  description?: string
}

interface Commands {
  register(
    ref: CommandRef,
    handler: (args?: unknown) => Promise<void>,
    contribution?: CommandContribution,
  ): () => void
  run(ref: CommandRef): Promise<void>
  list(): CommandRef[]
  contributions(placement?: string): Array<{ ref: CommandRef; contribution: CommandContribution }>
}
```

- 只做查找与执行；没有拦截、没有中间件。
- handler 由插件注册；ref 可进 doc。
- `contribution` 是命令附带的 UI 元数据，不是新的总线：壳按 `placement` 取贡献、按 `order` 排序（默认 100，同值保持注册顺序），点击只 `run(ref)`。没有 `contribution` 的命令只可执行，不进 UI。
- 注册 / 注销广播 `commands/changed`；`icon` 是短字符 / emoji，壳用 `textContent` 渲染，不当 HTML。
- 这是「命令带按钮元数据」，不是通用 UI 框架；`placement` 是播种位置的开放词表（当前 `topbar` 表示放进 toolbar dock），不是固定区域。

### 7.6 ui

```ts
interface UI {
  mount(host: HTMLElement): void
  applyDoc(doc: WorkspaceDoc): void

  measure(id: NodeId, c: Constraints): Size
  box(id: NodeId): Box
  absolute(id: NodeId): Box
  setBox(id: NodeId, box: Partial<Box>): void        // free only
  setTransform(id: NodeId, t: Transform): void       // free only
  toLocal(id: NodeId, p: Point): Point
  toWorld(id: NodeId, p: Point): Point

  hitTest(p: Point): NodeId | null
  query(rect: Rect): NodeId[]
  invalidate(id?: NodeId): void
  sample(t: number): Frame
  camera(container: NodeId): Camera
  /** 兼容 / 键盘 fallback；主交互是 port drag，不再进入 click 模式。 */
  startConnect(id: NodeId): void

  registerItemType(type: string, spec: { supports: RoleName[] }): () => void
  registerRole(type: string, role: RoleName, adapter: RoleAdapter): () => void
}
```

- `applyDoc` 是唯一的树入口：workspace 投影，ui 不持有 doc。
- `setBox` 在非 free 角色下直接报错。
- `sample(t)` 是纯函数，不触发 layout。
- `flushViewState()` 把 ViewState 待写队列落干；关闭前与测试用。
- `camera` 只对 free 角色有意义。
- 没有 `registerDropAcceptor`：结构落点由 `role.accept` 决定，内容落点由 `adapter.acceptsDrop` 决定。

### 7.7 workspace

```ts
interface Workspace {
  doc(): WorkspaceDoc
  readonly fresh: boolean
  apply(op: DocOp): Promise<void>
  save(): Promise<void>
  flush(): Promise<void>
}
```

- 拥有 WorkspaceDoc 的加载、保存、迁移。
- `fresh` 只表示本次启动新建了种子 doc；text 据此决定首次铺卡，不参与后续启动。
- `apply` 跑纯函数 → `ui.applyDoc` → 防抖写盘 → 发 `workspace/applied`。
- 打开笔记是命令，不是 workspace 的职责。
- `ui/activate` 与 `ui/move-intent` 都由 workspace 订阅：前者转给 `commands.run`，后者落成 `DocOp`。

### 7.8 事件与错误

| 事件 | 发出者 | 负载 |
|---|---|---|
| `ui/activate` | ui | `{ ref: CommandRef }` |
| `ui/move-intent` | ui | `{ id, parent, placement? }` |
| `ui/registry-changed` | ui | 无；adapter / item type 注册变化，workspace 重新投影 |
| `ui/connect-intent` | ui | `{ from, to, label?, placement? }`；连接短语节点由 workspace 落成 doc |
| `commands/changed` | commands | `{ ref }`；注册 / 注销后重绘命令贡献 |
| `workspace/applied` | workspace | `{ op, doc }` |
| `meta/changed` | meta | `{ key }` |
| `storage/*` | `storage.watch` | `StorageEvent` |

错误分两类：domain 用 `Result`；跨边界（IO、冲突、路径拒绝）由服务抛 typed error，并把 domain 的 `Err` 转成同一套错误。

### 7.9 非契约

`text` / `map` / `explorer` / `search` / `history` / `account` 是插件，不是本节的能力契约。它们可以消费上面的服务，也可以注册 item type、role adapter、命令。`account` 的能力名先在 protocol 占位，接口后置。

### 7.10 相对旧文改了什么

- 新增 `index` 契约（旧文只在插件图里一句"index 是独立插件"）。
- `ui` 删掉 `create / insert / move / remove` 与 `registerDropAcceptor`，只留 `applyDoc` + 几何 + 注册。
- `workspace` 删掉 `open` / `place` / `apply(fn)`，换成 `apply(DocOp)`；打开笔记归命令。
- `storage` / `meta` / `commands` 仍保留在 protocol，补 `origin` 与 typed error；`index` 契约已抽到 `@skein/core-capability-contract`（§16）。
- 事件集中成表；旧文散在 §10.4 / §10.5。

## 8. 工程

### 8.1 栈

| 层 | 选型 |
|---|---|
| Host | Rust stable、Tauri 2、rusqlite（bundled）、notify、serde |
| App | TypeScript（ESM）、Cordis 4 |
| UI | DOM + Canvas2D；契约不锁定 UI 框架；编辑器用 CodeMirror 6 |
| Store | SQLite WAL；FTS5 |
| Monorepo | pnpm workspaces + Turborepo + Changesets |
| Build | cargo；Vite |
| Test | Vitest + fast-check；cargo test |
| Lint | Biome 管格式与基础规则；functional 约束用 ESLint 插件 |

Node 只用于开发工具链，不是运行时——Cordis 跑在 WebView 里。旧文写"Node 22+（开发）"容易被读反。

### 8.2 为什么按包切

系统只有两种扩展方式：**换实现**、**加插件**。两种都以 package 为单位，所以 package 是发布、版本、依赖的单位；repo 只是源码与 CI 的单位。

独立打包不是洁癖，是 A3 与 A5 的执行单位：

- A3 要求 provider 能在 isolate scope 里被换掉 → 换的必须是包，不是文件。
- A5 要求 domain 能脱离运行时测 → 纯代码必须能单独 import，且不拖进 DOM / fs / Cordis。

判据只有一条：`npm pack` 之后能在空目录里单独安装、单独测试。

### 8.3 包独立性规则

1. 一个插件 = 一个包 = 一个默认导出；包名 `@skein/plugin-<name>`。
2. 自己的 `version` / `exports` / `files` / `CHANGELOG`；能 `npm pack` 后单独安装。
3. 包之间优先通过 `@skein/protocol` 或能力契约包交互；核心能力扩展契约放 `@skein/core-capability-contract`，只有不承诺替换的插件 API 才从插件包导出。禁止跨包相对路径 import，禁止深 import 到别的包的 `src/`。
4. `cordis`、`@skein/protocol` 与领域契约包用 `peerDependencies`（单例），避免双份 `Context` / `Events` 类型。
5. 共享代码抽包，不复制；`protocol` 保持 types-only。
6. bundle 只钉版本、顺序与可关闭标记。换实现 = 换包；契约在 protocol / 能力契约包时消费者不改，契约在插件包时换 provider 需要迁移消费者。
7. 一个包只承担一个域（§4.6）；`meta-sqlite` 同时 provide `meta` + `index` 是同一实现的两种视图，不算两个域。

非插件包：`@skein/host`（Tauri app + bootstrap）、`@skein/protocol`（core types）、`@skein/core-capability-contract`（核心能力扩展契约，types-only）、`@skein/bundle`（组装清单）。

### 8.4 包清单

```
@skein/protocol           types only，core / 框架契约
@skein/host               Tauri app + bootstrap
@skein/plugin-storage-fs  storage provider
@skein/core-capability-contract types only，核心能力扩展契约（index 等）
@skein/plugin-meta-sqlite meta + index provider（实现 core-capability-contract）
@skein/plugin-text        md 渲染、块定位与笔记契约库
@skein/plugin-commands    命令注册表
@skein/plugin-screen      唯一浮层栈、焦点与 toast
@skein/plugin-settings    设置分区注册 / app-data 持久化 / 设置面板
@skein/plugin-stage       舞台节点与 surface role 宿主
@skein/plugin-workbench   画布 / 列表 / 停靠栏 / 连接
@skein/plugin-note        Markdown 笔记、文件同步、保存 / 历史 / 附件、索引
@skein/plugin-editor      Live Preview、EditSession、desk / 浮窗 / pane
@skein/plugin-search      读取 index 的笔记搜索（type-only 依赖 core-capability-contract）
@skein/bundle             插件 + 版本 + 顺序
（其余 feature 插件：block / label / entry / relation / organize / status / toolbar / help / command-palette / appearance / i18n / settings / todos / schedule / ai / pdf / export-pdf / macro / markdown-view / pointer）
```

### 8.5 仓库拓扑

默认 monorepo：pnpm workspaces + Turborepo + Changesets。每个包独立 bump；需要联动的用 Changesets `linked`，不用 `fixed`。

polyrepo 允许：规则一条不改，只多一层版本协同成本。某个包有外部维护者或独立节奏时再拆。

Turborepo 只负责 JS 侧任务图与缓存；Rust 用 cargo 增量 + sccache，不把 `target/` 塞进 turbo 缓存。

### 8.6 CI 与组装

- `pnpm pack` 每个包，在空目录装一遍，验证没有漏依赖。
- Changesets 检查 `peerDependencies` 范围。
- Turborepo 只开本地缓存；远程缓存后置。
- 构建时 `bundle` 依赖各插件包，`pnpm install` + build 产出 app。
- 运行时安装（Obsidian 式）后置，需要签名与沙箱。

### 8.7 包内：纯核心 + 效应边界

```
domain/    纯：类型、函数、reducer；无 IO、无 class、无 let
adapters/  效应：Service、IPC、fs、时钟、随机数
```

依赖只向内：`adapters → domain`，`domain` 不依赖任何运行时。

这是**包内的层**，不是系统的层：系统只有插件图（§4），没有全局的 Services / Domain 层。

domain 规则：

- 只写纯函数；输入输出都是不可变值（`readonly`、ADT + exhaustive switch）。
- 不 throw：可预期失败返回 `Result<T, E>`；只有编程错误才 throw。
- 不碰 `Date.now()` / `Math.random()` / `fetch` / `fs`；时间、随机、IO 都作为参数注入。
- 不改参数、不用 `let`、不用 `class`、不用 `this`。
- 组合用 `pipe`，不搞继承；状态用 reducer：`(state, event) → [state, effects]`。
- 不引入 Immer；结构化更新写成小函数，能单独测。

### 8.8 例外白名单

- **Cordis `Service` 必须是 class**：这是边界。方法只做适配：校验 → 调 domain 纯函数 → 落 IO。Service 可以持有资源句柄与配置，不持有领域状态。
- **布局与渲染热路径**允许 `let`、typed array、可变缓冲；限在 `render/`、`layout/hot/`，必须写注释。其余地方出现 `let` 就是 review 不过。

### 8.9 工具链

- tsconfig：`strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`。
- Biome 管格式与基础 lint；`eslint-plugin-functional` 单独跑（no-class / no-let / immutable-data / no-throw），对 `services/`、`render/` 开 override。
- 不引入 fp-ts / Effect：依赖注入已归 Cordis，自带 20 行 `Result` / `Option` 即可。
- 测试：纯函数直接测；属性测试用 fast-check；adapter 用 fake 做契约测试。

### 8.10 Rust 侧

- domain 纯函数 + `Result` + `thiserror`；`#![forbid(unsafe_code)]`。
- 不共享可变状态；IO 在 adapter；热路径用 slice / iterator，不做无谓 clone。
- 枚举 + `match` 表达 ADT，和 TS 的 discriminated union 对齐。

### 8.11 相对旧文改了什么

- "为什么独立"从架构洁癖改成 A3 / A5 的执行单位；判据只有一条：pack 后能单独装、单独测。
- 技术栈从旧 §2 挪到这里：它是"怎么造"，不是"是什么"。
- 包清单补 `search`；`account` / `history` 标后置。
- 明确包内分层 ≠ 系统分层（系统只有插件图）。
- 新增"一个包一个域"与 `meta-sqlite` 例外。
- 代码风格保留，压成规则 + 白名单，不重复讲道理。

## 9. 交付

### 9.1 v1 只回答一个问题

v1 不是"功能最小集"，是"验证一个论断"：**用户能不能在不被固定区域限制的情况下，把笔记摆成自己的空间，并且第二天打开还在。**

能，架构值得继续；不能，就改产品，不加大架构投入。所以 v1 的验收不是功能数量，是这条链能跑通、数据能拷走。

### 9.2 纵向切片

每个切片必须让用户看见一件事，并且能证伪一个假设。

| 切片 | 用户可见的结果 | 新增 | 证伪什么 |
|---|---|---|---|
| V0 | 打开工作区，视角还在 | storage / meta / ui / commands / workspace | 宿主与骨架能跑 |
| V1 | md 变成卡片，位置持久 | text | 文件 ↔ 节点 |
| | 卡片拖进工具栏变成按钮 | commands 的 button adapter | **空间自由化是真的** |
| V3 | 编辑并保存，外部改动可见 | — | 内容闭环 |
| V4 | 10k 全量投影 <0.5s、拷走可读 | — | 规模与自足 |

**V0 骨架**

- 看到：窗口打开，空工作区可平移缩放；关掉重开，视角还在。
- 验收：种子 `workspace.json` 加载；`ui.applyDoc` 渲染根 `canvas`；相机写 meta，重启恢复。
- 不做：任何 item 类型。

**V1 第一张卡片**

- 看到：打开现成 md vault（没有 `workspace.json`）时自动生成种子工作区；`notes/*.md` 以卡片出现在画布；新建笔记生成文件与节点；拖动卡片，重启位置不变。
- 验收：`(note, card)` adapter；placement 持久化；md ↔ 节点一一对应；改文件名后卡片仍指向同一 note（UUID 生效）。
- 不做：工具栏、换容器。

**空间自由化**

- 看到：把卡片拖进 dock，变成按钮；拖回画布，变回卡片；md 一个字节没变。
- 验收：角色重解析；doc 只改 parent / placement；md hash 不变；重启后形态不变（形态在 doc 结构里，不在运行时）。
- 不做：跨窗口拖拽。

**V3 编辑闭环**

- 看到：卡片 `activate` 打开 CodeMirror；保存；外部改文件后重开能看到；文件被删，卡片变占位；block 可以拖到画布上。
- 验收：写回原子；hash 更新；外部改动标 unresolved；不自动改引用；block 拖到画布时 ref 记 `(note UUID, heading 路径, 序号, 短哈希)`，md 不改；编辑后按定位尽力跟随，找不到变占位。
- 不做：block 的结构化编辑（v1 只渲染、选择、放置）。

**V4 收口**

- 看到：10k 节点全量投影 <0.5s；只拷 repo 也能打开；写冲突进只读；缺插件显示占位。
- 验收：10k 全量投影 <0.5s、自足测试、冲突、占位四条同时过。

### 9.3 发布门槛

一条演示脚本必须一遍跑通：

1. 打开 vault，种子工作区出现，相机恢复。
2. 新建 note，出现在画布；拖动、重启，位置不变。
3. 拖进工具栏变按钮，拖回变卡片；md 不变。
4. 编辑正文并保存；把 block 拖到画布；外部改文件后重开可见；删文件后变占位。
5. 10k 节点全量投影 <0.5s；拖拽预览 16ms/帧。
6. 只拷 repo 到新机器（无 meta、无 index），内容与布局可读。
7. 写入冲突进只读，不覆盖。
8. 人工：5 个迁移用户完成"把卡片拖进工具栏再拖回、第二天找回"，记录卡住的点。

再加一条静态检查：core（Host + Runtime + protocol）里 grep 不到 `note` / `block` / `map` 这类域名词。

### 9.4 排序原则

先做最可能证伪的那一段：是产品论断本身，所以 V0 / V1 只做到"能验证"的程度，不提前打磨。V3 / V4 是补全，不是赌注。

### 9.5 v1 不做

- 产品层：历史、账户、边语义、搜索 / 索引 / GraphRAG、.canvas 导入 / 导出、插件市场、运行时安装、移动端、协作、同步、AI、PDF、查询语言、沙箱。
- 架构层：增量投影协议、远程缓存、多窗口。

这些不是"以后再说"，是"现在做会污染验证"。

### 9.6 迁移兼容子集（V1 范围）

- **`.obsidian/` 读，不写**：`app.json` 读附件目录与新文件位置；`community-plugins.json` 用来提示"缺哪个插件"；`workspace.json` 不映射（布局模型不同）。永远不回写。
- **wikilink**：`[[note]]` / `[[note|alias]]` / `![[embed]]` 解析成 EntityRef；解析不到变占位，不删除。
- **附件**：相对路径按 vault 根解析；V1 只读引用，不移动、不改名。
- **frontmatter**：原样保留；Skein 不写 `id`（见 §3.2），只读已知键。
- **block 引用**：不写 md。放置时在 doc 的 ref 里记 `(note UUID, heading 路径, 序号, 短哈希)`；解析时按位置 + 哈希尽力跟随。
- **`.canvas`**：V1 不读，后置。

### 9.7 相对旧文改了什么

- 旧 M0–M4 按模块横切（骨架 / IO / Flowing / 文档 / 历史）；新 §9 按用户可见能力纵切，每一刀都能证伪一个假设。
- 历史移出 v1。
- "10k 节点全量投影 <0.5s"从 M2 的附带条件变成 V4 的硬验收；拖拽预览单独按 16ms 算。
- 新增排序原则：先做最可能证伪的那一段。
- 新增静态检查：core 里不能出现域名词。

## 10. 问题与决定

### 10.1 已定

| # | 问题 | 决定 |
|---|---|---|
| U1 | ICP | 迁移者为基，原生为增量；迁移入口是直接打开现成 vault，不是导入向导 |
| U2 | EntityRef | UUID；repo 内 `.skein/ids.json` 映射，不写进 md；ref 只存 UUID |
| U3 | Block | 可单独放到画布；ref 用 (note UUID + 结构定位)，不写 md |
| U4 | 全局图 | 没有实体；它是 index 上的派生视图，后置 |
| U5 | 嵌套 | 容器接受容器；nested free 各自有 camera |
| U6 | `ref` + `children` | 合成一个 `content` 槽，二选一；"笔记即画布"用 `group` 包 note 表达 |
| U7 | 索引 | 后置；GraphRAG 是 index 插件自己的演化 |
| U8 | `account` | 后置，和 GraphRAG 一样最后做 |
| U9 | IPC 类型 | 纯 TS + 手写校验；codegen 后置 |
| U10 | 角色词表 | 动态：协议基础集 + `plugin/role`，不做全局白名单 |
| U11 | `WorkspaceDoc` | v1 单文件；schema 不假设单文件 |
| U12 | 包名 | 不改 `meta-sqlite` |
| U13 | P1 外部 rename 的修复 | 手动重绑（`note.rebind`）；不做哈希推断；外部改名会先得到临时 UUID，重绑时覆盖 |
| U14 | P2 跨 Data 写入的对账 | `operation` 分组（`ctx.extend`，symbol 键）+ 启动对账；首次铺卡用 `.skein/ids.json` 的 `seeded` 标记补完 |

### 10.2 仍未决

无。P1 / P2 已按默认落定（U13 / U14），全文没有未决项。推翻其中一条时，改对应切片，不改公理。

## 11. 术语与 ADR

### 11.1 术语

| 术语 | 定义 |
|---|---|
| Host | Tauri / Rust 进程；提供原语，不懂领域 |
| Runtime | Cordis 根；管流程（scope、inject、生命周期） |
| core | Host + Runtime + protocol；只提供能力 |
| 能力 | protocol 或能力插件公开入口里的接口名 + 一组事件；插件 provide |
| Plugin | 一个 Cordis fiber；Host / Runtime 之外的一切 |
| Service | 插件 provide 的命名值；不是一层 |
| Protocol | types-only 包，core / 框架契约的落点 |
| Data | 权威、进 repo、丢了不可接受 |
| Metadata | 非权威、不可重建、repo 外可丢 |
| Derived | 非权威、可重建；缓存可落 meta |
| Node | 唯一节点类型：`type` + `content`（ref 或 children）+ `placement?` + `state?` |
| Block | Note 内的渲染与选择单元；可单独放置，身份是 (note UUID + 结构定位)，不是独立 UUID |
| Role | 呈现与行为契约；由 `(父角色, type)` 派生 |
| Layout | dock / free / flow / overlay；由角色声明 |
| placement | 节点的自由位置记忆；只有 free 读 |
| EntityRef | 名词引用：指向内容实体（UUID，映射在 `.skein/ids.json`）；可序列化 |
| CommandRef | 动词引用：指向命令注册表；可序列化 |
| Concept | 产品词：就是节点；没有独立类型；v1 每个内容节点 ref 一个文件 |
| DocOp | 对 doc 的纯函数编辑 |
| operation | 一次交互的写入分组边界；不是 doc 的一部分 |
| ViewState | per-device 相机 / 窗口 / 滚动；属 Metadata |
| bundle | 组装清单，钉包版本、加载顺序与可关闭标记 |

### 11.2 ADR

| 决策 | 理由 | 放弃了什么 |
|---|---|---|
| Flowing UI = 空间自由化；持久化是安全网 | 差异化在结构 / 角色 / 区域的决定权 | "可版本化空间"作为卖点 |
| Node 唯一，item / container 降为面 | 容器不是特权类型；角色是唯一呈现契约 | `Container | Item` 的类型级 ADT |
| 角色由 `(父角色, type)` 派生 | 拖拽只改结构，不迁移数据 | `node.role`、每种呈现一份数据 |
| UI 树只由 `applyDoc` 投影 | 单一真相；树可随时重建 | ui 直接读写 doc |
| core 只提供能力，Cordis 管流程 | 域实现全在插件 | 全局 Services / Domain 层 |
| Data / Metadata / Derived | 一把刀切两次，Index 与 UI 归位 | "三个物质"的两把刀 |
| index 由 meta 存储插件提供，text 抽取 | 复用 SQLite；meta 不认识 md | v1 的独立索引插件 |
| 命令是 ref + 注册表 | 可序列化、可进 doc | command bus / 中间件 |
| 每文件内容哈希 | 变更检测、条件写、去重、完整性 | 用哈希自动推断 rename |
| 外部编辑支持但不建议，兜底薄 | 不假装能管住用户的文件 | 自动修引用 |
| 函数式核心 + 白名单例外 | 可测、可推导；Cordis 在边界 | OO 领域模型、Immer、fp-ts |
| 独立 package，bundle 钉版本 | 换实现 = 换包；契约位置决定消费者是否要改 | repo 作为组装单位 |
| 先做最可能证伪的 | 产品论断优先于功能完整 | 按模块横切的里程碑 |
| 迁移者为基，原生为增量 | 先拿有存量痛点的用户，再靠自由化扩圈 | 一上来打原生用户 |
| EntityRef 用 UUID，映射放 `.skein/ids.json` | rename 不断链；ref 与路径解耦；不污染 md | 写 frontmatter；路径即身份 |
| `ref` 与 `children` 互斥 | 一个节点要么是引用，要么是结构，渲染不歧义 | 单节点混合"笔记即画布" |
| Block 可独立引用但不发 UUID | 放置不等于独立实体；不污染 md | 给 block 发 UUID / 写锚点 |
| 容器接受容器 | 嵌套是自由化的一部分 | 限制嵌套；内层静态预览 |
| 索引后置，GraphRAG 是它的演化 | 产品先立住，索引是增强 | v1 带搜索 |
| 10k 全量投影 <0.5s，拖拽预览 16ms | 交互与提交分开算预算 | 每帧全量重排 |

### 11.3 下一步

1. V0–V4 已完成：骨架、卡片、dock 往返、编辑闭环、10k 投影 / 自足 / 冲突 / 占位收口；P1 / P2 与 core 静态检查已落地。见 [implementation.md](implementation.md)。
2. v1 验收四条同时过（10k 投影、自足、冲突只读、缺插件占位）；Tauri 壳已编译、Rust 单测通过，GUI 经 WSLg + proot 验证。
3. 后置：pack 独立性 CI、附件解析、undo / history、编辑器按需加载、远程缓存。

## 12. 设置

设置不是 app 壳里的弹窗，而是一个插件（`@skein/plugin-settings`），和其他能力一样守 §4.4 的边界。

- **归属**：插件在自己的 `apply` 里调用 `ctx.settings.section({ id, title, items })` 注册分区，返回值是注销函数。分区 id 和 item key 全局唯一，重复注册直接报错——和 Cordis `provide`、角色注册同一套「冲突早失败」。
- **声明式控件**：`kind` 支持 `boolean / text / number / select`，带 `default / options / min / max / step / placeholder`。复杂控件用 `control({ value, set })` 返回自己的 DOM，插件不需要知道设置面板的内部结构。
- **值**：`ctx.settings.get(key)` / `set(key, value)`，写 app-data 的 meta（按 settings 自己 fiber 分片），不进 vault，不跨设备；每次写入广播 `settings/changed`，消费者（例如调试 HUD）自己决定怎么响应。
- **外观**：`@skein/plugin-appearance` 用同一个 section API 注册「外观」（主题 / 字体 / 正文字号），只负责注入 `:root` 的 `--skein-*` token，其它插件不判断深浅色，只消费 token。
- **面板**：`settings.open` / `settings.close` 命令。面板只做「读分区、渲染控件、写值」，不认识任何具体设置项；`settings.open` 自己带 `{ label: '设置', icon: '⚙', placement: 'topbar' }` 注册；toolbar dock 把它 materialize 成 command 节点，壳不再写死设置按钮。
- **默认值**：分区只声明默认；没写过值时用默认，不落盘直到用户改。

## 13. 命令贡献点与工具栏

顶栏不是 dev 壳的硬编码，也不是固定区域。它是 `screenRoot` 下的一个 `dock` 容器，和 desk / 浮窗一样是 doc 里的节点。

- **播种**：命令注册时带 `{ label, icon, placement, order }` 贡献；首次启动 / 明确“固定到工具栏”时，bootstrap 把贡献 materialize 成 `command` 节点，放进 toolbar 的 `children`。贡献是初始内容，不是永久壳。
- **渲染**：`command` 节点由 `(command, shortcut)` / `(command, button)` adapter 渲染；点击 `commands.run(ref)`；拖动走统一 `DragPayload`，payload 为 `{ kind: 'command', ref }`。note 拖进 toolbar 解析成 `shortcut`，渲染成打开该笔记的按钮；`link` 节点不接受 toolbar 落点，仍留在画布。
- **拖动**：在 toolbar 内拖动 = reorder；拖到画布 = 生成 command 卡片；拖出 toolbar = 从 toolbar 移除（节点仍在 doc 里，变成自由节点）。toolbar 自己可 dock / 浮动 / 折叠。
- **生命周期**：命令注册 / 注销只增删可用 ref；已经 materialize 的节点不因插件暂时缺失而删，显示占位。这样“布局是 Data”不被命令注册表破坏。
- **壳的职责**：`apps/dev` 不再渲染 topbar；壳只负责 boot、HUD 和宿主原语。工具栏是 screen 树的一部分。
- **边界**：`placement` 仍是开放词表，但它描述“往哪种容器播种”，不是“哪个固定区域”。不能用一个 placement 字符串偷偷把区域写回壳。

## 14. 概念连接

概念地图不是普通有向图的换皮。连接短语是**节点**，不是边上的装饰文字；这样既保留“命题”的语义，又不需要给 doc 引入 hyperedge。

- **数据**：`Node.label` 是地图内文本面，与 `ref` / `children` 互斥。`type: 'link'` 的节点就是一个连接短语；它跟其它节点一样有 `id`、`placement`，也进 `workspace.json`。
- **连接**：`概念 A —edge→ link(with) —edge→ 概念 B`。两条边都是普通 `Edge { id, from, to }`；从 `with` 再连一条边到 `C`，就得到 `A —with→ B`、`A —with→ C` 的共享短语结构。删除、迁移、校验都只需要处理普通节点与边。
- **主交互**：卡片右缘的 port 是拖拽手柄。pointerdown 在 port 上直接开始 `{ kind: 'connect', from, port }` payload；拖出线跟随指针；落到目标卡片建两条 edge，落空白在落点打开短语 composer。
- **fallback**：键盘选中卡片后 `C` 进入连接模式，或 Shift+拖卡片，走同一个 payload。**不提供右键菜单**；可达性靠键盘与可见 port，不靠隐藏的上下文菜单。按钮不再是主路径，但必须保留可达性。
- **视觉**：port 平时低对比度，hover / 拖拽时高亮；目标卡片有 `accept` 高亮；线上有箭头，点击删除。
- **迁移**：旧的无标签 `Edge { from, to }` 仍然合法，只是没有连接短语；新连接一律走 `link` 节点。已有 vault 不需要改 schema——`label` 是可选字段，`link` 是普通 item type。
- **边界**：焦点问题、层级 / 交叉连接的分类尚未建模；这一节只确保“每个连接读出来是一个命题”，不把概念地图降级成无标签有向图。层级仍由用户摆放，不自动排版（A3）。

## 15. 搜索与插件开关

搜索是第一个完全独立、可关闭的消费者插件，用来验证 §4 / §8 的框架是否真的能把「加一个能力」做成「加一个包」：

- **依赖**：`@skein/plugin-search` 只 inject `index` 与 `commands`；不 import text / workspace / ui。它注册 `search.open` 命令并带 `placement: 'topbar'`，弹层自己管 DOM，打开笔记只通过 `{ plugin: 'text', name: 'open' }` 命令引用。
- **发现**：没有新增 core API。搜索插件用 `index.query({ kind: 'note', text })` 取 `IndexHit`，优先用 `hit.title`，缺省再从 `text` 第一行取标题；`meta.path` 取路径；空查询就是快速切换。
- **缺口**：当时 `IndexHit` 没有 links / title、`score` 不填（§16 已补 links / title）；索引是线性 KV，不是 FTS；没有快捷键 / 命令面板贡献点，`Ctrl/Cmd+K` 由插件自己监听。这些是下一步要么补 contract、要么明确留给插件的边界。
- **插件开关**：bundle entry 增加 `required?: boolean`（默认 true）与 `label / description`。boot 先装 required，再用 settings 的 `plugin.<id>` 读取 optional 是否加载；`BootedApp.plugins` 返回每个条目的状态。设置里的「插件」分区由 app 壳注册，可选插件可开关，核心插件显示锁定；开关立即装卸对应的 Cordis fiber。
- **结论**：对「独立消费者 + 自己的 UI + 命令贡献」这类插件，框架是有效的——只加包、bundle 条目和设置条目，没有改 core。真正缺的是运行时装卸、快捷键/面板贡献点、以及更结构化的 index 命中；这些不是搜索插件一家的需求。

## 16. index 契约与核心能力扩展契约

index 不是 core，是 `meta-sqlite` 这个存储域的一个面，但它承诺可替换。因此契约既不留在 protocol，也不挂在实现包上，而是抽到 types-only 的 `@skein/core-capability-contract`：

- `@skein/core-capability-contract` 定义 `Index` / `IndexEntry` / `IndexHit` / `IndexQuery`，并声明 `ctx.index`；它是“核心能力扩展契约”的落点，index 是第一个能力。
- `plugin-meta-sqlite` 实现并依赖契约包；`plugin-text` / `plugin-search` 只 type-only 依赖契约包，不依赖实现包。换 index provider 时消费者不改。
- `protocol` 删除 index 类型与 `ctx.index`；protocol 只留 core / 框架契约。
- `IndexEntry` 增加 `title?`，`IndexHit` 增加 `title?` 与 `links?`；`score?` 仍由 provider 定义，当前线性实现不填。
- 同样的判断可以逐个套到 storage / meta / commands / ui / workspace / settings：先问“它是不是 core / 是否承诺可替换”，再决定放 protocol、能力契约包，还是插件自己。

## 国际化

`@skein/plugin-i18n` 是核心插件：`ctx.i18n.t` / `locale` / `setLocale`，词典以中文源串为 key。旧界面由 DOM 适配器翻译 chrome，正文、标题、路径、搜索命中不碰；语言存 app-data，可跟随系统。
