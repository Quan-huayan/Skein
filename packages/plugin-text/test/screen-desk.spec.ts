import { afterEach, describe, expect, it } from 'vitest'
import { EditorView } from '@codemirror/view'
import { undo } from '@codemirror/commands'
import { bootUi, noteNodes, waitFor, type UiHarness } from './harness.js'

let harness: UiHarness | null = null

afterEach(async () => {
  harness?.dom.remove()
  await harness?.app.dispose()
  harness = null
})

function idOf(index = 0): string {
  const node = noteNodes(harness!)[index]
  const ref = node?.ref
  if (!ref || !('id' in ref)) throw new Error('没有 note ref')
  return ref.id
}

async function open(index = 0): Promise<void> {
  await harness!.app.ctx.commands.run({ plugin: 'text', name: 'open', args: { id: idOf(index) } })
  await waitFor(() => document.querySelector('.skein-editor') !== null)
}

function view(): EditorView {
  const element = document.querySelector<HTMLElement>('.cm-editor')
  if (!element) throw new Error('没有 CodeMirror')
  const found = EditorView.findFromDOM(element)
  if (!found) throw new Error('找不到 EditorView')
  return found
}

describe('screen 层与 editor desk', () => {
  it('打开笔记：note 卡片不动，editor 出现在 desk；关闭 tab 只删视图', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n正文\n' })
    const before = noteNodes(harness).length
    await open()

    expect(document.querySelector('.skein-desk')?.hasAttribute('hidden')).toBe(false)
    expect(document.querySelectorAll('.skein-desk-tab')).toHaveLength(1)
    expect(document.querySelector('.skein-editor-path')?.textContent).toBe('notes/a.md')
    expect(noteNodes(harness).length).toBe(before)
    expect(document.querySelector('.skein-card')).not.toBeNull()

    document.querySelector<HTMLButtonElement>('.skein-desk-tab-close')!.click()
    await waitFor(() => document.querySelector('.skein-editor') === null)
    expect(noteNodes(harness).length).toBe(before)
    expect(document.querySelector('.skein-card')).not.toBeNull()
  })

  it('两篇笔记开成两个 tab；切换、关闭后另一篇仍在', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n',
      'notes/b.md': '# B\n',
    })
    await open(0)
    await open(1)
    await waitFor(() => document.querySelectorAll('.skein-desk-tab').length === 2)

    const tabs = [...document.querySelectorAll<HTMLElement>('.skein-desk-tab')]
    expect(tabs.map((tab) => tab.textContent)).toEqual(['A✕', 'B✕'])
    expect(tabs[1]?.classList.contains('is-active')).toBe(true)

    tabs[0]!.click()
    await waitFor(() => document.querySelectorAll('.skein-desk-tab')[0]?.classList.contains('is-active') === true)
    expect(document.querySelector('.skein-editor:not([hidden]) .skein-editor-path')?.textContent).toBe('notes/a.md')

    document.querySelectorAll<HTMLButtonElement>('.skein-desk-tab-close')[0]!.click()
    await waitFor(() => document.querySelectorAll('.skein-desk-tab').length === 1)
    expect(noteNodes(harness).length).toBe(2)
  })

  it('Esc 关闭当前 editor；最后一个关闭后 desk 隐藏', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    await open()
    document
      .querySelector<HTMLElement>('.skein-editor')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await waitFor(() => document.querySelector('.skein-editor') === null)
    expect(document.querySelector<HTMLElement>('.skein-desk')!.hidden).toBe(true)
  })

  it('Live Preview：任务 checkbox 写回源码', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n- [ ] 写长文\n' })
    await open()
    await waitFor(() => document.querySelector('.cm-lp-task input') !== null)
    const box = document.querySelector<HTMLInputElement>('.cm-lp-task input')!
    expect(box.checked).toBe(false)
    box.checked = true
    box.dispatchEvent(new Event('change', { bubbles: true }))
    await waitFor(() => (harness!.fs.snapshot()['notes/a.md'] ?? '').includes('- [x] 写长文'))
  })

  it('Live Preview 整块渲染：表格、任务、callout、脚注、图片占位都出现', async () => {
    harness = await bootUi({
      'notes/a.md':
        '# A\n\n- [x] 完成\n\n| 列 | 值 |\n| --- | --- |\n| 一 | 二 |\n\n> [!warning] 注意\n> callout 正文\n\n脚注[^1]\n\n[^1]: 解释\n\n![图](assets/none.png)\n',
    })
    await open()
    const pane = document.querySelector<HTMLElement>('.skein-editor')!
    await waitFor(() => pane.querySelector('.cm-lp-table table') !== null)
    expect(pane.querySelector('.cm-lp-table table td')?.textContent).toContain('一')
    expect(pane.querySelector('.cm-lp-task input')).not.toBeNull()
    await waitFor(() => pane.querySelector('.skein-md-callout') !== null)
    expect(pane.querySelector('.skein-md-callout')?.getAttribute('data-title')).toBe('注意')
    expect(pane.querySelector('.cm-lp-footnote, .cm-lp-block[data-block="footnote"], sup')).not.toBeNull()
    expect(pane.querySelector('img[data-vault-src="assets/none.png"]')).not.toBeNull()
  })

  it('保存会写 history 快照；历史按钮打开浮层', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n旧内容\n' })
    await open()
    const editor = view()
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: '\n新内容\n' } })
    await waitFor(() => document.querySelector('.skein-editor-status')?.textContent === '未保存')

    document.querySelector<HTMLButtonElement>('.skein-editor-save')!.click()
    const id = idOf()
    await waitFor(() =>
      Object.keys(harness!.fs.snapshot()).some((path) => path.startsWith(`history/${id}/`)),
    )
    document.querySelector<HTMLButtonElement>('button[title="文件历史"]')!.click()
    await waitFor(() => document.querySelector('.skein-history') !== null)
    expect(document.querySelector('.skein-history-head')?.textContent).toContain('文件历史')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await waitFor(() => document.querySelector('.skein-history') === null)
  })

  it('历史版本可恢复：先快照旧版本，再写回', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n旧内容\n' })
    await open()
    const editor = view()
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: '\n新内容\n' } })
    await waitFor(() => document.querySelector('.skein-editor-status')?.textContent === '未保存')
    document.querySelector<HTMLButtonElement>('.skein-editor-save')!.click()
    await waitFor(() => (harness!.fs.snapshot()['notes/a.md'] ?? '').includes('新内容'))

    document.querySelector<HTMLButtonElement>('button[title="文件历史"]')!.click()
    await waitFor(() => document.querySelector('.skein-history-item') !== null)
    document.querySelector<HTMLButtonElement>('.skein-history-item')!.click()
    await waitFor(
      () => !document.querySelector<HTMLButtonElement>('.skein-history-actions .skein-editor-save')!.disabled,
    )
    document.querySelector<HTMLButtonElement>('.skein-history-actions .skein-editor-save')!.click()
    await waitFor(() => (harness!.fs.snapshot()['notes/a.md'] ?? '').includes('旧内容'))
    expect(view().state.doc.toString()).toContain('旧内容')
  })

  it('搜索浮层挂在 screen 层，Esc 关一个栈；不往 body 追加节点', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    await harness.app.ctx.commands.run({ plugin: 'search', name: 'open' })
    await waitFor(() => document.querySelector('.skein-search') !== null)
    expect(document.querySelector('.skein-screen .skein-search')).not.toBeNull()
    expect(document.body.querySelectorAll(':scope > .skein-screen').length).toBeLessThanOrEqual(1)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await waitFor(() => document.querySelector('.skein-search') === null)
  })
})

