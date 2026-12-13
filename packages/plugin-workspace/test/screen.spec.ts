import { describe, expect, it } from 'vitest'
import type { WorkspaceDoc } from '@skein/protocol'
import { apply } from '../src/domain/apply.js'
import { createSeedDoc, migrate } from '../src/domain/serialize.js'
import { validate } from '../src/domain/validate.js'

const oldDoc = (): WorkspaceDoc => ({
  schema: 1,
  root: 'root',
  nodes: {
    root: { id: 'root', type: 'group', children: ['dock-main'] },
    'dock-main': { id: 'dock-main', type: 'dock', children: [] },
  },
})

describe('screen 层', () => {
  it('种子有 screenRoot/desk；world 树不变', () => {
    const doc = createSeedDoc()
    expect(doc.screenRoot).toBe('screen')
    expect(doc.nodes.root?.children).toEqual(['dock-main'])
    expect(doc.nodes.screen?.children).toEqual(['desk-main', 'toolbar-main'])
    expect(doc.nodes['desk-main']?.type).toBe('desk')
    expect(validate(doc).ok).toBe(true)
  })

  it('旧 workspace.json 迁移时补 screen 层', () => {
    const migrated = migrate(oldDoc())
    expect(migrated.ok).toBe(true)
    if (!migrated.ok) return
    expect(migrated.value.screenRoot).toBe('screen')
    expect(migrated.value.nodes.root?.children).toEqual(['dock-main'])
    expect(validate(migrated.value).ok).toBe(true)
  })

  it('screen 树与 world 树互不重叠，且 screenRoot 不能被删/移', () => {
    const doc = createSeedDoc()
    const overlap: WorkspaceDoc = {
      ...doc,
      nodes: {
        ...doc.nodes,
        screen: { ...doc.nodes.screen!, children: ['desk-main', 'root'] },
      },
    }
    expect(validate(overlap).ok).toBe(false)

    expect(apply(doc, { op: 'remove', id: 'screen' }).ok).toBe(false)
    expect(apply(doc, { op: 'move', id: 'screen', parent: 'root' }).ok).toBe(false)
  })

  it('desk 是普通节点：可以移动、改大小、删除；note 卡片不受影响', () => {
    const doc = createSeedDoc()
    const moved = apply(doc, { op: 'setPlacement', id: 'desk-main', box: { x: 12, y: 34 } })
    expect(moved.ok).toBe(true)
    if (!moved.ok) return
    expect(moved.value.nodes['desk-main']?.placement).toMatchObject({ x: 12, y: 34 })
    const removed = apply(moved.value, { op: 'remove', id: 'desk-main' })
    expect(removed.ok).toBe(true)
    if (!removed.ok) return
    expect(removed.value.nodes['desk-main']).toBeUndefined()
    expect(removed.value.nodes.root).toBeDefined()
  })
})
