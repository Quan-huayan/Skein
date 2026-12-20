import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type {} from '../src/index.js'
import type {} from '@skein/plugin-status'

let app: BootedApp | null = null
let dom: HTMLElement | null = null

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function bootUi(): Promise<void> {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
  await app.ctx.workspace.flush()
  dom = document.createElement('div')
  Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(dom)
  app.ctx.ui.mount(dom)
}

afterEach(async () => {
  dom?.remove()
  await app?.dispose()
  app = null
  dom = null
  document.body.replaceChildren()
})

describe('PDF 文献管理', () => {
  it('导入 PDF 字节：写 vault、建索引、放卡片，并能生成文献笔记', async () => {
    await bootUi()
    const bytes = new TextEncoder().encode('%PDF-1.4\n% fake pdf for tests\n%%EOF\n')
    const pdf = await app!.ctx.pdf.importBytes(bytes, 'Attention Is All You Need.pdf', {
      authors: ['Vaswani', 'Shazeer'],
      year: 2017,
      tags: ['transformer'],
    })
    expect(pdf.title).toBe('Attention Is All You Need')
    expect(pdf.path.startsWith('library/')).toBe(true)
    expect(pdf.path.endsWith('.pdf')).toBe(true)
    expect(app!.ctx.pdf.list()).toHaveLength(1)
    const stored = await app!.ctx.storage.read('.skein/pdfs.json')
    expect(stored).not.toBeNull()
    expect(new TextDecoder().decode(stored!.bytes)).toContain('Attention Is All You Need')
    const doc = app!.ctx.workspace.doc()
    const card = Object.values(doc.nodes).find((node) => node.type === 'pdf')
    expect(card?.ref).toEqual({ type: 'pdf', id: pdf.id })
    await waitFor(() => document.querySelector('.skein-pdf-card') !== null)
    expect(app!.ctx.workspace.doc().nodes['status-pdf']?.type).toBe('status')

    const created = await app!.ctx.pdf.createNote(pdf.id)
    expect(created).not.toBeNull()
    expect(app!.ctx.notes.note(created!.id)?.source).toContain(pdf.path)
    expect(app!.ctx.pdf.get(pdf.id)?.noteId).toBe(created!.id)

    // 面板能打开；文献仍在库中。
    await app!.ctx.commands.run({ plugin: 'pdf', name: 'library' })
    await waitFor(() => document.querySelector('.skein-pdf-library-panel') !== null)
    expect(document.querySelector('.skein-pdf-library-panel')?.textContent).toContain('Attention Is All You Need')

    await app!.ctx.pdf.remove(pdf.id)
    expect(app!.ctx.pdf.list()).toHaveLength(0)
    expect(Object.values(app!.ctx.workspace.doc().nodes).some((node) => node.ref !== undefined && 'type' in node.ref && node.ref.type === 'pdf')).toBe(false)
    expect(await app!.ctx.storage.read(pdf.path)).toBeNull()
  })
})
