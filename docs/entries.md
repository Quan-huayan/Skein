# 入口

> v2 重写中：主 app 已改用 [`@skein/plugin-entry-v2`](../packages/plugin-entry-v2/src/index.ts)，节点只存 owner/data，协议实现 card / row / shortcut 和直接 activate；provider API 保留。v2 app 暂时只有顶栏「添加入口」输入，没有旧入口面板；下面关于面板、连线和收纳槽的说明对应 legacy 插件。

入口（`@skein/plugin-entry`）把别的软件的入口变成 Skein 里的节点。它不是一个固定侧栏，也不是只能放网址的收藏夹：入口和笔记、连接短语一样，可以拖动、连线、放进收纳槽或拖进顶栏变成按钮。

> 好的软件，没有边界。Skein 不应该把别的软件挡在墙外，也不应该把它们硬塞进一个聊天框。

## 怎么用

顶栏「入口」打开面板：

- **常用软件**：飞书、钉钉、腾讯文档、Notion、GitHub、Figma、Slack、ChatGPT。点一下放到画布中央。
- **自定义入口**：填名称、一个字符图标、地址和可选说明。名称留空时用域名；地址没有协议时补 `https://`。
- **已放置**：打开 / 编辑 / 移除已经放到画布上的入口。
- 点节点就打开外部目标；编辑在面板里做。入口节点可以像概念卡片一样拖动、连线和进顶栏。

地址支持：

- `https://`、`http://` 网页；
- `mailto:`、`tel:`；
- 其他带 `://` 的 Deep Link，例如 `notion://`、`slack://`、`vscode://`、`zotero://`、`obsidian://`；
- `localhost:3000` 这类主机加端口会被当成网页，自动补 `https://`。

不会执行 `javascript:`、`data:`、`vbscript:`、`file:`、`blob:`、`about:`、`chrome:`、`view-source:`。桌面端通过宿主命令 `open_external` 交给系统，由系统决定用哪个应用打开；浏览器 harness 用新标签页打开 http(s)。

## 数据

入口是 workspace 文档里的普通节点，不是插件私有数据库：

```json
{
  "type": "entry",
  "label": "Notion",
  "state": {
    "entry": {
      "icon": "N",
      "tone": "slate",
      "description": "项目主页",
      "action": { "kind": "url", "url": "https://www.notion.so/" }
    }
  }
}
```

`label` 是标题，`state.entry.action` 是动作。`action.kind` 是入口类型；内置类型是 `url`。节点不保存任何外部状态，也不要求服务在线。

## 给它加一种入口

入口执行层是开放注册表。插件可以注入 `entries`，注册自己的动作类型，再把入口放进画布：

```ts
ctx.inject(['entries'], (sub) => {
  sub.effect(() =>
    sub.entries.registerProvider({
      kind: 'my-app',
      label: '我的软件',
      async open(action) {
        // action 是节点里的 state.entry.action
        await openMyApp(action.target)
      },
    }),
  )

  void sub.entries.add({
    title: '打开我的软件',
    icon: 'M',
    action: { kind: 'my-app', target: 'daily' },
  })
})
```

服务 API：

| 方法 | 作用 |
|---|---|
| `ctx.entries.add(draft)` | 校验动作并放到画布 |
| `ctx.entries.update(id, patch)` | 改标题 / 图标 / 说明 / 动作 |
| `ctx.entries.remove(id)` | 删入口节点和它两端的边 |
| `ctx.entries.open(id)` | 调用对应 provider |
| `ctx.entries.list()` / `get(id)` | 读取入口 |
| `ctx.entries.registerProvider({ kind, label, open })` | 注册一种入口类型，返回注销函数 |
| `ctx.entries.providers()` | 列出已注册类型 |

插件没有加载或类型未注册时，入口节点本身仍在，只是打不开；命令会 toast 出原因。这是有意的：数据自足，执行能力可以晚到。

## 命令

| 命令 | 参数 | 作用 |
|---|---|---|
| `entry.panel` | — | 打开入口面板（顶栏贡献） |
| `entry.open` | `{ id }` | 打开画布上的入口节点 |

`entry.open` 被节点点击、快捷键和宏共用。

## 边界

- **不嵌入外部窗口**：这一版解决的是入口，不是 iframe。很多软件禁止被嵌入，Tauri 里也需要单独的 WebView / 窗口策略。
- **浏览器演示不能唤起自定义协议**：浏览器页签没有系统协议处理器；`slack://`、`notion://` 等只在桌面端生效。
- **MCP 工具今天还在 AI 侧**：`@skein/plugin-ai` 的 MCP 是给模型用的 Tool Use；把 MCP 工具做成入口需要再注册一个 `kind` 并在入口动作里带服务器 / 工具 / 参数，这一版没有偷偷把两者混在一起。
- **地址是用户数据**：入口不是安全沙箱。只允许用户主动点击，不自动打开；地址校验在写入和打开时都跑一次。
- 桌面端的 `open_external` 接受任意带协议的入口（为了容纳任意软件的 Deep Link），脚本协议在 JS 和 Rust 两侧都拒绝。
