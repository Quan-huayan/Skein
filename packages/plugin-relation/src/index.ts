import type { NodeData, NodeId, NodeRecord } from '@skein/protocol'
import type { ProtocolConnection } from '@skein/plugin-protocols'
import type { NodeProtocol, NodeProtocolRole } from '@skein/plugin-protocols'
import type { Context } from 'cordis'
import { Service } from 'cordis'

export const RELATION_OWNER = 'relation'
export const RELATION_PROTOCOL = 'relation'

export type RelationForm = 'pill' | 'tag' | 'card'

export interface RelationData extends Record<string, unknown> {
  kind: 'relation'
  from: NodeId
  to: NodeId
  text: string
  form: RelationForm
}

export interface RelationPatch {
  text?: string
  form?: RelationForm
}

export interface RelationService {
  create(from: NodeId, to: NodeId, text?: string, form?: RelationForm): NodeRecord
  update(id: string, patch: RelationPatch): NodeRecord
  remove(id: string): boolean
  list(): NodeRecord[]
  read(record: NodeRecord): RelationData | null
  edit(id: string): Promise<void>
  cycleForm(id: string): void
}

const FORMS: readonly RelationForm[] = ['pill', 'tag', 'card']
const FORM_LABELS: Record<RelationForm, string> = { pill: '胶囊', tag: '标签', card: '关系卡' }
const FORM_SIZES: Record<RelationForm, { w: number; h: number }> = {
  pill: { w: 120, h: 34 },
  tag: { w: 104, h: 28 },
  card: { w: 220, h: 104 },
}

