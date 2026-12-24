import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle'

let app: BootedApp | null = null
let host: HTMLElement | null = null

afterEach(async () => {
  host?.remove()
  host = null
  document.body.replaceChildren()
  await app?.dispose()
  app = null
})

async function bootApp(store: MemoryStoreHost = memoryStore()): Promise<BootedApp> {
  app = await boot({ host: { fs: memoryFs({ 'notes/a.md': '# A\n' }), store }, bundle })
  return app
}

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('i18n 插件', () => {
  it('默认中文；切换英文时翻译 chrome，但不翻译笔记内容', async () => {
    const booted = await bootApp()
    expect(booted.ctx.i18n.locale).toBe('zh-CN')
    expect(booted.ctx.i18n.t('设置')).toBe('设置')
    expect(booted.ctx.settings.sections().some((section) => section.id === 'language')).toBe(true)

    const button = document.createElement('button')
    button.textContent = '设置'
    const noteText = document.createElement('div')
    noteText.className = 'skein-card-title'
    noteText.textContent = '设置'
    const rowTitle = document.createElement('div')
    rowTitle.className = 'skein-row-title'
    rowTitle.textContent = '设置'
    const rowAction = document.createElement('button')
    rowAction.className = 'skein-row-action'
    rowAction.textContent = '收纳'
    document.body.append(button, noteText, rowTitle, rowAction)

    await booted.ctx.i18n.setLocale('en')
    expect(booted.ctx.i18n.locale).toBe('en')
    expect(booted.ctx.i18n.t('设置')).toBe('Settings')
    expect(booted.ctx.i18n.t('切换形态：卡片 → 紧凑')).toBe('Switch form: Card → Compact')
    await waitFor(() => button.textContent === 'Settings')
    await waitFor(() => rowAction.textContent === 'Stow')
    expect(noteText.textContent).toBe('设置')
    expect(rowTitle.textContent).toBe('设置')
    expect(document.documentElement.lang).toBe('en')

    await booted.ctx.i18n.setLocale('zh-CN')
    await waitFor(() => button.textContent === '设置')
    expect(noteText.textContent).toBe('设置')
    expect(rowTitle.textContent).toBe('设置')
    await waitFor(() => rowAction.textContent === '收纳')
    expect(document.documentElement.lang).toBe('zh-CN')
  })

  it('语言存进 settings，重启后恢复；支持跟随系统', async () => {
    const store = memoryStore()
    const first = await bootApp(store)
    await first.ctx.i18n.setLocale('en')
    expect(await first.ctx.settings.get('i18n.locale')).toBe('en')
    await app!.dispose()
    app = null

    const second = await bootApp(store)
    expect(second.ctx.i18n.locale).toBe('en')
    expect(second.ctx.i18n.t('保存')).toBe('Save')

    await second.ctx.i18n.setLocale('system')
    expect(['zh-CN', 'en']).toContain(second.ctx.i18n.locale)
    expect(await second.ctx.settings.get('i18n.locale')).toBe('system')
  })

  it('搜索面板 / 编辑器菜单等动态 chrome 会被翻译', async () => {
    const booted = await bootApp()
    await booted.ctx.settings.set('plugin.search', true)
    await waitFor(() =>
      booted.ctx.commands.list().some((ref) => ref.plugin === 'search' && ref.name === 'open'),
    )
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    booted.ctx.stage.mount(host)
    await booted.ctx.i18n.setLocale('en')
    await booted.ctx.commands.run({ plugin: 'search', name: 'open' })
    await waitFor(() => document.querySelector('.skein-search') !== null)
    await waitFor(() => document.querySelector('.skein-search-input')?.getAttribute('placeholder') === 'Search notes by title or text…')
    await waitFor(() => document.querySelector('.skein-search-section') !== null)
    expect(document.querySelector('.skein-search-section')?.textContent).toBe('All notes')
    expect(document.querySelector('.skein-search-hint kbd')?.textContent).toBe('↑')
  })
})
