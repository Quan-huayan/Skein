# 状态栏、待办与日程

## 状态栏（`@skein/plugin-status`）

状态栏是 stage surface，不往 `document.body` 或 app 壳里塞固定 div：`statusbar-main` 节点属于 `status` owner，通过 `surface` role 挂到舞台；状态项是 owner `status` 的节点，由贡献者渲染。

### 数据形状

```json
{
  "id": "statusbar-main",
  "owner": "status",
  "data": { "kind": "statusbar", "visible": true, "items": ["status-todos", "status-schedule"] }
}
```

- 每个状态项节点带 `kind: "status-item"`、`contributionId`、`label` 与 `order`。
- 贡献者只提供 `{ id, label, order, render() }`；`render` 返回一个 `StatusItemHandle`（element / 可选 update / dispose）。
- 节点由 status 插件创建、排序和移除；可见性、顺序与存在性都在 nodes.json 里。
- 插件停用但节点仍在时，舞台显示未解释占位；重新启用按节点状态恢复。

### 行为

- `statusbar-main` 默认是底部 dock，`order` 30；可拖动、缩放、四边停靠，布局写入 `stage-main.items`。
- 设置分区 `status`：`status.visible` 只隐藏 / 显示表面，不删除节点、不卸载 DOM。
- 贡献接口：`ctx.status.register(contribution)` 返回注销函数；注册 / 注销同步状态项节点。
- 待办、日程的贡献者也走同一个 API，可选注入 `status`；用户停用状态栏时它们仍能独立使用。

## 待办（`@skein/plugin-todos`）

- 数据在 `.skein/todos.json`（Data，随 vault 复制），不在 Meta。
- API：`ctx.todos.list/add/toggle/update/remove/subscribe`。
- 顶栏「✓ 待办」打开 stage surface 面板；有标题、截止日期、未完成 / 全部过滤、删除和完成切换。
- 状态项显示未完成数、今天到期数和过期数，点击打开面板。
- 命令：`todos.open`、`todos.add`、`todos.toggle`、`todos.remove`。
- 面板关闭只隐藏节点与 DOM；插件停用后节点保留为占位，重装恢复。

## 日程（`@skein/plugin-schedule`）

- 数据在 `.skein/schedule.json`（Data）；事件有标题、开始、结束、地点 / 备注。
- API：`ctx.schedule.list/upcoming/add/update/remove/subscribe`。
- 顶栏「◷ 日程」打开 stage surface 面板；默认显示即将到来，也可看全部；支持删除。
- 状态项显示下一项即将到来的日程，临近一小时的日程会变 warning 色。
- 命令：`schedule.open`、`schedule.add`、`schedule.remove`。
- 面板关闭只隐藏节点与 DOM；插件停用后节点保留为占位，重装恢复。

## 边界

- 当前没有提醒 / 系统通知、重复日程、ICS 导入导出或跨设备同步。
- 待办和日程不做 Markdown 任务的双向同步；Markdown 里的 `- [ ]` 仍由编辑器自己维护。