describe('编辑器的日常细节', () => {
  it('外部改动不进 undo 栈：撤销不会把旧内容写回', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n原文\n' })
    await open()
    const editor = view()
    harness.fs.externalWrite('notes/a.md', '# A\n\n外部改的\n')
    await waitFor(() => document.querySelector('.skein-editor-status')?.textContent === '已同步外部改动')
    expect(editor.state.doc.toString()).toContain('外部改的')
    const changed = undo(editor)
    expect(changed).toBe(false)
    expect(editor.state.doc.toString()).toContain('外部改的')
  })

  it('粘贴图片：写 assets/ 并在正文插入 markdown 链接', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n' })
    await open()
    const file = new File([new Uint8Array([1, 2, 3, 4, 5])], 'shot.png', { type: 'image/png' })
    const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [file],
        getData: () => '',
      },
    })
    document.querySelector<HTMLElement>('.cm-content')!.dispatchEvent(event)
    await waitFor(() =>
      Object.keys(harness!.fs.snapshot()).some((path) => path.startsWith('assets/') && path.endsWith('.png')),
    )
    await waitFor(() => (harness!.fs.snapshot()['notes/a.md'] ?? '').includes('![shot](assets/'))
  })

  it('粘贴 TSV 生成 GFM 表格', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n' })
    await open()
    const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: () => '列1\t列2\n甲\t乙',
      },
    })
    document.querySelector<HTMLElement>('.cm-content')!.dispatchEvent(event)
    await waitFor(() => view().state.doc.toString().includes('| 列1 | 列2 |'))
    await waitFor(() => (harness!.fs.snapshot()['notes/a.md'] ?? '').includes('| 甲 | 乙 |'))
  })
})

