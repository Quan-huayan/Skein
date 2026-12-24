import type { Context } from 'cordis'
import type { NodeData, NodeId, NodeRecord, Screen, ScreenOverlay, Settings, Storage } from '@skein/protocol'
import { noteData, titleOfPath } from '@skein/plugin-note'
import { hydrateMarkdown, renderMarkdown } from '@skein/plugin-text/markdown'

const PANEL_OWNER = 'export-pdf'
const PANEL_PROTOCOL = 'export-panel'
const PANEL_KIND = 'export-panel'
const PANEL_ID = 'export-panel'

interface PanelNodes {
  get(id: NodeId): NodeRecord | null
  list(owner: string): NodeRecord[]
  spawn(owner: string, data: NodeData, options?: { id?: NodeId }): NodeRecord
  update(id: NodeId, owner: string, data: NodeData): NodeRecord
}

interface PanelStage {
  readonly isMounted: boolean
  setSurfaceHidden(nodeId: NodeId, hidden: boolean): void
  refresh(): void
}

interface PanelProtocols {
  registerOwner(owner: { id: string; resolve(node: NodeRecord): string | null }): () => void
  registerProtocol(owner: string, protocol: unknown): () => void
}

interface PanelRuntime {
  nodes: PanelNodes
  stage: PanelStage
}

