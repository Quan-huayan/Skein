import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import protocols from '@skein/plugin-protocols'
import commands from '@skein/plugin-commands'
import screen from '@skein/plugin-screen'
import note from '@skein/plugin-note'
import markdownView from '@skein/plugin-markdown-view'
import workbench from '@skein/plugin-workbench'
import pointer from '@skein/plugin-pointer'
import stage from '@skein/plugin-stage'
import { bundle as appBundle } from '@skein/bundle'
import macro from '../src/index.js'

let app: BootedApp | null = null
let host: HTMLElement | null = null

const bundle: SkeinBundle = {
  name: 'macro-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: commands, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
    { plugin: pointer, required: true },
    { plugin: workbench, required: true },
    { plugin: stage, required: true },
    { plugin: macro, required: true },
  ],
}

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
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

describe('宏', () => {
  it('宏 / 命令节点按节点保存，命令步骤与笔记步骤都能执行', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    let calls = 0
    app.ctx.commands.register({ plugin: 'test', name: 'ping' }, () => {
      calls += 1
    })
    const macro = await app.ctx.macro.createMacro('测试宏', [
      { id: 'step-1', kind: 'command', command: { plugin: 'test', name: 'ping' } },
    ])
    expect(app.ctx.nodes.list('macro').some((node) => node.id === macro.id)).toBe(true)
    expect(app.ctx.workbench.items().some((item) => item.node === macro.id)).toBe(true)
    await app.ctx.macro.runNode(macro.id)
    expect(calls).toBe(1)
    expect(app.ctx.macro.functionalNodes()).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: macro.id, type: 'macro', steps: 1 })]),
    )
    expect(app.ctx.macro.getMacro(macro.id)?.name).toBe('测试宏')

    const noteMacro = await app.ctx.macro.createMacro('写笔记', [
      {
        id: 'step-2',
        kind: 'note',
        title: '宏创建的笔记',
        source: '# {{title}}\n\n{{date}}\n',
      },
    ])
    await app.ctx.macro.runNode(noteMacro.id)
    const created = app.ctx.noteNodes
      .list()
      .find((record) => (record.data as { path?: string }).path?.includes('宏创建的笔记'))
    expect(created).toBeTruthy()
    const doc = await app.ctx.noteNodes.read(created!.id)
    expect(doc?.source).toContain('# 宏创建的笔记')
  })

  it('宏模板保存 / 列表 / 从模板创建；命令节点可放到画布', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    app.ctx.commands.register({ plugin: 'test', name: 'hello' }, () => undefined, {
      label: '测试命令',
      icon: '★',
      placement: 'topbar',
      order: 999,
    })
    const macro = await app.ctx.macro.createMacro('模板宏', [
      { id: 'step-1', kind: 'command', command: { plugin: 'test', name: 'hello' } },
    ])
    const template = await app.ctx.macro.saveTemplate(macro.id)
    expect(app.ctx.macro.templates()).toHaveLength(1)
    expect(await app.ctx.storage.read('.skein/macros.json')).not.toBeNull()
    const copy = await app.ctx.macro.createFromTemplate(template.id, '模板副本')
    expect(copy).not.toBeNull()
    expect(app.ctx.macro.functionalNodes().filter((node) => node.type === 'macro')).toHaveLength(2)
    await app.ctx.macro.removeTemplate(template.id)
    expect(app.ctx.macro.templates()).toHaveLength(0)

    const placed = await app.ctx.macro.placeCommand({ plugin: 'test', name: 'hello' }, {
      label: '测试命令',
      icon: '★',
      placement: 'topbar',
      order: 999,
    })
    expect(app.ctx.workbench.items().some((item) => item.node === placed.id)).toBe(true)
    expect(app.ctx.macro.functionalNodes().some((node) => node.type === 'command' && node.label === '测试命令')).toBe(true)
  })

  it('宏节点协议渲染 card / shortcut，并可打开宏面板', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    const macro = await app.ctx.macro.createMacro('协议宏', [
      { id: 'step-1', kind: 'command', command: { plugin: 'test', name: 'missing' } },
    ])
    const record = app.ctx.nodes.get(macro.id)!
    const card = app.ctx.protocols.interpret(record, 'card')
    expect(card?.protocol.id).toBe('macro')
    const element = document.createElement('div')
    card?.role.render?.(record, { node: record, role: 'card', element })
    expect(element.textContent).toContain('协议宏')
    expect(element.querySelector('.skein-macro-card-icon')?.textContent).toBe('⌘')
    const shortcut = app.ctx.protocols.interpret(record, 'shortcut')
    const shortcutEl = document.createElement('div')
    shortcut?.role.render?.(record, { node: record, role: 'shortcut', element: shortcutEl })
    expect(shortcutEl.textContent).toContain('协议宏')

    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.stage.mount(host)
    await app.ctx.commands.run({ plugin: 'macro', name: 'open' })
    await waitFor(() => document.querySelector('.skein-macro-panel') !== null)
    expect(document.querySelector('.skein-macro-panel')?.textContent).toContain('协议宏')
  })

  it('宏面板是 stage surface：关闭保留节点 / DOM，插件热拔插后恢复', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle: appBundle })
    await app.ctx.settings.set('plugin.macro', true)
    await waitFor(() => app!.ctx.get('macro', false) !== undefined)
    const macro = await app.ctx.macro.createMacro('面板验收宏', [
      { id: 'step-1', kind: 'command', command: { plugin: 'test', name: 'missing' } },
    ])
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.stage.mount(host)

    await app.ctx.commands.run({ plugin: 'macro', name: 'open' })
    await waitFor(() => document.querySelector('.skein-macro-panel') !== null)
    expect(document.querySelector('.skein-screen-overlay')).toBeNull()
    expect(app.ctx.nodes.get('macro-panel')?.data).toMatchObject({ kind: 'macro-panel', open: true })
    const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="macro-panel"]')!
    const panel = wrapper.querySelector<HTMLElement>('.skein-macro-panel')!
    expect(panel.textContent).toContain('面板验收宏')

    panel.querySelector<HTMLButtonElement>('.skein-macro-close')!.click()
    await waitFor(() => wrapper.hidden === true)
    expect(app.ctx.nodes.get('macro-panel')).not.toBeNull()
    expect(wrapper.querySelector('.skein-macro-panel')).toBe(panel)
    await app.ctx.commands.run({ plugin: 'macro', name: 'open' })
    await waitFor(() => wrapper.hidden === false)
    expect(document.querySelector('.skein-macro-panel')).toBe(panel)

    const edit = [...panel.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === '编辑',
    )!
    edit.click()
    await waitFor(() => document.querySelector('.skein-macro-editor-panel') !== null)
    expect(document.querySelector('.skein-screen-overlay')).toBeNull()
    expect(app.ctx.nodes.get('macro-editor-panel')?.data).toMatchObject({
      kind: 'macro-editor-panel',
      open: true,
      macroId: macro.id,
    })
    const editorWrapper = document.querySelector<HTMLElement>(
      '.skein-stage-item[data-node-id="macro-editor-panel"]',
    )!
    const editorPanel = editorWrapper.querySelector<HTMLElement>('.skein-macro-editor-panel')!
    expect(editorPanel.querySelector<HTMLInputElement>('.skein-macro-field input')?.value).toBe('面板验收宏')
    editorPanel.querySelector<HTMLButtonElement>('.skein-macro-close')!.click()
    await waitFor(() => editorWrapper.hidden === true)
    expect(app.ctx.nodes.get('macro-editor-panel')).not.toBeNull()

    edit.click()
    await waitFor(() => editorWrapper.hidden === false)
    expect(editorWrapper.querySelector('.skein-macro-editor-panel')).not.toBeNull()
    expect(editorWrapper.querySelector<HTMLInputElement>('.skein-macro-field input')?.value).toBe('面板验收宏')

    await app.ctx.settings.set('plugin.macro', false)
    await waitFor(() => document.querySelector('.skein-stage-item[data-node-id="macro-panel"].is-missing') !== null)
    await waitFor(() => document.querySelector('.skein-stage-item[data-node-id="macro-editor-panel"].is-missing') !== null)
    expect(app.ctx.nodes.get('macro-panel')?.data).toMatchObject({ open: true })
    expect(app.ctx.nodes.get('macro-editor-panel')?.data).toMatchObject({ open: true, macroId: macro.id })
    await app.ctx.settings.set('plugin.macro', true)
    await waitFor(() => {
      const restored = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="macro-panel"]')
      const restoredEditor = document.querySelector<HTMLElement>(
        '.skein-stage-item[data-node-id="macro-editor-panel"]',
      )
      return (
        restored?.hidden === false &&
        restored.querySelector('.skein-macro-panel') !== null &&
        restoredEditor?.hidden === false &&
        restoredEditor.querySelector('.skein-macro-editor-panel') !== null
      )
    })
    expect(document.querySelector('.skein-macro-panel')?.textContent).toContain('面板验收宏')
  })
})
