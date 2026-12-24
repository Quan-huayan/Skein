import type { Context } from 'cordis'
import type { Commands, NodeRecord, Screen, ScreenOverlay } from '@skein/protocol'
import type { PdfDocument, PdfService } from './service.js'
import { PanelNode, type PanelRuntime } from './panel.js'

export { PanelNode, readPanelOpen } from './panel.js'
export type { PanelNodeConfig, PanelNodes, PanelProtocols, PanelRuntime, PanelStage } from './panel.js'

const STYLE_ID = 'skein-pdf-style'
const CSS = `
.skein-pdf-viewer-backdrop { padding: 0 !important; background: rgba(0, 0, 0, .5) !important; }
.skein-pdf-viewer-panel { width: min(1120px, 96vw); height: min(92vh, 980px); display: flex; flex-direction: column;
  overflow: hidden; background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-l); box-shadow: var(--skein-shadow-3); }
.skein-stage-item .skein-pdf-viewer-panel { width: 100%; height: 100%; max-width: none; max-height: none; }
.skein-pdf-viewer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 11px 14px; border-bottom: 1px solid var(--skein-border); background: var(--skein-bg-secondary); }
.skein-pdf-viewer-title { min-width: 0; }
.skein-pdf-viewer-title h2 { margin: 0; font-size: 14px; font-weight: 650; letter-spacing: -.01em;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-pdf-viewer-meta { margin-top: 2px; color: var(--skein-text-faint); font-size: 10.5px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-pdf-viewer-actions { display: flex; align-items: center; gap: 5px; flex: none; }
.skein-pdf-viewer-actions button { height: 28px; padding: 0 9px; color: var(--skein-text-muted);
  background: transparent; border: 1px solid transparent; border-radius: var(--skein-radius-s);
  font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-pdf-viewer-actions button:hover { color: var(--skein-text); background: var(--skein-bg-hover);
  border-color: var(--skein-border); }
.skein-pdf-frame { flex: 1; width: 100%; border: 0; background: var(--skein-bg-alt); }
.skein-pdf-viewer-note { padding: 8px 16px; border-top: 1px solid var(--skein-border); color: var(--skein-text-faint);
  font-size: 10.5px; }

.skein-pdf-library-backdrop { align-items: flex-start !important; padding-top: 7vh !important; }
.skein-pdf-library-panel { width: min(760px, calc(100vw - 32px)); max-height: min(84vh, 760px); display: flex;
  flex-direction: column; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-stage-item .skein-pdf-library-panel { width: 100%; height: 100%; max-width: none; max-height: none; }
.skein-pdf-library-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 18px 20px 12px; }
.skein-pdf-library-title { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.skein-pdf-library-sub { margin: 4px 0 0; color: var(--skein-text-faint); font-size: 11.5px; }
.skein-pdf-library-close { flex: none; width: 28px; height: 28px; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); cursor: pointer; }
.skein-pdf-library-close:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-pdf-tools { display: flex; align-items: center; gap: 8px; padding: 0 20px 12px;
  border-bottom: 1px solid var(--skein-border); }
.skein-pdf-search { flex: 1; height: 34px; padding: 0 10px; color: var(--skein-text);
  background: var(--skein-bg-input); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); font: 12px/1.3 var(--skein-font-ui); }
.skein-pdf-search:focus { outline: none; border-color: var(--skein-accent);
  box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-pdf-import { flex: none; height: 34px; padding: 0 13px; color: #fff; background: var(--skein-accent-fill);
  border: 1px solid var(--skein-accent-fill); border-radius: var(--skein-radius-m);
  font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-pdf-import:hover { background: var(--skein-accent-fill-hover); }
.skein-pdf-library-count { padding: 9px 20px 0; color: var(--skein-text-faint); font-size: 11px; }
.skein-pdf-list { flex: 1; min-height: 120px; overflow-y: auto; padding: 8px 12px 14px;
  display: flex; flex-direction: column; gap: 8px; }
.skein-pdf-empty { padding: 34px 20px; text-align: center; color: var(--skein-text-faint); font-size: 12px;
  line-height: 1.7; }
.skein-pdf-item { padding: 11px 12px; border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m);
  background: var(--skein-bg-alt); }
.skein-pdf-item-top { display: flex; align-items: flex-start; gap: 10px; }
.skein-pdf-item-main { flex: 1; min-width: 0; }
.skein-pdf-item-title { color: var(--skein-text); font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.skein-pdf-item-meta { margin-top: 2px; color: var(--skein-text-faint); font-size: 11px; line-height: 1.5;
  overflow-wrap: anywhere; }
.skein-pdf-item-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.skein-pdf-tag { padding: 1px 6px; color: var(--skein-text-muted); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-radius: 999px; font-size: 10px; }
.skein-pdf-item-actions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
.skein-pdf-item-actions button { height: 27px; padding: 0 9px; color: var(--skein-text-muted);
  background: transparent; border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s);
  font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-pdf-item-actions button:hover { color: var(--skein-text); background: var(--skein-bg-hover);
  border-color: var(--skein-border-strong); }
.skein-pdf-item-actions button.is-danger { color: var(--skein-danger); border-color: var(--skein-danger); }
.skein-pdf-edit { display: flex; flex-direction: column; gap: 7px; }
.skein-pdf-edit label { display: flex; flex-direction: column; gap: 3px; color: var(--skein-text-faint); font-size: 10.5px; }
.skein-pdf-edit input { height: 32px; padding: 0 9px; color: var(--skein-text); background: var(--skein-bg-input);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m);
  font: 12px/1.3 var(--skein-font-ui); }
.skein-pdf-edit input:focus { outline: none; border-color: var(--skein-accent);
  box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-pdf-edit-actions { display: flex; justify-content: flex-end; gap: 6px; }
.skein-pdf-status { min-height: 18px; padding: 0 20px 10px; color: var(--skein-text-faint); font-size: 10.5px; }
@media (max-width: 620px) {
  .skein-pdf-viewer-panel { width: 100vw; height: 100dvh; border-radius: 0; border: 0; }
  .skein-pdf-library-backdrop { padding: 12px 8px !important; }
  .skein-pdf-library-panel { width: calc(100vw - 16px); max-height: calc(100dvh - 24px); }
  .skein-pdf-library-head, .skein-pdf-tools, .skein-pdf-library-count, .skein-pdf-status {
    padding-left: 12px; padding-right: 12px; }
  .skein-pdf-import { padding: 0 9px; }
}
`

