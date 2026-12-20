import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type {} from '../src/index.js'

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

const noteCount = (): number =>
  Object.values(app!.ctx.workspace.doc().nodes).filter((node) => node.type === 'note').length

afterEach(async () => {
  dom?.remove()
  await app?.dispose()
  app = null
  dom = null
  document.body.replaceChildren()
})

describe('宏系统', () => {
  it('命令节点放到画布后可运行、可克隆', async () => {
    await bootUi()
    const entry = app!.ctx.commands.contributions('topbar').find((item) => item.ref.name === 'create')!
    const commandNode = await app!.ctx.macro.placeCommand(entry.ref, entry.contribution)
    expect(commandNode.id).toContain('command-text-create')
    await waitFor(() => document.querySelector('.skein-command-clone') !== null)
    expect(document.querySelector<HTMLButtonElement>('.skein-command-clone')?.title).toBe('克隆功能节点')
    const before = noteCount()
    await app!.ctx.macro.runNode(commandNode.id)
    expect(noteCount()).toBe(before + 1)

    const cloned = await app!.ctx.macro.cloneNode(commandNode.id)
    expect(cloned).not.toBeNull()
    expect(cloned?.id).not.toBe(commandNode.id)
    expect(cloned?.ref).toEqual(commandNode.ref)
    await app!.ctx.macro.runNode(cloned!.id)
    expect(noteCount()).toBe(before + 2)
  })

  it('笔记模板步骤新建节点；宏可保存为模板并按模板新建', async () => {
    await bootUi()
    const macro = await app!.ctx.macro.createMacro('周报', [
      {
        id: 'step-note',
        kind: 'note',
        title: '周报 {{date}}',
        source: '# {{title}}\n\n## 本周\n\n- \n',
        open: false,
      },
    ])
    expect(macro.type).toBe('macro')
    await waitFor(() => document.querySelector('.skein-macro-card') !== null)
    await app!.ctx.macro.runNode(macro.id)
    const note = Object.values(app!.ctx.workspace.doc().nodes).find(
      (node) => node.type === 'note',
    )
    const noteId = note && note.ref && 'id' in note.ref ? note.ref.id : ''
    expect(noteId).toBeTruthy()
    const view = app!.ctx.notes.note(noteId)
    expect(view?.title).toMatch(/^周报 \d{4}-\d{2}-\d{2}$/)

    const template = await app!.ctx.macro.saveTemplate(macro.id)
    expect(app!.ctx.macro.templates()).toHaveLength(1)
    const fromTemplate = await app!.ctx.macro.createFromTemplate(template.id, '新周报')
    expect(fromTemplate?.label).toBe('新周报')
    expect(app!.ctx.macro.templates()[0]?.steps).toHaveLength(1)

    await app!.ctx.commands.run({ plugin: 'macro', name: 'open' })
    await waitFor(() => document.querySelector('.skein-macro-panel') !== null)
    expect(document.querySelector('.skein-macro-panel')?.textContent).toContain('周报')
    const edit = [...document.querySelectorAll<HTMLButtonElement>('.skein-macro-action')].find(
      (button) => button.textContent === '编辑',
    )
    edit!.click()
    await waitFor(() => document.querySelector('.skein-macro-editor-panel') !== null)
    // 在编辑器里加一个笔记模板步骤并保存，验证 UI 路径也走同一套 updateMacro。
    const addNote = document.querySelectorAll<HTMLElement>('.skein-macro-editor-panel .skein-macro-add')[1]
    addNote!.querySelector<HTMLInputElement>('input[type="text"]')!.value = '第二个模板'
    addNote!.querySelector<HTMLButtonElement>('button')!.click()
    document.querySelector<HTMLButtonElement>('.skein-macro-save')!.click()
    await waitFor(() => document.querySelector('.skein-macro-editor-panel') === null)
    await waitFor(() => {
      const node = Object.values(app!.ctx.workspace.doc().nodes).find((entry) => entry.id === macro.id)
      const state = node?.state?.macro as { steps?: unknown[] } | undefined
      return state?.steps?.length === 2
    })
  })
})
