import type { FsEntry, FsEvent, FsHost, StoreEntry, StoreHost } from '@skein/protocol'

/** 把 storage.watch 的 `**` / `*` / `?` 通配转成正则。 */
export function matchPattern(pattern: string, path: string): boolean {
  if (pattern === '**' || pattern === '*') return true
  let source = ''
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i]!
    if (char === '*') {
      if (pattern[i + 1] === '*') {
        source += '.*'
        i += 1
        if (pattern[i + 1] === '/') i += 1
      } else {
        source += '[^/]*'
      }
    } else if (char === '?') {
      source += '[^/]'
    } else if ('\\^$+.()|{}[]'.includes(char)) {
      source += `\\${char}`
    } else {
      source += char
    }
  }
  return new RegExp(`^${source}$`).test(path)
}

type Listener<T> = {
  pattern: string
  path: (event: T) => string
  queue: T[]
  wake: (() => void) | null
  closed: boolean
}

/** 单生产者、多消费者的异步事件扇出。 */
class EventFanout<T> {
  private readonly listeners = new Set<Listener<T>>()

  emit(event: T): void {
    for (const listener of this.listeners) {
      if (listener.closed || !matchPattern(listener.pattern, listener.path(event))) continue
      listener.queue.push(event)
      listener.wake?.()
      listener.wake = null
    }
  }

  subscribe(pattern: string, path: (event: T) => string): AsyncIterable<T> {
    const listener: Listener<T> = { pattern, path, queue: [], wake: null, closed: false }
    this.listeners.add(listener)
    return {
      [Symbol.asyncIterator]: () => ({
        next: async (): Promise<IteratorResult<T>> => {
          while (true) {
            const next = listener.queue.shift()
            if (next !== undefined) return { done: false, value: next }
            if (listener.closed) return { done: true, value: undefined }
            await new Promise<void>((resolve) => {
              listener.wake = resolve
            })
          }
        },
        return: async (): Promise<IteratorResult<T>> => {
          listener.closed = true
          this.listeners.delete(listener)
          listener.wake?.()
          return { done: true, value: undefined }
        },
      }),
    }
  }

  clear(): void {
    for (const listener of this.listeners) {
      listener.closed = true
      listener.wake?.()
    }
    this.listeners.clear()
  }
}

export interface MemoryFsHost extends FsHost {
  /** 以 UTF-8 读出全部文件，供测试断言。 */
  snapshot(): Record<string, string>
  bytes(path: string): Uint8Array | null
  /** 模拟外部编辑：不经过 storage，因此 storage 会把它当外部改动。 */
  externalWrite(path: string, content: string | Uint8Array): void
  externalDelete(path: string): void
  reset(): void
}

export function memoryFs(seed: Record<string, string | Uint8Array> = {}): MemoryFsHost {
  const files = new Map<string, Uint8Array>()
  const mtimes = new Map<string, number>()
  const fanout = new EventFanout<FsEvent>()
  let clock = 0

  const put = (path: string, bytes: Uint8Array) => {
    files.set(path, bytes)
    mtimes.set(path, ++clock)
  }

  for (const [path, content] of Object.entries(seed)) {
    put(path, typeof content === 'string' ? new TextEncoder().encode(content) : content)
  }

  const emit = (event: FsEvent) => fanout.emit(event)

  return {
    snapshot() {
      const result: Record<string, string> = {}
      for (const [path, bytes] of files) result[path] = new TextDecoder().decode(bytes)
      return result
    },
    bytes(path) {
      return files.get(path) ?? null
    },
    async read(path) {
      return files.get(path) ?? null
    },
    async write(path, bytes) {
      const existed = files.has(path)
      put(path, bytes)
      emit({ type: existed ? 'modify' : 'create', path })
    },
    async rename(from, to) {
      const bytes = files.get(from)
      if (!bytes) throw new Error(`ENOENT: ${from}`)
      files.delete(from)
      put(to, bytes)
      emit({ type: 'rename', from, to })
    },
    async delete(path) {
      const existed = files.delete(path)
      mtimes.delete(path)
      if (existed) emit({ type: 'delete', path })
    },
    async list(prefix) {
      const entries: FsEntry[] = []
      for (const [path, bytes] of files) {
        if (path.startsWith(prefix)) {
          entries.push({ path, size: bytes.byteLength, mtime: mtimes.get(path) ?? 0 })
        }
      }
      return entries.sort((a, b) => a.path.localeCompare(b.path))
    },
    watch(pattern) {
      return fanout.subscribe(pattern, (event) => ('from' in event ? event.from : event.path))
    },
    externalWrite(path, content) {
      const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
      const existed = files.has(path)
      put(path, bytes)
      emit({ type: existed ? 'modify' : 'create', path })
    },
    externalDelete(path) {
      const existed = files.delete(path)
      mtimes.delete(path)
      if (existed) emit({ type: 'delete', path })
    },
    reset() {
      files.clear()
      mtimes.clear()
      fanout.clear()
    },
  }
}

export interface MemoryStoreHost extends StoreHost {
  dump(scope?: string): Record<string, unknown>
  /** 模拟另一个设备/进程写入，不触发本端 watch。 */
  externalSet(scope: string, key: string, value: unknown): void
  reset(): void
}

export function memoryStore(): MemoryStoreHost {
  const data = new Map<string, unknown>()
  const fanout = new EventFanout<{ scope: string; key: string }>()
  const id = (scope: string, key: string) => `${scope}\u0000${key}`

  return {
    async get(scope, key) {
      return data.get(id(scope, key))
    },
    async set(scope, key, value) {
      data.set(id(scope, key), value)
      fanout.emit({ scope, key })
    },
    async delete(scope, key) {
      const existed = data.delete(id(scope, key))
      if (existed) fanout.emit({ scope, key })
    },
    async list(scope) {
      const prefix = `${scope}\u0000`
      const entries: StoreEntry[] = []
      for (const [raw, value] of data) {
        if (raw.startsWith(prefix)) entries.push({ key: raw.slice(prefix.length), value })
      }
      return entries
    },
    watch(scope) {
      const inner = fanout.subscribe(scope, (event) => event.scope)
      return {
        [Symbol.asyncIterator]: async function* () {
          for await (const event of inner) yield event.key
        },
      }
    },
    dump(scope) {
      const result: Record<string, unknown> = {}
      for (const [raw, value] of data) {
        const index = raw.indexOf('\u0000')
        const rawScope = raw.slice(0, index)
        if (scope === undefined || rawScope === scope) result[raw.slice(index + 1)] = value
      }
      return result
    },
    externalSet(scope, key, value) {
      data.set(id(scope, key), value)
    },
    reset() {
      data.clear()
      fanout.clear()
    },
  }
}
