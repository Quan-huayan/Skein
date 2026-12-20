import type { Context } from 'cordis'
import type { RoleAdapter } from '@skein/protocol'
import type {} from '@skein/plugin-status'
import type {} from '@skein/plugin-text'
import { PdfServiceImpl, pdfIdOf, type PdfHost } from './service.js'
import { PdfLibrary, PdfViewer } from './ui.js'

export type {
  PdfDocument,
  PdfImportOptions,
  PdfMetadataPatch,
  PdfService,
} from './service.js'
export { PDF_INDEX_PATH, PdfServiceImpl, pdfIdOf } from './service.js'
export { PdfLibrary, PdfViewer } from './ui.js'

const STYLE_ID = 'skein-pdf-card-style'
const CARD_CSS = `
.skein-pdf-card { width: 100%; height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 5px;
  padding: 11px 12px; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-left: 3px solid var(--skein-danger);
  border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-1); cursor: pointer; }
.skein-pdf-card:hover { border-color: var(--skein-border-strong); border-left-color: var(--skein-danger);
  box-shadow: var(--skein-shadow-2); }
.skein-pdf-card-badge { display: inline-flex; align-items: center; align-self: flex-start; height: 18px;
  padding: 0 6px; color: #fff; background: var(--skein-danger); border-radius: var(--skein-radius-s);
  font: 600 9px/1 var(--skein-font-mono); letter-spacing: .06em; }
.skein-pdf-card-title { color: var(--skein-text); font-size: 13px; font-weight: 600; line-height: 1.35;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.skein-pdf-card-meta { color: var(--skein-text-faint); font-size: 10.5px; overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.skein-pdf-card-missing { justify-content: center; color: var(--skein-danger); border-style: dashed; }
.skein-pdf-shortcut { display: flex; align-items: center; gap: 6px; width: 100%; height: 100%; padding: 0 10px;
  box-sizing: border-box; overflow: hidden; color: var(--skein-text-muted); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); font-size: 11.5px; cursor: pointer; }
.skein-pdf-shortcut span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-pdf-row { display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; padding: 0 4px;
  color: var(--skein-text); background: transparent; border: 0; font: inherit; text-align: left; cursor: pointer; }
.skein-pdf-row-glyph { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; color: var(--skein-danger); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); font: 9px/1 var(--skein-font-mono); }
.skein-pdf-row-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 13px; font-weight: 550; }
.skein-pdf-row-kind { flex: none; color: var(--skein-text-faint); font-size: 11px; }
`

let styleInjected = false
function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CARD_CSS
  document.head.append(style)
}

export const name = 'pdf'
export const inject = ['storage', 'ui', 'workspace', 'commands', 'screen', 'notes']

