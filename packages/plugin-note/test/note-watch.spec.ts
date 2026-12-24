import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryFsHost, type MemoryStoreHost } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import meta from '../../plugin-meta-sqlite/src/index.js'
import protocols from '@skein/plugin-protocols'
import commands from '../../plugin-commands/src/index.js'
import screen from '../../plugin-screen/src/index.js'
import settings from '../../plugin-settings/src/index.js'
import markdownView from '@skein/plugin-markdown-view'
import note from '../src/index.js'

let app: BootedApp | null = null

const bundle: SkeinBundle = {
  name: 'note-watch-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: meta, isolate: 'store', required: true },
    { plugin: protocols, required: true },
    { plugin: commands, required: true },
    { plugin: screen, required: true },
    { plugin: settings, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
  ],
}

/** 不带 meta / settings 的 bundle：index 与 defaultForm 都应静默回退。 */
const leanBundle: SkeinBundle = {
  name: 'note-lean-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
  ],
}

const bootVault = async (
  seed: Record<string, string>,
  useLean = false,
): Promise<{ fs: MemoryFsHost; store: MemoryStoreHost }> => {
  const fs = memoryFs(seed)
  const store = memoryStore()
  app = await boot({ host: { fs, store }, bundle: useLean ? leanBundle : bundle })
  return { fs, store }
}

