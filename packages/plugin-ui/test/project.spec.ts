import { describe, expect, it } from 'vitest'
import type { WorkspaceDoc } from '@skein/protocol'
import { Registry, project, projectFrom, resolveChildRole } from '../src/tree.js'
import { placeholderAdapter, registerBuiltins } from '../src/roles.js'
import { ROLE } from '../src/vocab.js'

function registry(): Registry {
  const reg = new Registry(placeholderAdapter())
  registerBuiltins(reg)
  reg.registerItemType('note', { supports: ['card', 'shortcut'] })
  reg.registerRole('note', 'card', { render: (_node, ctx) => { ctx.element.textContent = 'card' } })
  reg.registerRole('note', 'shortcut', { render: (_node, ctx) => { ctx.element.textContent = 'shortcut' } })
  return reg
}

function doc(nodes: WorkspaceDoc['nodes']): WorkspaceDoc {
  return { schema: 1, root: 'root', nodes }
}

describe('角色解析', () => {
  it('父角色的 accept 有序，第一个匹配是默认', () => {
    const reg = registry()
    const canvas = reg.adapter('group', ROLE.canvas)
    expect(canvas?.accept?.[0]).toBe('card')
    expect(resolveChildRole(canvas, 'note', reg)).toBe('card')
    const dock = reg.adapter('dock', ROLE.dock)
    expect(resolveChildRole(dock, 'note', reg)).toBe('shortcut')
  })

  it('未知类型解析成占位，且不遍历 children', () => {
    const reg = registry()
    const tree = project(
      doc({
        root: { id: 'root', type: 'group', children: ['mystery'] },
        mystery: { id: 'mystery', type: 'plugin-x', children: ['leaf'] },
        leaf: { id: 'leaf', type: 'note', ref: { type: 'note', id: 'n' } },
      }),
      reg,
      () => undefined,
    )
    expect(tree?.children[0]?.role).toBe(ROLE.placeholder)
    expect(tree?.children[0]?.missing).toBe(true)
    expect(tree?.children[0]?.children).toEqual([])
  })

  it('dock 子节点按 dock 的 accept 解析：note → shortcut', () => {
    const reg = registry()
    const tree = project(
      doc({
        root: { id: 'root', type: 'group', children: ['tools'] },
        tools: { id: 'tools', type: 'dock', children: ['note-1'] },
        'note-1': { id: 'note-1', type: 'note', ref: { type: 'note', id: 'n1' } },
      }),
      reg,
      () => undefined,
    )
    expect(tree?.children[0]?.role).toBe(ROLE.dock)
    expect(tree?.children[0]?.children[0]?.role).toBe(ROLE.shortcut)
  })

  it('同一份 note 在画布是 card，在 dock 是 shortcut', () => {
    const reg = registry()
    const base = doc({
      root: { id: 'root', type: 'group', children: ['tools', 'note-1'] },
      tools: { id: 'tools', type: 'dock', children: ['note-2'] },
      'note-1': { id: 'note-1', type: 'note', ref: { type: 'note', id: 'n1' } },
      'note-2': { id: 'note-2', type: 'note', ref: { type: 'note', id: 'n1' } },
    })
    const tree = project(base, reg, () => undefined)
    expect(tree?.children[1]?.role).toBe(ROLE.card)
    expect(tree?.children[0]?.children[0]?.role).toBe(ROLE.shortcut)
  })

  it('重复注册 (type, role) 报错', () => {
    const reg = registry()
    expect(() => reg.registerRole('note', 'card', {})).toThrow(/重复注册/)
  })
})


describe('screen 投影', () => {
  it('screen → desk → split → pane → view 逐层解析角色', () => {
    const reg = registry()
    reg.registerItemType('editor', { supports: ['view'] })
    reg.registerRole('editor', 'view', { render: () => undefined })
    const screenDoc: WorkspaceDoc = {
      schema: 1,
      root: 'root',
      screenRoot: 'screen',
      nodes: {
        root: { id: 'root', type: 'group', children: [] },
        screen: { id: 'screen', type: 'screen', children: ['desk'] },
        desk: { id: 'desk', type: 'desk', children: ['split'], placement: { x: 0, y: 0, w: 800, h: 600 } },
        split: { id: 'split', type: 'split', children: ['pane-a', 'pane-b'] },
        'pane-a': { id: 'pane-a', type: 'pane', children: ['editor-a'] },
        'pane-b': { id: 'pane-b', type: 'pane', children: [] },
        'editor-a': { id: 'editor-a', type: 'editor', ref: { type: 'note', id: 'n1' } },
      },
    }
    const screen = projectFrom(screenDoc, 'screen', ROLE.screen, reg, () => undefined)
    expect(screen?.role).toBe(ROLE.screen)
    expect(screen?.children[0]?.role).toBe(ROLE.panel)
    expect(screen?.children[0]?.children[0]?.role).toBe(ROLE.split)
    expect(screen?.children[0]?.children[0]?.children[0]?.role).toBe(ROLE.stack)
    expect(screen?.children[0]?.children[0]?.children[0]?.children[0]?.role).toBe(ROLE.view)
  })
})
