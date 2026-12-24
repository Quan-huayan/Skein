import type { StorageEvent } from './events.js'
import type {
  CommandContribution,
  CommandContributionEntry,
  CommandRef,
  Constraints,
  Hash,
  NodeId,
  RoleName,
  Size,
} from './types.js'

export interface StorageEntry {
  path: string
  size: number
  mtime: number
}

export interface ConflictErrorLike extends Error {
  readonly code: 'conflict'
  readonly path: string
  readonly expected: Hash | null
  readonly actual: Hash | null
}

/** 唯一碰 vault 字节的域能力。 */
export interface Storage {
  read(path: string): Promise<{ bytes: Uint8Array; hash: Hash } | null>
  write(path: string, bytes: Uint8Array, opts?: { expectedHash?: Hash }): Promise<{ hash: Hash }>
  rename(from: string, to: string): Promise<void>
  delete(path: string): Promise<void>
  list(prefix: string): Promise<StorageEntry[]>
  watch(pattern: string): AsyncIterable<StorageEvent>
}

/** 非权威、不可重建、repo 外可丢；按调用者 fiber 分片。 */
export interface Meta {
  get<T>(key: string): Promise<T | undefined>
  set<T>(key: string, value: T): Promise<void>
  delete(key: string): Promise<void>
  watch(): AsyncIterable<{ key: string }>
}

export interface Commands {
  /**
   * 注册命令；`contribution` 是壳可渲染的 UI 元数据，不填则只可 `run`。
   * 返回注销函数，同时移除 handler 与贡献。
   */
  register(
    ref: CommandRef,
    handler: (args?: unknown) => Promise<void> | void,
    contribution?: CommandContribution,
  ): () => void
  run(ref: CommandRef): Promise<void>
  list(): CommandRef[]
  /** 只返回带 UI 元数据的命令；按 `order` 升序（默认 100），同值保持注册顺序。 */
  contributions(placement?: string): CommandContributionEntry[]
}

/** 一次指针拖拽会话的当前位置与位移。位移是相对 pointerdown 的屏幕像素。 */
export interface PointerState {
  readonly event: PointerEvent
  readonly startX: number
  readonly startY: number
  readonly clientX: number
  readonly clientY: number
  readonly dx: number
  readonly dy: number
  /** 是否已经超过阈值；未超过时仍可能是一次点击。 */
  readonly moved: boolean
}

export interface PointerHandlers {
  /** pointerdown 时同步调用，此时 moved=false。 */
  onDown?(state: PointerState): void
  /** 只在越过阈值后调用；越过阈值的那次移动也会调用。 */
  onMove?(state: PointerState): void
  /** 正常抬起（包括从 pointermove 推断出的松开）。 */
  onEnd?(state: PointerState): void
  /** pointercancel / 窗口失焦等异常结束。 */
  onCancel?(state: PointerState): void
}

export interface PointerOptions {
  /** 位移阈值，默认 3px。与现有画布交互保持一致。 */
  threshold?: number
  /** 拖拽期间添加 is-pointer-dragging 的元素；默认 event.currentTarget。 */
  indicator?: Element | null
}

/**
 * UI 运行时唯一的指针会话服务。
 *
 * 负责阈值、取消、以及所有结束路径的幂等收尾；
 * payload / drop / 迁移语义仍留在调用方。插件不应该再直接管理 window 上的
 * pointermove / pointerup / pointercancel。
 */
export interface Pointer {
  readonly active: boolean
  begin(event: PointerEvent, handlers: PointerHandlers, options?: PointerOptions): boolean
  cancel(): boolean
}

/** 打包时只钉版本与顺序；isolate 由 bootstrap 展开成 ctx.isolate。 */
export interface BundleEntry {
  plugin: unknown
  /** 该插件要看见的原语能力作用域，例如 `fs` / `store`。 */
  isolate?: string
  /** 稳定 id；默认取插件模块的 `name`。 */
  id?: string
  label?: string
  description?: string
  /** 默认 true；显式 false 的插件可由设置的 `plugin.<id>` 开关实时装卸。 */
  required?: boolean
  /** 可选插件首次启动是否开启；缺省 true。显式 false 时需要用户在设置里打开。 */
  defaultEnabled?: boolean
}

