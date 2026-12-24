import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import protocols from '@skein/plugin-protocols'
import storage from '@skein/plugin-storage-fs'
import entry from '../src/index.js'
import { normalizeTarget } from '../src/index.js'

let app: BootedApp

const bundle: SkeinBundle = {
  name: 'entry-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: entry, required: true },
  ],
}

beforeAll(async () => {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
})

afterAll(async () => {
  await app.ctx.nodes.flush()
  await app.dispose()
})

describe('协议化入口', () => {
  it('入口节点只存 owner / data；协议由 owner 插件路由', () => {
    const view = app.ctx.entryNodes.add({
      title: '项目主页',
      icon: 'N',
      tone: 'slate',
      description: '把资料放在一起',
      action: { kind: 'url', url: 'notion.so/team/project' },
    })
    expect(view.host).toBe('notion.so')
    expect(view.action).toEqual({ kind: 'url', url: 'https://notion.so/team/project' })
    const record = app.ctx.nodes.get(view.id)
    expect(record?.owner).toBe('entry')
    expect(record).not.toHaveProperty('type')
    expect(record).not.toHaveProperty('protocol')
    expect(Object.keys(record ?? {}).sort()).toEqual(['data', 'id', 'owner'])
    expect(app.ctx.protocols.resolve(record!)?.id).toBe('entry')
  })

  it('入口协议声明 card / row / shortcut role，并渲染节点', () => {
    const view = app.ctx.entryNodes.add({ title: '文档', action: { kind: 'url', url: 'https://docs.qq.com/' } })
    for (const role of ['card', 'row', 'shortcut'] as const) {
      const interpretation = app.ctx.protocols.interpret(app.ctx.nodes.get(view.id)!, role)
      expect(interpretation?.roleName).toBe(role)
      expect(interpretation?.protocol.roles[role]).toBeDefined()
    }
    const card = app.ctx.protocols.interpret(app.ctx.nodes.get(view.id)!, 'card')
    const element = document.createElement('div')
    card?.role.render?.(app.ctx.nodes.get(view.id)!, { node: app.ctx.nodes.get(view.id)!, role: 'card', element })
    expect(element.textContent).toContain('文档')
    expect(element.querySelector('.skein-entry-card')).not.toBeNull()
    expect(element.querySelector('.skein-entry-card.skein-entry-node')?.getAttribute('data-tone')).toBe('accent')
    expect(card?.role.measure?.(app.ctx.nodes.get(view.id)!, {})).toEqual({ w: 268, h: 96 })
  })

  it('URL 地址被规范化，危险协议被拒绝', () => {
    expect(normalizeTarget('localhost:3000')).toMatchObject({ target: 'https://localhost:3000/', host: 'localhost', scheme: 'https' })
    expect(normalizeTarget('slack://channel?team=T1&id=C1')).toMatchObject({ target: 'slack://channel?team=T1&id=C1' })
    expect(() => normalizeTarget('javascript:alert(1)')).toThrow('不支持这个入口协议')
    expect(() => app.ctx.entryNodes.add({ title: '坏入口', action: { kind: 'url', url: 'javascript:alert(1)' } })).toThrow(
      '不支持这个入口协议',
    )
  })

  it('provider 可扩展；入口打开交给 provider，注销后不可打开', async () => {
    let opened: unknown = null
    const dispose = app.ctx.entryNodes.registerProvider({
      kind: 'mock',
      label: 'Mock',
      open(action) {
        opened = action
      },
    })
    expect(app.ctx.entryNodes.providers().map((provider) => provider.kind)).toContain('mock')
    const view = app.ctx.entryNodes.add({ title: 'Mock', action: { kind: 'mock', target: 'abc' } })
    await expect(app.ctx.entryNodes.open(view.id)).resolves.toBeUndefined()
    expect(opened).toEqual({ kind: 'mock', target: 'abc' })
    dispose()
    await expect(app.ctx.entryNodes.open(view.id)).rejects.toThrow('入口类型尚未注册：mock')
  })

  it('浏览器 URL provider 调用 window.open；入口点击语义在协议里', async () => {
    const opened = vi.fn(() => ({} as Window))
    vi.stubGlobal('open', opened)
    try {
      const view = app.ctx.entryNodes.add({ title: '网页', action: { kind: 'url', url: 'example.com' } })
      await app.ctx.entryNodes.open(view.id)
      expect(opened).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('入口管理面板与预设', () => {
  it('管理面板是 stage surface：预设一键放置、关闭保留 DOM、重开复用', async () => {
    const { bundle: appBundle } = await import('@skein/bundle')
    const local = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle: appBundle })
    let host: HTMLElement | null = null
    try {
      await local.ctx.settings.set('plugin.entry', true)
      const wait = async (check: () => boolean): Promise<void> => {
        const started = Date.now()
        while (!check()) {
          if (Date.now() - started > 2000) throw new Error('等待超时')
          await new Promise((resolve) => setTimeout(resolve, 5))
        }
      }
      await wait(() => local.ctx.commands.list().some((ref) => ref.plugin === 'entry' && ref.name === 'panel'))
      host = document.createElement('div')
      Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
      Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
      document.body.append(host)
      local.ctx.stage.mount(host)

      await local.ctx.commands.run({ plugin: 'entry', name: 'panel' })
      await wait(() => document.querySelector('.skein-entry-hub') !== null)
      expect(local.ctx.nodes.get('entry-panel')?.data).toMatchObject({ kind: 'entry-panel', open: true })
      const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="entry-panel"]')!
      const panel = wrapper.querySelector<HTMLElement>('.skein-entry-hub')!
      expect(panel.querySelector('.skein-entry-preset')).not.toBeNull()

      const before = local.ctx.nodes.list('entry').length
      panel.querySelector<HTMLButtonElement>('.skein-entry-preset')!.click()
      await wait(() => local.ctx.nodes.list('entry').length === before + 1)
      const created = local.ctx.nodes.list('entry').at(-1)!
      expect(local.ctx.workbench.items().some((item) => item.node === created.id)).toBe(true)
      await wait(() => wrapper.hidden === true)

      await local.ctx.commands.run({ plugin: 'entry', name: 'panel' })
      await wait(() => wrapper.hidden === false)
      expect(wrapper.querySelector('.skein-entry-hub')).toBe(panel)
      expect(panel.textContent).toContain('已放置')
    } finally {
      local.ctx.stage?.unmount()
      host?.remove()
      await local.dispose()
    }
  })

  it('顶栏创建 popover 提供常用软件预设', async () => {
    const { bundle: appBundle } = await import('@skein/bundle')
    const local = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle: appBundle })
    try {
      await local.ctx.settings.set('plugin.entry', true)
      const started = Date.now()
      while (!local.ctx.commands.list().some((ref) => ref.plugin === 'entry' && ref.name === 'open')) {
        if (Date.now() - started > 2000) throw new Error('等待超时')
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      await local.ctx.commands.run({ plugin: 'entry', name: 'open' })
      expect(document.querySelector('.skein-popover[data-kind="entry"] .skein-entry-preset')).not.toBeNull()
    } finally {
      await local.dispose()
    }
  })
})
