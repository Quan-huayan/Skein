import type { Index, IndexEntry } from '@skein/core-capability-contract'
import type {
  Commands,
  Hash,
  NodeData,
  NodeId,
  NodeRecord,
  Screen,
  Settings,
  Storage,
  StorageEvent,
} from '@skein/protocol'
import type { NodeProtocol, NodeProtocolRole } from '@skein/plugin-protocols'
import type {} from '@skein/plugin-markdown-view'
import { parseBlocks, type ParsedBlock } from '@skein/plugin-text/blocks'
import { renderMarkdown } from '@skein/plugin-text/markdown'
import type { Context } from 'cordis'
import { Service } from 'cordis'

export const NOTE_OWNER = 'note'
export const NOTE_PROTOCOL = 'markdown'

export type NoteRole = 'card' | 'row' | 'shortcut'

export type NoteForm = 'card' | 'compact' | 'node' | 'sticky' | 'folder' | 'preview' | 'cover'

export const NOTE_FORM_ORDER: readonly NoteForm[] = ['card', 'compact', 'node', 'sticky', 'folder', 'preview', 'cover']

export interface NoteData extends Record<string, unknown> {
  kind: 'markdown'
  path: string
  form?: NoteForm
  /** 直接 note → note 边；由协议 connections 声明，workbench 据此绘线。 */
  links?: NodeId[]
}

export interface NoteDocument {
  source: string
  hash: Hash
}

export interface NoteHistoryVersion {
  path: string
  at: number
  size: number
}

export interface NoteDraft {
  source: string
  baseHash: Hash | null
  at: number
}

export interface NoteCreateOptions {
  title?: string
  source?: string
  path?: string
}

export interface NoteSaveOptions {
  forceSnapshot?: boolean
  background?: boolean
}

export interface NoteService {
  /** 扫描 vault 里的 .md 文件，为新增文件 spawn note 节点；返回新增数量。 */
  refresh(): Promise<number>
  list(): NodeRecord[]
  get(id: string): NodeRecord | null
  findByPath(path: string): NodeRecord | null
  /** 供卡片异步读取标题与摘要；按 note id 读 vault 文件。 */
  cardContent(id: string): Promise<{ title: string; excerpt: string } | null>
  open(id: string): Promise<void>
  /** 重命名源文件；只改节点路径，id / 历史 / 草稿不变。 */
  rename(id: string, to: string): Promise<void>
  /** 手动重绑：把节点指向已存在的 .md；校验扩展名、占用与文件存在。外部改名后用。 */
  rebind(id: string, path: string): Promise<void>
  /** 删除源文件、历史、草稿与节点；引用它的 block / relation 由各自插件监听节点删除后清理。 */
  delete(id: string): Promise<void>
  /** 打开删除确认；确认后调用 delete。 */
  confirmDelete(id: string): void
  /** 切换同一笔记在画布上的形态；只改节点数据，不改 Markdown。 */
  setForm(id: string, form: NoteForm): void
  cycleForm(id: string): void
  /** 读当前磁盘内容与 hash。 */
  read(id: string): Promise<NoteDocument | null>
  /** 条件写回：baseHash 不匹配时抛出 conflict；写前给旧内容拍历史快照。 */
  save(id: string, source: string, baseHash?: Hash, options?: NoteSaveOptions): Promise<Hash>
  create(options?: NoteCreateOptions): Promise<NodeRecord>
  historyVersions(id: string): Promise<NoteHistoryVersion[]>
  historyRead(path: string): Promise<string | null>
  restoreHistory(id: string, versionPath: string): Promise<string>
  draft(id: string): Promise<NoteDraft | null>
  saveDraft(id: string, source: string, baseHash: Hash | null): Promise<void>
  clearDraft(id: string): Promise<void>
  assetUrl(src: string): Promise<string | null>
  saveAsset(file: Blob, name?: string): Promise<string>
  resolveLink(target: string): string | undefined
  /** 预览里的 `![[note#heading]]` / `![[note#^id]]` / 图片嵌入；只给预览，不写回 md。 */
  embedHtml(target: string, depth?: number): Promise<string | null>
  calloutFolded(key: string): boolean | undefined
  setCalloutFolded(key: string, folded: boolean): Promise<void>
  setCommands(commands: Commands | undefined): void
}

export const noteData = (record: NodeRecord): NoteData | null => {
  if (record.owner !== NOTE_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  if (data.kind !== 'markdown' || typeof data.path !== 'string' || !data.path.trim()) return null
  const form = typeof data.form === 'string' && NOTE_FORM_ORDER.includes(data.form as NoteForm)
    ? (data.form as NoteForm)
    : undefined
  const links = Array.isArray(data.links)
    ? [...new Set(data.links.filter((link): link is string => typeof link === 'string' && link.length > 0))]
    : undefined
  return {
    kind: 'markdown',
    path: data.path.trim(),
    ...(form ? { form } : {}),
    ...(links && links.length > 0 ? { links } : {}),
  }
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] ?? char)

const blockByRef = (source: string, ref: string): ParsedBlock | null => {
  const wanted = ref.toLowerCase()
  const blocks = parseBlocks(source)
  return (
    blocks.find((block) => block.id?.toLowerCase() === wanted) ??
    blocks.find((block) => block.locator.hash.toLowerCase().startsWith(wanted)) ??
    null
  )
}

const sectionText = (source: string, heading: string): string | null => {
  const lines = source.split(/\r?\n/)
  const wanted = heading.trim().toLowerCase()
  let start = -1
  let level = 0
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^(#{1,6})\s+(.*)$/.exec(lines[index] ?? '')
    if (!match) continue
    if (start < 0 && (match[2] ?? '').trim().toLowerCase() === wanted) {
      start = index
      level = match[1]?.length ?? 1
      continue
    }
    if (start >= 0 && (match[1]?.length ?? 0) <= level) return lines.slice(start, index).join('\n')
  }
  return start >= 0 ? lines.slice(start).join('\n') : null
}

export const titleOfPath = (path: string): string => {
  const file = path.slice(path.lastIndexOf('/') + 1)
  const title = file.replace(/\.md$/i, '').replace(/[_-]+/g, ' ').trim()
  return title || file || '未命名笔记'
}

