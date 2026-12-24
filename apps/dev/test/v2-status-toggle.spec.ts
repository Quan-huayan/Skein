import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-v2'

let app: BootedApp | null = null
let host: HTMLElement | null = null

afterEach(async () => {
  app?.ctx.stage?.unmount()
  host?.remove()
  host = null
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

describe('v2 状态栏设置', () => {
  it('status.visible 写入后立刻隐藏 / 显示，并同步节点与提示', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    await app.ctx.settings.set('plugin.status', true)
    await app.ctx.settings.set('plugin.todos', true)
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.stage.mount(host)
    const bar = (): HTMLElement | null => document.querySelector('.v2-statusbar')
    await waitFor(() => bar() !== null)
    expect(bar()?.hidden).toBe(false)
    await app.ctx.settings.set('status.visible', false)
    await waitFor(() => bar()?.hidden === true)
    expect(getComputedStyle(bar()!).display).toBe('none')
    expect((app.ctx.nodes.get('statusbar-main')?.data as { visible?: boolean }).visible).toBe(false)
    expect(Array.from(document.querySelectorAll('.skein-screen-toast')).some((node) => node.textContent === '状态栏已隐藏')).toBe(true)
    await app.ctx.settings.set('status.visible', true)
    await waitFor(() => bar()?.hidden === false)
    expect(getComputedStyle(bar()!).display).not.toBe('none')
    expect((app.ctx.nodes.get('statusbar-main')?.data as { visible?: boolean }).visible).toBe(true)
    expect(Array.from(document.querySelectorAll('.skein-screen-toast')).some((node) => node.textContent === '状态栏已显示')).toBe(true)
  })
})