describe('多分栏', () => {
  it('split 建第二个 desk：空 desk 可见，两边各自打开笔记', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n',
      'notes/b.md': '# B\n',
    })
    await open(0)
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'split' })
    await waitFor(() => document.querySelectorAll('.skein-desk').length === 2)
    expect(document.querySelectorAll('.skein-desk.is-active-desk')).toHaveLength(1)
    const emptyDesk = [...document.querySelectorAll<HTMLElement>('.skein-desk')].find((desk) => desk.hidden === false)
    const desksBefore = [...document.querySelectorAll<HTMLElement>('.skein-desk')]
    expect(desksBefore.filter((desk) => !desk.hidden)).toHaveLength(2)
    expect(desksBefore[1]?.textContent).toContain('从画布双击')
    void emptyDesk

    await open(1)
    await waitFor(() => document.querySelectorAll('.skein-desk-tab').length === 2)
    const desks = [...document.querySelectorAll<HTMLElement>('.skein-desk')]
    const tabs = desks.map((desk) =>
      [...desk.querySelectorAll<HTMLElement>('.skein-desk-tab-title')].map((tab) => tab.textContent),
    )
    expect(tabs).toEqual([['A'], ['B']])
    expect(desks.filter((desk) => !desk.hidden)).toHaveLength(2)
    expect(noteNodes(harness).length).toBe(2)

    // 关掉 B 所在 desk 的 tab，A 的 desk 不受影响
    const active = document.querySelector<HTMLElement>('.skein-desk.is-active-desk')!
    active.querySelector<HTMLButtonElement>('.skein-desk-tab-close')!.click()
    await waitFor(() => document.querySelectorAll('.skein-desk-tab').length === 1)
    expect(document.querySelector('.skein-desk-tab-title')?.textContent).toBe('A')
  })
})

