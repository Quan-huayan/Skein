# AI 助手（`@skein/plugin-ai`）

AI 是独立插件：它不 import 其它插件实现，只消费 `settings` / `meta` / `workspace`，通过可选的 `notes` 注入拿到笔记内容；其它插件随时可以用 `ctx.ai.registerTool` 加入自己的工具。

## 顶栏与面板

- 顶栏「✦ AI」打开右侧对话面板；面板保留本次页面会话内的对话，关闭再打开不会丢。
- 面板里的「MCP」打开服务器管理，设置里的「AI 助手」分区也可以配置 API 和 MCP。
- 发送后，模型的每一步工具调用都会以「调用工具 … / 工具 … 返回」的 trace 出现在对话中。
- 请求失败、缺少 Key 或工具报错都显示在面板里；停止按钮会取消当前请求。

## API Key

- 设置分区 id：`ai`。
- Base URL / 模型走普通设置：`ai.baseUrl`（默认 `https://api.openai.com/v1`）和 `ai.model`（默认 `gpt-4o-mini`）。
- API Key 走 `meta` 的 `ai.apiKey`，不写 `.skein/nodes.json`、不进 vault、设置界面不回显。`ctx.ai.setApiKey()` / `clearApiKey()` / `getApiKey()` 是管理入口；`config()` 只返回 `hasApiKey`。
- 接口按 OpenAI 兼容的 `/chat/completions` 调用；本地 `localhost` / `127.0.0.1` / `::1` 的 Ollama 之类可以留空 Key。
- 这是本地桌面应用的基本管理，不是系统钥匙串；密钥以明文存在 app-data 的 meta 中，能读 profile 目录的人能读到它。

## Tool Use

`ctx.ai.registerTool({ name, description, parameters, handler })` 注册一个工具：

- 名字必须匹配 `[a-zA-Z0-9_-]{1,64}`，重复注册报错；
- `parameters` 是 OpenAI function schema 的 `parameters`；
- 一次请求最多循环 6 步（可用 `chat({ maxSteps })` 调到 12）；模型返回 `tool_calls` 后，服务执行并把结果作为 `role: tool` 消息交回模型。

插件自带三个只读笔记工具和一个新建工具：

| 工具 | 作用 |
|---|---|
| `notebook_list` | 列出当前画布上的笔记（id / title / path / nodeId） |
| `notebook_read` | 根据 note UUID 读 Markdown，最多 40k 字符 |
| `notebook_search` | 在标题和正文里找字面量，返回摘要片段 |
| `notebook_create` | 用标题和 Markdown 模板新建一篇笔记并放到画布 |

这些工具在 `notes` 服务可用时自动注册，和第三方工具共享同一条执行路径。

## MCP

- 只支持 2025-03-26 的 **Streamable HTTP**：POST JSON-RPC；服务端可以返回 JSON，也可以返回 `text/event-stream`；有 `Mcp-Session-Id` 时后续请求自动带上。
- 服务器列表保存在 app-data 的 `ai.mcpServers`；管理器可添加名称、URL 和可选 Bearer Token，移除服务器，刷新工具。
- 启动完成和添加服务器时自动刷新；每个 MCP 工具命名为 `mcp__<server>__<tool>`，进入和内置工具相同的 Tool Use 列表。
- stdio MCP 需要宿主创建子进程，当前 WebView 运行时不能直接提供；这一版没有假装支持它。如果要接本地 stdio MCP，应先加 Host capability，再由 AI 插件消费。

## 边界

- 不支持流式输出、responses API、多模态消息和供应商专属参数。
- MCP 只实现了工具；resources / prompts 还没有映射成工具。
- 对话历史只存在面板内存，刷新页面即丢失；Key 和 MCP 配置不丢。
- 工具参数完全由模型生成，调用前没有逐次确认；给会修改数据的工具授权前需要考虑这一点。
