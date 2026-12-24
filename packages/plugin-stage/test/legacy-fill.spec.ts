import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { NodeRecord, SkeinBundle } from '@skein/protocol'
import pointer from '@skein/plugin-pointer'
import protocols from '@skein/plugin-protocols'
import storage from '@skein/plugin-storage-fs'
import stagePlugin from '../src/index.js'

interface PersistedNode {
  id: string
  owner: string
  data: Record<string, unknown>
}

/**
 * 旧版本把 editor desk 这类表面写成 `placement: { kind: 'fill' }`；
 * 现在几何归舞台，启动时 fill item 要迁移成协议 surface 声明的默认落位。
 */
const legacyNodes = {
  version: 1,
  nodes: [
    {
      id: 'stage-main',
      owner: 'stage',
      data: {
        kind: 'stage',
        active: true,
        items: [
          { node: 'demo-panel', placement: { kind: 'fill' }, order: 1 },
          { node: 'demo-strip', placement: { kind: 'fill' }, order: 2 },
        ],
      },
    },
    { id: 'demo-panel', owner: 'legacy-surface', data: { kind: 'panel' } },
    { id: 'demo-strip', owner: 'legacy-surface', data: { kind: 'strip' } },
  ],
}

const demo = {
  name: 'legacy-surface-demo',
  inject: ['nodes', 'protocols'],
  apply(ctx: {
    protocols: {
      registerOwner(owner: { id: string; resolve(node: NodeRecord): string | null }): () => void
      registerProtocol(owner: string, protocol: unknown): () => void
    }
  }): void {
    ctx.protocols.registerOwner({
      id: 'legacy-surface',
      resolve: (node) =>
        node.owner === 'legacy-surface' ? `legacy-${(node.data as { kind?: string }).kind ?? ''}` : null,
    })
    // panel 声明了默认落位：旧 fill item 应迁移过去。
    ctx.protocols.registerProtocol('legacy-surface', {
      id: 'legacy-panel',
      roles: {
        surface: {
          surface: { order: 5, placement: { kind: 'dock', edge: 'right', size: 320 } },
          mount: (node: NodeRecord, context: { element: HTMLElement }) => {
            context.element.textContent = `panel:${node.id}`
            return {}
          },
        },
      },
    })
    // strip 显式声明 fill：不属于要迁移的旧数据，保持原样。
    ctx.protocols.registerProtocol('legacy-surface', {
      id: 'legacy-strip',
      roles: {
        surface: {
          surface: { order: 6, placement: { kind: 'fill' } },
          mount: (node: NodeRecord, context: { element: HTMLElement }) => {
            context.element.textContent = `strip:${node.id}`
            return {}
          },
        },
      },
    })
  },
}

let app: BootedApp | null = null
let host: HTMLElement | null = null

afterEach(async () => {
  app?.ctx.stage?.unmount()
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

describe('stage 旧版 fill placement 迁移', () => {
  it('启动时把协议给了默认落位的 fill item 迁移过去，显式 fill 保持不变', async () => {
    app = await boot({
      host: {
        fs: memoryFs({ '.skein/nodes.json': JSON.stringify(legacyNodes) }),
        store: memoryStore(),
      },
      bundle: {
        name: 'stage-legacy-fill-test',
        entries: [
          { plugin: storage, isolate: 'fs', required: true },
          { plugin: protocols, required: true },
          { plugin: pointer, required: true },
          { plugin: demo as never, required: true },
          { plugin: stagePlugin, required: true },
        ],
      },
    })
    const stage = app.ctx.stage
    expect(stage.nodeId).toBe('stage-main')

    const panel = stage.items().find((item) => item.node === 'demo-panel')
    const strip = stage.items().find((item) => item.node === 'demo-strip')
    // 迁移：fill → 协议 surface 声明的 dock 落位；order / 次序保留。
    expect(panel?.placement).toEqual({ kind: 'dock', edge: 'right', size: 320 })
    expect(panel?.order).toBe(1)
    // 不迁移：协议自己声明 fill 的表面本来就是 fill。
    expect(strip?.placement).toEqual({ kind: 'fill' })
    expect(strip?.order).toBe(2)

    // 迁移写回 stage 节点数据。
    const persistedItems = (
      app.ctx.nodes.get('stage-main')?.data as { items?: Array<{ node: string; placement: unknown }> }
    ).items
    expect(persistedItems?.find((item) => item.node === 'demo-panel')?.placement).toEqual({
      kind: 'dock',
      edge: 'right',
      size: 320,
    })
    expect(persistedItems?.find((item) => item.node === 'demo-strip')?.placement).toEqual({ kind: 'fill' })
  })

  it('迁移后的落位直接用于挂载几何；刷新后保持', async () => {
    app = await boot({
      host: {
        fs: memoryFs({ '.skein/nodes.json': JSON.stringify(legacyNodes) }),
        store: memoryStore(),
      },
      bundle: {
        name: 'stage-legacy-fill-dom-test',
        entries: [
          { plugin: storage, isolate: 'fs', required: true },
          { plugin: protocols, required: true },
          { plugin: pointer, required: true },
          { plugin: demo as never, required: true },
          { plugin: stagePlugin, required: true },
        ],
      },
    })
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.stage.mount(host)

    const panelWrapper = host.querySelector<HTMLElement>('.skein-stage-item[data-node-id="demo-panel"]')!
    expect(panelWrapper).not.toBeNull()
    expect(panelWrapper.dataset.placement).toBe('dock')
    expect(panelWrapper.dataset.dock).toBe('right')
    expect(panelWrapper.style.right).toBe('0px')
    expect(panelWrapper.style.width).toBe('320px')
    expect(panelWrapper.textContent).toContain('panel:demo-panel')

    const stripWrapper = host.querySelector<HTMLElement>('.skein-stage-item[data-node-id="demo-strip"]')!
    expect(stripWrapper.dataset.placement).toBe('fill')
    expect(stripWrapper.style.width).toBe('100%')

    // 迁移结果持久化：重启后（重新读 nodes.json）落位不再回退成 fill。
    await app.ctx.nodes.flush()
    const stored = await app.ctx.storage.read('.skein/nodes.json')
    expect(stored).not.toBeNull()
    const persisted = JSON.parse(new TextDecoder().decode(stored!.bytes)) as { nodes: PersistedNode[] }
    const stageData = persisted.nodes.find((node) => node.id === 'stage-main')!.data as {
      items: Array<{ node: string; placement: { kind: string } }>
    }
    expect(stageData.items.find((item) => item.node === 'demo-panel')?.placement.kind).toBe('dock')
    expect(stageData.items.find((item) => item.node === 'demo-strip')?.placement.kind).toBe('fill')
  })
})
