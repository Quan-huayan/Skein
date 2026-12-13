import type { Context } from 'cordis'
import type { Storage } from '@skein/protocol'

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'application/zip': 'zip',
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  pdf: 'application/pdf',
}

function extOf(file: Blob, name?: string): string {
  const fromMime = EXT_BY_MIME[file.type]
  if (fromMime) return fromMime
  const match = /\.([a-z0-9]{1,8})$/i.exec(name ?? '')
  return match?.[1]?.toLowerCase() ?? 'bin'
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function digest(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (subtle) {
    const hash = await subtle.digest('SHA-256', bytes as BufferSource)
    return hex(new Uint8Array(hash)).slice(0, 16)
  }
  // 测试 / 老 WebView 的兜底：FNV-1a，仍然内容寻址，只是不抗碰撞。
  let value = 0x811c9dc5
  for (const byte of bytes) {
    value ^= byte
    value = Math.imul(value, 0x01000193)
  }
  return (value >>> 0).toString(16).padStart(8, '0')
}

function safeName(name: string | undefined): string {
  return (name ?? '')
    .replace(/[\\/:*?"<>|#%{}^[\]`]/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 60)
}

const month = (): string => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function isVaultAsset(src: string): boolean {
  return src.length > 0 && !/^(https?:|data:|blob:|mailto:|#)/i.test(src)
}

/** 附件字节只进 vault；正文只留路径。 */
export class AssetStore {
  private readonly urls = new Map<string, { url: string; hash: string }>()
  private disposed = false

  constructor(
    private readonly ctx: Context,
    private readonly storage: Storage,
  ) {}

  async save(file: Blob, name?: string): Promise<{ path: string; alt: string }> {
    const bytes = await blobBytes(file)
    const ext = extOf(file, name)
    const hash = await digest(bytes)
    const path = `assets/${month()}/${hash}.${ext}`
    const existing = await this.storage.read(path)
    if (!existing) await this.storage.write(path, bytes)
    const alt = safeName(name).replace(/\.[a-z0-9]{1,8}$/i, '') || `image-${hash.slice(0, 6)}`
    return { path, alt }
  }

  async url(path: string): Promise<string | null> {
    if (this.disposed) return null
    const normalized = path.replace(/^\.\//, '').replace(/^\/+/, '')
    if (!normalized || normalized.split('/').includes('..')) return null
    const cached = this.urls.get(normalized)
    if (cached) return cached.url
    const file = await this.storage.read(normalized)
    if (!file) return null
    const type = MIME_BY_EXT[normalized.split('.').at(-1)?.toLowerCase() ?? ''] ?? 'application/octet-stream'
    const blob = new Blob([file.bytes as BufferSource], { type })
    if (typeof URL.createObjectURL !== 'function') return null
    const url = URL.createObjectURL(blob)
    this.urls.set(normalized, { url, hash: file.hash })
    if (this.urls.size > 120) {
      const oldest = this.urls.keys().next().value as string | undefined
      if (oldest !== undefined) this.drop(oldest)
    }
    return url
  }

  drop(path: string): void {
    const entry = this.urls.get(path)
    if (!entry) return
    URL.revokeObjectURL(entry.url)
    this.urls.delete(path)
  }

  markdownFor(path: string, alt: string, image: boolean): string {
    const label = alt.replace(/[[\]]/g, '')
    return image ? `![${label}](${path})` : `[${label}](${path})`
  }

  async saveAndLink(file: Blob, options: { name?: string; image?: boolean } = {}): Promise<string> {
    const { path, alt } = await this.save(file, options.name)
    return this.markdownFor(path, alt, options.image ?? file.type.startsWith('image/'))
  }

  dispose(): void {
    this.disposed = true
    for (const { url } of this.urls.values()) URL.revokeObjectURL(url)
    this.urls.clear()
    this.ctx.logger.debug?.('asset store disposed')
  }
}

/** jsdom 的 Blob 没有 arrayBuffer；浏览器 / Tauri 直接走原生路径。 */
async function blobBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') return new Uint8Array(await file.arrayBuffer())
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error ?? new Error('读取附件失败'))
    reader.readAsArrayBuffer(file)
  })
}
