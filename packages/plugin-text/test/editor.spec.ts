import { afterEach, describe, expect, it } from 'vitest'
import { EditorView } from '@codemirror/view'
import {
  blockNodes,
  bootUi,
  editor,
  editorButton,
  noteNodes,
  openFirstNote,
  waitFor,
  type UiHarness,
} from './harness.js'

let harness: UiHarness | null = null

afterEach(async () => {
  document.querySelector('.skein-editor-backdrop')?.remove()
  harness?.dom.remove()
  await harness?.app.dispose()
  harness = null
})

function editorView(): EditorView {
  const element = document.querySelector<HTMLElement>('.cm-editor')
  if (!element) throw new Error('没有 CodeMirror')
  const view = EditorView.findFromDOM(element)
  if (!view) throw new Error('找不到 EditorView')
  return view
}

function status(): string {
  return document.querySelector('.skein-editor-status')?.textContent ?? ''
}

describe('编辑器事件流', () => {
  it('预览：渲染 markdown，且 HTML 被转义', async () => {
    harness = await bootUi({
      'notes/a.md': '# 标题\n\n**粗体** 和 `code`\n\n<script>alert(1)</script>\n',
    })
    await openFirstNote(harness)

    editorButton('预览').click()
    await waitFor(() => !document.querySelector<HTMLElement>('.skein-editor-preview')!.hidden)

    const preview = document.querySelector<HTMLElement>('.skein-editor-preview')!
    expect(preview.querySelector('h1')?.textContent).toBe('标题')
    expect(preview.querySelector('strong')?.textContent).toBe('粗体')
    expect(preview.querySelector('code')?.textContent).toBe('code')
    expect(preview.querySelector('script')).toBeNull()
    expect(preview.textContent).toContain('<script>')

    editorButton('编辑').click()
    await waitFor(() => document.querySelector<HTMLElement>('.skein-editor-preview')!.hidden)
  })

  it('设置 editor.preview 后，打开笔记默认显示预览', async () => {
    harness = await bootUi({ 'notes/a.md': '# 标题\n\n正文\n' })
    await harness.app.ctx.settings.set('editor.preview', true)
    await openFirstNote(harness)
    await waitFor(() => !document.querySelector<HTMLElement>('.skein-editor-preview')!.hidden)
    expect(editorButton('编辑')).toBeDefined()
  })

  it('有未保存内容时放置 block：先保存，再放置成功', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n第一段。\n' })
    await openFirstNote(harness)

    const view = editorView()
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\n第二段。\n' } })
    await waitFor(() => status() === '未保存')

    await waitFor(() => document.querySelectorAll('.skein-editor-block').length === 2)
    const blocks = [...document.querySelectorAll<HTMLElement>('.skein-editor-block')]
    expect(blocks).toHaveLength(2)
    blocks[1]!.querySelector<HTMLButtonElement>('button')!.click()

    await waitFor(() => (harness!.fs.snapshot()['notes/a.md'] ?? '').includes('第二段。'))
    await waitFor(() => blockNodes(harness!).length === 1)
    expect(status()).toBe('块已放到画布')
    expect(harness.fs.snapshot()['notes/a.md']).toContain('# A')
  })

  it('点击路径重命名文件：旧路径消失、新路径出现、编辑器路径更新', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n正文\n' })
    await openFirstNote(harness)

    document.querySelector<HTMLButtonElement>('.skein-editor-path')!.click()
    const input = document.querySelector<HTMLInputElement>('.skein-editor-path-input')
    expect(input).not.toBeNull()
    input!.value = 'notes/renamed.md'
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))

    await waitFor(() => harness!.fs.snapshot()['notes/renamed.md'] !== undefined)
    expect(harness.fs.snapshot()['notes/a.md']).toBeUndefined()
    expect(harness.fs.snapshot()['notes/renamed.md']).toContain('# A')
    expect(document.querySelector('.skein-editor-path')?.textContent).toBe('notes/renamed.md')
    expect(noteNodes(harness)[0]?.ref).toMatchObject({ type: 'note' })
  })

  it('重命名只写文件名时留在当前目录，并补 .md', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    await openFirstNote(harness)
    document.querySelector<HTMLButtonElement>('.skein-editor-path')!.click()
    const input = document.querySelector<HTMLInputElement>('.skein-editor-path-input')!
    input.value = 'b'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await waitFor(() => harness!.fs.snapshot()['notes/b.md'] !== undefined)
    expect(harness.fs.snapshot()['notes/a.md']).toBeUndefined()
  })

  it('Esc 关闭编辑器；Esc 在重命名输入框里只取消重命名', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    await openFirstNote(harness)
    document.querySelector<HTMLButtonElement>('.skein-editor-path')!.click()
    const input = document.querySelector<HTMLInputElement>('.skein-editor-path-input')!
    input.value = 'notes/zzz.md'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(editor()).not.toBeNull()
    expect(document.querySelector('.skein-editor-path')?.textContent).toBe('notes/a.md')

    document
      .querySelector<HTMLElement>('.skein-editor')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await waitFor(() => editor() === null)
  })
})
