import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-v2'

let app: BootedApp | null = null
let host: HTMLElement | null = null

afterEach(async () => {
  app?.ctx.workbench?.unmount()
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('v2 国际化', () => {
  it('v2 bundle 含 i18n；英文下翻译 chrome，保留用户内容', async () => {
    app = await boot({
      host: { fs: memoryFs({ 'notes/a.md': '# 设置\n\n正文' }), store: memoryStore() },
      bundle,
    })
    expect(app.ctx.i18n).toBeDefined()
    expect(app.ctx.settings.sections().some((section) => section.id === 'language')).toBe(true)
    await app.ctx.settings.set('plugin.status', true)
    await app.ctx.settings.set('plugin.todos', true)
    const record = app.ctx.noteNodes.findByPath('notes/a.md')!
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.workbench.place(record.id)
    app.ctx.workbench.mount(host)
    await waitFor(() => host!.querySelector('.skein-note-card-title')?.textContent === '设置')

    await app.ctx.i18n.setLocale('en')
    await waitFor(() => document.querySelector('.v2-statusbar')?.textContent?.includes('No open todos') === true)
    expect(host.querySelector('.skein-note-card-title')?.textContent).toBe('设置')
    const formButton = host.querySelector<HTMLButtonElement>('.skein-note-form')!
    await waitFor(() => formButton.getAttribute('title') === 'Switch note form: Card')
    expect(document.querySelector('.v2-statusbar')?.getAttribute('aria-label')).toBe('Status bar')

    app.ctx.workbench.setView('list')
    await waitFor(() => document.querySelector('.skein-workbench-list-heading')?.textContent?.startsWith('Canvas · ') === true)
    await app.ctx.i18n.setLocale('zh-CN')
    await waitFor(() => document.querySelector('.v2-statusbar')?.textContent?.includes('待办已清空') === true)
    expect(host.querySelector<HTMLButtonElement>('.skein-editor')?.textContent ?? '').not.toContain('Settings')
  })
})
