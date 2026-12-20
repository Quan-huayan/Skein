import type { Context as CordisContext } from 'cordis'
import type { Commands, Drag, I18n, Meta, Pointer, Screen, Settings, Storage, UI, Workspace } from './services.js'
import type { ExternalHost, FsHost, StoreHost } from './host.js'

/**
 * protocol 只放 core 与尚未回迁的跨域契约。
 *
 * 插件自己的领域 API 跟着插件包走；例如 `ctx.index` 由
 * `@skein/core-capability-contract` 声明，protocol 不再替 index 定义字段。
 *
 * 这里是 `Context` 的声明合并：插件用 `ctx.storage` / `ctx.ui` 访问能力。
 * 声明不是权限——`fs` / `store` 只在各自的 isolate scope 里可见（§4.3）。
 */
declare module 'cordis' {
  interface Context {
    storage: Storage
    meta: Meta
    commands: Commands
    ui: UI
    screen: Screen
    drag: Drag
    pointer: Pointer
    workspace: Workspace
    settings: Settings
    i18n: I18n
    fs: FsHost
    store: StoreHost
    external: ExternalHost
  }
}

export type SkeinServiceName =
  | 'storage'
  | 'meta'
  | 'commands'
  | 'ui'
  | 'screen'
  | 'pointer'
  | 'workspace'
  | 'settings'
  | 'i18n'

/** 只为让 `cordis` import 留在 .d.ts 里，保证声明合并对消费者生效。 */
export type SkeinContext = CordisContext
