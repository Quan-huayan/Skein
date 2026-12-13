import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryFsHost, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { EntityId } from '@skein/protocol'

let app: BootedApp | null = null
let host: HTMLElement | null = null

function ids(fs: MemoryFsHost): Record<EntityId, { path: string }> {
  return (JSON.parse(fs.snapshot()['.skein/ids.json'] ?? '{"notes":{}}') as {
    notes: Record<EntityId, { path: string }>
  }).notes
}

function idByPath(fs: MemoryFsHost, path: string): EntityId {
  const found = Object.entries(ids(fs)).find(([, entry]) => entry.path === path)
  if (!found) throw new Error(`没有 ${path} 的 id`)
  return found[0]
}

async function bootVault(
  fs: MemoryFsHost = memoryFs(),
  store: MemoryStoreHost = memoryStore(),
): Promise<BootedApp> {
  app = await boot({ host: { fs, store }, bundle })
  await app.ctx.workspace.flush()
  return app
}

function mount(): HTMLElement {
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.appendChild(host)
  app?.ctx.ui.mount(host)
  return host
}

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 1000): Promise<void> {
  const started = Date.now()
  while (!(await check())) {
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

describe('V4 迁移兼容子集', () => {
  it('.obsidian/app.json 只读：新笔记进配置目录，不回写', async () => {
    const config = JSON.stringify({ newFileLocation: 'folder', newFileFolderPath: 'Inbox' })
    const fs = memoryFs({
      'notes/a.md': '# A\n',
      '.obsidian/app.json': config,
    })
    await bootVault(fs)
    await app!.ctx.commands.run({ plugin: 'text', name: 'create' })
    await app!.ctx.workspace.flush()

    const created = Object.keys(fs.snapshot()).find((path) => path.startsWith('Inbox/'))
    expect(created).toMatch(/^Inbox\/untitled-[0-9a-f]{8}\.md$/)
    expect(fs.snapshot()['.obsidian/app.json']).toBe(config)
    expect(Object.values(ids(fs)).some((entry) => entry.path === created)).toBe(true)
  })

  it('wikilink 解析成 EntityRef 并进索引；未解析的链接不伪造', async () => {
    const fs = memoryFs({
      'notes/a.md': '# A\n\nSee [[B]] and [[Nope]]\n',
      'notes/b.md': '# B\n\nbody\n',
      'drawing.canvas': '{"nodes":[]}',
    })
    await bootVault(fs)
    const idA = idByPath(fs, 'notes/a.md')
    const idB = idByPath(fs, 'notes/b.md')

    const hits = await app!.ctx.index.query({ linkTo: idB })
    expect(hits.map((hit) => hit.key)).toEqual([idA])
    expect(hits[0]?.kind).toBe('note')
    expect(hits[0]?.text).toContain('See [[B]]')
    expect(fs.snapshot()['drawing.canvas']).toBe('{"nodes":[]}')

    fs.externalDelete('notes/b.md')
    await waitFor(async () => {
      const after = await app!.ctx.index.query({ linkTo: idB })
      return after.length === 0
    })
  })

  it('frontmatter 原样保留，Skein 不写 id', async () => {
    const source = '---\ntags: [demo]\nstatus: draft\n---\n# T\n\n正文\n'
    const fs = memoryFs({ 'notes/a.md': source })
    await bootVault(fs)
    const id = idByPath(fs, 'notes/a.md')
    mount()
    await app!.ctx.commands.run({
      plugin: 'text',
      name: 'save',
      args: { id, text: `${source}补充一段。\n` },
    })
    await app!.ctx.workspace.flush()
    expect(fs.snapshot()['notes/a.md']).toBe(`${source}补充一段。\n`)
    expect(fs.snapshot()['notes/a.md']).not.toContain('id:')
    expect(host?.querySelector('.skein-card-title')?.textContent).toBe('T')
  })
})