export async function apply(ctx: Context): Promise<void> {
  injectStyle()
  const host: PdfHost = {
    async placeCard(document) {
      const doc = ctx.workspace.doc()
      const nodeId = `pdfcard-${document.id}`
      if (doc.nodes[nodeId]) return
      const root = doc.nodes[doc.root]
      let baseX = 48
      let baseY = 48
      try {
        const view = ctx.ui.box(doc.root)
        const camera = ctx.ui.camera(doc.root)
        if (view.w > 0 && view.h > 0) {
          baseX = Math.round((view.w / 2 - camera.x) / camera.zoom - 130)
          baseY = Math.round((view.h / 2 - camera.y) / camera.zoom - 60)
        }
      } catch {
        // 测试或 headless 环境下没有相机；退回左上角网格。
      }
      const occupied = Object.values(doc.nodes)
        .map((node) => node.placement)
        .filter((box): box is NonNullable<typeof box> => box !== undefined)
      const overlaps = (x: number, y: number): boolean =>
        occupied.some(
          (box) =>
            x < box.x + box.w + 16 &&
            x + 260 + 16 > box.x &&
            y < box.y + box.h + 16 &&
            y + 116 + 16 > box.y,
        )
      let x = baseX
      let y = baseY
      for (let step = 1; step <= 32 && overlaps(x, y); step += 1) {
        x = baseX + (step % 4) * 280
        y = baseY + Math.floor(step / 4) * 136
      }
      await ctx.workspace.apply({
        op: 'place',
        node: {
          id: nodeId,
          type: 'pdf',
          ref: { type: 'pdf', id: document.id },
          placement: { x, y, w: 260, h: 116 },
        },
        parent: root?.id ?? doc.root,
      })
      ctx.ui.invalidate()
    },
    async removeCards(documentId) {
      const doc = ctx.workspace.doc()
      const nodes = Object.values(doc.nodes).filter((node) => {
        const ref = node.ref
        return ref !== undefined && 'type' in ref && ref.type === 'pdf' && ref.id === documentId
      })
      for (const node of nodes) {
        await ctx.workspace.apply({ op: 'remove', id: node.id })
      }
    },
    invalidate() {
      ctx.ui.invalidate()
    },
    findNote(id) {
      const view = ctx.notes.note(id)
      return view ? { id: view.id, path: view.path } : null
    },
    createNote(options) {
      return ctx.notes.create(options)
    },
  }
  const service = new PdfServiceImpl(ctx, ctx.storage, host)
  await service.init()

  const viewer = new PdfViewer(service, ctx.screen, ctx.commands)
  const library = new PdfLibrary(ctx, service, viewer, ctx.screen, ctx.commands)

  const makeCard = (): RoleAdapter => ({
    measure: () => ({ w: 260, h: 116 }),
    render(node, renderCtx) {
      const element = renderCtx.element
      element.replaceChildren()
      element.classList.add('skein-pdf-card')
      const id = pdfIdOf(node)
      const pdf = id ? service.get(id) : undefined
      if (!pdf) {
        element.classList.add('skein-pdf-card-missing')
        element.textContent = 'PDF 文献缺失'
        return
      }
      const badge = document.createElement('span')
      badge.className = 'skein-pdf-card-badge'
      badge.textContent = 'PDF'
      const title = document.createElement('div')
      title.className = 'skein-pdf-card-title'
      title.textContent = pdf.title
      const meta = document.createElement('div')
      meta.className = 'skein-pdf-card-meta'
      meta.textContent = [pdf.authors.length > 0 ? pdf.authors[0] : '', pdf.year ? String(pdf.year) : '', ...(pdf.tags.length > 0 ? [pdf.tags.slice(0, 2).join(' · ')] : [])]
        .filter(Boolean)
        .join(' · ')
      element.append(badge, title, meta)
    },
    activate(node) {
      const id = pdfIdOf(node)
      return id ? { plugin: 'pdf', name: 'open', args: { id } } : undefined
    },
    a11y(node) {
      const id = pdfIdOf(node)
      return { label: `文献：${id ? (service.get(id)?.title ?? '缺失') : '缺失'}`, role: 'button' }
    },
  })

  const shortcut: RoleAdapter = {
    measure: () => ({ w: 150, h: 34 }),
    render(node, renderCtx) {
      const element = renderCtx.element
      element.replaceChildren()
      const button = document.createElement('div')
      button.className = 'skein-pdf-shortcut'
      const badge = document.createElement('span')
      badge.style.cssText =
        'flex:none;display:inline-flex;align-items:center;height:16px;padding:0 5px;color:#fff;background:var(--skein-danger);border-radius:3px;font:600 8px/1 var(--skein-font-mono)'
      badge.textContent = 'PDF'
      const title = document.createElement('span')
      title.textContent = service.get(pdfIdOf(node) ?? '')?.title ?? '文献缺失'
      button.append(badge, title)
      element.append(button)
    },
    activate(node) {
      const id = pdfIdOf(node)
      return id ? { plugin: 'pdf', name: 'open', args: { id } } : undefined
    },
    a11y(node) {
      return { label: `文献快捷方式：${service.get(pdfIdOf(node) ?? '')?.title ?? '缺失'}`, role: 'button' }
    },
  }

  const row: RoleAdapter = {
    measure: (_node, constraints) => ({ w: Math.max(120, constraints.availW ?? 240), h: 44 }),
    render(node, renderCtx) {
      const element = renderCtx.element
      element.replaceChildren()
      const row = document.createElement('div')
      row.className = 'skein-pdf-row'
      const glyph = document.createElement('span')
      glyph.className = 'skein-pdf-row-glyph'
      glyph.textContent = 'PDF'
      const title = document.createElement('span')
      title.className = 'skein-pdf-row-title'
      title.textContent = service.get(pdfIdOf(node) ?? '')?.title ?? '文献缺失'
      const kind = document.createElement('span')
      kind.className = 'skein-pdf-row-kind'
      kind.textContent = '文献'
      row.append(glyph, title, kind)
      element.append(row)
    },
    activate(node) {
      const id = pdfIdOf(node)
      return id ? { plugin: 'pdf', name: 'open', args: { id } } : undefined
    },
    a11y(node) {
      return { label: `文献：${service.get(pdfIdOf(node) ?? '')?.title ?? '缺失'}`, role: 'link' }
    },
  }

  ctx.effect(() => ctx.ui.registerItemType('pdf', { supports: ['card', 'row', 'shortcut'] }))
  ctx.effect(() => ctx.ui.registerRole('pdf', 'card', makeCard()))
  ctx.effect(() => ctx.ui.registerRole('pdf', 'shortcut', shortcut))
  ctx.effect(() => ctx.ui.registerRole('pdf', 'row', row))

  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'pdf', name: 'library' },
      () => library.open(),
      {
        label: '文献',
        icon: '▤',
        placement: 'topbar',
        order: 80,
        description: 'PDF 文献库与元数据',
      },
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

  ctx.inject(['status'], (sub) => {
    sub.effect(() =>
      sub.status.register({
        id: 'pdf',
        label: '文献',
        description: '文献库中的 PDF 数量；点击打开文献库',
        order: 25,
        render: () => {
          const element = document.createElement('button')
          element.type = 'button'
          element.className = 'skein-status-chip'
          const text = document.createElement('span')
          element.append(text)
          const update = (): void => {
            text.textContent = `${service.list().length} 篇文献`
          }
          element.addEventListener('click', () => library.open())
          const unsubscribe = service.subscribe(update)
          update()
          return {
            element,
            update,
            dispose: () => unsubscribe(),
          }
        },
      }),
    )
  })

  ctx.effect(() => () => {
    viewer.close()
    library.close()
    void service.dispose()
  })
}

export default { name, inject, apply }
