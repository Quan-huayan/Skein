import { describe, expect, it, vi } from 'vitest'
import type { WorkspaceDoc } from '@skein/protocol'
import { Registry, projectFrom } from '../src/tree.js'
import { placeholderAdapter, registerBuiltins } from '../src/roles.js'
import { ROLE } from '../src/vocab.js'
import { ScreenRenderer } from '../src/screen-renderer.js'

function setup() {
  const reg = new Registry(placeholderAdapter())
  registerBuiltins(reg)
  reg.registerItemType('editor', { supports: ['view'] })
  reg.registerRole('editor', 'view', { render: () => undefined })
  return reg
}

function doc(placement: { x: number; y: number; w: number; h: number }): WorkspaceDoc {
  return {
    schema: 1,
    root: 'root',
    screenRoot: 'screen',
    nodes: {
      root: { id: 'root', type: 'group', children: [] },
      screen: { id: 'screen', type: 'screen', children: ['desk'] },
      desk: { id: 'desk', type: 'desk', children: ['split'], placement },
      split: { id: 'split', type: 'split', children: ['pane-a'], state: { split: { orientation: 'column', ratio: 0.4 } } },
      'pane-a': { id: 'pane-a', type: 'pane', children: ['editor-a'] },
      'editor-a': { id: 'editor-a', type: 'editor', ref: { type: 'note', id: 'n1' } },
    },
  }
}

describe('screen 增量 renderer', () => {
  it('按 node id 复用 element，只更新 placement', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const dispose = vi.fn()
    const renderer = new ScreenRenderer(host, (node) => {
      const element = document.createElement('article')
      element.className = 'probe-leaf'
      element.textContent = node.type
      return { element, dispose }
    })
    const reg = setup()
    const first = doc({ x: 10, y: 20, w: 300, h: 200 })
    renderer.apply(projectFrom(first, 'screen', ROLE.screen, reg, () => undefined))
    const desk = host.querySelector<HTMLElement>('[data-node-id="desk"]')!
    expect(desk.style.left).toBe('10px')
    expect(host.querySelector('[data-node-id="split"]')?.getAttribute('data-orientation')).toBe('column')
    expect(host.querySelector('.probe-leaf')?.textContent).toBe('editor')

    const second = doc({ x: 40, y: 60, w: 500, h: 400 })
    renderer.apply(projectFrom(second, 'screen', ROLE.screen, reg, () => undefined))
    expect(host.querySelector('[data-node-id="desk"]')).toBe(desk)
    expect(desk.style.left).toBe('40px')
    expect(desk.style.width).toBe('500px')
    expect(dispose).not.toHaveBeenCalled()

    renderer.apply(
      projectFrom(
        {
          ...second,
          nodes: {
            ...second.nodes,
            desk: { ...second.nodes.desk!, children: ['split'] },
            split: { ...second.nodes.split!, children: [] },
          },
        },
        'screen',
        ROLE.screen,
        reg,
        () => undefined,
      ),
    )
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(host.querySelector('.probe-leaf')).toBeNull()

    renderer.apply(null)
    expect(host.children).toHaveLength(0)
    renderer.dispose()
    host.remove()
  })
})

describe('screen stack tabs', () => {
  it('pane 子视图生成 tab，增删节点增量更新', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const disposed: string[] = []
    const renderer = new ScreenRenderer(host, (node) => {
      const element = document.createElement('article')
      element.dataset.leaf = node.id
      return {
        element,
        title: node.id === 'editor-a' ? 'A' : 'B',
        dispose: () => disposed.push(node.id),
      }
    })
    const reg = setup()
    const base: WorkspaceDoc = {
      schema: 1,
      root: 'root',
      screenRoot: 'screen',
      nodes: {
        root: { id: 'root', type: 'group', children: [] },
        screen: { id: 'screen', type: 'screen', children: ['desk'] },
        desk: { id: 'desk', type: 'desk', children: ['pane'], placement: { x: 0, y: 0, w: 600, h: 400 } },
        pane: { id: 'pane', type: 'pane', children: ['editor-a', 'editor-b'] },
        'editor-a': { id: 'editor-a', type: 'editor' },
        'editor-b': { id: 'editor-b', type: 'editor' },
      },
    }
    renderer.apply(projectFrom(base, 'screen', ROLE.screen, reg, () => undefined))
    const pane = host.querySelector<HTMLElement>('[data-node-id="pane"]')!
    expect([...pane.querySelectorAll('.skein-desk-tab-title')].map((el) => el.textContent)).toEqual([
      'A',
      'B',
    ])
    expect(pane.querySelectorAll('[data-leaf]')).toHaveLength(2)

    const next: WorkspaceDoc = {
      ...base,
      nodes: { ...base.nodes, pane: { ...base.nodes.pane!, children: ['editor-a'] } },
    }
    renderer.apply(projectFrom(next, 'screen', ROLE.screen, reg, () => undefined))
    expect(host.querySelector('[data-node-id="pane"]')).toBe(pane)
    expect(host.querySelectorAll('.skein-desk-tab-title')).toHaveLength(1)
    expect(disposed).toEqual(['editor-b'])
    renderer.dispose()
    host.remove()
  })
})

describe('screen stack tab 交互', () => {
  it('active / 点击 / 关闭回调交给宿主', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const activated: Array<[string, string]> = []
    const closed: string[] = []
    const renderer = new ScreenRenderer(
      host,
      (node) => ({ element: document.createElement('i'), title: node.id === 'editor-a' ? 'A' : 'B' }),
      undefined,
      {
        active: () => 'editor-b',
        onActivate: (container, child) => activated.push([container, child]),
        onClose: (child) => closed.push(child),
      },
    )
    const reg = setup()
    const doc: WorkspaceDoc = {
      schema: 1,
      root: 'root',
      screenRoot: 'screen',
      nodes: {
        root: { id: 'root', type: 'group', children: [] },
        screen: { id: 'screen', type: 'screen', children: ['desk'] },
        desk: { id: 'desk', type: 'desk', children: ['pane'], placement: { x: 0, y: 0, w: 600, h: 400 } },
        pane: { id: 'pane', type: 'pane', children: ['editor-a', 'editor-b'] },
        'editor-a': { id: 'editor-a', type: 'editor' },
        'editor-b': { id: 'editor-b', type: 'editor' },
      },
    }
    renderer.apply(projectFrom(doc, 'screen', ROLE.screen, reg, () => undefined))
    const tabs = [...document.querySelectorAll<HTMLElement>('.skein-desk-tab')]
    expect(tabs[1]?.classList.contains('is-active')).toBe(true)
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')
    tabs[0]!.click()
    expect(activated).toEqual([['pane', 'editor-a']])
    tabs[1]!.querySelector<HTMLElement>('.skein-desk-tab-close')!.click()
    expect(closed).toEqual(['editor-b'])
    renderer.dispose()
    host.remove()
  })
})
