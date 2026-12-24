import { afterEach, describe, expect, it } from 'vitest'
import type { BootedApp } from '@skein/host'
import { boot } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle'
import { DEFAULT_THEME, THEME_KEY, TEXT_SIZE_KEY, UI_FONT_KEY } from '../src/index.js'

let app: BootedApp | null = null

afterEach(async () => {
  await app?.dispose()
  app = null
})

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('appearance 插件', () => {
  it('注册外观分区，并在设置变化时切换 token 与字体', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    expect(app.plugins.some((plugin) => plugin.id === 'appearance' && plugin.enabled)).toBe(true)
    const section = app.ctx.settings.sections().find((candidate) => candidate.id === 'appearance')
    expect(section?.title).toBe('外观')
    expect(section?.items.map((item) => item.key)).toEqual([
      THEME_KEY,
      UI_FONT_KEY,
      'appearance.textFont',
      TEXT_SIZE_KEY,
    ])

    // 默认跟随系统；jsdom 没有 matchMedia，按深色处理。
    expect(document.documentElement.dataset.skeinTheme).toBe('dark')
    await app.ctx.settings.set(THEME_KEY, 'light')
    await waitFor(() => document.documentElement.dataset.skeinTheme === 'light')
    await app.ctx.settings.set(THEME_KEY, DEFAULT_THEME)
    await waitFor(() => document.documentElement.dataset.skeinTheme === 'dark')

    await app.ctx.settings.set(UI_FONT_KEY, 'serif')
    await waitFor(() => document.documentElement.dataset.skeinUiFont === 'serif')
    await app.ctx.settings.set(TEXT_SIZE_KEY, 18)
    await waitFor(() =>
      document.documentElement.style.getPropertyValue('--skein-text-size') === '18px',
    )
  })

  it('设置面板里能改主题，值会持久化', async () => {
    const store = memoryStore()
    app = await boot({ host: { fs: memoryFs({}), store }, bundle })
    const host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.stage.mount(host)
    await app.ctx.commands.run({ plugin: 'settings', name: 'open' })
    const select = document.querySelector<HTMLSelectElement>(
      '[data-setting="appearance.theme"] select',
    )
    expect(select).not.toBeNull()
    select!.value = 'light'
    select!.dispatchEvent(new Event('change'))
    await waitFor(() => document.documentElement.dataset.skeinTheme === 'light')

    await app.ctx.stage.unmount()
    host.remove()
    await app.dispose()
    app = null
    app = await boot({ host: { fs: memoryFs({}), store }, bundle })
    expect(await app.ctx.settings.get(THEME_KEY)).toBe('light')
    await waitFor(() => document.documentElement.dataset.skeinTheme === 'light')
  })
})