const CARD_SIZE = { w: 240, h: 150 }
const ROW_SIZE = { w: 360, h: 44 }
const SHORTCUT_SIZE = { w: 180, h: 36 }

const NOTE_FORM_SIZES: Record<NoteForm, { w: number; h: number }> = {
  card: { w: 240, h: 150 },
  compact: { w: 240, h: 56 },
  node: { w: 100, h: 100 },
  sticky: { w: 220, h: 180 },
  folder: { w: 260, h: 140 },
  preview: { w: 380, h: 320 },
  cover: { w: 280, h: 180 },
}

export const NOTE_FORM_LABELS: Record<NoteForm, string> = {
  card: '卡片',
  compact: '紧凑',
  node: '概念节点',
  sticky: '便签',
  folder: '文件夹',
  preview: '预览',
  cover: '封面',
}

const conceptNodeSize = (title: string): { w: number; h: number } => {
  const weight = [...title].reduce((total, char) => total + (/[\u4e00-\u9fff]/.test(char) ? 2 : 1), 0)
  if (weight <= 14) return { w: 100, h: 100 }
  return { w: Math.max(168, Math.min(320, weight * 7 + 40)), h: 48 }
}

const STYLE_ID = 'skein-note-style'
const injectNoteStyle = (): void => {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    .skein-note-card { position: relative; box-sizing: border-box; display: flex; flex-direction: column; gap: 7px;
      width: 100%; height: 100%; padding: 14px 16px; overflow: hidden; color: var(--skein-text, #e8e8e8);
      background: var(--skein-bg-secondary, #262626); border: 1px solid var(--skein-border, #3a3a3a);
      border-radius: var(--skein-radius-m, 8px); box-shadow: var(--skein-shadow-1, 0 1px 2px rgba(0,0,0,.28));
      cursor: grab; transition: border-color .12s ease, background .12s ease; }
    .skein-note-card:hover { border-color: var(--skein-border-strong, #555); background: var(--skein-bg-elevated, #2a2a2a); }
    .skein-note-card-title { color: var(--skein-text, #e8e8e8); font-size: 14px; font-weight: 600; line-height: 1.35;
      letter-spacing: -.005em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-right: 22px; }
    .skein-note-form { position: absolute; top: 7px; right: 7px; z-index: 2; width: 22px; height: 22px; padding: 0;
      color: var(--skein-text-faint, #999); background: transparent; border: 0; border-radius: var(--skein-radius-s, 4px);
      font: 10px/1 var(--skein-font-ui); cursor: pointer; opacity: 0; transition: opacity .12s ease, background .12s ease; }
    .skein-note-card:hover > .skein-note-form, .skein-note-card > .skein-note-form:focus-visible { opacity: 1; }
    .skein-note-form:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
    .skein-note-form-node { align-items: center; justify-content: center; padding: 0 16px; text-align: center;
      border-radius: 999px; background: color-mix(in srgb, var(--skein-accent) 10%, var(--skein-bg-secondary));
      border-color: var(--skein-accent-line); }
    .skein-note-form-node.is-circle { border-radius: 50%; padding: 0 10px; }
    .skein-note-form-node .skein-note-card-title { padding-right: 0; font-size: 14px; white-space: normal; line-height: 1.25;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; text-overflow: clip; overflow-wrap: anywhere; }
    .skein-note-form-node > .skein-note-form { top: 4px; right: 4px; background: var(--skein-bg-secondary); }
    .skein-note-form-compact { flex-direction: row; align-items: center; gap: 8px; padding: 0 14px; }
    .skein-note-form-compact .skein-note-card-excerpt { display: none; }
    .skein-note-form-compact .skein-note-card-title { flex: 1; min-width: 0; padding-right: 20px; }
    .skein-note-form-compact .skein-note-card-path { margin-top: 0; flex: none; max-width: 44%; text-align: right; padding-right: 24px; }
    .skein-note-form-compact > .skein-note-form { top: 50%; right: 8px; margin-top: -11px; }
    .skein-note-form-sticky { background: color-mix(in srgb, var(--skein-warning) 12%, var(--skein-bg-secondary));
      border-color: color-mix(in srgb, var(--skein-warning) 35%, var(--skein-border)); }
    .skein-note-form-sticky:hover { background: color-mix(in srgb, var(--skein-warning) 18%, var(--skein-bg-secondary)); }
    .skein-note-form-folder { border-top: 4px solid var(--skein-accent-line); }
    .skein-note-form-preview .skein-note-card-excerpt { -webkit-line-clamp: 8; font-size: 13px; }
    .skein-note-form-cover { background: linear-gradient(160deg, color-mix(in srgb, var(--skein-accent) 30%, var(--skein-bg-secondary)), var(--skein-bg-secondary) 70%); }
    .skein-note-form-cover .skein-note-card-title { font-size: 16px; }
    .skein-note-card-excerpt { color: var(--skein-text-muted, #b3b3b3); font-size: 12.5px; line-height: 1.55;
      display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; flex: 1; }
    .skein-note-card-path { margin-top: auto; color: var(--skein-text-faint, #999); font: 10.5px/1.4 var(--skein-font-mono, ui-monospace, monospace);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-right: 22px; }
    .skein-note-row { display: flex; align-items: center; gap: 10px; width: 100%; height: 100%; padding: 0 5px; box-sizing: border-box; cursor: pointer; }
    .skein-note-row-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px;
      color: var(--skein-accent, #7c9cff); border: 1px solid color-mix(in srgb, var(--skein-accent, #7c9cff) 40%, transparent);
      border-radius: 7px; background: color-mix(in srgb, var(--skein-accent, #7c9cff) 12%, transparent); font: 650 9px/1 var(--skein-font-mono, monospace); }
    .skein-note-row-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .skein-note-shortcut { display: flex; align-items: center; gap: 7px; width: 100%; height: 100%; padding: 0 9px; box-sizing: border-box;
      overflow: hidden; color: var(--skein-text-muted, #b3b3b3); background: var(--skein-bg-secondary, #262626);
      border: 1px solid var(--skein-border, #3a3a3a); border-radius: var(--skein-radius-m, 10px); font-size: 11.5px; cursor: pointer; }
    .skein-note-shortcut-title { flex: 1; min-width: 0; color: var(--skein-text, #e8e8e8); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .skein-note-shortcut-badge { flex: none; color: var(--skein-accent, #7c9cff); font: 650 9px/1 var(--skein-font-mono, monospace); }
    .skein-note-delete { position: absolute; right: 7px; bottom: 7px; z-index: 2; display: inline-flex; align-items: center;
      justify-content: center; width: 22px; height: 22px; padding: 0; color: var(--skein-text-faint, #999);
      background: transparent; border: 0; border-radius: var(--skein-radius-s, 4px); font: 12px/1 var(--skein-font-ui);
      cursor: pointer; opacity: 0; transition: opacity .12s ease, color .12s ease, background .12s ease; }
    .skein-note-card:hover > .skein-note-delete, .skein-note-card > .skein-note-delete:focus-visible { opacity: .78; }
    .skein-note-delete:hover { color: var(--skein-danger); background: var(--skein-danger-soft); }
    .skein-note-form-compact > .skein-note-delete { top: 50%; right: 32px; bottom: auto; margin-top: -11px; }
    .skein-note-form-compact .skein-note-card-path { padding-right: 50px; }
    .skein-confirm { width: min(400px, calc(100vw - 32px)); padding: 20px; color: var(--skein-text);
      background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
      border-radius: var(--skein-radius-l); box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.55 var(--skein-font-ui); }
    .skein-confirm-title { margin: 0 0 8px; font-size: 16px; font-weight: 650; }
    .skein-confirm-desc { margin: 0 0 18px; color: var(--skein-text-muted); font-size: 12.5px; }
    .skein-confirm-path { color: var(--skein-text); font: 11px/1.5 var(--skein-font-mono); overflow-wrap: anywhere; }
    .skein-confirm-actions { display: flex; justify-content: flex-end; gap: 8px; }
    .skein-confirm-actions button { padding: 6px 13px; border-radius: var(--skein-radius-m);
      font: 12px/1.2 var(--skein-font-ui); cursor: pointer; }
    .skein-confirm-cancel { color: var(--skein-text); background: transparent; border: 1px solid var(--skein-border); }
    .skein-confirm-cancel:hover { background: var(--skein-bg-hover); }
    .skein-confirm-delete { color: var(--skein-bg); background: var(--skein-danger); border: 1px solid var(--skein-danger); }
    .skein-confirm-delete:hover { filter: brightness(1.08); }
  `
  document.head.appendChild(style)
}

const headingOf = (source: string): string | null => {
  const match = /^#\s+(.+?)\s*#*\s*$/m.exec(source)
  const value = match?.[1]?.trim()
  return value || null
}

const excerptOf = (source: string): string =>
  source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+.*$/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[>*_`~#-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)

const renderCard = (node: NodeRecord, data: NoteData, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1], service: NoteService): void => {
  const form = data.form ?? 'card'
  const root = document.createElement('div')
  root.className = `skein-note-card skein-note-form-${form}`
  const title = document.createElement('div')
  title.className = 'skein-note-card-title'
  title.textContent = titleOfPath(data.path)
  const formButton = document.createElement('button')
  formButton.type = 'button'
  formButton.className = 'skein-note-form'
  formButton.title = `切换笔记形态：${NOTE_FORM_LABELS[form]}`
  formButton.setAttribute('aria-label', formButton.title)
  formButton.textContent = '▤'
  formButton.addEventListener('pointerdown', (event) => {
    event.stopPropagation()
    event.preventDefault()
  })
  formButton.addEventListener('click', (event) => {
    event.stopPropagation()
    event.preventDefault()
    service.cycleForm(node.id)
  })
  const removeButton = document.createElement('button')
  removeButton.type = 'button'
  removeButton.className = 'skein-note-delete'
  removeButton.title = `删除笔记：${titleOfPath(data.path)}`
  removeButton.setAttribute('aria-label', removeButton.title)
  removeButton.textContent = '×'
  removeButton.addEventListener('pointerdown', (event) => {
    event.stopPropagation()
    event.preventDefault()
  })
  removeButton.addEventListener('click', (event) => {
    event.stopPropagation()
    event.preventDefault()
    service.confirmDelete(node.id)
  })
  if (form === 'node') {
    const size = conceptNodeSize(title.textContent ?? '')
    if (size.w === size.h) root.classList.add('is-circle')
    root.append(title, formButton, removeButton)
    context.element.replaceChildren(root)
    void service.cardContent(node.id).then((content) => {
      if (content?.title) title.textContent = content.title
    }).catch(() => undefined)
    return
  }
  const excerpt = document.createElement('div')
  excerpt.className = 'skein-note-card-excerpt'
  const path = document.createElement('div')
  path.className = 'skein-note-card-path'
  path.textContent = data.path
  root.append(title, excerpt, path, formButton, removeButton)
  context.element.replaceChildren(root)
  void service.cardContent(node.id).then((content) => {
    if (!content) return
    if (content.title) title.textContent = content.title
    excerpt.textContent = content.excerpt
  }).catch(() => undefined)
}

const renderRow = (node: NodeRecord, data: NoteData, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1], service: NoteService): void => {
  const root = document.createElement('div')
  root.className = 'skein-note-row'
  const badge = document.createElement('div')
  badge.className = 'skein-note-row-icon'
  badge.textContent = 'MD'
  const copy = document.createElement('div')
  copy.className = 'skein-note-row-copy'
  const title = document.createElement('div')
  title.className = 'skein-note-row-title'
  title.textContent = titleOfPath(data.path)
  const path = document.createElement('div')
  path.className = 'skein-note-row-path'
  path.textContent = data.path
  copy.append(title, path)
  root.append(badge, copy)
  context.element.replaceChildren(root)
  void service.cardContent(node.id).then((content) => {
    if (content?.title) title.textContent = content.title
  }).catch(() => undefined)
}

const renderShortcut = (node: NodeRecord, data: NoteData, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1], service: NoteService): void => {
  const root = document.createElement('div')
  root.className = 'skein-note-shortcut'
  const badge = document.createElement('span')
  badge.className = 'skein-note-shortcut-badge'
  badge.textContent = 'MD'
  const title = document.createElement('span')
  title.className = 'skein-note-shortcut-title'
  title.textContent = titleOfPath(data.path)
  root.append(badge, title)
  context.element.replaceChildren(root)
  void service.cardContent(node.id).then((content) => {
    if (content?.title) title.textContent = content.title
  }).catch(() => undefined)
}

const renderRole = (role: NoteRole, service: NoteService): NonNullable<NodeProtocolRole['render']> => (node, context) => {
  const data = noteData(node)
  if (!data) return
  injectNoteStyle()
  if (role === 'card') renderCard(node, data, context, service)
  else if (role === 'row') renderRow(node, data, context, service)
  else renderShortcut(node, data, context, service)
}

const measureCard: NonNullable<NodeProtocolRole['measure']> = (node) => {
  const data = noteData(node)
  const form = data?.form ?? 'card'
  if (form === 'node') return conceptNodeSize(titleOfPath(data?.path ?? '未命名'))
  return NOTE_FORM_SIZES[form]
}

const measureRole = (role: NoteRole): NonNullable<NodeProtocolRole['measure']> => () =>
  role === 'card' ? CARD_SIZE : role === 'row' ? ROW_SIZE : SHORTCUT_SIZE

const measureNoteRole = (role: NoteRole): NonNullable<NodeProtocolRole['measure']> =>
  role === 'card' ? measureCard : measureRole(role)

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const DRAFT_DIR = '.skein/drafts'
const CALLOUT_FILE = '.skein/callouts.json'
const MAX_HISTORY = 50
const HISTORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const SNAPSHOT_GAP_MS = 60_000
const WATCH_DEBOUNCE_MS = 120

const isNotePath = (path: string): boolean =>
  /\.md$/i.test(path) &&
  !path.startsWith('.skein/') &&
  !path.startsWith('.obsidian/') &&
  !path.startsWith('assets/') &&
  !path.startsWith('history/')

const sha256Hex = async (bytes: Uint8Array): Promise<Hash> => {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const fileExtension = (name: string, type: string): string => {
  const match = /\.[a-z0-9]+$/i.exec(name)
  if (match) return match[0].toLowerCase()
  const map: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/svg+xml': '.svg',
  }
  return map[type] ?? '.bin'
}

const safeBase = (title: string): string =>
  title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s._-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64) || 'untitled'

const remoteSrc = (src: string): boolean => /^(https?:)?\/\//i.test(src) || src.startsWith('data:')

export class NoteServiceImpl extends Service implements NoteService {
  private readonly historyLast = new Map<string, number>()
  private readonly assetUrls = new Map<string, string>()
  private commands: Commands | undefined
  private screen: Screen | undefined
  private settings: Settings | undefined
  private index: Index | undefined
  private calloutFolds: Record<string, boolean> | null = null
  private watching = false
  private watchIterator: AsyncIterator<StorageEvent> | null = null
  private readonly pendingEvents = new Map<string, StorageEvent>()
  private debounceTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    ctx: Context,
    private readonly storage: Storage,
  ) {
    super(ctx, 'noteNodes')
  }

  async refresh(): Promise<number> {
    const entries = await this.storage.list('').catch(() => [])
    const existing = new Set<string>()
    for (const record of this.ctx.nodes.list(NOTE_OWNER)) {
      const data = noteData(record)
      if (data) existing.add(data.path)
    }
    let created = 0
    for (const entry of entries) {
      const path = entry.path.replace(/^\/+/, '')
      if (!isNotePath(path) || existing.has(path)) continue
      this.ctx.nodes.spawn(NOTE_OWNER, { kind: 'markdown', path } satisfies NoteData as NodeData)
      existing.add(path)
      created += 1
    }
    return created
  }

  list(): NodeRecord[] {
    return this.ctx.nodes
      .list(NOTE_OWNER)
      .filter((record) => noteData(record) !== null)
      .sort((a, b) => (noteData(a)?.path ?? '').localeCompare(noteData(b)?.path ?? ''))
  }

  get(id: string): NodeRecord | null {
    return this.ctx.nodes.get(id)
  }

  findByPath(path: string): NodeRecord | null {
    return this.list().find((record) => noteData(record)?.path === path) ?? null
  }

  async cardContent(id: string): Promise<{ title: string; excerpt: string } | null> {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!data) return null
    const file = await this.storage.read(data.path).catch(() => null)
    const source = file ? new TextDecoder().decode(file.bytes) : ''
    return { title: headingOf(source) ?? titleOfPath(data.path), excerpt: excerptOf(source) }
  }

  private hasCommand(plugin: string, name: string): boolean {
    return this.commands?.list().some((ref) => ref.plugin === plugin && ref.name === name) ?? false
  }

  async open(id: string): Promise<void> {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!data) return
    // note 只依赖通用的命令能力；编辑器 / 阅读器谁提供 text.open 由组合决定。
    if (this.hasCommand('text', 'open')) {
      await this.commands?.run({ plugin: 'text', name: 'open', args: { id } })
      return
    }
    const content = await this.cardContent(id)
    await this.ctx.markdownView.open(content?.title ?? titleOfPath(data.path), data.path, { editable: true })
  }

  setForm(id: string, form: NoteForm): void {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!record || !data) throw new Error(`未知笔记：${id}`)
    if (!NOTE_FORM_ORDER.includes(form)) throw new Error(`未知笔记形态：${form}`)
    this.ctx.nodes.update(id, NOTE_OWNER, { ...data, form } as unknown as NodeData)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { node: id } }))
    }
  }

  cycleForm(id: string): void {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!data) return
    const index = NOTE_FORM_ORDER.indexOf(data.form ?? 'card')
    const next = NOTE_FORM_ORDER[(index + 1) % NOTE_FORM_ORDER.length] ?? 'card'
    this.setForm(id, next)
  }

  setCommands(commands: Commands | undefined): void {
    this.commands = commands
  }

  setScreen(screen: Screen | undefined): void {
    this.screen = screen
  }

  setSettings(settings: Settings | undefined): void {
    this.settings = settings
  }

  setIndex(index: Index | undefined): void {
    this.index = index
  }

  /** 新建笔记的默认形态：设置缺省或非法时回退 card。 */
  private async defaultForm(): Promise<NoteForm> {
    const value = await this.settings?.get<unknown>('note.defaultForm').catch(() => undefined)
    return typeof value === 'string' && NOTE_FORM_ORDER.includes(value as NoteForm)
      ? (value as NoteForm)
      : 'card'
  }

  /** 内容索引：key=节点 id；文件缺失时清掉旧条目。缺 index 时静默跳过。 */
  private async syncIndex(id: string): Promise<void> {
    const index = this.index
    if (!index) return
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!data) return
    const file = await this.storage.read(data.path).catch(() => null)
    if (!file) {
      await index.delete([id]).catch(() => undefined)
      return
    }
    const source = decoder.decode(file.bytes)
    const title = headingOf(source) ?? titleOfPath(data.path)
    const entry: IndexEntry = {
      key: id,
      kind: 'note',
      title,
      text: `${title}\n${source}`,
      meta: { path: data.path },
    }
    await index.put([entry]).catch((error: unknown) => this.ctx.logger.warn('写内容索引失败', error))
  }

  /** 启动全量对齐：全部 note 入索引，文件已丢失的节点清掉旧条目。 */
  async refreshIndex(): Promise<void> {
    const index = this.index
    if (!index) return
    const entries: IndexEntry[] = []
    const stale: string[] = []
    for (const record of this.ctx.nodes.list(NOTE_OWNER)) {
      const data = noteData(record)
      if (!data) continue
      const file = await this.storage.read(data.path).catch(() => null)
      if (!file) {
        stale.push(record.id)
        continue
      }
      const source = decoder.decode(file.bytes)
      const title = headingOf(source) ?? titleOfPath(data.path)
      entries.push({
        key: record.id,
        kind: 'note',
        title,
        text: `${title}\n${source}`,
        meta: { path: data.path },
      })
    }
    await index.put(entries).catch((error: unknown) => this.ctx.logger.warn('写内容索引失败', error))
    if (stale.length > 0) await index.delete(stale).catch(() => undefined)
  }

  private async deleteIndex(id: string): Promise<void> {
    await this.index?.delete([id]).catch(() => undefined)
  }

  private emitChanged(detail: Record<string, unknown>): void {
    if (typeof window === 'undefined') return
    window.dispatchEvent(new CustomEvent('skein:content-changed', { detail }))
  }

  /** 订阅 storage 变更；外部新增 / 修改 / 删除 / 重命名都要反映到 note 节点。 */
  startWatch(): void {
    if (this.watching) return
    this.watching = true
    const iterator = this.storage.watch('**')[Symbol.asyncIterator]()
    this.watchIterator = iterator
    void (async () => {
      while (this.watching) {
        let next: IteratorResult<StorageEvent>
        try {
          next = await iterator.next()
        } catch (error) {
          this.ctx.logger.warn('storage 监听中断', error)
          break
        }
        if (next.done) break
        this.enqueueStorageEvent(next.value)
      }
    })()
  }

  /** 停止监听：插件 dispose 时由 effect 调用。 */
  async stopWatch(): Promise<void> {
    this.watching = false
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    this.pendingEvents.clear()
    const iterator = this.watchIterator
    this.watchIterator = null
    await iterator?.return?.()
  }

  private enqueueStorageEvent(event: StorageEvent): void {
    const relevant =
      event.type === 'rename' ? isNotePath(event.from) || isNotePath(event.to) : isNotePath(event.path)
    if (!relevant) return
    const key = event.type === 'rename' ? `rename:${event.from}` : `${event.type}:${event.path}`
    this.pendingEvents.set(key, event)
    // 防抖：同一窗口内的事件合并处理，避免外部连写把画布打散。
    if (this.debounceTimer !== null) return
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      void this.flushPendingEvents()
    }, WATCH_DEBOUNCE_MS)
  }

  private async flushPendingEvents(): Promise<void> {
    const events = [...this.pendingEvents.values()]
    this.pendingEvents.clear()
    for (const event of events) {
      try {
        await this.handleStorageEvent(event)
      } catch (error) {
        this.ctx.logger.warn('处理外部文件变更失败', error)
      }
    }
  }

  private async handleStorageEvent(event: StorageEvent): Promise<void> {
    if (event.type === 'rename') {
      const { from, to } = event
      if (!isNotePath(from)) return
      const record = this.findByPath(from)
      if (!record) {
        // 旧路径没有节点（外部新建后马上改名）：按新路径补节点。
        await this.handleExternalArrive(to)
        return
      }
      if (!isNotePath(to)) return
      const data = noteData(record)
      const conflict = this.findByPath(to)
      if (!data || (conflict && conflict.id !== record.id)) return
      // 只改 path：节点 id / form / links / 画布位置都不动。
      this.ctx.nodes.update(record.id, NOTE_OWNER, { ...data, path: to } as unknown as NodeData)
      this.emitChanged({ node: record.id, path: to })
      await this.syncIndex(record.id)
      return
    }
    const path = event.path ?? ''
    if (!isNotePath(path)) return
    const record = this.findByPath(path)
    if (event.type === 'delete') {
      // 用户画布节点不删：触发内容刷新后按缺失占位显示。
      if (!record) return
      this.emitChanged({ node: record.id, path })
      await this.deleteIndex(record.id)
      return
    }
    if (record) {
      this.emitChanged({ node: record.id, path })
      await this.syncIndex(record.id)
      return
    }
    await this.handleExternalArrive(path)
  }

  private async handleExternalArrive(path: string): Promise<void> {
    if (!isNotePath(path) || this.findByPath(path)) return
    const form = await this.defaultForm()
    this.ctx.nodes.spawn(NOTE_OWNER, { kind: 'markdown', path, form } satisfies NoteData as NodeData)
    this.emitChanged({ path })
    await this.syncIndexByPath(path)
  }

  private async syncIndexByPath(path: string): Promise<void> {
    const record = this.findByPath(path)
    if (record) await this.syncIndex(record.id)
  }

  async rename(id: string, to: string): Promise<void> {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!record || !data) throw new Error(`未知笔记：${id}`)
    const next = to.trim().replace(/\\/g, '/').replace(/^\/+/, '')
    if (!next || !next.toLowerCase().endsWith('.md')) throw new Error('目标必须是 .md 文件')
    if (next === data.path) return
    const existing = this.findByPath(next)
    if (existing && existing.id !== id) throw new Error(`目标路径已被占用：${next}`)
    if (await this.storage.read(next).catch(() => null)) throw new Error(`目标路径已被占用：${next}`)
    await this.storage.rename(data.path, next)
    this.ctx.nodes.update(id, NOTE_OWNER, { ...data, path: next } as unknown as NodeData)
    await this.syncIndex(id)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { node: id, path: next } }))
    }
  }

  async rebind(id: string, path: string): Promise<void> {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!record || !data) throw new Error(`未知笔记：${id}`)
    const next = path.trim().replace(/\\/g, '/').replace(/^\/+/, '')
    if (!next || !next.toLowerCase().endsWith('.md')) throw new Error('目标必须是 .md 文件')
    if (next === data.path) return
    const existing = this.findByPath(next)
    if (existing && existing.id !== id) throw new Error(`目标路径已被占用：${next}`)
    if (!(await this.storage.read(next).catch(() => null))) throw new Error(`目标文件不存在：${next}`)
    this.ctx.nodes.update(id, NOTE_OWNER, { ...data, path: next } as unknown as NodeData)
    await this.syncIndex(id)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { node: id, path: next } }))
    }
  }

  async delete(id: string): Promise<void> {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!record || !data) throw new Error(`未知笔记：${id}`)
    // 先让持有该笔记视图的编辑器关闭，避免删除文件后缓冲区再把它写回来。
    if (this.hasCommand('text', 'close')) {
      await this.commands?.run({ plugin: 'text', name: 'close', args: { id } }).catch(() => undefined)
    }
    await this.storage.delete(data.path).catch(() => undefined)
    const versions = await this.historyVersions(id).catch(() => [])
    await Promise.all(versions.map((version) => this.storage.delete(version.path).catch(() => undefined)))
    await this.clearDraft(id)
    this.ctx.nodes.remove(id, NOTE_OWNER)
    await this.deleteIndex(id)
    for (const candidate of [...this.ctx.nodes.list(NOTE_OWNER)]) {
      const note = noteData(candidate)
      if (note?.links?.includes(id)) {
        this.ctx.nodes.update(candidate.id, NOTE_OWNER, {
          ...note,
          links: note.links.filter((link) => link !== id),
        } as unknown as NodeData)
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { note: id } }))
      window.dispatchEvent(new CustomEvent('skein:note-deleted', { detail: { id } }))
    }
  }

  confirmDelete(id: string): void {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!record || !data) {
      this.screen?.toast('笔记不存在')
      return
    }
    if (!this.screen) {
      void this.delete(id)
      return
    }
    const overlay = this.screen.overlay({
      label: '删除笔记',
      className: 'skein-confirm-backdrop',
      closeOnBackdrop: true,
    })
    const panel = document.createElement('div')
    panel.className = 'skein-confirm'
    panel.setAttribute('role', 'alertdialog')
    const title = document.createElement('h2')
    title.className = 'skein-confirm-title'
    title.textContent = '删除笔记？'
    const description = document.createElement('p')
    description.className = 'skein-confirm-desc'
    description.textContent = '会删除源文件、历史快照和草稿，并移除画布上引用它的卡片、视图、块和连接。此操作不能撤销。'
    const pathLine = document.createElement('p')
    pathLine.className = 'skein-confirm-desc'
    const pathCode = document.createElement('span')
    pathCode.className = 'skein-confirm-path'
    pathCode.textContent = data.path
    pathLine.append(pathCode)
    const actions = document.createElement('div')
    actions.className = 'skein-confirm-actions'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'skein-confirm-cancel'
    cancel.textContent = '取消'
    cancel.addEventListener('click', () => overlay.close())
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'skein-confirm-delete'
    remove.textContent = '删除'
    remove.addEventListener('click', () => {
      overlay.close()
      void this.delete(id)
        .then(() => this.screen?.toast('已删除笔记'))
        .catch((error: unknown) => this.screen?.toast(error instanceof Error ? error.message : '删除失败'))
    })
    actions.append(cancel, remove)
    panel.append(title, description, pathLine, actions)
    overlay.element.append(panel)
  }

  async read(id: string): Promise<NoteDocument | null> {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!data) return null
    const file = await this.storage.read(data.path).catch(() => null)
    if (!file) return null
    return { source: decoder.decode(file.bytes), hash: file.hash }
  }

  async create(options: NoteCreateOptions = {}): Promise<NodeRecord> {
    const title = options.title?.trim() || '未命名'
    let path = options.path?.trim().replace(/^\/+/, '') || `notes/${safeBase(title)}.md`
    if (!path.toLowerCase().endsWith('.md')) path += '.md'
    if (await this.storage.read(path).catch(() => null)) {
      const stem = path.replace(/\.md$/i, '')
      path = `${stem}-${globalThis.crypto.randomUUID().slice(0, 8)}.md`
    }
    const source = options.source ?? `# ${title}\n\n`
    await this.storage.write(path, encoder.encode(source))
    const form = await this.defaultForm()
    const record = this.ctx.nodes.spawn(
      NOTE_OWNER,
      { kind: 'markdown', path, form } satisfies NoteData as NodeData,
    )
    await this.syncIndex(record.id)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { path } }))
    }
    return record
  }

  private async snapshot(id: string, bytes: Uint8Array, hash: Hash, force: boolean): Promise<void> {
    const now = Date.now()
    const last = this.historyLast.get(id) ?? 0
    if (!force && now - last < SNAPSHOT_GAP_MS) return
    const dir = `history/${id}`
    const path = `${dir}/${now}-${hash.slice(0, 8)}.md`
    try {
      if (!(await this.storage.read(path).catch(() => null))) {
        await this.storage.write(path, bytes)
      }
      this.historyLast.set(id, now)
      const versions = await this.historyVersions(id)
      const remove = versions.filter(
        (version, index) => index >= MAX_HISTORY || now - version.at > HISTORY_MAX_AGE_MS,
      )
      await Promise.all(remove.map((version) => this.storage.delete(version.path).catch(() => undefined)))
    } catch (error) {
      this.ctx.logger.warn('写历史快照失败', error)
    }
  }

  async save(
    id: string,
    source: string,
    baseHash?: Hash,
    options: NoteSaveOptions = {},
  ): Promise<Hash> {
    const record = this.ctx.nodes.get(id)
    const data = record ? noteData(record) : null
    if (!data) throw new Error(`未知笔记：${id}`)
    const current = await this.storage.read(data.path).catch(() => null)
    if (!current) throw new Error('文件已被删除，未写回')
    if (baseHash !== undefined && baseHash !== current.hash) {
      const error = new Error('写入冲突：文件已被外部修改') as Error & { code: string }
      error.code = 'conflict'
      throw error
    }
    await this.snapshot(id, current.bytes, current.hash, options.forceSnapshot === true)
    const result = await this.storage.write(data.path, encoder.encode(source), {
      expectedHash: current.hash,
    })
    await this.clearDraft(id)
    await this.syncIndex(id)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { path: data.path } }))
    }
    return result.hash
  }

  async historyVersions(id: string): Promise<NoteHistoryVersion[]> {
    const entries = await this.storage.list(`history/${id}/`).catch(() => [])
    return entries
      .filter((entry) => entry.path.endsWith('.md'))
      .map((entry) => {
        const name = entry.path.split('/').at(-1) ?? ''
        const timestamp = Number(name.split('-')[0])
        return { path: entry.path, at: Number.isFinite(timestamp) ? timestamp : entry.mtime, size: entry.size }
      })
      .sort((a, b) => b.at - a.at)
  }

  async historyRead(path: string): Promise<string | null> {
    const file = await this.storage.read(path).catch(() => null)
    return file ? decoder.decode(file.bytes) : null
  }

  async restoreHistory(id: string, versionPath: string): Promise<string> {
    const source = await this.historyRead(versionPath)
    if (source === null) throw new Error('历史版本已丢失')
    const current = await this.read(id)
    if (!current) throw new Error('当前文件缺失')
    await this.save(id, source, current.hash, { forceSnapshot: true })
    return source
  }

  private draftPath(id: string): string {
    return `${DRAFT_DIR}/${id}.json`
  }

  async draft(id: string): Promise<NoteDraft | null> {
    const file = await this.storage.read(this.draftPath(id)).catch(() => null)
    if (!file) return null
    try {
      const parsed = JSON.parse(decoder.decode(file.bytes)) as Partial<NoteDraft>
      if (typeof parsed.source !== 'string' || typeof parsed.at !== 'number') return null
      return {
        source: parsed.source,
        baseHash: typeof parsed.baseHash === 'string' ? parsed.baseHash : null,
        at: parsed.at,
      }
    } catch {
      return null
    }
  }

  async saveDraft(id: string, source: string, baseHash: Hash | null): Promise<void> {
    const draft: NoteDraft = { source, baseHash, at: Date.now() }
    await this.storage.write(this.draftPath(id), encoder.encode(JSON.stringify(draft))).catch(() => undefined)
  }

  async clearDraft(id: string): Promise<void> {
    await this.storage.delete(this.draftPath(id)).catch(() => undefined)
  }

  async assetUrl(src: string): Promise<string | null> {
    if (remoteSrc(src)) return src
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null
    const file = await this.storage.read(src).catch(() => null)
    if (!file) return null
    const key = `${src}:${file.hash}`
    const cached = this.assetUrls.get(key)
    if (cached) return cached
    const url = URL.createObjectURL(new Blob([file.bytes as unknown as BlobPart]))
    this.assetUrls.set(key, url)
    return url
  }

  async saveAsset(file: Blob, name = 'asset'): Promise<string> {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const hash = await sha256Hex(bytes)
    const now = new Date()
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const path = `assets/${month}/${hash.slice(0, 16)}${fileExtension(name, file.type)}`
    if (!(await this.storage.read(path).catch(() => null))) {
      await this.storage.write(path, bytes)
    }
    return path
  }

  resolveLink(target: string): string | undefined {
    const needle = target.trim().toLowerCase().replace(/\.md$/i, '')
    if (!needle) return undefined
    for (const record of this.list()) {
      const data = noteData(record)
      if (!data) continue
      const pathNoExt = data.path.toLowerCase().replace(/\.md$/i, '')
      if (pathNoExt === needle || pathNoExt.endsWith(`/${needle}`)) return record.id
      if (titleOfPath(data.path).toLowerCase() === needle) return record.id
    }
    return undefined
  }

  async embedHtml(target: string, depth = 0): Promise<string | null> {
    if (depth > 3) return '<span class="skein-md-embed-note">…</span>'
    if (/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(target)) {
      const name = target.split('/').at(-1) ?? ''
      return `<img data-vault-src="${escapeHtml(target)}" alt="${escapeHtml(name)}" loading="lazy" class="skein-md-image skein-md-embed-image" />`
    }
    const [link = '', fragment = ''] = target.split('#')
    const id = this.resolveLink(link || target)
    if (!id) return null
    const doc = await this.read(id)
    if (!doc) return null
    const content = await this.cardContent(id).catch(() => null)
    const title = content?.title || '未命名笔记'
    if (fragment.startsWith('^')) {
      const ref = fragment.slice(1).trim()
      const block = blockByRef(doc.source, ref)
      if (!block) return `<div class="skein-md-embed-block is-missing">块已失效：${escapeHtml(ref)}</div>`
      return `<div class="skein-md-embed-block" data-embed-block="${escapeHtml(ref)}" data-callout-scope="${escapeHtml(id)}">${renderMarkdown(block.text)}</div>`
    }
    let source = doc.source
    if (fragment.trim()) source = sectionText(source, fragment.trim()) ?? source
    return `<div class="skein-md-embed-note" data-embed-note="${escapeHtml(id)}" data-callout-scope="${escapeHtml(id)}"><div class="skein-md-embed-title">${escapeHtml(title)}</div>${renderMarkdown(source)}</div>`
  }

  async loadCallouts(): Promise<void> {
    const file = await this.storage.read(CALLOUT_FILE).catch(() => null)
    try {
      const parsed = file ? (JSON.parse(decoder.decode(file.bytes)) as Record<string, unknown>) : {}
      this.calloutFolds = Object.fromEntries(
        Object.entries(parsed).filter((entry): entry is [string, boolean] => entry[1] === true || entry[1] === false),
      )
    } catch {
      this.calloutFolds = {}
    }
  }

  calloutFolded(key: string): boolean | undefined {
    return this.calloutFolds?.[key]
  }

  async setCalloutFolded(key: string, folded: boolean): Promise<void> {
    this.calloutFolds = { ...(this.calloutFolds ?? {}), [key]: folded }
    await this.storage.write(CALLOUT_FILE, encoder.encode(JSON.stringify(this.calloutFolds))).catch(() => undefined)
  }
}