let styleInjected = false
function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

const splitList = (value: string): string[] =>
  value
    .split(/[,，;；\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean)

const authorsText = (document: PdfDocument): string =>
  document.authors.length > 0 ? document.authors.join('；') : '未填写作者'

export const pdfPanelKind = (
  record: NodeRecord | null | undefined,
): 'pdf-library-panel' | 'pdf-viewer-panel' | null => {
  if (!record || record.owner !== 'pdf') return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const kind = (record.data as { kind?: unknown }).kind
  return kind === 'pdf-library-panel' || kind === 'pdf-viewer-panel' ? kind : null
}

const pdfPanelId = (record: NodeRecord | null | undefined, kind: string): string | null => {
  if (pdfPanelKind(record) !== kind) return null
  const id = (record!.data as { pdfId?: unknown }).pdfId
  return typeof id === 'string' && id ? id : null
}

/** 阅读器：Blob URL 交给 WebView 的 PDF 插件；不在应用内伪造解析器。 */
export class PdfViewer {
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private surfaceHost: HTMLElement | null = null
  private readonly panelNode = new PanelNode({ owner: 'pdf', kind: 'pdf-viewer-panel', id: 'pdf-viewer-panel' })
  private opening = false
  private url: string | null = null
  private currentId: string | null = null

  constructor(
    private readonly service: PdfService,
    private readonly screen: Screen,
    private readonly commands: Commands,
  ) {}

  async open(id: string): Promise<void> {
    const pdf = this.service.get(id)
    if (!pdf) {
      this.screen.toast('文献不存在')
      return
    }
    const file = await this.service.read(id)
    if (!file) {
      this.screen.toast('PDF 文件缺失')
      return
    }
    if (this.overlay) this.close()
    injectStyle()
    if (this.url) URL.revokeObjectURL(this.url)
    const blob = new Blob(
      [file.bytes.buffer.slice(file.bytes.byteOffset, file.bytes.byteOffset + file.bytes.byteLength) as ArrayBuffer],
      { type: 'application/pdf' },
    )
    const url = URL.createObjectURL(blob)
    this.url = url
    this.currentId = id
    if (this.panelNode.usesSurface) {
      this.opening = true
      const record = this.panelNode.show({ pdfId: id })
      this.opening = false
      if (!record) return
      const panel = this.buildPanel(pdf, id, url)
      this.panel = panel
      if (this.surfaceHost) this.surfaceHost.replaceChildren(panel)
      return
    }
    const overlay = this.screen.overlay({
      label: 'PDF 阅读器',
      className: 'skein-pdf-viewer-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay !== overlay) return
        this.overlay = null
        this.panel = null
        if (this.url) URL.revokeObjectURL(this.url)
        this.url = null
        this.currentId = null
      },
    })
    this.overlay = overlay
    const panel = this.buildPanel(pdf, id, url)
    this.panel = panel
    overlay.element.append(panel)
  }

  private buildPanel(pdf: PdfDocument, id: string, url: string): HTMLElement {
    const panel = document.createElement('section')
    panel.className = 'skein-pdf-viewer-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', `PDF 阅读器：${pdf.title}`)
    const head = document.createElement('header')
    head.className = 'skein-pdf-viewer-head'
    const titleBox = document.createElement('div')
    titleBox.className = 'skein-pdf-viewer-title'
    const title = document.createElement('h2')
    title.textContent = pdf.title
    const meta = document.createElement('div')
    meta.className = 'skein-pdf-viewer-meta'
    meta.textContent = [authorsText(pdf), pdf.year ? String(pdf.year) : '', pdf.doi ?? '']
      .filter(Boolean)
      .join(' · ')
    titleBox.append(title, meta)
    const actions = document.createElement('div')
    actions.className = 'skein-pdf-viewer-actions'
    const external = document.createElement('button')
    external.type = 'button'
    external.textContent = '新窗口'
    external.addEventListener('click', () => {
      window.open(url, '_blank', 'noopener')
    })
    const noteButton = document.createElement('button')
    noteButton.type = 'button'
    noteButton.textContent = '新建笔记'
    noteButton.addEventListener('click', () => {
      void this.service
        .createNote(id)
        .then(async (created) => {
          if (!created) return
          this.close()
          await this.commands.run({ plugin: 'text', name: 'open', args: { id: created.id } })
        })
        .catch((error: unknown) => this.screen.toast(error instanceof Error ? error.message : '新建笔记失败'))
    })
    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = '关闭'
    close.addEventListener('click', () => this.close())
    actions.append(external, noteButton, close)
    head.append(titleBox, actions)

    const frame = document.createElement('iframe')
    frame.className = 'skein-pdf-frame'
    frame.title = `PDF：${pdf.title}`
    frame.src = url
    const note = document.createElement('div')
    note.className = 'skein-pdf-viewer-note'
    note.textContent = `library 文件：${pdf.path}`

    panel.append(head, frame, note)
    return panel
  }

  close(): void {
    const overlay = this.overlay
    if (overlay) {
      overlay.close()
      return
    }
    if (!this.panelNode.usesSurface) return
    this.panelNode.hide()
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = null
    this.currentId = null
  }

  attachPanel(host: HTMLElement, node: NodeRecord): void {
    injectStyle()
    this.surfaceHost = host
    this.panelNode.sync(node)
    const id = pdfPanelId(node, 'pdf-viewer-panel')
    if (!this.opening && this.panelNode.isOpen && id) void this.open(id)
  }

  detachPanel(host: HTMLElement): void {
    if (this.panel?.parentElement !== host) return
    this.panel.remove()
    this.panel = null
    this.surfaceHost = null
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = null
    this.currentId = null
  }

  focusPanel(): void {
    this.panel?.querySelector<HTMLElement>('button')?.focus()
  }

  setSurfaceRuntime(runtime: PanelRuntime | undefined): void {
    this.panelNode.setRuntime(runtime)
  }

  teardown(): void {
    const overlay = this.overlay
    if (overlay) overlay.close()
    this.opening = false
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = null
    this.currentId = null
  }

  current(): string | null {
    return this.currentId
  }
}

