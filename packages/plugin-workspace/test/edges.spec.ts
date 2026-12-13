import { describe, expect, it } from 'vitest'
import type { Node, WorkspaceDoc } from '@skein/protocol'
import { apply } from '../src/domain/apply.js'
import { validate } from '../src/domain/validate.js'

const content = (id: string): Node => ({ id, type: 'note', ref: { type: 'note', id } })

const doc = (): WorkspaceDoc => ({
  schema: 1,
  root: 'root',
  nodes: {
    root: { id: 'root', type: 'group', children: ['a', 'b'] },
    a: content('a'),
    b: content('b'),
  },
})

describe('连接（edge）', () => {
  it('connect / disconnect 不改节点，只改 edges', () => {
    const connected = apply(doc(), { op: 'connect', edge: { id: 'e1', from: 'a', to: 'b' } })
    expect(connected.ok).toBe(true)
    if (!connected.ok) return
    expect(connected.value.edges).toEqual([{ id: 'e1', from: 'a', to: 'b' }])
    expect(connected.value.nodes).toEqual(doc().nodes)

    const disconnected = apply(connected.value, { op: 'disconnect', id: 'e1' })
    expect(disconnected.ok).toBe(true)
    if (!disconnected.ok) return
    expect(disconnected.value.edges).toEqual([])
  })

  it('拒绝自连、重复连接、悬空端点', () => {
    const self = apply(doc(), { op: 'connect', edge: { id: 'e1', from: 'a', to: 'a' } })
    expect(self.ok).toBe(false)

    const first = apply(doc(), { op: 'connect', edge: { id: 'e1', from: 'a', to: 'b' } })
    if (!first.ok) throw new Error('first failed')
    const duplicate = apply(first.value, { op: 'connect', edge: { id: 'e2', from: 'a', to: 'b' } })
    expect(duplicate.ok).toBe(false)

    const missing = apply(doc(), { op: 'connect', edge: { id: 'e1', from: 'a', to: 'nope' } })
    expect(missing.ok).toBe(false)

    const badDisconnect = apply(doc(), { op: 'disconnect', id: 'nope' })
    expect(badDisconnect.ok).toBe(false)
  })

  it('删除节点时清掉它两端的连接，validate 仍然通过', () => {
    const connected = apply(doc(), { op: 'connect', edge: { id: 'e1', from: 'a', to: 'b' } })
    if (!connected.ok) throw new Error('connect failed')
    const removed = apply(connected.value, { op: 'remove', id: 'a' })
    expect(removed.ok).toBe(true)
    if (!removed.ok) return
    expect(removed.value.edges).toEqual([])
    expect(validate(removed.value).ok).toBe(true)
  })

  it('label 节点：可放置、可改标签；validate 拒绝空 label 与多内容面', () => {
    const placed = apply(doc(), {
      op: 'place',
      node: { id: 'with', type: 'link', label: 'with', placement: { x: 100, y: 100, w: 80, h: 34 } },
      parent: 'root',
    })
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    expect(placed.value.nodes.with).toMatchObject({ type: 'link', label: 'with' })
    expect(validate(placed.value).ok).toBe(true)

    const renamed = apply(placed.value, { op: 'setLabel', id: 'with', label: '通过' })
    expect(renamed.ok).toBe(true)
    if (renamed.ok) expect(renamed.value.nodes.with?.label).toBe('通过')

    const empty = apply(placed.value, { op: 'setLabel', id: 'with', label: '  ' })
    expect(empty.ok).toBe(false)
    const notLabel = apply(placed.value, { op: 'setLabel', id: 'a', label: 'x' })
    expect(notLabel.ok).toBe(false)

    const emptyLabelNode = apply(doc(), {
      op: 'place',
      node: { id: 'bad', type: 'link', label: '' },
      parent: 'root',
    })
    expect(emptyLabelNode.ok).toBe(false)

    const base = placed.value
    expect(validate({ ...base, nodes: { ...base.nodes, a: { ...base.nodes.a!, label: 'x' } } }).ok).toBe(false)
  })

  it('validate 拒绝重复 id、重复连接、自连与悬空端点', () => {
    const base = doc()
    const cases: WorkspaceDoc[] = [
      { ...base, edges: [{ id: 'e1', from: 'a', to: 'b' }, { id: 'e1', from: 'b', to: 'a' }] },
      { ...base, edges: [{ id: 'e1', from: 'a', to: 'b' }, { id: 'e2', from: 'a', to: 'b' }] },
      { ...base, edges: [{ id: 'e1', from: 'a', to: 'a' }] },
      { ...base, edges: [{ id: 'e1', from: 'a', to: 'nope' }] },
    ]
    for (const value of cases) expect(validate(value).ok).toBe(false)
    expect(validate({ ...base, edges: [{ id: 'e1', from: 'a', to: 'b' }] }).ok).toBe(true)
  })
})
