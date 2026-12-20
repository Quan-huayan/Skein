import { Service, type Context } from 'cordis'
import type { Meta, Settings } from '@skein/protocol'
import { McpClient, McpError, type McpServerConfig, type McpToolDefinition } from './mcp.js'

export const BASE_URL_KEY = 'ai.baseUrl'
export const MODEL_KEY = 'ai.model'
export const API_KEY_KEY = 'ai.apiKey'
export const MCP_SERVERS_KEY = 'ai.mcpServers'
export const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
export const DEFAULT_MODEL = 'gpt-4o-mini'

const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/
const SERVER_ID = /^[a-z0-9][a-z0-9-]{0,47}$/i

export class AiError extends Error {
  constructor(message: string, readonly code = 'ai_error') {
    super(message)
    this.name = 'AiError'
  }
}

export interface AiTool {
  name: string
  description: string
  parameters: Record<string, unknown>
  handler(input: unknown): Promise<unknown> | unknown
}

export interface AiToolInfo {
  name: string
  description: string
  source: 'plugin' | 'mcp'
  serverId?: string
}

export interface AiToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type AiChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: AiToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string; name?: string }

export interface AiToolEvent {
  id: string
  name: string
  arguments: unknown
}

export interface AiEvent {
  type: 'assistant' | 'tool-call' | 'tool-result' | 'tool-error' | 'done'
  content?: string
  tool?: AiToolEvent
  message?: string
}

export interface AiChatInput {
  messages: AiChatMessage[]
  /** 覆盖默认 system prompt；传空字符串则不注入。 */
  system?: string
  maxSteps?: number
  signal?: AbortSignal
  onEvent?(event: AiEvent): void
}

export interface AiChatResult {
  content: string
  messages: AiChatMessage[]
  steps: number
  toolCalls: number
}

export interface AiConfig {
  baseUrl: string
  model: string
  hasApiKey: boolean
}

export interface McpRefreshResult {
  connected: number
  failed: number
  toolCount: number
  errors: Record<string, string>
}

export interface AiService {
  config(): Promise<AiConfig>
  getApiKey(): Promise<string | undefined>
  setApiKey(key: string): Promise<void>
  clearApiKey(): Promise<void>
  registerTool(tool: AiTool): () => void
  tools(): AiToolInfo[]
  toolCount(): number
  chat(input: AiChatInput): Promise<AiChatResult>
  callTool(name: string, args: unknown, signal?: AbortSignal): Promise<unknown>
  mcpServers(): Promise<McpServerConfig[]>
  addMcpServer(input: { name: string; url: string; headers?: Record<string, string>; id?: string }): Promise<McpServerConfig>
  removeMcpServer(id: string): Promise<boolean>
  refreshMcp(signal?: AbortSignal): Promise<McpRefreshResult>
  mcpErrors(): Record<string, string>
  mcpToolCount(): number
}

declare module 'cordis' {
  interface Context {
    ai: AiService
  }
}

interface OpenAiChoice {
  message?: {
    content?: string | null
    tool_calls?: AiToolCall[]
  }
}

interface OpenAiResponse {
  choices?: OpenAiChoice[]
  error?: { message?: string }
}

interface McpToolEntry {
  serverId: string
  toolName: string
  qualified: string
  definition: McpToolDefinition
}

interface JsonRpcToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

const DEFAULT_SYSTEM_PROMPT =
  "You are Skein's notebook assistant. Be concise and concrete. Use the provided tools when they help; do not invent note contents or tool results. Answer in the user's language."

const sanitizeName = (value: string): string => {
  const cleaned = value.replace(/[^a-zA-Z0-9_-]/g, '_')
  return cleaned || 'tool'
}

