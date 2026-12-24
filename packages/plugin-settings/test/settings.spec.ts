import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from 'cordis'
import type { SkeinBundle } from '@skein/protocol'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle'

let app: BootedApp | null = null
let host: HTMLElement | null = null

async function stopSurface(): Promise<void> {
  app?.ctx.stage?.unmount()
  host?.remove()
  host = null
  await app?.dispose()
  app = null
}

afterEach(async () => {
  await stopSurface()
})

async function bootApp(store = memoryStore()): Promise<BootedApp> {
  return bootSurface(store)
}

async function bootSurface(
  store = memoryStore(),
  fs = memoryFs({}),
): Promise<BootedApp> {
  app = await boot({ host: { fs, store }, bundle: bundle })
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.append(host)
  app.ctx.stage.mount(host)
  return app
}

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('settings 插件', () => {
  it('settings.open 注册成 topbar 命令贡献；settings.close 不是按钮', async () => {
    const booted = await bootApp()
    const entries = booted.ctx.commands.contributions('topbar')
    const open = entries.find((entry) => entry.ref.plugin === 'settings' && entry.ref.name === 'open')
    expect(open?.contribution).toMatchObject({
      label: '设置',
      icon: '⚙',
      placement: 'topbar',
      description: '打开设置',
    })
    expect(entries.some((entry) => entry.ref.plugin === 'settings' && entry.ref.name === 'close')).toBe(false)
  })

  it('面板按注册的分区渲染，切换后写入 meta 并在重启后读回', async () => {
    const store = memoryStore()
    const first = await bootApp(store)
    first.ctx.settings.section({
      id: 'demo',
      title: '演示',
      items: [{ key: 'demo.on', label: '开关', kind: 'boolean', default: false }],
    })

    await first.ctx.commands.run({ plugin: 'settings', name: 'open' })
    const panel = document.querySelector('.skein-settings')
    expect(panel).not.toBeNull()
    expect(panel?.querySelector('[data-section="demo"]')?.textContent).toContain('演示')

    const checkbox = document.querySelector<HTMLInputElement>('[data-setting="demo.on"] input')
    expect(checkbox).not.toBeNull()
    expect(checkbox!.checked).toBe(false)
    checkbox!.checked = true
    checkbox!.dispatchEvent(new Event('change'))
    await waitFor(() => document.querySelector<HTMLInputElement>('[data-setting="demo.on"] input')!.checked)
    expect(await first.ctx.settings.get<boolean>('demo.on')).toBe(true)

    await stopSurface()

    const second = await bootApp(store)
    expect(await second.ctx.settings.get<boolean>('demo.on')).toBe(true)
  })

  it('Esc 关闭面板；关闭后 isOpen 为 false', async () => {
    const booted = await bootApp()
    booted.ctx.settings.section({
      id: 'demo',
      title: '演示',
      items: [{ key: 'demo.text', label: '文本', kind: 'text', default: 'hello' }],
    })
    await booted.ctx.settings.open()
    expect(booted.ctx.settings.isOpen).toBe(true)
    const panel = document.querySelector<HTMLElement>('.skein-settings')!
    expect(panel.querySelector<HTMLInputElement>('[data-setting="demo.text"] input')?.value).toBe('hello')

    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(booted.ctx.settings.isOpen).toBe(false)
    expect(
      document.querySelector<HTMLElement>('.skein-settings')?.closest<HTMLElement>('.skein-stage-item')
        ?.hidden,
    ).toBe(true)
  })

  it('第三方插件可以注册自己的分区、number/select/自定义控件，值会广播', async () => {
    const changes: Array<{ key: string; value: unknown }> = []
    const demo = {
      name: 'demo-settings',
      inject: ['settings'],
      apply(ctx: Context): void {
        ctx.on('settings/changed', (event) => {
          changes.push({ key: event.key, value: event.value })
        })
        ctx.settings.section({
          id: 'demo-plugin',
          title: '演示插件',
          description: '由第三方插件注册',
          items: [
            { key: 'demo.level', label: '等级', kind: 'number', default: 2, min: 1, max: 5 },
            {
              key: 'demo.mode',
              label: '模式',
              kind: 'select',
              default: 'b',
              options: [
                { value: 'a', label: 'A' },
                { value: 'b', label: 'B' },
              ],
            },
            {
              key: 'demo.custom',
              label: '自定义',
              default: 0,
              control: ({ value, set }) => {
                const button = document.createElement('button')
                button.type = 'button'
                button.textContent = `值 ${String(value)}`
                button.addEventListener('click', () => set(7))
                return button
              },
            },
          ],
        })
      },
    }
    const custom: SkeinBundle = { name: 'test', entries: [...bundle.entries, { plugin: demo }] }
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle: custom })
    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(host)
    app.ctx.stage.mount(host)

    await app.ctx.commands.run({ plugin: 'settings', name: 'open' })
    const section = document.querySelector('[data-section="demo-plugin"]')
    expect(section?.textContent).toContain('由第三方插件注册')
    expect(section?.querySelector<HTMLInputElement>('[data-setting="demo.level"] input')?.value).toBe('2')
    expect(section?.querySelector<HTMLSelectElement>('[data-setting="demo.mode"] select')?.value).toBe('b')

    const button = section!.querySelector<HTMLButtonElement>('[data-setting="demo.custom"] button')!
    expect(button.textContent).toBe('值 0')
    button.click()
    await waitFor(() => changes.some((change) => change.key === 'demo.custom'))
    expect(await app.ctx.settings.get<number>('demo.custom')).toBe(7)
    expect(changes).toContainEqual({ key: 'demo.custom', value: 7 })
  })

  it('打开面板后注册的分区会立刻出现；key 重复直接报错', async () => {
    const booted = await bootApp()
    await booted.ctx.settings.open()
    expect(document.querySelector('[data-section="late"]')).toBeNull()
    booted.ctx.settings.section({ id: 'late', title: '后来', items: [{ key: 'late.on', label: '开关' }] })
    expect(document.querySelector('[data-section="late"]')).not.toBeNull()

    expect(() =>
      booted.ctx.settings.section({ id: 'other', title: '其它', items: [{ key: 'late.on', label: '重复' }] }),
    ).toThrow('设置项重复')
  })

  it('分区 id 重复直接报错', async () => {
    const booted = await bootApp()
    const dispose = booted.ctx.settings.section({ id: 'dup', title: '一', items: [] })
    expect(() => booted.ctx.settings.section({ id: 'dup', title: '二', items: [] })).toThrow('设置分区重复')
    dispose()
    expect(() => booted.ctx.settings.section({ id: 'dup', title: '三', items: [] })).not.toThrow()
  })
})

