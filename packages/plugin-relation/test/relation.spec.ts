import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import protocols from '@skein/plugin-protocols'
import screen from '@skein/plugin-screen-v2'
import markdownView from '@skein/plugin-markdown-view'
import label from '@skein/plugin-label'
import relation from '../src/index.js'
import workbench from '@skein/plugin-workbench'
import pointer from '@skein/plugin-pointer'

let app: BootedApp | null = null
let host: HTMLElement | null = null

const bundle: SkeinBundle = {
  name: 'relation-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: label, required: true },
    { plugin: relation, required: true },
    { plugin: pointer, required: true },
    { plugin: workbench, required: true },
  ],
}

async function bootRelation(): Promise<void> {
  app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
  host = document.createElement('div')
  document.body.append(host)
  app.ctx.workbench.mount(host)
}

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

afterEach(async () => {
  app?.ctx.workbench?.unmount()
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

describe('v2 连接短语', () => {
  it('关系节点引用两端，workbench 绘出两条边；形态切换与删除同步', async () => {
    await bootRelation()
    const a = app!.ctx.labels.create('极限')
    const b = app!.ctx.labels.create('导数')
    app!.ctx.workbench.place(a.id, { x: 100, y: 100 })
    app!.ctx.workbench.place(b.id, { x: 420, y: 100 })
    const rel = app!.ctx.relations.create(a.id, b.id, '变化率')
    app!.ctx.workbench.place(rel.id, { x: 250, y: 260 })
    const root = host!
    await waitFor(() => root.querySelectorAll('.skein-workbench-edge').length === 2)
    expect(root.querySelector('.skein-link-node')?.textContent).toContain('变化率')
    expect(app!.ctx.relations.list()).toHaveLength(1)
    const edges = [...root.querySelectorAll<SVGPathElement>('.skein-workbench-edge')]
    expect(edges.map((edge) => [edge.dataset.from, edge.dataset.to])).toEqual(
      expect.arrayContaining([
        [a.id, rel.id],
        [rel.id, b.id],
      ]),
    )

    root.querySelector<HTMLButtonElement>('.skein-link-form')!.click()
    await waitFor(() => app!.ctx.relations.read(app!.ctx.nodes.get(rel.id)!)?.form === 'tag')
    expect(root.querySelector('.skein-link-node')?.classList.contains('skein-link-tag')).toBe(true)

    root.querySelector<HTMLButtonElement>('.skein-link-remove')!.click()
    await waitFor(() => app!.ctx.relations.list().length === 0)
    expect(app!.ctx.workbench.items().some((item) => item.node === rel.id)).toBe(false)
    await waitFor(() => root.querySelectorAll('.skein-workbench-edge').length === 0)
  })

  it('双击关系节点可编辑短语；端口点选两端创建新的连接节点', async () => {
    await bootRelation()
    const a = app!.ctx.labels.create('函数')
    const b = app!.ctx.labels.create('积分')
    app!.ctx.workbench.place(a.id, { x: 100, y: 100 })
    app!.ctx.workbench.place(b.id, { x: 420, y: 100 })
    const root = host!
    await waitFor(() => root.querySelectorAll('.skein-workbench-port').length === 2)

    root.querySelectorAll<HTMLButtonElement>('.skein-workbench-port')[0]!.click()
    expect(root.querySelector('.skein-workbench')?.classList.contains('is-connecting')).toBe(true)
    const target = root.querySelector<HTMLElement>(`.skein-workbench-node[data-node-id="${b.id}"]`)!
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    await waitFor(() => app!.ctx.relations.list().length === 1)
    expect(app!.ctx.relations.list()[0]?.data).toMatchObject({ from: a.id, to: b.id, text: '关系' })
    await waitFor(() => root.querySelectorAll('.skein-workbench-edge').length === 2)

    // 端点连接创建后关系编辑器会打开；保存新的短语。
    await waitFor(() => document.querySelector('.skein-relation-edit-panel') !== null)
    const input = document.querySelector<HTMLInputElement>('.skein-relation-edit-input')!
    input.value = '累积'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await waitFor(() => app!.ctx.relations.read(app!.ctx.nodes.get(app!.ctx.relations.list()[0]!.id)!)?.text === '累积')
    expect(root.querySelector('.skein-link-node')?.textContent).toContain('累积')
  })

  it('端点被删除时，relation 自己清掉关系节点', async () => {
    await bootRelation()
    const a = app!.ctx.labels.create('甲')
    const b = app!.ctx.labels.create('乙')
    const rel = app!.ctx.relations.create(a.id, b.id, '连接')
    expect(app!.ctx.nodes.get(rel.id)).not.toBeNull()
    app!.ctx.nodes.remove(a.id, 'label')
    await waitFor(() => app!.ctx.nodes.get(rel.id) === null)
    expect(app!.ctx.relations.list()).toHaveLength(0)
  })
})
