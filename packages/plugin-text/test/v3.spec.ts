import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryFsHost, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { EntityId, Node } from '@skein/protocol'
import { parseBlocks } from '../src/domain/blocks.js'

let app: BootedApp | null = null
let host: HTMLElement | null = null

const encoder = new TextEncoder()
const decoder = new TextDecoder()

async function bootVault(seed: Record<string, string> = {}): Promise<{
  app: BootedApp
  fs: MemoryFsHost
  store: MemoryStoreHost
}> {
  const fs = memoryFs(seed)
  const store = memoryStore()
  app = await boot({ host: { fs, store }, bundle })
  await app.ctx.workspace.flush()
  return { app, fs, store }
}

function mount(): HTMLElement {
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.appendChild(host)
  app?.ctx.ui.mount(host)
  return host
}

function ids(fs: MemoryFsHost): { notes: Record<EntityId, { path: string }> } {
  return JSON.parse(fs.snapshot()['.skein/ids.json'] ?? '{"notes":{}}') as {
    notes: Record<EntityId, { path: string }>
  }
}

function noteId(fs: MemoryFsHost): EntityId {
  const id = Object.keys(ids(fs).notes)[0]
  if (!id) throw new Error('没有 note id')
  return id
}

function nodes(type: string): Node[] {
  return Object.values(app?.ctx.workspace.doc().nodes ?? {}).filter((node) => node.type === type)
}

