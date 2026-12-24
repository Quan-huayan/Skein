import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import protocols from '@skein/plugin-protocols'
import storage from '@skein/plugin-storage-fs'
import markdownView from '@skein/plugin-markdown-view'
import note from '@skein/plugin-note'
import label from '@skein/plugin-label'
import entry from '@skein/plugin-entry-v2'
import workbench from '../src/index.js'
import pointer from '@skein/plugin-pointer'
import screen from '../../plugin-screen-v2/src/index.js'

let app: BootedApp
const stowIds = new Set<string>()
const stowProvider = {
  stowed: () => [...stowIds],
  action: (nodeId: string) => {
    const stowed = stowIds.has(nodeId)
    return {
      label: stowed ? '取出' : '收纳',
      title: stowed ? '从收纳槽取回画布' : '收进左上角收纳槽',
      run: () => {
        if (stowed) stowIds.delete(nodeId)
        else stowIds.add(nodeId)
        app.ctx.workbench.refresh()
      },
    }
  },
  drop: (nodeId: string) => {
    stowIds.add(nodeId)
    app.ctx.workbench.refresh()
    return true
  },
  release: (nodeId: string) => {
    stowIds.delete(nodeId)
    app.ctx.workbench.refresh()
    return true
  },
}

const bundle: SkeinBundle = {
  name: 'workbench-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
    { plugin: label, required: true },
    { plugin: entry, required: true },
    { plugin: pointer, required: true },
    { plugin: workbench, required: true },
  ],
}

beforeAll(async () => {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
  app.ctx.workbench.setStowProvider(stowProvider)
})

