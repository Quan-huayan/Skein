import type { NodeData, NodeId, NodeRecord } from '@skein/protocol'

export interface PanelNodes {
  get(id: NodeId): NodeRecord | null
  list(owner: string): NodeRecord[]
  spawn(owner: string, data: NodeData, options?: { id?: NodeId }): NodeRecord
  update(id: NodeId, owner: string, data: NodeData): NodeRecord
}

export interface PanelStage {
  readonly isMounted: boolean
  setSurfaceHidden(nodeId: NodeId, hidden: boolean): void
  refresh(): void
}

export interface PanelProtocols {
  registerOwner(owner: { id: string; resolve(node: NodeRecord): string | null }): () => void
  registerProtocol(owner: string, protocol: unknown): () => void
}

export interface PanelRuntime {
  nodes: PanelNodes
  stage: PanelStage
}

export interface PanelNodeConfig {
  owner: string
  kind: string
  id: string
}

export const readPanelOpen = (
  record: NodeRecord | null | undefined,
  config: PanelNodeConfig,
): boolean | null => {
  if (!record || record.owner !== config.owner) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as { kind?: unknown; open?: unknown }
  if (data.kind !== config.kind) return null
  return data.open === true
}

/** 一个面板节点的生命周期：懒创建、open 状态、舞台显隐；DOM 仍归面板自己。 */
export class PanelNode {
  private nodes: PanelNodes | null = null
  private stage: PanelStage | null = null
  private nodeId: NodeId | null = null
  private openState = false

  constructor(private readonly config: PanelNodeConfig) {}

  get usesSurface(): boolean {
    return this.nodes !== null && this.stage?.isMounted === true
  }

  get isOpen(): boolean {
    return this.openState
  }

  read(node: NodeRecord | null | undefined): boolean | null {
    return readPanelOpen(node, this.config)
  }

  setRuntime(runtime: PanelRuntime | undefined): void {
    this.nodes = runtime?.nodes ?? null
    this.stage = runtime?.stage ?? null
    if (!this.nodes) return
    const existing = this.find()
    if (!existing) return
    this.nodeId = existing.id
    this.openState = readPanelOpen(existing, this.config) === true
    this.stage?.setSurfaceHidden(existing.id, !this.openState)
  }

  private find(): NodeRecord | null {
    if (!this.nodes) return null
    for (const record of this.nodes.list(this.config.owner)) {
      if (readPanelOpen(record, this.config) !== null) return record
    }
    return null
  }

  private data(record: NodeRecord | null, open: boolean, extra?: Record<string, unknown>): NodeData {
    const base =
      record && record.data !== null && typeof record.data === 'object' && !Array.isArray(record.data)
        ? (record.data as Record<string, unknown>)
        : {}
    return { ...base, kind: this.config.kind, open, ...extra } as NodeData
  }

  private ensure(open: boolean, extra?: Record<string, unknown>): NodeRecord | null {
    if (!this.nodes) return null
    let record = this.nodeId ? this.nodes.get(this.nodeId) : null
    if (!record || readPanelOpen(record, this.config) === null) record = this.find()
    if (!record) {
      const id = this.nodes.get(this.config.id) ? undefined : this.config.id
      record = this.nodes.spawn(
        this.config.owner,
        this.data(null, open, extra),
        id ? { id } : undefined,
      )
    } else {
      const current = this.data(record, readPanelOpen(record, this.config) === true)
      const next = this.data(record, open, extra)
      if (JSON.stringify(current) !== JSON.stringify(next)) record = this.nodes.update(record.id, this.config.owner, next)
    }
    this.nodeId = record.id
    return record
  }

  show(extra?: Record<string, unknown>): NodeRecord | null {
    const record = this.ensure(true, extra)
    if (!record) return null
    this.openState = true
    this.stage?.setSurfaceHidden(record.id, false)
    this.stage?.refresh()
    return record
  }

  hide(): void {
    const id = this.nodeId
    this.openState = false
    if (!id) return
    this.stage?.setSurfaceHidden(id, true)
    const nodes = this.nodes
    const record = nodes?.get(id)
    if (nodes && record && readPanelOpen(record, this.config) !== false) {
      nodes.update(id, this.config.owner, this.data(record, false))
    }
  }

  sync(node: NodeRecord): void {
    const open = readPanelOpen(node, this.config)
    if (open === null) return
    this.nodeId = node.id
    this.openState = open
    this.stage?.setSurfaceHidden(node.id, !open)
  }
}
