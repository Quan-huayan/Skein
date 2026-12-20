import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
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
  await app.ctx.workspace.flush()
  dom = document.createElement('div')
  Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(dom)
  app.ctx.ui.mount(dom)
  await app.ctx.ui.flushViewState()
}

afterEach(async () => {
  dom?.remove()
  await app?.dispose()
  app = null
  dom = null
  document.body.replaceChildren()
})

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
    expect(app!.ctx.workspace.doc().nodes['status-todos']?.type).toBe('status')
    await app!.ctx.todos.toggle(todo.id, true)
    expect(app!.ctx.todos.list()[0]?.done).toBe(true)
    await app!.ctx.todos.remove(todo.id)
    expect(app!.ctx.todos.list()).toHaveLength(0)
  })
})