const readPanelOpen = (record: NodeRecord | null | undefined): boolean | null => {
  if (!record || record.owner !== PANEL_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as { kind?: unknown; open?: unknown }
  if (data.kind !== PANEL_KIND) return null
  return data.open === true
}

const readPanelNoteId = (record: NodeRecord | null | undefined): string | null => {
  if (readPanelOpen(record) === null) return null
  const data = record!.data as { noteId?: unknown }
  return typeof data.noteId === 'string' && data.noteId ? data.noteId : null
}

const panelData = (open: boolean, noteId?: string | null): NodeData =>
  ({ kind: PANEL_KIND, open, ...(noteId ? { noteId } : {}) }) as NodeData

const STYLE_ID = 'skein-export-pdf-style'
const UI_CSS = `
.skein-export-backdrop { align-items: flex-start !important; padding-top: 70px !important; background: rgba(0, 0, 0, .55) !important; }
.skein-export-panel { width: min(920px, calc(100vw - 32px)); height: min(90vh, 960px); display: flex; flex-direction: column;
  overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-stage-item .skein-export-panel { width: 100%; height: 100%; max-width: none; max-height: none; }
.skein-export-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 13px 16px; border-bottom: 1px solid var(--skein-border); }
.skein-export-head h2 { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -.01em; }
.skein-export-sub { margin: 3px 0 0; color: var(--skein-text-faint); font-size: 11px; }
.skein-export-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.skein-export-actions button { height: 30px; padding: 0 11px; color: var(--skein-text);
  background: var(--skein-bg-alt); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); font: 11.5px/1 var(--skein-font-ui); cursor: pointer; }
.skein-export-actions button:hover { background: var(--skein-bg-hover); }
.skein-export-actions .is-primary { color: #fff; background: var(--skein-accent-fill); border-color: var(--skein-accent-fill); }
.skein-export-actions .is-primary:hover { background: var(--skein-accent-fill-hover); }
.skein-export-actions button:disabled { opacity: .45; cursor: default; }
.skein-export-scroll { flex: 1; min-height: 0; overflow: auto; padding: 24px; background: #777;
  display: flex; justify-content: center; align-items: flex-start; }
.skein-export-preview { width: min(720px, 100%); min-height: 400px; box-sizing: border-box; padding: 46px 52px;
  color: #1d1d1f; background: #fff; box-shadow: 0 8px 40px rgba(0,0,0,.32); font: 15px/1.72 "Iowan Old Style", Palatino, Georgia, "Songti SC", "Noto Serif CJK SC", serif; }
.skein-export-preview > :first-child { margin-top: 0; }
.skein-export-preview > :last-child { margin-bottom: 0; }
.skein-export-preview h1, .skein-export-preview h2, .skein-export-preview h3, .skein-export-preview h4 { color: #111;
  line-height: 1.35; margin: 1.4em 0 .5em; }
.skein-export-preview h1 { font-size: 2em; } .skein-export-preview h2 { font-size: 1.5em; }
.skein-export-preview h3 { font-size: 1.22em; } .skein-export-preview h4 { font-size: 1.05em; }
.skein-export-preview p { margin: 0 0 .85em; }
.skein-export-preview ul, .skein-export-preview ol { padding-left: 1.5em; margin: 0 0 .85em; }
.skein-export-preview a { color: #1456a0; }
.skein-export-preview blockquote { margin: 0 0 .85em; padding: .1em 0 .1em .9em; color: #555;
  border-left: 2px solid #d0d0d0; }
.skein-export-preview blockquote p { margin: .2em 0; }
.skein-export-preview code { padding: .1em .3em; color: #1d1d1f; background: #f2f2f2; border: 1px solid #e2e2e2;
  border-radius: 3px; font: .86em/1.4 "SFMono-Regular", Consolas, Liberation Mono, monospace; }
.skein-export-preview pre { margin: 0 0 .85em; padding: 11px 13px; overflow: auto; background: #f7f7f7;
  border: 1px solid #e2e2e2; border-radius: 5px; line-height: 1.55; }
.skein-export-preview pre code { padding: 0; background: none; border: 0; font-size: .84em; }
.skein-export-preview .skein-md-code { margin: 0 0 .85em; background: #f7f7f7; border: 1px solid #e2e2e2;
  border-radius: 5px; overflow: hidden; }
.skein-export-preview .skein-md-code-head { display: flex; justify-content: space-between; padding: 4px 9px;
  border-bottom: 1px solid #e2e2e2; color: #777; font: 10px/1.5 "SFMono-Regular", Consolas, monospace;
  text-transform: uppercase; letter-spacing: .06em; }
.skein-export-preview .skein-md-copy { display: none; }
.skein-export-preview .skein-md-code pre { margin: 0; border: 0; border-radius: 0; }
.skein-export-preview .skein-md-code pre code { font-size: .84em; }
.skein-export-preview table { width: 100%; border-collapse: collapse; margin: 0 0 .85em; font-size: .9em; }
.skein-export-preview th, .skein-export-preview td { padding: 5px 8px; border: 1px solid #d8d8d8; text-align: left;
  vertical-align: top; }
.skein-export-preview th { background: #f3f3f3; font-weight: 600; }
.skein-export-preview img { display: block; max-width: 100%; height: auto; margin: 10px 0; border-radius: 5px; }
.skein-export-preview hr { margin: 1.4em 0; border: 0; border-top: 1px solid #ddd; }
.skein-export-preview .skein-md-callout { margin: 0 0 .85em; padding: 8px 11px; background: #f4f7fb;
  border: 1px solid #c9d8eb; border-left: 3px solid #4a78b8; border-radius: 5px; }
.skein-export-preview .skein-md-callout-head { color: #345f93; font-weight: 600; font-size: 12px; }
.skein-export-preview .skein-md-callout-body > :last-child { margin-bottom: 0; }
.skein-export-preview .skein-md-task { margin-right: 6px; }
.skein-export-preview .skein-md-footnote-def { display: flex; gap: 8px; margin: 0 0 .5em; color: #555; font-size: .9em; }
.skein-export-preview .skein-md-embed-note { margin: 0 0 .85em; padding: .2em 0 .2em .9em; border-left: 2px solid #d0d0d0; }
.skein-export-preview .skein-md-embed-title { color: #666; font-size: .85em; margin-bottom: .2em; }
.skein-export-preview .skein-md-embed-block { margin: 0 0 .85em; padding: .2em 0 .2em .9em; border-left: 2px solid #d0d0d0; }
.skein-export-preview .skein-md-embed-block.is-missing { border-left-color: #c33; color: #c33; }
.skein-export-preview .skein-md-mermaid { margin: 0 0 .85em; padding: 10px; background: #fafafa; border: 1px solid #e2e2e2; }
.skein-export-preview .hljs-comment, .skein-export-preview .hljs-quote { color: #8a8a8a; font-style: italic; }
.skein-export-preview .hljs-keyword, .skein-export-preview .hljs-selector-tag, .skein-export-preview .hljs-literal,
.skein-export-preview .hljs-doctag, .skein-export-preview .hljs-section { color: #7a3e9d; }
.skein-export-preview .hljs-string, .skein-export-preview .hljs-regexp, .skein-export-preview .hljs-symbol,
.skein-export-preview .hljs-bullet, .skein-export-preview .hljs-addition { color: #1c7a4a; }
.skein-export-preview .hljs-number, .skein-export-preview .hljs-params { color: #a35b00; }
.skein-export-preview .hljs-title, .skein-export-preview .hljs-built_in, .skein-export-preview .hljs-type,
.skein-export-preview .hljs-attr, .skein-export-preview .hljs-attribute, .skein-export-preview .hljs-variable { color: #1b5fa8; }
.skein-export-preview .hljs-tag, .skein-export-preview .hljs-name, .skein-export-preview .hljs-meta { color: #a33a3a; }
.skein-export-preview .skein-md-math { font-family: "Times New Roman", serif; }
@media (max-width: 620px) {
  .skein-export-panel { width: calc(100vw - 12px); height: calc(100dvh - 16px); }
  .skein-export-scroll { padding: 12px; }
  .skein-export-preview { padding: 24px 18px; }
  .skein-export-head { padding: 10px; }
}
`

let styleInjected = false
function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = UI_CSS
  document.head.append(style)
}

