import type { NodeData, NodeId, NodeRecord } from '@skein/protocol'
import type { Context } from 'cordis'
import { Service } from 'cordis'
import type { BlockLocator, ParsedBlock } from '@skein/plugin-text/blocks'
import { parseBlocks, resolveBlockLocator, snippet } from '@skein/plugin-text/blocks'
import { titleOfPath } from '@skein/plugin-note'
import type { NodeProtocol, NodeProtocolRole } from '@skein/plugin-protocols'
import type {} from '@skein/plugin-note'

export const BLOCK_OWNER = 'block'
export const BLOCK_PROTOCOL = 'block'

export interface BlockNodeData extends Record<string, unknown> {
  kind: 'block'
  note: NodeId
  locator: BlockLocator
  text: string
}

export interface BlockService {
  create(noteId: NodeId, block: ParsedBlock): NodeRecord
  list(): NodeRecord[]
  read(record: NodeRecord): BlockNodeData | null
  resolve(record: NodeRecord): Promise<{ text: string; heading: string; noteTitle: string; notePath: string; missing: boolean }>
  remove(id: NodeId): boolean
}

const blockData = (record: NodeRecord): BlockNodeData | null => {
  if (record.owner !== BLOCK_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  if (data.kind !== 'block' || typeof data.note !== 'string' || !data.note || typeof data.text !== 'string') return null
  const locator = data.locator
  if (locator === null || typeof locator !== 'object' || Array.isArray(locator)) return null
  const loc = locator as Record<string, unknown>
  if (typeof loc.heading !== 'string' || typeof loc.index !== 'number' || typeof loc.hash !== 'string') return null
  return {
    kind: 'block',
    note: data.note,
    locator: {
      heading: loc.heading,
      index: loc.index,
      hash: loc.hash,
      ...(typeof loc.id === 'string' ? { id: loc.id } : {}),
    },
    text: data.text,
  }
}

const STYLE_ID = 'skein-block-v2-style'
const CSS = `
.skein-block-card-v2 { display: flex; flex-direction: column; gap: 6px; width: 100%; height: 100%; box-sizing: border-box;
  padding: 12px 14px; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-left: 3px solid var(--skein-accent);
  border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-1); cursor: pointer; }
.skein-block-card-v2:hover { border-color: var(--skein-border-strong); background: var(--skein-bg-elevated); }
.skein-block-card-v2 .skein-block-text { color: var(--skein-text); font-size: 13px; line-height: 1.55;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.skein-block-card-v2 .skein-block-source { margin-top: auto; color: var(--skein-text-faint);
  font: 10.5px/1.4 var(--skein-font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-block-card-v2.is-missing { border-style: dashed; border-color: var(--skein-danger); }
.skein-block-card-v2.is-missing .skein-block-text { color: var(--skein-danger); }
.skein-block-row-v2 { display: flex; align-items: center; gap: 10px; width: 100%; height: 100%; box-sizing: border-box;
  padding: 0 10px; color: var(--skein-text); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-left: 3px solid var(--skein-accent); border-radius: var(--skein-radius-m); }
.skein-block-row-v2 .skein-block-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.skein-block-shortcut-v2 { display: flex; align-items: center; gap: 6px; width: 100%; height: 100%; padding: 0 10px;
  box-sizing: border-box; overflow: hidden; color: var(--skein-text-muted); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); font-size: 11.5px; cursor: pointer; }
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

interface WorkbenchLike {
  place(nodeId: NodeId): unknown
}

class BlockServiceImpl extends Service implements BlockService {
  private workbench: WorkbenchLike | undefined

  constructor(private readonly providerCtx: Context) {
    super(providerCtx, 'blocks')
  }

  setWorkbench(workbench: WorkbenchLike | undefined): void {
    this.workbench = workbench
  }

  create(noteId: NodeId, block: ParsedBlock): NodeRecord {
    const data: BlockNodeData = {
      kind: 'block',
      note: noteId,
      locator: block.locator,
      text: block.text,
    }
    const record = this.providerCtx.nodes.spawn(BLOCK_OWNER, data as unknown as NodeData)
    this.workbench?.place(record.id)
    return record
  }

  list(): NodeRecord[] {
    return this.providerCtx.nodes.list(BLOCK_OWNER).filter((record) => blockData(record) !== null)
  }

  read(record: NodeRecord): BlockNodeData | null {
    return blockData(record)
  }

  async resolve(record: NodeRecord): Promise<{ text: string; heading: string; noteTitle: string; notePath: string; missing: boolean }> {
    const data = blockData(record)
    if (!data) return { text: '', heading: '', noteTitle: '', notePath: '', missing: true }
    const note = this.providerCtx.noteNodes.get(data.note)
    const path = note && note.data !== null && typeof note.data === 'object' && !Array.isArray(note.data)
      ? (note.data as { path?: unknown }).path
      : undefined
    const notePath = typeof path === 'string' ? path : ''
    const noteTitle = notePath ? titleOfPath(notePath) : '来源笔记'
    const doc = await this.providerCtx.noteNodes.read(data.note).catch(() => null)
    if (!doc) {
      return { text: data.text, heading: data.locator.heading, noteTitle, notePath, missing: true }
    }
    const resolved = resolveBlockLocator(doc.source, data.locator)
    if (!resolved) {
      return { text: data.text, heading: data.locator.heading, noteTitle, notePath, missing: true }
    }
    return {
      text: resolved.text,
      heading: resolved.locator.heading,
      noteTitle,
      notePath,
      missing: false,
    }
  }

  remove(id: NodeId): boolean {
    const removed = this.providerCtx.nodes.remove(id, BLOCK_OWNER)
    if (removed && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { node: id } }))
    }
    return removed
  }
}

const renderCard = (service: BlockService, node: NodeRecord, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  injectStyle()
  const data = service.read(node)
  const root = document.createElement('div')
  root.className = 'skein-block-card-v2'
  const text = document.createElement('div')
  text.className = 'skein-block-text'
  text.textContent = snippet(data?.text ?? '')
  const source = document.createElement('div')
  source.className = 'skein-block-source'
  source.textContent = data ? (data.locator.heading || '文档开头') : ''
  root.append(text, source)
  context.element.replaceChildren(root)
  if (!data) {
    root.classList.add('is-missing')
    text.textContent = '块来源缺失'
    return
  }
  void service.resolve(node).then((resolved) => {
    if (!root.isConnected) return
    root.classList.toggle('is-missing', resolved.missing)
    text.textContent = resolved.missing ? '块定位失效（内容已改）' : snippet(resolved.text)
    source.textContent = resolved.missing
      ? `${resolved.noteTitle} · ${resolved.notePath}`
      : `${resolved.noteTitle} · ${resolved.heading || '文档开头'}`
  }).catch(() => undefined)
}

const renderRow = (service: BlockService, node: NodeRecord, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  injectStyle()
  const data = service.read(node)
  const root = document.createElement('div')
  root.className = 'skein-block-row-v2'
  const glyph = document.createElement('span')
  glyph.textContent = '¶'
  glyph.style.cssText = 'color:var(--skein-accent);font:12px/1 var(--skein-font-mono)'
  const text = document.createElement('span')
  text.className = 'skein-block-text'
  text.textContent = snippet(data?.text ?? '')
  root.append(glyph, text)
  context.element.replaceChildren(root)
}

const renderShortcut = (service: BlockService, node: NodeRecord, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  injectStyle()
  const data = service.read(node)
  const root = document.createElement('div')
  root.className = 'skein-block-shortcut-v2'
  const glyph = document.createElement('span')
  glyph.textContent = '¶'
  const text = document.createElement('span')
  text.textContent = snippet(data?.text ?? '', 60)
  root.append(glyph, text)
  context.element.replaceChildren(root)
}

export const name = 'block'
export const inject = ['nodes', 'protocols', 'noteNodes']

export function apply(ctx: Context): void {
  injectStyle()
  const service = new BlockServiceImpl(ctx)
  const protocol: NodeProtocol = {
    id: BLOCK_PROTOCOL,
    label: '块',
    roles: {
      card: {
        measure: () => ({ w: 240, h: 120 }),
        render: (node, context) => renderCard(service, node, context),
        a11y: (node) => ({ label: `块：${snippet(service.read(node)?.text ?? '', 60)}`, role: 'article' }),
        activate: (node) => {
          const data = service.read(node)
          return data ? ctx.noteNodes.open(data.note) : undefined
        },
      },
      row: {
        measure: () => ({ w: 320, h: 58 }),
        render: (node, context) => renderRow(service, node, context),
        a11y: (node) => ({ label: `块：${snippet(service.read(node)?.text ?? '', 60)}`, role: 'listitem' }),
        activate: (node) => {
          const data = service.read(node)
          return data ? ctx.noteNodes.open(data.note) : undefined
        },
      },
      shortcut: {
        measure: () => ({ w: 180, h: 36 }),
        render: (node, context) => renderShortcut(service, node, context),
        a11y: (node) => ({ label: `块：${snippet(service.read(node)?.text ?? '', 60)}`, role: 'article' }),
        activate: (node) => {
          const data = service.read(node)
          return data ? ctx.noteNodes.open(data.note) : undefined
        },
      },
    },
  }
  ctx.protocols.registerOwner({
    id: BLOCK_OWNER,
    resolve(node) {
      return node.owner === BLOCK_OWNER && blockData(node) ? BLOCK_PROTOCOL : null
    },
  })
  ctx.protocols.registerProtocol(BLOCK_OWNER, protocol)
  // 引用清理归 block 自己：note 删除只负责删掉 note 节点，不反向知道 block 的数据结构。
  ctx.effect(() =>
    ctx.on('nodes/changed', (event) => {
      if (event.action !== 'remove' || event.owner === BLOCK_OWNER) return
      for (const record of ctx.nodes.list(BLOCK_OWNER)) {
        if (blockData(record)?.note === event.id) ctx.nodes.remove(record.id, BLOCK_OWNER)
      }
    }),
  )
  ctx.inject(['workbench'], (sub) => {
    service.setWorkbench((sub as unknown as { workbench: WorkbenchLike }).workbench)
    sub.effect(() => () => service.setWorkbench(undefined))
  })
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    blocks: BlockService
  }
}

export { parseBlocks }
