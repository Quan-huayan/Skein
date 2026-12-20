import type { NodeId } from './types.js'

/** 插件 id；通常是插件包的 `name`。 */
export type PluginId = string

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

/** 节点数据是协议自己的事；核心只保证它是可序列化的 JSON。 */
export type NodeData = JsonValue

/**
 * 目标节点记录。
 *
 * 目标模型里节点只持久化 id / owner / data：不存 type、protocol、children、
 * edges、label、ref 或 state。归哪个协议解释由 owner 插件自己决定。
 *
 * 迁移期旧的 `Node`（doc.ts）仍在；等所有插件迁移完成后再把 Node 收回这个形状。
 */
export interface NodeRecord {
  id: NodeId
  owner: PluginId
  data: NodeData
}
