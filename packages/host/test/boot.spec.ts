import { describe, expect, it } from 'vitest'
import type { Context } from 'cordis'
import { boot } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import { bundle as defaultBundle } from '@skein/bundle-default'

const memoryHost = () => ({ fs: memoryFs({}), store: memoryStore() })

describe('Cordis 启动验收', () => {
  it('inject 缺服务时插件只是 PENDING，boot 不能假成功', async () => {
    const blocked = {
      name: 'blocked-plugin',
      inject: ['ghost-service'],
      apply(_ctx: Context): void {},
    }
    const bundle: SkeinBundle = {
      name: 'missing-dependency',
      entries: [{ plugin: blocked, required: true }],
    }
    await expect(boot({ host: memoryHost(), bundle })).rejects.toThrow('插件未激活：blocked-plugin')
  })

  it('可选的旧 UI 插件也能通过 plugin.<id> 热插拔', async () => {
    const app = await boot({ host: memoryHost(), bundle: defaultBundle })
    const waitFor = async (check: () => boolean): Promise<void> => {
      const started = Date.now()
      while (!check()) {
        if (Date.now() - started > 3000) throw new Error('等待插件热切换超时')
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    }
    await waitFor(() => app.ctx.commands.list().some((ref) => ref.plugin === 'search' && ref.name === 'open'))
    await app.ctx.settings.set('plugin.search', false)
    await waitFor(() => !app.ctx.commands.list().some((ref) => ref.plugin === 'search' && ref.name === 'open'))
    await app.ctx.settings.set('plugin.search', true)
    await waitFor(() => app.ctx.commands.list().some((ref) => ref.plugin === 'search' && ref.name === 'open'))

    await waitFor(() => app.ctx.get('status', false) !== undefined)
    await app.ctx.settings.set('plugin.status', false)
    await waitFor(() => app.ctx.get('status', false) === undefined)
    await app.ctx.settings.set('plugin.status', true)
    await waitFor(() => app.ctx.get('status', false) !== undefined)
    await app.dispose()
  })

  it('可选伴侣用 ctx.inject 声明，不阻塞父插件启动', async () => {
    let childRuns = 0
    const parent = {
      name: 'parent-plugin',
      apply(ctx: Context): void {
        ctx.inject(['ghost-service'], () => {
          childRuns += 1
        })
      },
    }
    const bundle: SkeinBundle = {
      name: 'optional-child',
      entries: [{ plugin: parent, required: true }],
    }
    const app = await boot({ host: memoryHost(), bundle })
    expect(childRuns).toBe(0)
    await app.dispose()
  })
})