export const relationData = (record: NodeRecord): RelationData | null => {
  if (record.owner !== RELATION_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  if (data.kind !== 'relation') return null
  if (typeof data.from !== 'string' || !data.from || typeof data.to !== 'string' || !data.to) return null
  if (typeof data.text !== 'string' || !data.text.trim()) return null
  const form = data.form === 'tag' || data.form === 'card' ? data.form : 'pill'
  return { kind: 'relation', from: data.from, to: data.to, text: data.text, form }
}

const textWeight = (text: string): number => [...text].reduce((total, char) => total + (/[\u4e00-\u9fff]/.test(char) ? 2 : 1), 0)

const measure = (role: string, data: RelationData | null): { w: number; h: number } => {
  if (role === 'row') return { w: 240, h: 44 }
  if (role === 'shortcut') return { w: 112, h: 34 }
  const form = data?.form ?? 'pill'
  if (form === 'card') return { ...FORM_SIZES.card }
  const length = textWeight(data?.text ?? '')
  const base = form === 'tag' ? 54 : 84
  const max = form === 'tag' ? 260 : 320
  const min = form === 'tag' ? 96 : 120
  return { w: Math.min(max, Math.max(min, length * 7 + base)), h: FORM_SIZES[form].h }
}

const STYLE_ID = 'skein-relation-style'
const CSS = `
.skein-link-node { display: flex; align-items: center; gap: 6px; width: 100%; height: 100%; box-sizing: border-box;
  padding: 0 7px 0 11px; background: var(--skein-bg-secondary); color: var(--skein-text-muted);
  border: 1px solid var(--skein-border); border-left: 2px solid var(--skein-accent-line);
  border-radius: var(--skein-radius-m); font-size: 12.5px; font-weight: 500; cursor: grab; user-select: none;
  box-shadow: var(--skein-shadow-1); }
.skein-link-node:hover { color: var(--skein-text); border-color: var(--skein-border-strong);
  border-left-color: var(--skein-accent); box-shadow: var(--skein-shadow-2); }
.skein-link-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-link-tag { padding: 0 7px 0 9px; font-size: 11.5px; border-radius: var(--skein-radius-s); border-left-width: 1px; }
.skein-link-card { align-items: flex-start; flex-wrap: wrap; align-content: center; padding: 11px 12px;
  border-radius: var(--skein-radius-l); border-left: 1px solid var(--skein-border-strong); box-shadow: var(--skein-shadow-2); }
.skein-link-card .skein-link-text { flex: 1 1 100%; order: 2; color: var(--skein-text); font-size: 14px;
  font-weight: 600; white-space: normal; line-height: 1.35; }
.skein-link-caption { order: 1; flex: 1 1 80%; color: var(--skein-text-faint); font-size: 10px;
  letter-spacing: .08em; text-transform: uppercase; }
.skein-link-form, .skein-link-remove { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 0; color: var(--skein-text-faint); background: transparent; border: 0;
  border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui); cursor: pointer; opacity: .25;
  transition: opacity .12s ease, background .12s ease; }
.skein-link-node:hover .skein-link-form, .skein-link-node:hover .skein-link-remove,
.skein-link-form:focus-visible, .skein-link-remove:focus-visible { opacity: 1; }
.skein-link-form:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-link-remove:hover { color: var(--skein-danger); background: var(--skein-danger-soft); }
.skein-link-card .skein-link-form, .skein-link-card .skein-link-remove { order: 3; }
.skein-link-row { display: flex; align-items: center; gap: 9px; width: 100%; height: 100%; box-sizing: border-box;
  padding: 0 8px; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-link-row-glyph { color: var(--skein-accent); font: 12px/1 var(--skein-font-mono); }
.skein-link-row-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-link-row-kind { flex: none; color: var(--skein-text-faint); font-size: 11px; }
.skein-relation-edit-backdrop { align-items: flex-start !important; padding-top: 13vh !important; }
.skein-relation-edit-panel { width: min(420px, calc(100vw - 32px)); padding: 18px; color: var(--skein-text);
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-l); box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-relation-edit-title { margin: 0 0 12px; font-size: 15px; font-weight: 650; }
.skein-relation-edit-input { width: 100%; height: 36px; box-sizing: border-box; padding: 0 10px; color: var(--skein-text);
  background: var(--skein-bg-input); border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m);
  font: 13px/1.3 var(--skein-font-ui); outline: none; }
.skein-relation-edit-input:focus { border-color: var(--skein-accent); box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-relation-edit-actions { display: flex; justify-content: flex-end; gap: 7px; margin-top: 14px; }
.skein-relation-edit-actions button { height: 30px; padding: 0 12px; color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); font: 11.5px/1 var(--skein-font-ui); cursor: pointer; }
.skein-relation-edit-actions button:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-relation-edit-actions .is-primary { color: #fff; background: var(--skein-accent-fill); border-color: var(--skein-accent-fill); }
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

const dispatchChanged = (): void => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { relation: true } }))
  }
}

export class RelationServiceImpl extends Service implements RelationService {
  constructor(
    ctx: Context,
    private readonly screen: Context['screen'],
  ) {
    super(ctx, 'relations')
  }

  read(record: NodeRecord): RelationData | null {
    return relationData(record)
  }

  list(): NodeRecord[] {
    return this.ctx.nodes.list(RELATION_OWNER).filter((record) => relationData(record) !== null)
  }

  create(from: NodeId, to: NodeId, text = '关系', form: RelationForm = 'pill'): NodeRecord {
    if (!from || !to) throw new Error('关系需要两端节点')
    if (from === to) throw new Error('关系不能连到同一个节点')
    const existing = this.list().find((record) => {
      const data = relationData(record)
      return data?.from === from && data?.to === to
    })
    if (existing) return existing
    return this.ctx.nodes.spawn(RELATION_OWNER, {
      kind: 'relation',
      from,
      to,
      text: text.trim() || '关系',
      form,
    } satisfies RelationData as NodeData)
  }

  update(id: string, patch: RelationPatch): NodeRecord {
    const record = this.ctx.nodes.get(id)
    const data = record ? relationData(record) : null
    if (!record || !data) throw new Error(`关系节点不存在：${id}`)
    const text = patch.text === undefined ? data.text : patch.text.trim()
    if (!text) throw new Error('关系短语不能为空')
    const form = patch.form ?? data.form
    const next = this.ctx.nodes.update(id, RELATION_OWNER, { ...data, text, form } as unknown as NodeData)
    dispatchChanged()
    return next
  }

  remove(id: string): boolean {
    const removed = this.ctx.nodes.remove(id, RELATION_OWNER)
    if (removed) dispatchChanged()
    return removed
  }

  cycleForm(id: string): void {
    const record = this.ctx.nodes.get(id)
    const data = record ? relationData(record) : null
    if (!data) return
    const index = FORMS.indexOf(data.form)
    this.update(id, { form: FORMS[(index + 1) % FORMS.length] ?? 'pill' })
  }

  async edit(id: string): Promise<void> {
    if (typeof document === 'undefined') return
    const record = this.ctx.nodes.get(id)
    const data = record ? relationData(record) : null
    if (!data) return
    injectStyle()
    const overlay = this.screen.overlay({
      label: '编辑连接短语',
      className: 'skein-relation-edit-backdrop',
      closeOnBackdrop: true,
    })
    const panel = document.createElement('section')
    panel.className = 'skein-relation-edit-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', '编辑连接短语')
    const title = document.createElement('h2')
    title.className = 'skein-relation-edit-title'
    title.textContent = `编辑连接短语 · ${FORM_LABELS[data.form]}`
    const input = document.createElement('input')
    input.className = 'skein-relation-edit-input'
    input.value = data.text
    input.setAttribute('aria-label', '连接短语')
    const actions = document.createElement('div')
    actions.className = 'skein-relation-edit-actions'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = '取消'
    cancel.addEventListener('click', () => overlay.close())
    const save = document.createElement('button')
    save.type = 'button'
    save.className = 'is-primary'
    save.textContent = '保存'
    const submit = (): void => {
      try {
        this.update(id, { text: input.value })
        overlay.close()
      } catch (error) {
        input.setAttribute('aria-invalid', 'true')
        input.title = error instanceof Error ? error.message : '保存失败'
      }
    }
    save.addEventListener('click', submit)
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        submit()
      }
    })
    actions.append(cancel, save)
    panel.append(title, input, actions)
    overlay.element.append(panel)
    input.focus()
    input.select()
  }
}

const connectionsOf = (node: NodeRecord): ProtocolConnection[] => {
  const data = relationData(node)
  if (!data) return []
  return [
    { from: data.from, to: node.id },
    { from: node.id, to: data.to },
  ]
}

const renderCard = (service: RelationService, node: NodeRecord, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  const data = relationData(node)
  if (!data) return
  injectStyle()
  const element = document.createElement('div')
  element.className = `skein-link-node skein-link-${data.form}`
  element.addEventListener('dblclick', (event) => {
    event.preventDefault()
    event.stopPropagation()
    void service.edit(node.id)
  })
  const text = document.createElement('span')
  text.className = 'skein-link-text'
  text.textContent = data.text
  text.title = '双击修改关系'
  const formButton = document.createElement('button')
  formButton.type = 'button'
  formButton.className = 'skein-link-form'
  formButton.title = `切换关系形态：${FORM_LABELS[data.form]}`
  formButton.setAttribute('aria-label', formButton.title)
  formButton.textContent = '◈'
  formButton.addEventListener('pointerdown', (event) => {
    event.stopPropagation()
    event.preventDefault()
  })
  formButton.addEventListener('click', (event) => {
    event.stopPropagation()
    event.preventDefault()
    service.cycleForm(node.id)
  })
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'skein-link-remove'
  remove.title = '删除连接短语'
  remove.setAttribute('aria-label', '删除连接短语')
  remove.textContent = '×'
  remove.addEventListener('pointerdown', (event) => {
    event.stopPropagation()
    event.preventDefault()
  })
  remove.addEventListener('click', (event) => {
    event.stopPropagation()
    event.preventDefault()
    service.remove(node.id)
  })
  if (data.form === 'card') {
    const caption = document.createElement('span')
    caption.className = 'skein-link-caption'
    caption.textContent = '关系'
    element.append(caption, text, formButton, remove)
  } else {
    element.append(text, formButton, remove)
  }
  context.element.replaceChildren(element)
}

const renderRow = (service: RelationService, node: NodeRecord, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  const data = relationData(node)
  if (!data) return
  injectStyle()
  const element = document.createElement('div')
  element.className = 'skein-link-row'
  const glyph = document.createElement('span')
  glyph.className = 'skein-link-row-glyph'
  glyph.textContent = '↗'
  const title = document.createElement('span')
  title.className = 'skein-link-row-title'
  title.textContent = data.text
  const kind = document.createElement('span')
  kind.className = 'skein-link-row-kind'
  kind.textContent = '连接短语'
  element.append(glyph, title, kind)
  element.addEventListener('dblclick', () => timeEdit(service, node.id))
  context.element.replaceChildren(element)
}

const timeEdit = (service: RelationService, id: string): void => {
  void service.edit(id)
}

const renderShortcut = (service: RelationService, node: NodeRecord, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  const data = relationData(node)
  if (!data) return
  injectStyle()
  const element = document.createElement('div')
  element.className = 'skein-link-node skein-link-shortcut'
  const text = document.createElement('span')
  text.className = 'skein-link-text'
  text.textContent = data.text
  element.append(text)
  element.addEventListener('dblclick', () => timeEdit(service, node.id))
  context.element.replaceChildren(element)
}

export const name = 'relation'
export const inject = ['nodes', 'protocols', 'screen']

export function apply(ctx: Context): void {
  const service = new RelationServiceImpl(ctx, ctx.screen)
  const protocol: NodeProtocol = {
    id: RELATION_PROTOCOL,
    label: '连接短语',
    roles: {
      card: {
        measure: (node) => measure('card', relationData(node)),
        render: (node, context) => renderCard(service, node, context),
        a11y: (node) => ({ label: `连接短语：${relationData(node)?.text ?? ''}`, role: 'note' }),
        connections: connectionsOf,
      },
      row: {
        measure: (node) => measure('row', relationData(node)),
        render: (node, context) => renderRow(service, node, context),
        a11y: (node) => ({ label: `连接短语：${relationData(node)?.text ?? ''}`, role: 'note' }),
        connections: connectionsOf,
      },
      shortcut: {
        measure: (node) => measure('shortcut', relationData(node)),
        render: (node, context) => renderShortcut(service, node, context),
        a11y: (node) => ({ label: `连接短语：${relationData(node)?.text ?? ''}`, role: 'note' }),
        connections: connectionsOf,
      },
    },
  }
  ctx.protocols.registerOwner({
    id: RELATION_OWNER,
    resolve(node) {
      return node.owner === RELATION_OWNER && relationData(node) ? RELATION_PROTOCOL : null
    },
  })
  ctx.protocols.registerProtocol(RELATION_OWNER, protocol)
  // 端点被删除时，关系节点由 relation 自己清理；删除方不需要认识 relation 的数据。
  ctx.effect(() =>
    ctx.on('nodes/changed', (event) => {
      if (event.action !== 'remove' || event.owner === RELATION_OWNER) return
      for (const record of ctx.nodes.list(RELATION_OWNER)) {
        const data = relationData(record)
        if (data && (data.from === event.id || data.to === event.id)) {
          ctx.nodes.remove(record.id, RELATION_OWNER)
        }
      }
    }),
  )
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    relations: RelationService
  }
}
