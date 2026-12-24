# Skein 架构

> 这是当前代码的地图：包边界、依赖方向、数据流与残余边界。公理与机制以 [design.md](design.md) 为准；节点模型见 [节点、插件与阐释协议](node-protocol.md)，舞台与表面见 [舞台与表面](stage.md)。

## 1. 包与职责

```
@skein/protocol                 types-only：Storage / Meta / Ui / Workspace / Screen / Commands / Settings 等契约
@skein/core-capability-contract types-only：Index 能力契约
@skein/host                     Tauri app + bootstrap + Fs/Store 原语
@skein/bundle                   默认 profile：17 个核心 + 13 个可选插件
@skein/plugin-storage-fs        storage provider
@skein/plugin-meta-sqlite       meta + index provider
@skein/plugin-protocols         节点归属、owner 协议路由、role 声明与节点 store
@skein/plugin-stage             舞台节点与 surface role 宿主
@skein/plugin-workbench         画布 / 列表视图、停靠栏、节点引用与连接
@skein/plugin-note              Markdown 笔记：扫描、文件变更、保存 / 历史 / 草稿 / 附件、索引
@skein/plugin-block             块引用节点
@skein/plugin-label             标签节点
@skein/plugin-entry             外部软件入口与管理面板
@skein/plugin-relation          连接短语节点与有向边
@skein/plugin-editor            Live Preview、EditSession、desk / 浮窗 / pane
@skein/plugin-text              Markdown 渲染、块定位与笔记契约库
@skein/plugin-organize          视图与整理面板、收纳槽 provider、整理 / 撤销
@skein/plugin-status            状态栏：stage surface 与状态贡献
@skein/plugin-todos             待办数据、面板与状态项
@skein/plugin-schedule          日程数据、面板与状态项
@skein/plugin-ai                API Key、Tool Use 循环、MCP 客户端与对话面板
@skein/plugin-pdf               PDF 文件 / 元数据、文献库、阅读器与 PDF 卡片
@skein/plugin-export-pdf        当前笔记的打印预览与 PDF 导出
@skein/plugin-macro             宏节点、命令节点、步骤 / 模板与模板化新建
@skein/plugin-commands          命令注册表
@skein/plugin-command-palette   命令面板
@skein/plugin-help              帮助面板
@skein/plugin-screen            唯一屏幕层：浮层栈、焦点与 toast
@skein/plugin-settings          设置分区、app-data 与设置面板
@skein/plugin-appearance        主题 / 字体 / 正文字号 token
@skein/plugin-i18n              语言与 chrome 翻译
@skein/plugin-search            读取 index 的笔记搜索
@skein/plugin-toolbar           顶部工具栏节点、命令与快捷项
@skein/plugin-markdown-view     Markdown 阅读 / 编辑对话框
@skein/plugin-pointer           指针会话与阈值拖动
```

依赖方向保持无环；`apps/dev/test/coupling.spec.ts` 守护硬 inject 与可选 `ctx.inject` 不构成服务环。`note` 不反向依赖 `editor`：打开 / 关闭走 `text.open` / `text.close` 命令。

## 2. 状态分层

| 状态 | 例子 | 位置 | 写入方 |
|---|---|---|---|
| 内容 Data | `notes/*.md`、`assets/`、`history/` | vault | note |
| 节点与布局 Data | `.skein/nodes.json`：节点、画布 items、相机、desk / view、stage items | vault | 各节点 owner |
| 设备状态 Metadata | 搜索索引、打开状态缓存、callout 折叠、设置值、相机缓存 | app-data meta | meta / 各插件 |

`.skein/nodes.json` 中的节点只存 `id / owner / data`；节点不保存 `type`、`children` 或容器语义。删除节点时，视图与引用方按 `nodes/changed` 清理；插件停用时节点保留，舞台显示未解释占位。

## 3. 内容面、视图面与舞台

- **内容节点**：note / block / label / relation / entry / pdf / macro 等，由 owner 插件声明协议。
- **视图节点**：workbench 的 canvas / list、editor 的 desk / view、toolbar、statusbar，以及设置 / 待办 / 日程 / 仓库 / AI / MCP / 导出 / PDF / 宏 / 入口面板。
- **舞台**：`stage-main` 持有表面引用与 placement；workbench、editor desk、toolbar、statusbar 和面板通过 `surface` role 挂载。几何、层级、隐藏与生命周期归舞台，内部 DOM 仍归插件。
- **屏幕层**：`ctx.screen` 只承载瞬态浮层和 toast，统一处理焦点、Esc、遮罩与关闭生命周期。

画布 items 与列表视图存节点引用；同一个内容节点可同时出现在画布、列表、工具栏或停靠栏。视图不拥有内容节点，关闭视图不删除内容。

## 4. 应用壳

`apps/dev/src/main.ts` 只做：

1. boot 默认 bundle 与 Host 原语；
2. 演示 vault / 本地 vault 初始化；
3. `stage.mount(#stage)` 与 `screen.mount(#stage)`；
4. 首次接纳说明节点：`workbench.reconcileNodes(...)`；
5. 开场与 HUD 等非工作内容；
6. 注册仓库切换与插件 / 开发者设置分区。

壳不写死顶栏、状态栏、面板或工作台。`workbench.mount` / `toolbar.mount` 仅作为内部 / 测试入口保留。

## 5. 剩余边界

- 同时挂载多个舞台 / 画布（每个独立 DOM 与几何）：多实例节点、active 切换与持久化已支持，当前同一时间渲染一个激活实例。
- `list` 仍是 workbench 根承载的视图节点，尚未成为独立 stage surface。
- 浏览器 / axe 验收目前靠人工 Playwright 脚本，未进入 CI。

## 6. 硬规则

1. Host 与 Runtime 之外，一切都是插件；没有 services / domain 分层。
2. 只有 storage 的 scope 能看到 vault fs；只有 meta 的 scope 能看到 app-data。
3. Data 自足，Metadata 可丢；bundle 只钉 package version。