/** 文献库面板：搜索、导入、编辑元数据、阅读和生成文献笔记。 */
export class PdfLibrary {
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private surfaceHost: HTMLElement | null = null
  private readonly panelNode = new PanelNode({ owner: 'pdf', kind: 'pdf-library-panel', id: 'pdf-library-panel' })
  private list: HTMLElement | null = null
  private count: HTMLElement | null = null
  private status: HTMLElement | null = null
  private searchInput: HTMLInputElement | null = null
  private query = ''
  private editing: string | null = null
  private confirming: string | null = null
  private confirmTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly ctx: Context,
    private readonly service: PdfService,
    private readonly viewer: PdfViewer,
    private readonly screen: Screen,
    private readonly commands: Commands,
  ) {}

  close(): void {
    const overlay = this.overlay
    if (overlay) {
      overlay.close()
      return
    }
    if (!this.panelNode.usesSurface) return
    this.panelNode.hide()
    this.editing = null
    this.confirming = null
    if (this.confirmTimer) clearTimeout(this.confirmTimer)
    this.confirmTimer = null
  }

  open(): void {
    if (this.panelNode.usesSurface) {
      this.panelNode.show()
      this.searchInput?.focus()
      return
    }
    if (this.panel) {
      this.searchInput?.focus()
      return
    }
    injectStyle()
    const overlay = this.screen.overlay({
      label: '文献库',
      className: 'skein-pdf-library-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay !== overlay) return
        this.overlay = null
        this.panel = null
        this.list = null
        this.count = null
        this.status = null
        this.searchInput = null
        this.editing = null
        this.confirming = null
      },
    })
    this.overlay = overlay
    const panel = this.createPanel()
    overlay.element.append(panel)
    queueMicrotask(() => this.searchInput?.focus())
  }

  private createPanel(): HTMLElement {
    injectStyle()
    const panel = document.createElement('section')
    panel.className = 'skein-pdf-library-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', '文献库')
    this.panel = panel

    const head = document.createElement('header')
    head.className = 'skein-pdf-library-head'
    const heading = document.createElement('div')
    const title = document.createElement('h2')
    title.className = 'skein-pdf-library-title'
    title.textContent = '文献库'
    const sub = document.createElement('p')
    sub.className = 'skein-pdf-library-sub'
    sub.textContent = 'PDF 存在 vault/library；元数据存在 .skein/pdfs.json'
    heading.append(title, sub)
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'skein-pdf-library-close'
    close.textContent = '✕'
    close.setAttribute('aria-label', '关闭文献库')
    close.addEventListener('click', () => this.close())
    head.append(heading, close)

    const tools = document.createElement('div')
    tools.className = 'skein-pdf-tools'
    const search = document.createElement('input')
    search.type = 'search'
    search.className = 'skein-pdf-search'
    search.placeholder = '搜索标题 / 作者 / tag / DOI…'
    search.setAttribute('aria-label', '搜索文献')
    search.value = this.query
    this.searchInput = search
    search.addEventListener('input', () => {
      this.query = search.value
      this.render()
    })
    const importButton = document.createElement('button')
    importButton.type = 'button'
    importButton.className = 'skein-pdf-import'
    importButton.textContent = '导入 PDF'
    const fileInput = document.createElement('input')
    fileInput.type = 'file'
    fileInput.accept = 'application/pdf,.pdf'
    fileInput.multiple = true
    fileInput.hidden = true
    fileInput.addEventListener('change', () => {
      const files = [...(fileInput.files ?? [])]
      fileInput.value = ''
      if (files.length > 0) void this.importFiles(files)
    })
    importButton.addEventListener('click', () => fileInput.click())
    tools.append(search, importButton, fileInput)

    const count = document.createElement('div')
    count.className = 'skein-pdf-library-count'
    this.count = count
    const list = document.createElement('div')
    list.className = 'skein-pdf-list'
    this.list = list
    const status = document.createElement('div')
    status.className = 'skein-pdf-status'
    this.status = status

    panel.append(head, tools, count, list, status)
    this.render()
    return panel
  }

  attachPanel(host: HTMLElement, node: NodeRecord): void {
    injectStyle()
    this.surfaceHost = host
    this.panelNode.sync(node)
    if (this.panel && this.panel.parentElement !== host) this.panel.remove()
    if (!this.panel) this.panel = this.createPanel()
    if (this.panel.parentElement !== host) host.append(this.panel)
    this.render()
  }

  detachPanel(host: HTMLElement): void {
    if (this.panel?.parentElement !== host) return
    this.panel.remove()
    this.panel = null
    this.surfaceHost = null
    this.list = null
    this.count = null
    this.status = null
    this.searchInput = null
  }

  focusPanel(): void {
    this.searchInput?.focus()
  }

  setSurfaceRuntime(runtime: PanelRuntime | undefined): void {
    this.panelNode.setRuntime(runtime)
  }

  teardown(): void {
    const overlay = this.overlay
    if (overlay) overlay.close()
    if (this.confirmTimer) clearTimeout(this.confirmTimer)
    this.confirmTimer = null
  }

  private say(message: string): void {
    if (this.status) this.status.textContent = message
  }

  private render(): void {
    if (!this.list) return
    const documents = this.service.search(this.query)
    const total = this.service.list().length
    if (this.count) {
      this.count.textContent = this.query ? `找到 ${documents.length} / ${total} 篇文献` : `${total} 篇文献`
    }
    this.list.replaceChildren()
    if (documents.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-pdf-empty'
      empty.textContent = this.query
        ? '没有匹配的文献'
        : '还没有文献。导入 PDF 后会自动放进画布，并支持从元数据新建文献笔记。'
      this.list.append(empty)
      return
    }
    for (const pdf of documents) {
      const item = document.createElement('article')
      item.className = 'skein-pdf-item'
      item.dataset.pdfId = pdf.id
      if (this.editing === pdf.id) {
        this.renderEditor(item, pdf)
      } else {
        this.renderItem(item, pdf)
      }
      this.list.append(item)
    }
  }

  private renderItem(item: HTMLElement, pdf: PdfDocument): void {
    const top = document.createElement('div')
    top.className = 'skein-pdf-item-top'
    const main = document.createElement('div')
    main.className = 'skein-pdf-item-main'
    const title = document.createElement('div')
    title.className = 'skein-pdf-item-title'
    title.textContent = pdf.title
    const meta = document.createElement('div')
    meta.className = 'skein-pdf-item-meta'
    meta.textContent = [authorsText(pdf), pdf.year ? String(pdf.year) : '', pdf.doi ?? '', pdf.noteId ? '已建文献笔记' : '']
      .filter(Boolean)
      .join(' · ')
    main.append(title, meta)
    if (pdf.tags.length > 0) {
      const tags = document.createElement('div')
      tags.className = 'skein-pdf-item-tags'
      for (const tag of pdf.tags) {
        const chip = document.createElement('span')
        chip.className = 'skein-pdf-tag'
        chip.textContent = tag
        tags.append(chip)
      }
      main.append(tags)
    }
    top.append(main)
    const actions = document.createElement('div')
    actions.className = 'skein-pdf-item-actions'
    const open = document.createElement('button')
    open.type = 'button'
    open.textContent = '打开'
    open.addEventListener('click', () => {
      this.close()
      void this.viewer.open(pdf.id)
    })
    const note = document.createElement('button')
    note.type = 'button'
    note.textContent = pdf.noteId ? '打开笔记' : '新建笔记'
    note.addEventListener('click', () => {
      void this.service
        .createNote(pdf.id)
        .then(async (created) => {
          if (!created) return
          this.close()
          await this.commands.run({ plugin: 'text', name: 'open', args: { id: created.id } })
        })
        .catch((error: unknown) => this.say(error instanceof Error ? error.message : '新建笔记失败'))
    })
    const edit = document.createElement('button')
    edit.type = 'button'
    edit.textContent = '编辑'
    edit.addEventListener('click', () => {
      this.editing = pdf.id
      this.render()
    })
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = this.confirming === pdf.id ? '确认删除' : '移除'
    remove.classList.toggle('is-danger', this.confirming === pdf.id)
    remove.addEventListener('click', () => {
      if (this.confirming !== pdf.id) {
        this.confirming = pdf.id
        if (this.confirmTimer) clearTimeout(this.confirmTimer)
        this.confirmTimer = setTimeout(() => {
          this.confirming = null
          this.render()
        }, 3000)
        this.render()
        return
      }
      this.confirming = null
      if (this.confirmTimer) clearTimeout(this.confirmTimer)
      void this.service
        .remove(pdf.id)
        .then((removed) => {
          this.say(removed ? '已移除文献和画布卡片' : '文献已不存在')
          this.render()
        })
        .catch((error: unknown) => this.say(error instanceof Error ? error.message : '移除失败'))
    })
    actions.append(open, note, edit, remove)
    top.append(actions)
    item.append(top)
  }

  private renderEditor(item: HTMLElement, pdf: PdfDocument): void {
    const form = document.createElement('form')
    form.className = 'skein-pdf-edit'
    const field = (label: string, value: string, type = 'text'): HTMLInputElement => {
      const wrap = document.createElement('label')
      wrap.textContent = label
      const input = document.createElement('input')
      input.type = type
      input.value = value
      wrap.append(input)
      form.append(wrap)
      return input
    }
    const title = field('标题', pdf.title)
    const authors = field('作者（分号或逗号分隔）', pdf.authors.join('；'))
    const year = field('年份', pdf.year ? String(pdf.year) : '', 'number')
    const doi = field('DOI', pdf.doi ?? '')
    const tags = field('标签（分号或逗号分隔）', pdf.tags.join('；'))
    const actions = document.createElement('div')
    actions.className = 'skein-pdf-edit-actions'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = '取消'
    cancel.addEventListener('click', () => {
      this.editing = null
      this.render()
    })
    const save = document.createElement('button')
    save.type = 'submit'
    save.textContent = '保存'
    actions.append(cancel, save)
    form.append(actions)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const value = year.value.trim() === '' ? null : Number(year.value)
      void this.service
        .update(pdf.id, {
          title: title.value,
          authors: splitList(authors.value),
          year: Number.isFinite(value) ? value : null,
          doi: doi.value.trim() || null,
          tags: splitList(tags.value),
        })
        .then(() => {
          this.editing = null
          this.say('元数据已保存')
          this.render()
        })
        .catch((error: unknown) => this.say(error instanceof Error ? error.message : '保存失败'))
    })
    item.append(form)
  }

  private async importFiles(files: File[]): Promise<void> {
    this.say('正在导入…')
    let imported = 0
    let failed = 0
    for (const file of files) {
      try {
        await this.service.importFile(file)
        imported += 1
      } catch (error) {
        failed += 1
        this.say(error instanceof Error ? error.message : '导入失败')
      }
    }
    this.render()
    if (imported > 0) {
      this.say(
        failed > 0 ? `已导入 ${imported} 篇，${failed} 篇失败` : `已导入 ${imported} 篇 PDF，并放入画布`,
      )
    }
  }
}