const PAPER_KEY = 'export.paper'
type Paper = 'A4' | 'Letter'

const PRINT_CSS = (paper: string): string => `
@page { size: ${paper} portrait; margin: 18mm 16mm; }
html, body { height: auto !important; overflow: visible !important; background: #fff !important; color: #111 !important; }
body { margin: 0; }
.skein-export-print { max-width: none; color: #111; font: 10.5pt/1.65 "Iowan Old Style", Palatino, Georgia, "Songti SC", "Noto Serif CJK SC", serif; }
.skein-export-print > :first-child { margin-top: 0; }
.skein-export-print h1 { font-size: 20pt; margin: 0 0 .6em; } .skein-export-print h2 { font-size: 15pt; margin: 1.2em 0 .45em; }
.skein-export-print h3 { font-size: 12.5pt; margin: 1.1em 0 .35em; } .skein-export-print h4 { font-size: 11pt; }
.skein-export-print h1, .skein-export-print h2, .skein-export-print h3 { page-break-after: avoid; break-after: avoid; }
.skein-export-print p { margin: 0 0 .75em; orphans: 2; widows: 2; }
.skein-export-print ul, .skein-export-print ol { padding-left: 1.5em; margin: 0 0 .75em; }
.skein-export-print a { color: #111; text-decoration: underline; }
.skein-export-print blockquote { margin: 0 0 .75em; padding: .1em 0 .1em .9em; color: #444; border-left: 2px solid #bbb; page-break-inside: avoid; }
.skein-export-print blockquote p { margin: .2em 0; }
.skein-export-print code { padding: .08em .3em; color: #111; background: #f2f2f2; border: 1px solid #ddd;
  border-radius: 2px; font: 9pt/1.45 "SFMono-Regular", Consolas, Liberation Mono, monospace; }
.skein-export-print pre { margin: 0 0 .8em; padding: 9px 11px; background: #f7f7f7; border: 1px solid #ddd;
  border-radius: 4px; line-height: 1.5; page-break-inside: avoid; white-space: pre-wrap; word-break: break-word; }
.skein-export-print pre code { padding: 0; border: 0; background: none; font-size: 8.6pt; white-space: pre-wrap; }
.skein-export-print .skein-md-code { margin: 0 0 .8em; background: #f7f7f7; border: 1px solid #ddd; border-radius: 4px;
  page-break-inside: avoid; overflow: hidden; }
.skein-export-print .skein-md-code-head { display: flex; justify-content: space-between; padding: 3px 9px;
  border-bottom: 1px solid #ddd; color: #666; font: 8pt/1.5 "SFMono-Regular", Consolas, monospace;
  text-transform: uppercase; letter-spacing: .06em; }
.skein-export-print .skein-md-copy { display: none; }
.skein-export-print .skein-md-code pre { margin: 0; border: 0; border-radius: 0; page-break-inside: auto; }
.skein-export-print .skein-md-code pre code { font-size: 8.6pt; }
.skein-export-print table { width: 100%; border-collapse: collapse; margin: 0 0 .8em; font-size: 8.8pt;
  page-break-inside: avoid; }
.skein-export-print th, .skein-export-print td { padding: 4px 6px; border: 1px solid #ccc; text-align: left; vertical-align: top; }
.skein-export-print th { background: #f2f2f2; font-weight: 600; }
.skein-export-print img { display: block; max-width: 100%; height: auto; margin: 8px 0; border-radius: 3px;
  page-break-inside: avoid; }
.skein-export-print hr { margin: 1.2em 0; border: 0; border-top: 1px solid #ccc; }
.skein-export-print .skein-md-callout { margin: 0 0 .8em; padding: 7px 10px; background: #f4f7fb;
  border: 1px solid #c9d8eb; border-left: 3px solid #4a78b8; border-radius: 4px; page-break-inside: avoid; }
.skein-export-print .skein-md-callout-head { color: #345f93; font-weight: 600; font-size: 9pt; }
.skein-export-print .skein-md-callout-body > :last-child { margin-bottom: 0; }
.skein-export-print .skein-md-task { margin-right: 5px; }
.skein-export-print .skein-md-footnote-def { display: flex; gap: 7px; margin: 0 0 .4em; color: #555; font-size: 8.8pt; }
.skein-export-print .skein-md-embed-note { margin: 0 0 .8em; padding: .2em 0 .2em .9em; border-left: 2px solid #bbb; page-break-inside: avoid; }
.skein-export-print .skein-md-embed-title { color: #666; font-size: 9pt; margin-bottom: .2em; }
.skein-export-print .skein-md-embed-block { margin: 0 0 .8em; padding: .2em 0 .2em .9em; border-left: 2px solid #bbb; page-break-inside: avoid; }
.skein-export-print .skein-md-embed-block.is-missing { border-left-color: #c33; color: #c33; }
.skein-export-print .skein-md-mermaid { margin: 0 0 .8em; padding: 8px; border: 1px solid #ddd; page-break-inside: avoid; }
.skein-export-print .hljs-comment, .skein-export-print .hljs-quote { color: #7a7a7a; font-style: italic; }
.skein-export-print .hljs-keyword, .skein-export-print .hljs-selector-tag, .skein-export-print .hljs-literal,
.skein-export-print .hljs-doctag, .skein-export-print .hljs-section { color: #7a3e9d; }
.skein-export-print .hljs-string, .skein-export-print .hljs-regexp, .skein-export-print .hljs-symbol,
.skein-export-print .hljs-bullet, .skein-export-print .hljs-addition { color: #1c7a4a; }
.skein-export-print .hljs-number, .skein-export-print .hljs-params { color: #a35b00; }
.skein-export-print .hljs-title, .skein-export-print .hljs-built_in, .skein-export-print .hljs-type,
.skein-export-print .hljs-attr, .skein-export-print .hljs-attribute, .skein-export-print .hljs-variable { color: #1b5fa8; }
.skein-export-print .hljs-tag, .skein-export-print .hljs-name, .skein-export-print .hljs-meta { color: #a33a3a; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  bmp: 'image/bmp',
  pdf: 'application/pdf',
}

const mimeOf = (path: string): string => {
  const ext = path.split('.').at(-1)?.toLowerCase() ?? ''
  return MIME[ext] ?? 'application/octet-stream'
}

const base64Of = (bytes: Uint8Array): string => {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

function styleSheetsForPrint(): string {
  const parts: string[] = []
  for (const element of document.querySelectorAll<HTMLStyleElement | HTMLLinkElement>('style, link[rel="stylesheet"]')) {
    if (element instanceof HTMLStyleElement) {
      parts.push(`<style>${element.textContent ?? ''}</style>`)
    } else if (element instanceof HTMLLinkElement && element.href) {
      parts.push(`<link rel="stylesheet" href="${element.href.replaceAll('"', '&quot;')}" />`)
    }
  }
  return parts.join('\n')
}

