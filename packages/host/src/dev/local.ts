import type { FsEntry, FsEvent, FsHost, StoreEntry, StoreHost } from '@skein/protocol'
import { matchPattern } from './memory.js'

export interface StorageLike {
  readonly length: number
  key(index: number): string | null
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function encode(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function decode(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export interface LocalFsHost extends FsHost {
  snapshot(): Record<string, string>
  reset(): void
}

/** 浏览器 dev 用的 vault 原语：localStorage 持久化，刷新后仍在。 */
export function localFs(storage: StorageLike, prefix = 'skein:vault:'): LocalFsHost {
  const listeners = new Set<(event: FsEvent) => void>()
  const emit = (event: FsEvent) => {
    for (const listener of listeners) listener(event)
  }

  const keys = (): string[] => {
    const result: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (key?.startsWith(prefix)) result.push(key.slice(prefix.length))
    }
    return result
  }

  return {
    snapshot() {
      const result: Record<string, string> = {}
      for (const path of keys()) result[path] = new TextDecoder().decode(decode(storage.getItem(prefix + path) ?? ''))
      return result
    },
    async read(path) {
      const value = storage.getItem(prefix + path)
      return value === null ? null : decode(value)
    },
    async write(path, bytes) {
      const existed = storage.getItem(prefix + path) !== null
      storage.setItem(prefix + path, encode(bytes))
      emit({ type: existed ? 'modify' : 'create', path })
    },
    async rename(from, to) {
      const value = storage.getItem(prefix + from)
      if (value === null) throw new Error(`ENOENT: ${from}`)
      storage.setItem(prefix + to, value)
      storage.removeItem(prefix + from)
      emit({ type: 'rename', from, to })
    },
    async delete(path) {
      const existed = storage.getItem(prefix + path) !== null
      storage.removeItem(prefix + path)
      if (existed) emit({ type: 'delete', path })
    },
    async list(prefixPath) {
      const entries: FsEntry[] = []
      for (const path of keys()) {
        if (!path.startsWith(prefixPath)) continue
        const value = storage.getItem(prefix + path) ?? ''
        entries.push({ path, size: value.length, mtime: 0 })
      }
      return entries.sort((a, b) => a.path.localeCompare(b.path))
    },
    watch(pattern) {
      const queue: FsEvent[] = []
      let wake: (() => void) | null = null
      let closed = false
      const listener = (event: FsEvent) => {
        const path = 'from' in event ? event.from : event.path
        if (!matchPattern(pattern, path)) return
        queue.push(event)
        wake?.()
        wake = null
      }
      listeners.add(listener)
      return {
        [Symbol.asyncIterator]: () => ({
          next: async (): Promise<IteratorResult<FsEvent>> => {
            while (true) {
              const event = queue.shift()
              if (event) return { done: false, value: event }
              if (closed) return { done: true, value: undefined }
              await new Promise<void>((resolve) => {
                wake = resolve
              })
            }
          },
          return: async (): Promise<IteratorResult<FsEvent>> => {
            closed = true
            listeners.delete(listener)
            wake?.()
            return { done: true, value: undefined }
          },
        }),
      }
    },
    reset() {
      for (const path of keys()) storage.removeItem(prefix + path)
    },
  }
}

export interface LocalStoreHost extends StoreHost {
  dump(scope?: string): Record<string, unknown>
  reset(): void
}

/** 浏览器 dev 用的 app-data 原语。 */
export function localStore(storage: StorageLike, prefix = 'skein:meta:'): LocalStoreHost {
  const listeners = new Set<(scope: string, key: string) => void>()
  const rawKey = (scope: string, key: string) => `${prefix}${encodeURIComponent(scope)}:${encodeURIComponent(key)}`

  const parse = (raw: string): { scope: string; key: string } | null => {
    if (!raw.startsWith(prefix)) return null
    const rest = raw.slice(prefix.length)
    const index = rest.indexOf(':')
    if (index < 0) return null
    return { scope: decodeURIComponent(rest.slice(0, index)), key: decodeURIComponent(rest.slice(index + 1)) }
  }

  return {
    async get(scope, key) {
      const raw = storage.getItem(rawKey(scope, key))
      if (raw === null) return undefined
      return JSON.parse(raw) as unknown
    },
    async set(scope, key, value) {
      storage.setItem(rawKey(scope, key), JSON.stringify(value))
      for (const listener of listeners) listener(scope, key)
    },
    async delete(scope, key) {
      storage.removeItem(rawKey(scope, key))
      for (const listener of listeners) listener(scope, key)
    },
    async list(scope) {
      const entries: StoreEntry[] = []
      for (let i = 0; i < storage.length; i += 1) {
        const raw = storage.key(i)
        if (!raw) continue
        const parsed = parse(raw)
        if (!parsed || parsed.scope !== scope) continue
        entries.push({ key: parsed.key, value: JSON.parse(storage.getItem(raw) ?? 'null') as unknown })
      }
      return entries
    },
    watch(scope) {
      const queue: string[] = []
      let wake: (() => void) | null = null
      let closed = false
      const listener = (eventScope: string, key: string) => {
        if (eventScope !== scope) return
        queue.push(key)
        wake?.()
        wake = null
      }
      listeners.add(listener)
      return {
        [Symbol.asyncIterator]: () => ({
          next: async (): Promise<IteratorResult<string>> => {
            while (true) {
              const key = queue.shift()
              if (key !== undefined) return { done: false, value: key }
              if (closed) return { done: true, value: undefined }
              await new Promise<void>((resolve) => {
                wake = resolve
              })
            }
          },
          return: async (): Promise<IteratorResult<string>> => {
            closed = true
            listeners.delete(listener)
            wake?.()
            return { done: true, value: undefined }
          },
        }),
      }
    },
    dump(scope) {
      const result: Record<string, unknown> = {}
      for (let i = 0; i < storage.length; i += 1) {
        const raw = storage.key(i)
        if (!raw) continue
        const parsed = parse(raw)
        if (!parsed || (scope !== undefined && parsed.scope !== scope)) continue
        result[`${parsed.scope}/${parsed.key}`] = JSON.parse(storage.getItem(raw) ?? 'null') as unknown
      }
      return result
    },
    reset() {
      const stale: string[] = []
      for (let i = 0; i < storage.length; i += 1) {
        const raw = storage.key(i)
        if (raw?.startsWith(prefix)) stale.push(raw)
      }
      for (const raw of stale) storage.removeItem(raw)
    },
  }
}