export interface SkeinBundle {
  name: string
  entries: BundleEntry[]
}

export type SettingKind = 'boolean' | 'text' | 'number' | 'select'

export type SettingValue = boolean | string | number

export interface SettingOption {
  value: string
  label: string
}

/** 自定义控件拿到的上下文；set 会走持久化并广播 settings/changed。 */
export interface SettingControlContext {
  key: string
  value: unknown
  set(value: unknown): void
}

export interface SettingItem {
  key: string
  label: string
  description?: string
  kind?: SettingKind
  default?: SettingValue
  /** kind=select 时的选项。 */
  options?: SettingOption[]
  /** kind=text 的占位文字。 */
  placeholder?: string
  /** kind=number 的范围 / 步长。 */
  min?: number
  max?: number
  step?: number
  /** 插件自带控件；给了它就忽略 kind。 */
  control?(context: SettingControlContext): HTMLElement
}

export interface SettingSection {
  id: string
  title: string
  description?: string
  /** 排序值；同值时按注册顺序。 */
  order?: number
  items: SettingItem[]
}

/** 设置由插件注册分区、自己声明条目；值存在 app-data，不进 vault。 */
export interface Settings {
  get<T = unknown>(key: string): Promise<T | undefined>
  set<T = unknown>(key: string, value: T): Promise<void>
  section(section: SettingSection): () => void
  sections(): SettingSection[]
  open(): Promise<void>
  close(): void
  readonly isOpen: boolean
}

export interface ScreenOverlayOptions {
  /** 无障碍名称，也是调试时认的 id。 */
  label: string
  /** 额外类名，迁旧样式用。 */
  className?: string
  /** 点遮罩是否关闭；默认 true。 */
  closeOnBackdrop?: boolean
  /** 关闭时回调（Esc、遮罩、显式 close 都走这里）。 */
  onClose?(): void
}

/** 屏幕层上的一个浮层；生命周期由调用方持有。 */
export interface ScreenOverlay {
  readonly element: HTMLElement
  close(): void
}

/**
 * screen 层：viewport 相对、不随相机缩放。
 *
 * 所有原本 `document.body.append(fixed)` 的界面（搜索、设置、连接弹窗、
 * toast、灯箱）都从这里挂；同一个 app 只有一个 screen host。
 * 持久界面（desk/editor）由插件把 DOM 挂到 `host()`，布局仍进 workspace doc。
 */
export interface Screen {
  /** 把唯一 screen host 挂到应用根（壳 / 舞台）下。 */
  mount(host: HTMLElement): void
  /** screen host；null 表示还没 mount。 */
  host(): HTMLElement | null
  /** 压入一个浮层；栈顶独占 Esc 与焦点。 */
  overlay(options: ScreenOverlayOptions): ScreenOverlay
  /** 轻提示，自动消失。 */
  toast(message: string, options?: { timeout?: number }): void
  /** 当前浮层数量，测试与调试用。 */
  readonly overlays: number
}


/** 界面语言：目前是简体中文 / 英文。 */
export type Locale = 'zh-CN' | 'en'

export interface LocaleOption {
  value: Locale | 'system'
  label: string
}

/**
 * 界面翻译能力。
 *
 * `t` 的 key 直接用中文源串（gettext 风格），缺英文时回退源串；
 * 新代码可以继续用 source string，旧界面的硬编码文案由插件统一适配。
 */
export interface I18n {
  /** 当前解析后的语言。 */
  readonly locale: Locale
  t(source: string, params?: Record<string, string | number>): string
  setLocale(locale: Locale | 'system'): Promise<void>
  available(): readonly LocaleOption[]
}
