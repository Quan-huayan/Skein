import type { NodeData, NodeRecord, Storage } from '@skein/protocol'
import type { Context } from 'cordis'
import type { PdfHost, PdfService } from '@skein/plugin-pdf/service'
import { PdfServiceImpl } from '@skein/plugin-pdf/service'
import {
  PdfLibrary,
  PdfViewer,
  pdfPanelKind,
  type PanelStage,
} from '@skein/plugin-pdf/ui'
import type { NodeProtocol, NodeProtocolRole } from '@skein/plugin-protocols'
import type {} from '@skein/plugin-note'
import type {} from '@skein/plugin-protocols'

export const PDF_OWNER = 'pdf'
export const PDF_PROTOCOL = 'pdf'
const PDF_LIBRARY_PROTOCOL = 'pdf-library-panel'
const PDF_VIEWER_PROTOCOL = 'pdf-viewer-panel'

export interface PdfNodeData extends Record<string, unknown> {
  kind: 'pdf'
  pdfId: string
}

const pdfNodeData = (record: NodeRecord): PdfNodeData | null => {
  if (record.owner !== PDF_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  return data.kind === 'pdf' && typeof data.pdfId === 'string' && data.pdfId ? { kind: 'pdf', pdfId: data.pdfId } : null
}

const notePathOf = (record: NodeRecord): string | null => {
  if (record.owner !== 'note' || record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  return typeof data.path === 'string' && data.path.trim() ? data.path.trim() : null
}

const STYLE_ID = 'skein-pdf-v2-card-style'
const CSS = `
.skein-pdf-card { width: 100%; height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 5px;
  padding: 11px 12px; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-left: 3px solid var(--skein-danger);
  border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-1); cursor: pointer; }
.skein-pdf-card:hover { border-color: var(--skein-border-strong); border-left-color: var(--skein-danger); box-shadow: var(--skein-shadow-2); }
.skein-pdf-card-badge { display: inline-flex; align-items: center; align-self: flex-start; height: 18px; padding: 0 6px;
  color: #fff; background: var(--skein-danger); border-radius: var(--skein-radius-s); font: 600 9px/1 var(--skein-font-mono); letter-spacing: .06em; }
.skein-pdf-card-title { color: var(--skein-text); font-size: 13px; font-weight: 600; line-height: 1.35;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.skein-pdf-card-meta { color: var(--skein-text-faint); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-pdf-card-missing { justify-content: center; color: var(--skein-danger); border-style: dashed; }
.skein-pdf-shortcut { display: flex; align-items: center; gap: 6px; width: 100%; height: 100%; padding: 0 10px; box-sizing: border-box;
  overflow: hidden; color: var(--skein-text-muted); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); font-size: 11.5px; cursor: pointer; }
.skein-pdf-shortcut span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-pdf-row { display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; padding: 0 4px;
  color: var(--skein-text); background: transparent; border: 0; font: inherit; text-align: left; cursor: pointer; }
.skein-pdf-row-glyph { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px;
  color: var(--skein-danger); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-s); font: 9px/1 var(--skein-font-mono); }
.skein-pdf-row-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 550; }
.skein-pdf-row-kind { flex: none; color: var(--skein-text-faint); font-size: 11px; }
`
let styleInjected = false
const injectStyle = (): void => {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

const renderCard = (service: PdfServiceImpl, node: NodeRecord, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  const id = pdfNodeData(node)?.pdfId
  const pdf = id ? service.get(id) : undefined
  const element = document.createElement('div')
  element.className = 'skein-pdf-card'
  if (!pdf) {
    element.classList.add('skein-pdf-card-missing')
    element.textContent = 'PDF 文献缺失'
  } else {
    const badge = document.createElement('span')
    badge.className = 'skein-pdf-card-badge'
    badge.textContent = 'PDF'
    const title = document.createElement('div')
    title.className = 'skein-pdf-card-title'
    title.textContent = pdf.title
    const meta = document.createElement('div')
    meta.className = 'skein-pdf-card-meta'
    meta.textContent = [
      pdf.authors[0] ?? '',
      pdf.year ? String(pdf.year) : '',
      ...(pdf.tags.length > 0 ? [pdf.tags.slice(0, 2).join(' · ')] : []),
    ].filter(Boolean).join(' · ')
    element.append(badge, title, meta)
  }
  context.element.replaceChildren(element)
}

const renderShortcut = (service: PdfServiceImpl, node: NodeRecord, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  const id = pdfNodeData(node)?.pdfId
  const pdf = id ? service.get(id) : undefined
  const element = document.createElement('div')
  element.className = 'skein-pdf-shortcut'
  const badge = document.createElement('span')
  badge.style.cssText = 'flex:none;display:inline-flex;align-items:center;height:16px;padding:0 5px;color:#fff;background:var(--skein-danger);border-radius:3px;font:600 8px/1 var(--skein-font-mono)'
  badge.textContent = 'PDF'
  const title = document.createElement('span')
  title.textContent = pdf?.title ?? '文献缺失'
  element.append(badge, title)
  context.element.replaceChildren(element)
}

const renderRow = (service: PdfServiceImpl, node: NodeRecord, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  const id = pdfNodeData(node)?.pdfId
  const pdf = id ? service.get(id) : undefined
  const element = document.createElement('div')
  element.className = 'skein-pdf-row'
  const glyph = document.createElement('span')
  glyph.className = 'skein-pdf-row-glyph'
  glyph.textContent = 'PDF'
  const title = document.createElement('span')
  title.className = 'skein-pdf-row-title'
  title.textContent = pdf?.title ?? '文献缺失'
  const kind = document.createElement('span')
  kind.className = 'skein-pdf-row-kind'
  kind.textContent = '文献'
  element.append(glyph, title, kind)
  context.element.replaceChildren(element)
}

const pdfLibrarySurfaceRole = (library: PdfLibrary): NodeProtocolRole => ({
  surface: {
    order: 74,
    placement: { kind: 'box', x: 340, y: 80, w: 760, h: 680 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 360,
      minH: 300,
    },
    dragHandle: '.skein-pdf-library-head',
    applies: (node: NodeRecord) => pdfPanelKind(node) === 'pdf-library-panel',
  },
  a11y: () => ({ label: '文献库' }),
  mount: (node: NodeRecord, context: { element: HTMLElement }) => {
    library.attachPanel(context.element, node)
    return {
      focus: () => library.focusPanel(),
      destroy: () => library.detachPanel(context.element),
    }
  },
})

const pdfViewerSurfaceRole = (viewer: PdfViewer): NodeProtocolRole => ({
  surface: {
    order: 76,
    placement: { kind: 'box', x: 200, y: 64, w: 1040, h: 760 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 400,
      minH: 320,
    },
    dragHandle: '.skein-pdf-viewer-head',
    applies: (node: NodeRecord) => pdfPanelKind(node) === 'pdf-viewer-panel',
  },
  a11y: () => ({ label: 'PDF 阅读器' }),
  mount: (node: NodeRecord, context: { element: HTMLElement }) => {
    viewer.attachPanel(context.element, node)
    return {
      focus: () => viewer.focusPanel(),
      destroy: () => viewer.detachPanel(context.element),
    }
  },
})

export const name = 'pdf-v2'
export const inject = ['storage', 'commands', 'screen', 'noteNodes', 'nodes', 'protocols']

export interface PdfV2Runtime {
  workbench?: { place(nodeId: string): unknown; removeItem(nodeId: string): unknown; refresh(): void }
}

export async function apply(ctx: Context): Promise<void> {
  injectStyle()
  let workbench: PdfV2Runtime['workbench'] | undefined
  const findCardNode = (pdfId: string): NodeRecord | undefined =>
    ctx.nodes.list(PDF_OWNER).find((node) => pdfNodeData(node)?.pdfId === pdfId)
  const host: PdfHost = {
    async placeCard(document) {
      let record = findCardNode(document.id)
      if (!record) {
        record = ctx.nodes.spawn(
          PDF_OWNER,
          { kind: 'pdf', pdfId: document.id } satisfies PdfNodeData as NodeData,
        )
      }
      workbench?.place(record.id)
      workbench?.refresh()
    },
    async removeCards(documentId) {
      for (const node of ctx.nodes.list(PDF_OWNER)) {
        if (pdfNodeData(node)?.pdfId !== documentId) continue
        workbench?.removeItem(node.id)
        ctx.nodes.remove(node.id, PDF_OWNER)
      }
      workbench?.refresh()
    },
    invalidate() {
      workbench?.refresh()
    },
    findNote(id) {
      const record = ctx.noteNodes.get(id)
      if (!record) return null
      const path = notePathOf(record)
      return path ? { id: record.id, path } : null
    },
    async createNote(options) {
      const record = await ctx.noteNodes.create({ title: options.title, source: options.source })
      workbench?.place(record.id)
      return { id: record.id, path: notePathOf(record) ?? '' }
    },
  }
  const service = new PdfServiceImpl(ctx, ctx.storage, host)
  await service.init()
  const viewer = new PdfViewer(service, ctx.screen, ctx.commands)
  const library = new PdfLibrary(ctx, service, viewer, ctx.screen, ctx.commands)
  ctx.inject(['stage'], (sub) => {
    const stage = (sub as unknown as { stage: PanelStage }).stage
    viewer.setSurfaceRuntime({ nodes: ctx.nodes, stage })
    library.setSurfaceRuntime({ nodes: ctx.nodes, stage })
    sub.effect(() => () => {
      viewer.setSurfaceRuntime(undefined)
      library.setSurfaceRuntime(undefined)
    })
  })

  const protocol: NodeProtocol = {
    id: PDF_PROTOCOL,
    label: 'PDF',
    roles: {
      card: {
        measure: () => ({ w: 260, h: 116 }),
        render: (node, context) => renderCard(service, node, context),
        activate: (node) => {
          const id = pdfNodeData(node)?.pdfId
          return id ? ctx.commands.run({ plugin: 'pdf', name: 'open', args: { id } }) : undefined
        },
        a11y: (node) => ({ label: `文献：${service.get(pdfNodeData(node)?.pdfId ?? '')?.title ?? '缺失'}`, role: 'article' }),
      },
      shortcut: {
        measure: () => ({ w: 150, h: 34 }),
        render: (node, context) => renderShortcut(service, node, context),
        activate: (node) => {
          const id = pdfNodeData(node)?.pdfId
          return id ? ctx.commands.run({ plugin: 'pdf', name: 'open', args: { id } }) : undefined
        },
        a11y: (node) => ({ label: `文献快捷方式：${service.get(pdfNodeData(node)?.pdfId ?? '')?.title ?? '缺失'}`, role: 'button' }),
      },
      row: {
        measure: () => ({ w: 320, h: 44 }),
        render: (node, context) => renderRow(service, node, context),
        activate: (node) => {
          const id = pdfNodeData(node)?.pdfId
          return id ? ctx.commands.run({ plugin: 'pdf', name: 'open', args: { id } }) : undefined
        },
        a11y: (node) => ({ label: `文献：${service.get(pdfNodeData(node)?.pdfId ?? '')?.title ?? '缺失'}`, role: 'link' }),
      },
    },
  }
  ctx.effect(() =>
    ctx.protocols.registerOwner({
      id: PDF_OWNER,
      resolve(node) {
        if (node.owner !== PDF_OWNER) return null
        if (pdfNodeData(node)) return PDF_PROTOCOL
        const kind = pdfPanelKind(node)
        return kind === 'pdf-library-panel'
          ? PDF_LIBRARY_PROTOCOL
          : kind === 'pdf-viewer-panel'
            ? PDF_VIEWER_PROTOCOL
            : null
      },
    }),
  )
  ctx.effect(() => ctx.protocols.registerProtocol(PDF_OWNER, protocol))
  ctx.effect(() =>
    ctx.protocols.registerProtocol(PDF_OWNER, {
      id: PDF_LIBRARY_PROTOCOL,
      label: '文献库',
      roles: { surface: pdfLibrarySurfaceRole(library) },
    }),
  )
  ctx.effect(() =>
    ctx.protocols.registerProtocol(PDF_OWNER, {
      id: PDF_VIEWER_PROTOCOL,
      label: 'PDF 阅读器',
      roles: { surface: pdfViewerSurfaceRole(viewer) },
    }),
  )

  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'pdf', name: 'library' },
      () => library.open(),
      { label: '文献', icon: '▤', placement: 'topbar', order: 80, description: 'PDF 文献库与元数据' },
    ),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'pdf', name: 'open' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') {
        library.open()
        return
      }
      await viewer.open(record.id)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'pdf', name: 'create-note' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('pdf.create-note 需要 { id }')
      const created = await service.createNote(record.id)
      if (created) await ctx.commands.run({ plugin: 'text', name: 'open', args: { id: created.id } })
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'pdf', name: 'remove' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('pdf.remove 需要 { id }')
      await service.remove(record.id)
    }),
  )
  ctx.inject(['workbench'], (sub) => {
    workbench = (sub as unknown as { workbench: PdfV2Runtime['workbench'] }).workbench
    sub.effect(() => () => {
      workbench = undefined
    })
  })
  ctx.effect(() => () => {
    viewer.teardown()
    library.teardown()
    void service.dispose()
  })
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    pdf: PdfService
  }
}

export type { PdfDocument, PdfImportOptions, PdfMetadataPatch } from '@skein/plugin-pdf/service'
