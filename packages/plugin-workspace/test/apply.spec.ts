import { describe, expect, it } from 'vitest'
import type { Node, WorkspaceDoc } from '@skein/protocol'
import { apply } from '../src/domain/apply.js'
import { createSeedDoc } from '../src/domain/serialize.js'
import { validate } from '../src/domain/validate.js'

const note = (id: string): Node => ({ id, type: 'note', ref: { type: 'note', id: `uuid-${id}` } })

function docWithNote(): WorkspaceDoc {
  const seed = createSeedDoc()
  const placed = apply(seed, { op: 'place', node: note('a'), parent: 'root', placement: { x: 10, y: 20, w: 100, h: 80 } })
  if (!placed.ok) throw new Error(placed.error.message)
  return placed.value
}

describe('doc 编辑是纯函数', () => {
  it('place 返回新 doc，不改参数', () => {
    const seed = createSeedDoc()
    const before = JSON.stringify(seed)
    const result = apply(seed, { op: 'place', node: note('a'), parent: 'root' })
    expect(result.ok).toBe(true)
    expect(JSON.stringify(seed)).toBe(before)
    if (!result.ok) return
    expect(result.value.nodes.a?.type).toBe('note')
    expect(result.value.nodes.root?.children).toEqual(['dock-main', 'a'])
  })

  it('ref 与 children 互斥', () => {
    const bad: Node = { id: 'bad', type: 'note', ref: { type: 'note', id: 'x' }, children: [] }
    const result = apply(createSeedDoc(), { op: 'place', node: bad, parent: 'root' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('invalid_node')
  })

  it('move 换父节点但保留节点数据与 placement', () => {
    const seed = createSeedDoc()
    const group: Node = { id: 'g', type: 'group', children: [] }
    const one = apply(seed, { op: 'place', node: group, parent: 'root' })
    if (!one.ok) throw new Error(one.error.message)
    const two = apply(one.value, {
      op: 'place',
      node: { ...note('a'), placement: { x: 1, y: 2, w: 3, h: 4 } },
      parent: 'root',
    })
    if (!two.ok) throw new Error(two.error.message)
    const moved = apply(two.value, { op: 'move', id: 'a', parent: 'g' })
    expect(moved.ok).toBe(true)
    if (!moved.ok) return
    expect(moved.value.nodes.root?.children).toEqual(['dock-main', 'g'])
    expect(moved.value.nodes.g?.children).toEqual(['a'])
    expect(moved.value.nodes.a?.placement).toEqual({ x: 1, y: 2, w: 3, h: 4 })
    expect(moved.value.nodes.a?.ref).toEqual({ type: 'note', id: 'uuid-a' })
  })

  it('move 到自己的后代返回 cycle', () => {
    const seed = createSeedDoc()
    const inner: Node = { id: 'inner', type: 'group', children: [] }
    const placed = apply(seed, { op: 'place', node: inner, parent: 'root' })
    if (!placed.ok) throw new Error(placed.error.message)
    const result = apply(placed.value, { op: 'move', id: 'root', parent: 'inner' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('immutable_root')
    const cycle = apply(placed.value, { op: 'move', id: 'inner', parent: 'inner' })
    expect(cycle.ok).toBe(false)
    if (!cycle.ok) expect(cycle.error.code).toBe('cycle')
  })

  it('remove 级联删子树', () => {
    const seed = createSeedDoc()
    const group: Node = { id: 'g', type: 'group', children: [] }
    const g = apply(seed, { op: 'place', node: group, parent: 'root' })
    if (!g.ok) throw new Error(g.error.message)
    const a = apply(g.value, { op: 'place', node: note('a'), parent: 'g' })
    if (!a.ok) throw new Error(a.error.message)
    const removed = apply(a.value, { op: 'remove', id: 'g' })
    expect(removed.ok).toBe(true)
    if (!removed.ok) return
    expect(removed.value.nodes.g).toBeUndefined()
    expect(removed.value.nodes.a).toBeUndefined()
    expect(removed.value.nodes.root?.children).toEqual(['dock-main'])
  })

  it('setPlacement 合并与清除', () => {
    const doc = docWithNote()
    const merged = apply(doc, { op: 'setPlacement', id: 'a', box: { x: 50 } })
    if (!merged.ok) throw new Error(merged.error.message)
    expect(merged.value.nodes.a?.placement).toEqual({ x: 50, y: 20, w: 100, h: 80 })
    const cleared = apply(merged.value, { op: 'setPlacement', id: 'a', box: null })
    if (!cleared.ok) throw new Error(cleared.error.message)
    expect(cleared.value.nodes.a?.placement).toBeUndefined()
  })

  it('setState 按角色分键', () => {
    const doc = docWithNote()
    const state = apply(doc, { op: 'setState', id: 'a', role: 'card', patch: { collapsed: true } })
    if (!state.ok) throw new Error(state.error.message)
    expect(state.value.nodes.a?.state).toEqual({ card: { collapsed: true } })
  })

  it('validate 拒绝环、孤儿与多父', () => {
    const seed = createSeedDoc()
    const cyclic: WorkspaceDoc = {
      schema: 1,
      root: 'root',
      nodes: {
        root: { id: 'root', type: 'group', children: ['a'] },
        a: { id: 'a', type: 'group', children: ['b'] },
        b: { id: 'b', type: 'group', children: ['a'] },
      },
    }
    expect(validate(cyclic).ok).toBe(false)
    const orphan: WorkspaceDoc = {
      schema: 1,
      root: 'root',
      nodes: {
        root: { id: 'root', type: 'group', children: [] },
        a: note('a'),
      },
    }
    expect(validate(orphan).ok).toBe(false)
    expect(validate(seed).ok).toBe(true)
  })
})
