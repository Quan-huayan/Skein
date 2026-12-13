import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'

let app: BootedApp | null = null
let host: HTMLElement | null = null

afterEach(async () => {
  document.querySelector('.skein-search-backdrop')?.remove()
  document.querySelector('.skein-editor-backdrop')?.remove()
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

async function bootApp(): Promise<BootedApp> {
  app = await boot({
    host: {
      fs: memoryFs({
        'notes/alpha.md': '# Alpha\n\n包含苹果和香蕉。\n',
        'notes/beta.md': '# Beta\n\n另一篇笔记。\n',
      }),
      store: memoryStore(),
    },
    bundle,
  })
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.appendChild(host)
  app.ctx.ui.mount(host)
  return app
}

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function openSearch(): Promise<HTMLInputElement> {
  await app!.ctx.commands.run({ plugin: 'search', name: 'open' })
  await waitFor(() => document.querySelector('.skein-search-input') !== null)
  return document.querySelector<HTMLInputElement>('.skein-search-input')!
}

async function type(input: HTMLInputElement, value: string): Promise<void> {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('search 插件', () => {
  it('注册 topbar 命令贡献，Ctrl/Cmd+K 打开搜索面板', async () => {
    await bootApp()
    const entry = app!.ctx.commands
      .contributions('topbar')
      .find((candidate) => candidate.ref.plugin === 'search')
    expect(entry?.contribution).toMatchObject({
      label: '搜索',
      icon: '⌕',
      placement: 'topbar',
      order: 15,
    })

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
    await waitFor(() => document.querySelector('.skein-search') !== null)
    expect(document.querySelector('.skein-search')).not.toBeNull()
  })

  it('空查询列出笔记，输入正文关键词命中并可 Enter 打开', async () => {
    await bootApp()
    const input = await openSearch()
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 2)

    await type(input, '苹果')
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 1)
    expect(document.querySelector('.skein-search-title')?.textContent).toBe('Alpha')

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await waitFor(() => document.querySelector('.skein-editor') !== null)
    expect(document.querySelector('.skein-editor-path')?.textContent).toBe('notes/alpha.md')
    expect(document.querySelector('.skein-search-backdrop')).toBeNull()
  })

  it('标题匹配、上下键切换、Esc 关闭', async () => {
    await bootApp()
    const input = await openSearch()
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 2)

    await type(input, 'beta')
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 1)
    expect(document.querySelector('.skein-search-title')?.textContent).toBe('Beta')

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await waitFor(() => document.querySelector('.skein-search-backdrop') === null)

    const again = await openSearch()
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 2)
    again.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    const active = document.querySelector<HTMLElement>('.skein-search-result.is-active')
    expect(active?.dataset.index).toBe('1')
    again.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }))
    expect(document.querySelector<HTMLElement>('.skein-search-result.is-active')?.dataset.index).toBe('0')
  })

  it('匹配文本高亮；清空按钮恢复全部笔记', async () => {
    await bootApp()
    const input = await openSearch()
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 2)
    await type(input, 'alpha')
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 1)
    expect(document.querySelector('.skein-search-title mark')?.textContent).toBe('Alpha')
    const clear = document.querySelector<HTMLButtonElement>('.skein-search-clear')
    expect(clear?.hidden).toBe(false)
    clear!.click()
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 2)
    expect(input.value).toBe('')
    expect(document.querySelector<HTMLButtonElement>('.skein-search-clear')?.hidden).toBe(true)
  })

  it('command search.close 与点击 backdrop 都能关闭', async () => {
    await bootApp()
    await openSearch()
    await app!.ctx.commands.run({ plugin: 'search', name: 'close' })
    expect(document.querySelector('.skein-search-backdrop')).toBeNull()

    await openSearch()
    const backdrop = document.querySelector<HTMLElement>('.skein-search-backdrop')!
    backdrop.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
    expect(document.querySelector('.skein-search-backdrop')).toBeNull()
  })
})
