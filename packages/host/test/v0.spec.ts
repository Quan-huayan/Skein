import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryFsHost, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { Node } from '@skein/protocol'

let app: BootedApp | null = null

async function bootMemory(fs: MemoryFsHost = memoryFs(), store: MemoryStoreHost = memoryStore()) {
  app = await boot({ host: { fs, store }, bundle })
  return { app, fs, store }
}

afterEach(async () => {
  await app?.dispose()
  app = null
})

const note: Node = {
  id: 'note-1',
  type: 'note',
  ref: { type: 'note', id: '0193f0a0-0000-7000-8000-000000000001' },
  placement: { x: 120, y: 80, w: 240, h: 150 },
}

describe('V0 骨架', () => {
  it('首次运行把种子 workspace.json 写进 vault 并渲染根 canvas', async () => {
    const { app, fs } = await bootMemory()
    const raw = fs.snapshot()['workspace.json']
    expect(raw).toBeDefined()
    const seed = JSON.parse(raw ?? '{}') as { schema: number; root: string }
    expect(seed.schema).toBe(1)
    expect(seed.root).toBe('root')

    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.ui.mount(host)
    const rootEl = host.querySelector('.skein-root')
    expect(rootEl).not.toBeNull()
    expect(rootEl?.getAttribute('data-role')).toBe('canvas')
    expect(host.querySelector('canvas.skein-grid')).not.toBeNull()
    host.remove()
  })

  it('相机写 meta；重启后视角还在，doc 里没有相机', async () => {
    const fs = memoryFs()
    const store = memoryStore()
    const first = await bootMemory(fs, store)
    const host = document.createElement('div')
    document.body.appendChild(host)
    first.app.ctx.ui.mount(host)
    first.app.ctx.ui.camera('root').set({ x: -140, y: 56, zoom: 1.75 })
    await first.app.ctx.ui.flushViewState()
    await first.app.dispose()
    app = null
    host.remove()

    const viewstate = store.dump('ui').viewstate as { cameras: Record<string, unknown> }
    expect(viewstate.cameras.root).toEqual({ x: -140, y: 56, zoom: 1.75 })
    const docJson = fs.snapshot()['workspace.json'] ?? ''
    expect(docJson).not.toContain('camera')
    expect(docJson).not.toContain('viewstate')

    const second = await bootMemory(fs, store)
    const camera = second.app.ctx.ui.camera('root')
    expect(camera.x).toBe(-140)
    expect(camera.y).toBe(56)
    expect(camera.zoom).toBe(1.75)
  })

  it('删掉 meta 只丢视角，不影响 doc（A4）', async () => {
    const fs = memoryFs()
    const store = memoryStore()
    const first = await bootMemory(fs, store)
    await first.app.ctx.ui.camera('root').set({ x: 10, y: 20, zoom: 2 })
    await first.app.ctx.ui.flushViewState()
    await first.app.dispose()
    app = null

    store.reset()
    const second = await bootMemory(fs, store)
    expect(second.app.ctx.ui.camera('root').x).toBe(0)
    expect(second.app.ctx.workspace.doc().root).toBe('root')
  })

  it('apply(DocOp) 落盘，重启后节点还在', async () => {
    const fs = memoryFs()
    const store = memoryStore()
    const first = await bootMemory(fs, store)
    await first.app.ctx.workspace.apply({ op: 'place', node: note, parent: 'root' })
    await first.app.ctx.workspace.flush()
    expect(fs.snapshot()['workspace.json']).toContain('0193f0a0-0000-7000-8000-000000000001')
    await first.app.dispose()
    app = null

    const second = await bootMemory(fs, store)
    const doc = second.app.ctx.workspace.doc()
    expect(doc.nodes['note-1']?.placement).toEqual({ x: 120, y: 80, w: 240, h: 150 })
    expect(doc.nodes.root?.children).toEqual(['dock-main', 'note-1'])
  })

  it('可选插件由 plugin.<id> 开关在重启时过滤，核心插件始终开启', async () => {
    const fs = memoryFs()
    const store = memoryStore()
    const first = await bootMemory(fs, store)
    expect(first.app.plugins.find((plugin) => plugin.id === 'text')?.required).toBe(true)
    expect(first.app.plugins.find((plugin) => plugin.id === 'search')).toMatchObject({
      required: false,
      enabled: true,
    })
    expect(first.app.ctx.commands.list().some((ref) => ref.plugin === 'search')).toBe(true)

    await first.app.ctx.settings.set('plugin.search', false)
    await first.app.dispose()
    app = null

    const second = await bootMemory(fs, store)
    expect(second.app.plugins.find((plugin) => plugin.id === 'search')).toMatchObject({
      required: false,
      enabled: false,
    })
    expect(second.app.ctx.commands.list().some((ref) => ref.plugin === 'search')).toBe(false)

    await second.app.ctx.settings.set('plugin.search', true)
    await second.app.dispose()
    app = null

    const third = await bootMemory(fs, store)
    expect(third.app.ctx.commands.list().some((ref) => ref.plugin === 'search')).toBe(true)
  })

  it('写入冲突进只读，不覆盖外部改动', async () => {
    const fs = memoryFs()
    const { app } = await bootMemory(fs)
    await app.ctx.workspace.apply({ op: 'place', node: note, parent: 'root' })

    const external = JSON.stringify({ schema: 1, root: 'root', nodes: { root: { id: 'root', type: 'group', children: [] } } })
    fs.externalWrite('workspace.json', external)

    await expect(app.ctx.workspace.flush()).rejects.toMatchObject({ code: 'read_only' })
    expect(fs.snapshot()['workspace.json']).toBe(external)
    await expect(app.ctx.workspace.apply({ op: 'remove', id: 'note-1' })).rejects.toMatchObject({ code: 'read_only' })
  })

  it('损坏的 doc 进入只读占位，不覆盖文件', async () => {
    const fs = memoryFs({ 'workspace.json': '{ not json' })
    const { app } = await bootMemory(fs)
    expect(app.ctx.workspace.doc().root).toBe('root')
    await expect(app.ctx.workspace.apply({ op: 'place', node: note, parent: 'root' })).rejects.toMatchObject({
      code: 'read_only',
    })
    expect(fs.snapshot()['workspace.json']).toBe('{ not json')
    expect(await app.ctx.storage.read('workspace.json')).not.toBeNull()
  })
})
