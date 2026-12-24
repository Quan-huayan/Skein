import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import commands from '@skein/plugin-commands-v2'
import screen from '../../plugin-screen-v2/src/index.js'
import palette from '../src/index.js'

let app: BootedApp
let ran = 0

const bundle: SkeinBundle = {
  name: 'command-palette-test',
  entries: [
    { plugin: commands, required: true },
    { plugin: screen, required: true },
    { plugin: palette, required: true },
  ],
}

beforeAll(async () => {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
  app.ctx.commands.register(
    { plugin: 'demo', name: 'hello' },
    () => {
      ran += 1
    },
    { label: '打招呼', icon: '✦', description: '测试命令', order: 5 },
  )
})

afterAll(async () => {
  await app.dispose()
})

afterEach(() => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  ran = 0
})

async function waitFor(check: () => boolean, timeoutMs = 1000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('v2 命令面板', () => {
  it('列出贡献命令，过滤并键盘运行', async () => {
    await app.ctx.commands.run({ plugin: 'commands', name: 'palette' })
    expect(app.ctx.screen.overlays).toBe(1)
    const input = document.querySelector<HTMLInputElement>('.skein-command-palette-input')
    expect(input).not.toBeNull()
    await waitFor(() => document.querySelectorAll('.skein-command-palette-item').length >= 2)
    expect(document.querySelector('.skein-command-palette')?.textContent).toContain('打招呼')
    expect(document.querySelector('.skein-command-palette')?.textContent).toContain('命令')
    input!.value = '打招'
    input!.dispatchEvent(new Event('input', { bubbles: true }))
    await waitFor(() => document.querySelectorAll('.skein-command-palette-item').length === 1)
    expect(document.querySelector('.skein-command-palette-item')?.getAttribute('aria-selected')).toBe('true')
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await waitFor(() => ran === 1)
    expect(document.querySelector('.skein-command-palette-backdrop')).toBeNull()
    expect(app.ctx.screen.overlays).toBe(0)
  })

  it('Ctrl/Cmd+Shift+P 打开，Esc 关闭，空搜索显示全部', async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true, bubbles: true }))
    expect(document.querySelector('.skein-command-palette-backdrop')).not.toBeNull()
    expect(app.ctx.screen.overlays).toBe(1)
    const input = document.querySelector<HTMLInputElement>('.skein-command-palette-input')!
    input.value = '不存在的命令'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(document.querySelector('.skein-command-palette-empty')?.textContent).toBe('没有匹配的命令。')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(document.querySelector('.skein-command-palette-backdrop')).toBeNull()
    expect(app.ctx.screen.overlays).toBe(0)
  })
})