const noteConnections = (node: NodeRecord): Array<{ from: NodeId; to: NodeId }> => {
  const data = noteData(node)
  if (!data?.links) return []
  return data.links.map((to) => ({ from: node.id, to }))
}

const noteProtocol = (service: NoteService): NodeProtocol => ({
  id: NOTE_PROTOCOL,
  label: 'Markdown',
  roles: {
    card: {
      measure: measureNoteRole('card'),
      render: renderRole('card', service),
      a11y: (node) => ({ label: `笔记：${titleOfPath(noteData(node)?.path ?? '')}`, role: 'article' }),
      activate: (node) => service.open(node.id),
      connections: noteConnections,
    },
    row: {
      measure: measureNoteRole('row'),
      render: renderRole('row', service),
      a11y: (node) => ({ label: `笔记：${titleOfPath(noteData(node)?.path ?? '')}`, role: 'listitem' }),
      activate: (node) => service.open(node.id),
      connections: noteConnections,
    },
    shortcut: {
      measure: measureNoteRole('shortcut'),
      render: renderRole('shortcut', service),
      a11y: (node) => ({ label: `打开笔记：${titleOfPath(noteData(node)?.path ?? '')}`, role: 'button' }),
      activate: (node) => service.open(node.id),
      connections: noteConnections,
    },
  },
})

