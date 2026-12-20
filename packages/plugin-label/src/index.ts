import type { NodeData, NodeRecord } from '@skein/protocol'
import type { NodeProtocol, NodeProtocolRole } from '@skein/plugin-protocols'
import type {} from '@skein/plugin-markdown-view'
import type { Context } from 'cordis'
import { Service } from 'cordis'
import { registerLabelCreate } from './create.js'

export const LABEL_OWNER = 'label'
export const LABEL_PROTOCOL = 'label'

export type LabelRole = 'card' | 'row' | 'shortcut'

export interface LabelData extends Record<string, unknown> {
  kind: 'label'
  text: string
  /** 可选说明引用：vault 里的 Markdown 文件路径（外部资源，不是 label 的内容副本）。 */
  note?: string
}

export interface LabelCreateOptions {
  id?: string
  note?: string
}

export interface LabelService {
  create(text: string, options?: LabelCreateOptions): NodeRecord
  update(id: string, patch: Partial<Pick<LabelData, 'text' | 'note'>>): NodeRecord
  remove(id: string): boolean
  list(): NodeRecord[]
  read(record: NodeRecord): LabelData | null
  openNote(id: string): Promise<void>
}

export class LabelError extends Error {
  readonly code = 'label_error'
  constructor(message: string) {
    super(message)
    this.name = 'LabelError'
  }
}

const CARD_SIZE = { w: 176, h: 44 }
const ROW_SIZE = { w: 280, h: 40 }
const SHORTCUT_SIZE = { w: 140, h: 32 }

