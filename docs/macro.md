# 宏系统（`@skein/plugin-macro`）

宏把「插件按钮」从一次性命令变成可复用节点：命令节点能运行、能克隆；宏节点把多个命令和 Markdown 笔记模板按顺序组合；模板可以保存进 vault，再按模板新建节点。全部仍是 Flowing UI 的 Data 节点，没有新增固定面板。

## 功能节点

- 顶栏命令会被 toolbar 物化为 `toolbar-command-*` 节点；把按钮拖到画布后成为 owner `macro` 的 command 节点，点击运行 `commands.run(ref)`。
- 命令卡片右上角 hover 会出现 `⧉` 克隆按钮，调用 `macro.clone`；克隆会复制命令引用、描述与 label，并偏移 28px。命令功能由 `@skein/plugin-commands` 提供，克隆功能由宏插件提供。
- 宏面板的「插件命令」列表也提供「放到画布」：按同一份命令贡献生成一张新的命令节点，不需要先拖顶栏按钮。

## 宏节点

```json
{
  "id": "macro-…",
  "owner": "macro",
  "data": {
    "kind": "macro",
    "name": "周报",
    "description": "...",
    "steps": [
      { "kind": "command", "command": { "plugin": "...", "name": "...", "args": {} } },
      { "kind": "note", "title": "周报 {{date}}", "source": "# {{title}}\n...", "open": true }
    ]
  }
}
```

- 宏是 owner `macro` 的普通内容节点；`name` 是名字，步骤保存在 `data.steps`。
- 运行：按顺序执行命令步骤；笔记步骤通过 note 服务新建节点并放到画布，`open: true` 时再走 `text.open`。
- 支持占位符：`{{date}}`、`{{time}}`、`{{datetime}}`、`{{title}}`。标题先展开，正文里的 `{{title}}` 使用已经展开的标题。
- 宏卡片点击即运行；hover 后 `▶` 也运行，`⧉` 克隆。克隆得到独立节点和步骤副本。
- 递归保护用运行中的宏 id 做集合；同一个宏不能在自身运行中再次进入，避免 `macro.run` 步骤造成无限循环。

## 宏面板与编辑器

- 顶栏「⌘ 宏」打开宏面板（stage surface，节点 `macro-panel`）：
  - 画布上的功能节点：运行 / 克隆；宏额外有编辑 / 存为模板；
  - 插件命令：按命令贡献列出，可「放到画布」；
  - 宏模板：按模板新建节点 / 删除模板。
- 编辑器可以改名、写说明、增删和上下移动步骤。
  - 命令步骤从当前命令贡献里选，参数以 JSON 填写；
  - 笔记步骤的标题和正文就是 Markdown 模板，可选择创建后打开。
- 编辑宏使用 `macro-editor-panel` surface，关闭保留节点 / DOM。
- 「存为模板」把宏的当前步骤写进 `.skein/macros.json`；同名模板会覆盖。模板只保存步骤与说明，不覆盖已有笔记，也不会在运行时锁定步骤。

## 命令

| 命令 | 参数 | 作用 |
|---|---|---|
| `macro.open` | — | 打开宏面板（顶栏贡献） |
| `macro.create` | `{ name? }` | 新建空宏节点 |
| `macro.run` | `{ id }` | 运行宏 / 功能节点 |
| `macro.clone` | `{ id }` | 克隆命令或宏节点 |
| `macro.update` | `{ id, name?, description?, steps? }` | 修改宏 |
| `macro.save-template` | `{ id, name? }` | 保存宏模板 |
| `macro.from-template` | `{ templateId, name? }` | 从模板新建宏节点 |
| `macro.remove-template` | `{ id }` | 删除模板 |
| `macro.place-command` | `{ plugin, name, args? }` | 把命令放到画布 |

`ctx.macro` 也暴露同样的服务方法，供其它插件组合。

## 边界

- 宏是顺序执行，没有分支、循环、条件、错误恢复或逐步骤回滚；某一步失败会停止并提示。
- 模板变量只有日期 / 时间 / 标题，没有用户输入提示。需要输入时可以在宏里放一个会打开面板的命令步骤。
- 链式运行命令节点和宏会真实修改 vault；宏没有沙箱，也没有运行前确认。
- 模板文件只记录宏步骤，不记录画布布局。
