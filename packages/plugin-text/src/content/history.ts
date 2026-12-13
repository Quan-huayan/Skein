import type { Context } from 'cordis'
import type { EntityId, Hash, Meta, Storage } from '@skein/protocol'

const MAX_VERSIONS = 50
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const SNAPSHOT_GAP_MS = 60_000

const decoder = new TextDecoder()

export interface Version {
  path: string
  at: number
  size: number
}

export interface Draft {
  source: string
  baseHash: Hash | null
  at: number
}

const dirOf = (id: EntityId): string => `history/${id}`

/**
 * 文件级历史：快照是 vault 里的 Data（`history/<uuid>/…`），索引才可丢。
 * 写入节流：一分钟内最多一版，避免 autosave 把历史刷爆。
 */
export class HistoryStore {
  private readonly last = new Map<EntityId, number>()

  constructor(
    private readonly ctx: Context,
    private readonly storage: Storage,
  ) {}

  async snapshot(id: EntityId, bytes: Uint8Array, hash: Hash, force = false): Promise<void> {
    const now = Date.now()
    const last = this.last.get(id) ?? 0
    if (!force && now - last < SNAPSHOT_GAP_MS) return
    const dir = dirOf(id)
    const path = `${dir}/${now}-${hash.slice(0, 8)}.md`
    try {
      const existing = await this.storage.read(path)
      if (!existing) await this.storage.write(path, bytes)
      this.last.set(id, now)
      await this.prune(id)
    } catch (error) {
      this.ctx.logger.warn('写历史快照失败', error)
    }
  }

  async list(id: EntityId): Promise<Version[]> {
    const entries = await this.storage.list(`${dirOf(id)}/`)
    return entries
      .filter((entry) => entry.path.endsWith('.md'))
      .map((entry) => {
        const name = entry.path.split('/').at(-1) ?? ''
        const timestamp = Number(name.split('-')[0])
        return { path: entry.path, at: Number.isFinite(timestamp) ? timestamp : entry.mtime, size: entry.size }
      })
      .sort((a, b) => b.at - a.at)
  }

  async read(path: string): Promise<string | null> {
    const file = await this.storage.read(path)
    return file ? decoder.decode(file.bytes) : null
  }

  private async prune(id: EntityId): Promise<void> {
    const versions = await this.list(id)
    const now = Date.now()
    const remove = versions.filter((version, index) => index >= MAX_VERSIONS || now - version.at > MAX_AGE_MS)
    await Promise.all(remove.map((version) => this.storage.delete(version.path).catch(() => undefined)))
  }
}

/** 崩溃草稿是 Metadata：坏了只损失一次恢复机会，不影响正文。 */
export class DraftStore {
  constructor(private readonly meta: Meta) {}

  private key(id: EntityId): string {
    return `editor.draft.${id}`
  }

  async save(id: EntityId, draft: Draft): Promise<void> {
    await this.meta.set(this.key(id), draft).catch(() => undefined)
  }

  async load(id: EntityId): Promise<Draft | null> {
    const value = await this.meta.get<Draft>(this.key(id)).catch(() => undefined)
    if (!value || typeof value.source !== 'string' || typeof value.at !== 'number') return null
    return value
  }

  async clear(id: EntityId): Promise<void> {
    await this.meta.delete(this.key(id)).catch(() => undefined)
  }
}
