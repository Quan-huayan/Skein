import type { Context } from 'cordis'
import type { NoteService } from '@skein/plugin-note'
import { titleOfPath } from '@skein/plugin-note'
import type { NodeRecord, Workspace } from '@skein/protocol'
import type { NoteHost } from '@skein/plugin-text'
import type { PanelNodes, PanelProtocols, PanelStage } from './panel.js'
import {
  BASE_URL_KEY,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  MODEL_KEY,
  AiServiceImpl,
  type AiChatInput,
  type AiChatMessage,
  type AiChatResult,
  type AiConfig,
  type AiEvent,
  type AiService,
  type AiTool,
  type AiToolCall,
  type AiToolInfo,
  type McpRefreshResult,
} from './service.js'
import { AiPanel, McpPanel, apiKeyControl, mcpControl } from './ui.js'

export type {
  AiChatInput,
  AiChatMessage,
  AiChatResult,
  AiConfig,
  AiEvent,
  AiService,
  AiTool,
  AiToolCall,
  AiToolInfo,
  McpRefreshResult,
}
export { AiError, AiServiceImpl } from './service.js'
export { McpClient, McpError, type McpServerConfig, type McpToolDefinition } from './mcp.js'
export { AiPanel, McpPanel, apiKeyControl, mcpControl } from './ui.js'

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined

const AI_PANEL_OWNER = 'ai'
const AI_PANEL_PROTOCOL = 'ai-panel'
const AI_MCP_PROTOCOL = 'ai-mcp'

const aiPanelKind = (node: NodeRecord): 'ai-panel' | 'ai-mcp-panel' | null => {
  if (node.owner !== AI_PANEL_OWNER) return null
  if (node.data === null || typeof node.data !== 'object' || Array.isArray(node.data)) return null
  const kind = (node.data as { kind?: unknown }).kind
  return kind === 'ai-panel' || kind === 'ai-mcp-panel' ? kind : null
}

const aiSurfaceRole = (panel: AiPanel) => ({
  surface: {
    order: 68,
    placement: { kind: 'box', x: 960, y: 64, w: 480, h: 760 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 320,
      minH: 320,
    },
    dragHandle: '.skein-ai-head',
    applies: (node: NodeRecord) => aiPanelKind(node) === 'ai-panel',
  },
  a11y: () => ({ label: 'AI 助手' }),
  mount: (node: NodeRecord, context: { element: HTMLElement }) => {
    panel.attachPanel(context.element, node)
    return {
      focus: () => panel.focusPanel(),
      destroy: () => panel.detachPanel(context.element),
    }
  },
})

const mcpSurfaceRole = (panel: McpPanel) => ({
  surface: {
    order: 70,
    placement: { kind: 'box', x: 410, y: 120, w: 620, h: 600 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 360,
      minH: 300,
    },
    dragHandle: '.skein-ai-mcp-head',
    applies: (node: NodeRecord) => aiPanelKind(node) === 'ai-mcp-panel',
  },
  a11y: () => ({ label: 'MCP 服务器' }),
  mount: (node: NodeRecord, context: { element: HTMLElement }) => {
    panel.attachPanel(context.element, node)
    return {
      focus: () => panel.focusPanel(),
      destroy: () => panel.detachPanel(context.element),
    }
  },
})

