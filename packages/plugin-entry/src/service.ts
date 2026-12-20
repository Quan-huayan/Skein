import { Service, type Context } from 'cordis'
import type { Node, NodeId, Point, SkeinError, UI, Workspace } from '@skein/protocol'

export const ENTRY_NODE_TYPE = 'entry'
export const ENTRY_STATE_KEY = 'entry'
export const URL_PROVIDER_KIND = 'url'

export const ENTRY_CARD_SIZE = { w: 268, h: 96 } as const

export const ENTRY_TONES = ['accent', 'violet', 'blue', 'green', 'amber', 'rose', 'slate', 'cyan'] as const
export type EntryTone = (typeof ENTRY_TONES)[number]

export interface EntryAction {
  kind: string
  [key: string]: unknown
}

export interface EntryProvider {
  kind: string
  label: string
  /** 只负责执行；回调和弹窗由调用方决定。 */
  open(action: EntryAction): Promise<void> | void
}

export interface EntryProviderInfo {
  kind: string
  label: string
}

export interface EntryDraft {
  title: string
  icon?: string
  tone?: EntryTone
  description?: string
  action: EntryAction
}

export interface EntryPatch {
  title?: string
  icon?: string
  tone?: EntryTone
  description?: string
  action?: EntryAction
}

export interface EntryView {
  id: NodeId
  title: string
  icon: string
  tone: EntryTone
  description: string
  action: EntryAction
  /** URL / Deep Link 的展示用主机名；自定义 provider 可以为空。 */
  host: string
}

export interface EntryService {
  add(draft: EntryDraft): Promise<EntryView>
  update(id: NodeId, patch: EntryPatch): Promise<EntryView>
  remove(id: NodeId): Promise<boolean>
  open(id: NodeId): Promise<void>
  list(): EntryView[]
  get(id: NodeId): EntryView | null
  registerProvider(provider: EntryProvider): () => void
  providers(): EntryProviderInfo[]
}

export class EntryError extends Error implements SkeinError {
  readonly code: string
  constructor(message: string, code = 'entry_error') {
    super(message)
    this.name = 'EntryError'
    this.code = code
  }
}

const BLOCKED_SCHEMES = new Set([
  'javascript',
  'data',
  'vbscript',
  'file',
  'blob',
  'about',
  'chrome',
  'view-source',
  'ms-msdt',
  'search-ms',
  'shell',
  'cmd',
  'powershell',
])

const PROVIDER_KIND = /^[a-z][a-z0-9+.-]*$/
const TITLE_LIMIT = 80
const DESCRIPTION_LIMIT = 200
const TARGET_LIMIT = 2048

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

const asTone = (value: unknown): EntryTone | undefined =>
  ENTRY_TONES.find((tone) => tone === value)

const cleanIcon = (value?: string): string => {
  const glyphs = Array.from((value ?? '').trim()).slice(0, 2).join('')
  return glyphs || '↗'
}

const cleanTitle = (value: string): string => value.trim().slice(0, TITLE_LIMIT)

const cleanDescription = (value?: string): string => (value ?? '').trim().slice(0, DESCRIPTION_LIMIT)

export interface ParsedTarget {
  target: string
  host: string
  scheme: string
}

/**
 * 入口地址的唯一入口。允许任意能唤起软件的 URL / Deep Link，但拒绝会在
 * 浏览器或 WebView 里执行脚本、或绕过「软件入口」语义的协议。
 */
export function normalizeTarget(raw: string): ParsedTarget {
  const original = raw.trim()
  if (!original) throw new EntryError('地址不能为空', 'invalid_url')
  if (original.length > TARGET_LIMIT) throw new EntryError('地址太长', 'invalid_url')
  if (/[\u0000-\u001f\u007f]/.test(original)) throw new EntryError('地址包含控制字符', 'invalid_url')

  const explicitScheme = /^([a-z][a-z0-9+.-]*):/i.exec(original)?.[1]?.toLowerCase()
  // 像 localhost:3000 这种是主机 + 端口，不是协议，按网页地址补全。
  const looksLikeHostPort = !original.includes('://') && /^[a-z0-9.-]+:\d+(\/|$)/i.test(original)
  let target = original
  let scheme = explicitScheme
  if (!scheme || looksLikeHostPort) {
    target = `https://${original}`
    scheme = 'https'
  }

  if (!scheme) throw new EntryError('地址缺少协议', 'invalid_url')
  if (BLOCKED_SCHEMES.has(scheme)) {
    throw new EntryError(`不支持这个入口协议：${scheme}:`, 'blocked_scheme')
  }

  if (scheme === 'http' || scheme === 'https') {
    let url: URL
    try {
      url = new URL(target)
    } catch {
      throw new EntryError('网页地址格式不正确', 'invalid_url')
    }
    if (!url.hostname) throw new EntryError('网页地址缺少主机名', 'invalid_url')
    return { target: url.toString(), host: url.hostname.replace(/^www\./i, ''), scheme }
  }

  if (scheme === 'mailto' || scheme === 'tel') {
    if (!target.slice(scheme.length + 1).trim()) {
      throw new EntryError(`${scheme}: 入口缺少内容`, 'invalid_url')
    }
    return { target, host: scheme, scheme }
  }

  // 自定义协议必须显式写成 app://…，避免把 Windows 路径之类的文本误当入口。
  if (!target.toLowerCase().startsWith(`${scheme}://`)) {
    throw new EntryError('自定义协议请写成 app://… 的形式', 'invalid_url')
  }
  if (target.length <= scheme.length + 3) throw new EntryError('入口地址缺少目标', 'invalid_url')
  return { target, host: `${scheme}://`, scheme }
}