/** 构建一个独立的、可打印的文档；图片已内联，样式与本应用一致。 */
export function buildPrintableHtml(
  title: string,
  bodyHtml: string,
  paper: string,
): string {
  const safeTitle = title.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] ?? char)
  return `<!doctype html>
<html lang="zh-CN" data-skein-theme="light">
<head>
<meta charset="utf-8" />
<title>${safeTitle}</title>
${styleSheetsForPrint()}
<style>${PRINT_CSS(paper)}</style>
</head>
<body><main class="skein-export-print skein-markdown">${bodyHtml}</main></body>
</html>`
}

interface ActiveEditor {
  activeNoteId(): string | null
}

class PrintExport {
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private surfaceHost: HTMLElement | null = null
  private stage: PanelStage | null = null
  private nodes: PanelNodes | null = null
  private panelNodeId: NodeId | null = null
  private openState = false
  private opening = false
  private renderToken = 0
  private paper: Paper = 'A4'
  private source = ''
  private noteId: string | null = null
  private title = ''
  private path = ''
  private preview: HTMLElement | null = null
  private printButton: HTMLButtonElement | null = null
  private printing = false

  private editor: ActiveEditor | undefined

  constructor(
    private readonly ctx: Context,
    private readonly storage: Storage,
    private readonly screen: Screen,
    private readonly settings: Settings,
  ) {}

