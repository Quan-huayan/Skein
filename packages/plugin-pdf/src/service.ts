import { Service, type Context } from 'cordis'
import type { Storage } from '@skein/protocol'

export interface PdfDocument {
  id: string
  title: string
  authors: string[]
  year?: number
  doi?: string
  tags: string[]
  /** vault 相对路径。 */
  path: string
  hash: string
  addedAt: string
  updatedAt: string
  noteId?: string
}

export interface PdfMetadataPatch {
  title?: string
  authors?: string[]
  year?: number | null
  doi?: string | null
  tags?: string[]
}

export interface PdfImportOptions {
  title?: string
  authors?: string[]
  year?: number
  doi?: string
  tags?: string[]
}

export interface PdfService {
  list(): PdfDocument[]
  get(id: string): PdfDocument | undefined
  search(query: string): PdfDocument[]
  importFile(file: File, options?: PdfImportOptions): Promise<PdfDocument>
  importBytes(bytes: Uint8Array, fileName: string, options?: PdfImportOptions): Promise<PdfDocument>
  update(id: string, patch: PdfMetadataPatch): Promise<PdfDocument | undefined>
  remove(id: string): Promise<boolean>
  read(id: string): Promise<{ bytes: Uint8Array; hash: string } | null>
  createNote(id: string): Promise<{ id: string; path: string } | null>
  subscribe(listener: () => void): () => void
  refresh(): void
}

/** PDF 服务只负责数据；卡片放置与文献笔记创建由运行时宿主适配。 */
export interface PdfHost {
  placeCard(document: PdfDocument): Promise<void>
  removeCards(documentId: string): Promise<void>
  invalidate(): Promise<void> | void
  findNote(id: string): Promise<{ id: string; path: string } | null> | { id: string; path: string } | null
  createNote(options: { title: string; source: string }): Promise<{ id: string; path: string }>
}

declare module 'cordis' {
  interface Context {
    pdf: PdfService
  }
}

const FILE = '.skein/pdfs.json'
const INDEX_VERSION = 1
const encoder = new TextEncoder()
const decoder = new TextDecoder()

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string').map((entry) => entry.trim()).filter(Boolean)
    : []