export const labelData = (record: NodeRecord): LabelData | null => {
  if (record.owner !== LABEL_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  if (data.kind !== 'label' || typeof data.text !== 'string' || data.text.trim().length === 0) return null
  return {
    kind: 'label',
    text: data.text,
    ...(typeof data.note === 'string' && data.note.length > 0 ? { note: data.note } : {}),
  }
}

const STYLE_ID = 'skein-label-style'
const injectLabelStyle = (): void => {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    .skein-label-card, .skein-label-row, .skein-label-shortcut {
      box-sizing: border-box; display: flex; align-items: center; justify-content: center;
      width: 100%; height: 100%; overflow: hidden; color: var(--skein-text, #e8e8e8);
      font: 600 14px/1.2 var(--skein-font-ui, system-ui, sans-serif);
      white-space: nowrap;
    }
    .skein-label-card {
      position: relative; justify-content: flex-start; gap: 0; border-radius: 999px; padding: 0 16px;
      background: color-mix(in srgb, var(--skein-accent, #7c9cff) 16%, var(--skein-bg-secondary, #262626));
      border: 1px solid color-mix(in srgb, var(--skein-accent, #7c9cff) 46%, transparent);
      box-shadow: var(--skein-shadow-1, 0 2px 8px rgba(0,0,0,.18));
      transition: border-color .14s ease, box-shadow .14s ease, transform .14s ease;
    }
    .skein-label-card:hover { border-color: var(--skein-accent); box-shadow: var(--skein-shadow-2, 0 8px 24px rgba(0,0,0,.34)); transform: translateY(-1px); }
    .skein-label-row {
      justify-content: flex-start; padding: 0 12px;
      background: var(--skein-bg-secondary, #262626);
      border: 1px solid var(--skein-border, #3a3a3a); border-radius: 8px;
    }
    .skein-label-shortcut {
      padding: 0 10px; font-size: 12px;
      background: var(--skein-bg-tertiary, #303030);
      border: 1px solid var(--skein-border, #3a3a3a); border-radius: 999px;
    }
    .skein-label-card { overflow: visible; }
    .skein-label-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: center; }
    .skein-label-edit { flex: 1; min-width: 0; height: 28px; box-sizing: border-box; padding: 0 8px; color: var(--skein-text, #e8e8e8);
      background: var(--skein-bg-input, #1a1a1a); border: 1px solid var(--skein-accent, #7c9cff);
      border-radius: var(--skein-radius-s, 4px); outline: none; font: 600 13px/1.2 var(--skein-font-ui, system-ui, sans-serif); }
    .skein-label-remove { position: absolute; top: -6px; right: -6px; display: inline-flex; align-items: center; justify-content: center;
      width: 18px; height: 18px; padding: 0; color: var(--skein-text-faint, #999); background: var(--skein-bg-secondary, #262626);
      border: 1px solid var(--skein-border-strong, #4a4a4a); border-radius: 999px; font: 11px/1 var(--skein-font-ui, system-ui, sans-serif);
      cursor: pointer; opacity: 0; transition: opacity .12s ease, color .12s ease, background .12s ease; }
    .skein-label-card:hover .skein-label-remove, .skein-label-remove:focus-visible { opacity: .9; }
    .skein-label-remove:hover { color: var(--skein-danger, #ff8f8f); background: var(--skein-danger-soft, rgba(255,143,143,.12)); }
    .skein-label-note {
      flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px;
      margin-left: 6px; padding: 0; border: 0; border-radius: 999px; color: inherit; background: transparent;
      font-size: 11px; opacity: .6; cursor: pointer;
    }
    .skein-label-note:hover { opacity: 1; background: color-mix(in srgb, var(--skein-text, #e8e8e8) 12%, transparent); }
  `
  document.head.appendChild(style)
}

const renderRowRole = (role: 'row' | 'shortcut', service: LabelService): NonNullable<NodeProtocolRole['render']> => (node, context) => {
  const data = labelData(node)
  if (!data) return
  injectLabelStyle()
  const element = document.createElement('div')
  element.className = `skein-label-${role}`
  element.textContent = data.text
  element.dataset.protocol = LABEL_PROTOCOL
  context.element.replaceChildren(element)
}

const renderCardRole = (service: LabelService): NonNullable<NodeProtocolRole['render']> => (node, context) => {
  const data = labelData(node)
  if (!data) return
  injectLabelStyle()
  const element = document.createElement('div')
  element.className = 'skein-label-card'
  element.dataset.protocol = LABEL_PROTOCOL
  element.title = '双击编辑标签'
  let editing = false

  const paint = (): void => {
    const text = document.createElement('span')
    text.className = 'skein-label-text'
    text.textContent = data.text
    element.replaceChildren(text)
    if (data.note) {
      const note = document.createElement('button')
      note.type = 'button'
      note.className = 'skein-label-note'
      note.textContent = '◈'
      note.title = data.note
      note.setAttribute('aria-label', '查看标签说明')
      note.addEventListener('click', (event) => {
        event.stopPropagation()
        void service.openNote(node.id)
      })
      element.append(note)
    }
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'skein-label-remove'
    remove.textContent = '×'
    remove.title = '删除标签'
    remove.setAttribute('aria-label', '删除标签')
    remove.addEventListener('pointerdown', (event) => {
      event.stopPropagation()
      event.preventDefault()
    })
    remove.addEventListener('click', (event) => {
      event.stopPropagation()
      event.preventDefault()
      service.remove(node.id)
    })
    element.append(remove)
  }

  const beginEdit = (): void => {
    if (editing) return
    const current = element.querySelector<HTMLElement>('.skein-label-text')
    if (!current) return
    editing = true
    const input = document.createElement('input')
    input.className = 'skein-label-edit'
    input.type = 'text'
    input.value = data.text
    input.autocomplete = 'off'
    input.spellcheck = false
    input.setAttribute('aria-label', '标签文字')
    input.addEventListener('pointerdown', (event) => event.stopPropagation())
    input.addEventListener('dblclick', (event) => event.stopPropagation())
    let settled = false
    const finish = (commit: boolean): void => {
      if (settled) return
      settled = true
      editing = false
      input.removeEventListener('keydown', onKeyDown)
      input.removeEventListener('blur', onBlur)
      const next = input.value.trim()
      if (commit && next && next !== data.text) {
        try {
          service.update(node.id, { text: next })
          current.textContent = next
          if (input.parentNode) input.replaceWith(current)
          return
        } catch {
          // fall through to restore the original text
        }
      }
      if (input.parentNode) input.replaceWith(current)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        finish(false)
      } else if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        finish(true)
      }
    }
    const onBlur = (): void => finish(true)
    input.addEventListener('keydown', onKeyDown)
    input.addEventListener('blur', onBlur)
    current.replaceWith(input)
    input.focus()
    input.select()
  }

  element.addEventListener('dblclick', (event) => {
    if (event.target instanceof Element && event.target.closest('button, input')) return
    event.preventDefault()
    event.stopPropagation()
    beginEdit()
  })
  paint()
  context.element.replaceChildren(element)
}

const measureRole = (role: LabelRole): NonNullable<NodeProtocolRole['measure']> => (node, constraints) => {
  const base = role === 'card' ? CARD_SIZE : role === 'row' ? ROW_SIZE : SHORTCUT_SIZE
  const data = labelData(node)
  const extra = data ? Math.min(80, Math.max(0, [...data.text].length - 8) * 7) : 0
  const wantedW = base.w + extra
  const maxW = constraints.maxW ?? wantedW
  const minW = constraints.minW ?? base.w
  return { w: Math.max(minW, Math.min(maxW, wantedW)), h: base.h }
}

export class LabelServiceImpl extends Service implements LabelService {
  constructor(ctx: Context) {
    super(ctx, 'labels')
  }

  read(record: NodeRecord): LabelData | null {
    return labelData(record)
  }

  private notify(): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { label: true } }))
    }
  }

  create(text: string, options: LabelCreateOptions = {}): NodeRecord {
    const value = text.trim()
    if (!value) throw new LabelError('标签文字不能为空')
    const data: LabelData = {
      kind: 'label',
      text: value,
      ...(options.note ? { note: options.note } : {}),
    }
    const record = this.ctx.nodes.spawn(LABEL_OWNER, data as NodeData, options.id ? { id: options.id } : {})
    this.notify()
    return record
  }

  update(id: string, patch: Partial<Pick<LabelData, 'text' | 'note'>>): NodeRecord {
    const current = this.ctx.nodes.get(id)
    if (!current || current.owner !== LABEL_OWNER) throw new LabelError(`标签不存在：${id}`)
    const data = labelData(current)
    if (!data) throw new LabelError(`不是标签节点：${id}`)
    const nextText = patch.text === undefined ? data.text : patch.text.trim()
    if (!nextText) throw new LabelError('标签文字不能为空')
    const nextNote = patch.note === undefined ? data.note : patch.note || undefined
    const updated = this.ctx.nodes.update(id, LABEL_OWNER, {
      kind: 'label',
      text: nextText,
      ...(nextNote ? { note: nextNote } : {}),
    })
    this.notify()
    return updated
  }

  remove(id: string): boolean {
    const removed = this.ctx.nodes.remove(id, LABEL_OWNER)
    if (!removed) return false
    for (const node of [...this.ctx.nodes.list()]) {
      if (node.data === null || typeof node.data !== 'object' || Array.isArray(node.data)) continue
      const data = node.data as Record<string, unknown>
      if (node.owner === 'relation' && (data.from === id || data.to === id)) {
        this.ctx.nodes.remove(node.id, node.owner)
        continue
      }
      if (node.owner === 'note' && Array.isArray(data.links) && data.links.includes(id)) {
        this.ctx.nodes.update(node.id, node.owner, {
          ...data,
          links: data.links.filter((link) => link !== id),
        } as NodeData)
      }
    }
    this.notify()
    return true
  }

  list(): NodeRecord[] {
    return this.ctx.nodes.list(LABEL_OWNER).filter((record) => labelData(record) !== null)
  }

  async openNote(id: string): Promise<void> {
    const record = this.ctx.nodes.get(id)
    const data = record ? labelData(record) : null
    if (!data?.note) return
    await this.ctx.markdownView.open(data.text, data.note)
  }
}

const labelRoles = (service: LabelService): Record<LabelRole, NodeProtocolRole> => ({
  card: {
    measure: measureRole('card'),
    render: renderCardRole(service),
    a11y: (node) => ({ label: `标签：${labelData(node)?.text ?? ''}` }),
  },
  row: {
    measure: measureRole('row'),
    render: renderRowRole('row', service),
    a11y: (node) => ({ label: `标签：${labelData(node)?.text ?? ''}` }),
  },
  shortcut: {
    measure: measureRole('shortcut'),
    render: renderRowRole('shortcut', service),
    a11y: (node) => ({ label: `标签：${labelData(node)?.text ?? ''}` }),
  },
})

export const name = 'label'
export const inject = ['nodes', 'protocols', 'markdownView']

export function apply(ctx: Context): void {
  const service = new LabelServiceImpl(ctx)
  const protocol: NodeProtocol = {
    id: LABEL_PROTOCOL,
    label: '标签',
    roles: labelRoles(service),
  }
  ctx.effect(() =>
    ctx.protocols.registerOwner({
      id: LABEL_OWNER,
      resolve(node) {
        return node.owner === LABEL_OWNER ? LABEL_PROTOCOL : null
      },
    }),
  )
  ctx.effect(() => ctx.protocols.registerProtocol(LABEL_OWNER, protocol))
  registerLabelCreate(ctx, service)
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    labels: LabelService
  }
}
