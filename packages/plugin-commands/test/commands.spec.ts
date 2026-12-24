import { afterAll, describe, expect, it } from 'vitest'
import { Context } from 'cordis'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { CommandRef, SkeinBundle } from '@skein/protocol'
import commands, { CommandNotFoundError, CommandsService, DuplicateCommandError } from '../src/index.js'

const key = (ref: CommandRef): string => `${ref.plugin}/${ref.name}`

function setup(): { ctx: Context; service: CommandsService } {
  const ctx = new Context()
  return { ctx, service: new CommandsService(ctx) }
}

describe('命令注册表（service）', () => {
  it('注册 / 列出命令，run 执行 handler 并透传 args', async () => {
    const { service } = setup()
    let received: unknown
    let asyncRan = 0
    service.register({ plugin: 'demo', name: 'echo' }, (args) => {
      received = args
    })
    service.register({ plugin: 'demo', name: 'save' }, async () => {
      asyncRan += 1
    })

    expect(service.list().map(key)).toEqual(['demo/echo', 'demo/save'])
    await service.run({ plugin: 'demo', name: 'echo', args: { id: 'n1' } })
    expect(received).toEqual({ id: 'n1' })
    await service.run({ plugin: 'demo', name: 'save' })
    expect(asyncRan).toBe(1)
  })

  it('只有带 UI 元数据的命令算贡献；按 order 稳定排序并按 placement 过滤', () => {
    const { service } = setup()
    service.register({ plugin: 'demo', name: 'hidden' }, () => undefined)
    service.register(
      { plugin: 'demo', name: 'later' },
      () => undefined,
      { label: '靠后', placement: 'topbar', order: 20 },
    )
    service.register(
      { plugin: 'other', name: 'first' },
      () => undefined,
      { label: '靠前', icon: '✦', placement: 'topbar', description: '默认 order 100' },
    )
    service.register(
      { plugin: 'other', name: 'status' },
      () => undefined,
      { label: '状态', placement: 'statusbar' },
    )

    expect(service.contributions('topbar').map((entry) => key(entry.ref))).toEqual([
      'demo/later',
      'other/first',
    ])
    expect(
      service.contributions().find((entry) => key(entry.ref) === 'other/first')?.contribution,
    ).toMatchObject({
      label: '靠前',
      icon: '✦',
      description: '默认 order 100',
    })
    // 无 placement 的贡献出现在全量列表里，但不属于任何贡献点。
    expect(service.contributions().map((entry) => key(entry.ref))).toEqual([
      'demo/later',
      'other/first',
      'other/status',
    ])
  })

  it('重复注册报 typed error；未注册命令 run 报 command_not_found', async () => {
    const { service } = setup()
    const ref = { plugin: 'demo', name: 'toggle' }
    service.register(ref, () => undefined, { label: '开关' })
    expect(() => service.register(ref, () => undefined, { label: '开关' })).toThrow(DuplicateCommandError)
    expect(() => service.register(ref, () => undefined)).toThrow(/重复注册/)

    const missing = await service.run({ plugin: 'demo', name: 'missing' }).catch((error: unknown) => error)
    expect(missing).toBeInstanceOf(CommandNotFoundError)
    expect(missing).toMatchObject({ code: 'command_not_found', ref: { plugin: 'demo', name: 'missing' } })
  })

  it('注销移除命令与贡献；旧注销函数不会误删同 ref 的新注册', async () => {
    const { service } = setup()
    const ref = { plugin: 'demo', name: 'paint' }
    const dispose = service.register(ref, () => undefined, { label: '绘画', placement: 'topbar' })
    dispose()
    expect(service.list()).toEqual([])
    expect(service.contributions('topbar')).toEqual([])
    await expect(service.run(ref)).rejects.toBeInstanceOf(CommandNotFoundError)

    service.register(ref, () => undefined, { label: '绘画 ', placement: 'topbar' })
    dispose()
    expect(service.contributions('topbar').map((entry) => entry.contribution.label)).toEqual(['绘画 '])
  })

  it('注册 / 注销广播 commands/changed，供顶栏等贡献点重绘', () => {
    const { ctx, service } = setup()
    const seen: string[] = []
    ctx.on('commands/changed', (event) => seen.push(key(event.ref)))

    const dispose = service.register({ plugin: 'demo', name: 'paint' }, () => undefined, {
      label: '绘画',
      placement: 'topbar',
    })
    dispose()
    expect(seen).toEqual(['demo/paint', 'demo/paint'])
  })

  it('贡献元数据在注册时校验：label 必填，icon 只能是字符串', () => {
    const { service } = setup()
    const ref = { plugin: 'demo', name: 'bad' }
    expect(() => service.register(ref, () => undefined, { label: '   ' })).toThrow(/label/)
    expect(() =>
      service.register(ref, () => undefined, { label: '图标错误', icon: 42 as unknown as string }),
    ).toThrow(/icon/)
    // 校验失败时不留半注册状态。
    expect(service.list()).toEqual([])
    expect(service.contributions()).toEqual([])
  })
})

describe('命令插件（apply）', () => {
  let app: BootedApp
  const bundle: SkeinBundle = {
    name: 'commands-test',
    entries: [{ plugin: commands, required: true }],
  }

  afterAll(async () => {
    await app?.dispose()
  })

  it('apply 以 commands 名字装上服务，命令可通过 ctx.commands 注册并运行', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    expect(commands.name).toBe('commands')
    expect(app.ctx.commands).toBeInstanceOf(CommandsService)

    let ran = 0
    app.ctx.commands.register(
      { plugin: 'demo', name: 'hello' },
      () => {
        ran += 1
      },
      { label: '打招呼', icon: '✦', placement: 'topbar', order: 5 },
    )
    expect(app.ctx.commands.contributions('topbar').map((entry) => key(entry.ref))).toEqual(['demo/hello'])
    await app.ctx.commands.run({ plugin: 'demo', name: 'hello' })
    expect(ran).toBe(1)
  })
})