afterAll(async () => {
  await app.ctx.nodes.flush()
  await app.dispose()
})

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('v2 workbench', () => {
  it('canvas 是普通节点，只存引用与位置；节点本身不存布局/type', () => {
    const record = app.ctx.labels.create('导数')
    const item = app.ctx.workbench.place(record.id, { x: 120, y: 80 })
    expect(item).toEqual({ node: record.id, x: 120, y: 80 })
    const view = app.ctx.nodes.get(app.ctx.workbench.viewId)
    expect(view?.owner).toBe('workbench')
    expect(Object.keys(view ?? {}).sort()).toEqual(['data', 'id', 'owner'])
    expect(view?.data).toMatchObject({ kind: 'canvas', items: [{ node: record.id, x: 120, y: 80 }] })
    expect(record).not.toHaveProperty('placement')
    expect(record).not.toHaveProperty('children')
    expect(app.ctx.protocols.resolve(view!)?.id).toBe('canvas')
  })

  it('列表是独立的 workbench view 节点；canvas 不再写回 view 字段', () => {
    const canvas = app.ctx.nodes.get(app.ctx.workbench.viewId)!
    expect((canvas.data as Record<string, unknown>).view).toBeUndefined()
    const list = app.ctx.nodes.get(app.ctx.workbench.listViewId)!
    expect(list.owner).toBe('workbench')
    expect(list.data).toMatchObject({ kind: 'list', source: app.ctx.workbench.viewId })
    expect(app.ctx.protocols.resolve(list)?.id).toBe('list')
    expect(app.ctx.workbench.view()).toBe('canvas')
    app.ctx.workbench.setView('list')
    expect(app.ctx.workbench.view()).toBe('list')
    expect(app.ctx.nodes.get(app.ctx.workbench.listViewId)?.data).toMatchObject({ active: true })
    expect((app.ctx.nodes.get(app.ctx.workbench.viewId)?.data as Record<string, unknown>).view).toBeUndefined()
    app.ctx.workbench.setView('canvas')
    expect(app.ctx.workbench.view()).toBe('canvas')
    expect(app.ctx.nodes.get(app.ctx.workbench.listViewId)?.data).toMatchObject({ active: false, kind: 'list' })
  })

  it('多画布：每个 canvas 有独立 items / camera / list 节点，setCanvas 切换 active', () => {
    const workbench = app.ctx.workbench
    const first = workbench.viewId
    const second = workbench.createCanvas()
    expect(workbench.canvases()).toEqual(expect.arrayContaining([first, second]))
    expect(workbench.viewId).toBe(first)
    const a = app.ctx.labels.create('画布一节点')
    workbench.place(a.id, { x: 10, y: 20 })
    expect(workbench.setCanvas(second)).toBe(true)
    expect(workbench.viewId).toBe(second)
    expect(workbench.items()).toEqual([])
    const b = app.ctx.labels.create('画布二节点')
    workbench.place(b.id, { x: 30, y: 40 })
    expect(workbench.items().map((item) => item.node)).toEqual([b.id])
    workbench.setView('list')
    const secondList = workbench.listViewId
    expect(app.ctx.nodes.get(secondList)?.data).toMatchObject({ kind: 'list', source: second, active: true })

    expect(workbench.setCanvas(first)).toBe(true)
    expect(workbench.viewId).toBe(first)
    expect(workbench.items().map((item) => item.node)).toContain(a.id)
    expect(workbench.items().map((item) => item.node)).not.toContain(b.id)
    expect(app.ctx.nodes.get(first)?.data).toMatchObject({ active: true })
    expect(app.ctx.nodes.get(second)?.data).toMatchObject({ active: false })
    expect(workbench.listViewId).not.toBe(secondList)
    workbench.setView('canvas')
  })

  it('workbench 用协议 role 渲染标签节点', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    // 左上角停靠栏是 workbench 核心表面；不需要 organize 插件。
    expect(host.querySelector('.skein-workbench-dock')).not.toBeNull()
    expect(host.querySelector('.skein-workbench-dock')?.textContent).toContain('把卡片拖到这里')
    const cards = host.querySelectorAll('.skein-label-card')
    expect(cards.length).toBeGreaterThan(0)
    expect([...cards].some((card) => card.textContent?.includes('导数'))).toBe(true)
    const node = host.querySelector('.skein-workbench-node')
    expect(node?.getAttribute('data-protocol')).toBe('label')
    expect(node?.getAttribute('data-role')).toBe('card')
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('拖动只改 view node 的引用位置，节点记录不变', () => {
    const record = app.ctx.labels.create('可拖标签')
    const item = app.ctx.workbench.place(record.id, { x: 10, y: 10 })
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    const wrapper = host.querySelector<HTMLElement>(`.skein-workbench-node[data-node-id="${record.id}"]`)
    expect(wrapper).not.toBeNull()
    wrapper!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }))
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 140, clientY: 130 }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 140, clientY: 130 }))
    const moved = app.ctx.workbench.items().find((candidate) => candidate.node === record.id)
    expect(moved).toMatchObject({ node: record.id, x: item.x + 40, y: item.y + 30 })
    expect(app.ctx.nodes.get(record.id)).toMatchObject({ id: record.id, owner: 'label', data: { text: '可拖标签' } })
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('拖拽标识随会话出现，并在松手 / 失焦 / mouseup 时统一清理', () => {
    const record = app.ctx.labels.create('拖拽标识')
    const item = app.ctx.workbench.place(record.id, { x: 100, y: 100 })
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    let wrapper = host.querySelector<HTMLElement>(`.skein-workbench-node[data-node-id="${record.id}"]`)!

    wrapper.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 110, clientY: 110 }))
    expect(wrapper.classList.contains('skein-pointer-dragging')).toBe(false)
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 150, clientY: 140 }))
    expect(wrapper.classList.contains('skein-pointer-dragging')).toBe(true)
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 150, clientY: 140 }))
    expect(wrapper.classList.contains('skein-pointer-dragging')).toBe(false)
    expect(app.ctx.pointer.active).toBe(false)
    expect(app.ctx.workbench.items().find((candidate) => candidate.node === record.id)).toMatchObject({
      x: item.x + 40,
      y: item.y + 30,
    })

    // 失焦：状态和标识都要清掉，位置不能提交。
    const committed = app.ctx.workbench.items().find((candidate) => candidate.node === record.id)!
    wrapper = host.querySelector<HTMLElement>(`.skein-workbench-node[data-node-id="${record.id}"]`)!
    wrapper.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 140 }))
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 190, clientY: 180 }))
    expect(wrapper.classList.contains('skein-pointer-dragging')).toBe(true)
    window.dispatchEvent(new Event('blur'))
    expect(app.ctx.pointer.active).toBe(false)
    expect(host.querySelector('.skein-pointer-dragging')).toBeNull()
    expect(app.ctx.workbench.items().find((candidate) => candidate.node === record.id)).toMatchObject({
      x: committed.x,
      y: committed.y,
    })

    // WebView 吞掉 pointerup 时，底层 mouseup 也必须收尾。
    wrapper = host.querySelector<HTMLElement>(`.skein-workbench-node[data-node-id="${record.id}"]`)!
    wrapper.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 190, clientY: 180 }))
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 230, clientY: 220 }))
    expect(app.ctx.pointer.active).toBe(true)
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 230, clientY: 220 }))
    expect(app.ctx.pointer.active).toBe(false)
    expect(host.querySelector('.skein-pointer-dragging')).toBeNull()

    app.ctx.workbench.unmount()
    host.remove()
  })

  it('entry 协议节点在 workbench 上呈现为卡片，点击走协议 activate', () => {
    const opened = vi.fn()
    const disposeProvider = app.ctx.entryNodes.registerProvider({
      kind: 'mock',
      label: 'Mock',
      open: opened,
    })
    const view = app.ctx.entryNodes.add({ title: 'Mock 入口', action: { kind: 'mock' } })
    app.ctx.workbench.place(view.id, { x: 300, y: 300 })
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    expect(host.querySelector('.skein-entry-card')?.textContent).toContain('Mock 入口')
    const wrapper = host.querySelector<HTMLElement>(`.skein-workbench-node[data-node-id="${view.id}"]`)
    expect(wrapper?.getAttribute('data-protocol')).toBe('entry')
    wrapper!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 420, clientY: 420 }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 420, clientY: 420 }))
    expect(opened).toHaveBeenCalledWith({ kind: 'mock' })
    app.ctx.workbench.unmount()
    host.remove()
    disposeProvider()
  })

  it('note 协议节点在 workbench 上呈现，点击打开共享 Markdown 阅读层', async () => {
    await app.ctx.storage.write('notes/workbench.md', new TextEncoder().encode('# 工作台笔记\n\nhello note'))
    await app.ctx.noteNodes.refresh()
    const record = app.ctx.noteNodes.findByPath('notes/workbench.md')!
    app.ctx.workbench.place(record.id, { x: 500, y: 200 })
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    expect(host.querySelector('.skein-note-card')?.textContent).toContain('workbench')
    const wrapper = host.querySelector<HTMLElement>(`.skein-workbench-node[data-node-id="${record.id}"]`)
    wrapper!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 510, clientY: 210 }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 510, clientY: 210 }))
    await waitFor(() => document.querySelector('.skein-markdown-view-dialog') !== null)
    expect(document.querySelector('.skein-markdown-view-dialog')?.textContent).toContain('hello note')
    document.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('列表视图用 row role 投影；收纳动作与状态由 provider 提供', async () => {
    const a = app.ctx.labels.create('列表一')
    const b = app.ctx.labels.create('列表二')
    app.ctx.workbench.place(a.id, { x: 20, y: 20 })
    app.ctx.workbench.place(b.id, { x: 60, y: 40 })
    app.ctx.workbench.setView('list')
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    expect(host.querySelector<HTMLElement>('.skein-workbench-list')?.hidden).toBe(false)
    const row = host.querySelector<HTMLElement>(`.skein-workbench-list-row[data-node-id="${a.id}"]`)
    expect(row).not.toBeNull()
    expect(row?.querySelector('.skein-workbench-list-action')?.textContent).toBe('收纳')
    row?.querySelector<HTMLButtonElement>('.skein-workbench-list-action')?.click()
    await waitFor(() => app.ctx.workbench.stowed().includes(a.id))
    const stowed = host.querySelector<HTMLElement>(`.skein-workbench-list-row[data-node-id="${a.id}"]`)
    expect(stowed?.querySelector('.skein-workbench-list-action')?.textContent).toBe('取出')
    expect(host.textContent).toContain('收纳槽')
    stowed?.querySelector<HTMLButtonElement>('.skein-workbench-list-action')?.click()
    await waitFor(() => !app.ctx.workbench.stowed().includes(a.id))
    app.ctx.workbench.setView('canvas')
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('整理画布按书架排布并保留一次撤销', () => {
    const a = app.ctx.labels.create('整理一')
    const b = app.ctx.labels.create('整理二')
    app.ctx.workbench.place(a.id, { x: 900, y: 700 })
    app.ctx.workbench.place(b.id, { x: 1100, y: 820 })
    const before = app.ctx.workbench.items().map((item) => ({ node: item.node, x: item.x, y: item.y }))
    expect(app.ctx.workbench.arrange()).toBe(true)
    expect(app.ctx.workbench.canUndoArrange()).toBe(true)
    const arranged = app.ctx.workbench.items()
    expect(arranged.find((item) => item.node === a.id)?.x).toBeLessThan(900)
    expect(app.ctx.workbench.undoArrange()).toBe(true)
    expect(app.ctx.workbench.canUndoArrange()).toBe(false)
    const restored = app.ctx.workbench.items()
    for (const item of before) {
      expect(restored.find((candidate) => candidate.node === item.node)).toMatchObject(item)
    }
  })

  it('双击空白新建笔记并放到画布点位', async () => {
    const before = new Set(app.ctx.noteNodes.list().map((record) => record.id))
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    const root = host.querySelector<HTMLElement>('.skein-workbench')!
    root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 200 }))
    await waitFor(() => app.ctx.noteNodes.list().some((record) => !before.has(record.id)))
    const created = app.ctx.noteNodes.list().find((record) => !before.has(record.id))!
    expect(app.ctx.workbench.items().some((item) => item.node === created.id)).toBe(true)
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('placeAtScreen 把节点放到屏幕坐标对应的画布位置', () => {
    const label = app.ctx.labels.create('屏幕放置')
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    const item = app.ctx.workbench.placeAtScreen(label.id, 400, 300)
    expect(item).not.toBeNull()
    expect(item?.node).toBe(label.id)
    expect(item?.role).toBeUndefined()
    expect(app.ctx.workbench.items().some((candidate) => candidate.node === label.id)).toBe(true)
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('视图只请求自己选择的 role；没有该 role 时显示占位', () => {
    const record = app.ctx.labels.create('只有标题')
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.place(record.id, { x: 20, y: 20, role: 'canvas' })
    app.ctx.workbench.mount(host)
    expect(host.textContent).toContain('当前协议不支持这个 role')
    app.ctx.workbench.unmount()
    host.remove()
  })
  it('拖背景平移、滚轮缩放写进 view node 的 camera，不改节点', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    const root = host.querySelector<HTMLElement>('.skein-workbench')!
    const view = () => app.ctx.nodes.get(app.ctx.workbench.viewId)?.data as { camera?: { x: number; y: number; zoom: number } }
    const before = view().camera ?? { x: 0, y: 0, zoom: 1 }
    root.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }))
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 130, clientY: 120 }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 130, clientY: 120 }))
    const afterPan = view().camera!
    expect(afterPan.x).toBeCloseTo(before.x + 30)
    expect(afterPan.y).toBeCloseTo(before.y + 20)
    expect(root.querySelector('.skein-workbench-scene')?.getAttribute('style')).toContain('translate')
    const zoomBefore = afterPan.zoom
    root.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, clientX: 0, clientY: 0 }))
    const afterZoom = view().camera!
    expect(afterZoom.zoom).toBeGreaterThan(zoomBefore)
    expect(afterZoom.zoom).toBeLessThanOrEqual(2.5)
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('reconcileNodes 只接纳新节点；用户移出的节点不会被重开时灌回', () => {
    const fresh = app.ctx.labels.create('新节点')
    expect(app.ctx.workbench.reconcileNodes([fresh.id, fresh.id])).toBe(1)
    expect(app.ctx.workbench.items().some((item) => item.node === fresh.id)).toBe(true)
    expect(app.ctx.workbench.removeItem(fresh.id)).toBe(true)
    expect(app.ctx.workbench.reconcileNodes([fresh.id])).toBe(0)
    expect(app.ctx.workbench.items().some((item) => item.node === fresh.id)).toBe(false)
    const another = app.ctx.labels.create('另一个')
    expect(app.ctx.workbench.reconcileNodes([fresh.id, another.id])).toBe(1)
    expect(app.ctx.workbench.items().some((item) => item.node === another.id)).toBe(true)
  })

  it('停靠栏列出停靠的节点并随取出消失', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    const label = app.ctx.labels.create('停靠项')
    app.ctx.workbench.place(label.id)
    expect(app.ctx.workbench.dropIntoDock(label.id)).toBe(true)
    await waitFor(() => host.querySelector('.skein-workbench-dock-chip')?.textContent?.includes('停靠项') === true)
    expect(host.querySelector('.skein-workbench-dock')?.textContent).toContain('把卡片拖到这里')
    expect(app.ctx.workbench.releaseFromDock(label.id)).toBe(true)
    await waitFor(() => host.querySelector('.skein-workbench-dock-chip') === null)
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('停靠栏属于 workbench 核心，停靠不依赖收纳 provider', async () => {
    app.ctx.workbench.setStowProvider(undefined)
    try {
      const host = document.createElement('div')
      document.body.appendChild(host)
      app.ctx.workbench.mount(host)
      const label = app.ctx.labels.create('无收纳插件也能停靠')
      app.ctx.workbench.place(label.id)
      expect(app.ctx.workbench.dropIntoDock(label.id)).toBe(true)
      expect(app.ctx.workbench.docked()).toContain(label.id)
      expect(app.ctx.workbench.stowed()).not.toContain(label.id)
      await waitFor(
        () => host.querySelector('.skein-workbench-dock-chip')?.textContent?.includes('无收纳插件也能停靠') === true,
      )
      expect(app.ctx.workbench.releaseFromDock(label.id)).toBe(true)
      app.ctx.workbench.unmount()
      host.remove()
    } finally {
      app.ctx.workbench.setStowProvider(stowProvider)
    }
  })

  it('dropAt 把从工具栏拖来的节点放进停靠栏并隐藏', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    const dock = host.querySelector<HTMLElement>('.skein-workbench-dock')!
    dock.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 50,
      width: 200,
      height: 50,
      toJSON: () => ({}),
    }) as DOMRect
    const label = app.ctx.labels.create('拖入停靠栏')
    expect(app.ctx.workbench.items().some((item) => item.node === label.id)).toBe(false)
    expect(app.ctx.workbench.dropAt(label.id, 100, 25)).toBe(true)
    expect(app.ctx.workbench.docked().includes(label.id)).toBe(true)
    expect(app.ctx.workbench.stowed().includes(label.id)).toBe(false)
    await waitFor(
      () =>
        host.querySelector(`.skein-workbench-dock-chip[data-node-id="${label.id}"]`)?.textContent?.includes('拖入停靠栏') ===
        true,
    )
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('停靠栏默认随面板移动，窗口固定 / 位置 / 大小可以切换并持久化', () => {
    expect(app.ctx.workbench.dock()).toMatchObject({ mode: 'panel', x: 24, y: 24, w: 760, h: 56 })
    expect(app.ctx.workbench.setDock({ mode: 'window', x: 10, y: 20, w: 320, h: 70 })).toMatchObject({
      mode: 'window',
      x: 10,
      y: 20,
      w: 320,
      h: 70,
    })
    expect(app.ctx.workbench.dock()).toMatchObject({ mode: 'window', x: 10, y: 20, w: 320, h: 70 })
    app.ctx.workbench.setDock({ mode: 'panel', x: 24, y: 24, w: 760, h: 56 })
  })

  it('停靠后的节点仍在关系图里，连接继续绘制', async () => {
    const originalRect = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.classList.contains('skein-workbench-dock-chip')) {
        return { x: 50, y: 20, left: 50, top: 20, right: 150, bottom: 54, width: 100, height: 34, toJSON: () => ({}) } as DOMRect
      }
      return originalRect.call(this)
    }
    app.ctx.protocols.registerOwner({
      id: 'dock-edge-probe',
      resolve: (node) => (node.owner === 'dock-edge-probe' ? 'dock-edge-probe' : null),
    })
    app.ctx.protocols.registerProtocol('dock-edge-probe', {
      id: 'dock-edge-probe',
      roles: {
        card: {
          measure: () => ({ w: 120, h: 40 }),
          render: (node, context) => {
            context.element.textContent = node.id
          },
          connections: (node) => {
            const links = (node.data as { links?: unknown }).links
            if (!Array.isArray(links)) return []
            return links.filter((to): to is string => typeof to === 'string').map((to) => ({ from: node.id, to }))
          },
        },
      },
    })
    const a = app.ctx.nodes.spawn('dock-edge-probe', { links: [] })
    const b = app.ctx.nodes.spawn('dock-edge-probe', { links: [] })
    app.ctx.nodes.update(a.id, 'dock-edge-probe', { links: [b.id] })
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    app.ctx.workbench.place(a.id, { x: 100, y: 100 })
    app.ctx.workbench.place(b.id, { x: 320, y: 100 })
    const selector = `.skein-workbench-edge[data-from="${a.id}"][data-to="${b.id}"]`
    await waitFor(() => host.querySelector(selector) !== null)
    expect(app.ctx.workbench.dropIntoDock(b.id)).toBe(true)
    await waitFor(() => host.querySelector('.skein-workbench-dock-chip') !== null)
    expect(host.querySelector(selector)).not.toBeNull()
    app.ctx.workbench.unmount()
    host.remove()
    app.ctx.nodes.remove(a.id, 'dock-edge-probe')
    app.ctx.nodes.remove(b.id, 'dock-edge-probe')
    HTMLElement.prototype.getBoundingClientRect = originalRect
  })

  it('拖完 A 再拖 B，连线使用 A 的新位置而不是拖拽前的缓存', async () => {
    const owner = 'drift-edge-probe'
    app.ctx.protocols.registerOwner({
      id: owner,
      resolve: (node) => (node.owner === owner ? owner : null),
    })
    app.ctx.protocols.registerProtocol(owner, {
      id: owner,
      roles: {
        card: {
          measure: () => ({ w: 120, h: 40 }),
          render: (node, context) => {
            context.element.textContent = node.id
          },
          connections: (node) => {
            const links = (node.data as { links?: unknown }).links
            if (!Array.isArray(links)) return []
            return links.filter((to): to is string => typeof to === 'string').map((to) => ({ from: node.id, to }))
          },
        },
      },
    })
    const a = app.ctx.nodes.spawn(owner, { links: [] })
    const b = app.ctx.nodes.spawn(owner, { links: [] })
    app.ctx.nodes.update(a.id, owner, { links: [b.id] })
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    app.ctx.workbench.place(a.id, { x: 100, y: 100 })
    app.ctx.workbench.place(b.id, { x: 500, y: 100 })
    const selector = `.skein-workbench-edge[data-from="${a.id}"][data-to="${b.id}"]`
    await waitFor(() => host.querySelector(selector) !== null)
    const view = app.ctx.nodes.get(app.ctx.workbench.viewId)?.data as { camera?: { zoom?: number } }
    const zoom = view.camera?.zoom ?? 1

    const wrapperA = host.querySelector<HTMLElement>(`.skein-workbench-node[data-node-id="${a.id}"]`)!
    wrapperA.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 110, clientY: 110 }))
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 170, clientY: 110 }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 170, clientY: 110 }))
    const movedA = app.ctx.workbench.items().find((item) => item.node === a.id)!
    expect(movedA.x).toBeCloseTo(100 + 60 / zoom)

    const wrapperB = host.querySelector<HTMLElement>(`.skein-workbench-node[data-node-id="${b.id}"]`)!
    wrapperB.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 510, clientY: 110 }))
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 550, clientY: 110 }))
    // A 已经停在新位置，宽 120；如果 edgeBox 还拿着旧 item，起点会是旧的右缘。
    expect(host.querySelector(selector)?.getAttribute('d')).toContain(`M ${movedA.x + 120} 120`)
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 550, clientY: 110 }))

    app.ctx.workbench.unmount()
    host.remove()
    app.ctx.nodes.remove(a.id, owner)
    app.ctx.nodes.remove(b.id, owner)
  })

  it('拖动 dock bar / resize 时持续重画连线，内部节点跟随', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    const bar = host.querySelector<HTMLElement>('.skein-workbench-dock')!
    const spy = vi.spyOn(app.ctx.workbench, 'refreshEdges')
    bar.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }))
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 120, clientY: 110 }))
    expect(spy).toHaveBeenCalled()
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 120, clientY: 110 }))
    spy.mockRestore()
    app.ctx.workbench.unmount()
    host.remove()
  })

  it('停靠 chip 的连线端点每次都取实时 DOM 几何', async () => {
    const owner = 'dock-live-probe'
    const connectionsOf = (node: { id: string; data: unknown }) => {
      const links = (node.data as { links?: unknown }).links
      if (!Array.isArray(links)) return []
      return links.filter((to): to is string => typeof to === 'string').map((to) => ({ from: node.id, to }))
    }
    app.ctx.protocols.registerOwner({
      id: owner,
      resolve: (node) => (node.owner === owner ? owner : null),
    })
    app.ctx.protocols.registerProtocol(owner, {
      id: owner,
      roles: {
        card: {
          measure: () => ({ w: 120, h: 40 }),
          render: (node, context) => {
            context.element.textContent = node.id
          },
          connections: connectionsOf,
        },
        shortcut: {
          measure: () => ({ w: 100, h: 34 }),
          render: (node, context) => {
            context.element.textContent = node.id
          },
        },
      },
    })
    const a = app.ctx.nodes.spawn(owner, { links: [] })
    const b = app.ctx.nodes.spawn(owner, { links: [] })
    app.ctx.nodes.update(a.id, owner, { links: [b.id] })
    const originalRect = HTMLElement.prototype.getBoundingClientRect
    let chipRect = { left: 50, top: 20, width: 100, height: 34 }
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.classList.contains('skein-workbench-dock-chip')) {
        return { x: chipRect.left, y: chipRect.top, ...chipRect, right: chipRect.left + chipRect.width, bottom: chipRect.top + chipRect.height, toJSON: () => ({}) } as DOMRect
      }
      return originalRect.call(this)
    }
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    app.ctx.workbench.place(a.id, { x: 100, y: 100 })
    app.ctx.workbench.place(b.id, { x: 500, y: 100 })
    expect(app.ctx.workbench.dropIntoDock(b.id)).toBe(true)
    const selector = `.skein-workbench-edge[data-from="${a.id}"][data-to="${b.id}"]`
    await waitFor(() => host.querySelector(selector) !== null)
    const camera = (app.ctx.nodes.get(app.ctx.workbench.viewId)?.data as { camera?: { x: number; y: number; zoom: number } }).camera ?? { x: 0, y: 0, zoom: 1 }
    const endOf = (): string => {
      const bx = (chipRect.left - camera.x) / camera.zoom + chipRect.width / camera.zoom
      const by = (chipRect.top - camera.y) / camera.zoom + chipRect.height / (2 * camera.zoom)
      return `${bx} ${by}`
    }
    expect(host.querySelector(selector)?.getAttribute('d')).toContain(endOf())
    chipRect = { left: 220, top: 90, width: 100, height: 34 }
    app.ctx.workbench.refreshEdges()
    expect(host.querySelector(selector)?.getAttribute('d')).toContain(endOf())

    app.ctx.workbench.unmount()
    host.remove()
    HTMLElement.prototype.getBoundingClientRect = originalRect
    app.ctx.nodes.remove(a.id, owner)
    app.ctx.nodes.remove(b.id, owner)
  })

  it('停靠栏裁掉的 chip 不画悬空连线；部分可见时端点贴可见边缘', async () => {
    const owner = 'dock-clip-probe'
    const connectionsOf = (node: { id: string; data: unknown }) => {
      const links = (node.data as { links?: unknown }).links
      if (!Array.isArray(links)) return []
      return links.filter((to): to is string => typeof to === 'string').map((to) => ({ from: node.id, to }))
    }
    app.ctx.protocols.registerOwner({
      id: owner,
      resolve: (node) => (node.owner === owner ? owner : null),
    })
    app.ctx.protocols.registerProtocol(owner, {
      id: owner,
      roles: {
        card: {
          measure: () => ({ w: 120, h: 40 }),
          render: (node, context) => {
            context.element.textContent = node.id
          },
          connections: connectionsOf,
        },
        shortcut: {
          measure: () => ({ w: 100, h: 34 }),
          render: (node, context) => {
            context.element.textContent = node.id
          },
        },
      },
    })
    const a = app.ctx.nodes.spawn(owner, { links: [] })
    const b = app.ctx.nodes.spawn(owner, { links: [] })
    app.ctx.nodes.update(a.id, owner, { links: [b.id] })
    const originalRect = HTMLElement.prototype.getBoundingClientRect
    const rect = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ x: left, y: top, left, top, right: left + width, bottom: top + height, width, height, toJSON: () => ({}) }) as DOMRect
    const viewport = { left: 0, top: 0, width: 150, height: 56 }
    let chip = { left: 60, top: 11, width: 100, height: 34 }
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.classList.contains('skein-workbench-dock-list')) return rect(viewport.left, viewport.top, viewport.width, viewport.height)
      if (this.classList.contains('skein-workbench-dock-chip')) return rect(chip.left, chip.top, chip.width, chip.height)
      return originalRect.call(this)
    }
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    app.ctx.workbench.place(a.id, { x: 500, y: 100 })
    app.ctx.workbench.place(b.id, { x: 320, y: 100 })
    expect(app.ctx.workbench.dropIntoDock(b.id)).toBe(true)
    const selector = `.skein-workbench-edge[data-from="${a.id}"][data-to="${b.id}"]`
    await waitFor(() => host.querySelector(selector) !== null)
    const camera = (app.ctx.nodes.get(app.ctx.workbench.viewId)?.data as { camera?: { x: number; y: number; zoom: number } }).camera ?? { x: 0, y: 0, zoom: 1 }
    // chip 右半截被停靠栏裁掉：端点落在可见的右缘，而不是栏外。
    const numbers = (host.querySelector(selector)?.getAttribute('d') ?? '').match(/-?\d+(?:\.\d+)?/g) ?? []
    expect(Number(numbers.at(-2))).toBeCloseTo((viewport.left + viewport.width - camera.x) / camera.zoom, 3)
    expect(Number(numbers.at(-1))).toBeCloseTo((chip.top + chip.height / 2 - camera.y) / camera.zoom, 3)
    chip = { ...chip, left: 200 }
    app.ctx.workbench.refreshEdges()
    expect(host.querySelector(selector)).toBeNull()
    // 横向滚动后 chip 回到可见区，滚动本身也要触发重画。
    chip = { ...chip, left: 20 }
    host.querySelector('.skein-workbench-dock-list')!.dispatchEvent(new Event('scroll'))
    expect(host.querySelector(selector)).not.toBeNull()

    app.ctx.workbench.unmount()
    host.remove()
    HTMLElement.prototype.getBoundingClientRect = originalRect
    app.ctx.nodes.remove(a.id, owner)
    app.ctx.nodes.remove(b.id, owner)
  })

  it('停靠栏变高后 chip 换行铺开，超出高度时滚动而不是只剩中间一条', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    app.ctx.workbench.mount(host)
    app.ctx.workbench.setDock({ h: 600 })
    const list = host.querySelector<HTMLElement>('.skein-workbench-dock-list')!
    const style = getComputedStyle(list)
    expect(style.flexWrap).toBe('wrap')
    expect(style.alignContent).toBe('flex-start')
    expect(style.maxHeight).toBe('100%')
    expect(style.overflow).toBe('auto')
    expect(app.ctx.workbench.dock().h).toBe(600)
    app.ctx.workbench.setDock({ h: 56 })
    app.ctx.workbench.unmount()
    host.remove()
  })
})