describe('callout、块嵌入与数学', () => {
  async function preview(): Promise<HTMLElement> {
    await waitFor(() => document.querySelector('.skein-editor .cm-content') !== null)
    return document.querySelector<HTMLElement>('.skein-editor')!
  }

  it('callout：- 默认折叠，点击展开并写回 Meta', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n> [!note]- 收起\n> 正文\n' })
    await open()
    await preview()
    await waitFor(() => document.querySelector('.skein-md-callout-head') !== null)
    const callout = document.querySelector<HTMLElement>('.skein-md-callout')!
    const body = callout.querySelector<HTMLElement>('.skein-md-callout-body')!
    expect(callout.dataset.folded).toBe('true')
    expect(body.hidden).toBe(true)

    callout.querySelector<HTMLElement>('.skein-md-callout-head')!.click()
    await waitFor(() => callout.dataset.folded === 'false')
    expect(body.hidden).toBe(false)
    // 展开 = 删除覆盖项；再点一次收起才写入。
    callout.querySelector<HTMLElement>('.skein-md-callout-head')!.click()
    await waitFor(() => callout.dataset.folded === 'true')
    // 折叠态存在 text 插件的 meta 分片里；跨重新打开由下一个用例验证。
    expect(callout.dataset.folded).toBe('true')
  })

  it('callout：折叠态跨重新打开保留', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n> [!tip]+ 提示\n> 内容\n' })
    await open()
    await preview()
    await waitFor(() => document.querySelector('.skein-md-callout-head') !== null)
    document.querySelector<HTMLElement>('.skein-md-callout-head')!.click()
    await waitFor(() => document.querySelector<HTMLElement>('.skein-md-callout')!.dataset.folded === 'true')
    document.querySelector<HTMLButtonElement>('.skein-desk-tab-close')!.click()
    await waitFor(() => document.querySelector('.skein-editor') === null)

    await open()
    await preview()
    await waitFor(() => document.querySelector('.skein-md-callout-head') !== null)
    expect(document.querySelector<HTMLElement>('.skein-md-callout')!.dataset.folded).toBe('true')
  })

  it('块嵌入：单独一行的 ^id 也能命中', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n\n![[B#^intro]]\n',
      'notes/b.md': '# B\n\n独立一行的块。\n\n^intro\n',
    })
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'open', args: { id: idOf(0) } })
    await waitFor(() => document.querySelector('.skein-editor') !== null)
    await preview()
    await waitFor(() => document.querySelector('.skein-md-embed-block') !== null)
    const block = document.querySelector<HTMLElement>('.skein-md-embed-block')!
    expect(block.textContent).toContain('独立一行的块。')
    expect(block.textContent).not.toContain('^intro')
  })

  it('嵌入的 callout 折叠态记在来源笔记，回到来源也生效', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n\n![[B]]\n',
      'notes/b.md': '# B\n\n> [!note]+ 来源\n> 内容\n',
    })
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'open', args: { id: idOf(0) } })
    await waitFor(() => document.querySelector('.skein-editor') !== null)
    await preview()
    await waitFor(() => document.querySelector('.skein-md-embed-note .skein-md-callout-head') !== null)
    document
      .querySelector<HTMLElement>('.skein-md-embed-note .skein-md-callout-head')!
      .click()
    await waitFor(
      () => document.querySelector<HTMLElement>('.skein-md-embed-note .skein-md-callout')!.dataset.folded === 'true',
    )

    document.querySelector<HTMLButtonElement>('.skein-desk-tab-close')!.click()
    await waitFor(() => document.querySelector('.skein-editor') === null)
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'open', args: { id: idOf(1) } })
    await waitFor(() => document.querySelector('.skein-editor') !== null)
    await preview()
    await waitFor(() => document.querySelector('.skein-md-callout-head') !== null)
    expect(document.querySelector<HTMLElement>('.skein-md-callout')!.dataset.folded).toBe('true')
  })

  it('块嵌入：![[note#^id]] 渲染目标块，缺失时给占位', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n\n![[B#^intro]]\n\n![[B#^missing]]\n',
      'notes/b.md': '# B\n\n被嵌入的段落 ^intro\n\n另一段\n',
    })
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'open', args: { id: idOf(0) } })
    await waitFor(() => document.querySelector('.skein-editor') !== null)
    await preview()
    await waitFor(() => document.querySelectorAll('.skein-md-embed-block').length === 2)
    const blocks = [...document.querySelectorAll<HTMLElement>('.skein-md-embed-block')]
    expect(blocks[0]?.textContent).toContain('被嵌入的段落')
    expect(blocks[0]?.textContent).not.toContain('^intro')
    expect(blocks[1]?.classList.contains('is-missing')).toBe(true)
    expect(blocks[1]?.textContent).toContain('块已失效')
  })

  it('循环嵌入在深度上限处停住，不无限递归', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n\n![[B]]\n',
      'notes/b.md': '# B\n\n![[A]]\n',
    })
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'open', args: { id: idOf(0) } })
    await waitFor(() => document.querySelector('.skein-editor') !== null)
    await preview()
    await waitFor(() => document.querySelector('.skein-md-embed-note') !== null)
    expect(document.querySelector('.skein-md-embed-note')?.textContent).toContain('B')
  })

  it('数学：先占位，hydrate 后渲染 KaTeX', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n行内 $E=mc^2$\n\n$$\na^2+b^2=c^2\n$$\n' })
    await open()
    const pane = await preview()
    await waitFor(() => pane.querySelector('.katex') !== null)
    expect(pane.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2)
    expect(pane.querySelector('.skein-md-math[data-rendered="true"]')).not.toBeNull()
  })
})

