import type { ExternalHost, FsEntry, FsEvent, FsHost, StoreEntry, StoreHost } from '@skein/protocol'
import type { HostPrimitives, VaultHost } from './index.js'

/** 只依赖最小的 Tauri 调用面，便于在没有 @tauri-apps/api 的环境里类型检查。 */
export interface TauriApi {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>
  listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>
}

interface Queue<T> {
  values: T[]
  wake: (() => void) | null
  closed: boolean
  unsubscribe: () => void
}

function stream<T>(
  api: TauriApi,
  event: string,
  filter: (payload: T) => boolean = () => true,
): AsyncIterable<T> {
  return {
    [Symbol.asyncIterator]: () => {
      const queue: T[] = []
      let wake: (() => void) | null = null
      let closed = false
      let unsubscribe: () => void = () => undefined
      const state: Queue<T> = {
        values: queue,
        wake: null,
        closed: false,
        unsubscribe: () => unsubscribe(),
      }
      void api.listen<T>(event, (payload) => {
        if (closed || !filter(payload)) return
        queue.push(payload)
        wake?.()
        wake = null
      }).then((dispose) => {
        unsubscribe = dispose
        if (state.closed) dispose()
      })
      return {
        next: async (): Promise<IteratorResult<T>> => {
          while (true) {
            const value = queue.shift()
            if (value !== undefined) return { done: false, value }
            if (closed) return { done: true, value: undefined }
            await new Promise<void>((resolve) => {
              wake = resolve
              state.wake = resolve
            })
          }
        },
        return: async (): Promise<IteratorResult<T>> => {
          closed = true
          state.closed = true
          state.unsubscribe()
          wake?.()
          return { done: true, value: undefined }
        },
      }
    },
  }
}

async function bytesOf(api: TauriApi, path: string): Promise<Uint8Array | null> {
  const data = await api.invoke<number[] | null>('fs_read', { path })
  return data === null ? null : new Uint8Array(data)
}

export function createTauriHost(api: TauriApi): HostPrimitives {
  const external: ExternalHost = {
    async open(target) {
      await api.invoke('open_external', { target })
    },
  }

  const fs: FsHost = {
    read: (path) => bytesOf(api, path),
    async write(path, bytes) {
      await api.invoke('fs_write', { path, bytes: Array.from(bytes) })
    },
    async rename(from, to) {
      await api.invoke('fs_rename', { from, to })
    },
    async delete(path) {
      await api.invoke('fs_delete', { path })
    },
    list: (prefix) => api.invoke<FsEntry[]>('fs_list', { prefix }),
    watch: (pattern) => stream<FsEvent>(api, 'fs/change', (event) => matches(pattern, event)),
  }

  const store: StoreHost = {
    async get(scope, key) {
      const value = await api.invoke<unknown>('store_get', { scope, key })
      return value === null ? undefined : value
    },
    async set(scope, key, value) {
      await api.invoke('store_set', { scope, key, value })
    },
    async delete(scope, key) {
      await api.invoke('store_delete', { scope, key })
    },
    list: (scope) => api.invoke<StoreEntry[]>('store_list', { scope }),
    watch(scope) {
      const inner = stream<{ scope: string; key: string }>(
        api,
        'store/change',
        (event) => event.scope === scope,
      )
      return {
        [Symbol.asyncIterator]: async function* () {
          for await (const event of inner) yield event.key
        },
      }
    },
  }

  const vaults: VaultHost = {
    current: () => api.invoke<string>('vault_current'),
    create: (name) => api.invoke<string>('vault_create', { name }),
    open: (path) => api.invoke<string>('vault_switch', { path }),
  }

  return { fs, store, external, vaults }
}

function matches(pattern: string, event: FsEvent): boolean {
  const path = event.type === 'rename' ? event.from : event.path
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
