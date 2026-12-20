import { afterEach, describe, expect, it, vi } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import commands from '@skein/plugin-commands-v2'
import protocols from '@skein/plugin-protocols'
import screen from '@skein/plugin-screen-v2'
import todos from '@skein/plugin-todos'
import schedule from '@skein/plugin-schedule'
import status from '../src/index.js'

let app: BootedApp | null = null

const bundle: SkeinBundle = {
  name: 'status-v2-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: commands, required: true },
    { plugin: protocols, required: true },
    { plugin: screen, required: true },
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
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
  await app?.dispose()
  app = null
})

describe('v2 状态栏', () => {
  it('待办 / 日程通过 status 贡献出现在底部状态栏', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    await waitFor(() => document.querySelectorAll('.v2-statusbar .skein-status-chip').length >= 2)
    const bar = document.querySelector('.v2-statusbar')
    expect(bar).not.toBeNull()
    expect(bar?.textContent).toContain('待办')
    expect(bar?.textContent).toContain('日程')
    expect(app.ctx.status.contributions().map((contribution) => contribution.id)).toEqual(
      expect.arrayContaining(['todos', 'schedule']),
    )
    expect(app.ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'statusbar')).toBe(true)
    expect(app.ctx.nodes.get('status-todos')?.data).toMatchObject({ kind: 'status-item', contributionId: 'todos' })
    expect(app.ctx.nodes.get('status-schedule')?.data).toMatchObject({ kind: 'status-item', contributionId: 'schedule' })
    expect((app.ctx.nodes.get('statusbar-main')?.data as { items?: string[] }).items).toEqual(
      expect.arrayContaining(['status-todos', 'status-schedule']),
    )
  })

  it('贡献可注册 / 刷新 / 移除；remove 与 ensure 可重建状态栏', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    await waitFor(() => document.querySelector('.v2-statusbar') !== null)
    const element = document.createElement('button')
    element.className = 'skein-status-chip'
    element.textContent = '自定义'
    const update = vi.fn()
    const dispose = vi.fn()
    const unregister = app.ctx.status.register({
      id: 'custom',
      order: 1,
      render: () => ({ element, update, dispose }),
    })
    await waitFor(() => document.querySelector('.v2-statusbar')?.textContent?.includes('自定义') === true)
    expect(app.ctx.nodes.get('status-custom')?.data).toMatchObject({ kind: 'status-item', contributionId: 'custom' })
    expect(update).toHaveBeenCalled()
    app.ctx.status.refresh()
    expect(update.mock.calls.length).toBeGreaterThan(1)
    unregister()
    expect(element.isConnected).toBe(false)
    expect(dispose).toHaveBeenCalled()
    expect(app.ctx.nodes.get('status-custom')).toBeNull()

    await app.ctx.status.remove()
    expect(document.querySelector('.v2-statusbar')).toBeNull()
    expect(app.ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'statusbar')).toBe(false)
    expect(app.ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'status-item')).toBe(false)
    await app.ctx.status.ensure(true)
    expect(document.querySelector('.v2-statusbar')).not.toBeNull()
    expect(app.ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'statusbar')).toBe(true)
    expect(app.ctx.nodes.list('status').some((node) => (node.data as { kind?: string }).kind === 'status-item')).toBe(true)
    expect(app.ctx.nodes.get('status-todos')?.data).toMatchObject({ kind: 'status-item', contributionId: 'todos' })
    expect(app.ctx.nodes.get('status-schedule')?.data).toMatchObject({ kind: 'status-item', contributionId: 'schedule' })
    expect((app.ctx.nodes.get('statusbar-main')?.data as { items?: string[] }).items).toEqual(
      expect.arrayContaining(['status-todos', 'status-schedule']),
    )
  })
})
