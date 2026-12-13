import { describe, expect, it } from 'vitest'
import { Context } from 'cordis'
import type { CommandRef } from '@skein/protocol'
import { CommandNotFoundError, CommandsService, DuplicateCommandError } from '../src/index.js'

const key = (ref: CommandRef): string => `${ref.plugin}/${ref.name}`

function setup(): { ctx: Context; commands: CommandsService } {
  const ctx = new Context()
  return { ctx, commands: new CommandsService(ctx) }
}

describe('commands 注册表', () => {
  it('只把带 UI 元数据的命令作为贡献，按 order 排序并可按 placement 过滤', () => {
    const { commands } = setup()
    commands.register({ plugin: 'demo', name: 'hidden' }, () => undefined)
    commands.register(
      { plugin: 'demo', name: 'create' },
      () => undefined,
      { label: '新建', icon: '＋', placement: 'topbar', order: 20, description: '新建一条' },
    )
    commands.register(
      { plugin: 'other', name: 'settings' },
      () => undefined,
      { label: '设置', placement: 'topbar', order: 10 },
    )
    commands.register(
      { plugin: 'other', name: 'status' },
      () => undefined,
      { label: '状态', placement: 'statusbar' },
    )

    expect(commands.list().map(key)).toEqual([
      'demo/hidden',
      'demo/create',
      'other/settings',
      'other/status',
    ])
    expect(commands.contributions().map((entry) => key(entry.ref))).toEqual([
      'other/settings',
      'demo/create',
      'other/status',
    ])
    expect(commands.contributions('topbar').map((entry) => key(entry.ref))).toEqual([
      'other/settings',
      'demo/create',
    ])
    expect(commands.contributions('topbar')[1]?.contribution).toMatchObject({
      label: '新建',
      icon: '＋',
      description: '新建一条',
    })
  })

  it('run 执行 handler 并透传 args；未注册的命令报 typed error', async () => {
    const { commands } = setup()
    let received: unknown
    commands.register({ plugin: 'demo', name: 'echo' }, (args) => {
      received = args
    })

    await commands.run({ plugin: 'demo', name: 'echo', args: { id: 'n1' } })
    expect(received).toEqual({ id: 'n1' })

    await expect(commands.run({ plugin: 'demo', name: 'missing' })).rejects.toBeInstanceOf(
      CommandNotFoundError,
    )
    await expect(commands.run({ plugin: 'demo', name: 'missing' })).rejects.toMatchObject({
      code: 'command_not_found',
    })
  })

  it('同一命令不能重复注册；注销会同时移除 handler 与贡献', async () => {
    const { commands } = setup()
    const ref = { plugin: 'demo', name: 'toggle' }
    const dispose = commands.register(ref, () => undefined, {
      label: '开关',
      placement: 'topbar',
    })
    expect(() => commands.register(ref, () => undefined)).toThrow(DuplicateCommandError)

    dispose()
    expect(commands.list()).toEqual([])
    expect(commands.contributions('topbar')).toEqual([])
    await expect(commands.run(ref)).rejects.toBeInstanceOf(CommandNotFoundError)

    const redo = commands.register(ref, () => undefined, { label: '开关', placement: 'topbar' })
    expect(commands.contributions('topbar').map((entry) => key(entry.ref))).toEqual(['demo/toggle'])
    redo()
  })

  it('旧注销函数不会误删同 ref 的新注册', () => {
    const { commands } = setup()
    const ref = { plugin: 'demo', name: 'paint' }
    const old = commands.register(ref, () => undefined, { label: '绘画', placement: 'topbar' })
    old()
    commands.register(ref, () => undefined, { label: '绘画 v2', placement: 'topbar' })
    old()
    expect(commands.contributions('topbar')[0]?.contribution.label).toBe('绘画 v2')
  })

  it('注册 / 注销广播 commands/changed', () => {
    const { ctx, commands } = setup()
    const seen: string[] = []
    ctx.on('commands/changed', (event) => seen.push(key(event.ref)))

    const dispose = commands.register({ plugin: 'demo', name: 'paint' }, () => undefined, {
      label: '绘画',
      placement: 'topbar',
    })
    dispose()
    expect(seen).toEqual(['demo/paint', 'demo/paint'])
  })

  it('贡献元数据在注册时就校验，坏贡献不会进注册表', () => {
    const { commands } = setup()
    const ref = { plugin: 'demo', name: 'bad' }
    expect(() => commands.register(ref, () => undefined, { label: '  ' })).toThrow(/label/)
    expect(() =>
      commands.register(ref, () => undefined, { label: '坏', placement: ' ' }),
    ).toThrow(/placement/)
    expect(() =>
      commands.register(ref, () => undefined, { label: '坏', order: Number.NaN }),
    ).toThrow(/order/)
    expect(commands.list()).toEqual([])
  })
})