describe('浮窗视图', () => {
  async function detach(id: string): Promise<void> {
    await harness!.app.ctx.commands.run({ plugin: 'text', name: 'detach', args: { id } })
  }

  it('分离为浮窗再收回：同一个 EditorView，内容和 undo 不丢', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n正文\n' })
    await open()
    const editorId = document.querySelector<HTMLElement>('.skein-desk-tab')!.dataset.editorId!
    const editor = view()
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: '\n浮窗前的一行\n' } })
    await waitFor(() => document.querySelector('.skein-editor-status')?.textContent === '未保存')

    await detach(editorId)
    await waitFor(() => document.querySelector('.skein-float .cm-content') !== null)
    expect(document.querySelector<HTMLElement>('.skein-desk')!.hidden).toBe(true)
    expect(view()).toBe(editor)
    expect(editor.state.doc.toString()).toContain('浮窗前的一行')

    editor.dispatch({ changes: { from: editor.state.doc.length, insert: '浮窗后的一行\n' } })
    await waitFor(() => (harness!.fs.snapshot()['notes/a.md'] ?? '').includes('浮窗后的一行'))

    await detach(editorId)
    await waitFor(() => document.querySelector('.skein-float') === null)
    expect(document.querySelector<HTMLElement>('.skein-desk')!.hidden).toBe(false)
    expect(document.querySelector('.skein-desk-tab-title')?.textContent).toBe('A')
    expect(view()).toBe(editor)
    expect(editor.state.doc.toString()).toContain('浮窗后的一行')
  })

  it('两篇笔记各自分离成浮窗；关闭浮窗只删视图', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n',
      'notes/b.md': '# B\n',
    })
    await open(0)
    const first = document.querySelector<HTMLElement>('.skein-desk-tab')!.dataset.editorId!
    await detach(first)
    await waitFor(() => document.querySelectorAll('.skein-float').length === 1)

    await open(1)
    await waitFor(() => document.querySelector('.skein-desk-tab') !== null)
    const second = document.querySelector<HTMLElement>('.skein-desk-tab')!.dataset.editorId!
    await detach(second)
    await waitFor(() => document.querySelectorAll('.skein-float').length === 2)

    await harness.app.ctx.commands.run({ plugin: 'text', name: 'close-editor', args: { id: second } })
    await waitFor(() => document.querySelectorAll('.skein-float').length === 1)
    expect(noteNodes(harness).length).toBe(2)
    expect(document.querySelector('.skein-float .skein-editor-path')?.textContent).toBe('notes/a.md')
  })
})

describe('同 desk tab 重排', () => {
  it('move-editor 改 children 顺序，tab 跟着换', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n',
      'notes/b.md': '# B\n',
    })
    await open(0)
    await open(1)
    await waitFor(() => document.querySelectorAll('.skein-desk-tab').length === 2)
    const tabs = [...document.querySelectorAll<HTMLElement>('.skein-desk-tab')]
    expect(tabs.map((tab) => tab.textContent)).toEqual(['A✕', 'B✕'])
    const second = tabs[1]!.dataset.editorId!
    await harness.app.ctx.commands.run({
      plugin: 'text',
      name: 'move-editor',
      args: { id: second, parent: 'desk-main', index: 0 },
    })
    await waitFor(
      () => document.querySelectorAll('.skein-desk-tab')[0]?.textContent === 'B✕',
    )
    const children = harness.app.ctx.workspace.doc().nodes['desk-main']?.children ?? []
    expect(children[0]).toBe(second)
  })
})

