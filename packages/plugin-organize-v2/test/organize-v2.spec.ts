import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import protocols from '@skein/plugin-protocols'
import commands from '@skein/plugin-commands-v2'
import screen from '@skein/plugin-screen-v2'
import markdownView from '@skein/plugin-markdown-view'
import note from '@skein/plugin-note'
import label from '@skein/plugin-label'
import workbench from '@skein/plugin-workbench'
import pointer from '@skein/plugin-pointer'
import organize from '../src/index.js'

let app: BootedApp | null = null
let host: HTMLElement | null = null

const bundle: SkeinBundle = {
  name: 'organize-v2-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: commands, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
    { plugin: label, required: true },
    { plugin: pointer, required: true },
    { plugin: workbench, required: true },
    { plugin: organize, required: true },
  ],
}

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function bootOrganize(): Promise<void> {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
  host = document.createElement('div')
  document.body.append(host)
  app.ctx.workbench.mount(host)
}

afterEach(async () => {
  app?.ctx.workbench?.unmount()
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

describe('v2 视图与整理', () => {
  it('面板切换画布 / 列表并关闭；组织命令可整理 / 撤销 / 收纳 / 取出', async () => {
    await bootOrganize()
    const a = app!.ctx.labels.create('视图一')
    app!.ctx.workbench.place(a.id, { x: 900, y: 700 })
    expect(host!.querySelector('.skein-workbench-dock')?.textContent).toContain('把卡片拖到这里')
    await app!.ctx.commands.run({ plugin: 'organize', name: 'open' })
    await waitFor(() => document.querySelector('.skein-organize-panel') !== null)
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.skein-organize-segment button')]
    expect(buttons.map((button) => button.textContent)).toEqual(['▦画布', '☰列表'])
    buttons[1]!.click()
    expect(app!.ctx.workbench.view()).toBe('list')
    expect(document.querySelector('.skein-organize-panel')).toBeNull()
    expect(host!.querySelector<HTMLElement>('.skein-workbench-list')?.hidden).toBe(false)

    await app!.ctx.commands.run({ plugin: 'organize', name: 'view', args: { view: 'canvas' } })
    expect(app!.ctx.workbench.view()).toBe('canvas')
    await app!.ctx.commands.run({ plugin: 'organize', name: 'arrange' })
    expect(app!.ctx.workbench.canUndoArrange()).toBe(true)
    await app!.ctx.commands.run({ plugin: 'organize', name: 'undo' })
    expect(app!.ctx.workbench.canUndoArrange()).toBe(false)

    await app!.ctx.commands.run({ plugin: 'organize', name: 'stow', args: { id: a.id } })
    expect(app!.ctx.workbench.stowed()).toContain(a.id)
    expect(app!.ctx.workbench.docked()).not.toContain(a.id)
    expect(app!.ctx.nodes.get('organize-stow')?.owner).toBe('organize')
    expect(app!.ctx.nodes.get('organize-stow')?.data).toMatchObject({ kind: 'stow', items: [a.id] })
    await app!.ctx.commands.run({ plugin: 'organize', name: 'unstow', args: { id: a.id } })
    expect(app!.ctx.workbench.stowed()).not.toContain(a.id)
    expect(app!.ctx.nodes.get('organize-stow')?.data).toMatchObject({ kind: 'stow', items: [] })
  })

  it('面板整理按钮和撤销按钮跟随状态', async () => {
    await bootOrganize()
    const a = app!.ctx.labels.create('面板一')
    app!.ctx.workbench.place(a.id, { x: 800, y: 600 })
    await app!.ctx.commands.run({ plugin: 'organize', name: 'open' })
    await waitFor(() => document.querySelector('.skein-organize-panel') !== null)
    const arrange = [...document.querySelectorAll<HTMLButtonElement>('.skein-organize-action')].find((button) =>
      button.textContent?.includes('整理画布'),
    )!
    const undo = [...document.querySelectorAll<HTMLButtonElement>('.skein-organize-action')].find((button) =>
      button.textContent?.includes('撤销上次整理'),
    )!
    expect(arrange.disabled).toBe(false)
    expect(undo.hidden).toBe(true)
    arrange.click()
    expect(undo.hidden).toBe(false)
    undo.click()
    expect(undo.hidden).toBe(true)
  })
})
