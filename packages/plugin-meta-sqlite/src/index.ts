import { Service, type Context } from 'cordis'
import type { Meta, StoreHost } from '@skein/protocol'
import type { Index, IndexEntry, IndexHit, IndexQuery } from '@skein/core-capability-contract'

/** 值是不透明 JSON；复制一份，避免调用方改到缓存。 */
function copy<T>(value: T): T {
  return structuredClone(value)
}

interface MetaSubscriber {
  scope: string
  queue: { key: string }[]
  wake: (() => void) | null
  closed: boolean
}

export class MetaService extends Service implements Meta {
  private readonly store: StoreHost
  private readonly providerCtx: Context
  private readonly subscribers = new Set<MetaSubscriber>()

  constructor(ctx: Context, store: StoreHost) {
    super(ctx, 'meta')
    this.store = store
    this.providerCtx = ctx
  }

  /** 按调用者的 fiber 分片；名字是跨重启稳定的 shard key。 */
  private scope(): string {
    return this.ctx.fiber.name || 'root'
  }

  async get<T>(key: string): Promise<T | undefined> {
    const value = await this.store.get(this.scope(), key)
    return value === undefined ? undefined : copy(value as T)
  }

  async set<T>(key: string, value: T): Promise<void> {
    const scope = this.scope()
    await this.store.set(scope, key, copy(value))
    this.notify(scope, key)
  }

  async delete(key: string): Promise<void> {
    const scope = this.scope()
    await this.store.delete(scope, key)
    this.notify(scope, key)
  }

  watch(): AsyncIterable<{ key: string }> {
    const subscriber: MetaSubscriber = {
      scope: this.scope(),
      queue: [],
      wake: null,
      closed: false,
    }
    this.subscribers.add(subscriber)
    return {
      [Symbol.asyncIterator]: () => ({
        next: async (): Promise<IteratorResult<{ key: string }>> => {
          while (true) {
            const event = subscriber.queue.shift()
            if (event) return { done: false, value: event }
            if (subscriber.closed) return { done: true, value: undefined }
            await new Promise<void>((resolve) => {
              subscriber.wake = resolve
            })
          }
        },
        return: async (): Promise<IteratorResult<{ key: string }>> => {
          subscriber.closed = true
          this.subscribers.delete(subscriber)
          subscriber.wake?.()
          return { done: true, value: undefined }
        },
      }),
    }
  }

  private notify(scope: string, key: string): void {
    for (const subscriber of this.subscribers) {
      if (subscriber.closed || subscriber.scope !== scope) continue
      subscriber.queue.push({ key })
      subscriber.wake?.()
      subscriber.wake = null
    }
    this.providerCtx.emit('meta/changed', { key })
  }
}

const INDEX_SCOPE = 'index'

export class IndexService extends Service implements Index {
  private readonly store: StoreHost

  constructor(ctx: Context, store: StoreHost) {
    super(ctx, 'index')
    this.store = store
  }

  async put(entries: IndexEntry[]): Promise<void> {
    for (const entry of entries) {
      await this.store.set(INDEX_SCOPE, entry.key, copy(entry))
    }
  }

  async delete(keys: string[]): Promise<void> {
    for (const key of keys) await this.store.delete(INDEX_SCOPE, key)
  }

  async query(query: IndexQuery): Promise<IndexHit[]> {
    const all = await this.store.list(INDEX_SCOPE)
    const needle = query.text?.toLowerCase()
    const limit = query.limit ?? 50
    const hits: IndexHit[] = []
    for (const { key, value } of all) {
      const entry = value as IndexEntry
      if (query.kind && entry.kind !== query.kind) continue
      if (query.linkTo && !entry.links?.includes(query.linkTo)) continue
      if (needle && !entry.text.toLowerCase().includes(needle)) continue
      hits.push({
        key,
        kind: entry.kind,
        text: entry.text,
        ...(entry.title ? { title: entry.title } : {}),
        ...(entry.links ? { links: copy(entry.links) } : {}),
        ...(entry.meta ? { meta: copy(entry.meta) } : {}),
      })
      if (hits.length >= limit) break
    }
    return hits
  }
}

export const name = 'meta'
export const inject = ['store']

export function apply(ctx: Context): void {
  new MetaService(ctx, ctx.store)
  new IndexService(ctx, ctx.store)
}

export default { name, inject, apply }
