# 笔记节点的多形态（2026-12-11）

> 同一张笔记在画布上可以有七种呈现。形态不是类型，也不是新节点：仍然是 `(note, card)` 角色，形态存在 `node.state.card.form`，正文和身份一行不动。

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
- 连接 port、双击/单击打开笔记、拖拽、连接、搜索跳转在所有形态下都保留。
- `sticky` 用暖色底 + 右下折角；正文仍是纯文本预览，不跑 Markdown hydration。
- `folder` 用左上文件夹标签 + 摘要/路径，视觉上像一个入口而不是普通卡片。
- `node` 根据标题长度自动选形：短标题（估算宽度 ≤ 14）是 100px 圆，长标题是自适应宽度的胶囊；不是固定卡片。
- `preview` 是**纯文本预览**（去 Markdown 标记、任务变 ☑/☐、表格转成 `·` 行），不在画布上再跑一套 Markdown 渲染树；避免卡片内嵌编辑器 / hydration 的成本。
- `cover` 取正文里第一张 `![](...)` 或 `![[...]]` 图片；没有图片时用主题渐变。封面图异步通过 `assets.url()` 解析，卡片被复用/移除时会检查 `isConnected`。

## 数据与命令

```ts
// workspace.json 里的形态
{
  "type": "note",
  "ref": { "type": "note", "id": "<note-uuid>" },
  "placement": { "x": 80, "y": 80, "w": 380, "h": 320 },
  "state": { "card": { "form": "preview" } }
}
```

- 形态写入 `node.state.card.form`，不写 md，也不改 `type` / `ref`。
- 切换形态时同时把 `placement.w/h` 调到该形态的默认尺寸，保留 `x/y`；用户拖到哪，形态就在哪展开。
- 命令：`text.form`，参数 `{ id, form }`；`id` 可以是卡片节点 id，也可以是笔记 UUID（只取第一个匹配的笔记节点）。
- 形态顺序 / 尺寸 / 标签 / 图标从 `@skein/plugin-text` 导出：`NOTE_FORM_ORDER`、`NOTE_FORM_SIZES`、`NOTE_FORM_LABELS`、`NOTE_FORM_GLYPHS`；概念节点的动态尺寸用 `conceptNodeSize(title)`。
- 形态是 Data：进 `workspace.json`，重启后仍是该形态；同一份 md 在另一张卡片上可以是另一种形态。

## 实现

- `packages/plugin-text/src/service.ts`：`NoteForm`、`NOTE_FORM_SIZES`、`noteFormOf`；`(note, card)` 的 `measure` 按形态取尺寸，`renderCard` 按形态渲染。
- 形态按钮直接调 `ctx.commands.run({ plugin: 'text', name: 'form' })`，不新开组件。
- `plainPreview` 只做纯文本降级；`firstImageSource` 只找第一张图。
- 新增 4 个测试：切五种形态并同步 placement、右上角按钮循环、未知形态拒绝 / UUID 定位、概念节点短圆长胶囊。

## 边界

- 形态不是角色：不新增 `(note, compact)` 之类 adapter；父容器仍是 canvas，role 仍是 `card`。这样拖进 toolbar 仍然是 `shortcut`，不破坏「角色由上下文派生」。
- 不提供右键菜单；形态按钮是可见入口。
- 形态尺寸是默认值，不是硬约束；后续如果要“按尺寸自动变形”，可以在 `noteFormOf` 之外加 `auto`，但这轮没有做。
