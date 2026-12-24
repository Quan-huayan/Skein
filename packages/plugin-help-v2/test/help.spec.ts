import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import commands from '@skein/plugin-commands-v2'
import screen from '../../plugin-screen-v2/src/index.js'
import help from '../src/index.js'

let app: BootedApp
let ran = 0

const bundle: SkeinBundle = {
  name: 'help-test',
  entries: [
    { plugin: commands, required: true },
    { plugin: screen, required: true },
    { plugin: help, required: true },
  ],
}

beforeAll(async () => {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
  app.ctx.commands.register(
    { plugin: 'demo', name: 'hello' },
    () => {
      ran += 1
    },
    { label: '演示命令', icon: '✦', description: '演示帮助面板运行' },
  )
})

afterAll(async () => {
  await app.dispose()
})

afterEach(() => {
  document.querySelector('.skein-help-backdrop')?.remove()
  ran = 0
})

async function waitFor(check: () => boolean, timeoutMs = 1000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('v2 帮助插件', () => {
  it('打开帮助面板：快捷键、画布手势、当前命令与重新加载入口', async () => {
    await app.ctx.commands.run({ plugin: 'help', name: 'open' })
    expect(app.ctx.screen.overlays).toBe(1)
    const panel = document.querySelector('.skein-help')
    expect(panel).not.toBeNull()
    expect(panel?.textContent).toContain('快捷键')
    expect(panel?.textContent).toContain('画布手势')
    expect(panel?.textContent).toContain('当前命令')
    expect(panel?.textContent).toContain('重新加载应用')
    expect(panel?.textContent).toContain('演示命令')
    expect(panel?.querySelector('.skein-help-reload')).not.toBeNull()
    const row = Array.from(panel!.querySelectorAll('.skein-help-command')).find((element) =>
      element.textContent?.includes('演示命令'),
    )
    row?.querySelector<HTMLButtonElement>('.skein-help-command-run')?.click()
    await waitFor(() => ran === 1)
    expect(document.querySelector('.skein-help-backdrop')).toBeNull()
    expect(app.ctx.screen.overlays).toBe(0)
  })

  it('帮助 / 重新加载命令已注册，帮助命令进入顶栏贡献', () => {
    const contributions = app.ctx.commands.contributions()
    expect(contributions.some((entry) => entry.ref.plugin === 'help' && entry.ref.name === 'open' && entry.contribution.placement === 'topbar')).toBe(true)
    expect(contributions.some((entry) => entry.ref.plugin === 'help' && entry.ref.name === 'reload' && entry.contribution.label === '重新加载')).toBe(true)
  })
})