  setEditor(editor: ActiveEditor | undefined): void {
    this.editor = editor
  }

  private fallbackNoteId(): string | null {
    const notes = this.ctx.noteNodes.list()
    return notes.length === 1 ? notes[0]!.id : null
  }

  close(): void {
    const overlay = this.overlay
    if (overlay) {
      overlay.close()
      return
    }
    if (!this.stage) return
    const id = this.panelNodeId
    this.openState = false
    if (!id) return
    this.stage.setSurfaceHidden(id, true)
    const nodes = this.nodes
    const record = nodes?.get(id)
    if (nodes && record && readPanelOpen(record) !== false) {
      nodes.update(id, PANEL_OWNER, panelData(false, readPanelNoteId(record)))
    }
  }

  private usesSurface(): boolean {
    return this.stage?.isMounted === true && this.nodes !== null
  }

  private findPanelNode(): NodeRecord | null {
    const nodes = this.nodes
    if (!nodes) return null
    for (const record of nodes.list(PANEL_OWNER)) {
      if (readPanelOpen(record) !== null) return record
    }
    return null
  }

  private ensurePanelNode(open: boolean, noteId?: string | null): NodeRecord | null {
    const nodes = this.nodes
    if (!nodes) return null
    let record = this.panelNodeId ? nodes.get(this.panelNodeId) : null
    if (!record || readPanelOpen(record) === null) record = this.findPanelNode()
    const wantedNote = noteId ?? readPanelNoteId(record)
    if (!record) {
      const id = nodes.get(PANEL_ID) ? undefined : PANEL_ID
      record = nodes.spawn(PANEL_OWNER, panelData(open, wantedNote), id ? { id } : undefined)
    } else if (readPanelOpen(record) !== open || wantedNote !== readPanelNoteId(record)) {
      record = nodes.update(record.id, PANEL_OWNER, panelData(open, wantedNote))
    }
    this.panelNodeId = record.id
    return record
  }

  private async loadPaper(): Promise<Paper> {
    const stored = await this.settings.get<string>(PAPER_KEY).catch(() => undefined)
    return stored === 'Letter' ? 'Letter' : 'A4'
  }

