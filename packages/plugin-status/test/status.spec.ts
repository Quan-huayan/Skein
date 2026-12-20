import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { Node } from '@skein/protocol'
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

async function bootUi(): Promise<void> {
  app = await boot({
    host: {
      fs: memoryFs({ 'notes/a.md': '# A\n' }),
      store: memoryStore(),
    },
    bundle,
  })
  await app.ctx.workspace.flush()
  dom = document.createElement('div')
  Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(dom)
  app.ctx.ui.mount(dom)
}

afterEach(async () => {
  dom?.remove()
  await app?.dispose()
  app = null
  dom = null
  document.body.replaceChildren()
})

describe('Flowing UI 状态栏', () => {
  it('状态栏是 screenRoot 下的 statusbar 节点，状态项是 status 子节点', async () => {
    await bootUi()
    const docs = app!.ctx.workspace.doc()
    const bar = Object.values(docs.nodes).find((node) => node.type === 'statusbar')
    expect(bar).toBeTruthy()
    expect(bar?.id).toBe('statusbar-main')
    const screen = docs.nodes[docs.screenRoot!]
    expect(screen?.children).toContain(bar?.id)
    await waitFor(() => document.querySelector('.skein-statusbar') !== null)
    expect(document.querySelector('.skein-statusbar .skein-statusbar-items')).not.toBeNull()
    // 内置时钟 / 笔记数走同一个注册 API。
    await waitFor(() => document.querySelectorAll('.skein-statusbar .skein-status-chip').length >= 2)
  })

  it('删除状态栏后不会在下次启动强制回来；安装命令可以恢复', async () => {
    await bootUi()
    await app!.ctx.commands.run({ plugin: 'status', name: 'remove' })
    await waitFor(() => Object.values(app!.ctx.workspace.doc().nodes).every((node) => node.type !== 'statusbar'))
    await waitFor(() => document.querySelector('.skein-statusbar') === null)
    await app!.ctx.commands.run({ plugin: 'status', name: 'install' })
    await waitFor(() => Object.values(app!.ctx.workspace.doc().nodes).some((node) => node.type === 'statusbar'))
    await waitFor(() => document.querySelector('.skein-statusbar') !== null)
  })

  it('插件注册状态项：生成节点与 DOM；注销后一并移除', async () => {
    await bootUi()
    const node = document.createElement('span')
    node.className = 'skein-status-chip'
    node.textContent = '探针 1'
    const unregister = app!.ctx.status.register({
      id: 'probe',
      label: '探针',
      order: 1,
      render: () => ({ element: node, update: () => undefined }),
    })
    await waitFor(() => app!.ctx.workspace.doc().nodes['status-probe'] !== undefined)
    const statusNode: Node | undefined = app!.ctx.workspace.doc().nodes['status-probe']
    expect(statusNode?.type).toBe('status')
    expect(statusNode?.state?.status).toEqual({ id: 'probe' })
    await waitFor(() => document.querySelector('.skein-status-chip')?.textContent === '探针 1')
    unregister()
    await waitFor(() => app!.ctx.workspace.doc().nodes['status-probe'] === undefined)
    await waitFor(() => ![...document.querySelectorAll('.skein-status-chip')].some((el) => el.textContent === '探针 1'))
  })
})
