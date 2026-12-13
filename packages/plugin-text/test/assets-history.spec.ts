import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import { AssetStore } from '../src/content/assets.js'
import { DraftStore, HistoryStore } from '../src/content/history.js'

let app: BootedApp | null = null

afterEach(async () => {
  await app?.dispose()
  app = null
})

async function bootApp(): Promise<BootedApp> {
  app = await boot({ host: { fs: memoryFs(), store: memoryStore() }, bundle })
  return app
}

describe('附件与历史', () => {
  it('附件按内容哈希去重，落在 assets/<月>/<hash>.<ext>', async () => {
    const current = await bootApp()
    const assets = new AssetStore(current.ctx as never, current.ctx.storage)
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4])
    const first = await assets.save(new Blob([bytes], { type: 'image/png' }), '截图 2026.png')
    const second = await assets.save(new Blob([bytes], { type: 'image/png' }), 'other.png')
    expect(first.path).toBe(second.path)
    expect(first.path).toMatch(/^assets\/\d{4}-\d{2}\/[0-9a-f]{8,16}\.png$/)
    expect((await current.ctx.storage.read(first.path))?.bytes).toEqual(bytes)
    expect(Object.keys((current.ctx as never as { fs: unknown }))).not.toContain('fs')
  })

  it('history 快照可列可读；DraftStore 可存取清', async () => {
    const current = await bootApp()
    const history = new HistoryStore(current.ctx as never, current.ctx.storage)
    const bytes = new TextEncoder().encode('# A\n\n第一版\n')
    await history.snapshot('note-1', bytes, 'abc12345', true)
    const versions = await history.list('note-1')
    expect(versions).toHaveLength(1)
    expect(await history.read(versions[0]!.path)).toContain('第一版')

    const drafts = new DraftStore(current.ctx.meta)
    await drafts.save('note-1', { source: '# draft', baseHash: 'abc', at: 1 })
    expect(await drafts.load('note-1')).toMatchObject({ source: '# draft' })
    await drafts.clear('note-1')
    expect(await drafts.load('note-1')).toBeNull()
  })
})
