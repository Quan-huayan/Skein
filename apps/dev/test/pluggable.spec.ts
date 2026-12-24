import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle'

interface OptionalPlugin {
  id: string
  label: string
  command?: [plugin: string, name: string]
}

interface HotSwapPlugin extends OptionalPlugin {
  service?: string
  section?: string
}

const OPTIONAL_PLUGINS: OptionalPlugin[] = [
  { id: 'command-palette', label: '命令面板', command: ['commands', 'palette'] },
  { id: 'help', label: '帮助', command: ['help', 'open'] },
  { id: 'label', label: '标签', command: ['label', 'open'] },
  { id: 'entry', label: '入口', command: ['entry', 'open'] },
  { id: 'search', label: '搜索', command: ['search', 'open'] },
  { id: 'organize', label: '视图与整理', command: ['organize', 'open'] },
  { id: 'status', label: '状态栏' },
  { id: 'export-pdf', label: '导出 PDF', command: ['export-pdf', 'pdf'] },
]

let app: BootedApp | null = null
let host: HTMLElement | null = null

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

const hasCommand = (plugin: string, name: string): boolean =>
  app?.ctx.commands.contributions('topbar').some((entry) => entry.ref.plugin === plugin && entry.ref.name === name) ??
  false
const hasSection = (id: string): boolean =>
  app?.ctx.settings.sections().some((section) => section.id === id) ?? false

afterEach(async () => {
  app?.ctx.workbench?.unmount()
  host?.remove()
  host = null
  await app?.dispose()
  app = null
  document.body.replaceChildren()
})