  private ensurePanelElement(noteTitle: string): HTMLElement {
    injectStyle()
    if (!this.panel) {
      this.panel = document.createElement('section')
      this.panel.className = 'skein-export-panel'
      this.panel.setAttribute('role', 'dialog')
    }
    this.panel.setAttribute('aria-label', `导出 PDF：${noteTitle}`)
    return this.panel
  }

  private fillPanel(noteTitle: string, path: string): void {
    const panel = this.ensurePanelElement(noteTitle)
    panel.replaceChildren()
    const head = document.createElement('header')
    head.className = 'skein-export-head'
    const heading = document.createElement('div')
    const title = document.createElement('h2')
    title.textContent = `导出 PDF · ${noteTitle}`
    const sub = document.createElement('p')
    sub.className = 'skein-export-sub'
    sub.textContent = `${this.paper} · ${path} · 通过系统打印对话框保存为 PDF`
    heading.append(title, sub)
    const actions = document.createElement('div')
    actions.className = 'skein-export-actions'
    const print = document.createElement('button')
    print.type = 'button'
    print.className = 'is-primary'
    print.textContent = '打印 / 保存为 PDF'
    print.disabled = true
    this.printButton = print
    print.addEventListener('click', () => {
      if (!this.printing) void this.print()
    })
    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = '关闭'
    close.addEventListener('click', () => this.close())
    actions.append(print, close)
    head.append(heading, actions)
    const scroll = document.createElement('div')
    scroll.className = 'skein-export-scroll'
    const preview = document.createElement('article')
    preview.className = 'skein-export-preview'
    this.preview = preview
    scroll.append(preview)
    panel.append(head, scroll)
  }

  private async renderPreview(
    preview: HTMLElement,
    source: string,
    button: HTMLButtonElement | null,
    token: number,
  ): Promise<void> {
    try {
      preview.innerHTML = renderMarkdown(source)
      await this.hydratePreview(preview)
      if (token === this.renderToken && button) button.disabled = false
    } catch (error) {
      if (token === this.renderToken) {
        this.screen.toast(error instanceof Error ? error.message : '渲染 PDF 预览失败')
      }
    }
  }

  private applyNote(
    noteId: string,
    noteTitle: string,
    path: string,
    source: string,
    paper: Paper,
    target: 'surface' | 'overlay',
  ): void {
    this.source = source
    this.noteId = noteId
    this.title = noteTitle
    this.path = path
    this.paper = paper
    const panel = this.ensurePanelElement(noteTitle)
    if (target === 'surface') {
      if (this.surfaceHost && panel.parentElement !== this.surfaceHost) this.surfaceHost.replaceChildren(panel)
    } else if (this.overlay && panel.parentElement !== this.overlay.element) {
      this.overlay.element.append(panel)
    }
    this.fillPanel(noteTitle, path)
    const token = ++this.renderToken
    if (this.preview) void this.renderPreview(this.preview, source, this.printButton, token)
  }

