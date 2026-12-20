import { afterEach, describe, expect, it } from 'vitest'
import {
  bootUi,
  click,
  drag,
  noteNodes,
  pointer,
  screenOf,
  viewport,
  waitFor,
  type UiHarness,
} from './harness.js'

let harness: UiHarness | null = null

afterEach(async () => {
  document.querySelector('.skein-editor-backdrop')?.remove()
  harness?.dom.remove()
  await harness?.app.dispose()
  harness = null
})

function cardAt(harness: UiHarness, index: number): HTMLElement {
  const card = harness.dom.querySelectorAll<HTMLElement>('.skein-card')[index]
  if (!card) throw new Error(`没有第 ${index} 张卡片`)
  return card
}

function nodeIdOf(element: Element): string {
  const id = element.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId
  if (!id) throw new Error('元素没有 node id')
  return id
}

/** 关系节点直接插入后内联编辑：不弹模态框，输入框自己接住键盘。 */
async function nameRelation(label: string): Promise<void> {
  await waitFor(() => document.querySelector('.skein-link-edit') !== null)
  const input = document.querySelector<HTMLInputElement>('.skein-link-edit')!
  input.value = label
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  )
  await waitFor(() => document.querySelector('.skein-link-edit') === null)
}

describe('画布事件流', () => {
  it('滚轮缩放以指针位置为中心，缩放前后指针下的世界坐标不变', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\nbody\n' })
    const camera = harness.app.ctx.ui.camera('root')
    const before = { x: camera.x, y: camera.y, zoom: camera.zoom }
    viewport(harness).dispatchEvent(
      new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 400, clientY: 300, deltaY: -500 }),
    )
    const after = { x: camera.x, y: camera.y, zoom: camera.zoom }
    expect(after.zoom).toBeGreaterThan(before.zoom)
    expect((400 - after.x) / after.zoom).toBeCloseTo((400 - before.x) / before.zoom, 6)
    expect((300 - after.y) / after.zoom).toBeCloseTo((300 - before.y) / before.zoom, 6)
  })

  it('缩放后拖动卡片，placement 按世界坐标换算（屏幕位移 / zoom）', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\nbody\n' })
    const camera = harness.app.ctx.ui.camera('root')
    viewport(harness).dispatchEvent(
      new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 400, clientY: 300, deltaY: -500 }),
    )
    const zoom = camera.zoom
    expect(zoom).toBeGreaterThan(1)

    const node = noteNodes(harness)[0]!
    const before = { ...node.placement! }
    const start = screenOf(harness, node.id)
    await drag(harness, start, { x: start.x + 100, y: start.y }, {
      target: cardAt(harness, 0),
      steps: 5,
    })

    const after = noteNodes(harness)[0]!
    expect(after.placement!.x).toBe(Math.round(before.x + 100 / zoom))
    expect(after.placement!.y).toBe(Math.round(before.y))
    expect(harness.dom.querySelector<HTMLElement>('.skein-card')?.style.left).toBe(`${after.placement!.x}px`)
  })

  it('拖动节点时连线实时跟随，不等到松手才更新', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\nbody\n', 'notes/b.md': '# B\n\nbody\n' })
    await waitFor(() => harness!.dom.querySelectorAll('.skein-card').length === 2)

    const first = cardAt(harness, 0)
    const second = cardAt(harness, 1)
    const fromId = nodeIdOf(first)
    const toId = nodeIdOf(second)
    await drag(harness, screenOf(harness, fromId), screenOf(harness, toId), {
      target: first,
      shift: true,
      steps: 4,
    })
    await nameRelation('包含')
    await waitFor(() => harness!.dom.querySelectorAll('.skein-edge').length === 2)

    const edge = harness.dom.querySelector<SVGPathElement>('.skein-edge')!
    const before = edge.getAttribute('d')
    const start = screenOf(harness, fromId)
    pointer(cardAt(harness, 0), 'pointerdown', start)
    pointer(viewport(harness), 'pointermove', { x: start.x + 80, y: start.y + 40 })

    // 拖动中节点只改了 transform，连线必须立刻用同一段位移重算。
    expect(edge.getAttribute('d')).not.toBe(before)

    pointer(viewport(harness), 'pointerup', { x: start.x + 80, y: start.y + 40 })
  })

  it('平移画布后，点击卡片仍然命中并打开编辑器', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\nbody\n' })
    await drag(harness, { x: 900, y: 700 }, { x: 950, y: 730 }, { target: viewport(harness), steps: 3 })
    const camera = harness.app.ctx.ui.camera('root')
    expect(camera.x).toBeCloseTo(50, 5)
    expect(camera.y).toBeCloseTo(30, 5)

    const node = noteNodes(harness)[0]!
    const point = screenOf(harness, node.id)
    const card = cardAt(harness, 0)
    pointer(card, 'pointerdown', point)
    pointer(viewport(harness), 'pointerup', point)

    await waitFor(() => document.querySelector('.skein-editor') !== null)
    expect(document.querySelector('.skein-editor-path')?.textContent).toBe('notes/a.md')
  })

  it('Shift 拖拽先创建连接短语节点，再连两条有向边；点击连线删除', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n', 'notes/b.md': '# B\n' })
    await waitFor(() => harness!.dom.querySelectorAll('.skein-card').length === 2)

    const first = cardAt(harness, 0)
    const second = cardAt(harness, 1)
    const fromId = nodeIdOf(first)
    const toId = nodeIdOf(second)

    await drag(harness, screenOf(harness, fromId), screenOf(harness, toId), {
      target: first,
      shift: true,
      steps: 4,
    })

    await nameRelation('包含')

    const doc = harness.app.ctx.workspace.doc()
    const link = Object.values(doc.nodes).find((node) => node.type === 'link')!
    expect(link?.label).toBe('包含')
    expect(doc.edges ?? []).toHaveLength(2)
    expect(doc.edges).toContainEqual(expect.objectContaining({ from: fromId, to: link.id }))
    expect(doc.edges).toContainEqual(expect.objectContaining({ from: link.id, to: toId }))
    await waitFor(() => harness!.dom.querySelector('.skein-link-node') !== null)
    await waitFor(() => harness!.dom.querySelectorAll('.skein-edge').length === 2)

    harness.dom
      .querySelector<SVGElement>('.skein-edge')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }))
    await waitFor(() => (harness!.app.ctx.workspace.doc().edges ?? []).length === 1)
    expect(harness.dom.querySelector('.skein-link-node')).not.toBeNull()
  })

  it('连接后直接插入默认关系并内联聚焦；关系形态可切换', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n', 'notes/b.md': '# B\n' })
    await waitFor(() => harness!.dom.querySelectorAll('.skein-card').length === 2)
    const first = cardAt(harness, 0)
    const second = cardAt(harness, 1)
    const fromId = nodeIdOf(first)
    const toId = nodeIdOf(second)
    await drag(harness, screenOf(harness, fromId), screenOf(harness, toId), {
      target: first,
      shift: true,
      steps: 4,
    })
    await waitFor(() => document.querySelector('.skein-link-edit') !== null)
    expect(document.querySelector('.skein-connect-popover')).toBeNull()
    const input = document.querySelector<HTMLInputElement>('.skein-link-edit')!
    expect(input.value).toBe('关系')
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe(2)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await waitFor(() => document.querySelector('.skein-link-edit') === null)

    let link = Object.values(harness.app.ctx.workspace.doc().nodes).find((node) => node.type === 'link')!
    expect(link.label).toBe('关系')
    const form = harness.dom.querySelector<HTMLButtonElement>('.skein-link-form')!
    form.click()
    await waitFor(() => harness!.app.ctx.workspace.doc().nodes[link.id]?.state?.link !== undefined)
    link = harness.app.ctx.workspace.doc().nodes[link.id]!
    expect(link.state?.link).toEqual({ form: 'tag' })
    expect(link.placement?.h).toBe(28)
    await waitFor(() => harness!.dom.querySelector('.skein-link-tag') !== null)
    harness.dom.querySelector<HTMLButtonElement>('.skein-link-form')!.click()
    await waitFor(() => (harness!.app.ctx.workspace.doc().nodes[link.id]?.state?.link as { form?: string } | undefined)?.form === 'card')
    await waitFor(() => harness!.dom.querySelector('.skein-link-card') !== null)
    // 双击节点再次进入编辑，Esc 取消后保留原文。
    harness.dom.querySelector<HTMLElement>('.skein-link-card')!.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, cancelable: true }),
    )
    await waitFor(() => document.querySelector('.skein-link-edit') !== null)
    document.querySelector<HTMLInputElement>('.skein-link-edit')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await waitFor(() => document.querySelector('.skein-link-edit') === null)
    expect(Object.values(harness.app.ctx.workspace.doc().nodes).find((node) => node.id === link.id)?.label).toBe('关系')
  })

  it('卡片 port 存在；键盘连接模式可建连接短语并继续出边', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n', 'notes/b.md': '# B\n', 'notes/c.md': '# C\n' })
    await waitFor(() => harness!.dom.querySelectorAll('.skein-card').length === 3)

    const first = cardAt(harness, 0)
    const second = cardAt(harness, 1)
    const third = cardAt(harness, 2)
    const fromId = nodeIdOf(first)
    const toId = nodeIdOf(second)
    const thirdId = nodeIdOf(third)

    expect(first.querySelector('.skein-card-port')).not.toBeNull()
    harness.app.ctx.ui.startConnect(fromId)
    expect(document.querySelector('.skein-connect-hint')).not.toBeNull()
    pointer(second, 'pointerdown', screenOf(harness, toId))
    expect(document.querySelector('.skein-connect-hint')).toBeNull()
    // 直接插入关系节点并进入内联编辑；旧模态框已经移除。
    expect(document.querySelector('.skein-connect-popover')).toBeNull()
    await waitFor(() => (harness!.app.ctx.workspace.doc().edges ?? []).length === 2)
    await nameRelation('导致')

    await waitFor(() => (harness!.app.ctx.workspace.doc().edges ?? []).length === 2)
    const link = Object.values(harness.app.ctx.workspace.doc().nodes).find((node) => node.type === 'link')!
    await waitFor(() => harness!.dom.querySelector('.skein-link-node') !== null)

    harness.dom.querySelector<HTMLButtonElement>('.skein-link-connect')!.click()
    // 上一轮 applyDoc 重建了 DOM，目标卡片要重新取。
    pointer(cardAt(harness, 2), 'pointerdown', screenOf(harness, thirdId))

    await waitFor(() => (harness!.app.ctx.workspace.doc().edges ?? []).length === 3)
    const doc = harness.app.ctx.workspace.doc()
    expect(doc.edges).toContainEqual(expect.objectContaining({ from: link.id, to: thirdId }))
    expect(Object.values(doc.nodes).filter((node) => node.type === 'link')).toHaveLength(1)
    expect(doc.edges).toContainEqual(expect.objectContaining({ from: fromId, to: link.id }))
    expect(doc.edges).toContainEqual(expect.objectContaining({ from: link.id, to: toId }))
  })

  it('卡片拖进 dock 变成快捷方式，再拖回画布恢复卡片', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\nbody\n' })
    const node = noteNodes(harness)[0]!
    const dock = harness.app.ctx.ui.absolute('dock-main')
    const start = screenOf(harness, node.id)
    const dockPoint = { x: dock.x + dock.w - 40, y: dock.y + dock.h / 2 }

    await drag(harness, start, dockPoint, { target: cardAt(harness, 0) })
    expect(harness.app.ctx.workspace.doc().nodes[node.id]?.placement).toEqual({
      x: 80,
      y: 80,
      w: 240,
      h: 150,
    })
    expect(harness.app.ctx.workspace.doc().nodes['dock-main']?.children).toEqual([node.id])
    await waitFor(() => harness!.dom.querySelector('.skein-shortcut') !== null)

    const shortcut = harness.dom.querySelector<HTMLElement>('.skein-shortcut')!
    await drag(
      harness,
      screenOf(harness, node.id),
      { x: 760, y: 420 },
      { target: shortcut, steps: 4 },
    )
    const moved = noteNodes(harness)[0]!
    expect(moved.placement).toMatchObject({ x: 694, y: 400, w: 240, h: 150 })
    await waitFor(() => harness!.dom.querySelectorAll('.skein-card').length === 1)
    expect(harness.dom.querySelector('.skein-shortcut')).toBeNull()
  })

  it('点空白不清空选择；点卡片打开的是对应笔记', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n', 'notes/b.md': '# B\n' })
    await waitFor(() => harness!.dom.querySelectorAll('.skein-card').length === 2)
    const second = cardAt(harness, 1)
    const id = nodeIdOf(second)
    await click(harness, second, screenOf(harness, id))
    await waitFor(() => document.querySelector('.skein-editor') !== null)
    expect(document.querySelector('.skein-editor-path')?.textContent).toBe('notes/b.md')
  })
})

describe('command 节点', () => {
  it('放到画布后仍可点击执行', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    let runs = 0
    harness.app.ctx.commands.register({ plugin: 'demo', name: 'run' }, () => {
      runs += 1
    })
    const doc = harness.app.ctx.workspace.doc()
    await harness.app.ctx.workspace.apply({
      op: 'place',
      node: {
        id: 'cmd-demo',
        type: 'command',
        ref: { plugin: 'demo', name: 'run' },
        state: { command: { label: '运行' } },
      },
      parent: doc.root,
      placement: { x: 40, y: 120, w: 150, h: 40 },
    })
    await waitFor(() => document.querySelector('.skein-command-card') !== null)
    document.querySelector<HTMLButtonElement>('.skein-command-card')!.click()
    await waitFor(() => runs === 1)
    expect(runs).toBe(1)
  })
})
