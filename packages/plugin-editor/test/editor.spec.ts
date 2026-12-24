import { afterEach, describe, expect, it } from 'vitest'
import { EditorView } from '@codemirror/view'
import { undo } from '@codemirror/commands'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import meta from '@skein/plugin-meta-sqlite'
import protocols from '@skein/plugin-protocols'
import commands from '@skein/plugin-commands'
import screen from '@skein/plugin-screen'
import settings from '@skein/plugin-settings'
import markdownView from '@skein/plugin-markdown-view'
import note from '@skein/plugin-note'
import block from '@skein/plugin-block'
import workbench from '@skein/plugin-workbench'
import pointer from '@skein/plugin-pointer'
import editor from '../src/index.js'

let app: BootedApp | null = null
let fs: ReturnType<typeof memoryFs>

const bundle: SkeinBundle = {
  name: 'editor-skein-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: meta, isolate: 'store', required: true },
    { plugin: protocols, required: true },
    { plugin: commands, required: true },
    { plugin: screen, required: true },
    { plugin: settings, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
    { plugin: block, required: true },
    { plugin: pointer, required: true },
    { plugin: workbench, required: true },
    { plugin: editor, required: true },
  ],
}

async function bootEditor(initial: Record<string, string>): Promise<void> {
  fs = memoryFs(initial)
  app = await boot({ host: { fs, store: memoryStore() }, bundle })
}

afterEach(async () => {
  await app?.ctx.editor?.closeAll().catch(() => undefined)
  document.querySelectorAll('.skein-history-panel, .skein-screen-overlay').forEach((element) => element.remove())
  await app?.dispose()
  app = null
})

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function idOf(path = 'notes/a.md'): string {
  const record = app!.ctx.noteNodes.findByPath(path)
  if (!record) throw new Error(`找不到笔记：${path}`)
  return record.id
}

async function open(path = 'notes/a.md'): Promise<void> {
  await app!.ctx.commands.run({ plugin: 'text', name: 'open', args: { id: idOf(path) } })
  await waitFor(() => document.querySelector('.skein-editor-panel .cm-content') !== null)
}

function view(): EditorView {
  const element = document.querySelector<HTMLElement>('.skein-editor-cm .cm-editor')
  if (!element) throw new Error('没有 CodeMirror')
  const found = EditorView.findFromDOM(element)
  if (!found) throw new Error('找不到 EditorView')
  return found
}

