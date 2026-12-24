import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import protocols from '@skein/plugin-protocols'
import storage from '@skein/plugin-storage-fs'
import markdownView from '@skein/plugin-markdown-view'
import screen from '../../plugin-screen-v2/src/index.js'
import label from '../src/index.js'

let app: BootedApp

const bundle: SkeinBundle = {
  name: 'label-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: label, required: true },
  ],
}

beforeAll(async () => {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
})

afterAll(async () => {
  await app.ctx.nodes.flush()
  await app.dispose()
})

afterEach(() => {
  document.querySelector('.skein-markdown-view-backdrop')?.remove()
})

async function waitFor(check: () => boolean, timeoutMs = 1000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('标签协议', () => {
  it('标签节点只存 id / owner / data；协议由 owner 插件路由', () => {
    const record = app.ctx.labels.create('导数')
    expect(record.owner).toBe('label')
    expect(record.data).toMatchObject({ kind: 'label', text: '导数' })
    expect(Object.keys(record).sort()).toEqual(['data', 'id', 'owner'])
    expect(app.ctx.protocols.resolve(record)?.id).toBe('label')
    expect(record).not.toHaveProperty('type')
    expect(record).not.toHaveProperty('protocol')
  })

  it('协议声明 card / row / shortcut role，并渲染标签', () => {
    const record = app.ctx.labels.create('积分', { note: 'notes/integral' })
    for (const role of ['card', 'row', 'shortcut'] as const) {
      const interpretation = app.ctx.protocols.interpret(record, role)
      expect(interpretation?.roleName).toBe(role)
      expect(interpretation?.protocol.roles[role]).toBeDefined()
    }
    const card = app.ctx.protocols.interpret(record, 'card')
    const element = document.createElement('div')
    card?.role.render?.(record, { node: record, role: 'card', element })
    expect(element.textContent).toContain('积分')
    expect(element.querySelector('.skein-label-note')?.getAttribute('title')).toBe('notes/integral')
    expect(card?.role.measure?.(record, {})).toEqual({ w: 176, h: 44 })
    expect(app.ctx.protocols.interpret(record, 'bogus')).toBeNull()
  })

  it('可选 md 说明是外部资源引用；点击标签上的标记打开说明阅读层', async () => {
    await app.ctx.storage.write(
      'notes/label-desc.md',
      new TextEncoder().encode('# 说明\n\n**导数**描述函数在某一点的变化率。\n'),
    )
    const record = app.ctx.labels.create('导数', { note: 'notes/label-desc.md' })
    const interpretation = app.ctx.protocols.interpret(record, 'card')
    const element = document.createElement('div')
    interpretation?.role.render?.(record, { node: record, role: 'card', element })
    const button = element.querySelector<HTMLButtonElement>('.skein-label-note')
    expect(button).not.toBeNull()
    button!.click()
    await waitFor(() => document.querySelector('.skein-markdown-view-dialog') !== null)
    const dialog = document.querySelector('.skein-markdown-view-dialog')
    expect(dialog?.textContent).toContain('导数')
    expect(dialog?.querySelector('h1')?.textContent).toBe('说明')
    expect(dialog?.querySelector('strong')?.textContent).toBe('导数')
    expect(dialog?.querySelector('.skein-markdown-view-edit')).toBeNull()
    dialog?.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
    expect(document.querySelector('.skein-markdown-view-dialog')).toBeNull()
  })

  it('标签卡片双击内联改名；删除会清理 relation 与 note.links 引用', () => {
    const record = app.ctx.labels.create('旧标签', { id: 'label-edit-ui' })
    const card = app.ctx.protocols.interpret(record, 'card')!
    const element = document.createElement('div')
    card.role.render?.(record, { node: record, role: 'card', element })
    element.querySelector<HTMLElement>('.skein-label-card')?.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true }),
    )
    const input = element.querySelector<HTMLInputElement>('.skein-label-edit')!
    expect(input).not.toBeNull()
    input.value = '新标签'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect((app.ctx.nodes.get(record.id)?.data as { text: string }).text).toBe('新标签')
    expect(element.querySelector('.skein-label-text')?.textContent).toBe('新标签')

    const relation = app.ctx.nodes.spawn('relation', {
      kind: 'relation',
      from: record.id,
      to: 'other',
      text: '关系',
      form: 'pill',
    } as never)
    const note = app.ctx.nodes.spawn('note', {
      kind: 'markdown',
      path: 'notes/label-ref.md',
      links: [record.id],
    } as never)
    element.querySelector<HTMLButtonElement>('.skein-label-remove')!.click()
    expect(app.ctx.nodes.get(record.id)).toBeNull()
    expect(app.ctx.nodes.get(relation.id)).toBeNull()
    expect((app.ctx.nodes.get(note.id)?.data as { links?: string[] }).links).toEqual([])
  })

  it('文字可以更新，只有标签 owner 能改删', () => {
    const record = app.ctx.labels.create('旧名', { id: 'label-update' })
    const updated = app.ctx.labels.update(record.id, { text: '新名' })
    expect(updated.data).toMatchObject({ kind: 'label', text: '新名' })
    expect(() => app.ctx.nodes.update(record.id, 'other', { kind: 'label', text: 'x' })).toThrow('不能修改')
    expect(() => app.ctx.labels.create('   ')).toThrow('标签文字不能为空')
    expect(app.ctx.labels.remove(record.id)).toBe(true)
    expect(app.ctx.nodes.get(record.id)).toBeNull()
  })
})
