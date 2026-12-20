import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import meta from '@skein/plugin-meta-sqlite'
import protocols from '@skein/plugin-protocols'
import commands from '@skein/plugin-commands-v2'
import screen from '@skein/plugin-screen-v2'
import settings from '@skein/plugin-settings'
import markdownView from '@skein/plugin-markdown-view'
import note from '@skein/plugin-note'
import exportPdf, { buildPrintableHtml } from '../src/index.js'

let app: BootedApp | null = null

const bundle: SkeinBundle = {
  name: 'export-pdf-v2-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: meta, isolate: 'store', required: true },
    { plugin: protocols, required: true },
    { plugin: commands, required: true },
    { plugin: screen, required: true },
    { plugin: settings, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
    { plugin: exportPdf, required: true },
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

describe('v2 导出 PDF', () => {
  it('单笔记自动选中、渲染预览、设置纸张；顶栏与设置分区存在', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    const record = await app.ctx.noteNodes.create({
      title: '导出测试',
      source: '# 导出测试\n\n正文\n\n```js\nconst x = 1\n```\n',
    })
    expect(app.ctx.commands.contributions('topbar').some((entry) => entry.ref.plugin === 'export-pdf')).toBe(true)
    expect(app.ctx.settings.sections().some((section) => section.id === 'export')).toBe(true)

    await app.ctx.commands.run({ plugin: 'export-pdf', name: 'pdf' })
    await waitFor(() => document.querySelector('.skein-export-panel') !== null)
    expect(document.querySelector('.skein-export-preview')?.textContent).toContain('导出测试')
    expect(document.querySelector('.skein-export-preview')?.textContent).toContain('const x = 1')
    await waitFor(
      () => !(document.querySelector<HTMLButtonElement>('.skein-export-actions .is-primary')?.disabled ?? true),
    )
    expect(document.querySelector('.skein-export-sub')?.textContent).toContain('A4')
    document.querySelector<HTMLButtonElement>('.skein-export-actions button:not(.is-primary)')?.click()

    await app.ctx.settings.set('export.paper', 'Letter')
    await app.ctx.commands.run({ plugin: 'export-pdf', name: 'pdf', args: { id: record.id } })
    await waitFor(() => document.querySelector('.skein-export-panel') !== null)
    expect(document.querySelector('.skein-export-sub')?.textContent?.startsWith('Letter')).toBe(true)
  })

  it('打印文档包含 @page、标题与 Markdown 正文', () => {
    const html = buildPrintableHtml('标题', '<h1>标题</h1><p>正文</p>', 'A4')
    expect(html).toContain('@page { size: A4 portrait;')
    expect(html).toContain('<title>标题</title>')
    expect(html).toContain('<h1>标题</h1>')
    expect(html).toContain('skein-export-print')
  })
})