describe('同 note 多视图', () => {
  it('复制视图共享 buffer/dirty；关一个另一个还在', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n\n正文\n' })
    await open()
    await harness.app.ctx.commands.run({
      plugin: 'text',
      name: 'open',
      args: { id: idOf(0), newView: true },
    })
    await waitFor(() => document.querySelectorAll('.skein-desk-tab').length === 2)
    await waitFor(() => document.querySelectorAll('.skein-editor').length === 2)

    const views = [...document.querySelectorAll<HTMLElement>('.cm-editor')]
      .map((el) => EditorView.findFromDOM(el))
      .filter((v): v is EditorView => v !== null)
    expect(views).toHaveLength(2)
    const first = views[0]!
    const second = views[1]!
    first.dispatch({ changes: { from: first.state.doc.length, insert: '\n同步的一行\n' } })
    await waitFor(() => second.state.doc.toString().includes('同步的一行'))
    expect(second.state.doc.toString()).toBe(first.state.doc.toString())
    const dirty = [...document.querySelectorAll<HTMLElement>('.skein-editor-status')].map(
      (el) => el.textContent,
    )
    expect(dirty.every((text) => text === '未保存')).toBe(true)

    await waitFor(() => (harness!.fs.snapshot()['notes/a.md'] ?? '').includes('同步的一行'))
    await waitFor(() =>
      [...document.querySelectorAll<HTMLElement>('.skein-editor-status')].every(
        (element) => element.textContent === '已保存',
      ),
    )
    const tabs = [...document.querySelectorAll<HTMLElement>('.skein-desk-tab')]
    expect(tabs).toHaveLength(2)
    tabs[1]!.querySelector<HTMLElement>('.skein-desk-tab-close')!.click()
    await waitFor(() => document.querySelectorAll('.skein-desk-tab').length === 1)
    expect(document.querySelectorAll('.skein-desk-tab-title')[0]?.textContent).toBe('A')
    const lastView = EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)
    expect(lastView?.state.doc.toString()).toContain('同步的一行')
  })
})

describe('通用视图注册', () => {
  it('第三方注册视图类型，能在 desk 里成为 tab 并关闭', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    let disposed = 0
    harness.app.ctx.views.register({
      type: 'probe',
      async create({ node }) {
        const element = document.createElement('div')
        element.className = 'probe-view'
        element.textContent = `探针：${node.label ?? ''}`
        return {
          element,
          title: node.label ?? '探针',
          focus() {},
          async flush() {
            return true
          },
          dispose() {
            disposed += 1
            element.remove()
          },
        }
      },
    })
    await harness.app.ctx.commands.run({
      plugin: 'text',
      name: 'open-view',
      args: { type: 'probe', label: '探针视图' },
    })
    await waitFor(() => document.querySelector('.probe-view') !== null)
    expect(document.querySelector('.skein-desk-tab-title')?.textContent).toBe('探针视图')
    expect(document.querySelector('.probe-view')?.textContent).toContain('探针视图')

    document.querySelector<HTMLElement>('.skein-desk-tab-close')!.click()
    await waitFor(() => document.querySelector('.probe-view') === null)
    expect(disposed).toBe(1)
  })
})

describe('desk 内 split 容器', () => {
  it('split-pane 拆成两个 pane；第二篇落进第二个 pane', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n',
      'notes/b.md': '# B\n',
    })
    await open(0)
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'split-pane' })
    await waitFor(() => document.querySelectorAll('.skein-pane').length === 2)
    await waitFor(() => document.querySelectorAll('.skein-split').length === 1)
    const panes = [...document.querySelectorAll<HTMLElement>('.skein-pane')]
    expect(panes[0]?.querySelector('.skein-desk-tab-title')?.textContent).toBe('A')
    expect(panes[1]?.querySelector('.skein-desk-tab')).toBeNull()
    expect(document.querySelectorAll('.skein-editor').length).toBe(1)

    await open(1)
    await waitFor(() => document.querySelectorAll('.skein-desk-tab').length === 2)
    const after = [...document.querySelectorAll<HTMLElement>('.skein-pane')]
    expect(after[0]?.querySelector('.skein-desk-tab-title')?.textContent).toBe('A')
    expect(after[1]?.querySelector('.skein-desk-tab-title')?.textContent).toBe('B')
    expect(document.querySelectorAll('.skein-editor').length).toBe(2)
  })
})

