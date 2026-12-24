import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import pointer from '@skein/plugin-pointer'
import protocols from '@skein/plugin-protocols'
import storage from '@skein/plugin-storage-fs'
import workbench from '../src/index.js'

interface PersistedNode {
  id: string
  owner: string
  data: Record<string, unknown>
}

let app: BootedApp | null = null

afterEach(async () => {
  await app?.dispose()
  app = null
})

/** 用旧版 nodes.json 起一个只有 workbench 内核的 app（旧数据里 canvas 自带 view 字段）。 */
async function bootWith(nodes: unknown[]): Promise<BootedApp> {
  const seed = { version: 1, nodes }
  const booted = await boot({
    host: { fs: memoryFs({ '.skein/nodes.json': JSON.stringify(seed) }), store: memoryStore() },
    bundle: {
      name: 'workbench-legacy-test',
      entries: [
        { plugin: storage, isolate: 'fs', required: true },
        { plugin: protocols, required: true },
        { plugin: pointer, required: true },
        { plugin: workbench, required: true },
      ],
    },
  })
  app = booted
  return booted
}

async function persistedNodes(): Promise<PersistedNode[]> {
  await app!.ctx.nodes.flush()
  const stored = await app!.ctx.storage.read('.skein/nodes.json')
  expect(stored).not.toBeNull()
  const parsed = JSON.parse(new TextDecoder().decode(stored!.bytes)) as { nodes?: PersistedNode[] }
  return parsed.nodes ?? []
}

describe('workbench 旧版列表视图迁移（canvas.view = "list"）', () => {
  it('激活画布上的旧 view:"list" 迁移成独立 list 节点并激活，canvas 不再携带 view 字段', async () => {
    await bootWith([
      {
        id: 'canvas-legacy',
        owner: 'workbench',
        data: {
          kind: 'canvas',
          view: 'list',
          active: true,
          items: [{ node: 'label-1', x: 120, y: 80 }],
          camera: { x: 10, y: 20, zoom: 1.5 },
          dock: { mode: 'panel', x: 24, y: 24, w: 760, h: 56 },
        },
      },
      { id: 'label-1', owner: 'label', data: { kind: 'label', text: '旧画布上的标签' } },
    ])
    const ctx = app!.ctx
    expect(ctx.workbench.viewId).toBe('canvas-legacy')

    // 迁移后的视图状态：独立 list 节点 active，view() 读它。
    expect(ctx.workbench.view()).toBe('list')
    const list = ctx.nodes.get(ctx.workbench.listViewId)!
    expect(list.owner).toBe('workbench')
    expect(list.data).toEqual({ kind: 'list', source: 'canvas-legacy', active: true })

    // canvas 数据被规范重写：view 字段消失，items / camera / dock / active 原样保留。
    const canvas = ctx.nodes.get('canvas-legacy')!
    expect(canvas.data).toEqual({
      kind: 'canvas',
      active: true,
      items: [{ node: 'label-1', x: 120, y: 80 }],
      camera: { x: 10, y: 20, zoom: 1.5 },
      dock: { mode: 'panel', x: 24, y: 24, w: 760, h: 56 },
    })
    expect(ctx.workbench.items()).toEqual([{ node: 'label-1', x: 120, y: 80 }])

    // 迁移结果写回 nodes.json，重启（重新 boot 同一份 fs）后仍是列表视图。
    const persisted = await persistedNodes()
    expect(persisted.find((node) => node.id === 'canvas-legacy')?.data).not.toHaveProperty('view')
    expect(persisted.find((node) => node.owner === 'workbench' && node.data.kind === 'list')).toMatchObject({
      id: list.id,
      data: { kind: 'list', source: 'canvas-legacy', active: true },
    })
  })

  it('旧 view:"canvas" 与没有 view 字段的画布保持画布视图，list 节点存在但未激活', async () => {
    await bootWith([
      {
        id: 'canvas-old-view-canvas',
        owner: 'workbench',
        data: { kind: 'canvas', view: 'canvas', active: true, items: [], camera: { x: 0, y: 0, zoom: 1 } },
      },
    ])
    const ctx = app!.ctx
    expect(ctx.workbench.viewId).toBe('canvas-old-view-canvas')
    expect(ctx.workbench.view()).toBe('canvas')
    const list = ctx.nodes.get(ctx.workbench.listViewId)!
    expect(list.data).toMatchObject({ kind: 'list', source: 'canvas-old-view-canvas' })
    expect((list.data as { active?: boolean }).active).toBeUndefined()
    // 切到 list 仍然可用：迁移后视图状态只存在 list 节点上。
    ctx.workbench.setView('list')
    expect(ctx.workbench.view()).toBe('list')
    expect(ctx.nodes.get(ctx.workbench.listViewId)?.data).toMatchObject({ active: true })
  })

  it('没有被选中的画布不受迁移影响；只有 chosen 画布做 view 迁移', async () => {
    await bootWith([
      {
        id: 'canvas-chosen',
        owner: 'workbench',
        data: { kind: 'canvas', active: true, items: [], camera: { x: 0, y: 0, zoom: 1 } },
      },
      {
        id: 'canvas-dormant',
        owner: 'workbench',
        data: { kind: 'canvas', view: 'list', active: false, items: [], camera: { x: 0, y: 0, zoom: 1 } },
      },
    ])
    const ctx = app!.ctx
    expect(ctx.workbench.viewId).toBe('canvas-chosen')
    expect(ctx.workbench.view()).toBe('canvas')
    expect(ctx.workbench.canvases()).toEqual(expect.arrayContaining(['canvas-chosen', 'canvas-dormant']))
    // dormant 画布自己的旧 view 字段原样保留，等它被选中时再迁移。
    expect(ctx.nodes.get('canvas-dormant')?.data).toMatchObject({ view: 'list', active: false })
    // chosen 画布的 list 节点指向 chosen。
    expect(ctx.nodes.get(ctx.workbench.listViewId)?.data).toMatchObject({ source: 'canvas-chosen' })
  })
})