export function hostOfAction(action: EntryAction): string {
  if (action.kind !== URL_PROVIDER_KIND || typeof action.url !== 'string') return ''
  try {
    return normalizeTarget(action.url).host
  } catch {
    return ''
  }
}

const normalizeAction = (raw: EntryAction): EntryAction => {
  const kind = asString(raw.kind)?.toLowerCase()
  if (!kind || !PROVIDER_KIND.test(kind)) {
    throw new EntryError('入口缺少合法的类型', 'invalid_action')
  }
  if (kind === URL_PROVIDER_KIND) {
    if (typeof raw.url !== 'string') throw new EntryError('网址入口缺少地址', 'invalid_url')
    const parsed = normalizeTarget(raw.url)
    return { ...raw, kind, url: parsed.target }
  }
  return { ...raw, kind }
}

export function entryViewOf(id: NodeId, node: Node): EntryView | null {
  if (node.type !== ENTRY_NODE_TYPE) return null
  const state = asRecord(node.state?.[ENTRY_STATE_KEY])
  const rawAction = asRecord(state.action)
  const kind = asString(rawAction.kind)?.toLowerCase()
  if (!kind || !PROVIDER_KIND.test(kind)) return null

  const action: EntryAction = { ...rawAction, kind }
  const title = typeof node.label === 'string' && node.label.trim() ? node.label.trim() : '入口'
  return {
    id,
    title,
    icon: cleanIcon(asString(state.icon)),
    tone: asTone(state.tone) ?? 'accent',
    description: cleanDescription(asString(state.description)),
    action,
    host: hostOfAction(action),
  }
}

const randomId = (): string => globalThis.crypto.randomUUID().slice(0, 8)

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean =>
  a.x < b.x + b.w + 16 &&
  a.x + a.w + 16 > b.x &&
  a.y < b.y + b.h + 16 &&
  a.y + a.h + 16 > b.y

export class EntryServiceImpl extends Service implements EntryService {
  private readonly providerRegistry = new Map<string, EntryProvider>()

  constructor(
    ctx: Context,
    private readonly workspace: Workspace,
    private readonly ui: UI,
  ) {
    super(ctx, 'entries')
    this.registerProvider({
      kind: URL_PROVIDER_KIND,
      label: '网址 / Deep Link',
      async open(action) {
        if (typeof action.url !== 'string') throw new EntryError('网址入口缺少地址', 'invalid_url')
        const parsed = normalizeTarget(action.url)
        await ctx.external.open(parsed.target)
      },
    })
  }

  registerProvider(provider: EntryProvider): () => void {
    if (!PROVIDER_KIND.test(provider.kind)) {
      throw new EntryError(`入口类型必须匹配 ${PROVIDER_KIND}：${provider.kind}`)
    }
    if (!provider.label.trim()) throw new EntryError(`入口类型缺少名称：${provider.kind}`)
    if (this.providerRegistry.has(provider.kind)) {
      throw new EntryError(`入口类型重复注册：${provider.kind}`)
    }
    this.providerRegistry.set(provider.kind, provider)
    return () => {
      if (this.providerRegistry.get(provider.kind) === provider) this.providerRegistry.delete(provider.kind)
    }
  }

  providers(): EntryProviderInfo[] {
    return [...this.providerRegistry.values()].map((provider) => ({
      kind: provider.kind,
      label: provider.label,
    }))
  }

  list(): EntryView[] {
    const views: EntryView[] = []
    for (const node of Object.values(this.workspace.doc().nodes)) {
      const view = entryViewOf(node.id, node)
      if (view) views.push(view)
    }
    return views
  }

  get(id: NodeId): EntryView | null {
    const node = this.workspace.doc().nodes[id]
    return node ? entryViewOf(id, node) : null
  }

