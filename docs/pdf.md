# PDF 文献与导出

## 文献库（`@skein/plugin-pdf`）

目标是把 PDF 和它的元数据留在 vault 里，笔记软件不用变成另一个网盘。

- **文件**：`library/<sha256 前 10 位>-<安全文件名>.pdf`。导入时按内容哈希去重；同一个 PDF 不会重复落盘。
- **索引**：`.skein/pdfs.json`（Data，随 vault 复制）：
  - `id`、`title`、`authors[]`、`year?`、`doi?`、`tags[]`、`path`、`hash`、`addedAt`、`updatedAt`、`noteId?`。
- **卡片**：导入后在画布上放一张 `type: pdf` 的卡片（`pdfcard-<id>`），点击打开阅读器；`row` / `shortcut` 角色也已注册，可以进列表和收纳槽。
- **库面板**：顶栏「▤ 文献」；支持按标题 / 作者 / tag / DOI / 路径搜索、批量导入多个 PDF、编辑元数据、移除（二次点击确认）、打开阅读器。
- **阅读器**：在 screen overlay 里用 Blob URL + `<iframe>` 调 WebView 的 PDF 能力；提供「新窗口」和「新建笔记」。不解析页面，也不伪造文本层。
- **文献笔记**：`ctx.pdf.createNote(id)` 通过 `notes.create` 新建一篇 Markdown 笔记，预填标题、作者 / 年份 / DOI / 标签、PDF 路径和「摘要 / 笔记」空段，并把 `noteId` 写回索引。
- 服务 API：`ctx.pdf.list/get/search/importFile/importBytes/update/remove/read/createNote/subscribe`。
- 命令：`pdf.library`、`pdf.open { id }`、`pdf.create-note { id }`、`pdf.remove { id }`。
- 状态项 `pdf` 显示文献数量，点它打开文献库。

### 边界

- 阅读器依赖运行环境的 PDF 支持：Chromium / WebView2 通常内置；Linux WebKitGTK 可能需要改为 pdf.js 渲染。目前没有页面级批注、文本提取、检索高亮、引用导出或 Zotero 同步。
- 元数据以文件名为默认标题，不自动从 PDF 的 XMP / DOI 抓取；需要在库面板里填写。
- 删除文献会删 PDF 文件、索引条目和所有引用它的 PDF 卡片，但不会删除已经生成的文献笔记（笔记可能已经改过）。

## 导出 PDF（`@skein/plugin-export-pdf`）

- 顶栏「⇩ 导出 PDF」打开当前笔记的打印预览；命令参数可以显式传 `{ id }`。
- 当前笔记的来源：先看 Meta 的 `screen.state.activeFloat`，再看 `screen.activeDesk` 对应的 active tab，再扫其它 active pane；如果只打开了一个 editor，就退回到它。
- 预览先用 `renderMarkdown` 渲染，再 `hydrateMarkdown`：代码高亮、KaTeX、callout、嵌入、任务列表都在 preview 里完成；图片会从 vault 读成 data URL，不依赖外部临时地址。
- 点击「打印 / 保存为 PDF」后，构建一个独立 iframe 打印文档：复制当前样式表，附上专用的打印 CSS，设置 `@page`，再调系统打印对话框。用户选择「另存为 PDF」即可。
- 设置分区 `export` 提供 `export.paper`（A4 / Letter）。
- 打印页会隐藏复制按钮，表格 / 代码 / callout 做 page-break 规避，图片按页宽缩放；浅色打印主题，不受当前深色主题影响。

### 边界

- 这是 print-to-PDF，不是直接生成 PDF 文件；文件名由系统打印对话框决定。浏览器 / WebView 必须支持 `window.print()`。
- 只导出当前笔记，不导出整个画布、附件或整个 vault；没有页眉页脚 / 页码配置。
- 打印文档复制了当前页面所有样式表，之后如果样式规模增长，需要改成只复制相关 CSS。


## v2 导出 PDF（`@skein/plugin-export-pdf-v2`）

- 顶栏「导出 PDF」/ 命令 `export-pdf.pdf` 导出当前活跃 editor 的笔记；也可显式传 `{ id }`。没有活跃编辑器且 vault 里只有一篇笔记时，用这篇兜底。
- 复用同一套 `renderMarkdown` / `hydrateMarkdown` 与打印 CSS；预览中的图片会以 data URL 内联，note / heading / block 嵌入也会展开。
- 设置分区 `export` 提供 `export.paper`：A4 / Letter。
- 点击「打印 / 保存为 PDF」打开系统打印对话框，选择「另存为 PDF」；Tauri / WebView 需要支持 `window.print()`。
- 导出只读取内容，不改笔记；打印预览中的标题、路径和正文保留原文，不参与 i18n 翻译。