/** 把笔记本内容暴露成 Tool Use；只依赖 NoteHost / Workspace，不碰别的插件实现。 */
function registerNotebookTools(service: AiService, workspace: Workspace, notes: NoteHost): Array<() => void> {
  const noteEntries = (): Array<{ id: string; nodeId: string; title: string; path: string; missing: boolean }> => {
    const doc = workspace.doc()
    const result: Array<{ id: string; nodeId: string; title: string; path: string; missing: boolean }> = []
    for (const node of Object.values(doc.nodes)) {
      if (node.type !== 'note') continue
      const ref = node.ref
      if (!ref || !('type' in ref) || ref.type !== 'note' || !('id' in ref)) continue
      const view = notes.note(ref.id)
      result.push({
        id: ref.id,
        nodeId: node.id,
        title: view?.title ?? '',
        path: view?.path ?? '',
        missing: view?.missing ?? true,
      })
    }
    return result
  }

  return [
    service.registerTool({
      name: 'notebook_list',
      description: 'List notes currently on the canvas with their title, path and note id.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 100, description: '最多返回多少篇' },
        },
        additionalProperties: false,
      },
      handler: (input) => {
        const limit = Math.max(1, Math.min(100, Number(asRecord(input).limit) || 30))
        return noteEntries().slice(0, limit)
      },
    }),
    service.registerTool({
      name: 'notebook_read',
      description: 'Read one note (by note id) as Markdown. Use notebook_list / notebook_search to find ids.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: '笔记 UUID' } },
        required: ['id'],
        additionalProperties: false,
      },
      handler: async (input) => {
        const id = asString(asRecord(input).id)
        if (!id) return { error: '缺少 id' }
        const source = await notes.readNote(id)
        if (!source) return { error: `找不到笔记：${id}` }
        return {
          id,
          title: notes.note(id)?.title ?? '',
          source: source.source.slice(0, 40_000),
          truncated: source.source.length > 40_000,
        }
      },
    }),
    service.registerTool({
      name: 'notebook_create',
      description: 'Create a new note on the canvas from a title and optional Markdown content.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '新笔记标题' },
          content: { type: 'string', description: 'Markdown 正文（可选；不传只写标题）' },
        },
        required: ['title'],
        additionalProperties: false,
      },
      handler: async (input) => {
        const record = asRecord(input)
        const title = asString(record.title)?.trim()
        if (!title) return { error: '标题不能为空' }
        const content = typeof record.content === 'string' ? record.content : `# ${title}\n\n`
        const created = await notes.create({ title, source: content })
        return { id: created.id, path: created.path }
      },
    }),
    service.registerTool({
      name: 'notebook_search',
      description: 'Search note titles and bodies for a literal query. Returns snippets and note ids.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '要搜索的文字' },
          limit: { type: 'integer', minimum: 1, maximum: 20 },
        },
        required: ['query'],
        additionalProperties: false,
      },
      handler: async (input) => {
        const query = asString(asRecord(input).query)?.trim().toLowerCase()
        if (!query) return { error: 'query 不能为空' }
        const limit = Math.max(1, Math.min(20, Number(asRecord(input).limit) || 8))
        const results: Array<{ id: string; title: string; path: string; snippet: string }> = []
        for (const entry of noteEntries()) {
          if (entry.missing) continue
          const view = notes.note(entry.id)
          if (!view) continue
          const titleMatch = view.title.toLowerCase().includes(query)
          const source = await notes.readNote(entry.id)
          if (!source) continue
          const lower = source.source.toLowerCase()
          const index = lower.indexOf(query)
          if (!titleMatch && index < 0) continue
          const start = index < 0 ? 0 : Math.max(0, index - 80)
          results.push({
            id: entry.id,
            title: view.title,
            path: view.path,
            snippet: source.source.slice(start, start + 260).replace(/\s+/g, ' ').trim(),
          })
          if (results.length >= limit) break
        }
        return results
      },
    }),
  ]
}

const notePathOf = (record: { owner: string; data: unknown }): string | null => {
  if (record.owner !== 'note' || record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) {
    return null
  }
  const data = record.data as Record<string, unknown>
  return typeof data.path === 'string' && data.path.trim() ? data.path.trim() : null
}

