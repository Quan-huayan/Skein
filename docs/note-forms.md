# 笔记节点的多形态（2026-12-11）

> 同一张笔记在画布上可以有七种呈现。形态不是类型，也不是新节点：仍然是 `(note, card)` 角色，形态存在节点 `data.form`，正文和身份一行不动。

## 四种形态

| 形态 | 默认尺寸 | 内容 | 适合 |
|---|---|---|---|
| `card` 卡片 | 240 × 150 | 标题 + 三行摘要 + 路径 + 连接 port | 默认；正常阅读/整理 |
| `compact` 紧凑 | 240 × 56 | 只有标题 + port | 节点多时降低视觉噪声 |
| `node` 概念节点 | 短标题 100 × 100；长标题 168–320 × 48 | 标题居中；短标题是圆、长标题是胶囊；带 port | 概念地图里的“点”，不是卡片 |
| `sticky` 便签 | 220 × 180 | 暖色便签纸、折叠角、正文预览、路径 | 临时想法 / 提醒 / 待办 |
| `folder` 文件夹 | 260 × 140 | 文件夹标签、标题 + 摘要 + 路径 | 一组笔记的入口 |
| `preview` 预览 | 380 × 320 | 标题 + 更多正文纯文本预览 + 路径 | 在画布上直接读一段内容 |
| `cover` 封面 | 280 × 180 | 第一张图片铺满 + 标题/路径压暗层 | 图片笔记、视觉入口 |

- 卡片右上角的形态按钮按 `card → compact → node → sticky → folder → preview → cover → card` 循环。
- 形态按钮是普通 `button`，有 tooltip / `aria-label`；指针事件不会触发卡片拖动。
- 节点 / 紧凑形态的右上角按钮在指针设备上默认隐藏，hover / focus 时才露出；连接短语节点默认是低对比度标签，hover 才亮。
- 新笔记 / 首次从 md 铺开的笔记默认使用 `card`，可在「设置 → 笔记」的 `note.defaultForm` 改默认形态；已有节点的形态不会被改写。
- 连接 port、双击/单击打开笔记、拖拽、连接、搜索跳转在所有形态下都保留。
- `sticky` 用暖色底 + 右下折角；正文仍是纯文本预览，不跑 Markdown hydration。
- `folder` 用左上文件夹标签 + 摘要/路径，视觉上像一个入口而不是普通卡片。
- `node` 根据标题长度自动选形：短标题（估算宽度 ≤ 14）是 100px 圆，长标题是自适应宽度的胶囊；不是固定卡片。
- `preview` 是**纯文本预览**（去 Markdown 标记、任务变 ☑/☐、表格转成 `·` 行），不在画布上再跑一套 Markdown 渲染树；避免卡片内嵌编辑器 / hydration 的成本。
- `cover` 取正文里第一张 `![](...)` 或 `![[...]]` 图片；没有图片时用主题渐变。封面图异步通过 `assets.url()` 解析，卡片被复用/移除时会检查 `isConnected`。

## 数据与命令

```json
{
  "id": "note-…",
  "owner": "note",
  "data": { "kind": "markdown", "path": "notes/example.md", "form": "preview" }
}
```

- 形态写入节点 `data.form`，不写 md，也不改节点 owner / path。
- 切换形态时同时把 `CanvasItem` 的尺寸调到该形态的默认尺寸，保留 `x/y`；用户拖到哪，形态就在哪展开。
- 命令：`text.form`，参数 `{ id, form }`；`id` 是 note 节点 id。
- 形态顺序 / 标签从 `@skein/plugin-note` 导出：`NOTE_FORM_ORDER`、`NOTE_FORM_LABELS`；概念节点的动态尺寸在 note 协议内部计算。
- 形态是 Data：进 `.skein/nodes.json`，重启后仍是该形态；同一份 md 在另一个 note 节点上可以是另一种形态。

## 实现

- `packages/plugin-note/src/index.ts`：`NoteForm`、`NOTE_FORM_ORDER`、`NOTE_FORM_LABELS`；card role 的 `measure` 按形态取尺寸，render 按形态渲染。`create` / 外部新增读取 `note.defaultForm`；节点 / 紧凑形态在 `@media (hover: hover)` 下隐藏角标按钮。
- 形态按钮直接调 `ctx.commands.run({ plugin: 'text', name: 'form' })`，不新开组件。
- `plainPreview` 只做纯文本降级；`firstImageSource` 只找第一张图。
- 测试覆盖七种形态、按钮循环、未知形态拒绝与概念节点短圆长胶囊。

## 边界

- 形态不是角色：不新增 `(note, compact)` 之类 adapter；父容器仍是 canvas，role 仍是 `card`。这样拖进 toolbar 仍然是 `shortcut`，不破坏「角色由上下文派生」。
- 不提供右键菜单；形态按钮是可见入口。
- 形态尺寸是默认值，不是硬约束；后续如果要“按尺寸自动变形”，可以在 `noteFormOf` 之外加 `auto`，但这轮没有做。

## 连接短语的形态（2026-12-15）

连接短语节点（owner `relation`）也有自己的形态，存在 `data.form`，与笔记的 `data.form` 分开：

| 形态 | 默认尺寸 | 外观 |
|---|---|---|
| `pill` | 自适应宽度 × 34 | 默认的低对比度胶囊，左侧 accent 竖线 |
| `tag` | 自适应宽度 × 28 | 更紧凑的标签，角标更小 |
| `card` | 220 × 104 | 关系卡，带「关系」小标题和更大的文字 |

- 节点上的 `◈` 在 pill → tag → card → pill 间循环，写节点 `data.form`，并同步画布 item 尺寸；不写 md，也不改边的语义。
- 关系节点插入后直接进入内联编辑：输入框取代内容并选中默认的「关系」；Enter / 失焦提交，Esc 取消。之后双击节点仍可改标签（`double-click` 不再被当作拖拽或点击）。
- 表单校验：空标签不会写回；连接短语的改名 / 形态切换由 relation 协议与节点数据驱动。
- 形态是 Data；没有连接短语的节点仍由 `role` 决定布局（list 里是 row，工具栏 / 停靠栏里是 shortcut），不会因形态切换丢失连接。