const isLocalUrl = (value: string): boolean => {
  try {
    const url = new URL(value)
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}

const stringifyResult = (value: unknown): string => {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/**
 * AI 服务。API Key 只写 app-data Meta；工具和执行器由插件注册；MCP 工具只是
 * 另一批按 server 命名空间化的工具，因此 Tool Use 只有一条执行路径。
 */
export class AiServiceImpl extends Service implements AiService {
  private readonly nativeTools = new Map<string, AiTool>()
  private mcpTools = new Map<string, McpToolEntry>()
  private readonly mcpClients = new Map<string, McpClient>()
  private servers: McpServerConfig[] = []
  private errors: Record<string, string> = {}
  private disposed = false

  constructor(
    ctx: Context,
    private readonly settings: Settings,
    private readonly meta: Meta,
  ) {
    super(ctx, 'ai')
  }

  async init(): Promise<void> {
    const stored = await this.meta.get<McpServerConfig[]>(MCP_SERVERS_KEY).catch(() => undefined)
    this.servers = Array.isArray(stored)
      ? stored
          .filter(
            (entry) =>
              typeof entry?.id === 'string' &&
              SERVER_ID.test(entry.id) &&
              typeof entry.name === 'string' &&
              typeof entry.url === 'string',
          )
          .map((entry) => ({
            id: entry.id,
            name: entry.name,
            url: entry.url,
            ...(entry.headers ? { headers: entry.headers } : {}),
          }))
      : []
  }

  async config(): Promise<AiConfig> {
    const [baseUrl, model, key] = await Promise.all([
      this.settings.get<string>(BASE_URL_KEY).catch(() => undefined),
      this.settings.get<string>(MODEL_KEY).catch(() => undefined),
      this.meta.get<string>(API_KEY_KEY).catch(() => undefined),
    ])
    return {
      baseUrl: baseUrl?.trim() || DEFAULT_BASE_URL,
      model: model?.trim() || DEFAULT_MODEL,
      hasApiKey: Boolean(key?.trim()),
    }
  }

  async getApiKey(): Promise<string | undefined> {
    const key = await this.meta.get<string>(API_KEY_KEY).catch(() => undefined)
    return key?.trim() || undefined
  }

  async setApiKey(key: string): Promise<void> {
    const value = key.trim()
    if (!value) {
      await this.clearApiKey()
      return
    }
    await this.meta.set(API_KEY_KEY, value)
  }

  async clearApiKey(): Promise<void> {
    await this.meta.delete(API_KEY_KEY)
  }

  registerTool(tool: AiTool): () => void {
    if (!TOOL_NAME.test(tool.name)) {
      throw new AiError(`工具名只能包含字母、数字、下划线和连字符（1–64）：${tool.name}`)
    }
    if (!tool.description.trim()) throw new AiError(`工具缺少描述：${tool.name}`)
    if (this.nativeTools.has(tool.name)) throw new AiError(`工具重复注册：${tool.name}`)
    this.nativeTools.set(tool.name, tool)
    return () => {
      if (this.nativeTools.get(tool.name) === tool) this.nativeTools.delete(tool.name)
    }
  }

  tools(): AiToolInfo[] {
    const list: AiToolInfo[] = [...this.nativeTools.values()].map((tool) => ({
      name: tool.name,
      description: tool.description,
      source: 'plugin' as const,
    }))
    for (const entry of this.mcpTools.values()) {
      list.push({
        name: entry.qualified,
        description: entry.definition.description ?? '',
        source: 'mcp',
        serverId: entry.serverId,
      })
    }
    return list
  }

  toolCount(): number {
    return this.nativeTools.size + this.mcpTools.size
  }

  private openAiTools(): JsonRpcToolDefinition[] {
    const tools: JsonRpcToolDefinition[] = []
    for (const tool of this.nativeTools.values()) {
      tools.push({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        },
      })
    }
    for (const [name, entry] of this.mcpTools) {
      tools.push({
        type: 'function',
        function: {
          name,
          description: entry.definition.description ?? `MCP tool ${entry.toolName}`,
          parameters: entry.definition.inputSchema ?? { type: 'object', properties: {} },
        },
      })
    }
    return tools
  }

  async callTool(name: string, args: unknown, signal?: AbortSignal): Promise<unknown> {
    const native = this.nativeTools.get(name)
    if (native) return native.handler(args)
    const mcp = this.mcpTools.get(name)
    if (mcp) {
      const client = this.mcpClients.get(mcp.serverId)
      if (!client) throw new McpError(`MCP 服务器 ${mcp.serverId} 未连接`, mcp.serverId)
      return client.callTool(mcp.toolName, args, signal)
    }
    throw new AiError(`未知工具：${name}`)
  }

  async chat(input: AiChatInput): Promise<AiChatResult> {
    if (this.disposed) throw new AiError('AI 插件已关闭')
    const config = await this.config()
    const apiKey = await this.getApiKey()
    if (!apiKey && !isLocalUrl(config.baseUrl)) {
      throw new AiError('还没有配置 API Key。请打开「设置 → AI」填写。', 'missing_api_key')
    }
    const endpoint = /\/chat\/completions\/?$/i.test(config.baseUrl)
      ? config.baseUrl
      : `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`
    const history: AiChatMessage[] = [...input.messages]
    const system = input.system ?? DEFAULT_SYSTEM_PROMPT
    if (system && !history.some((message) => message.role === 'system')) {
      history.unshift({ role: 'system', content: system })
    }
    const maxSteps = Math.max(1, Math.min(12, input.maxSteps ?? 6))
    const toolList = this.openAiTools()
    let steps = 0
    let toolCalls = 0
    let content = ''

    for (let step = 0; step < maxSteps; step += 1) {
      if (input.signal?.aborted) throw new AiError('已取消', 'aborted')
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`
      let response: Response
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: config.model,
            messages: history,
            ...(toolList.length > 0
              ? { tools: toolList, tool_choice: 'auto' }
              : {}),
            stream: false,
          }),
          ...(input.signal ? { signal: input.signal } : {}),
        })
      } catch (error) {
        if (input.signal?.aborted) throw new AiError('已取消', 'aborted')
        throw new AiError(
          `请求 AI 服务失败：${error instanceof Error ? error.message : String(error)}`,
          'network_error',
        )
      }
      const raw = await response.text()
      if (!response.ok) {
        let detail = raw.slice(0, 500)
        try {
          const parsed = JSON.parse(raw) as OpenAiResponse
          if (parsed.error?.message) detail = parsed.error.message
        } catch {
          // 保留原始响应片段。
        }
        throw new AiError(`AI 服务返回 ${response.status}：${detail}`, 'provider_error')
      }
      let parsed: OpenAiResponse
      try {
        parsed = JSON.parse(raw) as OpenAiResponse
      } catch {
        throw new AiError('AI 服务返回的不是 JSON', 'provider_error')
      }
      const message = parsed.choices?.[0]?.message
      if (!message) throw new AiError('AI 服务没有返回 choices[0].message', 'provider_error')
      content = message.content ?? ''
      steps += 1
      if (!message.tool_calls || message.tool_calls.length === 0) {
        history.push({ role: 'assistant', content })
        input.onEvent?.({ type: 'done', content })
        return {
          content,
          messages: history,
          steps,
          toolCalls,
        }
      }
      const calls = message.tool_calls
      const assistant: AiChatMessage = {
        role: 'assistant',
        content: content || null,
        tool_calls: calls,
      }
      history.push(assistant)
      if (content) input.onEvent?.({ type: 'assistant', content })
      for (const call of calls) {
        if (input.signal?.aborted) throw new AiError('已取消', 'aborted')
        const name = call.function?.name ?? ''
        let args: unknown = {}
        try {
          args = call.function?.arguments ? JSON.parse(call.function.arguments) : {}
        } catch {
          args = { __parseError: call.function?.arguments ?? '' }
        }
        toolCalls += 1
        input.onEvent?.({
          type: 'tool-call',
          tool: { id: call.id, name, arguments: args },
        })
        try {
          const result = await this.callTool(name, args, input.signal)
          const text = stringifyResult(result)
          history.push({
            role: 'tool',
            tool_call_id: call.id,
            name,
            content: text,
          })
          input.onEvent?.({
            type: 'tool-result',
            tool: { id: call.id, name, arguments: args },
            message: text,
          })
        } catch (error) {
          const messageText = error instanceof Error ? error.message : String(error)
          history.push({
            role: 'tool',
            tool_call_id: call.id,
            name,
            content: `Error: ${messageText}`,
          })
          input.onEvent?.({
            type: 'tool-error',
            tool: { id: call.id, name, arguments: args },
            message: messageText,
          })
        }
      }
    }
    return {
      content: content || '已达到工具调用上限，模型没有给出最终回答。',
      messages: history,
      steps,
      toolCalls,
    }
  }

  async mcpServers(): Promise<McpServerConfig[]> {
    return this.servers.map((server) => ({
      ...server,
      ...(server.headers ? { headers: { ...server.headers } } : {}),
    }))
  }

  async addMcpServer(input: {
    name: string
    url: string
    headers?: Record<string, string>
    id?: string
  }): Promise<McpServerConfig> {
    const name = input.name.trim()
    const url = input.url.trim()
    if (!name) throw new AiError('MCP 服务器名称不能为空')
    if (!/^https?:\/\//i.test(url)) throw new AiError('MCP 地址必须是 http:// 或 https://')
    try {
      new URL(url)
    } catch {
      throw new AiError('MCP 地址不是合法 URL')
    }
    const id =
      input.id?.trim() ||
      `${sanitizeName(name.toLowerCase()).replace(/_/g, '-').slice(0, 28)}-${globalThis.crypto.randomUUID().slice(0, 6)}`
    if (!SERVER_ID.test(id)) throw new AiError('MCP 服务器 id 只能包含字母、数字和连字符')
    if (this.servers.some((server) => server.id === id)) throw new AiError(`MCP 服务器 id 重复：${id}`)
    const headers = input.headers
      ? Object.fromEntries(
          Object.entries(input.headers).filter(([key, value]) => key.trim() && value.trim()),
        )
      : undefined
    const server: McpServerConfig = {
      id,
      name,
      url,
      ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
    }
    this.servers = [...this.servers, server]
    await this.saveServers()
    await this.refreshMcp()
    return { ...server, ...(server.headers ? { headers: { ...server.headers } } : {}) }
  }

  async removeMcpServer(id: string): Promise<boolean> {
    const next = this.servers.filter((server) => server.id !== id)
    if (next.length === this.servers.length) return false
    this.servers = next
    await this.saveServers()
    await this.refreshMcp()
    return true
  }

  private async saveServers(): Promise<void> {
    await this.meta.set(MCP_SERVERS_KEY, this.servers)
  }

  mcpErrors(): Record<string, string> {
    return { ...this.errors }
  }

  mcpToolCount(): number {
    return this.mcpTools.size
  }

  async refreshMcp(signal?: AbortSignal): Promise<McpRefreshResult> {
    const nextTools = new Map<string, McpToolEntry>()
    const nextClients = new Map<string, McpClient>()
    const errors: Record<string, string> = {}
    let connected = 0
    let failed = 0
    for (const server of this.servers) {
      try {
        const client = new McpClient(server)
        await client.initialize(signal)
        const definitions = await client.listTools(signal)
        connected += 1
        nextClients.set(server.id, client)
        for (const definition of definitions) {
          let name = `mcp__${sanitizeName(server.id)}__${sanitizeName(definition.name)}`
          if (name.length > 64) name = name.slice(0, 64)
          let suffix = 2
          while (nextTools.has(name)) {
            const base = name.slice(0, 58)
            name = `${base}_${suffix}`
            suffix += 1
          }
          const entry: McpToolEntry = {
            serverId: server.id,
            toolName: definition.name,
            qualified: name,
            definition,
          }
          nextTools.set(name, entry)
        }
      } catch (error) {
        failed += 1
        errors[server.id] = error instanceof Error ? error.message : String(error)
      }
    }
    this.mcpTools.clear()
    this.mcpTools = nextTools
    this.mcpClients.clear()
    for (const [id, client] of nextClients) this.mcpClients.set(id, client)
    this.errors = errors
    return { connected, failed, toolCount: this.mcpTools.size, errors }
  }

  dispose(): void {
    this.disposed = true
    this.mcpTools.clear()
    this.mcpClients.clear()
    this.nativeTools.clear()
  }
}
