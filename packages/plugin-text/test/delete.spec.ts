import { afterEach, describe, expect, it } from 'vitest'
import { bootUi, noteNodes, waitFor, type UiHarness } from './harness.js'

let harness: UiHarness | null = null

afterEach(async () => {
  harness?.dom.remove()
  await harness?.app.dispose()
  harness = null
})

function refId(nodeId: string): string {
  const ref = harness!.app.ctx.workspace.doc().nodes[nodeId]?.ref
  if (!ref || !('id' in ref)) throw new Error('没有 note ref')
  return ref.id
}

function idsSnapshot(): Record<string, unknown> {
  const raw = harness!.fs.snapshot()['.skein/ids.json']
  if (!raw) return {}
  try {
    return JSON.parse(raw).notes ?? {}
  } catch {
    return {}
  }
}

describe('删除笔记', () => {
  it('confirm=true 删除 md、ids、画布节点、历史与索引', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n正文\n', 'notes/b.md': '# B\n' })
    await waitFor(() => document.querySelectorAll('.skein-card').length === 2)
    const node = noteNodes(harness).find(
      (candidate) => candidate.ref && 'id' in candidate.ref && candidate.ref.type === 'note' &&
        candidate.ref.id === refId(candidate.id),
    )!
    const id = refId(node.id)
    harness.fs.write(`history/${id}/1-deadbeef.md`, new TextEncoder().encode('# 旧版本\n'))

    await harness.app.ctx.commands.run({
      plugin: 'text',
      name: 'delete',
      args: { id, confirm: true },
    })
    await waitFor(() => noteNodes(harness!).length === 1)
    expect(harness.fs.snapshot()['notes/a.md']).toBeUndefined()
    expect(harness.fs.snapshot()[`history/${id}/1-deadbeef.md`]).toBeUndefined()
    expect(idsSnapshot()[id]).toBeUndefined()
    const doc = harness.app.ctx.workspace.doc()
    expect(
      Object.values(doc.nodes).some(
        (candidate) =>
          candidate.ref !== undefined &&
          'id' in candidate.ref &&
          candidate.ref.id === id,
      ),
    ).toBe(false)
    const hits = await harness.app.ctx.index.query({ kind: 'note', text: 'A' })
    expect(hits.some((hit) => hit.key === id)).toBe(false)
  })

  it('打开编辑器时删除，视图和 tab 一起消失且文件不会复活', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n正文\n' })
    await waitFor(() => document.querySelector('.skein-card') !== null)
    const node = noteNodes(harness)[0]!
    const id = refId(node.id)
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'open', args: { id } })
    await waitFor(() => document.querySelector('.skein-editor') !== null)

    await harness.app.ctx.commands.run({
      plugin: 'text',
      name: 'delete',
      args: { id, confirm: true },
    })
    await waitFor(() => document.querySelector('.skein-editor') === null)
    await waitFor(() => document.querySelector('.skein-card') === null)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(harness.fs.snapshot()['notes/a.md']).toBeUndefined()
    expect(harness.app.ctx.workspace.doc().nodes[node.id]).toBeUndefined()
  })

  it('不带 confirm 时先出确认框；卡片上的删除按钮走同一个确认框', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    await waitFor(() => document.querySelector('.skein-card') !== null)
    const node = noteNodes(harness)[0]!
    const id = refId(node.id)

    document.querySelector<HTMLButtonElement>('.skein-card-delete')!.click()
    await waitFor(() => document.querySelector('.skein-confirm') !== null)
    expect(document.querySelector('.skein-confirm')?.textContent).toContain('删除笔记？')
    expect(harness.fs.snapshot()['notes/a.md']).toBeDefined()
    document.querySelector<HTMLButtonElement>('.skein-confirm-cancel')!.click()
    await waitFor(() => document.querySelector('.skein-confirm') === null)
    expect(harness.fs.snapshot()['notes/a.md']).toBeDefined()

    await harness.app.ctx.commands.run({
      plugin: 'text',
      name: 'delete',
      args: { id },
    })
    await waitFor(() => document.querySelector('.skein-confirm') !== null)
    document.querySelector<HTMLButtonElement>('.skein-confirm-delete')!.click()
    await waitFor(() => document.querySelector('.skein-card') === null)
    expect(harness.fs.snapshot()['notes/a.md']).toBeUndefined()
  })
})
