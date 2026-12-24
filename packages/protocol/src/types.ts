/** 文件内容哈希：SHA-256 十六进制。 */
export type Hash = string

/** 节点 id 在当前节点图内唯一，不是内容身份。 */
export type NodeId = string

/** 内容实体的稳定身份。 */
export type EntityId = string

/** Cordis fiber 的运行时 id；只用于跳过自己发出的 storage 事件。 */
export type FiberId = number | string

/** 角色名是开放词表：基础集 + `plugin/role`。 */
export type RoleName = string

/** 跨边界的 typed error 形状；服务边界抛这个。 */
export interface SkeinError extends Error {
  readonly code: string
}

export interface Size {
  w: number
  h: number
}

export interface Constraints {
  availW?: number
  availH?: number
  minW?: number
  minH?: number
  maxW?: number
  maxH?: number
}

/** 动词引用：指向命令注册表，可序列化。 */
export interface CommandRef {
  plugin: string
  name: string
  args?: unknown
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
