/** MCP（Model Context Protocol）Streamable HTTP 客户端。 */

export interface McpServerConfig {
  id: string
  name: string
  url: string
  headers?: Record<string, string>
}

export interface McpToolDefinition {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

export class McpError extends Error {
  readonly code = 'mcp_error'
  constructor(message: string, readonly serverId?: string) {
    super(message)
    this.name = 'McpError'
  }
}

interface JsonRpcMessage {
  jsonrpc?: string
  id?: string | number | null
  result?: unknown
  error?: { code?: number; message?: string; data?: unknown }
  method?: string
  params?: unknown
}

interface HttpResult {
  messages: JsonRpcMessage[]
  headers: Headers
  status: number
}

const SSE_EVENT_SPLIT = /\r?\n\r?\n/

function parseSse(text: string): JsonRpcMessage[] {
  const messages: JsonRpcMessage[] = []
  for (const block of text.split(SSE_EVENT_SPLIT)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
      .trim()
    if (!data || data === '[DONE]') continue
    try {
      const parsed = JSON.parse(data) as JsonRpcMessage | JsonRpcMessage[]
      if (Array.isArray(parsed)) messages.push(...parsed)
      else messages.push(parsed)
    } catch {
      // 不是 JSON-RPC 的事件（例如心跳）不影响后续消息。
    }
  }
  return messages
}

function parseBody(text: string, contentType: string): JsonRpcMessage[] {
  if (!text.trim()) return []
  if (contentType.includes('text/event-stream') || text.trimStart().startsWith('event:') || text.trimStart().startsWith('data:')) {
    return parseSse(text)
  }
  try {
    const parsed = JSON.parse(text) as JsonRpcMessage | JsonRpcMessage[]
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return []
  }
}

function contentToText(result: unknown): string {
  if (result === undefined || result === null) return ''
  if (typeof result === 'string') return result
  const record = typeof result === 'object' ? (result as Record<string, unknown>) : {}
  const content = Array.isArray(record.content) ? record.content : null
  if (content) {
    const parts = content.map((entry) => {
      if (typeof entry !== 'object' || entry === null) return ''
      const item = entry as Record<string, unknown>
      if (item.type === 'text' && typeof item.text === 'string') return item.text
      if (item.type === 'image') return `[image: ${String(item.mimeType ?? 'image')}]`
      if (item.type === 'resource') {
        if (typeof item.text === 'string') return item.text
        try {
          return JSON.stringify(item.resource ?? item)
        } catch {
          return '[resource]'
        }
      }
      try {
        return JSON.stringify(item)
      } catch {
        return String(item.type ?? '')
      }
    })
    return parts.filter(Boolean).join('\n')
  }
  if (typeof record.text === 'string') return record.text
  try {
    return JSON.stringify(result)
  } catch {
    return String(result)
  }
}

/**
 * 只实现 2025-03-26 Streamable HTTP 这一种传输：POST JSON-RPC，服务端可以
 * 直接回 JSON 或回 SSE；有 Mcp-Session-Id 就带在后续请求上。
 *
 * stdio 传输需要原生宿主进程管理，浏览器 / 普通 Tauri 前端不能直接创建子进程；
 * 这一版明确留给未来的 host capability，而不是假装支持。
 */
export class McpClient {
  private sessionId: string | undefined
  private protocolVersion = '2025-03-26'
  private nextId = 1
  private initialized = false
  private tools: McpToolDefinition[] = []

  constructor(private readonly server: McpServerConfig) {}

  get toolDefinitions(): McpToolDefinition[] {
    return this.tools.map((tool) => ({ ...tool }))
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(this.initialized ? { 'MCP-Protocol-Version': this.protocolVersion } : {}),
      ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
      ...(this.server.headers ?? {}),
    }
  }

  private async post(payload: unknown, signal?: AbortSignal): Promise<HttpResult> {
    let response: Response
    try {
      response = await fetch(this.server.url, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(payload),
        ...(signal ? { signal } : {}),
      })
    } catch (error) {
      throw new McpError(
        `MCP 服务器 ${this.server.name} 无法连接：${error instanceof Error ? error.message : String(error)}`,
        this.server.id,
      )
    }
    const session = response.headers.get('mcp-session-id')
    if (session) this.sessionId = session
    const text = await response.text()
    if (!response.ok) {
      throw new McpError(
        `MCP 服务器 ${this.server.name} 返回 ${response.status}：${text.slice(0, 240)}`,
        this.server.id,
      )
    }
    return {
      messages: parseBody(text, response.headers.get('content-type') ?? ''),
      headers: response.headers,
      status: response.status,
    }
  }

  private async rpc<T>(
    method: string,
    params: Record<string, unknown> | undefined,
    signal?: AbortSignal,
  ): Promise<T> {
    const id = this.nextId++
    const result = await this.post(
      { jsonrpc: '2.0', id, method, ...(params ? { params } : {}) },
      signal,
    )
    const message = result.messages.find((entry) => entry.id === id)
    if (!message) {
      throw new McpError(
        `MCP 服务器 ${this.server.name} 没有返回 ${method} 的响应`,
        this.server.id,
      )
    }
    if (message.error) {
      throw new McpError(
        `MCP ${method} 失败：${message.error.message ?? '未知错误'}`,
        this.server.id,
      )
    }
    return message.result as T
  }

  private async notify(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<void> {
    await this.post({ jsonrpc: '2.0', method, params }, signal)
  }

  async initialize(signal?: AbortSignal): Promise<void> {
    if (this.initialized) return
    const result = await this.rpc<Record<string, unknown>>(
      'initialize',
      {
        protocolVersion: this.protocolVersion,
        capabilities: {},
        clientInfo: { name: 'Skein', version: '0.0.1' },
      },
      signal,
    )
    if (typeof result?.protocolVersion === 'string' && result.protocolVersion) {
      this.protocolVersion = result.protocolVersion
    }
    await this.notify('notifications/initialized', {}, signal).catch(() => undefined)
    this.initialized = true
  }

  async listTools(signal?: AbortSignal): Promise<McpToolDefinition[]> {
    await this.initialize(signal)
    const tools: McpToolDefinition[] = []
    let cursor: string | undefined
    for (let page = 0; page < 20; page += 1) {
      const result = await this.rpc<Record<string, unknown>>(
        'tools/list',
        cursor ? { cursor } : {},
        signal,
      )
      const list = Array.isArray(result.tools) ? result.tools : []
      for (const entry of list) {
        if (typeof entry !== 'object' || entry === null) continue
        const tool = entry as Record<string, unknown>
        if (typeof tool.name !== 'string' || !tool.name) continue
        tools.push({
          name: tool.name,
          ...(typeof tool.description === 'string' ? { description: tool.description } : {}),
          ...(typeof tool.inputSchema === 'object' && tool.inputSchema !== null
            ? { inputSchema: tool.inputSchema as Record<string, unknown> }
            : {}),
        })
      }
      const next = result.nextCursor
      if (typeof next !== 'string' || !next) break
      cursor = next
    }
    this.tools = tools
    return tools.map((tool) => ({ ...tool }))
  }

  async callTool(name: string, args: unknown, signal?: AbortSignal): Promise<string> {
    await this.initialize(signal)
    const result = await this.rpc<Record<string, unknown>>(
      'tools/call',
      {
        name,
        arguments: typeof args === 'object' && args !== null ? args : {},
      },
      signal,
    )
    const text = contentToText(result)
    if (result?.isError === true) {
      throw new McpError(text || 'MCP 工具返回错误', this.server.id)
    }
    return text
  }
}
