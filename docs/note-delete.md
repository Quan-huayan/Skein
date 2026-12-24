# 删除笔记（2026-12-13）

删除入口有两个：

- 卡片 footer 的 `✕`（hover 显示，所有形态都有；`compact` / `node` / `cover` 是右下角浮按钮）。
- 编辑器头部 `⋯` 菜单 →「删除笔记」。

两处都会先弹确认框，默认焦点在「取消」；点遮罩、Esc 都只取消，不会删。

## 删除什么

`text.delete { id, confirm: true }` 做一次清理：

1. 删除源 `.md` 文件。
2. 从节点图移除 note 节点及其引用：画布 / 列表 item、toolbar 快捷方式、editor 视图、block 节点；连接边随节点删除。
3. 删除 `history/<id>/` 历史快照。
4. 删除编辑器崩溃草稿和该笔记的 callout 折叠态。
5. 从搜索索引删除该 id。

**不会**改其它笔记的正文：如果别的 md 里还有 `[[标题]]` / `![[标题]]`，它会变成失效链接，但不会自动重写别人的文件。附件也不级联删除，因为可能被多篇笔记共享。

## 命令

```ts
// UI：弹确认框
ctx.commands.run({ plugin: 'text', name: 'delete', args: { id } })

// 自动化 / 已确认：直接删
ctx.commands.run({ plugin: 'text', name: 'delete', args: { id, confirm: true } })
```

`id` 是 note 节点 id。卡片按钮和编辑器菜单都走同一个命令，所以确认框、删除语义只有一份。

## 边界

- 笔记还在编辑器里打开时删除：先删文件，再移除 editor 节点；session dispose 不会把文件写回来。
- 正在保存的竞态：删除后 storage 的 delete 事件只触发内容刷新，不会把节点重新创建。
- 笔记文件本来就缺失：仍会清理节点、历史与索引，不会卡住。
- 删除不可撤销；历史快照也一起删。需要撤销能力的话，应该单独做 trash / restore，而不是留半套历史。

测试在 `packages/plugin-note/test/note.spec.ts` 与相关编辑器测试：文件 / 节点 / 历史 / 索引、编辑器打开时删除、确认框与卡片按钮。
