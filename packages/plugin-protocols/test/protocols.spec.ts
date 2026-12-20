import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { NodeRecord, SkeinBundle } from '@skein/protocol'
import protocols from '../src/index.js'
import storage from '@skein/plugin-storage-fs'

let app: BootedApp

const protocolBundle: SkeinBundle = {
  name: 'protocols-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
  ],
}

beforeAll(async () => {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle: protocolBundle })
})

afterAll(async () => {
  await app.ctx.nodes.flush()
  await app.dispose()
})

const record = (owner: string, kind: string, extra: Record<string, unknown> = {}): NodeRecord => ({
  id: `${owner}-${kind}`,
  owner,
  data: { kind, ...extra },
})

describe('节点归属与阐释协议', () => {
  it('插件决定自己节点的协议；node 只承载 id/owner/data', async () => {
    const label = { render: () => undefined }
    const explanation = { render: () => undefined }

    expect(
      app.ctx.protocols.registerOwner({
        id: 'text',
        resolve(node) {
          const data = node.data as { kind?: string }
          if (data.kind === 'label') return 'label'
          if (data.kind === 'markdown') return 'markdown'
          return null
        },
      }),
    ).toBeTypeOf('function')
    app.ctx.protocols.registerProtocol('text', {
      id: 'label',
      roles: { card: label, row: {} },
    })
    app.ctx.protocols.registerProtocol('text', {
      id: 'markdown',
      roles: { card: explanation },
    })

    const labelNode: NodeRecord = {
      id: 'label-1',
      owner: 'text',
      data: {
        kind: 'label',
        text: '导数',
        references: [{ node: 'note-1' }, { resource: 'https://example.com/derivative' }],
      },
    }
    expect(Object.keys(labelNode).sort()).toEqual(['data', 'id', 'owner'])
    expect(app.ctx.protocols.resolve(labelNode)?.id).toBe('label')
    expect(app.ctx.protocols.interpret(labelNode, 'card')?.role).toBe(label)
    expect(app.ctx.protocols.interpret(labelNode, 'row')?.roleName).toBe('row')
    expect(app.ctx.protocols.interpret(labelNode, 'shortcut')).toBeNull()

    const markdownNode = record('text', 'markdown')
    expect(app.ctx.protocols.resolve(markdownNode)?.id).toBe('markdown')
    expect(app.ctx.protocols.interpret(markdownNode, 'card')?.role).toBe(explanation)
    expect(app.ctx.protocols.interpret(markdownNode, 'row')).toBeNull()

    // 节点属于别的插件时，这个插件的协议不参与解释。
    expect(app.ctx.protocols.resolve(record('entry', 'notion'))).toBeNull()
  })

  it('注销 owner 会一并移除其协议；注销单个协议只移除它', async () => {
    const node = record('demo', 'one')
    const disposeOwner = app.ctx.protocols.registerOwner({
      id: 'demo',
      resolve: () => 'one',
    })
    const disposeOne = app.ctx.protocols.registerProtocol('demo', {
      id: 'one',
      roles: { card: {} },
    })
    app.ctx.protocols.registerProtocol('demo', {
      id: 'two',
      roles: { card: {} },
    })
    expect(app.ctx.protocols.resolve(node)?.id).toBe('one')

    disposeOne()
    expect(app.ctx.protocols.resolve(node)).toBeNull()

    disposeOwner()
    expect(app.ctx.protocols.resolve(node)).toBeNull()

    // owner 可以重新注册；上一次的协议表不会被带回来。
    app.ctx.protocols.registerOwner({ id: 'demo', resolve: () => 'one' })
    expect(app.ctx.protocols.resolve(node)).toBeNull()
    expect(() => app!.ctx.protocols.registerProtocol('demo', { id: 'one', roles: {} })).not.toThrow()
  })

  it('协议必须先属于已注册的 owner；重复注册和非法 role 声明直接报错', async () => {
    app.ctx.protocols.registerOwner({ id: 'validator', resolve: () => 'p' })
    app.ctx.protocols.registerProtocol('validator', { id: 'p', roles: { card: {} } })
    const owner = { id: 'validator', resolve: () => 'p' }
    expect(() => app!.ctx.protocols.registerOwner(owner)).toThrow('owner 插件重复注册')
    expect(() => app!.ctx.protocols.registerProtocol('validator', { id: 'p', roles: {} })).toThrow(
      '协议重复注册',
    )
    expect(() => app!.ctx.protocols.registerProtocol('validator', { id: 'q', roles: { '': {} } })).toThrow(
      'role 名不能为空',
    )
    expect(() => app!.ctx.protocols.registerProtocol('nobody', { id: 'q', roles: {} })).toThrow(
      '协议必须由已注册的 owner 插件提供',
    )
  })

  it('owner 的路由器抛错时节点退化为未解释，不让视图崩溃', async () => {
    app.ctx.protocols.registerOwner({
      id: 'stable',
      resolve(node) {
        if (node.id === 'broken') throw new Error('router failed')
        return 'card'
      },
    })
    app.ctx.protocols.registerProtocol('stable', { id: 'card', roles: { card: {} } })
    expect(app.ctx.protocols.resolve(record('stable', 'ok'))?.id).toBe('card')
    expect(app.ctx.protocols.resolve({ ...record('stable', 'ok'), id: 'broken' })).toBeNull()
  })

  it('节点 store 在 spawn 时绑定 owner；只有 owner 能改删', async () => {
    const node = app.ctx.nodes.spawn('labeler', { text: '导数' }, { id: 'label-1' })
    expect(node).toEqual({
      id: 'label-1',
      owner: 'labeler',
      data: { text: '导数' },
    })
    expect(Object.keys(node).sort()).toEqual(['data', 'id', 'owner'])
    expect(app.ctx.nodes.list('labeler')).toHaveLength(1)
    expect(app.ctx.nodes.list('other')).toHaveLength(0)

    expect(() => app!.ctx.nodes.update('label-1', 'other', { text: '偷改' })).toThrow(
      'other 不能修改',
    )
    expect(() => app!.ctx.nodes.remove('label-1', 'other')).toThrow('other 不能删除')
    app.ctx.nodes.update('label-1', 'labeler', { text: '导数（改）' })
    expect(app.ctx.nodes.get('label-1')?.data).toEqual({ text: '导数（改）' })
    expect(app.ctx.nodes.remove('label-1', 'labeler')).toBe(true)
    expect(app.ctx.nodes.get('label-1')).toBeNull()
    expect(() => app!.ctx.nodes.spawn('labeler', {}, { id: 'label-1' })).not.toThrow()
    expect(() => app!.ctx.nodes.spawn('labeler', {}, { id: 'label-1' })).toThrow('节点 id 已存在')
  })

  it('节点文件把 owner / data 持久化到 vault；重启后仍是同一节点', async () => {
    const fs = memoryFs({})
    const first = await boot({ host: { fs, store: memoryStore() }, bundle: protocolBundle })
    first.ctx.nodes.spawn('entry', { title: 'Notion', references: [{ url: 'https://www.notion.so/' }] }, { id: 'entry-1' })
    await first.ctx.nodes.flush()
    const raw = fs.snapshot()['.skein/nodes.json']
    expect(raw).toBeDefined()
    expect(JSON.parse(raw!)).toEqual({
      version: 1,
      nodes: [
        {
          id: 'entry-1',
          owner: 'entry',
          data: { title: 'Notion', references: [{ url: 'https://www.notion.so/' }] },
        },
      ],
    })
    await first.dispose()

    const second = await boot({ host: { fs, store: memoryStore() }, bundle: protocolBundle })
    expect(second.ctx.nodes.get('entry-1')).toEqual({
      id: 'entry-1',
      owner: 'entry',
      data: { title: 'Notion', references: [{ url: 'https://www.notion.so/' }] },
    })
    await second.dispose()
  })

  it('默认 bundle 把 protocols 作为核心插件装入', () => {
    const entry = bundle.entries.find((candidate) => (candidate.plugin as { name?: string }).name === 'protocols')
    expect(entry).toBeDefined()
    expect(entry?.required).not.toBe(false)
  })

  it('nodes/changed 在 spawn / update / remove 时发出变化提示', () => {
    const events: Array<{ id: string; owner: string; action: string }> = []
    const off = app.ctx.on('nodes/changed', (event) => {
      events.push({ id: event.id, owner: event.owner, action: event.action })
    })
    const node = app.ctx.nodes.spawn('watcher', { v: 1 }, { id: 'watch-1' })
    app.ctx.nodes.update(node.id, 'watcher', { v: 2 })
    app.ctx.nodes.remove(node.id, 'watcher')
    off()
    expect(events).toEqual([
      { id: 'watch-1', owner: 'watcher', action: 'spawn' },
      { id: 'watch-1', owner: 'watcher', action: 'update' },
      { id: 'watch-1', owner: 'watcher', action: 'remove' },
    ])
  })
})
