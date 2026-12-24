# UI 能力对照与后续增强

> 旧版界面 与兼容壳已从仓库删除；当前只有节点 / 协议 / stage 这一套界面。本文记录迁移后的能力清单、收尾时补上的缺口，以及明确保留的后续增强。

## 已完成

| 领域 | 当前能力 |
| --- | --- |
| 节点内核 | 节点只存 `id / owner / data`；owner 插件提供协议，视图按 role 解释；`.skein/nodes.json` 持久化 |
| 舞台 | `stage-main` + `surface` role；workbench / editor desk / toolbar / statusbar / 面板挂载；拖动、缩放、四边停靠、位置与显隐持久化 |
| 工作台 | 画布 / 列表视图、节点引用与连接、停靠栏、收纳槽 provider、书架式整理与一次撤销、多画布与多舞台 active 切换 |
| 编辑器 | Live Preview、编辑 / 分栏 / 预览、文件历史、崩溃草稿、Undo / Redo、自动保存、附件粘贴、任务写回、callout 折叠、图片灯箱 |
| Flowing UI | 多 desk、tab、pane 拆分、拖动 / 缩放、三边停靠、拖出浮窗、tab 跨 desk / pane 拖动、共享 `EditSession` |
| 笔记 | Markdown 扫描、外部新增 / 修改 / 删除 / 重命名同步、默认形态设置、重命名 / 重绑、删除确认、嵌入、块定位 |
| 搜索 | 读取由 note 插件维护的 `index`（kind=note），标题 / 路径 / 正文匹配、分组、高亮、键盘与计数 |
| 标签 / 入口 | 标签内联改名 / 删除与引用清理；入口 card / row / shortcut、provider API、预设与入口管理面板 |
| 设置 / 外观 / 语言 | 设置分区注册与热插拔；主题 / 界面字体 / 正文字体 / 正文字号；中英文 chrome 翻译 |
| 侧栏能力 | 待办、日程、AI 对话 / MCP、PDF 文献库 / 阅读器、导出 PDF、宏与宏编辑器 |
| 顶栏 / 状态栏 | 命令贡献、拖入画布、成员重排、四边停靠；状态栏作为 stage surface 显示待办 / 日程摘要与显隐开关 |
| 窗口 / 可访问性 | 1440×900 / 760×820、深 / 浅主题、焦点与 Esc 栈、axe WCAG AA 0 violations |
| 插件生命周期 | `plugin.<id>` 即时热插拔；命令 / 协议 / 设置分区 / 面板 / surface 随插件清理，节点保留为未解释占位 |

## 收尾时补上的缺口

- **外部文件变更**：note 订阅 storage 事件并防抖处理新增 / 修改 / 删除 / 重命名；重命名保留节点 id、形态、links 与画布位置。
- **内容索引**：note 维护 `index` 的 `kind=note` 条目；搜索读取索引，不再每次全量读盘。
- **默认形态**：新增「设置 → 笔记 → 新笔记默认形态」，新建与外部新增笔记使用该默认值。
- **命令面**：补 `text.save` / `text.form` / `text.rebind`；`text.rename` / `text.delete` 保持可用。
- **入口**：补常用软件预设、入口管理面板与 `entry.panel` 命令。
- **测试**：补 stage 旧 fill 迁移、workbench 旧 list 迁移、命令 / 屏幕服务直测、应用壳接线测试。
- **文档**：补本文件，修正插件计数、状态栏模型、搜索索引、测试基线等与实现不一致之处；删除旧版界面 / 兼容入口描述。

## 明确保留的后续增强

- 同时挂载多个舞台 / 画布（每个独立 DOM 与几何）：多实例节点、active 切换与持久化已支持，当前同一时间渲染一个激活实例。
- `list` 独立为 stage surface：当前是 workbench 根承载的独立视图节点。
- `workbench.mount` / `toolbar.mount` 作为内部 / 测试入口保留；应用壳只通过协议 role 挂载表面。
- 浏览器 / axe 验收仍由人工 Playwright 脚本执行，未进入 CI。
- 旧数据兼容：编辑器 desk 的旧 pane 形状、workbench 的旧 `canvas.view`、stage 的旧 fill placement 会迁移到当前模型；不兼容更早的 `workspace.json` 节点模型。

## 回归基线

- `./node_modules/.bin/tsc -p tsconfig.check.json --noEmit`
- `./node_modules/.bin/tsc -b`
- `./node_modules/.bin/vitest run`
- `./node_modules/.bin/vite build --config apps/dev/vite.config.ts`
