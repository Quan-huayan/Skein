import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import protocols from '@skein/plugin-protocols'
import storage from '@skein/plugin-storage-fs'
import markdownView from '@skein/plugin-markdown-view'
import screen from '../../plugin-screen-v2/src/index.js'
import note from '../src/index.js'

let app: BootedApp

const bundle: SkeinBundle = {
  name: 'note-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
  ],
}

beforeAll(async () => {
  app = await boot({
    host: {
      fs: memoryFs({ 'notes/a.md': '# A\n\nalpha', 'notes/ignore.txt': 'not a note' }),
      store: memoryStore(),
    },
    bundle,
  })
})

afterAll(async () => {
  await app.ctx.nodes.flush()
  await app.dispose()
})

async function waitFor(check: () => boolean, timeoutMs = 1200): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('Markdown note 协议', () => {
  it('启动时扫描 .md 文件生成 note 节点；节点只存 owner/data', () => {
    const notes = app.ctx.noteNodes.list()
    expect(notes.map((record) => (record.data as { path: string }).path)).toEqual(['notes/a.md'])
    const record = notes[0]!
    expect(record.owner).toBe('note')
    expect(Object.keys(record).sort()).toEqual(['data', 'id', 'owner'])
    expect(record).not.toHaveProperty('type')
    expect(record).not.toHaveProperty('protocol')
    expect(app.ctx.protocols.resolve(record)?.id).toBe('markdown')
  })

  it('refresh 只补新增文件；协议按 card / row / shortcut 渲染', async () => {
    await app.ctx.storage.write('notes/b.md', new TextEncoder().encode('# B'))
    expect(await app.ctx.noteNodes.refresh()).toBe(1)
    expect(await app.ctx.noteNodes.refresh()).toBe(0)
    const record = app.ctx.noteNodes.list().find((entry) => (entry.data as { path: string }).path === 'notes/b.md')!
    for (const role of ['card', 'row', 'shortcut'] as const) {
      expect(app.ctx.protocols.interpret(record, role)?.roleName).toBe(role)
    }
    const card = app.ctx.protocols.interpret(record, 'card')!
    const element = document.createElement('div')
    card.role.render?.(record, { node: record, role: 'card', element })
    expect(element.textContent).toContain('b')
  })

  it('卡片异步读取 H1 标题与正文摘要', async () => {
    await app.ctx.storage.write('notes/rich.md', new TextEncoder().encode('# 富文本标题\n\n这是正文摘要，带 **Markdown** 语法。'))
    await app.ctx.noteNodes.refresh()
    const record = app.ctx.noteNodes.findByPath('notes/rich.md')!
    const card = app.ctx.protocols.interpret(record, 'card')!
    const element = document.createElement('div')
    card.role.render?.(record, { node: record, role: 'card', element })
    await waitFor(() => element.querySelector('.skein-note-card-title')?.textContent === '富文本标题')
    expect(element.querySelector('.skein-note-card-excerpt')?.textContent).toContain('这是正文摘要')
  })

  it('笔记形态：只改节点数据，measure / 渲染随形态变化', async () => {
    const record = app.ctx.noteNodes.list().find((entry) => (entry.data as { path: string }).path === 'notes/a.md')!
    app.ctx.noteNodes.setForm(record.id, 'node')
    const updated = app.ctx.nodes.get(record.id)!
    expect((updated.data as { form?: string }).form).toBe('node')
    const card = app.ctx.protocols.interpret(updated, 'card')!
    expect(card.role.measure?.(updated, {})).toEqual({ w: 100, h: 100 })
    const element = document.createElement('div')
    card.role.render?.(updated, { node: updated, role: 'card', element })
    expect(element.querySelector('.skein-note-form-node')).not.toBeNull()
    expect(element.querySelector('.skein-note-form-node.is-circle')).not.toBeNull()
    expect(element.querySelector('.skein-note-card-excerpt')).toBeNull()

    app.ctx.noteNodes.setForm(record.id, 'preview')
    const preview = app.ctx.nodes.get(record.id)!
    expect(app.ctx.protocols.interpret(preview, 'card')!.role.measure?.(preview, {})).toEqual({ w: 380, h: 320 })
    const previewEl = document.createElement('div')
    app.ctx.protocols.interpret(preview, 'card')!.role.render?.(preview, { node: preview, role: 'card', element: previewEl })
    const formButton = previewEl.querySelector<HTMLButtonElement>('.skein-note-form')!
    expect(formButton).not.toBeNull()
    formButton.click()
    expect((app.ctx.nodes.get(record.id)!.data as { form?: string }).form).toBe('cover')
  })

  it('delete：删除源文件、历史、草稿、节点与 note 直连引用；不替别的插件清理节点', async () => {
    const created = await app.ctx.noteNodes.create({ title: '删除测试', source: '# 删除测试\n\n正文' })
    const path = (created.data as { path: string }).path
    const current = (await app.ctx.noteNodes.read(created.id))!
    await app.ctx.noteNodes.save(created.id, '# 删除测试\n\n正文', current.hash, { forceSnapshot: true })
    await app.ctx.noteNodes.saveDraft(created.id, '草稿', current.hash)
    expect(await app.ctx.noteNodes.historyVersions(created.id)).toHaveLength(1)
    const other = app.ctx.noteNodes.list().find((entry) => entry.id !== created.id)!
    const source = await app.ctx.noteNodes.create({ title: '引用者', source: '# 引用者\n\n正文' })
    app.ctx.nodes.update(source.id, 'note', {
      ...(source.data as Record<string, unknown>),
      links: [created.id],
    } as never)
    // 没有安装 block / relation 插件时，note 不应该越权删除它们的节点。
    const foreign = app.ctx.nodes.spawn('foreign', {
      kind: 'foreign',
      note: created.id,
    } as never)
    await app.ctx.noteNodes.delete(created.id)
    expect(app.ctx.nodes.get(created.id)).toBeNull()
    expect(app.ctx.nodes.get(foreign.id)).not.toBeNull()
    expect((app.ctx.nodes.get(source.id)?.data as { links?: string[] }).links).toEqual([])
    expect(await app.ctx.storage.read(path).catch(() => null)).toBeNull()
    expect(await app.ctx.noteNodes.draft(created.id)).toBeNull()
    expect(await app.ctx.noteNodes.historyVersions(created.id)).toEqual([])
  })

  it('rename：移动源文件并更新节点 path；冲突与非法扩展名报错', async () => {
    const created = await app.ctx.noteNodes.create({ title: '改名', source: '# 改名\n\n正文' })
    const from = (created.data as { path: string }).path
    await app.ctx.noteNodes.rename(created.id, 'notes/改名新.md')
    expect((app.ctx.nodes.get(created.id)?.data as { path: string }).path).toBe('notes/改名新.md')
    expect(await app.ctx.storage.read(from).catch(() => null)).toBeNull()
    expect(await app.ctx.storage.read('notes/改名新.md').catch(() => null)).not.toBeNull()
    expect(app.ctx.noteNodes.findByPath('notes/改名新.md')?.id).toBe(created.id)
    await expect(app.ctx.noteNodes.rename(created.id, 'notes/a.md')).rejects.toThrow('目标路径已被占用')
    await expect(app.ctx.noteNodes.rename(created.id, 'notes/改名.txt')).rejects.toThrow('目标必须是 .md 文件')
  })

  it('embedHtml：note / heading / block / 图片嵌入，深度受限', async () => {
    const target = await app.ctx.noteNodes.create({
      title: '嵌入目标',
      source: '# 嵌入目标\n\n嵌入块内容 ^blk\n',
    })
    const targetPath = (target.data as { path: string }).path
    const note = await app.ctx.noteNodes.embedHtml(targetPath)
    expect(note).toContain('skein-md-embed-note')
    expect(note).toContain('嵌入目标')
    expect(note).toContain('嵌入块内容')
    const block = await app.ctx.noteNodes.embedHtml(`${targetPath}#^blk`)
    expect(block).toContain('skein-md-embed-block')
    expect(block).toContain('嵌入块内容')
    const heading = await app.ctx.noteNodes.embedHtml(`${targetPath}#嵌入目标`)
    expect(heading).toContain('skein-md-embed-note')
    await app.ctx.storage.write('assets/p.png', new Uint8Array([1, 2, 3]))
    const image = await app.ctx.noteNodes.embedHtml('assets/p.png')
    expect(image).toContain('data-vault-src="assets/p.png"')
    expect(image).toContain('skein-md-embed-image')
    expect(await app.ctx.noteNodes.embedHtml('missing.md')).toBeNull()
    const deep = await app.ctx.noteNodes.embedHtml(targetPath, 4)
    expect(deep).toContain('…')
  })

  it('activate 走共享 Markdown 阅读层', async () => {
    const record = app.ctx.noteNodes.list().find((entry) => (entry.data as { path: string }).path === 'notes/a.md')!
    const card = app.ctx.protocols.interpret(record, 'card')!
    await card.role.activate?.(record)
    const dialog = document.querySelector('.skein-markdown-view-dialog')
    expect(dialog?.querySelector('h1')?.textContent).toBe('A')
    expect(dialog?.textContent).toContain('alpha')
    expect(dialog?.querySelector('.skein-markdown-view-edit')).not.toBeNull()
    dialog?.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
  })
})
