import { Service, type Context } from 'cordis'
import type { NodeId, NodeRecord, NodeData, SkeinError } from '@skein/protocol'

export const ENTRY_OWNER = 'entry'
export const ENTRY_PROTOCOL = 'entry'
export const URL_PROVIDER_KIND = 'url'

export const ENTRY_CARD_SIZE = { w: 268, h: 96 } as const

export const ENTRY_TONES = ['accent', 'violet', 'blue', 'green', 'amber', 'rose', 'slate', 'cyan'] as const
export type EntryTone = (typeof ENTRY_TONES)[number]
export type EntryRole = 'card' | 'row' | 'shortcut'

export interface EntryAction {
  kind: string
  [key: string]: unknown
}

export interface EntryProvider {
  kind: string
  label: string
  open(action: EntryAction): Promise<void> | void
}

export interface EntryProviderInfo {
  kind: string
  label: string
}

export interface EntryDraft {
  title?: string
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

export interface EntryData extends Record<string, unknown> {
  kind: 'entry'
  title: string
  icon: string
  tone: EntryTone
  description?: string
  action: EntryAction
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
  add(draft: EntryDraft): EntryView
  update(id: NodeId, patch: EntryPatch): EntryView
  remove(id: NodeId): boolean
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

export const entryData = (record: NodeRecord): EntryData | null => {
  if (record.owner !== ENTRY_OWNER) return null
  const data = asRecord(record.data)
  if (data.kind !== 'entry') return null
  const title = asString(data.title)
  if (!title) return null
  const action = asRecord(data.action)
  const kind = asString(action.kind)?.toLowerCase()
  if (!kind || !PROVIDER_KIND.test(kind)) return null
  return {
    kind: 'entry',
    title: title.slice(0, TITLE_LIMIT),
    icon: cleanIcon(asString(data.icon)),
    tone: asTone(data.tone) ?? 'accent',
    ...(asString(data.description) ? { description: cleanDescription(asString(data.description)) } : {}),
    action: { ...action, kind } as EntryAction,
  }
}

const entryView = (record: NodeRecord, data: EntryData): EntryView => ({
  id: record.id,
  title: data.title,
  icon: data.icon,
  tone: data.tone,
  description: data.description ?? '',
  action: data.action,
  host: hostOfAction(data.action),
})

export class EntryServiceImpl extends Service implements EntryService {
  private readonly providerRegistry = new Map<string, EntryProvider>()

  constructor(ctx: Context) {
    super(ctx, 'entryNodes')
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
    return this.ctx.nodes
      .list(ENTRY_OWNER)
      .flatMap((record) => {
        const data = entryData(record)
        return data ? [entryView(record, data)] : []
      })
  }

  get(id: NodeId): EntryView | null {
    const record = this.ctx.nodes.get(id)
    if (!record) return null
    const data = entryData(record)
    return data ? entryView(record, data) : null
  }

  private requireProvider(kind: string): EntryProvider {
    const provider = this.providerRegistry.get(kind)
    if (!provider) throw new EntryError(`入口类型尚未注册：${kind}`, 'provider_missing')
    return provider
  }

  add(draft: EntryDraft): EntryView {
    const action = normalizeAction(draft.action)
    this.requireProvider(action.kind)
    const host = hostOfAction(action)
    const title = cleanTitle(draft.title ?? '') || host || '入口'
    if (!title) throw new EntryError('入口名称不能为空', 'invalid_entry')
    const data: EntryData = {
      kind: 'entry',
      title,
      icon: cleanIcon(draft.icon),
      tone: draft.tone ?? 'accent',
      ...(draft.description?.trim() ? { description: cleanDescription(draft.description) } : {}),
      action,
    }
    const record = this.ctx.nodes.spawn(ENTRY_OWNER, data as NodeData)
    const view = this.get(record.id)
    if (!view) throw new EntryError('入口节点创建失败')
    return view
  }

  update(id: NodeId, patch: EntryPatch): EntryView {
    const current = this.get(id)
    if (!current) throw new EntryError('入口不存在', 'not_found')
    const action = patch.action ? normalizeAction(patch.action) : current.action
    if (patch.action && action.kind !== current.action.kind) this.requireProvider(action.kind)
    const title = patch.title === undefined ? current.title : cleanTitle(patch.title)
    if (!title) throw new EntryError('入口名称不能为空', 'invalid_entry')
    const icon = patch.icon === undefined ? current.icon : cleanIcon(patch.icon)
    const description = patch.description === undefined ? current.description : cleanDescription(patch.description)
    const tone = patch.tone === undefined ? current.tone : (asTone(patch.tone) ?? current.tone)
    const data: EntryData = {
      kind: 'entry',
      title,
      icon,
      tone,
      ...(description ? { description } : {}),
      action,
    }
    this.ctx.nodes.update(id, ENTRY_OWNER, data as NodeData)
    return this.get(id) ?? (() => {
      throw new EntryError('入口节点更新失败')
    })()
  }

  remove(id: NodeId): boolean {
    const current = this.ctx.nodes.get(id)
    if (!current || !entryData(current)) return false
    return this.ctx.nodes.remove(id, ENTRY_OWNER)
  }

  async open(id: NodeId): Promise<void> {
    const entry = this.get(id)
    if (!entry) throw new EntryError('入口不存在', 'not_found')
    const provider = this.requireProvider(entry.action.kind)
    await provider.open(entry.action)
  }
}

declare module 'cordis' {
  interface Context {
    entryNodes: EntryService
  }
}