/** v2 笔记本工具：直接消费 note 节点与 v2 note 服务。 */
function registerV2NotebookTools(
  service: AiService,
  notes: NoteService,
  workbench: { place(nodeId: string): unknown },
): Array<() => void> {
  const entries = async (): Promise<Array<{ id: string; title: string; path: string; missing: boolean }>> => {
    const records = notes.list()
    const result: Array<{ id: string; title: string; path: string; missing: boolean }> = []
    for (const record of records) {
      const path = notePathOf(record)
      if (!path) continue
      const doc = await notes.read(record.id).catch(() => null)
      const content = doc ? await notes.cardContent(record.id).catch(() => null) : null
      result.push({
        id: record.id,
        title: content?.title ?? titleOfPath(path),
        path,
        missing: doc === null,
      })
    }
    return result
  }

  return [
    service.registerTool({
      name: 'notebook_list',
      description: 'List notes in the vault with their title, path and note id.',
      parameters: {
        type: 'object',
        properties: { limit: { type: 'integer', minimum: 1, maximum: 100, description: '最多返回多少篇' } },
        additionalProperties: false,
      },
      handler: async (input) => {
        const limit = Math.max(1, Math.min(100, Number(asRecord(input).limit) || 30))
        return (await entries()).slice(0, limit)
      },
    }),
    service.registerTool({
      name: 'notebook_read',
      description: 'Read one note (by note id) as Markdown. Use notebook_list / notebook_search to find ids.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: '笔记节点 id' } },
        required: ['id'],
        additionalProperties: false,
      },
      handler: async (input) => {
        const id = asString(asRecord(input).id)
        if (!id) return { error: '缺少 id' }
        const doc = await notes.read(id)
        if (!doc) return { error: `找不到笔记：${id}` }
        const entry = (await entries()).find((candidate) => candidate.id === id)
        return {
          id,
          title: entry?.title ?? '',
          source: doc.source.slice(0, 40_000),
          truncated: doc.source.length > 40_000,
        }
      },
    }),
    service.registerTool({
      name: 'notebook_create',
      description: 'Create a new note in the vault from a title and optional Markdown content.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '新笔记标题' },
          content: { type: 'string', description: 'Markdown 正文（可选；不传只写标题）' },
        },
        required: ['title'],
        additionalProperties: false,
      },
      handler: async (input) => {
        const record = asRecord(input)
        const title = asString(record.title)?.trim()
        if (!title) return { error: '标题不能为空' }
        const source = typeof record.content === 'string' ? record.content : `# ${title}\n\n`
        const created = await notes.create({ title, source })
        workbench.place(created.id)
        return { id: created.id, path: notePathOf(created) ?? '' }
      },
    }),
    service.registerTool({
      name: 'notebook_search',
      description: 'Search note titles and bodies for a literal query. Returns snippets and note ids.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: '要搜索的文字' }, limit: { type: 'integer', minimum: 1, maximum: 20 } },
        required: ['query'],
        additionalProperties: false,
      },
      handler: async (input) => {
        const query = asString(asRecord(input).query)?.trim().toLowerCase()
        if (!query) return { error: 'query 不能为空' }
        const limit = Math.max(1, Math.min(20, Number(asRecord(input).limit) || 8))
        const results: Array<{ id: string; title: string; path: string; snippet: string }> = []
        for (const entry of await entries()) {
          if (entry.missing || results.length >= limit) continue
          const doc = await notes.read(entry.id)
          if (!doc) continue
          const lower = doc.source.toLowerCase()
          const titleMatch = entry.title.toLowerCase().includes(query)
          const index = lower.indexOf(query)
          if (!titleMatch && index < 0) continue
          const start = index < 0 ? 0 : Math.max(0, index - 80)
          results.push({
            id: entry.id,
            title: entry.title,
            path: entry.path,
            snippet: doc.source.slice(start, start + 260).replace(/\s+/g, ' ').trim(),
          })
        }
        return results
      },
    }),
  ]
}

export const name = 'ai'
export const inject = ['settings', 'meta', 'commands', 'screen']