  async open(noteId?: string): Promise<void> {
    const id = noteId ?? this.editor?.activeNoteId() ?? this.fallbackNoteId()
    if (!id) {
      this.screen.toast('先打开一篇笔记，或从命令参数传 note id')
      return
    }
    const record = this.ctx.noteNodes.get(id)
    const data = record ? noteData(record) : null
    if (!record || !data) {
      this.screen.toast('笔记不存在或文件缺失')
      return
    }
    const file = await this.ctx.noteNodes.read(id)
    if (!file) {
      this.screen.toast('笔记文件缺失')
      return
    }
    const content = await this.ctx.noteNodes.cardContent(id).catch(() => null)
    const noteTitle = content?.title || titleOfPath(data.path)
    const paper = await this.loadPaper()
    if (this.usesSurface()) {
      const record = this.ensurePanelNode(true, id)
      if (!record) return
      this.openState = true
      this.stage?.setSurfaceHidden(record.id, false)
      this.opening = true
      this.stage?.refresh()
      this.opening = false
      this.applyNote(id, noteTitle, data.path, file.source, paper, 'surface')
      this.printButton?.focus()
      return
    }
    if (this.overlay) this.overlay.close()
    injectStyle()
    this.source = file.source
    this.noteId = id
    this.title = noteTitle
    this.path = data.path
    this.paper = paper

    const overlay = this.screen.overlay({
      label: '导出 PDF',
      className: 'skein-export-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay === overlay) {
          this.overlay = null
          this.preview = null
          this.printButton = null
          this.panel = null
        }
      },
    })
    this.overlay = overlay
    this.applyNote(id, noteTitle, data.path, file.source, paper, 'overlay')
  }

  private async restoreFromNode(node: NodeRecord): Promise<void> {
    const id = readPanelNoteId(node)
    if (!id) return
    const record = this.ctx.noteNodes.get(id)
    const data = record ? noteData(record) : null
    if (!record || !data) return
    const file = await this.ctx.noteNodes.read(id)
    if (!file) return
    const content = await this.ctx.noteNodes.cardContent(id).catch(() => null)
    const noteTitle = content?.title || titleOfPath(data.path)
    const paper = await this.loadPaper()
    if (!this.surfaceHost) return
    this.applyNote(id, noteTitle, data.path, file.source, paper, 'surface')
  }

  /** 舞台把导出预览挂进 surface 容器；节点关闭时仍可按节点里的 noteId 恢复内容。 */
  attachPanel(host: HTMLElement, node: NodeRecord): void {
    injectStyle()
    this.surfaceHost = host
    this.panelNodeId = node.id
    this.openState = readPanelOpen(node) === true
    const panel = this.ensurePanelElement(this.title || '')
    if (panel.parentElement !== host) host.replaceChildren(panel)
    this.stage?.setSurfaceHidden(node.id, !this.openState)
    if (!this.opening) void this.restoreFromNode(node)
  }

  detachPanel(host: HTMLElement): void {
    if (this.panel?.parentElement !== host) return
    this.panel.remove()
    this.panel = null
    this.surfaceHost = null
    this.preview = null
    this.printButton = null
  }

  focusPanel(): void {
    this.printButton?.focus()
  }

  setSurfaceRuntime(runtime: PanelRuntime | undefined): void {
    this.stage = runtime?.stage ?? null
    this.nodes = runtime?.nodes ?? null
    if (!this.nodes) return
    const existing = this.findPanelNode()
    if (!existing) return
    this.panelNodeId = existing.id
    this.openState = readPanelOpen(existing) === true
    this.stage?.setSurfaceHidden(existing.id, !this.openState)
  }

  teardown(): void {
    this.renderToken += 1
    const overlay = this.overlay
    if (overlay) overlay.close()
  }

  private async hydratePreview(root: HTMLElement): Promise<void> {
    await hydrateMarkdown(root, {
      assetUrl: async (src) => {
        const file = await this.storage.read(src).catch(() => null)
        if (!file) return null
        return `data:${mimeOf(src)};base64,${base64Of(file.bytes)}`
      },
      embed: (target, depth) => this.ctx.noteNodes.embedHtml(target, depth),
    })
  }

  private async print(): Promise<void> {
    const root = this.overlay?.element ?? this.surfaceHost ?? this.panel
    if (!this.preview || !root) return
    this.printing = true
    if (this.printButton) this.printButton.disabled = true
    try {
      // 同一个 preview 已做过 hydration；再快照一份，避免打印期间主题变化。
      const html = this.preview.innerHTML
      const doc = buildPrintableHtml(this.title, html, this.paper)
      const frame = document.createElement('iframe')
      frame.setAttribute('aria-hidden', 'true')
      frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;'
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('打印页加载超时')), 8000)
        frame.addEventListener(
          'load',
          () => {
            clearTimeout(timeout)
            resolve()
          },
          { once: true },
        )
        frame.srcdoc = doc
        root.append(frame)
      })
      const win = frame.contentWindow
      if (!win || typeof win.print !== 'function') {
        throw new Error('当前 WebView 不支持打印')
      }
      win.focus()
      win.print()
      // 某些 WebView 在 print 返回后才真正开始出纸；保留 iframe 一段时间。
      setTimeout(() => frame.remove(), 30_000)
      this.screen.toast('已打开系统打印对话框，请选择“另存为 PDF”')
    } catch (error) {
      this.screen.toast(error instanceof Error ? error.message : '导出 PDF 失败')
      root.querySelectorAll('iframe[aria-hidden="true"]').forEach((frame) => frame.remove())
    } finally {
      this.printing = false
      if (this.printButton) this.printButton.disabled = false
    }
  }
}