describe('编辑器', () => {
  it('从 note 协议打开编辑器，tab 与路径正确；关闭只关视图', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n正文\n' })
    const notesBefore = app!.ctx.noteNodes.list().length
    await open()
    expect(document.querySelector('.skein-editor-tab')?.textContent).toContain('A')
    expect(document.querySelector('.skein-editor-path')?.textContent).toBe('notes/a.md')
    expect(app!.ctx.editor.activeNoteId()).toBe(idOf())
    await app!.ctx.editor.close()
    await waitFor(() => document.querySelector('.skein-editor-panel')?.hasAttribute('hidden') === true)
    expect(app!.ctx.noteNodes.list().length).toBe(notesBefore)
  })

  it('note.open 通过 text.open 命令进入编辑器；text.close 再关闭', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n正文\n' })
    const id = idOf()
    // note 不再直接注入 editor：走通用 text.open 命令。
    await app!.ctx.noteNodes.open(id)
    await waitFor(() => document.querySelector('.skein-editor-panel .cm-content') !== null)
    expect(app!.ctx.editor.activeNoteId()).toBe(id)
    await app!.ctx.commands.run({ plugin: 'text', name: 'close', args: { id } })
    await waitFor(() => document.querySelector('.skein-editor-panel')?.hasAttribute('hidden') === true)
  })

  it('点击路径内联重命名，文件与 editor 路径同步', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n正文\n' })
    await open()
    const id = idOf()
    document.querySelector<HTMLButtonElement>('.skein-editor-path')!.click()
    const input = document.querySelector<HTMLInputElement>('.skein-editor-path-input')!
    expect(input).not.toBeNull()
    input.value = 'notes/renamed.md'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await waitFor(() => document.querySelector('.skein-editor-path')?.textContent === 'notes/renamed.md')
    expect((app!.ctx.nodes.get(id)?.data as { path: string }).path).toBe('notes/renamed.md')
    expect(app!.ctx.noteNodes.findByPath('notes/renamed.md')?.id).toBe(id)
    expect(await app!.ctx.storage.read('notes/a.md').catch(() => null)).toBeNull()
    expect(await app!.ctx.storage.read('notes/renamed.md').catch(() => null)).not.toBeNull()
    await expect(app!.ctx.noteNodes.rename(id, 'notes/other.txt')).rejects.toThrow('目标必须是 .md 文件')
  })

  it('预览渲染 note / block 嵌入', async () => {
    await bootEditor({
      'notes/a.md': '# A\n\n被嵌入正文\n\n块内容 ^blk\n',
      'notes/b.md': '# B\n\n![[notes/a]]\n\n![[notes/a#^blk]]\n',
    })
    await open('notes/b.md')
    app!.ctx.editor.setMode(idOf('notes/b.md'), 'preview')
    await waitFor(() => document.querySelector('.skein-md-embed-note') !== null)
    await waitFor(() => document.querySelector('.skein-md-embed-block') !== null)
    expect(document.querySelector('.skein-md-embed-note')?.textContent).toContain('A')
    expect(document.querySelector('.skein-md-embed-note')?.textContent).toContain('被嵌入正文')
    expect(document.querySelector('.skein-md-embed-block')?.textContent).toContain('块内容')
  })

  it('desk / 浮窗 / 停靠 / view 声明成编辑器的协议 role', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n正文\n' })
    await open()
    const records = app!.ctx.nodes.list('editor')
    const desk = records.find((record) => (record.data as { kind?: string }).kind === 'desk')!
    const view = records.find((record) => (record.data as { kind?: string }).kind === 'view')!
    for (const role of ['panel', 'desk', 'float', 'overlay', 'dock']) {
      const interpretation = app!.ctx.protocols.interpret(desk, role)
      expect(interpretation?.protocol.id).toBe('editor')
      const element = document.createElement('div')
      interpretation?.role.render?.(desk, { node: desk, role, element })
      expect(element.textContent).toContain(role === 'dock' ? '停靠编辑器' : role === 'float' || role === 'overlay' ? '浮窗编辑器' : '编辑器')
    }
    expect(app!.ctx.protocols.interpret(desk, 'card')).toBeNull()
    const viewInterpretation = app!.ctx.protocols.interpret(view, 'view')!
    const viewElement = document.createElement('div')
    viewInterpretation.role.render?.(view, { node: view, role: 'view', element: viewElement })
    expect(viewElement.textContent).toContain('notes/a.md')
  })

  it('Live Preview 把任务 / 表格整块渲染，Undo 恢复源码', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n- [ ] 待办\n\n| 列 | 值 |\n| --- | --- |\n| 甲 | 乙 |\n' })
    await open()
    await waitFor(() => document.querySelector('.cm-lp-task input') !== null)
    expect(document.querySelector('.cm-lp-table table')?.textContent).toContain('甲')
    const editorView = view()
    editorView.dispatch({ changes: { from: editorView.state.doc.length, insert: '\n追加\n' } })
    expect(editorView.state.doc.toString()).toContain('追加')
    document.querySelector<HTMLButtonElement>('.skein-editor-icon[title="撤销（Mod-Z）"]')!.click()
    expect(view().state.doc.toString()).not.toContain('追加')
  })

  it('编辑后自动保存，写 history 快照，历史版本可恢复', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n旧内容\n' })
    await open()
    const editorView = view()
    editorView.dispatch({ changes: { from: editorView.state.doc.length, insert: '\n新内容\n' } })
    await waitFor(() => document.querySelector('.skein-editor-status')?.textContent === '未保存')
    await waitFor(() => (fs.snapshot()['notes/a.md'] ?? '').includes('新内容'))
    const id = idOf()
    await waitFor(() => Object.keys(fs.snapshot()).some((path) => path.startsWith(`history/${id}/`)))
    document.querySelector<HTMLButtonElement>('.skein-editor-icon[title="文件历史"]')!.click()
    await waitFor(() => document.querySelector('.skein-history-item') !== null)
    document.querySelector<HTMLButtonElement>('.skein-history-item')!.click()
    await waitFor(() => !document.querySelector<HTMLButtonElement>('.skein-history-actions .is-primary')!.disabled)
    await waitFor(() => document.querySelector('.skein-history-preview')?.textContent?.includes('旧内容') === true)
    expect(document.querySelector('.skein-history-preview')?.textContent).toContain('旧内容')
    document.querySelector<HTMLButtonElement>('.skein-history-actions .is-primary')!.click()
    await waitFor(() => (fs.snapshot()['notes/a.md'] ?? '').includes('旧内容'))
    expect(view().state.doc.toString()).toContain('旧内容')
  })

  it('分栏 / 预览模式显示渲染后的 Markdown', async () => {
    await bootEditor({ 'notes/a.md': '# 标题\n\n正文 **加粗**\n' })
    await open()
    const split = [...document.querySelectorAll<HTMLButtonElement>('.skein-editor-mode')].find((button) => button.textContent === '分栏')!
    split.click()
    await waitFor(() => document.querySelector<HTMLElement>('.skein-editor-preview')?.hidden === false)
    expect(document.querySelector('.skein-editor-preview h1')?.textContent).toBe('标题')
    const preview = [...document.querySelectorAll<HTMLButtonElement>('.skein-editor-mode')].find((button) => button.textContent === '预览')!
    preview.click()
    expect(document.querySelector<HTMLElement>('.skein-editor-cm')?.hidden).toBe(true)
    expect(document.querySelector('.skein-editor-preview strong')?.textContent).toBe('加粗')
  })

  it('Live Preview / 预览渲染公式，包括单行 $$...$$', async () => {
    await bootEditor({
      'notes/a.md': '# A\n\n行内 $E=mc^2$\n\n$$\na^2+b^2=c^2\n$$\n\n$$F=ma$$\n',
    })
    await open()
    await waitFor(
      () => document.querySelectorAll('.cm-lp-block[data-block="math"] .skein-md-math-block').length === 2,
    )
    expect(document.querySelectorAll('.cm-lp-block[data-block="math"] .skein-md-math[data-display="true"]').length).toBe(2)
    await waitFor(() => document.querySelector('.cm-lp-math .katex') !== null)
    app!.ctx.editor.setMode(idOf(), 'preview')
    await waitFor(
      () => document.querySelectorAll('.skein-editor-preview .skein-md-math-block').length === 2,
    )
    expect(document.querySelectorAll('.skein-editor-preview .skein-md-math[data-display="true"]').length).toBe(2)
    await waitFor(() => document.querySelectorAll('.skein-editor-preview .katex').length >= 3)
  })

  it('恢复崩溃草稿：提示条可恢复 / 丢弃', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n磁盘内容\n' })
    const id = idOf()
    await fs.write(
      `.skein/drafts/${id}.json`,
      new TextEncoder().encode(JSON.stringify({ source: '# A\n\n草稿内容\n', baseHash: null, at: Date.now() })),
    )
    await open()
    await waitFor(() => document.querySelector('.skein-editor-draft') !== null)
    expect(view().state.doc.toString()).toContain('磁盘内容')
    const restore = [...document.querySelectorAll<HTMLButtonElement>('.skein-editor-draft button')].find((button) => button.textContent === '恢复')!
    restore.click()
    await waitFor(() => view().state.doc.toString().includes('草稿内容'))
    expect(document.querySelector('.skein-editor-draft')).toBeNull()
  })

  it('新建笔记命令会创建文件并打开编辑器', async () => {
    await bootEditor({})
    await app!.ctx.commands.run({ plugin: 'text', name: 'create' })
    await waitFor(() => document.querySelector('.skein-editor-panel') !== null)
    expect(Object.keys(fs.snapshot()).some((path) => path.endsWith('.md'))).toBe(true)
    expect(document.querySelector('.skein-editor-title')?.textContent).toBeTruthy()
  })

  it('Blocks 抽屉：列出块、点击定位、放置生成 block 节点', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n第一段\n\n## 小节\n\n第二段\n' })
    await open()
    await waitFor(() => document.querySelector('.skein-editor-blocks-count')?.textContent === '2')
    expect(document.querySelector<HTMLElement>('.skein-editor-blocks')?.hidden).toBe(true)
    document.querySelector<HTMLButtonElement>('.skein-editor-blocks-toggle')!.click()
    await waitFor(() => document.querySelectorAll('.skein-editor-block').length === 2)
    expect(document.querySelector<HTMLElement>('.skein-editor-blocks')?.hidden).toBe(false)
    expect(document.querySelector('.skein-editor-block-text')?.textContent).toContain('第一段')
    document.querySelector<HTMLButtonElement>('.skein-editor-block-main')!.click()
    const editorView = view()
    expect(editorView.state.doc.lineAt(editorView.state.selection.main.head).number).toBe(3)
    document.querySelector<HTMLButtonElement>('.skein-editor-block-place')!.click()
    await waitFor(() => app!.ctx.nodes.list('block').length === 1)
    const record = app!.ctx.nodes.list('block')[0]!
    expect(app!.ctx.workbench.items().some((item) => item.node === record.id)).toBe(true)
  })

  it('新建分栏：第二个 desk 独立，后续笔记落在它里面', async () => {
    await bootEditor({ 'notes/a.md': '# A\n', 'notes/b.md': '# B\n' })
    await open('notes/a.md')
    await app!.ctx.editor.split()
    expect(app!.ctx.editor.deskCount()).toBe(2)
    await app!.ctx.editor.open(idOf('notes/b.md'))
    await waitFor(() => document.querySelectorAll('.skein-editor-tab').length === 2)
    const panels = [...document.querySelectorAll<HTMLElement>('.skein-editor-panel')]
    const visible = panels.filter((panel) => panel.hidden === false)
    expect(visible).toHaveLength(2)
    expect(visible.some((panel) => panel.querySelector('.skein-editor-title')?.textContent === 'A')).toBe(true)
    expect(visible.some((panel) => panel.querySelector('.skein-editor-title')?.textContent === 'B')).toBe(true)
    expect(app!.ctx.editor.activeNoteId()).toBe(idOf('notes/b.md'))
  })

  it('复制视图共享同一个 EditSession：修改同步，关一个另一个仍在', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n初始\n' })
    await open()
    await app!.ctx.editor.duplicate()
    await waitFor(() => document.querySelectorAll('.skein-editor-view').length === 2)
    const editors = [...document.querySelectorAll<HTMLElement>('.skein-editor-cm .cm-editor')]
    expect(editors).toHaveLength(2)
    const first = EditorView.findFromDOM(editors[0]!)!
    const second = EditorView.findFromDOM(editors[1]!)!
    first.dispatch({ changes: { from: first.state.doc.length, insert: '\n同步内容\n' } })
    await waitFor(() => second.state.doc.toString().includes('同步内容'))
    expect(second.state.doc.toString()).toBe(first.state.doc.toString())
    document.querySelectorAll<HTMLButtonElement>('.skein-editor-tab-close')[0]!.click()
    await waitFor(() => document.querySelectorAll('.skein-editor-tab').length === 1)
    expect(document.querySelectorAll('.skein-editor-cm .cm-editor')).toHaveLength(1)
    expect(app!.ctx.editor.activeNoteId()).toBe(idOf())
  })

  it('旧版 desk 节点（views / active）在启动时迁成 pane 数据', async () => {
    const legacy = {
      'notes/a.md': '# A\n\n旧布局\n',
      '.skein/nodes.json': JSON.stringify({
        version: 1,
        nodes: [
          { id: 'note-a', owner: 'note', data: { kind: 'markdown', path: 'notes/a.md' } },
          { id: 'view-a', owner: 'editor', data: { kind: 'view', note: 'note-a' } },
          {
            id: 'desk-a',
            owner: 'editor',
            data: { kind: 'desk', views: ['view-a'], active: 'view-a', rect: { x: 100, y: 60, w: 600, h: 500 } },
          },
        ],
      }),
    }
    app = await boot({ host: { fs: memoryFs(legacy), store: memoryStore() }, bundle })
    await waitFor(() => document.querySelector('.skein-desk-pane') !== null)
    expect(document.querySelectorAll('.skein-desk-pane')).toHaveLength(1)
    expect(document.querySelectorAll('.skein-editor-tab')).toHaveLength(1)
    await waitFor(() => document.querySelector('.skein-editor-title')?.textContent === 'A')
    expect(document.querySelector('.skein-desk-pane .cm-content')).not.toBeNull()
  })

  it('拆分窗格：同一 desk 内两个 pane，新打开的笔记落在新 pane', async () => {
    await bootEditor({ 'notes/a.md': '# A\n', 'notes/b.md': '# B\n' })
    await open('notes/a.md')
    await app!.ctx.editor.splitPane()
    expect(document.querySelectorAll('.skein-desk-pane')).toHaveLength(2)
    await app!.ctx.editor.open(idOf('notes/b.md'))
    await waitFor(() => document.querySelectorAll('.skein-editor-tab').length === 2)
    const panes = [...document.querySelectorAll<HTMLElement>('.skein-desk-pane')]
    expect(panes).toHaveLength(2)
    expect(panes[0]?.querySelector('.skein-editor-title')?.textContent).toBe('A')
    expect(panes[1]?.querySelector('.skein-editor-title')?.textContent).toBe('B')
    expect(app!.ctx.editor.activeNoteId()).toBe(idOf('notes/b.md'))
  })

  it('desk / editor view 是  节点，重新 boot 能恢复面板与 tab', async () => {
    const store = memoryStore()
    const localFs = memoryFs({ 'notes/a.md': '# A\n\n正文\n' })
    const first = await boot({ host: { fs: localFs, store }, bundle })
    const id = first.ctx.noteNodes.findByPath('notes/a.md')!.id
    await first.ctx.editor.open(id)
    await first.ctx.editor.split()
    await first.ctx.nodes.flush()
    const saved = JSON.parse(localFs.snapshot()['.skein/nodes.json'] ?? '{}') as {
      nodes?: Array<{ id: string; owner: string; data: { kind?: string } }>
    }
    const owned = (saved.nodes ?? []).filter((node) => node.owner === 'editor')
    expect(owned.some((node) => node.data.kind === 'desk')).toBe(true)
    expect(owned.some((node) => node.data.kind === 'view')).toBe(true)
    await first.dispose()
    document.querySelectorAll('.skein-screen').forEach((element) => element.remove())

    app = await boot({ host: { fs: localFs, store }, bundle })
    await waitFor(() => document.querySelectorAll('.skein-editor-panel').length >= 2)
    expect(document.querySelectorAll('.skein-editor-tab')).toHaveLength(1)
    expect(document.querySelector('.skein-editor-panel .cm-content')).not.toBeNull()
  })

  it('删除笔记会关闭其编辑器视图并移除节点', async () => {
    await bootEditor({ 'notes/a.md': '# A\n\n正文\n' })
    await open()
    const id = idOf()
    await app!.ctx.commands.run({ plugin: 'text', name: 'delete', args: { id, confirm: true } })
    await waitFor(() => document.querySelectorAll('.skein-editor-view').length === 0)
    expect(app!.ctx.nodes.get(id)).toBeNull()
    expect(app!.ctx.editor.activeNoteId()).toBeNull()
  })
  it('同一篇快速打开两次只生成一个视图', async () => {
    await bootEditor({ 'notes/a.md': '# A\n' })
    const id = idOf()
    await Promise.all([app!.ctx.editor.open(id), app!.ctx.editor.open(id)])
    expect(document.querySelectorAll('.skein-editor-tab')).toHaveLength(1)
    expect(document.querySelectorAll('.skein-editor-view')).toHaveLength(1)
  })
})

void undo