export async function apply(ctx: Context): Promise<void> {
  const service = new AiServiceImpl(ctx, ctx.settings, ctx.meta)
  await service.init()

  const mcpPanel = new McpPanel(service, ctx.screen)
  const panel = new AiPanel(ctx, service, mcpPanel, ctx.screen)

  ctx.inject(['nodes', 'protocols', 'stage'], (sub) => {
    const nodes = (sub as unknown as { nodes: PanelNodes }).nodes
    const protocols = (sub as unknown as { protocols: PanelProtocols }).protocols
    const stage = (sub as unknown as { stage: PanelStage }).stage
    panel.setSurfaceRuntime({ nodes, stage })
    mcpPanel.setSurfaceRuntime({ nodes, stage })
    sub.effect(() =>
      protocols.registerOwner({
        id: AI_PANEL_OWNER,
        resolve: (node) => {
          const kind = aiPanelKind(node)
          return kind === 'ai-panel' ? AI_PANEL_PROTOCOL : kind === 'ai-mcp-panel' ? AI_MCP_PROTOCOL : null
        },
      }),
    )
    sub.effect(() =>
      protocols.registerProtocol(AI_PANEL_OWNER, {
        id: AI_PANEL_PROTOCOL,
        label: 'AI 助手',
        roles: { surface: aiSurfaceRole(panel) },
      }),
    )
    sub.effect(() =>
      protocols.registerProtocol(AI_PANEL_OWNER, {
        id: AI_MCP_PROTOCOL,
        label: 'MCP 服务器',
        roles: { surface: mcpSurfaceRole(mcpPanel) },
      }),
    )
    sub.effect(() => () => {
      panel.setSurfaceRuntime(undefined)
      mcpPanel.setSurfaceRuntime(undefined)
    })
  })

  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'ai', name: 'open' },
      () => panel.open(),
      {
        label: 'AI',
        icon: '✦',
        placement: 'topbar',
        order: 50,
        description: 'AI 助手（工具调用 / MCP）',
      },
    ),
  )
  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'ai', name: 'mcp' },
      () => mcpPanel.open(),
      { label: 'MCP 服务器', icon: '⌁', order: 51 },
    ),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'ai', name: 'refresh-mcp' }, async () => {
      await service.refreshMcp()
    }),
  )

  ctx.effect(() =>
    ctx.settings.section({
      id: 'ai',
      title: 'AI 助手',
      description: 'OpenAI 兼容接口；API Key 存在 app-data，不进 vault，也不会回显。',
      order: 25,
      items: [
        {
          key: BASE_URL_KEY,
          label: 'API Base URL',
          description: '兼容 /chat/completions 的接口根地址；本地 Ollama 可留空 API Key',
          kind: 'text',
          default: DEFAULT_BASE_URL,
          placeholder: DEFAULT_BASE_URL,
        },
        {
          key: MODEL_KEY,
          label: '模型',
          description: '请求体里的 model 字段',
          kind: 'text',
          default: DEFAULT_MODEL,
          placeholder: DEFAULT_MODEL,
        },
        {
          key: 'ai.apiKey.control',
          label: 'API Key',
          description: '只保存在 app-data；可以保存 / 清除',
          control: () => apiKeyControl(service),
        },
        {
          key: 'ai.mcp.control',
          label: 'MCP 服务器',
          description: 'Streamable HTTP；工具会出现在 Tool Use 里，名称带 mcp__ 前缀',
          control: () => mcpControl(mcpPanel),
        },
      ],
    }),
  )

  // notes 是核心插件，但 AI 用可选注入，避免自定义 bundle 里没有 text 时整个 AI 起不来。
  ctx.inject(['notes', 'workspace'], (sub) => {
    sub.effect(() => {
      const disposers = registerNotebookTools(service, sub.workspace, sub.notes)
      return () => {
        for (const dispose of disposers) dispose()
      }
    })
  })

  // v2：note 节点 + workbench；旧 bundle 没有这些服务时跳过。
  ctx.inject(['noteNodes', 'workbench'], (sub) => {
    sub.effect(() => {
      const workbench = (sub as unknown as { workbench: { place(nodeId: string): unknown } }).workbench
      const disposers = registerV2NotebookTools(service, sub.noteNodes, workbench)
      return () => {
        for (const dispose of disposers) dispose()
      }
    })
  })

  ctx.on('app/ready', () => {
    // 没有配置服务器时 refreshMcp 不做网络请求。
    void service.refreshMcp().catch((error: unknown) => {
      ctx.logger.warn(`刷新 MCP 失败：${String(error)}`)
    })
  })

  // 热加载时应用已经 ready，app/ready 不会重放；插件级事件补这一次 MCP 刷新。
  ctx.on('plugins/changed', (event) => {
    if (event.id !== name || !event.enabled) return
    void service.refreshMcp().catch((error: unknown) => {
      ctx.logger.warn(`刷新 MCP 失败：${String(error)}`)
    })
  })

  ctx.effect(() => () => {
    panel.teardown()
    mcpPanel.teardown()
    service.dispose()
  })
}

export default { name, inject, apply }