const exportSurfaceRole = (printer: PrintExport) => ({
  surface: {
    order: 72,
    placement: { kind: 'box', x: 260, y: 64, w: 920, h: 760 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 360,
      minH: 320,
    },
    dragHandle: '.skein-export-head',
    applies: (node: NodeRecord) => readPanelOpen(node) !== null,
  },
  a11y: () => ({ label: '导出 PDF' }),
  mount: (node: NodeRecord, context: { element: HTMLElement }) => {
    printer.attachPanel(context.element, node)
    return {
      focus: () => printer.focusPanel(),
      destroy: () => printer.detachPanel(context.element),
    }
  },
})

export const name = 'export-pdf-v2'
export const inject = ['noteNodes', 'storage', 'screen', 'commands', 'settings']

export function apply(ctx: Context): void {
  const printer = new PrintExport(ctx, ctx.storage, ctx.screen, ctx.settings)
  ctx.inject(['nodes', 'protocols', 'stage'], (sub) => {
    const nodes = (sub as unknown as { nodes: PanelNodes }).nodes
    const protocols = (sub as unknown as { protocols: PanelProtocols }).protocols
    const stage = (sub as unknown as { stage: PanelStage }).stage
    printer.setSurfaceRuntime({ nodes, stage })
    sub.effect(() =>
      protocols.registerOwner({
        id: PANEL_OWNER,
        resolve: (node) => (readPanelOpen(node) !== null ? PANEL_PROTOCOL : null),
      }),
    )
    sub.effect(() =>
      protocols.registerProtocol(PANEL_OWNER, {
        id: PANEL_PROTOCOL,
        label: '导出 PDF',
        roles: { surface: exportSurfaceRole(printer) },
      }),
    )
    sub.effect(() => () => printer.setSurfaceRuntime(undefined))
  })
  ctx.inject(['editor'], (sub) => {
    const editor = (sub as unknown as { editor?: ActiveEditor }).editor
    printer.setEditor(editor)
    sub.effect(() => () => printer.setEditor(undefined))
  })
  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'export-pdf', name: 'pdf' },
      async (args) => {
        const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
        await printer.open(typeof record.id === 'string' ? record.id : undefined)
      },
      {
        label: '导出 PDF',
        icon: '⇩',
        placement: 'topbar',
        order: 85,
        description: '把当前笔记渲染成打印页并保存为 PDF',
      },
    ),
  )
  ctx.effect(() =>
    ctx.settings.section({
      id: 'export',
      title: '导出',
      order: 40,
      items: [
        {
          key: PAPER_KEY,
          label: 'PDF 纸张',
          description: 'A4 或 Letter；页面尺寸只影响打印样式，不改笔记',
          kind: 'select',
          default: 'A4',
          options: [
            { value: 'A4', label: 'A4' },
            { value: 'Letter', label: 'Letter' },
          ],
        },
      ],
    }),
  )
  ctx.effect(() => () => {
    printer.teardown()
    // 浮层由 screen 管理；这里只避免在销毁时留下打印 iframe。
    if (typeof document === 'undefined') return
    document.querySelectorAll<HTMLIFrameElement>('iframe[aria-hidden="true"][srcdoc]').forEach((frame) => {
      if (frame.srcdoc.includes('skein-export-print')) frame.remove()
    })
  })
}

export default { name, inject, apply }
