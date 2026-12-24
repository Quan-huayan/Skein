import { afterEach, describe, expect, it, vi } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle'
import type {} from '../src/index.js'

let app: BootedApp | null = null
let dom: HTMLElement | null = null

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function bootApp(): Promise<BootedApp> {
  app = await boot({ host: { fs: memoryFs({ 'notes/a.md': '# A\n' }), store: memoryStore() }, bundle })
  await app.ctx.settings.set('plugin.ai', true)
  await waitFor(() => app!.ctx.get('ai', false) !== undefined)
  return app
}

async function bootUi(): Promise<void> {
  await bootApp()
  dom = document.createElement('div')
  Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(dom)
  app!.ctx.stage.mount(dom)
}

function jsonResponse(body: unknown, headers: Record<string, string> = {}): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json', ...headers }),
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

afterEach(async () => {
  vi.unstubAllGlobals()
  app?.ctx.stage?.unmount()
  dom?.remove()
  await app?.dispose()
  app = null
  dom = null
  document.body.replaceChildren()
})

describe('AI 插件', () => {
  it('API Key 管理：存在 app-data、不进 vault，配置只报告是否已配置', async () => {
    const instance = await bootApp()
    expect(instance.ctx.settings.sections().some((section) => section.id === 'ai')).toBe(true)
    expect((await instance.ctx.ai.config()).hasApiKey).toBe(false)
    await instance.ctx.ai.setApiKey('sk-skein-secret')
    expect(await instance.ctx.ai.getApiKey()).toBe('sk-skein-secret')
    expect((await instance.ctx.ai.config()).hasApiKey).toBe(true)
    expect(await instance.ctx.meta.get('ai.apiKey')).toBe('sk-skein-secret')
    // 密钥不应出现在任何 vault 文件里；它只走 meta/store。
    const files = await instance.ctx.storage.list('')
    expect(files.some((file) => file.path.includes('apiKey'))).toBe(false)
    await instance.ctx.ai.clearApiKey()
    expect(await instance.ctx.ai.getApiKey()).toBeUndefined()
  })

  it('Tool Use：模型先发 tool_calls，服务执行注册的工具，再把结果交回模型', async () => {
    const instance = await bootApp()
    await instance.ctx.settings.set('ai.baseUrl', 'http://localhost:11434/v1')
    await instance.ctx.settings.set('ai.model', 'test-model')
    const requests: Array<Record<string, unknown>> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        requests.push(body)
        if (requests.length === 1) {
          return jsonResponse({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'call-1',
                      type: 'function',
                      function: { name: 'echo', arguments: '{"value":42}' },
                    },
                  ],
                },
              },
            ],
          })
        }
        return jsonResponse({ choices: [{ message: { content: '最终回答' } }] })
      }),
    )
    const dispose = instance.ctx.ai.registerTool({
      name: 'echo',
      description: 'echo a value',
      parameters: { type: 'object', properties: { value: { type: 'number' } } },
      handler: (input) => ({ echoed: input }),
    })
    const seen: string[] = []
    const result = await instance.ctx.ai.chat({
      messages: [{ role: 'user', content: 'hello' }],
      onEvent: (event) => seen.push(event.type),
    })
    expect(result.content).toBe('最终回答')
    expect(result.steps).toBe(2)
    expect(result.toolCalls).toBe(1)
    expect(result.messages).toContainEqual(
      expect.objectContaining({ role: 'tool', tool_call_id: 'call-1' }),
    )
    const firstTools = requests[0]?.tools as Array<{ function: { name: string } }>
    expect(firstTools.some((tool) => tool.function.name === 'echo')).toBe(true)
    const secondMessages = requests[1]?.messages as Array<{ role: string; tool_call_id?: string }>
    expect(secondMessages.some((message) => message.role === 'tool' && message.tool_call_id === 'call-1')).toBe(true)
    expect(seen).toContain('tool-call')
    expect(seen).toContain('tool-result')
    dispose()
    expect(instance.ctx.ai.tools().some((tool) => tool.name === 'echo')).toBe(false)
  })

  it('对话面板：打开、发送并显示模型回答', async () => {
    await bootUi()
    await app!.ctx.settings.set('ai.baseUrl', 'http://localhost:11434/v1')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ choices: [{ message: { content: '你好，我是 AI' } }] })),
    )
    await app!.ctx.commands.run({ plugin: 'ai', name: 'open' })
    await waitFor(() => document.querySelector('.skein-ai-panel') !== null)
    const input = document.querySelector<HTMLTextAreaElement>('.skein-ai-composer textarea')!
    input.value = '你好'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector<HTMLButtonElement>('.skein-ai-send')!.click()
    await waitFor(() => document.querySelector('.skein-ai-log')?.textContent?.includes('你好，我是 AI') === true)
    expect(document.querySelector('.skein-ai-message.is-user')?.textContent).toContain('你好')
  })

  it('MCP：初始化、列工具、调用工具都走同一条 Tool Use 路径', async () => {
    const instance = await bootApp()
    const methodCalls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const request = JSON.parse(String(init?.body)) as {
          id?: number
          method?: string
          params?: Record<string, unknown>
        }
        methodCalls.push(request.method ?? '')
        if (request.method === 'initialize') {
          return jsonResponse(
            { jsonrpc: '2.0', id: request.id, result: { protocolVersion: '2025-03-26', capabilities: {} } },
            { 'mcp-session-id': 'session-1' },
          )
        }
        if (request.method === 'notifications/initialized') {
          return {
            ok: true,
            status: 202,
            headers: new Headers(),
            text: async () => '',
          } as unknown as Response
        }
        if (request.method === 'tools/list') {
          return jsonResponse({
            jsonrpc: '2.0',
            id: request.id,
            result: {
              tools: [
                {
                  name: 'search_docs',
                  description: 'Search docs',
                  inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
                },
              ],
            },
          })
        }
        if (request.method === 'tools/call') {
          return jsonResponse({
            jsonrpc: '2.0',
            id: request.id,
            result: { content: [{ type: 'text', text: 'found: 3' }] },
          })
        }
        return jsonResponse({ jsonrpc: '2.0', id: request.id, result: {} })
      }),
    )
    const server = await instance.ctx.ai.addMcpServer({ name: 'mock', url: 'https://mcp.test/mcp' })
    expect(server.id).toMatch(/^mock-/)
    expect(methodCalls).toContain('initialize')
    expect(methodCalls).toContain('tools/list')
    expect(instance.ctx.ai.mcpToolCount()).toBe(1)
    const tool = instance.ctx.ai.tools().find((entry) => entry.source === 'mcp')
    expect(tool?.name).toMatch(/^mcp__/)
    const result = await instance.ctx.ai.callTool(tool!.name, { q: 'skein' })
    expect(result).toBe('found: 3')
    expect(methodCalls).toContain('tools/call')
    const removed = await instance.ctx.ai.removeMcpServer(server.id)
    expect(removed).toBe(true)
    expect(instance.ctx.ai.mcpToolCount()).toBe(0)
  })

  it('对话 / MCP 面板是 stage surface：关闭保留节点 / DOM，插件热拔插后恢复', async () => {
    app = await boot({ host: { fs: memoryFs({ 'notes/a.md': '# A\n' }), store: memoryStore() }, bundle: bundle })
    await app.ctx.settings.set('plugin.ai', true)
    await waitFor(() => app!.ctx.get('ai', false) !== undefined)
    dom = document.createElement('div')
    Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(dom)
    app.ctx.stage.mount(dom)

    await app.ctx.commands.run({ plugin: 'ai', name: 'open' })
    await waitFor(() => document.querySelector('.skein-ai-panel') !== null)
    expect(document.querySelector('.skein-screen-overlay')).toBeNull()
    expect(app.ctx.nodes.get('ai-panel')?.data).toMatchObject({ kind: 'ai-panel', open: true })
    const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="ai-panel"]')!
    const panel = wrapper.querySelector<HTMLElement>('.skein-ai-panel')!
    expect(panel.querySelector('.skein-ai-title')?.textContent).toBe('AI 助手')

    wrapper.querySelector<HTMLButtonElement>('button[aria-label="关闭 AI 助手"]')!.click()
    await waitFor(() => wrapper.hidden === true)
    expect(app.ctx.nodes.get('ai-panel')).not.toBeNull()
    expect(wrapper.querySelector('.skein-ai-panel')).toBe(panel)
    await app.ctx.commands.run({ plugin: 'ai', name: 'open' })
    await waitFor(() => wrapper.hidden === false)
    expect(document.querySelector('.skein-ai-panel')).toBe(panel)

    await app.ctx.commands.run({ plugin: 'ai', name: 'mcp' })
    await waitFor(() => document.querySelector('.skein-ai-mcp-panel') !== null)
    expect(app.ctx.nodes.get('ai-mcp-panel')?.data).toMatchObject({ kind: 'ai-mcp-panel', open: true })
    const mcpWrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="ai-mcp-panel"]')!
    const mcpPanel = mcpWrapper.querySelector<HTMLElement>('.skein-ai-mcp-panel')!
    mcpWrapper.querySelector<HTMLButtonElement>('.skein-ai-mcp-close')!.click()
    await waitFor(() => mcpWrapper.hidden === true)
    expect(mcpWrapper.querySelector('.skein-ai-mcp-panel')).toBe(mcpPanel)

    await app.ctx.settings.set('plugin.ai', false)
    await waitFor(() => document.querySelector('.skein-stage-item[data-node-id="ai-panel"].is-missing') !== null)
    expect(app.ctx.nodes.get('ai-panel')?.data).toMatchObject({ open: true })
    await app.ctx.settings.set('plugin.ai', true)
    await waitFor(() => {
      const restored = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="ai-panel"]')
      return restored?.hidden === false && restored.querySelector('.skein-ai-panel') !== null
    })
  })
})
