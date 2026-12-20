import type { DocOp, WorkspaceDoc } from './doc.js'
import type { Box, CommandRef, Hash, LinkForm, NodeId, Point, RoleName, WorldView } from './types.js'
import type { PluginId } from './node-record.js'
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
   * 不传时使用默认连接短语；从连接短语节点继续出边时不需要。
   */
  label?: string
  /** 新连接短语节点的位置（父容器局部坐标）。 */
  placement?: Box
}

/** 关系节点插入后直接进入内联编辑，不再先弹一个必须填写的对话框。 */
export interface LabelEditEvent {
  id: NodeId
}

/** 内联编辑确认后写回 label。 */
export interface LabelIntentEvent {
  id: NodeId
  label: string
}

/** 关系节点的形态切换；形态是布局状态，不影响 md 或图的语义。 */
export interface LinkFormIntentEvent {
  id: NodeId
  form: LinkForm
}

export interface ViewChangedEvent {
  view: WorldView
}

export interface DisconnectIntentEvent {
  id: string
}

/** 命令注册 / 注销；带 UI 贡献的消费者据此重绘。 */
export interface CommandsChangedEvent {
  ref: CommandRef
}

export interface PluginChangedEvent {
  id: string
  enabled: boolean
}

export type NodeChangeAction = 'spawn' | 'update' | 'remove'

/** 节点 store 的变化提示；视图据此重新投影，节点数据本身仍是真相。 */
export interface NodeChangeEvent {
  id: NodeId
  owner: PluginId
  action: NodeChangeAction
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
    /** 工作区创建关系节点后，请 ui 把光标放到它的标签上。 */
    'ui/label-edit'(event: LabelEditEvent): void
    'ui/label-intent'(event: LabelIntentEvent): void
    'ui/link-form-intent'(event: LinkFormIntentEvent): void
    'ui/drop-preview'(event: DropPreviewEvent): void
    'ui/camera'(event: CameraEvent): void
    'ui/view'(event: ViewChangedEvent): void
    /** ui 挂载完成；screen 层的 surface 在这之后才能挂 DOM。 */
    'ui/mounted'(): void
    'ui/unmounted'(): void
    'settings/changed'(event: { key: string; value: unknown }): void
    'i18n/changed'(event: { locale: Locale }): void
    'commands/changed'(event: CommandsChangedEvent): void
    /** 运行时启用的可选插件发生变化；插件可以在自己热加载后接上平台级初始化。 */
    'plugins/changed'(event: PluginChangedEvent): void
    /** 节点新增 / 更新 / 删除；订阅者应只刷新自己关心的视图。 */
    'nodes/changed'(event: NodeChangeEvent): void
    /** owner / 协议注册变化；协议解释者需要重新渲染已有节点。 */
    'protocols/changed'(): void
    'ui/role-missing'(event: RoleMissingEvent): void
    /** adapter / item type 注册变化：workspace 需要重新投影。 */
    'ui/registry-changed'(): void
    'workspace/ready'(event: WorkspaceReadyEvent): void
    'workspace/applied'(event: WorkspaceAppliedEvent): void
    'workspace/conflict'(event: WorkspaceConflictEvent): void
    /** 整个 bundle 装载完成，可选插件也都已接入。用于清理启动中间态。 */
    'app/ready'(): void
  }
}
