/** 文件内容哈希：SHA-256 十六进制。 */
export type Hash = string

/** 节点 id 只在 doc 内唯一，不是内容身份。 */
export type NodeId = string

/** 内容实体的稳定身份；解析依赖 `.skein/ids.json`。 */
export type EntityId = string

/** Cordis fiber 的运行时 id；只用于跳过自己发出的 storage 事件。 */
export type FiberId = number | string

/** 一次交互的写入分组边界；不是 doc 的一部分。 */
export interface Operation {
  id: string
}

/** 角色名是开放词表：基础集 + `plugin/role`。 */
export type RoleName = string

/** 跨边界的 typed error 形状；domain 用 Result，服务边界抛这个。 */
export interface SkeinError extends Error {
  readonly code: string
}

export type LayoutKind = 'dock' | 'free' | 'flow' | 'overlay'

export interface Point {
  x: number
  y: number
}

export interface Size {
  w: number
  h: number
}

export interface Rect extends Point, Size {}

/** 自由位置记忆；只有 `layout: 'free'` 的角色读它。 */
export interface Box extends Rect {}

export interface Constraints {
  availW?: number
  availH?: number
  minW?: number
  minH?: number
  maxW?: number
  maxH?: number
}

export interface Transform {
  x: number
  y: number
  zoom: number
}

/** 名词引用：指向内容实体；locator 由拥有该 type 的插件解释。 */
export interface EntityRef {
  type: string
  id: EntityId
  /** 结构定位；框架不解释，插件自己校验。 */
  locator?: unknown
}

/** 动词引用：指向命令注册表，可序列化。 */
export interface CommandRef {
  plugin: string
  name: string
  args?: unknown
}

export interface ViewState {
  cameras: Record<NodeId, Transform>
  /** 工作区视图是呈现选择，不是布局；只放 Meta。 */
  view?: WorldView
}

/** world 层的非破坏性视图。 */
export type WorldView = 'canvas' | 'list'

/** 关系短语节点的视觉形态；存在 doc 的节点状态里，不进 md。 */
export type LinkForm = 'pill' | 'tag' | 'card'

/** 拖拽 payload 的三种来源。 */
export type DragPayload =
  | { kind: 'move'; id: NodeId }
  | { kind: 'entity'; type: string; ref: EntityRef }
  | { kind: 'text'; text: string }
  | { kind: 'file'; path: string }
  | { kind: 'command'; ref: CommandRef }
  | { kind: 'tab'; id: NodeId; from: NodeId }
  | { kind: 'connect'; from: NodeId; port: 'out' }
  | { kind: 'resize'; id: NodeId; edge: 'left' | 'right' | 'top' | 'bottom' }

/** 目标 adapter 决定内容往哪落；结构落点由角色的 `accept` 决定。 */
export interface DropPlan {
  insertText?: string
  link?: EntityRef
  embed?: EntityRef
}

export interface MenuItem {
  label: string
  command?: CommandRef
  disabled?: boolean
}

/**
 * 命令的 UI 贡献元数据。
 *
 * `placement` 是开放的贡献点名（壳当前认识 `topbar`）；不填表示只注册命令、不进任何 UI。
 * `icon` 是短字符 / emoji，壳用 `textContent` 渲染，不把它当 HTML。
 */
export interface CommandContribution {
  /** 按钮文字；必填，同时作为无障碍名称。 */
  label: string
  icon?: string
  /** 贡献点，例如 `topbar`。 */
  placement?: string
  /** 同一贡献点内的排序，小的在前，默认 100；同值按注册顺序。 */
  order?: number
  /** tooltip / 补充说明。 */
  description?: string
}

/** 一条带 UI 元数据的命令注册。 */
export interface CommandContributionEntry {
  ref: CommandRef
  contribution: CommandContribution
}
