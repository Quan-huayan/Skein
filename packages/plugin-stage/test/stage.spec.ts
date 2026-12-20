import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-v2'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import protocols from '@skein/plugin-protocols'
import stagePlugin from '../src/index.js'
import pointer from '@skein/plugin-pointer'

let app: BootedApp | null = null
let host: HTMLElement | null = null

afterEach(async () => {
  app?.ctx.stage?.unmount()
  host?.remove()
  host = null
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
  await app?.dispose()
  app = null
})

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function bootStage(): Promise<void> {
  app = await boot({
    host: { fs: memoryFs({ 'notes/a.md': '# A\n\n正文\n' }), store: memoryStore() },
    bundle,
  })
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(host)
  app.ctx.stage.mount(host)
}

describe('舞台与表面 role', () => {
  it('stage 节点引用 workbench / toolbar，surface role 挂载真实 DOM', async () => {
    await bootStage()
    const stage = app!.ctx.stage
    await waitFor(() => host!.querySelectorAll('.skein-stage-item').length === 2)

    const workbench = app!.ctx.nodes.list('workbench')[0]!
    const toolbar = app!.ctx.nodes.list('toolbar')[0]!
    expect(stage.items().map((item) => item.node)).toEqual([workbench.id, toolbar.id])
    expect(stage.items().map((item) => item.placement.kind)).toEqual(['fill', 'anchor'])
    expect(host!.querySelector('.skein-stage .skein-workbench')).not.toBeNull()
    expect(host!.querySelector('.skein-stage .topbar')).not.toBeNull()
    // 顶栏 surface 必须真的渲染出核心命令，而不是只有空容器。
    expect(host!.querySelector('.skein-stage .topbar')?.textContent).toContain('新建笔记')
    expect(host!.querySelector('.skein-stage .topbar')?.textContent).toContain('设置')
    expect(host!.querySelector<HTMLElement>('.skein-stage')).not.toBeNull()

    // 层级由节点数据顺序 / order 决定，workbench 在下，toolbar 在上。
    const wrappers = [...host!.querySelectorAll<HTMLElement>('.skein-stage-item')]
    expect(wrappers[0]?.dataset.nodeId).toBe(workbench.id)
    expect(wrappers[1]?.dataset.nodeId).toBe(toolbar.id)
    expect(Number(wrappers[0]?.style.zIndex)).toBeLessThan(Number(wrappers[1]?.style.zIndex))

    // 同一个节点可以被舞台按 placement 重新摆放。
    expect(stage.setPlacement(toolbar.id, { kind: 'box', x: 10, y: 20, w: 300, h: 200 })).toBe(true)
    const wrapper = host!.querySelector<HTMLElement>(`.skein-stage-item[data-node-id="${toolbar.id}"]`)!
    await waitFor(() => wrapper.style.left === '10px' && wrapper.dataset.fitWidth === 'true' && wrapper.style.width === 'max-content')

    // 停靠是舞台的 placement；从浮动停靠时保留原来的浮动大小。
    expect(stage.setPlacement(toolbar.id, { kind: 'dock', edge: 'left', size: 320 })).toBe(true)
    await waitFor(() => wrapper.style.left === '0px' && wrapper.style.width === '320px' && wrapper.style.height === '100%')
    expect(stage.items().find((item) => item.node === toolbar.id)?.restore).toMatchObject({ w: 300, h: 200 })

    // stage 节点是普通节点：owner / data 在 nodes.json 模型里。
    expect(app!.ctx.nodes.get('stage-main')?.owner).toBe('stage')
    expect((app!.ctx.nodes.get('stage-main')?.data as { kind?: string }).kind).toBe('stage')
    expect(app!.ctx.protocols.interpret(app!.ctx.nodes.get('stage-main')!, 'stage')?.protocol.id).toBe('stage')
  })

  it('editor desk 只作为 surface 挂载，stage 接管真实 DOM 且不丢编辑器状态', async () => {
    await bootStage()
    await waitFor(() => host!.querySelectorAll('.skein-stage-item').length === 2)

    const note = app!.ctx.noteNodes.findByPath('notes/a.md')!
    await app!.ctx.editor.open(note.id)
    await waitFor(() => host!.querySelector('.skein-stage .v2-editor-panel') !== null)
    await waitFor(() => app!.ctx.stage.items().some((item) => app!.ctx.nodes.get(item.node)?.owner === 'editor'))

    const desk = app!.ctx.nodes.list('editor').find((node) => (node.data as { kind?: string }).kind === 'desk')!
    const deskItem = app!.ctx.stage.items().find((item) => item.node === desk.id)
    expect(deskItem?.placement.kind).toBe('box')
    const surface = app!.ctx.editor.deskSurface(desk.id)
    expect(surface).toBeDefined()
    expect(surface!.isHosted).toBe(true)
    expect(surface!.element.closest('.skein-stage')).not.toBeNull()
    expect(surface!.element.closest('.skein-screen')).toBeNull()
    expect(document.querySelector('.skein-screen .v2-editor-panel')).toBeNull()

    // 表面 DOM 仍在原编辑器里工作：标题、CodeMirror 与 tab 都正常。
    await waitFor(() => surface!.element.querySelector('.cm-content') !== null)
    expect(surface!.element.querySelector('.v2-editor-title')?.textContent).toBe('A')
    expect(app!.ctx.editor.activeNoteId()).toBe(note.id)

    // 关闭编辑器不丢节点数据：desk 仍由 editor 拥有，stage 引用仍在。
    // 舞台是几何真相，editor 数据镜像最终 placement。
    expect(app!.ctx.stage.setPlacement(desk.id, { kind: 'box', x: 100, y: 100, w: 500, h: 400 })).toBe(true)
    expect((app!.ctx.nodes.get(desk.id)?.data as { rect?: unknown }).rect).toEqual({ x: 100, y: 100, w: 500, h: 400 })
    expect(app!.ctx.stage.setPlacement(desk.id, { kind: 'dock', edge: 'left', size: 320 })).toBe(true)
    expect((app!.ctx.nodes.get(desk.id)?.data as { dock?: unknown }).dock).toEqual({ edge: 'left', size: 320 })
    const undock = host!.querySelector<HTMLButtonElement>(
      `.skein-stage-item[data-node-id="${desk.id}"] .skein-stage-undock`,
    )
    expect(undock).not.toBeNull()
    undock!.click()
    expect(app!.ctx.stage.items().find((item) => item.node === desk.id)?.placement).toEqual({
      kind: 'box',
      x: 100,
      y: 100,
      w: 500,
      h: 400,
    })
    expect((app!.ctx.nodes.get(desk.id)?.data as { dock?: unknown; rect?: unknown }).dock).toBeUndefined()
    expect((app!.ctx.nodes.get(desk.id)?.data as { rect?: unknown }).rect).toEqual({ x: 100, y: 100, w: 500, h: 400 })

    // 关闭编辑器不丢节点数据：desk 仍由 editor 拥有，stage 引用仍在。
    await app!.ctx.editor.closeAll()
    expect(app!.ctx.nodes.get(desk.id)?.owner).toBe('editor')
    const hiddenWrapper = host!.querySelector<HTMLElement>(`.skein-stage-item[data-node-id="${desk.id}"]`)!
    expect(hiddenWrapper).not.toBeNull()
    expect(hiddenWrapper.hidden).toBe(true)
    expect(app!.ctx.stage.items().find((item) => item.node === desk.id)?.placement).toMatchObject({
      kind: 'box',
      x: 100,
      y: 100,
      w: 500,
      h: 400,
    })
    expect(hiddenWrapper.querySelectorAll('.skein-stage-handle').length).toBeGreaterThan(0)
  })

  it('surface 插件不可用时显示占位，节点保留', async () => {
    let stopDemo = (): void => undefined
    const demo = {
      name: 'demo-surface',
      inject: ['nodes', 'protocols'],
      apply(ctx: any): void {
        const node = ctx.nodes.spawn('demo-surface', { kind: 'demo', text: 'demo' })
        const stopOwner = ctx.protocols.registerOwner({
          id: 'demo-surface',
          resolve: (record: { owner: string }) => (record.owner === 'demo-surface' ? 'demo' : null),
        })
        const element = document.createElement('div')
        element.className = 'demo-surface'
        element.textContent = 'demo'
        const stopProtocol = ctx.protocols.registerProtocol('demo-surface', {
          id: 'demo',
          roles: {
            surface: {
              surface: { order: 1, placement: { kind: 'fill' } },
              mount: (_node: unknown, context: { element: HTMLElement }) => {
                element.textContent = `demo:${node.id}`
                context.element.append(element)
                return { destroy: () => element.remove() }
              },
            },
          },
        })
        stopDemo = () => {
          stopProtocol()
          stopOwner()
        }
      },
    }
    const custom: SkeinBundle = {
      name: 'stage-missing-test',
      entries: [
        { plugin: storage, isolate: 'fs', required: true },
        { plugin: protocols, required: true },
        { plugin: demo, required: true },
        { plugin: pointer, required: true },
        { plugin: stagePlugin, required: true },
      ],
    }
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle: custom })
    host = document.createElement('div')
    document.body.append(host)
    app.ctx.stage.mount(host)
    await waitFor(() => host!.querySelector('.demo-surface') !== null)
    expect(app.ctx.stage.items()).toHaveLength(1)

    stopDemo()
    await waitFor(() => host!.querySelector('.skein-stage-item.is-missing') !== null)
    // 节点仍归 demo-surface；只是暂时没有可解释的协议。
    expect(app.ctx.nodes.list('demo-surface')).toHaveLength(1)
    expect(host.querySelector('.skein-stage-item.is-missing')?.textContent).toContain('没有可用的协议')
  })

  it('舞台 placement 写入 nodes.json，重启后恢复', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n' })
    const store = memoryStore()
    app = await boot({ host: { fs, store }, bundle })
    host = document.createElement('div')
    document.body.append(host)
    app.ctx.stage.mount(host)
    await waitFor(() => host!.querySelectorAll('.skein-stage-item').length === 2)
    const toolbar = app.ctx.nodes.list('toolbar')[0]!
    app.ctx.stage.setPlacement(toolbar.id, { kind: 'box', x: 333, y: 44, w: 400, h: 200 })
    await app.ctx.nodes.flush()
    app.ctx.stage.unmount()
    host.remove()
    host = null
    await app.dispose()
    app = null

    app = await boot({ host: { fs, store }, bundle })
    host = document.createElement('div')
    document.body.append(host)
    app.ctx.stage.mount(host)
    await waitFor(() => host!.querySelectorAll('.skein-stage-item').length === 2)
    expect(app.ctx.stage.items().find((item) => item.node === toolbar.id)?.placement).toEqual({
      kind: 'box',
      x: 333,
      y: 44,
      w: 400,
      h: 200,
    })
    const wrapper = host.querySelector<HTMLElement>(`.skein-stage-item[data-node-id="${toolbar.id}"]`)!
    expect(wrapper.style.left).toBe('333px')
    expect(wrapper.dataset.fitWidth).toBe('true')
    expect(wrapper.style.width).toBe('max-content')
  })
})
