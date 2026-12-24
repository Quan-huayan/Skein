import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import protocols from '@skein/plugin-protocols'
import note from '@skein/plugin-note'
import markdownView from '@skein/plugin-markdown-view'
import workbench from '@skein/plugin-workbench'
import pointer from '@skein/plugin-pointer'
import screen from '../../plugin-screen-v2/src/index.js'
import block, { parseBlocks } from '../src/index.js'

let app: BootedApp | null = null

const bundle: SkeinBundle = {
  name: 'block-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: protocols, required: true },
    { plugin: screen, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
    { plugin: pointer, required: true },
    { plugin: workbench, required: true },
    { plugin: block, required: true },
  ],
}

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

afterEach(async () => {
  document.querySelectorAll('.skein-markdown-view-backdrop').forEach((element) => element.remove())
  await app?.dispose()
  app = null
})

describe('v2 块节点', () => {
  it('引用 note + block 定位器，卡片显示当前块内容，激活打开来源笔记', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    const record = await app.ctx.noteNodes.create({
      title: '来源',
      source: '# 来源\n\n第一段内容\n\n## 小节\n\n第二段内容\n',
    })
    const source = (await app.ctx.noteNodes.read(record.id))!.source
    const blocks = parseBlocks(source)
    expect(blocks).toHaveLength(2)
    const node = app.ctx.blocks.create(record.id, blocks[0]!)
    expect(node.owner).toBe('block')
    expect(app.ctx.workbench.items().some((item) => item.node === node.id)).toBe(true)

    const card = app.ctx.protocols.interpret(node, 'card')
    expect(card?.protocol.id).toBe('block')
    const element = document.createElement('div')
    document.body.append(element)
    card?.role.render?.(node, { node, role: 'card', element })
    await waitFor(() => element.querySelector('.skein-block-text')?.textContent?.includes('第一段内容') === true)
    expect(element.querySelector('.skein-block-source')?.textContent).toContain('来源')
    element.remove()

    await card?.role.activate?.(node)
    await waitFor(() => document.querySelector('.skein-markdown-view-dialog') !== null)
    expect(document.querySelector('.skein-markdown-view-dialog')?.textContent).toContain('第一段内容')
  })

  it('块内容改动后定位器能跟随；定位失效时卡片给出提示', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    const record = await app.ctx.noteNodes.create({
      title: '来源',
      source: '# 来源\n\n第一段内容\n',
    })
    const node = app.ctx.blocks.create(record.id, parseBlocks((await app.ctx.noteNodes.read(record.id))!.source)[0]!)
    const card = app.ctx.protocols.interpret(node, 'card')!
    await app.ctx.noteNodes.save(record.id, '# 来源\n\n第一段内容已改\n', (await app.ctx.noteNodes.read(record.id))!.hash)
    const element = document.createElement('div')
    document.body.append(element)
    card.role.render?.(node, { node, role: 'card', element })
    await waitFor(() => element.querySelector('.skein-block-card-v2')?.classList.contains('is-missing') === true)
    expect(element.querySelector('.skein-block-text')?.textContent).toContain('块定位失效')
    element.remove()
  })

  it('来源 note 被删除时，block 自己清掉引用节点', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    const record = await app.ctx.noteNodes.create({ title: '来源', source: '# 来源\n\n第一段\n' })
    const node = app.ctx.blocks.create(record.id, parseBlocks((await app.ctx.noteNodes.read(record.id))!.source)[0]!)
    expect(app.ctx.nodes.get(node.id)).not.toBeNull()
    app.ctx.nodes.remove(record.id, 'note')
    await waitFor(() => app!.ctx.nodes.get(node.id) === null)
    expect(app.ctx.blocks.list()).toHaveLength(0)
  })
})
