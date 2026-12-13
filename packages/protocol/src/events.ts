import type { DocOp, WorkspaceDoc } from './doc.js'
import type { Box, CommandRef, Hash, NodeId, Point, RoleName } from './types.js'
import type { Locale } from './services.js'

/** storage 事件是提示，hash 才是真相。 */
export type StorageEvent =
  | { type: 'create' | 'modify'; path: string; hash: Hash; origin?: number | string; operation?: string }
  | { type: 'delete'; path: string; origin?: number | string; operation?: string }
  | { type: 'rename'; from: string; to: string; hash?: Hash; origin?: number | string; operation?: string }

export type MetaEvent = { key: string }

export interface ActivateEvent {
  node: NodeId
  ref: CommandRef
}

export interface MoveIntentEvent {
  id: NodeId
  parent: NodeId
  index?: number
  placement?: { x: number; y: number; w: number; h: number }
}

export interface WorkspaceAppliedEvent {
  op: DocOp
  doc: WorkspaceDoc
}

export interface WorkspaceReadyEvent {
  doc: WorkspaceDoc
}

export interface WorkspaceConflictEvent {
  path: string
  expected: Hash | null
  actual: Hash | null
}

export interface RoleMissingEvent {
  node: NodeId
  type: string
  role: RoleName
}

export interface CameraEvent {
  container: NodeId
  x: number
  y: number
  zoom: number
}

export interface ConnectIntentEvent {
  from: NodeId
  to: NodeId
  /**
   * 两端都不是连接短语节点时，用来创建一个新的连接短语节点。
   * 从连接短语节点继续出边时不需要。
   */
  label?: string
  /** 新连接短语节点的位置（父容器局部坐标）。 */
  placement?: Box
}

export interface DisconnectIntentEvent {
  id: string
}

/** 命令注册 / 注销；带 UI 贡献的消费者据此重绘。 */
export interface CommandsChangedEvent {
  ref: CommandRef
}

export interface DropPreviewEvent {
  point: Point
  accepted: boolean
}

declare module 'cordis' {
  interface Events {
    'storage/change'(event: StorageEvent): void
    'meta/changed'(event: MetaEvent): void
    'ui/activate'(event: ActivateEvent): void
    'ui/move-intent'(event: MoveIntentEvent): void
    'ui/connect-intent'(event: ConnectIntentEvent): void
    'ui/disconnect-intent'(event: DisconnectIntentEvent): void
    'ui/drop-preview'(event: DropPreviewEvent): void
    'ui/camera'(event: CameraEvent): void
    /** ui 挂载完成；screen 层的 surface 在这之后才能挂 DOM。 */
    'ui/mounted'(): void
    'ui/unmounted'(): void
    'settings/changed'(event: { key: string; value: unknown }): void
    'i18n/changed'(event: { locale: Locale }): void
    'commands/changed'(event: CommandsChangedEvent): void
    'ui/role-missing'(event: RoleMissingEvent): void
    /** adapter / item type 注册变化：workspace 需要重新投影。 */
    'ui/registry-changed'(): void
    'workspace/ready'(event: WorkspaceReadyEvent): void
    'workspace/applied'(event: WorkspaceAppliedEvent): void
    'workspace/conflict'(event: WorkspaceConflictEvent): void
  }
}
