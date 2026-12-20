/** Host 原语：只暴露字节与设备资源，不懂笔记。 */

export interface FsEntry {
  path: string
  size: number
  mtime: number
}

export type FsEvent =
  | { type: 'create' | 'modify'; path: string }
  | { type: 'delete'; path: string }
  | { type: 'rename'; from: string; to: string }

/** vault 目录；唯一允许被 storage-fs 看见的文件原语。 */
export interface FsHost {
  read(path: string): Promise<Uint8Array | null>
  /** Host 负责原子写：临时文件 + rename。 */
  write(path: string, bytes: Uint8Array): Promise<void>
  rename(from: string, to: string): Promise<void>
  delete(path: string): Promise<void>
  list(prefix: string): Promise<FsEntry[]>
  watch(pattern: string): AsyncIterable<FsEvent>
}

export interface StoreEntry {
  key: string
  value: unknown
}

/** app-data 的 KV 底座；meta 与 index 共用。 */
export interface StoreHost {
  get(scope: string, key: string): Promise<unknown>
  set(scope: string, key: string, value: unknown): Promise<void>
  delete(scope: string, key: string): Promise<void>
  list(scope: string): Promise<StoreEntry[]>
  watch(scope: string): AsyncIterable<string>
}

/**
 * 打开外部目标（URL / Deep Link）的宿主能力。
 *
 * 浏览器打开新页，Tauri 交给系统默认应用——这是宿主差异，不应该出现在
 * entry 等功能插件里。Host 适配层提供实现，插件只通过 Cordis 服务调用。
 */
export interface ExternalHost {
  open(target: string): Promise<void>
}

/** IPC 的最小形状；v1 只需要 fs / store，窗口与资源后置。 */
export interface IpcHost {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>
}
