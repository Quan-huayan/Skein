import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryFsHost, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { EntityId, Node } from '@skein/protocol'

let app: BootedApp | null = null
let host: HTMLElement | null = null

const encoder = new TextEncoder()
const decoder = new TextDecoder()

async function bootVault(seed: Record<string, string> = {}): Promise<{
  app: BootedApp
  fs: MemoryFsHost
  store: MemoryStoreHost
}> {
  const fs = memoryFs(seed)
  const store = memoryStore()
  app = await boot({ host: { fs, store }, bundle })
  await app.ctx.workspace.flush()
  return { app, fs, store }
}

function mount(): HTMLElement {
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.appendChild(host)
  app?.ctx.ui.mount(host)
  return host
}

function ids(fs: MemoryFsHost): { version: number; notes: Record<EntityId, { path: string }> } {
  const raw = fs.snapshot()['.skein/ids.json']
  if (!raw) throw new Error('缺少 ids.json')
  return JSON.parse(raw) as { version: number; notes: Record<EntityId, { path: string }> }
}

function notes(doc = app?.ctx.workspace.doc()): Node[] {
  return Object.values(doc?.nodes ?? {}).filter(
    (node) => node.ref !== undefined && 'id' in node.ref && node.ref.type === 'note',
  )
}

async function waitFor(check: () => boolean, timeoutMs = 1000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

afterEach(async () => {
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

describe('V1 第一张卡片', () => {
  it('现成 md vault（无 workspace.json）自动生成种子工作区并铺卡', async () => {
    const { app, fs } = await bootVault({
      'notes/hello.md': '# Hello\n\n第一段正文。\n',
    })
    const map = ids(fs)
    expect(Object.keys(map.notes)).toHaveLength(1)
    const id = Object.keys(map.notes)[0]!
    expect(map.notes[id]?.path).toBe('notes/hello.md')

    const nodes = notes()
    expect(nodes).toHaveLength(1)
    expect(nodes[0]?.ref).toEqual({ type: 'note', id })
    expect(nodes[0]?.placement).toEqual({ x: 80, y: 80, w: 240, h: 150 })
    expect(fs.snapshot()['workspace.json']).toContain(id)

    const dom = mount()
    const card = dom.querySelector('.skein-card')
    expect(card).not.toBeNull()
    expect(card?.textContent).toContain('Hello')
    expect(card?.textContent).toContain('第一段正文。')
    expect(card?.textContent).toContain('notes/hello.md')
    expect(card?.getAttribute('data-note-id')).toBe(id)
  })

  it('笔记与节点一一对应；已有 workspace 不重新铺卡', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n' })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    const firstId = Object.keys(ids(fs).notes)[0]!
    await app.dispose()

    fs.externalWrite('notes/b.md', '# B\n')
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()

    expect(Object.keys(ids(fs).notes)).toHaveLength(2)
    expect(notes()).toHaveLength(1)
    expect(notes()[0]?.ref).toMatchObject({ id: firstId })

    const secondId = Object.keys(ids(fs).notes).find((id) => id !== firstId)!
    await app.ctx.commands.run({ plugin: 'text', name: 'place', args: { id: secondId } })
    await app.ctx.workspace.flush()
    expect(notes()).toHaveLength(2)
  })

  it('新建笔记写文件、分配 UUID、加节点；重启后位置不变', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n' })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()

    await app.ctx.commands.run({ plugin: 'text', name: 'create' })
    await app.ctx.workspace.flush()
    const files = Object.keys(fs.snapshot()).filter((path) => path.startsWith('notes/'))
    expect(files).toHaveLength(2)
    expect(Object.keys(ids(fs).notes)).toHaveLength(2)
    expect(notes()).toHaveLength(2)

    const dom = mount()
    expect(dom.querySelectorAll('.skein-card')).toHaveLength(2)

    const doc = app.ctx.workspace.doc()
    const created = notes(doc).find((node) => node.id !== notes(doc)[0]?.id)
    expect(created?.placement).toBeDefined()
    if (!created?.placement) return
    const placement = created.placement
    await app.dispose()

    host?.remove()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    expect(notes().find((node) => node.id === created.id)?.placement).toEqual(placement)
  })

  it('拖动卡片 → move-intent → doc 改 placement，md 不变', async () => {
    const { app, fs } = await bootVault({ 'notes/a.md': '# A\n\nbody\n' })
    const beforeFile = fs.snapshot()['notes/a.md']
    const dom = mount()
    const card = dom.querySelector<HTMLElement>('.skein-card')
    const viewport = dom.querySelector<HTMLElement>('.skein-viewport')
    expect(card).not.toBeNull()
    expect(viewport).not.toBeNull()

    card!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100, button: 0 }))
    viewport!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 320, clientY: 260 }))
    viewport!.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 320, clientY: 260 }))

    await app.ctx.workspace.flush()
    const moved = notes()[0]!
    expect(moved.placement?.x).toBe(300)
    expect(moved.placement?.y).toBe(240)
    expect(fs.snapshot()['notes/a.md']).toBe(beforeFile)
  })

  it('app 内重命名：UUID 不变，卡片仍指向同一 note', async () => {
    const { app, fs } = await bootVault({ 'notes/a.md': '# Old\n\nbody\n' })
    const id = Object.keys(ids(fs).notes)[0]!
    await app.ctx.commands.run({ plugin: 'text', name: 'rename', args: { id, to: 'notes/renamed.md' } })
    await app.ctx.workspace.flush()

    expect(fs.snapshot()['notes/a.md']).toBeUndefined()
    expect(fs.snapshot()['notes/renamed.md']).toBe('# Old\n\nbody\n')
    expect(ids(fs).notes[id]?.path).toBe('notes/renamed.md')
    expect(notes()[0]?.ref).toMatchObject({ id })
    expect(notes()[0]?.placement).toEqual({ x: 80, y: 80, w: 240, h: 150 })

    const dom = mount()
    expect(dom.querySelector('.skein-card')?.textContent).toContain('notes/renamed.md')
  })

  it('外部重命名：卡片变占位；手动重绑后恢复（P1 默认）', async () => {
    const { app, fs } = await bootVault({ 'notes/a.md': '# Old\n\nbody\n' })
    const oldId = Object.keys(ids(fs).notes)[0]!
    const dom = mount()

    fs.externalDelete('notes/a.md')
    fs.externalWrite('notes/b.md', '# Moved\n\nnew body\n')
    await waitFor(() => Object.values(ids(fs).notes).some((entry) => entry.path === 'notes/b.md'))
    await waitFor(() => fs.snapshot()['notes/a.md'] === undefined)
    await new Promise((resolve) => setTimeout(resolve, 80))

    expect(dom.querySelector('.skein-card-missing')).not.toBeNull()
    expect(notes()[0]?.ref).toMatchObject({ id: oldId })

    await app.ctx.commands.run({ plugin: 'text', name: 'rebind', args: { id: oldId, path: 'notes/b.md' } })
    await app.ctx.workspace.flush()
    expect(ids(fs).notes[oldId]?.path).toBe('notes/b.md')
    const migrated = Object.values(ids(fs).notes).filter((entry) => entry.path === 'notes/b.md')
    expect(migrated).toHaveLength(1)

    const dom2 = mount()
    const card = dom2.querySelector('.skein-card')
    expect(card?.textContent).toContain('Moved')
    expect(card?.textContent).toContain('notes/b.md')
  })

  it('ids.json 跨重启幂等', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n' })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    const first = fs.snapshot()['.skein/ids.json']
    await app.dispose()

    app = await boot({ host: { fs, store }, bundle })
    await app.ctx.workspace.flush()
    expect(fs.snapshot()['.skein/ids.json']).toBe(first)
  })
})
