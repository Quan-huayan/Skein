import type { DocOp, Node, WorkspaceDoc } from './doc.js'
import type { StorageEvent } from './events.js'
import type {
  Box,
  CommandContribution,
  CommandContributionEntry,
  CommandRef,
  Constraints,
  DragPayload,
  DropPlan,
  Hash,
  LayoutKind,
  LinkForm,
  MenuItem,
  NodeId,
  Point,
  Rect,
  RoleName,
  Size,
  Transform,
  WorldView,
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

export interface Frame {
  at: number
  boxes: Record<NodeId, Box>
}

export interface Camera {
  readonly container: NodeId
  readonly x: number
  readonly y: number
  readonly zoom: number
  set(next: Partial<Transform>): void
  pan(dx: number, dy: number): void
  zoomAt(point: Point, factor: number): void
}

export interface RenderContext {
  node: Node
  role: RoleName
  ui: UI
  /** 该节点占用的 DOM 容器，由 ui 创建与定位。 */
  element: HTMLElement
  /** free 角色的子节点层；其他角色为 null。adapter 不该直接改它的 transform。 */
  layer: HTMLElement | null
}

/** 角色适配器按 `(itemType, role)` 注册；它就是 UI Tree 的节点类型。 */
export interface RoleAdapter {
  /** 声明了才遍历 children。 */
  layout?: LayoutKind
  /** 有序子角色候选；第一个是默认。 */
  accept?: RoleName[]
  measure?(node: Node, constraints: Constraints): Size
  render?(node: Node, ctx: RenderContext): void
  destroy?(node: Node, ctx: RenderContext): void
  /** 单击：返回要执行的命令，不塞闭包。 */
  activate?(node: Node): CommandRef | void
  menu?(node: Node): MenuItem[]
  /** 内容落点：结构落点由 role.accept 负责。 */
  acceptsDrop?(node: Node, payload: DragPayload): DropPlan | null
  anchors?(node: Node): Point[]
  a11y?(node: Node): { label: string; role?: string }
}

export interface DragState {
  event: PointerEvent
  /** 从按下点到当前点的屏幕位移。 */
  dx: number
  dy: number
  /** 超过阈值后为 true；未超过时仍可能是 click。 */
  moved: boolean
}

export interface DragHandlers {
  /** 默认 5px。 */
  threshold?: number
  onStart?(): void
  onMove(state: DragState): void
  onEnd(state: DragState): void
  onCancel?(): void
}

/** 独立的指针拖拽会话：只管 pointer lifecycle，不管 payload 语义。 */
export interface Drag {
  readonly active: boolean
  begin(payload: DragPayload, event: PointerEvent, handlers: DragHandlers): boolean
  cancel(): void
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

export interface ScreenMount {
  /** 重新应用当前 screen 投影（视图 surface 异步创建后调用）。 */
  refresh(): void
  dispose(): void
}

export type ScreenNodeMount = (node: Node) => {
  element: HTMLElement
  title?: string
  dirty?: boolean
  childHost?: HTMLElement
  dispose?(): void
} | null

export type TabDropMode =
  | 'move'
  | 'duplicate'
  | 'float'
  | 'dock-left'
  | 'dock-right'
  | 'dock-bottom'
  | 'split-left'
  | 'split-right'
  | 'split-up'
  | 'split-down'

export interface TabDrop {
  mode: TabDropMode
  containerId?: string
  index?: number
}

export interface ScreenMountOptions {
  active?: (containerId: string) => string | null
  onActivate?: (containerId: string, childId: string) => void
  onClose?: (childId: string) => void
  onDropTab?: (
    childId: string,
    point: { x: number; y: number },
    drop: TabDrop,
  ) => void
}

export interface UI {
  mount(host: HTMLElement): void
  /** 唯一树入口：workspace 投影，ui 不持有 doc。 */
  applyDoc(doc: WorkspaceDoc): void
  /** screen 树的增量 renderer；screen 节点按 node id 复用 element。 */
  mountScreen(
    host: HTMLElement,
    mount: ScreenNodeMount,
    options?: ScreenMountOptions,
  ): ScreenMount

  measure(id: NodeId, constraints: Constraints): Size
  box(id: NodeId): Box
  absolute(id: NodeId): Box
  /** free only；非 free 直接报错。 */
  setBox(id: NodeId, box: Partial<Box>): void
  /** free only。 */
  setTransform(id: NodeId, transform: Transform): void
  toLocal(id: NodeId, point: Point): Point
  toWorld(id: NodeId, point: Point): Point

  hitTest(point: Point): NodeId | null
  query(rect: Rect): NodeId[]
  invalidate(id?: NodeId): void
  /** 纯函数：不跑 layout。 */
  sample(t: number): Frame
  camera(container: NodeId): Camera
  /** 进入「从此节点建立连接」模式；下一次点击目标节点完成连接。 */
  startConnect(id: NodeId): void
  /** port pointerdown 直接开始拉线。 */
  beginConnectDrag(id: NodeId, event: PointerEvent): void
  /** 把某个关系节点的标签变成内联输入框，并选中原文。 */
  editLabel(id: NodeId): void
  /** 在 pill / tag / card 三种关系形态间循环；形态写回 node.state。 */
  cycleLinkForm(id: NodeId): void
  /** 插件可以按 node.type 接管 screen 树里的节点，而不必修改 ViewHost。 */
  registerScreenType(type: string, mount: ScreenNodeMount): () => void

  registerItemType(type: string, spec: { supports: RoleName[] }): () => void
  registerRole(type: string, role: RoleName, adapter: RoleAdapter): () => void
  /** 当前 world 视图。视图是呈现选择，不写回 doc。 */
  view(): WorldView
  /** 切换 world 视图；不改 workspace.json，只更新 Meta。 */
  setView(view: WorldView): void
  /** ViewState 是 Meta 缓存；把待写队列落干，供关闭前/测试用。 */
  flushViewState(): Promise<void>
}

/** 拥有 WorkspaceDoc 的加载、保存、迁移。 */
export interface Workspace {
  doc(): WorkspaceDoc
  /** 本次启动是否新建了种子 doc（用于 text 首次铺卡）。 */
  readonly fresh: boolean
  apply(op: DocOp): Promise<void>
  save(): Promise<void>
  flush(): Promise<void>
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
