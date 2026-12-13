import { Service, type Context } from 'cordis'
import type {
  FsEvent,
  FsHost,
  Hash,
  SkeinError,
  Storage,
  StorageEntry,
  StorageEvent,
} from '@skein/protocol'

export async function sha256(bytes: Uint8Array): Promise<Hash> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function validatePath(path: string): string {
  if (!path || path.startsWith('/') || path.startsWith('\\')) {
    throw new StoragePathError(path, '路径必须是 vault 相对路径')
  }
  const normalized = path.replaceAll('\\', '/')
  const segments = normalized.split('/')
  if (segments.some((segment) => segment === '..' || segment === '.' || segment === '')) {
    throw new StoragePathError(path, '路径不能包含 . / .. 或空段')
  }
  return normalized
}

export class StoragePathError extends Error implements SkeinError {
  readonly code = 'invalid_path'
  constructor(readonly path: string, message: string) {
    super(message)
    this.name = 'StoragePathError'
  }
}

export class StorageConflictError extends Error implements SkeinError {
  readonly code = 'conflict' as const
  constructor(
    readonly path: string,
    readonly expected: Hash | null,
    readonly actual: Hash | null,
  ) {
    super(`写入冲突：${path}（期望 ${expected ?? '无'}，实际 ${actual ?? '无'}）`)
    this.name = 'StorageConflictError'
  }
}

export class NotFoundError extends Error implements SkeinError {
  readonly code = 'not_found' as const
  constructor(readonly path: string) {
    super(`文件不存在：${path}`)
    this.name = 'NotFoundError'
  }
}

type PendingWrite =
  | { kind: 'write'; path: string; hash: Hash; at: number }
  | { kind: 'delete'; path: string; at: number }
  | { kind: 'rename'; from: string; to: string; at: number }

const OPERATION = Symbol.for('skein.operation')

const PATTERN_MATCH = (pattern: string, path: string): boolean => {
  if (pattern === '**' || pattern === '*') return true
  const source = pattern
    .split('**')
    .map((part) =>
      part
        .split('*')
        .map((piece) => piece.replace(/[\\^$+.()|{}[\]]/g, '\\$&'))
        .join('[^/]*'),
    )
    .join('.*')
  return new RegExp(`^${source}$`).test(path)
}

interface Subscriber {
  pattern: string
  queue: StorageEvent[]
  wake: (() => void) | null
  closed: boolean
}

export class StorageService extends Service implements Storage {
  private readonly fs: FsHost
  private readonly providerCtx: Context
  private readonly subscribers = new Set<Subscriber>()
  private readonly pending: PendingWrite[] = []
  private iterator: AsyncIterator<FsEvent> | null = null
  private stopped = false

  constructor(ctx: Context, fs: FsHost) {
    super(ctx, 'storage')
    this.fs = fs
    this.providerCtx = ctx
  }

  private origin(): number | undefined {
    return this.ctx.fiber.uid ?? undefined
  }

  private operation(): string | undefined {
    // Cordis 的 Context 只允许访问注入过的属性；operation 走 symbol，不进服务图。
    const value = (this.ctx as unknown as Record<symbol, unknown>)[OPERATION]
    if (typeof value !== 'object' || value === null) return undefined
    const id = (value as { id?: unknown }).id
    return typeof id === 'string' ? id : undefined
  }

  private stamp(event: StorageEvent): StorageEvent {
    const origin = this.origin()
    const operation = this.operation()
    return {
      ...event,
      ...(origin === undefined ? {} : { origin }),
      ...(operation === undefined ? {} : { operation }),
    }
  }

  private remember(entry: PendingWrite): void {
    const now = Date.now()
    for (let i = this.pending.length - 1; i >= 0; i -= 1) {
      if (now - this.pending[i]!.at > 2_000) this.pending.splice(i, 1)
    }
    this.pending.push(entry)
  }

  private take(predicate: (entry: PendingWrite) => boolean): boolean {
    const index = this.pending.findIndex(predicate)
    if (index < 0) return false
    this.pending.splice(index, 1)
    return true
  }

  async read(path: string): Promise<{ bytes: Uint8Array; hash: Hash } | null> {
    const normalized = validatePath(path)
    const bytes = await this.fs.read(normalized)
    if (!bytes) return null
    return { bytes, hash: await sha256(bytes) }
  }

