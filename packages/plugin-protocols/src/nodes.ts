import { Service, type Context } from 'cordis'
import type { NodeData, NodeId, NodeRecord, PluginId, SkeinError, Storage } from '@skein/protocol'

export interface SpawnOptions {
  /** 迁移 / 导入时保留原 id；缺省由 store 生成。 */
  id?: NodeId
}

export interface Nodes {
  /** 插件 spawn 节点时绑定 owner；owner 之后不可变。 */
  spawn(owner: PluginId, data: NodeData, options?: SpawnOptions): NodeRecord
  get(id: NodeId): NodeRecord | null
  /** 只有 owner 能改自己的节点。 */
  update(id: NodeId, owner: PluginId, data: NodeData): NodeRecord
  /** 只有 owner 能删除自己的节点。 */
  remove(id: NodeId, owner: PluginId): boolean
  /** 没有 owner 参数时列全部；给 owner 时只看它拥有的节点。 */
  list(owner?: PluginId): NodeRecord[]
  /** 等待节点文件写入完成（持久化测试 / 关闭前用）。 */
  flush(): Promise<void>
}

export class NodeStoreError extends Error implements SkeinError {
  readonly code = 'node_store_error'
  constructor(message: string) {
    super(message)
    this.name = 'NodeStoreError'
  }
}

const nonEmpty = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0

const FILE = '.skein/nodes.json'
const VERSION = 1
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const randomId = (): NodeId => `node-${globalThis.crypto.randomUUID().slice(0, 8)}`

const parseNodes = (bytes: Uint8Array): NodeRecord[] => {
  try {
    const parsed = JSON.parse(decoder.decode(bytes)) as { nodes?: unknown }
    if (!Array.isArray(parsed.nodes)) return []
    const records: NodeRecord[] = []
    const seen = new Set<NodeId>()
    for (const raw of parsed.nodes) {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue
      const item = raw as Record<string, unknown>
      if (!nonEmpty(item.id) || !nonEmpty(item.owner) || !('data' in item) || seen.has(item.id)) continue
      seen.add(item.id)
      records.push({ id: item.id, owner: item.owner, data: item.data as NodeData })
    }
    return records
  } catch {
    return []
  }
}

export class NodesServiceImpl extends Service implements Nodes {
  private readonly store = new Map<NodeId, NodeRecord>()
  private saveChain: Promise<void> = Promise.resolve()
  private disposed = false

  constructor(
    ctx: Context,
    private readonly storage: Storage,
  ) {
    super(ctx, 'nodes')
  }

  async init(): Promise<void> {
    const file = await this.storage.read(FILE).catch(() => null)
    if (!file) return
    for (const record of parseNodes(file.bytes)) this.store.set(record.id, record)
  }

  private scheduleSave(): void {
    if (this.disposed) return
    const bytes = encoder.encode(
      `${JSON.stringify({ version: VERSION, nodes: [...this.store.values()] }, null, 2)}\n`,
    )
    const run = this.saveChain.then(async () => {
      await this.storage.write(FILE, bytes)
    })
    this.saveChain = run.catch((error: unknown) => {
      this.ctx.logger.warn('写节点文件失败', error)
    })
  }

  async flush(): Promise<void> {
    await this.saveChain
  }

  dispose(): void {
    this.disposed = true
  }

  spawn(owner: PluginId, data: NodeData, options: SpawnOptions = {}): NodeRecord {
    if (!nonEmpty(owner)) throw new NodeStoreError('节点缺少 owner 插件')
    if (options.id !== undefined) {
      if (!nonEmpty(options.id)) throw new NodeStoreError('节点 id 不能为空')
      if (this.store.has(options.id)) throw new NodeStoreError(`节点 id 已存在：${options.id}`)
    }
    let id = options.id
    while (!id || this.store.has(id)) id = randomId()
    const node: NodeRecord = { id, owner, data }
    this.store.set(id, node)
    this.scheduleSave()
    this.ctx.emit('nodes/changed', { id: node.id, owner, action: 'spawn' })
    return node
  }

  get(id: NodeId): NodeRecord | null {
    return this.store.get(id) ?? null
  }

  update(id: NodeId, owner: PluginId, data: NodeData): NodeRecord {
    const current = this.store.get(id)
    if (!current) throw new NodeStoreError(`节点不存在：${id}`)
    if (current.owner !== owner) {
      throw new NodeStoreError(`节点归 ${current.owner} 所有，${owner} 不能修改：${id}`)
    }
    const next: NodeRecord = { id, owner, data }
    this.store.set(id, next)
    this.scheduleSave()
    this.ctx.emit('nodes/changed', { id, owner, action: 'update' })
    return next
  }

  remove(id: NodeId, owner: PluginId): boolean {
    const current = this.store.get(id)
    if (!current) return false
    if (current.owner !== owner) {
      throw new NodeStoreError(`节点归 ${current.owner} 所有，${owner} 不能删除：${id}`)
    }
    const removed = this.store.delete(id)
    if (removed) {
      this.scheduleSave()
      this.ctx.emit('nodes/changed', { id, owner, action: 'remove' })
    }
    return removed
  }

  list(owner?: PluginId): NodeRecord[] {
    const records = [...this.store.values()]
    return owner === undefined ? records : records.filter((record) => record.owner === owner)
  }
}

declare module 'cordis' {
  interface Context {
    nodes: Nodes
  }
}
