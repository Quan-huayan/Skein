import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import protocols from '@skein/plugin-protocols'
import commands from '@skein/plugin-commands-v2'
import screen from '@skein/plugin-screen-v2'
import note from '@skein/plugin-note'
import markdownView from '@skein/plugin-markdown-view'
import workbench from '@skein/plugin-workbench'
import pointer from '@skein/plugin-pointer'
import macroV2 from '../src/index.js'

let app: BootedApp | null = null

const bundle: SkeinBundle = {
  name: 'macro-v2-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: commands, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
    { plugin: pointer, required: true },
    { plugin: workbench, required: true },
    { plugin: macroV2, required: true },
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
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
  await app?.dispose()
  app = null
})

describe('v2 宏', () => {
  it('宏 / 命令节点按 v2 节点保存，命令步骤与笔记步骤都能执行', async () => {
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

    await app.ctx.commands.run({ plugin: 'macro', name: 'open' })
    await waitFor(() => document.querySelector('.skein-macro-panel') !== null)
    expect(document.querySelector('.skein-macro-panel')?.textContent).toContain('协议宏')
  })
})