  async write(path: string, bytes: Uint8Array, opts?: { expectedHash?: Hash }): Promise<{ hash: Hash }> {
    const normalized = validatePath(path)
    const current = await this.fs.read(normalized)
    const currentHash = current ? await sha256(current) : null
    if (opts?.expectedHash !== undefined && currentHash !== opts.expectedHash) {
      throw new StorageConflictError(normalized, opts.expectedHash, currentHash)
    }
    const hash = await sha256(bytes)
    await this.fs.write(normalized, bytes)
    this.remember({ kind: 'write', path: normalized, hash, at: Date.now() })
    const event: StorageEvent = { type: currentHash ? 'modify' : 'create', path: normalized, hash }
    this.deliver(this.stamp(event))
    return { hash }
  }

  async rename(from: string, to: string): Promise<void> {
    const source = validatePath(from)
    const target = validatePath(to)
    await this.fs.rename(source, target)
    this.remember({ kind: 'rename', from: source, to: target, at: Date.now() })
    const event: StorageEvent = { type: 'rename', from: source, to: target }
    this.deliver(this.stamp(event))
  }

  async delete(path: string): Promise<void> {
    const normalized = validatePath(path)
    await this.fs.delete(normalized)
    this.remember({ kind: 'delete', path: normalized, at: Date.now() })
    const event: StorageEvent = { type: 'delete', path: normalized }
    this.deliver(this.stamp(event))
  }

  async list(prefix: string): Promise<StorageEntry[]> {
    return this.fs.list(prefix)
  }

  watch(pattern: string): AsyncIterable<StorageEvent> {
    const subscriber: Subscriber = { pattern, queue: [], wake: null, closed: false }
    this.subscribers.add(subscriber)
    return {
      [Symbol.asyncIterator]: () => ({
        next: async (): Promise<IteratorResult<StorageEvent>> => {
          while (true) {
            const event = subscriber.queue.shift()
            if (event) return { done: false, value: event }
            if (subscriber.closed) return { done: true, value: undefined }
            await new Promise<void>((resolve) => {
              subscriber.wake = resolve
            })
          }
        },
        return: async (): Promise<IteratorResult<StorageEvent>> => {
          subscriber.closed = true
          this.subscribers.delete(subscriber)
          subscriber.wake?.()
          return { done: true, value: undefined }
        },
      }),
    }
  }

  private deliver(event: StorageEvent): void {
    for (const subscriber of this.subscribers) {
      if (subscriber.closed) continue
      const path = event.type === 'rename' ? event.from : event.path
      if (!PATTERN_MATCH(subscriber.pattern, path)) continue
      subscriber.queue.push(event)
      subscriber.wake?.()
      subscriber.wake = null
    }
    this.providerCtx.emit('storage/change', event)
  }

  /** 启动宿主的 watch，把外部改动补成带 hash 的事件。 */
  start(): void {
    this.stopped = false
    void this.loop()
  }

  private async loop(): Promise<void> {
    const iterator = this.fs.watch('**')[Symbol.asyncIterator]()
    this.iterator = iterator
    try {
      while (!this.stopped) {
        const next = await iterator.next()
        if (next.done) break
        await this.onHostEvent(next.value)
      }
    } catch {
      // Host watch 断开只影响外部改动提示；hash 仍是真相，重扫由上层兜底。
    }
  }

  private async onHostEvent(event: FsEvent): Promise<void> {
    if (event.type === 'delete') {
      if (this.take((entry) => entry.kind === 'delete' && entry.path === event.path)) return
      this.deliver({ type: 'delete', path: event.path })
      return
    }
    if (event.type === 'rename') {
      if (this.take((entry) => entry.kind === 'rename' && entry.from === event.from && entry.to === event.to)) {
        return
      }
      this.deliver({ type: 'rename', from: event.from, to: event.to })
      return
    }
    const bytes = await this.fs.read(event.path)
    if (!bytes) return
    const hash = await sha256(bytes)
    if (this.take((entry) => entry.kind === 'write' && entry.path === event.path && entry.hash === hash)) {
      return
    }
    this.deliver({ type: event.type, path: event.path, hash })
  }

  stop(): void {
    this.stopped = true
    void this.iterator?.return?.()
    this.iterator = null
    for (const subscriber of this.subscribers) {
      subscriber.closed = true
      subscriber.wake?.()
    }
    this.subscribers.clear()
  }
}

export const name = 'storage'
export const inject = ['fs']

export function apply(ctx: Context): void {
  const service = new StorageService(ctx, ctx.fs)
  service.start()
  ctx.effect(() => () => service.stop())
}

export default { name, inject, apply }
