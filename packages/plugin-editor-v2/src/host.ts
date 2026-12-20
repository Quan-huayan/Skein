import type { NoteService } from '@skein/plugin-note'
import { titleOfPath } from '@skein/plugin-note'
import type {
  Draft,
  NoteAssets,
  NoteHost,
  NoteSaveOptions,
  NoteView,
} from '@skein/plugin-text/contract'
import type { Hash, NodeRecord } from '@skein/protocol'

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

const notePath = (record: NodeRecord): string | null => {
  if (record.owner !== 'note' || record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) {
    return null
  }
  const data = record.data as Record<string, unknown>
  return typeof data.path === 'string' && data.path.trim() ? data.path.trim() : null
}

/**
 * 把 v2 note 服务适配成旧 editor 会话需要的 NoteHost。
 * 会话本身不碰 fs；历史 / 草稿 / 附件都由 note 插件负责。
 */
export class NoteHostAdapter implements NoteHost {
  private readonly cache = new Map<string, NoteView>()

  constructor(private readonly notes: NoteService) {}

  async prime(id: string): Promise<void> {
    const record = this.notes.get(id)
    const path = record ? notePath(record) : null
    if (!record || !path) {
      this.cache.delete(id)
      return
    }
    const doc = await this.notes.read(id).catch(() => null)
    const source = doc?.source ?? ''
    this.cache.set(id, {
      id,
      path,
      title: headingOf(source) ?? titleOfPath(path),
      excerpt: excerptOf(source),
      source,
      missing: doc === null,
    })
  }

  note(id: string): NoteView | undefined {
    return this.cache.get(id)
  }

  pathOf(id: string): string | undefined {
    return this.cache.get(id)?.path
  }

  async create(options: { title?: string; source?: string } = {}): Promise<{ id: string; path: string }> {
    const title = options.title?.trim() || '未命名'
    const source = options.source ?? `# ${title}\n\n`
    const record = await this.notes.create({ title, source })
    await this.prime(record.id)
    const path = notePath(record) ?? `notes/${title}.md`
    return { id: record.id, path }
  }

  async readNote(id: string): Promise<{ source: string; hash: Hash } | null> {
    return this.notes.read(id)
  }

  async saveNote(
    id: string,
    source: string,
    baseHash?: Hash,
    options?: NoteSaveOptions,
  ): Promise<Hash> {
    const hash = await this.notes.save(id, source, baseHash, options)
    const record = this.notes.get(id)
    const path = record ? notePath(record) : null
    if (path) {
      this.cache.set(id, {
        id,
        path,
        title: headingOf(source) ?? titleOfPath(path),
        excerpt: excerptOf(source),
        source,
        missing: false,
      })
    }
    return hash
  }

  resolveLink(target: string): string | undefined {
    return this.notes.resolveLink(target)
  }

  embedHtml(_target: string, _depth?: number): string | null {
    return null
  }

  embed(target: string, depth?: number): Promise<string | null> {
    return this.notes.embedHtml(target, depth)
  }

  readonly assets: NoteAssets = {
    url: (src) => this.notes.assetUrl(src),
    save: async (file, name) => {
      const path = await this.notes.saveAsset(file, name)
      const alt = (name ?? 'asset').replace(/\.[a-z0-9]{1,8}$/i, '') || 'asset'
      return { path, alt }
    },
    saveAndLink: async (file, options = {}) => {
      const path = await this.notes.saveAsset(file, options.name)
      const alt = (options.name ?? 'asset').replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[[\]]/g, '') || 'asset'
      const image = options.image ?? file.type.startsWith('image/')
      return image ? `![${alt}](${path})` : `[${alt}](${path})`
    },
  }

  readonly drafts = {
    save: (id: string, draft: Draft) => this.notes.saveDraft(id, draft.source, draft.baseHash),
    load: (id: string) => this.notes.draft(id),
    clear: (id: string) => this.notes.clearDraft(id),
  }

  calloutFolded(noteId: string, key: string): boolean | undefined {
    return this.notes.calloutFolded(`${noteId}|${key}`)
  }

  async setCalloutFolded(noteId: string, key: string, folded: boolean): Promise<void> {
    await this.notes.setCalloutFolded(`${noteId}|${key}`, folded)
  }

  historyVersions(id: string): Promise<Array<{ path: string; at: number; size: number }>> {
    return this.notes.historyVersions(id)
  }

  historyRead(path: string): Promise<string | null> {
    return this.notes.historyRead(path)
  }

  restoreHistory(id: string, versionPath: string): Promise<string> {
    return this.notes.restoreHistory(id, versionPath)
  }
}
