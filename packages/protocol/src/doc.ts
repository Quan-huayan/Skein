import type { Box, CommandRef, EntityRef, NodeId, RoleName } from './types.js'

/**
 * 文档里只有一种节点。
 *
 * `ref` 与 `children` 互斥：一个节点要么引用内容，要么容纳子节点。
 * 哪个面存在不改变类型——item / container 是描述，不是两种类型。
 */
export interface Node {
  id: NodeId
  /** 插件定义的内容类型；未知类型的节点渲染成占位，但那一行不动。 */
  type: string
  ref?: EntityRef | CommandRef
  children?: NodeId[]
  /**
   * 地图内的短文本内容：概念标签、连接短语等不落文件的节点。
   * 与 `ref` / `children` 互斥：一个节点只有一个内容面。
   */
  label?: string
  /** 只在 free 布局下被读取；换角色时保留。 */
  placement?: Box
  /** 角色专属持久状态：`state[role]`，不污染别的角色。 */
  state?: Record<RoleName, unknown>
}

/** 节点之间的有向连接，画布上的一条线；不进 md，只进 workspace.json。 */
export interface Edge {
  id: string
  from: NodeId
  to: NodeId
}

/** 布局的唯一真相。进 repo，可版本化，可迁移。 */
export interface WorkspaceDoc {
  schema: number
  /** world 层根：画布。 */
  root: NodeId
  /**
   * screen 层根：viewport 相对的 shell 容器（desk / overlay / dock）。
   * 可选是为了兼容 screen 层出现前的 workspace.json；加载时会补种子。
   */
  screenRoot?: NodeId
  nodes: Record<NodeId, Node>
  edges?: Edge[]
}

export type DocOp =
  | { op: 'place'; node: Node; parent: NodeId; index?: number; placement?: Box }
  | { op: 'move'; id: NodeId; parent: NodeId; index?: number; placement?: Box }
  | { op: 'remove'; id: NodeId }
  | { op: 'setPlacement'; id: NodeId; box: Partial<Box> | null }
  | { op: 'setLabel'; id: NodeId; label: string }
  | { op: 'setState'; id: NodeId; role: RoleName; patch: unknown }
  | { op: 'connect'; edge: Edge }
  | { op: 'disconnect'; id: string }

export type DocErrorCode =
  | 'not_found'
  | 'immutable_root'
  | 'cycle'
  | 'not_accepted'
  | 'invalid_node'
  | 'duplicate_id'
  | 'invalid_doc'
  | 'schema'

export interface DocError {
  code: DocErrorCode
  message: string
  nodeId?: NodeId
}

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E }
