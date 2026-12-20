import { Service, type Context } from 'cordis'
import type {
  Constraints,
  NodeId,
  NodeRecord,
  PluginId,
  RoleName,
  Size,
  SkeinError,
} from '@skein/protocol'

export type ProtocolId = string

/** 协议在某个 role 下的呈现与交互。role 的语义由视图调用时传入。 */
export interface ProtocolConnection {
  from: NodeId
  to: NodeId
}

export type SurfaceDockEdge = 'top' | 'right' | 'bottom' | 'left'

/** 舞台放置语义。种子使用 fill / anchor / box，用户移动后写 box。 */
export type SurfacePlacement =
  | { kind: 'fill' }
  | { kind: 'anchor'; at: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' }
  | { kind: 'box'; x: number; y: number; w: number; h: number }
  | { kind: 'dock'; edge: SurfaceDockEdge; size: number }

/** 表面自己声明的能力；舞台只尊重声明，不猜每个插件的具体行为。 */
export interface SurfaceCapabilities {
  move?: boolean
  resize?: boolean
  dock?: SurfaceDockEdge[]
  close?: boolean
  copy?: boolean
  drop?: boolean
  /** 自由缩放时的最小尺寸；停靠时用于最小边宽。 */
  minW?: number
  minH?: number
  /** 宽度由内容决定（工具栏）；box 模式下不锁死宽度。 */
  fitWidth?: boolean
}

/**
 * 有状态表面的挂载结果。元素由角色放进 ProtocolRenderContext.element，
 * 舞台只管理外层的几何、层级与生命周期，因此重排 / 停靠不会重建内部 DOM。
 */
export interface SurfaceDropInput {
  nodeId: NodeId
  clientX?: number
  clientY?: number
  source?: string
}

export interface SurfaceHandle {
  focus?(): void
  update?(node: NodeRecord): void
  /** 舞台把最终 placement 同步给表面；表面可以镜像到自己的数据，但不应反向改布局。 */
  place?(placement: SurfacePlacement): void
  /** 接收从别的视图拖来的节点；返回 true 表示已接纳。 */
  drop?(input: SurfaceDropInput): boolean | void
  destroy?(): void
}

/** 仅 surface role 使用：这个节点成为舞台表面时的默认语义。 */
export interface SurfaceFamily {
  /** 默认层序；数值大的在上面。 */
  order?: number
  /** 首次被舞台接纳时的放置；缺省 fill。 */
  placement?: SurfacePlacement | ((node: NodeRecord) => SurfacePlacement)
  capabilities?: SurfaceCapabilities
  /** move 时只允许从这个选择器内开始拖动；缺省用任意非交互区域。 */
  dragHandle?: string
  /** 一个协议内只有部分节点是表面时，用这个过滤器排除（例如 editor 的 view 节点）。 */
  applies?(node: NodeRecord): boolean
}

export interface NodeProtocolRole {
  measure?(node: NodeRecord, constraints: Constraints): Size
  render?(node: NodeRecord, context: ProtocolRenderContext): void
  /** surface role：挂载有状态 DOM；轻量 card / row 继续用 render。 */
  mount?(node: NodeRecord, context: ProtocolRenderContext): SurfaceHandle | null
  /** surface role：默认层序 / 放置 / 能力声明。 */
  surface?: SurfaceFamily
  a11y?(node: NodeRecord): { label: string; role?: string }
  /** v2：直接执行；不再经命令表。 */
  activate?(node: NodeRecord): Promise<void> | void
  destroy?(node: NodeRecord, context: ProtocolRenderContext): void
  /**
   * 该节点在视图中产生的连接。例如关系短语节点引用两端概念时返回两条边。
   * 视图只负责绘制；边本身仍来自节点数据，不是视图里的独立关系表。
   */
  connections?(node: NodeRecord): ProtocolConnection[]
}

export interface ProtocolRenderContext {
  node: NodeRecord
  role: RoleName
  element: HTMLElement
}

/** 阐释协议：等价于旧模型里的“类型”，但不写进节点。 */
export interface NodeProtocol {
  id: ProtocolId
  label?: string
  /**
   * role → 该 role 下的协议实现。键就是协议声明的 role 支持；
   * 没有声明的 role，视图不得假设可用。
   */
  roles: Partial<Record<RoleName, NodeProtocolRole>>
}

/**
 * 一个插件对“我的节点由哪个协议解释”的承诺。
 *  resolver 只读节点数据 / ID 等自己的规则；核心不替它决定协议。
 */
export interface ProtocolOwner {
  id: PluginId
  resolve(node: NodeRecord): ProtocolId | null
}

export interface ProtocolInterpretation {
  protocol: NodeProtocol
  role: NodeProtocolRole
  roleName: RoleName
}

export interface Protocols {
  /**
   * 注册一个 owner 插件及其协议路由器。必须先注册 owner，再注册它提供的协议。
   * 返回注销函数；注销 owner 会同时移除该 owner 的全部协议。
   */
  registerOwner(owner: ProtocolOwner): () => void
  /** 注册 owner 插件的一个协议；协议声明的 roles 就是其 role 支持。 */
  registerProtocol(owner: PluginId, protocol: NodeProtocol): () => void
  /** 让 owner 插件决定这个节点的协议；没有 owner / 没有匹配协议时返回 null。 */
  resolve(node: NodeRecord): NodeProtocol | null
  /** 按视图给出的 role 取协议实现；没有 owner、协议或 role 支持时返回 null。 */
  interpret(node: NodeRecord, role: RoleName): ProtocolInterpretation | null
}

export class ProtocolError extends Error implements SkeinError {
  readonly code = 'protocol_error'
  constructor(message: string) {
    super(message)
    this.name = 'ProtocolError'
  }
}

interface OwnerEntry {
  resolve: ProtocolOwner['resolve']
  protocols: Map<ProtocolId, NodeProtocol>
}

const nonEmpty = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0

const validateProtocol = (owner: PluginId, protocol: NodeProtocol): NodeProtocol => {
  if (!nonEmpty(protocol.id)) throw new ProtocolError('协议缺少 id')
  if (protocol.label !== undefined && typeof protocol.label !== 'string') {
    throw new ProtocolError(`协议 label 必须是字符串：${protocol.id}`)
  }
  if (protocol.roles === null || typeof protocol.roles !== 'object' || Array.isArray(protocol.roles)) {
    throw new ProtocolError(`协议缺少 role 声明：${owner}/${protocol.id}`)
  }
  for (const [role, implementation] of Object.entries(protocol.roles)) {
    if (!nonEmpty(role)) throw new ProtocolError(`role 名不能为空：${owner}/${protocol.id}`)
    if (implementation === null || typeof implementation !== 'object' || Array.isArray(implementation)) {
      throw new ProtocolError(`role 实现必须是对象：${owner}/${protocol.id}/${role}`)
    }
  }
  return protocol
}

export class ProtocolsServiceImpl extends Service implements Protocols {
  private readonly owners = new Map<PluginId, OwnerEntry>()

  constructor(ctx: Context) {
    super(ctx, 'protocols')
  }

  registerOwner(owner: ProtocolOwner): () => void {
    if (!nonEmpty(owner.id)) throw new ProtocolError('owner 插件缺少 id')
    if (typeof owner.resolve !== 'function') throw new ProtocolError(`owner 缺少 resolve：${owner.id}`)
    if (this.owners.has(owner.id)) throw new ProtocolError(`owner 插件重复注册：${owner.id}`)

    const entry: OwnerEntry = { resolve: owner.resolve, protocols: new Map() }
    this.owners.set(owner.id, entry)
    this.ctx.emit('protocols/changed')
    return () => {
      if (this.owners.get(owner.id) !== entry) return
      this.owners.delete(owner.id)
      this.ctx.emit('protocols/changed')
    }
  }

  registerProtocol(owner: PluginId, protocol: NodeProtocol): () => void {
    const entry = this.owners.get(owner)
    if (!entry) throw new ProtocolError(`协议必须由已注册的 owner 插件提供：${owner}`)
    const validated = validateProtocol(owner, protocol)
    if (entry.protocols.has(validated.id)) {
      throw new ProtocolError(`协议重复注册：${owner}/${validated.id}`)
    }
    entry.protocols.set(validated.id, validated)
    this.ctx.emit('protocols/changed')
    return () => {
      if (this.owners.get(owner) !== entry) return
      if (entry.protocols.get(validated.id) !== validated) return
      entry.protocols.delete(validated.id)
      this.ctx.emit('protocols/changed')
    }
  }

  resolve(node: NodeRecord): NodeProtocol | null {
    const entry = this.owners.get(node.owner)
    if (!entry) return null
    let protocolId: ProtocolId | null
    try {
      protocolId = entry.resolve(node)
    } catch (error) {
      this.ctx.logger.warn(`协议路由失败：${node.owner}/${node.id}`, error)
      return null
    }
    if (!protocolId) return null
    const protocol = entry.protocols.get(protocolId)
    if (!protocol) {
      this.ctx.logger.warn(`owner 返回了未注册的协议：${node.owner}/${protocolId}`)
      return null
    }
    return protocol
  }

  interpret(node: NodeRecord, role: RoleName): ProtocolInterpretation | null {
    const protocol = this.resolve(node)
    if (!protocol) return null
    if (!Object.prototype.hasOwnProperty.call(protocol.roles, role)) return null
    const implementation = protocol.roles[role]
    if (!implementation) return null
    return { protocol, role: implementation, roleName: role }
  }
}

declare module 'cordis' {
  interface Context {
    protocols: Protocols
  }
}
