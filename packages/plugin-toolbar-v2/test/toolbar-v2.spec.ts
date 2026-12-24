import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import protocols from '@skein/plugin-protocols'
import commands from '@skein/plugin-commands-v2'
import toolbar from '../src/index.js'
import pointer from '@skein/plugin-pointer'
import screen from '../../plugin-screen-v2/src/index.js'

let app: BootedApp | null = null
let host: HTMLElement | null = null

const bundle: SkeinBundle = {
  name: 'toolbar-v2-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: commands, required: true },
    { plugin: pointer, required: true },
    { plugin: screen, required: true },
    { plugin: toolbar, required: true },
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
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

describe('v2 顶部工具栏节点', () => {
  it('topbar 是 toolbar 节点，协议 role 渲染命令并响应 contributions 变化', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    const nodes = app.ctx.nodes.list('toolbar')
    expect(nodes).toHaveLength(1)
    expect(nodes[0]?.data).toMatchObject({ kind: 'topbar' })
    expect(app.ctx.protocols.interpret(nodes[0]!, 'topbar')?.protocol.id).toBe('toolbar')
    expect(app.ctx.toolbar.nodeId()).toBe(nodes[0]!.id)

    const calls: unknown[] = []
    const unregister = app.ctx.commands.register(
      { plugin: 'demo', name: 'go' },
      (args) => {
        calls.push(args)
      },
      { label: '测试命令', icon: '✦', placement: 'topbar', order: 10, description: '测试描述' },
    )
    host = document.createElement('div')
    document.body.append(host)
    app.ctx.toolbar.mount(host)
    await waitFor(() => host!.textContent?.includes('测试命令') === true)
    const commandNode = app.ctx.nodes.get('toolbar-command-demo-go')
    expect(commandNode?.owner).toBe('toolbar')
    expect(commandNode?.data).toMatchObject({ kind: 'command', ref: { plugin: 'demo', name: 'go' } })
    expect((app.ctx.nodes.get(app.ctx.toolbar.nodeId())?.data as { commands?: string[] }).commands).toContain(
      'toolbar-command-demo-go',
    )
    const button = host.querySelector<HTMLButtonElement>('button')!
    expect(button.title).toBe('测试描述')
    expect(button.querySelector('.v2-command-icon')?.textContent).toBe('✦')
    button.click()
    await waitFor(() => calls.length === 1)
    expect((calls[0] as { trigger?: HTMLElement }).trigger).toBe(button)

    const commandRole = app.ctx.protocols.interpret(commandNode!, 'command')
    expect(commandRole?.protocol.id).toBe('toolbar')
    expect(commandRole?.role.measure?.(commandNode!, {})).toEqual({ w: 150, h: 40 })
    const commandElement = document.createElement('div')
    commandRole?.role.render?.(commandNode!, { node: commandNode!, role: 'command', element: commandElement })
    expect(commandElement.querySelector('.skein-command-card')?.textContent).toContain('测试命令')
    await commandRole?.role.activate?.(commandNode!)
    await waitFor(() => calls.length === 2)

    const unregisterLater = app.ctx.commands.register(
      { plugin: 'demo', name: 'later' },
      () => undefined,
      { label: '后加命令', placement: 'topbar', order: 20 },
    )
    await waitFor(() => host!.textContent?.includes('后加命令') === true)
    unregister()
    await waitFor(() => host!.textContent?.includes('测试命令') === false)
    expect(app.ctx.nodes.get('toolbar-command-demo-go')).toBeNull()
    unregisterLater()
    await waitFor(() => host!.textContent?.includes('后加命令') === false)
    expect(app.ctx.nodes.get('toolbar-command-demo-later')).toBeNull()
  })

  it('用户移出的命令不会被自动加回；任意支持 shortcut 的节点可以加入工具栏', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    host = document.createElement('div')
    document.body.append(host)
    app.ctx.toolbar.mount(host)
    const unregister = app.ctx.commands.register(
      { plugin: 'demo', name: 'extra' },
      () => undefined,
      { label: '额外命令', icon: '✦', placement: 'topbar', order: 20 },
    )
    await waitFor(() => host!.textContent?.includes('额外命令') === true)
    const commandId = 'toolbar-command-demo-extra'
    expect((app.ctx.nodes.get('toolbar-main')?.data as { commands?: string[] }).commands).toContain(commandId)

    expect(app.ctx.toolbar.removeItem(commandId)).toBe(true)
    await waitFor(() => host!.textContent?.includes('额外命令') === false)
    app.ctx.toolbar.refresh()
    await waitFor(() => host!.textContent?.includes('额外命令') === false)
    expect((app.ctx.nodes.get('toolbar-main')?.data as { commands?: string[] }).commands).not.toContain(commandId)
    expect(app.ctx.nodes.get(commandId)).not.toBeNull()

    app.ctx.protocols.registerOwner({
      id: 'demo-shortcut',
      resolve: (node) => (node.owner === 'demo-shortcut' ? 'demo-shortcut' : null),
    })
    let activated = 0
    app.ctx.protocols.registerProtocol('demo-shortcut', {
      id: 'demo-shortcut',
      roles: {
        shortcut: {
          a11y: () => ({ label: '示例快捷项', role: 'button' }),
          render: (_node, context) => {
            context.element.textContent = '示例快捷项'
          },
          activate: () => {
            activated += 1
          },
        },
      },
    })
    const custom = app.ctx.nodes.spawn('demo-shortcut', { title: 'x' })
    expect(app.ctx.toolbar.addItem(custom.id)).toBe(true)
    await waitFor(() => host!.textContent?.includes('示例快捷项') === true)
    const shortcutButton = host!.querySelector<HTMLButtonElement>('.skein-toolbar-shortcut')!
    expect(shortcutButton.textContent).toContain('示例快捷项')
    shortcutButton.click()
    expect(activated).toBe(1)
    expect(app.ctx.toolbar.removeItem(custom.id)).toBe(true)
    await waitFor(() => host!.textContent?.includes('示例快捷项') === false)
    unregister()
  })

  it('后注册 / 重载后的命令不会重置用户排好的工具栏顺序', async () => {
    const localFs = memoryFs({})
    const store = memoryStore()
    const first = await boot({ host: { fs: localFs, store }, bundle })
    const registerFirst = (name: string, label: string, order: number): (() => void) =>
      first.ctx.commands.register(
        { plugin: 'demo', name },
        () => undefined,
        { label, placement: 'topbar', order },
      )
    registerFirst('alpha', 'Alpha', 10)
    registerFirst('beta', 'Beta', 20)
    await waitFor(() => {
      const commands = (first.ctx.nodes.get('toolbar-main')?.data as { commands?: string[] })?.commands ?? []
      return commands.length === 2
    })
    const alpha = 'toolbar-command-demo-alpha'
    const beta = 'toolbar-command-demo-beta'
    expect(first.ctx.toolbar.reorderItem(beta, alpha, 'before')).toBe(true)
    expect((first.ctx.nodes.get('toolbar-main')?.data as { commands?: string[] }).commands).toEqual([beta, alpha])
    await first.ctx.nodes.flush()
    await first.dispose()

    // 第二次启动时命令贡献还没注册（等同于 app 壳稍后才注册的命令）。
    app = await boot({ host: { fs: localFs, store }, bundle })
    expect((app.ctx.nodes.get('toolbar-main')?.data as { commands?: string[] }).commands).toEqual([beta, alpha])
    host = document.createElement('div')
    document.body.append(host)
    app.ctx.toolbar.mount(host)
    // 贡献未注册的命令不应作为过期按钮显示出来，但顺序数据必须保留。
    expect(host.textContent).not.toContain('Alpha')
    expect(host.textContent).not.toContain('Beta')
    const registerSecond = (name: string, label: string, order: number): void => {
      app!.ctx.commands.register(
        { plugin: 'demo', name },
        () => undefined,
        { label, placement: 'topbar', order },
      )
    }
    registerSecond('alpha', 'Alpha', 10)
    registerSecond('beta', 'Beta', 20)
    await waitFor(() => host!.textContent?.includes('Alpha') === true && host!.textContent?.includes('Beta') === true)
    expect(
      [...host.querySelectorAll<HTMLButtonElement>('[data-node-id]')].map((button) => button.dataset.nodeId),
    ).toEqual([beta, alpha])
    expect((app.ctx.nodes.get('toolbar-main')?.data as { commands?: string[] }).commands).toEqual([beta, alpha])
  })
})
