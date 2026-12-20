import type { VaultHost } from '@skein/host'
import {
  localFs,
  localStore,
  type LocalFsHost,
  type LocalStoreHost,
  type StorageLike,
} from '@skein/host/dev'

const INDEX_KEY = 'skein:vaults:index'
const VERSION = 1

export interface VaultEntry {
  /** 浏览器里是本机生成的稳定 id；Tauri 里是仓库目录的绝对路径。 */
  id: string
  name: string
  /** 只有原生宿主 / 打开文件夹才有真实路径。 */
  path?: string
}

interface VaultIndex {
  version: number
  active: string
  vaults: VaultEntry[]
}

export interface VaultController {
  list(): VaultEntry[]
  current(): VaultEntry
  readonly canOpenFolder: boolean
  activate(id: string): Promise<void>
  create(name: string): Promise<VaultEntry>
  addFolder(path: string): VaultEntry
}

function freshId(): string {
  return `vault-${globalThis.crypto.randomUUID().slice(0, 8)}`
}

function baseName(path: string): string {
  const clean = path.replace(/[\\/]+$/, '')
  const index = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'))
  return clean.slice(index + 1) || '仓库'
}

function readIndex(storage: StorageLike): VaultIndex | null {
  const raw = storage.getItem(INDEX_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<VaultIndex>
    if (parsed.version !== VERSION || typeof parsed.active !== 'string' || !Array.isArray(parsed.vaults)) {
      return null
    }
    const vaults = parsed.vaults.filter(
      (entry): entry is VaultEntry =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as VaultEntry).id === 'string' &&
        typeof (entry as VaultEntry).name === 'string' &&
        ((entry as VaultEntry).path === undefined || typeof (entry as VaultEntry).path === 'string'),
    )
    if (vaults.length === 0) return null
    return { version: VERSION, active: parsed.active, vaults }
  } catch {
    return null
  }
}

function writeIndex(storage: StorageLike, index: VaultIndex): void {
  storage.setItem(INDEX_KEY, JSON.stringify(index))
}

/**
 * 仓库列表与当前仓库。浏览器按仓库使用不同的 localStorage 前缀；原生宿主通过
 * `VaultHost` 切换后端，每个仓库都拿到独立的 Cordis root 与 meta 数据库。
 */
export class VaultManager implements VaultController {
  private constructor(
    private readonly storage: StorageLike,
    private index: VaultIndex,
    private readonly backend: VaultHost | undefined,
  ) {}

  static async create(options: { storage: StorageLike; backend?: VaultHost | undefined }): Promise<VaultManager> {
    const { storage, backend } = options
    let index = readIndex(storage)

    if (backend) {
      if (!index) {
        const path = await backend.current()
        index = {
          version: VERSION,
          active: path,
          vaults: [{ id: path, name: baseName(path), path }],
        }
      }
      // 浏览器留下的无路径条目在原生宿主里不可用，直接剔除。
      index.vaults = index.vaults.filter((entry) => typeof entry.path === 'string' && entry.path)
      if (index.vaults.length === 0) {
        const path = await backend.current()
        index.vaults = [{ id: path, name: baseName(path), path }]
        index.active = path
      }
      let active = index.vaults.find((entry) => entry.id === index!.active) ?? index.vaults[0]!
      try {
        const canonical = await backend.open(active.path!)
        if (canonical !== active.path) {
          active.path = canonical
          active.id = canonical
        }
      } catch {
        // 上次打开的文件夹被移走 / 删除了：退回宿主默认仓库，不能让应用起不来。
        const path = await backend.current()
        const fallback =
          index.vaults.find((entry) => entry.path === path) ??
          { id: path, name: baseName(path), path }
        if (!index.vaults.some((entry) => entry.id === fallback.id)) index.vaults.push(fallback)
        index.active = fallback.id
        active = fallback
        await backend.open(active.path!).catch(() => undefined)
      }
      index.active = active.id
      writeIndex(storage, index)
      return new VaultManager(storage, index, backend)
    }

    if (!index) {
      index = {
        version: VERSION,
        active: 'default',
        vaults: [{ id: 'default', name: '本地仓库' }],
      }
    }
    if (!index.vaults.some((entry) => entry.id === index!.active)) {
      index.active = index.vaults[0]!.id
    }
    writeIndex(storage, index)
    return new VaultManager(storage, index, undefined)
  }

  get canOpenFolder(): boolean {
    return this.backend !== undefined
  }

  list(): VaultEntry[] {
    return this.index.vaults.map((entry) => ({ ...entry }))
  }

  current(): VaultEntry {
    return { ...(this.index.vaults.find((entry) => entry.id === this.index.active) ?? this.index.vaults[0]!) }
  }

  async activate(id: string): Promise<void> {
    const entry = this.index.vaults.find((candidate) => candidate.id === id)
    if (!entry) throw new Error(`未知仓库：${id}`)
    if (this.backend) {
      if (!entry.path) throw new Error('仓库缺少目录路径')
      const canonical = await this.backend.open(entry.path)
      if (canonical !== entry.path) {
        entry.path = canonical
        entry.id = canonical
      }
    }
    this.index.active = entry.id
    writeIndex(this.storage, this.index)
  }

  async create(name: string): Promise<VaultEntry> {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('仓库名称不能为空')
    if (trimmed.length > 80) throw new Error('仓库名称不能超过 80 个字符')
    if (this.index.vaults.some((entry) => entry.name.toLowerCase() === trimmed.toLowerCase())) {
      throw new Error(`已存在同名仓库：${trimmed}`)
    }
    if (this.backend) {
      const path = await this.backend.create(trimmed)
      const entry: VaultEntry = { id: path, name: trimmed, path }
      this.index.vaults.push(entry)
      writeIndex(this.storage, this.index)
      return { ...entry }
    }
    let id = freshId()
    while (this.index.vaults.some((entry) => entry.id === id)) id = freshId()
    const entry: VaultEntry = { id, name: trimmed }
    this.index.vaults.push(entry)
    writeIndex(this.storage, this.index)
    return { ...entry }
  }

  addFolder(path: string): VaultEntry {
    const cleaned = path.trim()
    if (!cleaned) throw new Error('文件夹路径不能为空')
    const existing = this.index.vaults.find((entry) => entry.path === cleaned)
    if (existing) return { ...existing }
    const entry: VaultEntry = { id: cleaned, name: baseName(cleaned), path: cleaned }
    this.index.vaults.push(entry)
    writeIndex(this.storage, this.index)
    return { ...entry }
  }

  /** `?vault=calculus` 这类本机演示仓库。 */
  ensureLocalVault(id: string, name: string): VaultEntry {
    const existing = this.index.vaults.find((entry) => entry.id === id)
    if (existing) return { ...existing }
    const entry: VaultEntry = { id, name }
    this.index.vaults.push(entry)
    writeIndex(this.storage, this.index)
    return { ...entry }
  }

  /** 浏览器当前仓库的 fs / store；每个仓库使用独立前缀，启动新的 Cordis root 时天然隔离。 */
  browserHosts(): { fs: LocalFsHost; store: LocalStoreHost } {
    if (this.backend) throw new Error('原生宿主仓库不提供浏览器前缀存储')
    const id = this.current().id
    const key = id === 'default' ? '' : `/${encodeURIComponent(id)}/`
    return {
      fs: localFs(this.storage, key ? `skein:vault${key}` : 'skein:vault:'),
      store: localStore(this.storage, key ? `skein:meta${key}` : 'skein:meta:'),
    }
  }
}