async function waitFor(check: () => boolean, timeoutMs = 1000): Promise<void> {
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

describe('V3 编辑闭环', () => {
  it('保存写回：hash 更新、卡片内容更新', async () => {
    const { app, fs } = await bootVault({ 'notes/a.md': '# Old\n\n旧内容\n' })
    const id = noteId(fs)
    const before = await app.ctx.storage.read('notes/a.md')
    mount()

    await app.ctx.commands.run({
      plugin: 'text',
      name: 'save',
      args: { id, text: '# New title\n\n新内容。\n', baseHash: before?.hash },
    })
    await app.ctx.workspace.flush()

    const after = await app.ctx.storage.read('notes/a.md')
    expect(decoder.decode(after?.bytes)).toBe('# New title\n\n新内容。\n')
    expect(after?.hash).not.toBe(before?.hash)
    expect(host?.querySelector('.skein-card-title')?.textContent).toBe('New title')
    expect(host?.querySelector('.skein-card-excerpt')?.textContent).toContain('新内容。')
  })

  it('条件写：baseHash 过期时不覆盖外部改动', async () => {
    const { app, fs } = await bootVault({ 'notes/a.md': '# Old\n\n旧内容\n' })
    const id = noteId(fs)
    const baseHash = (await app.ctx.storage.read('notes/a.md'))?.hash
    fs.externalWrite('notes/a.md', '# External\n\n外部内容\n')
    await waitFor(() => (fs.snapshot()['notes/a.md'] ?? '').includes('外部内容'))

    await expect(
      app.ctx.commands.run({
        plugin: 'text',
        name: 'save',
        args: { id, text: '# Mine\n\n覆盖\n', baseHash },
      }),
    ).rejects.toMatchObject({ code: 'conflict' })
    expect(fs.snapshot()['notes/a.md']).toContain('外部内容')
  })

  it('外部改动可见；文件删除后卡片变占位', async () => {
    const { app, fs } = await bootVault({ 'notes/a.md': '# Old\n\n旧内容\n' })
    const dom = mount()

    fs.externalWrite('notes/a.md', '# From disk\n\n磁盘上的新内容\n')
    await waitFor(() => dom.querySelector('.skein-card-title')?.textContent === 'From disk')

    fs.externalDelete('notes/a.md')
    await waitFor(() => dom.querySelector('.skein-card-missing') !== null)
    expect(app.ctx.workspace.doc().nodes['note-' + noteId(fs)]).toBeDefined()
  })

  it('block 放到画布：ref 记 (note UUID, heading, index, hash)，md 不变', async () => {
    const source = '# A\n\n第一段。\n\n## B\n\n第二段。\n'
    const { app, fs } = await bootVault({ 'notes/a.md': source })
    const id = noteId(fs)
    const before = await app.ctx.storage.read('notes/a.md')
    const block = parseBlocks(source)[1]!
    const dom = mount()

    await app.ctx.commands.run({
      plugin: 'text',
      name: 'block.place',
      args: { id, locator: block.locator, x: 400, y: 300 },
    })
    await app.ctx.workspace.flush()

    const placed = nodes('block')[0]
    expect(placed?.ref).toEqual({ type: 'block', id, locator: block.locator })
    expect(placed?.placement).toMatchObject({ x: 400, y: 300, w: 240, h: 120 })
    expect(fs.snapshot()['notes/a.md']).toBe(source)
    expect((await app.ctx.storage.read('notes/a.md'))?.hash).toBe(before?.hash)

    const blockEl = dom.querySelector('.skein-block-card')
    expect(blockEl?.textContent).toContain('第二段。')
    expect(blockEl?.textContent).toContain('A / B')

    await app.ctx.workspace.flush()
    await app.dispose()
    host?.remove()
    host = null
    const second = await bootVault(Object.fromEntries(Object.entries(fs.snapshot())))
    expect(nodes('block')[0]?.ref).toEqual({ type: 'block', id, locator: block.locator })
    second.app.ctx.ui.mount((host = document.createElement('div')))
    expect(host.querySelector('.skein-block-card')?.textContent).toContain('第二段。')
  })

  it('block 尽量跟随前置插入；内容被改后变占位，节点不丢', async () => {
    const source = '# A\n\n第一段。\n\n第二段。\n'
    const { app, fs } = await bootVault({ 'notes/a.md': source })
    const id = noteId(fs)
    const block = parseBlocks(source)[1]!
    await app.ctx.commands.run({
      plugin: 'text',
      name: 'block.place',
      args: { id, locator: block.locator, x: 300, y: 300 },
    })
    await app.ctx.workspace.flush()
    const dom = mount()

    await app.ctx.commands.run({
      plugin: 'text',
      name: 'save',
      args: { id, text: '# A\n\n新插入的一段。\n\n第一段。\n\n第二段。\n' },
    })
    await waitFor(() => dom.querySelector('.skein-block-card')?.textContent?.includes('第二段。') ?? false)

    await app.ctx.commands.run({
      plugin: 'text',
      name: 'save',
      args: { id, text: '# A\n\n新插入的一段。\n\n第一段。\n\n第二段改了。\n' },
    })
    await waitFor(() => dom.querySelector('.skein-block-missing') !== null)
    expect(nodes('block')).toHaveLength(1)
    expect(fs.snapshot()['notes/a.md']).toContain('第二段改了。')
  })

  it('编辑器打开时外部改动会同步到编辑器', async () => {
    const { app, fs } = await bootVault({ 'notes/a.md': '# A\n\n第一段。\n' })
    noteId(fs)
    const dom = mount()
    const card = dom.querySelector<HTMLElement>('.skein-card')!
    card.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100, button: 0 }))
    dom.querySelector<HTMLElement>('.skein-viewport')!.dispatchEvent(
      new MouseEvent('pointerup', { bubbles: true, clientX: 100, clientY: 100 }),
    )
    await waitFor(() => document.querySelector('.skein-editor') !== null)

    fs.externalWrite('notes/a.md', '# Ext\n\n外部同步内容\n')
    await waitFor(() => document.querySelector('.skein-editor-status')?.textContent === '已同步外部改动')
    expect(document.querySelector('.cm-content')?.textContent).toContain('外部同步内容')
    await app.ctx.workspace.flush()
  })

  it('点卡片发出 note.open，编辑器 overlay 出现', async () => {
    const { app, fs } = await bootVault({ 'notes/a.md': '# A\n\n第一段。\n' })
    const id = noteId(fs)
    const dom = mount()
    const card = dom.querySelector<HTMLElement>('.skein-card')
    expect(card).not.toBeNull()
    card!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100, button: 0 }))
    const viewport = dom.querySelector<HTMLElement>('.skein-viewport')!
    viewport.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 100, clientY: 100 }))
    await waitFor(() => document.querySelector('.skein-editor') !== null)
    expect(document.querySelector('.skein-editor-path')?.textContent).toBe('notes/a.md')
    expect(document.querySelector('.skein-editor')?.getAttribute('data-editor')).toBe('')
    await waitFor(() =>
      (document.querySelector('.skein-editor-block-text')?.textContent ?? '').includes('第一段。'),
    )
    // 关闭，避免影响其它断言。
    document.querySelector<HTMLButtonElement>('.skein-editor-head button:last-child')?.click()
    void id
  })
})
