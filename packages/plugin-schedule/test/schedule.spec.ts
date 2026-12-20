import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type {} from '../src/index.js'
import type {} from '@skein/plugin-status'

let app: BootedApp | null = null
let dom: HTMLElement | null = null

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function bootUi(): Promise<void> {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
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

describe('日程插件', () => {
  it('vault 内持久化、状态栏下一项与面板', async () => {
    await bootUi()
    const start = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
    const event = await app!.ctx.schedule.add({
      title: '组会',
      start,
      location: '会议室',
    })
    expect(event.title).toBe('组会')
    expect(app!.ctx.schedule.upcoming(1)[0]?.id).toBe(event.id)
    const stored = await app!.ctx.storage.read('.skein/schedule.json')
    expect(stored).not.toBeNull()
    expect(new TextDecoder().decode(stored!.bytes)).toContain('组会')
    await app!.ctx.commands.run({ plugin: 'schedule', name: 'open' })
    await waitFor(() => document.querySelector('.skein-schedule-panel') !== null)
    expect(document.querySelector('.skein-schedule-panel')?.textContent).toContain('组会')
    expect(app!.ctx.workspace.doc().nodes['status-schedule']?.type).toBe('status')
    const updated = await app!.ctx.schedule.update(event.id, { title: '周会' })
    expect(updated?.title).toBe('周会')
    await app!.ctx.schedule.remove(event.id)
    expect(app!.ctx.schedule.list()).toHaveLength(0)
  })
})
