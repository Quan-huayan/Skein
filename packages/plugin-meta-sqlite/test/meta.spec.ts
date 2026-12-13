import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from 'cordis'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'

let app: BootedApp | null = null

async function bootMemory(store: MemoryStoreHost = memoryStore()) {
  app = await boot({ host: { fs: memoryFs(), store }, bundle })
  return { app, store }
}

afterEach(async () => {
  await app?.dispose()
  app = null
})

async function waitFor(check: () => boolean, timeoutMs = 500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('meta', () => {
  it('get / set / delete 与 JSON 持久化', async () => {
    const { app, store } = await bootMemory()
    const root = app.ctx
    await root.meta.set('theme', { dark: true })
    expect(await root.meta.get('theme')).toEqual({ dark: true })
    expect(store.dump('root').theme).toEqual({ dark: true })
    await root.meta.delete('theme')
    expect(await root.meta.get('theme')).toBeUndefined()
  })

  it('按调用者 fiber 分片', async () => {
    const { app, store } = await bootMemory()
    await app.ctx.meta.set('k', 'root-value')
    const other = {
      name: 'other',
      inject: ['meta'],
      async apply(ctx: Context) {
        await ctx.meta.set('k', 'other-value')
      },
    }
    await app.ctx.use(other as never, undefined as never)
    expect(await app.ctx.meta.get('k')).toBe('root-value')
    expect(store.dump('root').k).toBe('root-value')
    expect(store.dump('other').k).toBe('other-value')
  })

  it('watch 只收到本分片的 key', async () => {
    const { app } = await bootMemory()
    const iterator = app.ctx.meta.watch()[Symbol.asyncIterator]()
    await app.ctx.meta.set('k', 1)
    const event = await iterator.next()
    expect(event.done).toBe(false)
    if (!event.done) expect(event.value).toEqual({ key: 'k' })
    const other = {
      name: 'other2',
      inject: ['meta'],
      async apply(ctx: Context) {
        await ctx.meta.set('k', 2)
      },
    }
    await app.ctx.use(other as never, undefined as never)
    let leaked = false
    await Promise.race([
      iterator.next().then(() => {
        leaked = true
      }),
      new Promise((resolve) => setTimeout(resolve, 50)),
    ])
    expect(leaked).toBe(false)
    await iterator.return?.()
    await waitFor(() => true)
  })

  it('index 返回 title / links，linkTo 可查 backlinks', async () => {
    const { app } = await bootMemory()
    await app.ctx.index.put([
      {
        key: 'n1',
        kind: 'note',
        title: 'Alpha',
        text: 'Alpha\n正文',
        links: ['n2'],
        meta: { path: 'notes/a.md' },
      },
    ])
    const hits = await app.ctx.index.query({ text: 'alpha' })
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ key: 'n1', title: 'Alpha', links: ['n2'] })

    const backlinks = await app.ctx.index.query({ linkTo: 'n2' })
    expect(backlinks.map((hit) => hit.key)).toEqual(['n1'])
  })

  it('跨重启保留（Metadata 可丢但默认保留）', async () => {
    const store = memoryStore()
    const first = await bootMemory(store)
    await first.app.ctx.meta.set('window', { w: 800 })
    await first.app.dispose()
    app = null

    const second = await bootMemory(store)
    expect(await second.app.ctx.meta.get('window')).toEqual({ w: 800 })
  })
})
