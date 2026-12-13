# Changelog

## v0.0.1-alpha — 2026-12-13

首个公开 alpha。Skein 是一个本地优先的概念地图笔记本：Markdown 是内容，`workspace.json` 是布局，界面本身也是可编辑的节点树。

### 包含

- **本地 vault**：纯 Markdown 笔记、内容寻址附件、文件历史与崩溃草稿；布局与内容分离，vault 目录可整体拷走。
- **概念地图**：画布卡片、七种笔记形态、概念连接短语节点、有向边、缩放与平移。
- **编辑器**：screen 层 desk / 浮窗 / 分栏，共享 `EditSession`（同一笔记多视图共享 buffer、undo、dirty），Live Preview，按需加载 CodeMirror 与 KaTeX。
- **Markdown**：GFM 表格 / 任务 / 删除线、脚注、KaTeX、Mermaid、callout、图片与笔记 / 标题 / 块嵌入。
- **界面**：`@skein/plugin-appearance` 主题与字体、`@skein/plugin-i18n` 中英文、`@skein/plugin-search` 搜索、`@skein/plugin-settings` 设置。
- **安装包**：Linux x64 `deb` 与 Windows x64 NSIS；构建步骤见 [发布与安装包](docs/release.md)。
- **演示 vault**：`vaults/calculus/`，28 篇笔记、10 个连接短语、37 条边，覆盖极限、导数、积分、级数、多元与微分方程。
- **浏览器演示**：`pnpm dev` 后打开 `/?vault=calculus&no-intro` 直接载入演示 vault。
- **测试**：183 个 Vitest 测试；Rust host 另有 `cargo test`。
- **修复**：拖动概念卡片或连接短语时，连线实时跟随，不再等松手后才更新。

### 已知限制

- 同步、账户、协作、移动端尚未实现。
- 演示地图按 1440 × 900 设计，小窗口需要缩放或平移。
- Windows 安装包链路已配置，仍建议在原生 Windows 实机上完整跑一遍 NSIS 打包。
