import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { Node, WorkspaceDoc } from '@skein/protocol'

let app: BootedApp | null = null
let host: HTMLElement | null = null

afterEach(async () => {
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

function mount(): HTMLElement {
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.appendChild(host)
  app?.ctx.ui.mount(host)
  return host
}

function bigDoc(count: number): WorkspaceDoc {
  const nodes: Record<string, Node> = { root: { id: 'root', type: 'group', children: [] } }
  const children: string[] = []
  for (let i = 0; i < count; i += 1) {
    const id = `perf-${i}`
    const col = i % 100
    const row = Math.floor(i / 100)
    nodes[id] = {
      id,
      type: 'perf',
      ref: { type: 'perf', id: `perf-${i}` },
      placement: { x: 80 + col * 280, y: 80 + row * 190, w: 240, h: 150 },
    }
    children.push(id)
  }
  nodes.root = { id: 'root', type: 'group', children }
  return { schema: 1, root: 'root', nodes }
}

describe('V4 性能', () => {
  it('10k 节点全量投影 < 0.5s，DOM 只保留视口附近', async () => {
    app = await boot({ host: { fs: memoryFs(), store: memoryStore() }, bundle })
    await app.ctx.workspace.flush()
    const ui = app.ctx.ui
    ui.registerItemType('perf', { supports: ['card'] })
    ui.registerRole('perf', 'card', {
      measure: () => ({ w: 240, h: 150 }),
      render: (_node, ctx) => {
        ctx.element.textContent = 'perf'
      },
    })
    const dom = mount()
    const doc = bigDoc(10_000)

    // 取三次全量投影的最小值，避开 CI / 并行编译导致的偶发抖动。
    const samples: number[] = []
    for (let i = 0; i < 3; i += 1) {
      const started = performance.now()
      ui.applyDoc(doc)
      samples.push(performance.now() - started)
    }
    const elapsed = Math.min(...samples)

    expect(elapsed).toBeLessThan(500)
    expect(dom.querySelectorAll('.skein-node').length).toBeLessThan(300)
    expect(dom.querySelectorAll('.skein-node').length).toBeGreaterThan(0)

    // 平移到远处后，新的可视节点会被补建。
    ui.camera('root').set({ x: -20_000, y: -10_000, zoom: 1 })
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(dom.querySelectorAll('.skein-node').length).toBeGreaterThan(0)
    expect(dom.querySelectorAll('.skein-node').length).toBeLessThan(300)
  })

  it('culling 不影响 hitTest / query 的全量几何', async () => {
    app = await boot({ host: { fs: memoryFs(), store: memoryStore() }, bundle })
    await app.ctx.workspace.flush()
    const ui = app.ctx.ui
    ui.registerItemType('perf', { supports: ['card'] })
    ui.registerRole('perf', 'card', {
      measure: () => ({ w: 240, h: 150 }),
      render: (_node, ctx) => {
        ctx.element.textContent = 'perf'
      },
    })
    mount()
    ui.applyDoc(bigDoc(1000))
    const hit = ui.hitTest({ x: 200, y: 150 })
    expect(hit).toBe('perf-0')
    expect(ui.query({ x: 0, y: 0, w: 1280, h: 800 }).length).toBeGreaterThan(0)
  })
})
