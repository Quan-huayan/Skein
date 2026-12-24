import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import screen from '../../plugin-screen-v2/src/index.js'
import markdownView from '../src/index.js'

let app: BootedApp

const bundle: SkeinBundle = {
  name: 'markdown-view-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
  ],
}

beforeAll(async () => {
  app = await boot({
    host: {
      fs: memoryFs({ 'notes/view.md': '# 说明\n\n**导数**是变化率。\n' }),
      store: memoryStore(),
    },
    bundle,
  })
})

afterAll(async () => {
  await app.dispose()
})

afterEach(() => {
  document.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
})

async function waitFor(check: () => boolean, timeoutMs = 1200): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('Markdown 阅读层', () => {
  it('读取 vault 文件并渲染带标题的阅读层', async () => {
    await app.ctx.markdownView.open('导数', 'notes/view.md')
    expect(app.ctx.screen.overlays).toBe(1)
    const dialog = document.querySelector('.skein-markdown-view-dialog')
    expect(dialog?.querySelector('h2')?.textContent).toBe('导数')
    expect(dialog?.querySelector('h1')?.textContent).toBe('说明')
    expect(dialog?.querySelector('strong')?.textContent).toBe('导数')
    expect(dialog?.querySelector('.skein-markdown-view-edit')).toBeNull()
    dialog?.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
    expect(document.querySelector('.skein-markdown-view-dialog')).toBeNull()
    expect(app.ctx.screen.overlays).toBe(0)
  })

  it('文件不存在时显示错误而不是崩溃', async () => {
    await app.ctx.markdownView.open('缺失', 'notes/missing.md')
    expect(app.ctx.screen.overlays).toBe(1)
    expect(document.querySelector('.skein-markdown-view-error')?.textContent).toContain('找不到 Markdown 文件')
    document.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
    expect(app.ctx.screen.overlays).toBe(0)
  })
  it('editable 打开后可以编辑源码、保存并重新阅读', async () => {
    await app.ctx.storage.write('notes/edit.md', new TextEncoder().encode('# 旧标题\n\nold body'))
    await app.ctx.markdownView.open('编辑', 'notes/edit.md', { editable: true })
    expect(app.ctx.screen.overlays).toBe(1)
    const edit = document.querySelector<HTMLButtonElement>('.skein-markdown-view-edit')
    expect(edit).not.toBeNull()
    edit!.click()
    const textarea = document.querySelector<HTMLTextAreaElement>('.skein-markdown-view-textarea')
    expect(textarea?.value).toContain('old body')
    textarea!.value = '# 新标题\n\nnew body'
    document.querySelector<HTMLButtonElement>('.skein-markdown-view-button.is-primary')!.click()
    await waitFor(() => document.querySelector('.skein-markdown-view-textarea') === null)
    await waitFor(() => document.querySelector('.skein-markdown-view-dialog')?.textContent?.includes('new body') === true)
    expect(document.querySelector('.skein-markdown-view-dialog')?.querySelector('h1')?.textContent).toBe('新标题')
    const stored = await app.ctx.storage.read('notes/edit.md')
    expect(new TextDecoder().decode(stored!.bytes)).toBe('# 新标题\n\nnew body')
    document.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
    expect(app.ctx.screen.overlays).toBe(0)
  })
})
