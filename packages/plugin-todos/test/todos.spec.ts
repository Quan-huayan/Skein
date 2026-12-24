import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle'
import type {} from '../src/index.js'
import type {} from '@skein/plugin-status'

let app: BootedApp | null = null
let dom: HTMLElement | null = null

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function bootUi(): Promise<void> {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
  await app.ctx.settings.set('plugin.todos', true)
  await app.ctx.settings.set('plugin.status', true)
  await waitFor(() => app!.ctx.get('todos', false) !== undefined && app!.ctx.get('status', false) !== undefined)
  dom = document.createElement('div')
  Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(dom)
  app.ctx.stage.mount(dom)
}

afterEach(async () => {
  app?.ctx.stage?.unmount()
  dom?.remove()
  await app?.dispose()
  app = null
  dom = null
  document.body.replaceChildren()
})

async function bootSurface(plugin: string): Promise<void> {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle: bundle })
  await app.ctx.settings.set(`plugin.${plugin}`, true)
  await waitFor(() => app!.ctx.get(plugin, false) !== undefined)
  dom = document.createElement('div')
  Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(dom)
  app.ctx.stage.mount(dom)
}

describe('待办插件', () => {
  it('vault 内持久化、状态栏摘要与面板联动', async () => {
    await bootUi()
    const todo = await app!.ctx.todos.add({ title: '写论文', due: '2030-01-02' })
    expect(todo.title).toBe('写论文')
    expect(todo.done).toBe(false)
    const stored = await app!.ctx.storage.read('.skein/todos.json')
    expect(stored).not.toBeNull()
    expect(new TextDecoder().decode(stored!.bytes)).toContain('写论文')
    expect(app!.ctx.todos.list()).toHaveLength(1)
    // 状态栏的待办项是 status 子节点，点状态项只打开面板。
    await app!.ctx.commands.run({ plugin: 'todos', name: 'open' })
    await waitFor(() => document.querySelector('.skein-todos-panel') !== null)
    expect(document.querySelector('.skein-todos-panel')?.textContent).toContain('写论文')
    expect(app!.ctx.nodes.get('status-todos')?.owner).toBe('status')
    await app!.ctx.todos.toggle(todo.id, true)
    expect(app!.ctx.todos.list()[0]?.done).toBe(true)
    await app!.ctx.todos.remove(todo.id)
    expect(app!.ctx.todos.list()).toHaveLength(0)
  })

  it('面板是 stage surface：关闭保留节点 / DOM，插件热拔插后恢复', async () => {
    await bootSurface('todos')
    const ctx = app!.ctx
    await ctx.todos.add({ title: '写论文' })
    await ctx.commands.run({ plugin: 'todos', name: 'open' })
    await waitFor(() => document.querySelector('.skein-todos-panel') !== null)
    expect(ctx.nodes.get('todos-panel')?.data).toMatchObject({ kind: 'todos-panel', open: true })
    const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="todos-panel"]')!
    const panel = wrapper.querySelector<HTMLElement>('.skein-todos-panel')!
    expect(panel.textContent).toContain('写论文')
    expect(document.querySelector('.skein-screen-overlay')).toBeNull()

    wrapper.querySelector<HTMLButtonElement>('.skein-todos-close')!.click()
    await waitFor(() => wrapper.hidden === true)
    expect(ctx.nodes.get('todos-panel')).not.toBeNull()
    expect(wrapper.querySelector('.skein-todos-panel')).toBe(panel)

    await ctx.todos.open()
    await waitFor(() => wrapper.hidden === false)

    await ctx.settings.set('plugin.todos', false)
    await waitFor(() => document.querySelector('.skein-stage-item[data-node-id="todos-panel"].is-missing') !== null)
    expect(ctx.nodes.get('todos-panel')?.data).toMatchObject({ open: true })
    await ctx.settings.set('plugin.todos', true)
    await waitFor(() => document.querySelector('.skein-todos-panel') !== null)
    const restored = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="todos-panel"]')!
    expect(restored.hidden).toBe(false)
    expect(restored.querySelector('.skein-todos-panel')?.textContent).toContain('写论文')
  })
})