  private requireProvider(kind: string): EntryProvider {
    return (
      this.providerRegistry.get(kind) ??
      (() => {
        throw new EntryError(`入口类型尚未注册：${kind}`, 'provider_missing')
      })()
    )
  }

  async add(draft: EntryDraft): Promise<EntryView> {
    const action = normalizeAction(draft.action)
    this.requireProvider(action.kind)
    const host = hostOfAction(action)
    const title = cleanTitle(draft.title) || host || '入口'
    if (!title) throw new EntryError('入口名称不能为空', 'invalid_entry')
    const nodeId = `entry-${randomId()}`
    const node: Node = {
      id: nodeId,
      type: ENTRY_NODE_TYPE,
      label: title,
      placement: { ...this.nextPlacement(), ...ENTRY_CARD_SIZE },
      state: {
        [ENTRY_STATE_KEY]: {
          icon: cleanIcon(draft.icon),
          tone: draft.tone ?? 'accent',
          ...(draft.description?.trim() ? { description: cleanDescription(draft.description) } : {}),
          action,
        },
      },
    }
    await this.workspace.apply({ op: 'place', node, parent: this.workspace.doc().root })
    const created = this.get(nodeId)
    if (!created) throw new EntryError('入口节点创建失败')
    return created
  }

  async update(id: NodeId, patch: EntryPatch): Promise<EntryView> {
    const current = this.get(id)
    if (!current) throw new EntryError('入口不存在', 'not_found')
    const action = patch.action ? normalizeAction(patch.action) : current.action
    const providerChanged = patch.action !== undefined && action.kind !== current.action.kind
    if (providerChanged) this.requireProvider(action.kind)
    const title = patch.title === undefined ? current.title : cleanTitle(patch.title)
    if (!title) throw new EntryError('入口名称不能为空', 'invalid_entry')
    const icon = patch.icon === undefined ? current.icon : cleanIcon(patch.icon)
    const description = patch.description === undefined ? current.description : cleanDescription(patch.description)
    const tone = patch.tone === undefined ? current.tone : (asTone(patch.tone) ?? current.tone)
    const node = this.workspace.doc().nodes[id]
    if (title !== node?.label) {
      await this.workspace.apply({ op: 'setLabel', id, label: title })
    }
    await this.workspace.apply({
      op: 'setState',
      id,
      role: ENTRY_STATE_KEY,
      patch: {
        icon,
        tone,
        ...(description ? { description } : { description: undefined }),
        action,
      },
    })
    const updated = this.get(id)
    if (!updated) throw new EntryError('入口节点更新失败')
    return updated
  }

  async remove(id: NodeId): Promise<boolean> {
    const node = this.workspace.doc().nodes[id]
    if (!node || node.type !== ENTRY_NODE_TYPE) return false
    await this.workspace.apply({ op: 'remove', id })
    return true
  }

  async open(id: NodeId): Promise<void> {
    const entry = this.get(id)
    if (!entry) throw new EntryError('入口不存在', 'not_found')
    const provider = this.requireProvider(entry.action.kind)
    await provider.open(entry.action)
  }

  private nextPlacement(): Point {
    const doc = this.workspace.doc()
    const root = this.ui.box(doc.root)
    let base: Point
    if (root.w > 0 && root.h > 0) {
      try {
        const camera = this.ui.camera(doc.root)
        base = {
          x: Math.round((root.w / 2 - camera.x) / camera.zoom - ENTRY_CARD_SIZE.w / 2),
          y: Math.round((root.h / 2 - camera.y) / camera.zoom - ENTRY_CARD_SIZE.h / 2),
        }
      } catch {
        base = this.gridPlacement()
      }
    } else {
      base = this.gridPlacement()
    }

    const occupied = Object.values(doc.nodes)
      .map((node) => node.placement)
      .filter(
        (box): box is { x: number; y: number; w: number; h: number } =>
          box !== undefined,
      )
    const candidate = { ...base, ...ENTRY_CARD_SIZE }
    if (!occupied.some((box) => overlaps(box, candidate))) return base
    for (let step = 1; step <= 48; step += 1) {
      const angle = step * 0.9
      const radius = 34 * Math.sqrt(step)
      const point = {
        x: Math.round(base.x + Math.cos(angle) * radius),
        y: Math.round(base.y + Math.sin(angle) * radius),
      }
      if (!occupied.some((box) => overlaps(box, { ...point, ...ENTRY_CARD_SIZE }))) return point
    }
    return base
  }

  private gridPlacement(): Point {
    const count = this.list().length
    return {
      x: 80 + (count % 3) * 300,
      y: 80 + Math.floor(count / 3) * 128,
    }
  }
}

declare module 'cordis' {
  interface Context {
    entries: EntryService
  }
}
