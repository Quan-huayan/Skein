# 状态栏（Cordis + Flowing UI）

`@skein/plugin-status` 不往 `document.body` 或 app 壳里塞固定 div：状态栏是 `workspace.json` 的 screen 树节点，状态项是它的子节点。

## 数据形状

```text
screenRoot
├─ desk-main
├─ toolbar-main
└─ statusbar-main          type: statusbar
   ├─ status-clock         type: status
   ├─ status-notes
   ├─ status-pdf
   ├─ status-todos
   └─ status-schedule
```

- `statusbar` 是 `statusbar` 角色的容器，accept 只有 `status`；`status` 是叶子。
- 每个状态项节点带 `state.status.id`，指向 `ctx.status.register()` 注册的贡献者；带节点 label 是 fallback 文案。
- 贡献者只提供 `{ id, label, order, render() }`；`render` 返回一个 `StatusItemHandle`（element / 可选 update / dispose）。节点由 status 插件创建、排序和移除。
- 状态栏本身、顺序和存在性都在 Data 里；把插件停用或用户删掉节点，不会留下看不见的运行时状态。

## 行为

- 首次加载创建 `statusbar-main`；之后用户删掉它就会记住 `status.installed=false`，不会每次启动强行加回来。
- 设置分区 `status`：
  - `status.visible`：只隐藏显示，不删节点；
  - 「重新安装状态栏」按钮会 `ensure(true)`。
- 命令：`status.install` / `status.remove`。
- `app/ready` 之后清理已经不存在贡献者的 `status` 子节点，处理「上次会话装了、这次插件停用了」的残留。
- 内置两个状态项：时间（每 20 秒刷新）、画布笔记数。
- 待办、日程、PDF 的贡献者也走同一个 API，可选注入 `status`；用户停用状态栏时它们仍能独立使用。

## 待办（`@skein/plugin-todos`）

- 数据在 `.skein/todos.json`（Data，随 vault 复制），不在 Meta。
- API：`ctx.todos.list/add/toggle/update/remove/subscribe`。
- 顶栏「✓ 待办」打开面板；有标题、截止日期、未完成 / 全部过滤、删除和完成切换。
- 状态项显示未完成数、今天到期数和过期数，点击打开面板。
- 命令：`todos.open`、`todos.add`、`todos.toggle`、`todos.remove`。

## 日程（`@skein/plugin-schedule`）

- 数据在 `.skein/schedule.json`（Data）；事件有标题、开始、结束、地点 / 备注。
- API：`ctx.schedule.list/upcoming/add/update/remove/subscribe`。
- 顶栏「◷ 日程」打开面板；默认显示即将到来，也可看全部；支持删除。
- 状态项显示下一项即将到来的日程，临近一小时的日程会变 warning 色。
- 命令：`schedule.open`、`schedule.add`、`schedule.remove`。

## 边界

- 当前没有提醒 / 系统通知、重复日程、ICS 导入导出或跨设备同步。
- 状态栏固定在屏幕底部；它在文档里是可删除 / 可重建的节点，但还没有拖动手柄改变位置。
- 待办和日程不做 Markdown 任务的双向同步；Markdown 里的 `- [ ]` 仍由编辑器自己维护。


## v2 状态栏（`@skein/plugin-status-v2`）

- v2 使用同一个 `StatusService` 接口和 `skein-status-chip` 贡献渲染；待办 / 日程可选注入 `status` 即可出现。
- 当前实现是 `screen` 层底部的固定条（`v2-statusbar`）；`statusbar-main` 与每个 `status-*` 状态项节点（owner `status`）写入 nodes.json，可见性、remove / ensure 与节点联动。贡献的排序、更新、注册 / 注销会同步状态项节点。
- 设置分区 `status` 提供 `status.visible` 开关；隐藏只影响显示。
- 贡献接口方法 `ensure` / `remove` / `refresh` 仍兼容旧 UI 调用方，但 v2 不持久化状态栏节点位置。
- 待办 / 日程的贡献本身是同一个：待办显示未完成数量，日程显示下一项及 warning 色。
