import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import protocols from '@skein/plugin-protocols'
import commands from '@skein/plugin-commands-v2'
import screen from '@skein/plugin-screen-v2'
import note from '@skein/plugin-note'
import markdownView from '@skein/plugin-markdown-view'
import workbench from '@skein/plugin-workbench'
import pointer from '@skein/plugin-pointer'
import pdfV2 from '../src/index.js'

let app: BootedApp | null = null

const bundle: SkeinBundle = {
  name: 'pdf-v2-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: commands, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
    { plugin: pointer, required: true },
    { plugin: workbench, required: true },
    { plugin: pdfV2, required: true },
  ],
}

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

afterEach(async () => {
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
  await app?.dispose()
  app = null
})

describe('v2 PDF 文献', () => {
  it('导入 PDF：写 vault / 索引，生成 pdf 节点与 workbench 卡片，能生成并删除文献笔记', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    const bytes = new TextEncoder().encode('%PDF-1.4\n% fake pdf for v2 tests\n%%EOF\n')
    const pdf = await app.ctx.pdf.importBytes(bytes, 'Attention Is All You Need.pdf', {
      authors: ['Vaswani', 'Shazeer'],
      year: 2017,
      tags: ['transformer'],
    })
    expect(pdf.title).toBe('Attention Is All You Need')
    expect(pdf.path.startsWith('library/')).toBe(true)
    expect(app.ctx.pdf.list()).toHaveLength(1)
    expect(await app.ctx.storage.read('.skein/pdfs.json')).not.toBeNull()

    const nodes = app.ctx.nodes.list('pdf')
    expect(nodes).toHaveLength(1)
    expect(nodes[0]?.data).toMatchObject({ kind: 'pdf', pdfId: pdf.id })
    expect(app.ctx.workbench.items().some((item) => item.node === nodes[0]?.id)).toBe(true)

    const interpretation = app.ctx.protocols.interpret(nodes[0]!, 'card')
    expect(interpretation?.protocol.id).toBe('pdf')
    const element = document.createElement('div')
    interpretation?.role.render?.(nodes[0]!, { node: nodes[0]!, role: 'card', element })
    expect(element.textContent).toContain('Attention Is All You Need')
    expect(element.querySelector('.skein-pdf-card-badge')?.textContent).toBe('PDF')

    const created = await app.ctx.pdf.createNote(pdf.id)
    expect(created).not.toBeNull()
    const doc = await app.ctx.noteNodes.read(created!.id)
    expect(doc?.source).toContain(pdf.path)
    expect(app.ctx.pdf.get(pdf.id)?.noteId).toBe(created!.id)
    expect(app.ctx.nodes.list('pdf')).toHaveLength(1)

    await app.ctx.pdf.remove(pdf.id)
    expect(app.ctx.pdf.list()).toHaveLength(0)
    expect(app.ctx.nodes.list('pdf')).toHaveLength(0)
    expect(app.ctx.workbench.items().some((item) => item.node === nodes[0]?.id)).toBe(false)
    expect(await app.ctx.storage.read(pdf.path)).toBeNull()
  })

  it('库面板挂在 v2 screen 层，能看到刚导入的文献', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    const bytes = new TextEncoder().encode('%PDF-1.4\n% fake pdf for v2 tests\n%%EOF\n')
    const pdf = await app.ctx.pdf.importBytes(bytes, 'Attention Is All You Need.pdf')
    await app.ctx.commands.run({ plugin: 'pdf', name: 'library' })
    await waitFor(() => document.querySelector('.skein-pdf-library-panel') !== null)
    expect(document.querySelector('.skein-pdf-library-panel')?.textContent).toContain(pdf.title)
    expect(document.querySelector('.skein-screen .skein-pdf-library-panel')).not.toBeNull()
  })
})
