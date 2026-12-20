import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import { buildPrintableHtml, resolveActiveNoteId } from '../src/index.js'

let app: BootedApp | null = null
let dom: HTMLElement | null = null

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function bootUi(seed: Record<string, string> = {}): Promise<void> {
  app = await boot({ host: { fs: memoryFs(seed), store: memoryStore() }, bundle })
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

describe('导出 PDF', () => {
  it('解析当前打开的笔记，渲染可打印预览', async () => {
    await bootUi({ 'notes/a.md': '# 导出测试\n\n正文\n\n```js\nconst x = 1\n```\n' })
    const id = (() => {
      const node = Object.values(app!.ctx.workspace.doc().nodes).find((entry) => entry.type === 'note')
      const ref = node?.ref
      return ref && 'id' in ref ? ref.id : ''
    })()
    expect(id).toBeTruthy()
    expect(await resolveActiveNoteId(app!.ctx)).toBeNull()
    await app!.ctx.commands.run({ plugin: 'text', name: 'open', args: { id } })
    await waitFor(() => document.querySelector('.skein-editor') !== null)
    expect(await resolveActiveNoteId(app!.ctx)).toBe(id)
    expect(
      app!.ctx.commands.contributions('topbar').some((entry) => entry.ref.plugin === 'export-pdf'),
    ).toBe(true)
    await app!.ctx.commands.run({ plugin: 'export-pdf', name: 'pdf', args: { id } })
    await waitFor(() => document.querySelector('.skein-export-panel') !== null)
    expect(document.querySelector('.skein-export-preview')?.textContent).toContain('导出测试')
    await waitFor(
      () =>
        !(document.querySelector<HTMLButtonElement>('.skein-export-actions .is-primary')?.disabled ?? true),
    )
  })

  it('打印文档包含 @page、标题与 Markdown 正文', () => {
    const html = buildPrintableHtml('标题', '<h1>标题</h1><p>正文</p>', 'A4')
    expect(html).toContain('@page { size: A4 portrait;')
    expect(html).toContain('<title>标题</title>')
    expect(html).toContain('<h1>标题</h1>')
    expect(html).toContain('skein-export-print')
  })
})