afterEach(async () => {
  await app?.ctx.nodes.flush()
  await app?.dispose()
  app = null
})

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 2500): Promise<void> {
  const started = Date.now()
  while (!(await check())) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const paths = (records: { data: unknown }[]): string[] =>
  records.map((record) => (record.data as { path: string }).path).sort()

const pathOf = (record: { data: unknown } | null): string | undefined =>
  record ? (record.data as { path: string }).path : undefined

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const noteHits = async (): Promise<Array<{ key: string; kind: string; title?: string; text: string; meta?: Record<string, unknown> }>> =>
  (await app!.ctx.index.query({ kind: 'note', limit: 200 })) as Array<{
    key: string
    kind: string
    title?: string
    text: string
    meta?: Record<string, unknown>
  }>

describe('外部 vault 文件变更', () => {
  it('外部新建 .md 生成 note 节点，且只生成一次；非 note 路径被忽略', async () => {
    const { fs } = await bootVault({})
    fs.externalWrite('notes/new.md', '# 新笔记\n\n外部新建')
    await waitFor(() => app!.ctx.noteNodes.findByPath('notes/new.md') !== null)
    const record = app!.ctx.noteNodes.findByPath('notes/new.md')!
    expect(record.owner).toBe('note')

    // 同一文件再写几次：不得重复 spawn。
    fs.externalWrite('notes/new.md', '# 新笔记\n\n第二次')
    fs.externalWrite('notes/new.md', '# 新笔记\n\n第三次')
    await sleep(260)
    expect(paths(app!.ctx.noteNodes.list()).filter((path) => path === 'notes/new.md')).toHaveLength(1)
    expect(app!.ctx.nodes.get(record.id)).not.toBeNull()

    // history / assets / .skein / 非 .md 都不算笔记。
    fs.externalWrite('history/h.md', '# H')
    fs.externalWrite('assets/a.md', '# A')
    fs.externalWrite('.skein/s.md', '# S')
    fs.externalWrite('.obsidian/o.md', '# O')
    fs.externalWrite('notes/plain.txt', 'not a note')
    await sleep(260)
    expect(paths(app!.ctx.noteNodes.list())).toEqual(['notes/new.md'])
  })

  it('外部修改触发 skein:content-changed，节点 id / path / form 保持不变', async () => {
    const { fs } = await bootVault({ 'notes/a.md': '# A\n\nalpha' })
    const record = app!.ctx.noteNodes.findByPath('notes/a.md')!
    app!.ctx.noteNodes.setForm(record.id, 'sticky')
    const events: Array<Record<string, unknown>> = []
    const listener = (event: Event): void => {
      events.push((event as CustomEvent).detail as Record<string, unknown>)
    }
    window.addEventListener('skein:content-changed', listener)
    try {
      fs.externalWrite('notes/a.md', '# A2\n\nbeta')
      await waitFor(() => events.some((detail) => detail.path === 'notes/a.md' || detail.node === record.id))
      const current = app!.ctx.nodes.get(record.id)!
      expect(pathOf(app!.ctx.noteNodes.findByPath('notes/a.md'))).toBe('notes/a.md')
      expect((current.data as { form?: string }).form).toBe('sticky')
      // 内容已刷新：卡片摘要读到新正文。
      const content = await app!.ctx.noteNodes.cardContent(record.id)
      expect(content?.title).toBe('A2')
      expect(content?.excerpt).toContain('beta')
    } finally {
      window.removeEventListener('skein:content-changed', listener)
    }
  })

  it('外部重命名更新节点 path：不新增重复节点，id / form / links 保留', async () => {
    const { fs } = await bootVault({ 'notes/a.md': '# A\n\nalpha' })
    const record = app!.ctx.noteNodes.findByPath('notes/a.md')!
    app!.ctx.noteNodes.setForm(record.id, 'cover')
    const before = app!.ctx.noteNodes.list().length
    const sourceBefore = (await app!.ctx.storage.read('notes/a.md'))!.hash

    await fs.rename('notes/a.md', 'notes/b.md')
    await waitFor(() => app!.ctx.noteNodes.findByPath('notes/b.md') !== null)
    await sleep(260)

    const moved = app!.ctx.noteNodes.findByPath('notes/b.md')!
    expect(moved.id).toBe(record.id)
    expect(app!.ctx.noteNodes.findByPath('notes/a.md')).toBeNull()
    expect(app!.ctx.noteNodes.list()).toHaveLength(before)
    expect((moved.data as { form?: string }).form).toBe('cover')
    expect((await app!.ctx.storage.read('notes/b.md'))!.hash).toBe(sourceBefore)
    expect(await app!.ctx.storage.read('notes/a.md').catch(() => null)).toBeNull()
  })

  it('外部删除保留节点并触发内容刷新（缺失占位）', async () => {
    const { fs } = await bootVault({ 'notes/a.md': '# A\n\nalpha' })
    const record = app!.ctx.noteNodes.findByPath('notes/a.md')!
    const events: Array<Record<string, unknown>> = []
    const listener = (event: Event): void => {
      events.push((event as CustomEvent).detail as Record<string, unknown>)
    }
    window.addEventListener('skein:content-changed', listener)
    try {
      fs.externalDelete('notes/a.md')
      await waitFor(() => events.some((detail) => detail.path === 'notes/a.md'))
    } finally {
      window.removeEventListener('skein:content-changed', listener)
    }
    // 节点仍在画布上，读不到文件即按缺失显示。
    expect(app!.ctx.nodes.get(record.id)).not.toBeNull()
    expect(pathOf(app!.ctx.noteNodes.findByPath('notes/a.md'))).toBe('notes/a.md')
    expect(await app!.ctx.storage.read('notes/a.md').catch(() => null)).toBeNull()
  })

  it('插件自己 create / rename / delete 的事件不会重复 spawn 或误改节点', async () => {
    await bootVault({})
    const created = await app!.ctx.noteNodes.create({ title: '内部', source: '# 内部\n\n正文' })
    await sleep(260)
    expect(paths(app!.ctx.noteNodes.list()).filter((path) => path === pathOf(created))).toHaveLength(1)

    const to = (pathOf(created) ?? '').replace(/\.md$/, '-改名.md')
    await app!.ctx.noteNodes.rename(created.id, to)
    await sleep(260)
    expect(pathOf(app!.ctx.nodes.get(created.id))).toBe(to)
    expect(app!.ctx.noteNodes.list().filter((entry) => pathOf(entry) === to)).toHaveLength(1)

    const before = app!.ctx.noteNodes.list().length
    await app!.ctx.noteNodes.delete(created.id)
    await sleep(260)
    expect(app!.ctx.nodes.get(created.id)).toBeNull()
    expect(app!.ctx.noteNodes.list()).toHaveLength(before - 1)
  })
})

describe('note.defaultForm 设置', () => {
  it('注册「笔记」分区与 note.defaultForm select 项', async () => {
    await bootVault({})
    const section = app!.ctx.settings.sections().find((entry) => entry.id === 'note')
    expect(section?.title).toBe('笔记')
    const item = section?.items.find((entry) => entry.key === 'note.defaultForm')
    expect(item?.kind).toBe('select')
    expect(item?.default).toBe('card')
    expect(item?.options?.map((option) => option.value)).toEqual([
      'card',
      'compact',
      'node',
      'sticky',
      'folder',
      'preview',
      'cover',
    ])
  })

  it('新建笔记使用默认形态；非法值回退 card；无 settings 的 bundle 也是 card', async () => {
    const { store } = await bootVault({})
    await app!.ctx.settings.set('note.defaultForm', 'sticky')
    const sticky = await app!.ctx.noteNodes.create({ title: '便签' })
    expect((sticky.data as { form?: string }).form).toBe('sticky')

    await app!.ctx.settings.set('note.defaultForm', 'bogus')
    const fallback = await app!.ctx.noteNodes.create({ title: '回退' })
    expect((fallback.data as { form?: string }).form).toBe('card')
    await app!.dispose()
    app = null

    // 外部新建在缺 settings 的 bundle 里同样回退 card。
    const fs = memoryFs({})
    app = await boot({ host: { fs, store }, bundle: leanBundle })
    fs.externalWrite('notes/lean.md', '# Lean')
    await waitFor(() => app!.ctx.noteNodes.findByPath('notes/lean.md') !== null)
    const record = app!.ctx.noteNodes.findByPath('notes/lean.md')!
    expect((record.data as { form?: string }).form).toBe('card')
  })
})

describe('内容索引（kind=note）', () => {
  it('启动全量写入：key=节点 id，title/text/meta.path 齐全', async () => {
    await bootVault({ 'notes/a.md': '# A\n\nalpha', 'notes/b.md': '# B' })
    const idA = app!.ctx.noteNodes.findByPath('notes/a.md')!.id
    const idB = app!.ctx.noteNodes.findByPath('notes/b.md')!.id
    await waitFor(async () => (await noteHits()).length >= 2)
    const hits = await noteHits()
    const hitA = hits.find((hit) => hit.key === idA)!
    expect(hitA.kind).toBe('note')
    expect(hitA.title).toBe('A')
    expect(hitA.text).toBe('A\n# A\n\nalpha')
    expect(hitA.meta).toEqual({ path: 'notes/a.md' })
    expect(hits.find((hit) => hit.key === idB)?.title).toBe('B')
  })

  it('外部修改 / 重命名 / 删除同步 put / delete；缺文件的节点不进索引', async () => {
    const { fs } = await bootVault({ 'notes/a.md': '# A\n\nalpha' })
    const id = app!.ctx.noteNodes.findByPath('notes/a.md')!.id
    await waitFor(async () => (await noteHits()).some((hit) => hit.key === id))

    fs.externalWrite('notes/a.md', '# A2\n\nbeta')
    await waitFor(async () => (await noteHits()).some((hit) => hit.key === id && hit.text.includes('beta')))
    expect((await noteHits()).find((hit) => hit.key === id)?.meta).toEqual({ path: 'notes/a.md' })

    await fs.rename('notes/a.md', 'notes/c.md')
    await waitFor(async () =>
      (await noteHits()).some((hit) => hit.key === id && hit.meta?.path === 'notes/c.md'),
    )
    expect((await noteHits()).filter((hit) => hit.meta?.path === 'notes/a.md')).toHaveLength(0)

    fs.externalDelete('notes/c.md')
    await waitFor(async () => !(await noteHits()).some((hit) => hit.key === id))
    expect(await noteHits()).toHaveLength(0)
  })

  it('缺 index 的 bundle 静默跳过，不报错', async () => {
    await bootVault({ 'notes/a.md': '# A' }, true)
    const created = await app!.ctx.noteNodes.create({ title: '无索引' })
    await app!.ctx.noteNodes.rename(created.id, 'notes/moved.md')
    await sleep(200)
    expect(pathOf(app!.ctx.nodes.get(created.id))).toBe('notes/moved.md')
  })
})

describe('text.save / text.form / text.rebind 命令', () => {
  it('text.form：无 form 循环切换，带 form 直接设置', async () => {
    await bootVault({ 'notes/a.md': '# A' })
    const record = app!.ctx.noteNodes.findByPath('notes/a.md')!
    await app!.ctx.commands.run({ plugin: 'text', name: 'form', args: { id: record.id } })
    expect((app!.ctx.nodes.get(record.id)!.data as { form?: string }).form).toBe('compact')
    await app!.ctx.commands.run({ plugin: 'text', name: 'form', args: { id: record.id, form: 'node' } })
    expect((app!.ctx.nodes.get(record.id)!.data as { form?: string }).form).toBe('node')
    await expect(
      app!.ctx.commands.run({ plugin: 'text', name: 'form', args: { id: record.id, form: 'bogus' } }),
    ).rejects.toThrow('未知笔记形态')
    await expect(app!.ctx.commands.run({ plugin: 'text', name: 'form', args: {} })).rejects.toThrow(
      'text.form 需要 { id }',
    )
  })

  it('text.save：条件写回并返回新内容；缺参报错', async () => {
    await bootVault({ 'notes/a.md': '# A\n\nalpha' })
    const record = app!.ctx.noteNodes.findByPath('notes/a.md')!
    const current = (await app!.ctx.noteNodes.read(record.id))!
    await app!.ctx.commands.run({
      plugin: 'text',
      name: 'save',
      args: { id: record.id, source: '# A\n\nupdated', baseHash: current.hash },
    })
    const reread = (await app!.ctx.noteNodes.read(record.id))!
    expect(reread.source).toBe('# A\n\nupdated')
    expect(reread.hash).not.toBe(current.hash)
    // 旧 baseHash 再写一次应冲突。
    await expect(
      app!.ctx.commands.run({
        plugin: 'text',
        name: 'save',
        args: { id: record.id, source: '# A\n\nconflict', baseHash: current.hash },
      }),
    ).rejects.toThrow('写入冲突')
    await expect(app!.ctx.commands.run({ plugin: 'text', name: 'save', args: { id: record.id } })).rejects.toThrow(
      'text.save 需要 { id, source }',
    )
    // 保存后索引跟着更新。
    await waitFor(async () =>
      (await noteHits()).some((hit) => hit.key === record.id && hit.text.includes('updated')),
    )
  })

  it('text.rebind：把节点改指已存在的 .md；校验 .md / 占用 / 文件存在', async () => {
    const { fs } = await bootVault({ 'notes/a.md': '# A\n\nalpha' })
    const record = app!.ctx.noteNodes.findByPath('notes/a.md')!
    app!.ctx.noteNodes.setForm(record.id, 'sticky')

    // 外部新增的文件会先被 watch spawn 成节点；先移掉它再手动重绑，模拟改名后的手动恢复。
    fs.externalWrite('notes/renamed.md', '# Moved\n\nnew body')
    await waitFor(() => app!.ctx.noteNodes.findByPath('notes/renamed.md') !== null)
    const auto = app!.ctx.noteNodes.findByPath('notes/renamed.md')!
    app!.ctx.nodes.remove(auto.id, 'note')

    await app!.ctx.commands.run({
      plugin: 'text',
      name: 'rebind',
      args: { id: record.id, path: 'notes/renamed.md' },
    })
    expect(app!.ctx.nodes.get(record.id)).not.toBeNull()
    expect(pathOf(app!.ctx.noteNodes.findByPath('notes/renamed.md'))).toBe('notes/renamed.md')
    expect((app!.ctx.nodes.get(record.id)!.data as { form?: string }).form).toBe('sticky')
    expect(app!.ctx.noteNodes.findByPath('notes/a.md')).toBeNull()
    await waitFor(async () =>
      (await noteHits()).some((hit) => hit.key === record.id && hit.meta?.path === 'notes/renamed.md'),
    )

    await expect(
      app!.ctx.commands.run({ plugin: 'text', name: 'rebind', args: { id: record.id, path: 'notes/gone.md' } }),
    ).rejects.toThrow('目标文件不存在')
    await expect(
      app!.ctx.commands.run({ plugin: 'text', name: 'rebind', args: { id: record.id, path: 'notes/x.txt' } }),
    ).rejects.toThrow('目标必须是 .md 文件')

    const other = await app!.ctx.noteNodes.create({ title: '占用者', source: '# 占用者' })
    await expect(
      app!.ctx.commands.run({
        plugin: 'text',
        name: 'rebind',
        args: { id: record.id, path: pathOf(other) ?? '' },
      }),
    ).rejects.toThrow('目标路径已被占用')
    await expect(app!.ctx.commands.run({ plugin: 'text', name: 'rebind', args: { id: record.id } })).rejects.toThrow(
      'text.rebind 需要 { id, path }',
    )
  })
})
