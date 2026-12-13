import type { Context as CordisContext } from 'cordis'

/**
 * 核心能力扩展契约：types-only。
 *
 * 能力由插件实现，消费者只依赖这里的契约；provider 可以替换，消费者不改。
 * index 是第一个能力；后续 storage / meta / commands 等按同一规则迁入。
 */

export interface IndexEntry {
  /** 稳定键：内容实体的 UUID。 */
  key: string
  /** 插件定义的种类。 */
  kind: string
  text: string
  /** 可选的短标题；没有时消费者可以退回 text 的第一行。 */
  title?: string
  links?: string[]
  meta?: Record<string, unknown>
}

export interface IndexQuery {
  text?: string
  linkTo?: string
  kind?: string
  limit?: number
}

export interface IndexHit {
  key: string
  kind: string
  text: string
  title?: string
  /** provider-defined；线性实现可以不填。 */
  score?: number
  /** 出链；与 IndexEntry.links 对称，backlinks 用 linkTo 查询。 */
  links?: string[]
  meta?: Record<string, unknown>
}

export interface Index {
  put(entries: IndexEntry[]): Promise<void>
  delete(keys: string[]): Promise<void>
  query(query: IndexQuery): Promise<IndexHit[]>
}

declare module 'cordis' {
  interface Context {
    index: Index
  }
}

/** 让 `cordis` 的 import 留在声明里，保证声明合并对消费者生效。 */
export type CoreCapabilityContext = CordisContext
