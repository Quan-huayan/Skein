import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryFsHost, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle'

const enc = (text: string) => new TextEncoder().encode(text)

let app: BootedApp | null = null

async function bootMemory(fs: MemoryFsHost = memoryFs(), store: MemoryStoreHost = memoryStore()) {
  app = await boot({ host: { fs, store }, bundle })
  return { app, fs, store }
}

afterEach(async () => {
  await app?.dispose()
  app = null
})

describe('storage-fs', () => {
  it('写入即内容哈希，条件写不匹配抛 conflict', async () => {
    const { app } = await bootMemory()
    const first = await app.ctx.storage.write('notes/a.md', enc('hello'))
    expect(first.hash).toMatch(/^[0-9a-f]{64}$/)
    const second = await app.ctx.storage.write('notes/a.md', enc('hello'))
    expect(second.hash).toBe(first.hash)

    await expect(
      app.ctx.storage.write('notes/a.md', enc('other'), { expectedHash: 'deadbeef' }),
    ).rejects.toMatchObject({ code: 'conflict' })
    expect(new TextDecoder().decode((await app.ctx.storage.read('notes/a.md'))?.bytes)).toBe('hello')
  })

  it('拒绝绝对路径与 ..', async () => {
    const { app } = await bootMemory()
    await expect(app.ctx.storage.read('/etc/passwd')).rejects.toMatchObject({ code: 'invalid_path' })
    await expect(app.ctx.storage.write('../escape', enc('x'))).rejects.toMatchObject({ code: 'invalid_path' })
  })

  it('rename / delete / list', async () => {
    const { app, fs } = await bootMemory()
    await app.ctx.storage.write('notes/a.md', enc('a'))
    await app.ctx.storage.rename('notes/a.md', 'notes/b.md')
    expect(fs.snapshot()['notes/a.md']).toBeUndefined()
    expect(fs.snapshot()['notes/b.md']).toBe('a')
    expect((await app.ctx.storage.list('notes/')).map((entry) => entry.path)).toEqual(['notes/b.md'])
    await app.ctx.storage.delete('notes/b.md')
    expect(await app.ctx.storage.read('notes/b.md')).toBeNull()
  })

  it('watch 收到自己写入与外部改动，并带 origin', async () => {
    const { app, fs } = await bootMemory()
    const iterator = app.ctx.storage.watch('notes/**')[Symbol.asyncIterator]()
    const own = await app.ctx.storage.write('notes/a.md', enc('own'))
    const selfEvent = await iterator.next()
    expect(selfEvent.done).toBe(false)
    if (!selfEvent.done) {
      expect(selfEvent.value.type).toBe('create')
      expect(selfEvent.value.origin).toBeTypeOf('number')
    }

    // 让宿主 watch 先消化自己写入的 create 事件，避免它与紧接着的外部改动合并。
    await new Promise((resolve) => setTimeout(resolve, 20))
    fs.externalWrite('notes/a.md', 'external')
    const external = await Promise.race([
      iterator.next(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('外部事件超时')), 500)),
    ])
    expect(external.done).toBe(false)
    if (!external.done) {
      expect(external.value.type).toBe('modify')
      expect(external.value.origin).toBeUndefined()
      if (external.value.type !== 'delete') expect(external.value.hash).not.toBe(own.hash)
    }
    await iterator.return?.()
  })
})