describe('screen role renderer', () => {
  it('desk 元素跨 apply 复用，不重建 CodeMirror', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    await open()
    await waitFor(() => document.querySelector('.skein-screen .skein-desk') !== null)
    const desk = document.querySelector<HTMLElement>('.skein-desk')!
    const cm = document.querySelector<HTMLElement>('.cm-editor')!
    await harness.app.ctx.workspace.apply({
      op: 'setPlacement',
      id: 'desk-main',
      box: { x: 900, y: 80, w: 600, h: 640 },
    })
    await waitFor(() => document.querySelector<HTMLElement>('.skein-desk')?.style.left === '900px')
    expect(document.querySelector('.skein-desk')).toBe(desk)
    expect(document.querySelector('.cm-editor')).toBe(cm)
    expect(document.querySelector('.skein-screen')).not.toBeNull()
  })
})

describe('screen 边缘停靠', () => {
  it('text.dock 把 editor 停到左侧；原空 desk 被收走', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n',
      'notes/b.md': '# B\n',
    })
    await open(0)
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'dock', args: { edge: 'left' } })
    await waitFor(() => document.querySelector('.skein-desk[data-dock="left"]') !== null)
    const dock = document.querySelector<HTMLElement>('.skein-desk[data-dock="left"]')!
    expect(dock.hidden).toBe(false)
    expect(dock.querySelectorAll('.skein-desk-tab')).toHaveLength(1)
    expect(document.querySelectorAll('.skein-desk')).toHaveLength(1)
    expect(document.querySelectorAll('.skein-editor:not([hidden])')).toHaveLength(1)

    const doc = harness.app.ctx.workspace.doc()
    const desk = Object.values(doc.nodes).find((node) => node.type === 'desk')!
    expect(desk.state?.panel).toMatchObject({ dock: { edge: 'left' } })

    // 停靠后打开第二篇：继续落到同一个停靠面板的 tab 里。
    await open(1)
    await waitFor(
      () => document.querySelectorAll('.skein-desk[data-dock="left"] .skein-desk-tab').length === 2,
    )
    expect(document.querySelectorAll('.skein-desk')).toHaveLength(1)
    expect(document.querySelectorAll('.skein-editor:not([hidden])')).toHaveLength(1)
  })

  it('停靠的 editor 仍可分离成浮窗', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    await open()
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'dock', args: { edge: 'bottom' } })
    await waitFor(() => document.querySelector('.skein-desk[data-dock="bottom"]') !== null)
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'detach' })
    await waitFor(() => document.querySelector('.skein-float .cm-content') !== null)
    expect(document.querySelectorAll('.skein-desk[data-dock="bottom"]')).toHaveLength(1)
    expect(document.querySelector<HTMLElement>('.skein-desk[data-dock="bottom"]')!.hidden).toBe(true)

    // 收回时回到原来的停靠面板。
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'detach' })
    await waitFor(() => document.querySelector<HTMLElement>('.skein-desk[data-dock="bottom"]')?.hidden === false)
    expect(document.querySelector('.skein-float')).toBeNull()
  })

  it('侧边停靠让出底部停靠的高度，两种停靠不再相互覆盖', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n', 'notes/b.md': '# B\n' })
    const host = harness.app.ctx.screen.host()!
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
    await open(0)
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'dock', args: { edge: 'left' } })
    await waitFor(() => document.querySelector('.skein-desk[data-dock="left"]') !== null)
    // 从停靠面板拆出一个新 desk，再把新 desk 停到底部。
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'split' })
    await waitFor(() => document.querySelectorAll('.skein-desk').length === 2)
    await open(1)
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'dock', args: { edge: 'bottom' } })
    await waitFor(() => document.querySelectorAll('.skein-desk[data-dock]').length === 2)
    const left = document.querySelector<HTMLElement>('.skein-desk[data-dock="left"]')!
    const bottom = document.querySelector<HTMLElement>('.skein-desk[data-dock="bottom"]')!
    expect(left.style.height).toBe('440px')
    expect(bottom.style.height).toBe('360px')
    expect(Number.parseFloat(left.style.height) + Number.parseFloat(bottom.style.height)).toBe(800)

    // 停靠槽被搬空后保留为收回目标，但即使在多 desk 时也不显示空提示。
    const leftTab = left.querySelector<HTMLElement>('.skein-desk-tab')
    await harness.app.ctx.commands.run({
      plugin: 'text',
      name: 'close-editor',
      args: { id: leftTab?.dataset.editorId },
    })
    await waitFor(() => left.hidden === true)
    expect(bottom.hidden).toBe(false)
  })
})

