import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle'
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
  await app.ctx.settings.set('plugin.schedule', true)
  await app.ctx.settings.set('plugin.status', true)
  await waitFor(() => app!.ctx.get('schedule', false) !== undefined && app!.ctx.get('status', false) !== undefined)
  dom = document.createElement('div')
  Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(dom)
  app.ctx.stage.mount(dom)
}

afterEach(async () => {
  app?.ctx.stage?.unmount()
  dom?.remove()
  await app?.dispose()
  app = null
  dom = null
  document.body.replaceChildren()
})

async function bootSurface(plugin: string): Promise<void> {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle: bundle })
  await app.ctx.settings.set(`plugin.${plugin}`, true)
  await waitFor(() => app!.ctx.get(plugin, false) !== undefined)
  dom = document.createElement('div')
  Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(dom)
  app.ctx.stage.mount(dom)
}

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
    expect(app!.ctx.nodes.get('status-schedule')?.owner).toBe('status')
    const updated = await app!.ctx.schedule.update(event.id, { title: '周会' })
    expect(updated?.title).toBe('周会')
    await app!.ctx.schedule.remove(event.id)
    expect(app!.ctx.schedule.list()).toHaveLength(0)
  })

  it('面板是 stage surface：关闭保留节点 / DOM，插件热拔插后恢复', async () => {
    await bootSurface('schedule')
    const ctx = app!.ctx
    await ctx.schedule.add({ title: '组会', start: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() })
    await ctx.commands.run({ plugin: 'schedule', name: 'open' })
    await waitFor(() => document.querySelector('.skein-schedule-panel') !== null)
    expect(ctx.nodes.get('schedule-panel')?.data).toMatchObject({ kind: 'schedule-panel', open: true })
    const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="schedule-panel"]')!
    const panel = wrapper.querySelector<HTMLElement>('.skein-schedule-panel')!
    expect(panel.textContent).toContain('组会')
    expect(document.querySelector('.skein-screen-overlay')).toBeNull()

    wrapper.querySelector<HTMLButtonElement>('.skein-schedule-close')!.click()
    await waitFor(() => wrapper.hidden === true)
    expect(ctx.nodes.get('schedule-panel')).not.toBeNull()
    expect(wrapper.querySelector('.skein-schedule-panel')).toBe(panel)

    await ctx.schedule.open()
    await waitFor(() => wrapper.hidden === false)

    await ctx.settings.set('plugin.schedule', false)
    await waitFor(() => document.querySelector('.skein-stage-item[data-node-id="schedule-panel"].is-missing') !== null)
    expect(ctx.nodes.get('schedule-panel')?.data).toMatchObject({ open: true })
    await ctx.settings.set('plugin.schedule', true)
    await waitFor(() => document.querySelector('.skein-schedule-panel') !== null)
    const restored = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="schedule-panel"]')!
    expect(restored.hidden).toBe(false)
    expect(restored.querySelector('.skein-schedule-panel')?.textContent).toContain('组会')
  })
})
