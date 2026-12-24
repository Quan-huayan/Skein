import { afterEach, describe, expect, it, vi } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import commands from '@skein/plugin-commands'
import protocols from '@skein/plugin-protocols'
import screen from '@skein/plugin-screen'
import todos from '@skein/plugin-todos'
import schedule from '@skein/plugin-schedule'
import pointer from '@skein/plugin-pointer'
import stagePlugin from '@skein/plugin-stage'
import status from '@skein/plugin-status'

let app: BootedApp | null = null
let host: HTMLElement | null = null

const bundle: SkeinBundle = {
  name: 'status-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: commands, required: true },
    { plugin: protocols, required: true },
    { plugin: pointer, required: true },
    { plugin: screen, required: true },
    { plugin: stagePlugin, required: true },
    { plugin: status, required: true },
    { plugin: todos, required: false },
    { plugin: schedule, required: false },
  ],
}

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

afterEach(async () => {
  app?.ctx.stage?.unmount()
  host?.remove()
  host = null
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
  await app?.dispose()
  app = null
})

async function bootStage(): Promise<BootedApp> {
  const booted = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
  app = booted
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(host)
  app.ctx.stage.mount(host)
  return booted
}

describe('状态栏', () => {
  it('待办 / 日程通过 status 贡献出现在底部状态栏', async () => {
    const ctx = (await bootStage()).ctx
    await waitFor(() => document.querySelectorAll('.skein-statusbar .skein-status-chip').length >= 2)
    const bar = document.querySelector('.skein-statusbar')
    expect(bar).not.toBeNull()
    expect(bar?.textContent).toContain('待办')
    expect(bar?.textContent).toContain('日程')
    expect(ctx.status.contributions().map((contribution) => contribution.id)).toEqual(
      expect.arrayContaining(['todos', 'schedule']),
    )
    expect(ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'statusbar')).toBe(true)
    expect(ctx.nodes.get('status-todos')?.data).toMatchObject({ kind: 'status-item', contributionId: 'todos' })
    expect(ctx.nodes.get('status-schedule')?.data).toMatchObject({ kind: 'status-item', contributionId: 'schedule' })
    expect((ctx.nodes.get('statusbar-main')?.data as { items?: string[] }).items).toEqual(
      expect.arrayContaining(['status-todos', 'status-schedule']),
    )
    // 状态栏作为 stage 表面挂载：stage 持有 wrapper，插件持有内部 DOM。
    const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="statusbar-main"]')
    expect(wrapper).not.toBeNull()
    expect(wrapper?.querySelector('.skein-statusbar')).toBe(bar)
    expect(ctx.stage.items().find((item) => item.node === 'statusbar-main')?.placement).toEqual({
      kind: 'dock',
      edge: 'bottom',
      size: 30,
    })
  })

  it('贡献可注册 / 刷新 / 移除；remove 与 ensure 可重建状态栏', async () => {
    const ctx = (await bootStage()).ctx
    await waitFor(() => document.querySelector('.skein-statusbar') !== null)
    const element = document.createElement('button')
    element.className = 'skein-status-chip'
    element.textContent = '自定义'
    const update = vi.fn()
    const dispose = vi.fn()
    const unregister = ctx.status.register({
      id: 'custom',
      order: 1,
      render: () => ({ element, update, dispose }),
    })
    await waitFor(() => document.querySelector('.skein-statusbar')?.textContent?.includes('自定义') === true)
    expect(ctx.nodes.get('status-custom')?.data).toMatchObject({ kind: 'status-item', contributionId: 'custom' })
    expect(update).toHaveBeenCalled()
    ctx.status.refresh()
    expect(update.mock.calls.length).toBeGreaterThan(1)
    unregister()
    expect(element.isConnected).toBe(false)
    expect(dispose).toHaveBeenCalled()
    expect(ctx.nodes.get('status-custom')).toBeNull()

    await ctx.status.remove()
    await waitFor(() => document.querySelector('.skein-statusbar') === null)
    await waitFor(() => ctx.stage.items().every((item) => item.node !== 'statusbar-main'))
    expect(ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'statusbar')).toBe(false)
    expect(ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'status-item')).toBe(false)
    await ctx.status.ensure(true)
    await waitFor(() => document.querySelector('.skein-statusbar') !== null)
    expect(ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'statusbar')).toBe(true)
    expect(ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'status-item')).toBe(true)
    expect(ctx.nodes.get('status-todos')?.data).toMatchObject({ kind: 'status-item', contributionId: 'todos' })
    expect(ctx.nodes.get('status-schedule')?.data).toMatchObject({ kind: 'status-item', contributionId: 'schedule' })
    expect((ctx.nodes.get('statusbar-main')?.data as { items?: string[] }).items).toEqual(
      expect.arrayContaining(['status-todos', 'status-schedule']),
    )
  })

  it('隐藏状态栏通过舞台表面隐藏，不卸载节点、不重建 DOM', async () => {
    const ctx = (await bootStage()).ctx
    await waitFor(() => document.querySelector('.skein-statusbar') !== null)
    const bar = document.querySelector<HTMLElement>('.skein-statusbar')!
    const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="statusbar-main"]')!
    ctx.status.setVisible?.(false)
    await waitFor(() => wrapper.hidden === true)
    expect(bar.hidden).toBe(true)
    ctx.status.setVisible?.(true)
    await waitFor(() => wrapper.hidden === false)
    expect(document.querySelector('.skein-statusbar')).toBe(bar)
    expect(ctx.nodes.get('statusbar-main')).not.toBeNull()
  })
})
