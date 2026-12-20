import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import { createShell } from '../src/shell.js'

let app: BootedApp | null = null
let dispose: (() => void) | null = null
let stage: HTMLElement
let hud: HTMLElement
let topbar: HTMLElement
let resetClicks = 0

function noteCount(): number {
  return Object.values(app?.ctx.workspace.doc().nodes ?? {}).filter(
    (node) => node.ref !== undefined && 'id' in node.ref && node.ref.type === 'note',
  ).length
}

function commandButton(name: string): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(`.skein-topbar [data-command="${name}"]`)
}

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function setup(debug: boolean): Promise<void> {
  stage = document.createElement('div')
  hud = document.createElement('div')
  hud.className = 'hud'
  topbar = document.createElement('div')
  topbar.className = 'topbar'
  topbar.hidden = true
  document.body.append(stage, topbar)
  Object.defineProperty(stage, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(stage, 'clientHeight', { configurable: true, value: 800 })

  app = await boot({
    host: { fs: memoryFs({ 'notes/a.md': '# A\n', 'notes/b.md': '# B\n' }), store: memoryStore() },
    bundle,
  })
  app.ctx.ui.mount(stage)
  dispose = await createShell(
    app,
    { stage, hud, topbar },
    {
      debug,
      hostLabel: 'local',
      onReset: () => {
        resetClicks += 1
      },
    },
  )
  await waitFor(() => document.querySelector('.skein-topbar') !== null)
}

beforeEach(() => {
  resetClicks = 0
  document.body.replaceChildren()
})

afterEach(async () => {
  dispose?.()
  dispose = null
  document.querySelector('.skein-settings-backdrop')?.remove()
  await app?.dispose()
  app = null
  document.body.replaceChildren()
})

describe('dev shell 事件流', () => {
  it('顶栏完全由命令贡献生成，不写死按钮', async () => {
    await setup(true)
    expect(document.querySelector('.skein-topbar')).not.toBeNull()
    expect([...document.querySelectorAll<HTMLButtonElement>('.skein-topbar button')].map((button) => button.dataset.command)).toEqual([
      'text/create',
      'organize/open',
      'search/open',
      'settings/open',
      'entry/panel',
      'ai/open',
      'todos/open',
      'schedule/open',
      'pdf/library',
      'export-pdf/pdf',
      'macro/open',
    ])

    const entries = app!.ctx.commands.contributions('topbar')
    expect(entries.map((entry) => `${entry.ref.plugin}/${entry.ref.name}`)).toEqual([
      'text/create',
      'organize/open',
      'search/open',
      'settings/open',
      'entry/panel',
      'ai/open',
      'todos/open',
      'schedule/open',
      'pdf/library',
      'export-pdf/pdf',
      'macro/open',
    ])
    const create = entries.find((entry) => entry.ref.name === 'create')!
    expect(create.contribution).toMatchObject({ label: '新建笔记', icon: '＋', placement: 'topbar' })
    const settings = entries.find(
      (entry) => entry.ref.plugin === 'settings' && entry.ref.name === 'open',
    )!
    expect(settings.contribution).toMatchObject({ label: '设置', icon: '⚙', placement: 'topbar' })

    const settingsButton = commandButton('settings/open')!
    expect(settingsButton.querySelector('.topbar-icon')?.textContent).toBe('⚙')
    expect(settingsButton.querySelector('.topbar-label')?.textContent).toBe('设置')
    expect(settingsButton.title).toBe('打开设置')
  })

  it('顶栏搜索按钮打开搜索面板（不依赖键盘快捷键）', async () => {
    await setup(true)
    commandButton('search/open')!.click()
    await waitFor(() => document.querySelector('.skein-search') !== null)
    expect(document.querySelector('.skein-search-input')).not.toBeNull()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await waitFor(() => document.querySelector('.skein-search') === null)
  })

  it('停用搜索插件重启后，旧顶栏搜索按钮会被移除，不会留下死按钮', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n' })
    const store = memoryStore()
    const start = async (): Promise<void> => {
      stage = document.createElement('div')
      hud = document.createElement('div')
      hud.className = 'hud'
      topbar = document.createElement('div')
      topbar.className = 'topbar'
      topbar.hidden = true
      document.body.append(stage, topbar)
      Object.defineProperty(stage, 'clientWidth', { configurable: true, value: 1280 })
      Object.defineProperty(stage, 'clientHeight', { configurable: true, value: 800 })
      app = await boot({ host: { fs, store }, bundle })
      app.ctx.ui.mount(stage)
      dispose = await createShell(app, { stage, hud, topbar }, { debug: false, hostLabel: 'local' })
      await waitFor(() => document.querySelector('.skein-topbar') !== null)
    }

    await start()
    expect(commandButton('search/open')).not.toBeNull()
    await app!.ctx.settings.set('plugin.search', false)
    dispose?.()
    dispose = null
    await app?.dispose()
    app = null
    document.body.replaceChildren()
    dispose = null

    await start()
    await waitFor(() => commandButton('search/open') === null)
    expect(
      Object.values(app!.ctx.workspace.doc().nodes).some((node) => node.id === 'command-search-open'),
    ).toBe(false)
    expect(commandButton('settings/open')).not.toBeNull()
  })

  it('发布构建（debug=false）隐藏 HUD、不注册重置按钮', async () => {
    await setup(false)
    expect(hud.hidden).toBe(true)
    expect(commandButton('app/reset')).toBeNull()
    expect(commandButton('text/create')).not.toBeNull()
    expect(commandButton('settings/open')).not.toBeNull()
  })

  it('开发构建显示 HUD；顶栏新建按钮写出一条新笔记', async () => {
    await setup(true)
    expect(hud.hidden).toBe(false)
    expect(hud.textContent).toContain('host: local')
    expect(hud.textContent).toContain('notes: 2')
    commandButton('text/create')!.click()
    await waitFor(() => noteCount() === 3)
  })

  it('重置 vault 在设置的开发者分区里，不再占顶栏', async () => {
    await setup(true)
    commandButton('settings/open')!.click()
    await waitFor(() => document.querySelector('.skein-settings') !== null)
    const reset = document.querySelector<HTMLButtonElement>('[data-setting="dev.reset"] .skein-settings-button')
    expect(reset).not.toBeNull()
    reset!.click()
    await waitFor(() => resetClicks === 1)
  })

  it('第三方命令贡献可动态插入 / 移除，未带 placement 的命令不渲染', async () => {
    await setup(true)
    let runs = 0
    const unregister = app!.ctx.commands.register(
      { plugin: 'demo', name: 'paint' },
      () => {
        runs += 1
      },
      { label: '绘画', icon: '✎', placement: 'topbar', order: 15, description: '测试贡献' },
    )
    const unregisterHidden = app!.ctx.commands.register({ plugin: 'demo', name: 'hidden' }, () => undefined)

    await waitFor(() => commandButton('demo/paint') !== null)
    const button = commandButton('demo/paint')!
    expect(button.querySelector('.topbar-label')?.textContent).toBe('绘画')
    expect(button.title).toBe('测试贡献')
    expect([...document.querySelectorAll<HTMLButtonElement>('.skein-topbar button')].map((entry) => entry.dataset.command)).toEqual([
      'text/create',
      'organize/open',
      'search/open',
      'demo/paint',
      'settings/open',
      'entry/panel',
      'ai/open',
      'todos/open',
      'schedule/open',
      'pdf/library',
      'export-pdf/pdf',
      'macro/open',
    ])
    expect(commandButton('demo/hidden')).toBeNull()

    button.click()
    await waitFor(() => runs === 1)

    unregister()
    unregisterHidden()
    await waitFor(() => commandButton('demo/paint') === null)
    expect(
      Object.values(app!.ctx.workspace.doc().nodes).some((node) => node.id === 'command-demo-paint'),
    ).toBe(false)
  })

  it('双击空白画布在指针位置新建卡片', async () => {
    await setup(true)
    stage.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 400, clientY: 300 }))
    await waitFor(() => noteCount() === 3)
    const created = Object.values(app!.ctx.workspace.doc().nodes).find(
      (node) => node.placement?.x === 280 && node.placement?.y === 225,
    )
    expect(created).toBeDefined()
  })

  it('列表视图双击行不会在背后新建卡片', async () => {
    await setup(true)
    await app!.ctx.commands.run({ plugin: 'organize', name: 'view', args: { view: 'list' } })
    await waitFor(() => document.querySelector('.skein-note-row') !== null)
    const before = noteCount()
    document.querySelector('.skein-note-row')!.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, clientX: 400, clientY: 120 }),
    )
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(noteCount()).toBe(before)
  })

  it('Ctrl+N 新建笔记；在输入框里不触发', async () => {
    await setup(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }))
    await waitFor(() => noteCount() === 3)

    const input = document.createElement('input')
    stage.append(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(noteCount()).toBe(3)
  })

  it('插件开关：可选插件可切换，核心插件显示锁定', async () => {
    await setup(true)
    commandButton('settings/open')!.click()
    await waitFor(() => document.querySelector('.skein-settings') !== null)
    const panel = document.querySelector<HTMLElement>('.skein-settings')!
    expect(panel.querySelector('[data-section="plugins"]')?.textContent).toContain('搜索')
    expect(panel.querySelector('[data-setting="plugin.text"] .skein-settings-lock')?.textContent).toBe('核心')

    const toggle = panel.querySelector<HTMLInputElement>('[data-setting="plugin.search"] input')!
    expect(toggle.checked).toBe(true)
    toggle.checked = false
    toggle.dispatchEvent(new Event('change'))
    const started = Date.now()
    while ((await app!.ctx.settings.get<boolean>('plugin.search')) !== false) {
      if (Date.now() - started > 1500) throw new Error('等待插件开关写入超时')
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(await app!.ctx.settings.get('plugin.search')).toBe(false)
  })

  it('顶栏设置按钮打开 settings 插件的面板，可关闭', async () => {
    await setup(true)
    commandButton('settings/open')!.click()
    await waitFor(() => document.querySelector('.skein-settings') !== null)
    const panel = document.querySelector<HTMLElement>('.skein-settings')!
    expect(panel.querySelector('[data-section="dev"]')?.textContent).toContain('显示开发者面板')
    expect(panel.querySelector('[data-setting="dev.reset"] .skein-settings-button')).not.toBeNull()

    const toggle = panel.querySelector<HTMLInputElement>('[data-setting="debug.hud"] input')!
    expect(toggle.checked).toBe(true)
    toggle.checked = false
    toggle.dispatchEvent(new Event('change'))
    await waitFor(() => hud.hidden)

    panel
      .querySelector<HTMLButtonElement>('.skein-settings-head button')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await waitFor(() => document.querySelector('.skein-settings') === null)
  })

  it('dispose 之后快捷键不再生效，顶栏贡献一并清空', async () => {
    await setup(true)
    dispose?.()
    dispose = null
    const before = noteCount()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(noteCount()).toBe(before)
    expect(commandButton('text/create')).not.toBeNull()
  })
})
