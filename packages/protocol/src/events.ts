import type { Hash, NodeId } from './types.js'
import type { PluginId } from './node-record.js'
import type { Locale } from './services.js'

/** storage 事件是提示，hash 才是真相。 */
export type StorageEvent =
  | { type: 'create' | 'modify'; path: string; hash: Hash; origin?: number | string; operation?: string }
  | { type: 'delete'; path: string; origin?: number | string; operation?: string }
  | { type: 'rename'; from: string; to: string; hash?: Hash; origin?: number | string; operation?: string }

export type MetaEvent = { key: string }

/** 命令注册 / 注销；带 UI 贡献的消费者据此重绘。 */
export interface CommandsChangedEvent {
  ref: { plugin: string; name: string; args?: unknown }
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

declare module 'cordis' {
  interface Events {
    'storage/change'(event: StorageEvent): void
    'meta/changed'(event: MetaEvent): void
    'settings/changed'(event: { key: string; value: unknown }): void
    'i18n/changed'(event: { locale: Locale }): void
    'commands/changed'(event: CommandsChangedEvent): void
    /** 运行时启用的可选插件发生变化；插件可以在自己热加载后接上平台级初始化。 */
    'plugins/changed'(event: PluginChangedEvent): void
    /** 节点新增 / 更新 / 删除；订阅者应只刷新自己关心的视图。 */
    'nodes/changed'(event: NodeChangeEvent): void
    /** owner / 协议注册变化；协议解释者需要重新渲染已有节点。 */
    'protocols/changed'(): void
    /** 整个 bundle 装载完成，可选插件也都已接入。用于清理启动中间态。 */
    'app/ready'(): void
  }
}
