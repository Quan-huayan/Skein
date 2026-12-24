import { describe, expect, it } from 'vitest'
import type { Context } from 'cordis'
import { boot } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'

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