const hashBytes = async (bytes: Uint8Array): Promise<string> => {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const safeFileName = (name: string): string =>
  name
    .replace(/\.pdf$/i, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s._-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64) || 'document'

const titleFromFileName = (name: string): string =>
  name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || '未命名文献'

const readDocuments = (bytes: Uint8Array): PdfDocument[] => {
  try {
    const parsed = JSON.parse(decoder.decode(bytes)) as { documents?: unknown }
    if (!Array.isArray(parsed.documents)) return []
    return parsed.documents.flatMap((entry) => {
      if (typeof entry !== 'object' || entry === null) return []
      const item = entry as Record<string, unknown>
      const id = asString(item.id)
      const title = asString(item.title)
      const path = asString(item.path)
      const hash = asString(item.hash)
      if (!id || !title || !path || !hash) return []
      const doi = asString(item.doi)
      const noteId = asString(item.noteId)
      return [{
        id,
        title,
        authors: asStringArray(item.authors),
        ...(typeof item.year === 'number' && Number.isFinite(item.year) ? { year: item.year } : {}),
        ...(doi ? { doi } : {}),
        tags: asStringArray(item.tags),
        path,
        hash,
        addedAt: asString(item.addedAt) ?? new Date().toISOString(),
        updatedAt: asString(item.updatedAt) ?? new Date().toISOString(),
        ...(noteId ? { noteId } : {}),
      }]
    })
  } catch {
    return []
  }
}

const normalizeYear = (year: number | undefined | null): number | undefined => {
  if (year === undefined || year === null) return undefined
  if (!Number.isFinite(year)) return undefined
  return Math.round(year)
}

/**
 * 文献库的服务层。PDF 字节和元数据都放 vault：
 * `library/<hash>-<name>.pdf` + `.skein/pdfs.json`。UI 不是数据源，删除插件后
 * 这些文件仍可读；重装插件能重新建立索引。
 */
export class PdfServiceImpl extends Service implements PdfService {
  private documents: PdfDocument[] = []
  private readonly listeners = new Set<() => void>()
  private saveChain: Promise<void> = Promise.resolve()
  private disposed = false
  private readonly providerCtx: Context

  constructor(
    ctx: Context,
    private readonly storage: Storage,
    private readonly host: PdfHost,
  ) {
    super(ctx, 'pdf')
    this.providerCtx = ctx
  }

  async init(): Promise<void> {
    const file = await this.storage.read(FILE).catch(() => null)
    this.documents = file ? readDocuments(file.bytes) : []
  }

  list(): PdfDocument[] {
    return [...this.documents]
      .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
      .map((document) => ({
        ...document,
        authors: [...document.authors],
        tags: [...document.tags],
      }))
  }

  get(id: string): PdfDocument | undefined {
    const document = this.documents.find((entry) => entry.id === id)
    if (!document) return undefined
    return { ...document, authors: [...document.authors], tags: [...document.tags] }
  }

  search(query: string): PdfDocument[] {
    const needle = query.trim().toLowerCase()
    if (!needle) return this.list()
    return this.list().filter((document) =>
      [
        document.title,
        document.doi ?? '',
        document.path,
        document.authors.join(' '),
        document.tags.join(' '),
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    )
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  refresh(): void {
    for (const listener of this.listeners) listener()
  }

  private async persist(): Promise<void> {
    const bytes = encoder.encode(`${JSON.stringify({ version: INDEX_VERSION, documents: this.documents }, null, 2)}\n`)
    const run = this.saveChain.then(() => this.storage.write(FILE, bytes).then(() => undefined))
    this.saveChain = run.catch(() => undefined)
    await run
  }

  private async write(): Promise<void> {
    await this.persist().catch((error: unknown) => {
      this.providerCtx.logger.warn(`保存 PDF 索引失败：${String(error)}`)
    })
  }

  async importFile(file: File, options: PdfImportOptions = {}): Promise<PdfDocument> {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      throw new Error('只支持 PDF 文件')
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    return this.importBytes(bytes, file.name, options)
  }

  async importBytes(
    bytes: Uint8Array,
    fileName: string,
    options: PdfImportOptions = {},
  ): Promise<PdfDocument> {
    if (bytes.byteLength === 0) throw new Error('PDF 文件是空的')
    // PDF magic：允许前面有 BOM / 空白，但正文开头必须是 %PDF-。
    const head = decoder.decode(bytes.slice(0, 1024)).trimStart()
    if (!head.startsWith('%PDF-')) throw new Error('这个文件不是有效的 PDF')
    const hash = await hashBytes(bytes)
    const existing = this.documents.find((document) => document.hash === hash)
    if (existing) return this.get(existing.id) as PdfDocument

    const base = safeFileName(fileName)
    let path = `library/${hash.slice(0, 10)}-${base}.pdf`
    const existingFile = await this.storage.read(path).catch(() => null)
    if (existingFile && existingFile.hash !== hash) {
      path = `library/${hash.slice(0, 10)}-${base}-${globalThis.crypto.randomUUID().slice(0, 4)}.pdf`
    }
    if (!existingFile) await this.storage.write(path, bytes)
    const now = new Date().toISOString()
    const year = normalizeYear(options.year)
    const document: PdfDocument = {
      id: `pdf-${globalThis.crypto.randomUUID().slice(0, 8)}`,
      title: options.title?.trim() || titleFromFileName(fileName),
      authors: options.authors?.map((author) => author.trim()).filter(Boolean) ?? [],
      ...(year ? { year } : {}),
      ...(options.doi?.trim() ? { doi: options.doi.trim() } : {}),
      tags: options.tags?.map((tag) => tag.trim()).filter(Boolean) ?? [],
      path,
      hash,
      addedAt: now,
      updatedAt: now,
    }
    this.documents.push(document)
    await this.write()
    await this.placeCard(document)
    this.refresh()
    return this.get(document.id) as PdfDocument
  }

  private async placeCard(document: PdfDocument): Promise<void> {
    await this.host.placeCard(document)
  }

  async update(id: string, patch: PdfMetadataPatch): Promise<PdfDocument | undefined> {
    const document = this.documents.find((entry) => entry.id === id)
    if (!document) return undefined
    if (patch.title !== undefined) {
      const title = patch.title.trim()
      if (!title) throw new Error('文献标题不能为空')
      document.title = title
    }
    if (patch.authors !== undefined) {
      document.authors = patch.authors.map((author) => author.trim()).filter(Boolean)
    }
    if (patch.year !== undefined) {
      const year = normalizeYear(patch.year)
      if (year) document.year = year
      else delete document.year
    }
    if (patch.doi !== undefined) {
      if (patch.doi?.trim()) document.doi = patch.doi.trim()
      else delete document.doi
    }
    if (patch.tags !== undefined) {
      document.tags = patch.tags.map((tag) => tag.trim()).filter(Boolean)
    }
    document.updatedAt = new Date().toISOString()
    await this.write()
    await this.host.invalidate()
    this.refresh()
    return this.get(id)
  }

  async remove(id: string): Promise<boolean> {
    const document = this.documents.find((entry) => entry.id === id)
    if (!document) return false
    this.documents = this.documents.filter((entry) => entry.id !== id)
    await this.host.removeCards(id)
    await this.storage.delete(document.path).catch(() => undefined)
    await this.write()
    await this.host.invalidate()
    this.refresh()
    return true
  }

  async read(id: string): Promise<{ bytes: Uint8Array; hash: string } | null> {
    const document = this.documents.find((entry) => entry.id === id)
    if (!document) return null
    const file = await this.storage.read(document.path)
    return file ? { bytes: file.bytes, hash: file.hash } : null
  }

  async createNote(id: string): Promise<{ id: string; path: string } | null> {
    const document = this.documents.find((entry) => entry.id === id)
    if (!document) return null
    if (document.noteId) {
      const existing = await this.host.findNote(document.noteId)
      if (existing) return existing
    }
    const lines = [
      `# ${document.title}`,
      '',
      ...(document.authors.length > 0 ? [`**作者**：${document.authors.join('；')}`] : []),
      ...(document.year ? [`**年份**：${document.year}`] : []),
      ...(document.doi ? [`**DOI**：${document.doi}`] : []),
      ...(document.tags.length > 0 ? [`**标签**：${document.tags.join('、')}`] : []),
      `**PDF**：\`${document.path}\``,
      '',
      '## 摘要',
      '',
      '## 笔记',
      '',
    ]
    const created = await this.host.createNote({ title: document.title, source: lines.join('\n') })
    document.noteId = created.id
    document.updatedAt = new Date().toISOString()
    await this.write()
    await this.host.invalidate()
    this.refresh()
    return created
  }

  async flush(): Promise<void> {
    await this.saveChain
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    this.listeners.clear()
    await this.saveChain.catch(() => undefined)
  }
}

export const PDF_INDEX_PATH = FILE

/** 让界面能直接读取一个 id，而不必知道 service 的私有字段。 */
export const pdfIdOf = (node: { ref?: unknown }): string | undefined => {
  const ref = asRecord(node.ref)
  return ref.type === 'pdf' && typeof ref.id === 'string' ? ref.id : undefined
}