describe('插件可插拔', () => {
  it('扩展插件默认关闭，核心插件与命令仍在', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    for (const item of OPTIONAL_PLUGINS) {
      expect(app.plugins.find((plugin) => plugin.id === item.id), item.id).toMatchObject({
        required: false,
        enabled: false,
        label: item.label,
      })
    }
    expect(app.plugins.filter((plugin) => plugin.required)).toHaveLength(17)
    expect(app.plugins.filter((plugin) => !plugin.required)).toHaveLength(13)
    // 默认关闭时，可选插件自己的命令、服务都不出现。
    for (const item of OPTIONAL_PLUGINS) {
      if (!item.command) continue
      expect(hasCommand(...item.command), `${item.id} 命令`).toBe(false)
    }
    for (const service of ['labels', 'entryNodes', 'noteSearch', 'status']) {
      expect(app.ctx.get(service, false), service).toBeUndefined()
    }
    expect(app.ctx.get('workbench', false)).toBeDefined()
    expect(app.ctx.get('pointer', false)).toBeDefined()
    expect(app.ctx.get('stage', false)).toBeDefined()
    expect(app.ctx.get('noteNodes', false)).toBeDefined()

    const shell = readFileSync(resolve(process.cwd(), 'apps/dev/src/main.ts'), 'utf8')
    expect(shell).not.toMatch(/app\.ctx\.(labels|entryNodes)\b/)
  })

  it('扩展插件全部停用后仍能启动；待办 / 日程不依赖状态栏', async () => {
    const fs = memoryFs({})
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    // 待办 / 日程也是扩展插件；主动启用，验证没有 status 也能独立工作。
    await app.ctx.settings.set('plugin.todos', true)
    await app.ctx.settings.set('plugin.schedule', true)
    await waitFor(() => app!.ctx.get('todos', false) !== undefined && app!.ctx.get('schedule', false) !== undefined)
    expect(app.ctx.get('status', false)).toBeUndefined()
    for (const item of OPTIONAL_PLUGINS) {
      expect(app.plugins.find((plugin) => plugin.id === item.id), item.id).toMatchObject({
        required: false,
        enabled: false,
      })
      if (!item.command) continue
      expect(hasCommand(...item.command), `${item.id} 已停用`).toBe(false)
    }
    for (const service of ['labels', 'entryNodes', 'noteSearch', 'status']) {
      expect(app.ctx.get(service, false), service).toBeUndefined()
    }
    expect(app.ctx.get('workbench', false)).toBeDefined()
    expect(app.ctx.get('noteNodes', false)).toBeDefined()
  })

  it('停用 label / entry 后节点保留为未解释，画布显示占位', async () => {
    const nodes = {
      version: 1,
      nodes: [
        { id: 'label-1', owner: 'label', data: { kind: 'label', text: 'Alpha' } },
        {
          id: 'entry-1',
          owner: 'entry',
          data: {
            kind: 'entry',
            title: 'Notion',
            icon: 'N',
            tone: 'accent',
            action: { kind: 'url', url: 'https://www.notion.so/' },
          },
        },
        {
          id: 'canvas-1',
          owner: 'workbench',
          data: {
            kind: 'canvas',
            items: [
              { node: 'label-1', x: 100, y: 100 },
              { node: 'entry-1', x: 320, y: 100 },
            ],
            camera: { x: 0, y: 0, zoom: 1 },
          },
        },
      ],
    }
    const fs = memoryFs({ '.skein/nodes.json': JSON.stringify(nodes) })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.settings.set('plugin.label', false)
    await app.ctx.settings.set('plugin.entry', false)
    await app.dispose()
    app = null

    app = await boot({ host: { fs, store }, bundle })
    expect(app.ctx.nodes.get('label-1')).toMatchObject({ owner: 'label', data: { kind: 'label', text: 'Alpha' } })
    expect(app.ctx.nodes.get('entry-1')?.owner).toBe('entry')
    expect(app.ctx.protocols.resolve(app.ctx.nodes.get('label-1')!)).toBeNull()
    expect(app.ctx.protocols.resolve(app.ctx.nodes.get('entry-1')!)).toBeNull()

    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.workbench.mount(host)
    await waitFor(() => host!.querySelectorAll('.skein-workbench-missing').length === 2)
    expect(app.ctx.nodes.list('label')).toHaveLength(1)
    expect(app.ctx.nodes.list('entry')).toHaveLength(1)
  })

  it('label / entry 的顶栏命令由插件自己创建节点并放置', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    await app.ctx.settings.set('plugin.label', true)
    await app.ctx.settings.set('plugin.entry', true)
    await waitFor(() => hasCommand('label', 'open'))
    await app.ctx.commands.run({ plugin: 'label', name: 'open' })
    expect(document.querySelector('.skein-popover[data-kind="label"]')).not.toBeNull()
    await app.ctx.commands.run({ plugin: 'entry', name: 'open' })
    expect(document.querySelector('.skein-popover[data-kind="label"]')).toBeNull()
    expect(document.querySelector('.skein-popover[data-kind="entry"]')).not.toBeNull()
    await app.ctx.commands.run({ plugin: 'label', name: 'open' })
    expect(document.querySelector('.skein-popover[data-kind="entry"]')).toBeNull()
    const labelForm = document.querySelector<HTMLElement>('.skein-popover[data-kind="label"]')
    expect(labelForm).not.toBeNull()
    labelForm!.querySelector<HTMLInputElement>('input')!.value = '插件创建的标签'
    labelForm!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await waitFor(() => app!.ctx.nodes.list('label').some((node) => (node.data as { text?: string }).text === '插件创建的标签'))
    expect(app.ctx.workbench.items().filter((item) => app!.ctx.nodes.get(item.node)?.owner === 'label')).toHaveLength(1)

    await waitFor(() => hasCommand('entry', 'open'))
    await app.ctx.commands.run({ plugin: 'entry', name: 'open' })
    const entryForm = document.querySelector<HTMLElement>('.skein-popover[data-kind="entry"]')
    expect(entryForm).not.toBeNull()
    const inputs = entryForm!.querySelectorAll<HTMLInputElement>('input')
    inputs[0]!.value = 'Notion'
    inputs[1]!.value = 'https://www.notion.so/'
    entryForm!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await waitFor(() => app!.ctx.nodes.list('entry').some((node) => (node.data as { title?: string }).title === 'Notion'))
    expect(app.ctx.workbench.items().filter((item) => app!.ctx.nodes.get(item.node)?.owner === 'entry')).toHaveLength(1)
  })

  it('可选插件通过设置开关热插拔，不需要重启', async () => {
    const cases: HotSwapPlugin[] = [
      { id: 'command-palette', label: '命令面板', command: ['commands', 'palette'] },
      { id: 'help', label: '帮助', command: ['help', 'open'] },
      { id: 'label', label: '标签', service: 'labels', command: ['label', 'open'] },
      { id: 'entry', label: '入口', service: 'entryNodes', command: ['entry', 'open'] },
      { id: 'search', label: '搜索', service: 'noteSearch', command: ['search', 'open'] },
      { id: 'organize', label: '视图与整理', command: ['organize', 'open'] },
      { id: 'status', label: '状态栏', service: 'status', section: 'status' },
      { id: 'export-pdf', label: '导出 PDF', command: ['export-pdf', 'pdf'], section: 'export' },
      { id: 'todos', label: '待办', service: 'todos', command: ['todos', 'open'] },
      { id: 'schedule', label: '日程', service: 'schedule', command: ['schedule', 'open'] },
      { id: 'ai', label: 'AI 助手', service: 'ai', section: 'ai', command: ['ai', 'open'] },
      { id: 'pdf', label: 'PDF 文献', service: 'pdf', command: ['pdf', 'library'] },
      { id: 'macro', label: '宏', service: 'macro', command: ['macro', 'open'] },
    ]
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.stage.mount(host)
    const plugin = (id: string) => app!.plugins.find((entry) => entry.id === id)!
    for (const item of cases) await app.ctx.settings.set(`plugin.${item.id}`, true)

    for (const item of cases) {
      await waitFor(() => plugin(item.id).enabled)
      if (item.command) await waitFor(() => hasCommand(...item.command!))

      await app.ctx.settings.set(`plugin.${item.id}`, false)
      await waitFor(
        () =>
          !plugin(item.id).enabled &&
          (!item.command || !hasCommand(...item.command)) &&
          (!item.service || app!.ctx.get(item.service, false) === undefined) &&
          (!item.section || !hasSection(item.section)) &&
          (item.service !== 'status' || document.querySelector('.skein-statusbar') === null),
      )

      await app.ctx.settings.set(`plugin.${item.id}`, true)
      await waitFor(
        () =>
          plugin(item.id).enabled &&
          (!item.command || hasCommand(...item.command)) &&
          (!item.service || app!.ctx.get(item.service, false) !== undefined) &&
          (!item.section || hasSection(item.section)) &&
          (item.service !== 'status' || document.querySelector('.skein-statusbar') !== null),
      )
    }
  })

  it('停靠栏是 workbench 核心表面，不随 organize 插件装卸消失', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.workbench.mount(host)
    await waitFor(() => host!.querySelector('.skein-workbench-dock') !== null)
    expect(host.querySelector('.skein-workbench-dock')?.textContent).toContain('把卡片拖到这里')

    await app.ctx.settings.set('plugin.organize', true)
    await waitFor(() => hasCommand('organize', 'open'))
    await app.ctx.settings.set('plugin.organize', false)
    await waitFor(() => !hasCommand('organize', 'open'))
    expect(host.querySelector('.skein-workbench-dock')).not.toBeNull()
    await app.ctx.settings.set('plugin.organize', true)
    await waitFor(() => hasCommand('organize', 'open'))
    expect(host.querySelector('.skein-workbench-dock')).not.toBeNull()
  })

  it('label 热拔掉后画布立即退化为未解释占位，热插回后恢复', async () => {
    const nodes = {
      version: 1,
      nodes: [
        { id: 'label-1', owner: 'label', data: { kind: 'label', text: 'Hot' } },
        {
          id: 'canvas-1',
          owner: 'workbench',
          data: {
            kind: 'canvas',
            items: [{ node: 'label-1', x: 100, y: 100 }],
            camera: { x: 0, y: 0, zoom: 1 },
          },
        },
      ],
    }
    app = await boot({
      host: { fs: memoryFs({ '.skein/nodes.json': JSON.stringify(nodes) }), store: memoryStore() },
      bundle,
    })
    await app.ctx.settings.set('plugin.label', true)
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.workbench.mount(host)
    await waitFor(() => host!.querySelectorAll('.skein-label-card').length === 1)

    await app.ctx.settings.set('plugin.label', false)
    await waitFor(() => host!.querySelectorAll('.skein-label-card').length === 0)
    expect(host.querySelectorAll('.skein-workbench-missing').length).toBe(1)
    expect(app.ctx.protocols.resolve(app.ctx.nodes.get('label-1')!)).toBeNull()

    await app.ctx.settings.set('plugin.label', true)
    await waitFor(() => host!.querySelectorAll('.skein-label-card').length === 1)
    expect(host.querySelectorAll('.skein-workbench-missing').length).toBe(0)
  })

  it('热卸载插件会关闭它打开的浮层', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.stage.mount(host)
    for (const key of ['search', 'command-palette', 'ai', 'macro', 'pdf']) {
      await app.ctx.settings.set(`plugin.${key}`, true)
    }
    await waitFor(() => hasCommand('search', 'open'))
    await app.ctx.commands.run({ plugin: 'search', name: 'open' })
    await waitFor(() => document.querySelector('.skein-search') !== null)
    await app.ctx.settings.set('plugin.search', false)
    await waitFor(() => document.querySelector('.skein-search') === null)

    await waitFor(() => hasCommand('commands', 'palette'))
    await app.ctx.commands.run({ plugin: 'commands', name: 'palette' })
    await waitFor(() => document.querySelector('.skein-command-palette') !== null)
    await app.ctx.settings.set('plugin.command-palette', false)
    await waitFor(() => document.querySelector('.skein-command-palette') === null)

    await waitFor(() => hasCommand('ai', 'open'))
    await app.ctx.commands.run({ plugin: 'ai', name: 'open' })
    await waitFor(() => document.querySelector('.skein-ai-panel') !== null)
    await app.ctx.settings.set('plugin.ai', false)
    await waitFor(() => document.querySelector('.skein-ai-panel') === null)

    await waitFor(() => hasCommand('macro', 'open'))
    await app.ctx.commands.run({ plugin: 'macro', name: 'open' })
    await waitFor(() => document.querySelector('.skein-macro-panel') !== null)
    await app.ctx.settings.set('plugin.macro', false)
    await waitFor(() => document.querySelector('.skein-macro-panel') === null)

    await waitFor(() => hasCommand('pdf', 'library'))
    await app.ctx.commands.run({ plugin: 'pdf', name: 'library' })
    await waitFor(() => document.querySelector('.skein-pdf-library-panel') !== null)
    await app.ctx.settings.set('plugin.pdf', false)
    await waitFor(() => document.querySelector('.skein-pdf-library-panel') === null)
  })
})