describe('settings 面板节点化（）', () => {
  it('打开设置创建 surface 节点而不是浮层；关闭只隐藏节点和 DOM', async () => {
    const booted = await bootSurface()
    booted.ctx.settings.section({
      id: 'demo',
      title: '演示',
      items: [{ key: 'demo.on', label: '开关', kind: 'boolean', default: false }],
    })
    await booted.ctx.commands.run({ plugin: 'settings', name: 'open' })
    await waitFor(() => document.querySelector('.skein-settings') !== null)
    const node = booted.ctx.nodes.get('settings-panel')!
    expect(node.owner).toBe('settings')
    expect(node.data).toMatchObject({ kind: 'settings-panel', open: true })
    const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="settings-panel"]')!
    expect(wrapper).not.toBeNull()
    const panel = wrapper.querySelector<HTMLElement>('.skein-settings')!
    expect(panel.querySelector('[data-section="demo"]')?.textContent).toContain('演示')
    expect(document.querySelector('.skein-screen-overlay')).toBeNull()
    expect(booted.ctx.stage.items().find((item) => item.node === 'settings-panel')?.placement).toMatchObject({
      kind: 'box',
    })
    expect(booted.ctx.settings.isOpen).toBe(true)

    booted.ctx.settings.close()
    await waitFor(() => wrapper.hidden === true)
    expect(booted.ctx.nodes.get('settings-panel')).not.toBeNull()
    expect(wrapper.querySelector('.skein-settings')).toBe(panel)
    expect(booted.ctx.settings.isOpen).toBe(false)

    await booted.ctx.settings.open()
    await waitFor(() => wrapper.hidden === false)
    expect(document.querySelector('.skein-settings')).toBe(panel)
    expect(booted.ctx.nodes.get('settings-panel')?.id).toBe(node.id)
  })

  it('面板几何与开关状态写入 nodes；重启后恢复，关闭状态保持隐藏', async () => {
    const store = memoryStore()
    const fs = memoryFs({})
    const first = await bootSurface(store, fs)
    await first.ctx.settings.open()
    await waitFor(() => document.querySelector('.skein-settings') !== null)
    expect(
      first.ctx.stage.setPlacement('settings-panel', { kind: 'box', x: 100, y: 80, w: 500, h: 420 }),
    ).toBe(true)
    await first.ctx.nodes.flush()
    await stopSurface()

    const second = await bootSurface(store, fs)
    await waitFor(() => document.querySelector('.skein-settings') !== null)
    expect(second.ctx.stage.items().find((item) => item.node === 'settings-panel')?.placement).toEqual({
      kind: 'box',
      x: 100,
      y: 80,
      w: 500,
      h: 420,
    })
    const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="settings-panel"]')!
    expect(wrapper.hidden).toBe(false)
    expect(second.ctx.settings.isOpen).toBe(true)

    second.ctx.settings.close()
    await second.ctx.nodes.flush()
    await stopSurface()

    const third = await bootSurface(store, fs)
    await waitFor(() => document.querySelector('.skein-settings') !== null)
    const hidden = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="settings-panel"]')!
    expect(hidden.hidden).toBe(true)
    expect(third.ctx.nodes.get('settings-panel')?.data).toMatchObject({ open: false })
    expect(third.ctx.settings.isOpen).toBe(false)
    expect(third.ctx.stage.items().find((item) => item.node === 'settings-panel')?.placement).toMatchObject({
      kind: 'box',
      x: 100,
      y: 80,
      w: 500,
      h: 420,
    })
    await third.ctx.settings.open()
    await waitFor(() => hidden.hidden === false)
  })
})
