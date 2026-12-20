import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryFsHost, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { Node, StorageEvent } from '@skein/protocol'

let app: BootedApp | null = null
let host: HTMLElement | null = null

const DOCK = 'dock-main'
const UUID = '0193f0a0-0000-7000-8000-0000000000aa'

function mount(): HTMLElement {
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.appendChild(host)
  app?.ctx.ui.mount(host)
  return host
}

function noteNode(doc = app?.ctx.workspace.doc()): Node {
  const node = Object.values(doc?.nodes ?? {}).find(
    (candidate) => candidate.ref !== undefined && 'id' in candidate.ref && candidate.ref.type === 'note',
  )
  if (!node) throw new Error('没有 note 节点')
  return node
}

async function drag(dom: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  const card = dom.querySelector<HTMLElement>('.skein-card, .skein-shortcut')
  if (!card) throw new Error('没有可拖的卡片')
  const viewport = dom.querySelector<HTMLElement>('.skein-viewport')
  if (!viewport) throw new Error('没有 viewport')
  card.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: from.x, clientY: from.y, button: 0 }))
  viewport.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: to.x, clientY: to.y }))
  viewport.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: to.x, clientY: to.y }))
  await app?.ctx.workspace.flush()
}

afterEach(async () => {
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

describe('V2 空间自由化', () => {
  it('卡片拖进 dock 变成 shortcut：doc 只改 parent，md 与 placement 不变', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n\nbody\n' })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    const before = await app.ctx.storage.read('notes/a.md')
    const beforeNode = { ...noteNode() }
    expect(beforeNode.placement).toEqual({ x: 80, y: 80, w: 240, h: 150 })

    const dom = mount()
    expect(dom.querySelectorAll('.skein-card')).toHaveLength(1)
    const dock = app.ctx.ui.absolute(DOCK)
    expect(dock).toMatchObject({ x: 24, y: 24, w: 760, h: 56 })

    await drag(dom, { x: 200, y: 155 }, { x: 400, y: 52 })

    const node = noteNode()
    expect(node.placement).toEqual(beforeNode.placement)
    expect(node.ref).toEqual(beforeNode.ref)
    expect(app.ctx.workspace.doc().nodes[DOCK]?.children).toEqual([node.id])
    expect(app.ctx.workspace.doc().nodes.root?.children).toEqual([DOCK])
    expect(dom.querySelectorAll('.skein-shortcut')).toHaveLength(1)
    expect(dom.querySelectorAll('.skein-card')).toHaveLength(0)

    const after = await app.ctx.storage.read('notes/a.md')
    expect(after?.hash).toBe(before?.hash)
    expect(dom.querySelector('.skein-shortcut')?.textContent).toContain('A')
  })

  it('重启后形态不变：形态在 doc 结构里，不在运行时', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n' })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    let dom = mount()
    await drag(dom, { x: 200, y: 155 }, { x: 400, y: 52 })
    const id = noteNode().id
    await app.dispose()

    host?.remove()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    expect(app.ctx.workspace.doc().nodes[DOCK]?.children).toEqual([id])
    expect(app.ctx.workspace.doc().nodes[id]?.placement).toEqual({ x: 80, y: 80, w: 240, h: 150 })
    dom = mount()
    expect(dom.querySelectorAll('.skein-shortcut')).toHaveLength(1)
    expect(dom.querySelectorAll('.skein-card')).toHaveLength(0)
  })

  it('拖回画布变回卡片：写新 placement，md 仍不变', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n\nbody\n' })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    const before = await app.ctx.storage.read('notes/a.md')
    const dom = mount()
    await drag(dom, { x: 200, y: 155 }, { x: 400, y: 52 })

    const shortcut = app.ctx.ui.absolute(noteNode().id)
    await drag(dom, { x: shortcut.x + 20, y: shortcut.y + 20 }, { x: 700, y: 400 })

    const node = noteNode()
    expect(app.ctx.workspace.doc().nodes.root?.children).toContain(node.id)
    expect(app.ctx.workspace.doc().nodes[DOCK]?.children).toEqual([])
    expect(node.placement).toMatchObject({ x: 680, y: 380, w: 240, h: 150 })
    expect(dom.querySelectorAll('.skein-card')).toHaveLength(1)
    expect(dom.querySelectorAll('.skein-shortcut')).toHaveLength(0)
    const after = await app.ctx.storage.read('notes/a.md')
    expect(after?.hash).toBe(before?.hash)
  })

  it('角色不写进 doc：JSON 里没有 role 字段', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n' })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    const dom = mount()
    await drag(dom, { x: 200, y: 155 }, { x: 400, y: 52 })
    const raw = fs.snapshot()['workspace.json'] ?? ''
    expect(raw).not.toContain('"role"')
    expect(raw).toContain(DOCK)
  })

  it('P2：首次铺卡中断后可对账补完', async () => {
    const brokenDoc = {
      schema: 1,
      root: 'root',
      nodes: {
        root: { id: 'root', type: 'group', children: [DOCK] },
        [DOCK]: { id: DOCK, type: 'dock', children: [], placement: { x: 24, y: 24, w: 760, h: 56 } },
      },
    }
    const fs = memoryFs({
      'notes/a.md': '# A\n',
      'workspace.json': JSON.stringify(brokenDoc),
      '.skein/ids.json': JSON.stringify({ version: 1, notes: { [UUID]: { path: 'notes/a.md' } } }),
    })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    expect(noteNode().ref).toMatchObject({ id: UUID })
    expect(JSON.parse(fs.snapshot()['.skein/ids.json'] ?? '{}').seeded).toBe(true)
  })

  it('P2：seeded 之后不自动补卡（A3 用户删卡不复活）', async () => {
    const fs = memoryFs({
      'notes/a.md': '# A\n',
      'workspace.json': JSON.stringify({
        schema: 1,
        root: 'root',
        nodes: {
          root: { id: 'root', type: 'group', children: [DOCK] },
          [DOCK]: { id: DOCK, type: 'dock', children: [], placement: { x: 24, y: 24, w: 760, h: 56 } },
        },
      }),
      '.skein/ids.json': JSON.stringify({ version: 1, notes: { [UUID]: { path: 'notes/a.md' } }, seeded: true }),
    })
    app = await boot({ host: { fs, store: memoryStore() }, bundle })
    await app.ctx.workspace.flush()
    expect(
      Object.values(app.ctx.workspace.doc().nodes).filter(
        (node) => node.ref !== undefined && 'id' in node.ref && node.ref.type === 'note',
      ),
    ).toHaveLength(0)
  })

  it('P2：一次新建的跨 Data 写入共享 operation id', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n' })
    app = await boot({ host: { fs, store: memoryStore() }, bundle })
    await app.ctx.workspace.flush()
    const events: StorageEvent[] = []
    const iterator = app.ctx.storage.watch('**')[Symbol.asyncIterator]()
    const collecting = (async () => {
      for (;;) {
        const next = await iterator.next()
        if (next.done) break
        events.push(next.value)
      }
    })()

    await app.ctx.commands.run({ plugin: 'text', name: 'create' })
    await app.ctx.workspace.flush()
    await new Promise((resolve) => setTimeout(resolve, 50))
    await iterator.return?.()
    await collecting

    const created = events.find((event) => event.type !== 'delete' && 'path' in event && event.path.startsWith('notes/untitled-'))
    const ids = events.find((event) => event.type !== 'delete' && 'path' in event && event.path === '.skein/ids.json')
    const workspace = events.filter((event) => event.type !== 'delete' && 'path' in event && event.path === 'workspace.json').at(-1)
    expect(created?.operation).toBeTypeOf('string')
    expect(ids?.operation).toBe(created?.operation)
    expect(workspace?.operation).toBe(created?.operation)
    expect(fs.snapshot()['workspace.json']).toContain('"type": "note"')
  })

  it('悬空 ref 变占位，节点不丢', async () => {
    const fs = memoryFs({
      'workspace.json': JSON.stringify({
        schema: 1,
        root: 'root',
        nodes: {
          root: { id: 'root', type: 'group', children: [DOCK, 'n1'] },
          [DOCK]: { id: DOCK, type: 'dock', children: [], placement: { x: 24, y: 24, w: 760, h: 56 } },
          n1: {
            id: 'n1',
            type: 'note',
            ref: { type: 'note', id: 'missing-uuid' },
            placement: { x: 80, y: 80, w: 240, h: 150 },
          },
        },
      }),
      '.skein/ids.json': JSON.stringify({ version: 1, notes: {}, seeded: true }),
    })
    app = await boot({ host: { fs, store: memoryStore() }, bundle })
    await app.ctx.workspace.flush()
    const dom = mount()
    expect(dom.querySelectorAll('.skein-card-missing')).toHaveLength(1)
    expect(app.ctx.workspace.doc().nodes.n1).toBeDefined()
  })
})
