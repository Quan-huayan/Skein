import { afterEach, describe, expect, it } from 'vitest'
import { bootUi, noteNodes, waitFor, type UiHarness } from './harness.js'
import { NOTE_FORM_SIZES, conceptNodeSize } from '../src/index.js'

let harness: UiHarness | null = null

afterEach(async () => {
  harness?.dom.remove()
  await harness?.app.dispose()
  harness = null
})

function cardNode(id: string) {
  return harness!.app.ctx.workspace.doc().nodes[id]!
}

async function boot(): Promise<string> {
  harness = await bootUi({ 'notes/a.md': '# A\n\n这是一段预览正文。\n\n- [x] 完成\n' })
  const node = noteNodes(harness)[0]!
  await waitFor(() => document.querySelector('.skein-card') !== null)
  return node.id
}

describe('笔记节点的多形态', () => {
  it('text.form 切换卡片 / 紧凑 / 预览 / 封面，并同步 placement', async () => {
    const id = await boot()
    for (const form of ['compact', 'node', 'sticky', 'folder', 'preview', 'cover', 'card'] as const) {
      await harness!.app.ctx.commands.run({
        plugin: 'text',
        name: 'form',
        args: { id, form },
      })
      await waitFor(() => document.querySelector(`.skein-card[data-form="${form}"]`) !== null)
      expect(cardNode(id).state?.card).toMatchObject({ form })
      const expected = form === 'node' ? conceptNodeSize('A') : NOTE_FORM_SIZES[form]
      expect(cardNode(id).placement).toMatchObject(expected)
      expect(document.querySelector('.skein-card')?.getAttribute('data-form')).toBe(form)
    }
  })

  it('卡片右上角按钮按顺序循环形态；预览形态有纯文本预览', async () => {
    const id = await boot()
    const button = document.querySelector<HTMLButtonElement>('.skein-card-form')!
    expect(button).not.toBeNull()
    button.click()
    await waitFor(() => document.querySelector('.skein-card[data-form="compact"]') !== null)
    expect(cardNode(id).state?.card).toMatchObject({ form: 'compact' })

    await harness!.app.ctx.commands.run({
      plugin: 'text',
      name: 'form',
      args: { id, form: 'preview' },
    })
    await waitFor(() => document.querySelector('.skein-card[data-form="preview"]') !== null)
    const body = document.querySelector('.skein-card-preview-body')?.textContent ?? ''
    expect(body).toContain('这是一段预览正文')
    expect(body).not.toContain('# A')
    expect(body).toContain('☑ 完成')
  })

  it('新笔记默认用卡片；修改设置后新建节点采用所选默认形态', async () => {
    harness = await bootUi({})
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'create' })
    await waitFor(() => noteNodes(harness!).length === 1)
    expect((noteNodes(harness!)[0]?.state?.card as { form?: string } | undefined)?.form).toBeUndefined()
    expect(document.querySelector('.skein-card')?.getAttribute('data-form')).toBe('card')

    await harness.app.ctx.settings.set('note.defaultForm', 'node')
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'create' })
    await waitFor(() => noteNodes(harness!).length === 2)
    const created = noteNodes(harness!).at(-1)!
    expect(created.state?.card).toMatchObject({ form: 'node' })
    expect(created.placement).toMatchObject(conceptNodeSize('未命名笔记'))
    await waitFor(() => document.querySelectorAll('.skein-card[data-form="node"]').length === 1)
  })

  it('未知形态直接拒绝；笔记 UUID 也能定位节点', async () => {
    const id = await boot()
    const noteId = (cardNode(id).ref as { id: string }).id
    await expect(
      harness!.app.ctx.commands.run({
        plugin: 'text',
        name: 'form',
        args: { id, form: 'nope' },
      }),
    ).rejects.toThrow('未知形态')
    await harness!.app.ctx.commands.run({
      plugin: 'text',
      name: 'form',
      args: { id: noteId, form: 'cover' },
    })
    await waitFor(() => document.querySelector('.skein-card[data-form="cover"]') !== null)
    expect(document.querySelector('.skein-card-cover')).not.toBeNull()
  })
})

describe('概念节点形态', () => {
  it('短标题是圆，长标题是胶囊，连接 port 保留', async () => {
    harness = await bootUi({
      'notes/short.md': '# 短\n\n正文\n',
      'notes/long.md': '# 一个明显更长的概念标题\n\n正文\n',
    })
    await waitFor(() => document.querySelectorAll('.skein-card').length === 2)
    const nodes = Object.values(harness.app.ctx.workspace.doc().nodes).filter(
      (node) => node.type === 'note',
    )
    const short = nodes.find((node) => {
      const ref = node.ref
      return ref && 'id' in ref && harness!.app.ctx.notes.note(ref.id)?.title === '短'
    })!
    const long = nodes.find((node) => {
      const ref = node.ref
      return ref && 'id' in ref && harness!.app.ctx.notes.note(ref.id)?.title.startsWith('一个明显')
    })!
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'form', args: { id: short.id, form: 'node' } })
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'form', args: { id: long.id, form: 'node' } })
    await waitFor(() => document.querySelectorAll('.skein-card[data-form="node"]').length === 2)
    const round = document.querySelector<HTMLElement>('.skein-card-node-round')
    expect(round).not.toBeNull()
    const all = [...document.querySelectorAll<HTMLElement>('.skein-card[data-form="node"]')]
    expect(all.some((card) => !card.classList.contains('skein-card-node-round'))).toBe(true)
    expect(all.every((card) => card.querySelector('.skein-card-port') !== null)).toBe(true)
  })
})