describe('编辑器视图操作菜单', () => {
  it('菜单里可以停靠到右侧；菜单点击后关闭', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    await open()
    const more = document.querySelector<HTMLButtonElement>('button[title="视图操作"]')!
    expect(more).not.toBeNull()
    more.click()
    await waitFor(() => document.querySelector('.skein-editor-menu') !== null)
    const items = [...document.querySelectorAll<HTMLButtonElement>('.skein-editor-menu button')]
    expect(items.map((item) => item.textContent)).toContain('停靠到右侧')
    items.find((item) => item.textContent === '停靠到右侧')!.click()
    await waitFor(() => document.querySelector('.skein-desk[data-dock="right"]') !== null)
    expect(document.querySelector('.skein-editor-menu')).toBeNull()
  })

  it('text.duplicate 复制一个视图，共享 note 但不复制内容节点', async () => {
    harness = await bootUi({ 'notes/a.md': '# A\n' })
    await open()
    const before = noteNodes(harness).length
    await harness.app.ctx.commands.run({ plugin: 'text', name: 'duplicate' })
    await waitFor(() => document.querySelectorAll('.skein-desk-tab').length === 2)
    expect(document.querySelectorAll('.skein-desk-tab')).toHaveLength(2)
    expect(noteNodes(harness).length).toBe(before)
  })
})

describe('Live Preview 整块渲染', () => {
  it('代码块 / callout 在光标外整块渲染，点击回到源码', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n\n```js\nconst x = 1\n```\n\n> [!tip] 提示\n> 正文\n',
    })
    await open()
    await waitFor(() => document.querySelectorAll('.cm-lp-block').length >= 2)
    const code = document.querySelector<HTMLElement>('.cm-lp-block[data-block="code"]')
    expect(code?.querySelector('pre code')?.textContent).toContain('const x = 1')
    const quote = document.querySelector<HTMLElement>('.cm-lp-block[data-block="quote"]')
    expect(quote?.querySelector('.skein-md-callout')?.getAttribute('data-title')).toBe('提示')

    code!.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
    )
    await waitFor(
      () => document.querySelector('.cm-lp-block[data-block="code"]') === null,
    )
    expect(view().state.doc.toString()).toContain('const x = 1')

    view().dispatch({ selection: { anchor: view().state.doc.length } })
    await waitFor(
      () => document.querySelector('.cm-lp-block[data-block="code"]') !== null,
    )
  })

  it('行内公式与脚注引用不显示源码', async () => {
    harness = await bootUi({
      'notes/a.md': '# A\n\n公式 $E = mc^2$，脚注[^1]。\n\n[^1]: 定义\n',
    })
    await open()
    await waitFor(() => document.querySelector('.cm-lp-math .katex') !== null)
    expect(document.querySelector('.cm-lp-footnote')?.textContent).toBe('1')
    expect(document.querySelector('.skein-md-footnote-def')?.textContent).toContain('定义')
  })
})
