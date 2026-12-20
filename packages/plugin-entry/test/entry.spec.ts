import { afterEach, describe, expect, it, vi } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type {} from '../src/index.js'
import { normalizeTarget } from '../src/index.js'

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

afterEach(async () => {
  dom?.remove()
  await app?.dispose()
  app = null
  dom = null
  document.body.replaceChildren()
})

describe('外部软件入口', () => {
  it('网址入口落成可连接的 entry 节点，并出现在入口面板里', async () => {
    await bootUi()
    const view = await app!.ctx.entries.add({
      title: '项目主页',
      icon: 'N',
      tone: 'slate',
      description: '把资料放在一起',
      action: { kind: 'url', url: 'notion.so/team/project' },
    })
    expect(view.host).toBe('notion.so')
    expect(view.action).toEqual({ kind: 'url', url: 'https://notion.so/team/project' })
    expect(app!.ctx.entries.list().map((entry) => entry.title)).toEqual(['项目主页'])
    expect(app!.ctx.workspace.doc().nodes[view.id]).toMatchObject({
      type: 'entry',
      label: '项目主页',
    })
    await waitFor(() => document.querySelector('.skein-entry-card') !== null)
    expect(document.querySelector('.skein-entry-card')?.textContent).toContain('项目主页')

    await app!.ctx.commands.run({ plugin: 'entry', name: 'panel' })
    await waitFor(() => document.querySelector('.skein-entry-panel') !== null)
    expect(document.querySelectorAll('.skein-entry-item')).toHaveLength(1)
    expect(document.querySelector('.skein-entry-item')?.textContent).toContain('项目主页')
    expect(document.querySelectorAll('.skein-entry-preset')).toHaveLength(8)

    const preset = document.querySelector<HTMLButtonElement>('.skein-entry-preset')
    preset!.click()
    await waitFor(() => app!.ctx.entries.list().length === 2)
    await waitFor(() => document.querySelector('.skein-entry-panel') === null)
    expect(app!.ctx.entries.list().map((entry) => entry.title)).toContain('飞书')

    await app!.ctx.entries.remove(view.id)
    expect(app!.ctx.entries.get(view.id)).toBeNull()
    expect(document.querySelector('.skein-entry-card')?.textContent).not.toContain('项目主页')
  })

  it('面板里编辑网址入口：标题、图标和地址都能保存', async () => {
    await bootUi()
    const view = await app!.ctx.entries.add({
      title: '旧入口',
      action: { kind: 'url', url: 'https://example.com/' },
    })
    await app!.ctx.commands.run({ plugin: 'entry', name: 'panel' })
    await waitFor(() => document.querySelector('.skein-entry-panel') !== null)
    const edit = [...document.querySelectorAll<HTMLButtonElement>('.skein-entry-item-actions button')].find(
      (button) => button.textContent === '编辑',
    )
    edit!.click()
    const form = document.querySelector<HTMLFormElement>('.skein-entry-form')!
    const inputs = form.querySelectorAll<HTMLInputElement>('.skein-entry-input')
    inputs[0]!.value = '新入口'
    inputs[1]!.value = 'G'
    inputs[2]!.value = 'https://github.com/team/project'
    inputs[3]!.value = '新的说明'
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await waitFor(() => app!.ctx.entries.get(view.id)?.title === '新入口')
    const updated = app!.ctx.entries.get(view.id)!
    expect(updated.action).toEqual({ kind: 'url', url: 'https://github.com/team/project' })
    expect(updated.description).toBe('新的说明')
    await waitFor(() => document.querySelector('.skein-entry-status')?.textContent === '已更新入口')
  })

  it('浏览器里把网页入口交给新标签页；自定义协议给出桌面端提示', async () => {
    await bootUi()
    const web = await app!.ctx.entries.add({
      title: 'Notion',
      action: { kind: 'url', url: 'https://www.notion.so/team/project' },
    })
    const appEntry = await app!.ctx.entries.add({
      title: 'Slack',
      action: { kind: 'url', url: 'slack://channel?team=T1&id=C1' },
    })
    const open = vi.fn(() => ({} as Window))
    vi.stubGlobal('open', open)
    try {
      await app!.ctx.entries.open(web.id)
      expect(open).toHaveBeenCalledWith(
        'https://www.notion.so/team/project',
        '_blank',
        'noopener,noreferrer',
      )
      await expect(app!.ctx.entries.open(appEntry.id)).rejects.toThrow('浏览器演示无法唤起 slack://')
      expect(open).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('插件可以注册新的入口类型；provider 被注销后入口不可打开', async () => {
    await bootUi()
    let opened: unknown = null
    const dispose = app!.ctx.entries.registerProvider({
      kind: 'mock',
      label: '测试入口',
      open(action) {
        opened = action
      },
    })
    expect(app!.ctx.entries.providers().map((provider) => provider.kind)).toContain('mock')
    const view = await app!.ctx.entries.add({
      title: 'Mock',
      action: { kind: 'mock', target: 'abc' },
    })
    await app!.ctx.entries.open(view.id)
    expect(opened).toEqual({ kind: 'mock', target: 'abc' })

    dispose()
    await expect(app!.ctx.entries.open(view.id)).rejects.toThrow('入口类型尚未注册：mock')
  })

  it('地址校验允许网页和 Deep Link，拒绝脚本协议', () => {
    expect(normalizeTarget('https://www.notion.so/')).toMatchObject({
      target: 'https://www.notion.so/',
      host: 'notion.so',
      scheme: 'https',
    })
    expect(normalizeTarget('slack://channel?team=T1&id=C1')).toMatchObject({
      host: 'slack://',
      scheme: 'slack',
    })
    expect(normalizeTarget('mailto:hi@example.com')).toMatchObject({ host: 'mailto', scheme: 'mailto' })
    expect(normalizeTarget('localhost:3000')).toMatchObject({
      target: 'https://localhost:3000/',
      host: 'localhost',
    })
    expect(() => normalizeTarget('javascript:alert(1)')).toThrow('不支持这个入口协议')
  })
})