export const name = 'note'
export const inject = ['nodes', 'protocols', 'storage', 'markdownView']

export async function apply(ctx: Context): Promise<void> {
  const service = new NoteServiceImpl(ctx, ctx.storage)
  ctx.protocols.registerOwner({
    id: NOTE_OWNER,
    resolve(node) {
      return node.owner === NOTE_OWNER && noteData(node) ? NOTE_PROTOCOL : null
    },
  })
  ctx.protocols.registerProtocol(NOTE_OWNER, noteProtocol(service))
  await service.refresh()
  await service.loadCallouts()
  service.startWatch()
  ctx.effect(() => () => service.stopWatch())
  ctx.inject(['settings'], (sub) => {
    service.setSettings(sub.settings)
    sub.effect(() => () => service.setSettings(undefined))
    sub.effect(() =>
      sub.settings.section({
        id: 'note',
        title: '笔记',
        description: '新建笔记的默认形态。',
        items: [
          {
            key: 'note.defaultForm',
            label: '新笔记默认形态',
            description: '新建笔记在画布上使用的默认形态；不会改写已有节点。',
            kind: 'select',
            default: 'card',
            options: NOTE_FORM_ORDER.map((form) => ({ value: form, label: NOTE_FORM_LABELS[form] })),
          },
        ],
      }),
    )
  })
  // index 由 meta 插件提供；缺它时静默跳过，出现时补一次全量对齐。
  ctx.inject(['index'], (sub) => {
    service.setIndex(sub.index)
    sub.effect(() => () => service.setIndex(undefined))
    void service.refreshIndex()
  })
  ctx.inject(['screen'], (sub) => {
    const screen = (sub as unknown as { screen?: Screen }).screen
    service.setScreen(screen)
    sub.effect(() => () => service.setScreen(undefined))
  })
  ctx.inject(['commands'], (sub) => {
    service.setCommands(sub.commands)
    sub.effect(() => () => service.setCommands(undefined))
    sub.effect(() =>
      sub.commands.register({ plugin: 'text', name: 'rename' }, async (args) => {
        const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
        const id = typeof record.id === 'string' ? record.id : ''
        const to = typeof record.to === 'string' ? record.to : ''
        if (!id || !to) throw new Error('text.rename 需要 { id, to }')
        await service.rename(id, to)
      }),
    )
    sub.effect(() =>
      sub.commands.register({ plugin: 'text', name: 'delete' }, async (args) => {
        const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
        const id = typeof record.id === 'string' ? record.id : ''
        if (!id) throw new Error('text.delete 需要 { id }')
        if (record.confirm !== true) {
          service.confirmDelete(id)
          return
        }
        await service.delete(id)
      }),
    )
    sub.effect(() =>
      sub.commands.register({ plugin: 'text', name: 'save' }, async (args) => {
        const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
        const id = typeof record.id === 'string' ? record.id : ''
        const source = typeof record.source === 'string' ? record.source : null
        const baseHash = typeof record.baseHash === 'string' ? record.baseHash : undefined
        if (!id || source === null) throw new Error('text.save 需要 { id, source }')
        await service.save(id, source, baseHash)
      }),
    )
    sub.effect(() =>
      sub.commands.register({ plugin: 'text', name: 'form' }, async (args) => {
        const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
        const id = typeof record.id === 'string' ? record.id : ''
        if (!id) throw new Error('text.form 需要 { id }')
        const form = typeof record.form === 'string' ? record.form : ''
        if (!form) {
          service.cycleForm(id)
          return
        }
        if (!NOTE_FORM_ORDER.includes(form as NoteForm)) throw new Error(`未知笔记形态：${form}`)
        service.setForm(id, form as NoteForm)
      }),
    )
    sub.effect(() =>
      sub.commands.register({ plugin: 'text', name: 'rebind' }, async (args) => {
        const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
        const id = typeof record.id === 'string' ? record.id : ''
        const path = typeof record.path === 'string' ? record.path : ''
        if (!id || !path) throw new Error('text.rebind 需要 { id, path }')
        await service.rebind(id, path)
      }),
    )
  })
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    noteNodes: NoteService
  }
}
