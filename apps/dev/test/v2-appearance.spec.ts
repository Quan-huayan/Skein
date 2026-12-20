import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-v2'

let app: BootedApp | null = null

afterEach(async () => {
  delete document.documentElement.dataset.skeinTheme
  delete document.documentElement.dataset.skeinUiFont
  delete document.documentElement.dataset.skeinTextFont
  document.documentElement.style.removeProperty('--skein-text-size')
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

describe('v2 外观插件', () => {
  it('设置分区完整：主题 / 界面字体 / 正文字体 / 正文大小', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    const section = app.ctx.settings.sections().find((entry) => entry.id === 'appearance')
    expect(section).toBeDefined()
    expect(section?.items.map((item) => item.key)).toEqual(
      expect.arrayContaining([
        'appearance.theme',
        'appearance.uiFont',
        'appearance.textFont',
        'appearance.textSize',
      ]),
    )

    await app.ctx.settings.set('appearance.theme', 'light')
    await app.ctx.settings.set('appearance.uiFont', 'serif')
    await app.ctx.settings.set('appearance.textFont', 'mono')
    await app.ctx.settings.set('appearance.textSize', 20)
    await waitFor(() => document.documentElement.dataset.skeinTheme === 'light')
    expect(document.documentElement.dataset.skeinUiFont).toBe('serif')
    expect(document.documentElement.dataset.skeinTextFont).toBe('mono')
    expect(document.documentElement.style.getPropertyValue('--skein-text-size')).toBe('20px')
  })
})
