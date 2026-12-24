import type { NodeId, NodeRecord, NodeData, PointerState, RoleName } from '@skein/protocol'
import type { NodeProtocol, NodeProtocolRole, ProtocolInterpretation } from '@skein/plugin-protocols'
import type { Context } from 'cordis'
import { Service } from 'cordis'

export const WORKBENCH_OWNER = 'workbench'
export const WORKBENCH_PROTOCOL = 'canvas'
export const WORKBENCH_LIST_PROTOCOL = 'list'

export type WorkbenchView = 'canvas' | 'list'

export interface CanvasItem extends Record<string, unknown> {
  node: NodeId
  x: number
  y: number
  role?: RoleName
}

export interface Camera extends Record<string, unknown> {
  x: number
  y: number
  zoom: number
}

export type DockMode = 'panel' | 'window'
export interface DockConfig extends Record<string, unknown> {
  /** panel：跟着画布/面板的相机移动；window：固定在窗口的给定位置。 */
  mode: DockMode
  x: number
  y: number
  w: number
  h: number
}

export const DEFAULT_DOCK: DockConfig = { mode: 'panel', x: 24, y: 24, w: 760, h: 56 }

export interface CanvasData extends Record<string, unknown> {
  kind: 'canvas'
  items: CanvasItem[]
  camera: Camera
  dock: DockConfig
  /** 停靠栏里的节点。停靠栏是 workbench 核心的常驻 bar，与 organize 的收纳槽无关。 */
  docked?: NodeId[]
  /** 多画布：当前激活的画布由各 canvas 节点自己的 active 标记决定。 */
  active?: boolean
  /** 已被这个画布接纳过的节点。用户移出后不会被启动重新灌回。 */
  seen?: NodeId[]
}

export interface ListViewData extends Record<string, unknown> {
  kind: 'list'
  /** 这个列表视图观测的画布节点。 */
  source: NodeId
  /** 当前激活的画布 / 列表视图状态由列表视图节点持有，不写回 canvas。 */
  active?: boolean
}

export interface WorkbenchStowAction {
  label: string
  title?: string
  run(): void
}

/** 收纳语义由 organize 等插件提供；workbench 只负责在画布 / 列表里按它过滤和给动作。 */
export interface WorkbenchStowProvider {
  stowed(): NodeId[]
  action?(nodeId: NodeId): WorkbenchStowAction | null
  drop?(nodeId: NodeId): boolean
  release?(nodeId: NodeId): boolean
}

export interface PlaceOptions {
  x?: number
  y?: number
  role?: RoleName
}

/** 插件挂在工作台根上的 chrome 表面；它由插件提供并随插件一起卸载。 */
export interface WorkbenchSurface {
  /** 创建表面元素；workbench 会把返回的元素放进 chrome 层。 */
  mount(): HTMLElement
  /** 画布数据或视图变化时调用。 */
  refresh?(): void
  /** 拖拽落到该表面时调用；表面自己决定这代表什么。 */
  onDrop?(nodeId: NodeId): void
  /** 世界表面在相机变化时更新自己的屏幕几何。 */
  camera?(camera: Camera): void
}

export interface Workbench {
  /** workbench 自己的 canvas view node；也是节点记录，只存引用和位置。 */
  readonly viewId: NodeId
  /** 列表视图节点；激活状态存在它自己身上。 */
  readonly listViewId: NodeId
  /** 已存在的画布节点；每个画布有各自的 list 节点与布局。 */
  canvases(): NodeId[]
  /** 新建一个画布并返回 node id；默认不激活。 */
  createCanvas(options?: { id?: NodeId; activate?: boolean }): NodeId
  /** 切换当前激活画布；同一时间只渲染一个画布表面。 */
  setCanvas(canvasId: NodeId): boolean
  mount(host: HTMLElement): void
  unmount(): void
  refresh(): void
  /** 表面几何变化（如拖动 dock bar）后，用当前数据和实时 DOM 几何重画连线。 */
  refreshEdges(): void
  place(nodeId: NodeId, options?: PlaceOptions): CanvasItem
  /** 把节点放到屏幕坐标对应的世界位置（顶栏拖入画布用）。 */
  placeAtScreen(nodeId: NodeId, clientX: number, clientY: number, options?: Omit<PlaceOptions, 'x' | 'y'>): CanvasItem | null
  /** 落到 workbench 自己的 surface（如停靠栏）上时交给 surface.drop；否则按屏幕点放置。 */
  dropAt(nodeId: NodeId, clientX: number, clientY: number, options?: Omit<PlaceOptions, 'x' | 'y'>): boolean
  /** 只把从未接纳过的节点铺一次；用户移出的节点不会被启动重新灌回。返回新增数量。 */
  reconcileNodes(nodeIds: NodeId[]): number
  removeItem(nodeId: NodeId): boolean
  items(): CanvasItem[]
  view(): WorkbenchView
  setView(view: WorkbenchView): void
  /** 由收纳插件提供的当前收纳节点集合。 */
  stowed(): NodeId[]
  setStowProvider(provider: WorkbenchStowProvider | undefined): void
  /** workbench 停靠栏里的节点集合；停靠栏属于核心，不依赖收纳插件。 */
  docked(): NodeId[]
  /** 节点拖进停靠栏；不依赖收纳插件。 */
  dropIntoDock(nodeId: NodeId): boolean
  /** 节点从停靠栏拖回画布。 */
  releaseFromDock(nodeId: NodeId): boolean
  dock(): DockConfig
  setDock(patch: Partial<DockConfig>): DockConfig
  /** 按当前阅读顺序做不重叠的书架式排布；只改位置，不改内容。 */
  arrange(): boolean
  undoArrange(): boolean
  canUndoArrange(): boolean
  /** 挂一个插件表面；返回注销函数。表面可参与拖拽落点，但不进入 workbench 内核。 */
  registerSurface(surface: WorkbenchSurface): () => void
}

export class WorkbenchError extends Error {
  readonly code = 'workbench_error'
  constructor(message: string) {
    super(message)
    this.name = 'WorkbenchError'
  }
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 2.5
const clampZoom = (zoom: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom))
const DEFAULT_CAMERA: Camera = { x: 0, y: 0, zoom: 1 }

const readCanvas = (record: NodeRecord | null): CanvasData | null => {
  if (!record || record.owner !== WORKBENCH_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  if (data.kind !== 'canvas' || !Array.isArray(data.items)) return null
  const items: CanvasItem[] = []
  for (const raw of data.items) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue
    const item = raw as Record<string, unknown>
    if (typeof item.node !== 'string' || !item.node) continue
    if (typeof item.x !== 'number' || !Number.isFinite(item.x)) continue
    if (typeof item.y !== 'number' || !Number.isFinite(item.y)) continue
    items.push({
      node: item.node,
      x: item.x,
      y: item.y,
      ...(typeof item.role === 'string' && item.role ? { role: item.role } : {}),
    })
  }
  const rawCamera = data.camera === null || typeof data.camera !== 'object' || Array.isArray(data.camera)
    ? {}
    : (data.camera as Record<string, unknown>)
  const zoom = typeof rawCamera.zoom === 'number' && Number.isFinite(rawCamera.zoom) ? clampZoom(rawCamera.zoom) : 1
  const camera: Camera = {
    x: typeof rawCamera.x === 'number' && Number.isFinite(rawCamera.x) ? rawCamera.x : 0,
    y: typeof rawCamera.y === 'number' && Number.isFinite(rawCamera.y) ? rawCamera.y : 0,
    zoom,
  }
  const seen = Array.isArray(data.seen)
    ? data.seen.filter((id): id is NodeId => typeof id === 'string' && id.length > 0)
    : undefined
  const docked = Array.isArray(data.docked)
    ? [...new Set(data.docked.filter((id): id is NodeId => typeof id === 'string' && id.length > 0))]
    : undefined
  const rawDock = data.dock === null || typeof data.dock !== 'object' || Array.isArray(data.dock)
    ? {}
    : (data.dock as Record<string, unknown>)
  const dock: DockConfig = {
    mode: rawDock.mode === 'window' ? 'window' : 'panel',
    x: typeof rawDock.x === 'number' && Number.isFinite(rawDock.x) ? rawDock.x : DEFAULT_DOCK.x,
    y: typeof rawDock.y === 'number' && Number.isFinite(rawDock.y) ? rawDock.y : DEFAULT_DOCK.y,
    w: typeof rawDock.w === 'number' && Number.isFinite(rawDock.w) && rawDock.w > 0 ? rawDock.w : DEFAULT_DOCK.w,
    h: typeof rawDock.h === 'number' && Number.isFinite(rawDock.h) && rawDock.h > 0 ? rawDock.h : DEFAULT_DOCK.h,
  }
  return {
    kind: 'canvas',
    items,
    camera,
    dock,
    ...(data.active === true ? { active: true } : {}),
    ...(seen ? { seen } : {}),
    ...(docked ? { docked } : {}),
  }
}

const readList = (record: NodeRecord | null | undefined): ListViewData | null => {
  if (!record || record.owner !== WORKBENCH_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  if (data.kind !== 'list' || typeof data.source !== 'string' || !data.source) return null
  return { kind: 'list', source: data.source, ...(data.active === true ? { active: true } : {}) }
}

const readLegacyListView = (record: NodeRecord | null | undefined): boolean => {
  if (!record || record.owner !== WORKBENCH_OWNER) return false
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return false
  const data = record.data as Record<string, unknown>
  return data.kind === 'canvas' && data.view === 'list'
}

const STYLE_ID = 'skein-workbench-style'
const injectWorkbenchStyle = (): void => {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    .skein-workbench { position: relative; width: 100%; height: 100%; overflow: hidden; cursor: grab; user-select: none;
      background-color: var(--skein-bg, #1e1e1e);
      background-image: radial-gradient(circle, var(--skein-grid, rgba(255,255,255,.08)) 1.15px, transparent 1.15px);
      background-size: 26px 26px; }
    .skein-workbench::before { content: ''; position: absolute; inset: 0; z-index: 0; pointer-events: none;
      background: radial-gradient(1100px 520px at 50% -10%, var(--skein-accent-soft, rgba(110,168,254,.14)), transparent 68%);
      opacity: .5; }
    .skein-workbench.is-panning { cursor: grabbing; }
    .skein-workbench.is-connecting { cursor: crosshair; }
    .skein-workbench-scene { position: absolute; inset: 0; z-index: 1; transform-origin: 0 0; }
    .skein-workbench-edges { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; z-index: 0; }
    .skein-workbench-edge { fill: none; stroke: var(--skein-border-strong, #4a4a4a); stroke-width: 2; pointer-events: none; }
    .skein-workbench-port { position: absolute; right: -7px; top: 50%; z-index: 4; width: 14px; height: 14px; margin-top: -7px;
      padding: 0; border-radius: 50%; background: var(--skein-bg-secondary, #262626);
      border: 1px solid var(--skein-border-strong, #4a4a4a); cursor: crosshair; opacity: .55;
      transition: opacity .12s ease, background .12s ease, border-color .12s ease; }
    .skein-workbench-node:hover > .skein-workbench-port, .skein-workbench-port:focus-visible { opacity: 1; }
    .skein-workbench-port:hover, .skein-workbench-port:focus-visible { background: var(--skein-accent, #7c9cff);
      border-color: var(--skein-accent, #7c9cff); outline: 2px solid var(--skein-accent-soft, rgba(110,168,254,.14)); outline-offset: 2px; }
    .skein-workbench-node.is-connecting { outline: 2px solid var(--skein-accent, #7c9cff); outline-offset: 3px; }
    .skein-workbench-connect-hint { position: fixed; left: 50%; bottom: 30px; z-index: 3000; transform: translateX(-50%);
      padding: 8px 14px; color: var(--skein-text, #dcddde); background: var(--skein-bg-secondary, #262626);
      border: 1px solid var(--skein-border-strong, #4a4a4a); border-radius: 999px; box-shadow: var(--skein-shadow-2, 0 8px 24px rgba(0,0,0,.34));
      font: 12px/1.4 var(--skein-font-ui, system-ui, sans-serif); pointer-events: none; }
    .skein-workbench-node { position: absolute; box-sizing: border-box; cursor: grab;
      touch-action: none; outline: none; }
    .skein-workbench-node:active { cursor: grabbing; }
    .skein-workbench-node.skein-pointer-dragging { z-index: 100; }
    .skein-workbench-node:focus-visible { outline: 2px solid var(--skein-accent, #7c9cff); outline-offset: 2px; }
    .skein-workbench-missing { box-sizing: border-box; padding: 10px; border: 1px dashed #666;
      border-radius: 8px; color: #999; font: 12px/1.4 system-ui, sans-serif; }
    .skein-workbench-chrome { position: absolute; inset: 0; z-index: 6; pointer-events: none; }
.skein-workbench-dock { position: absolute; z-index: 6; box-sizing: border-box; display: flex;
  align-items: center; gap: 8px; padding: 0 12px; color: var(--skein-text-faint, #999);
  background: transparent; border: 1px dashed var(--skein-border, #363636); border-radius: var(--skein-radius-m, 8px);
  font: 11px/1 var(--skein-font-ui, system-ui, sans-serif); pointer-events: auto; user-select: none;
  cursor: grab; touch-action: none; opacity: .78; transition: opacity .12s ease, border-color .12s ease; }
.skein-workbench-dock:hover, .skein-workbench-dock:focus-within { opacity: 1; border-color: var(--skein-border-strong, #4a4a4a); }
.skein-workbench-dock:active { cursor: grabbing; }
.skein-workbench-dock[hidden] { display: none; }
.skein-workbench-dock-list { display: flex; flex-wrap: wrap; align-content: flex-start; align-items: center; gap: 6px;
  flex: 1; min-width: 0; max-height: 100%; box-sizing: border-box; padding-right: 22px; overflow: auto; scrollbar-width: none; }
.skein-workbench-dock-list::-webkit-scrollbar { display: none; }
.skein-workbench-dock-list[hidden] { display: none; }
.skein-workbench-dock-hint { flex: 1; text-align: center; color: var(--skein-text-faint, #999); }
.skein-workbench-dock-hint[hidden] { display: none; }
.skein-workbench-dock-chip { flex: none; height: 34px; max-width: 220px; padding: 0; background: transparent; border: 0;
  cursor: pointer; overflow: hidden; }
.skein-workbench-dock-chip-content { display: flex; width: 100%; height: 100%; min-width: 0; }
.skein-workbench-dock-chip-content > * { width: 100%; height: 100%; }
.skein-workbench-dock-chip:disabled { cursor: default; opacity: .55; }
.skein-workbench-dock-pin { position: absolute; top: 4px; right: 4px; z-index: 3; width: 20px; height: 20px; padding: 0;
  display: inline-flex; align-items: center; justify-content: center; color: inherit; background: transparent; border: 0;
  border-radius: var(--skein-radius-s, 4px); font-size: 11px; line-height: 1; cursor: pointer; opacity: 0;
  transition: opacity .12s ease, background .12s ease; }
.skein-workbench-dock-pin:hover, .skein-workbench-dock-pin:focus-visible { background: var(--skein-bg-hover, rgba(255,255,255,.06)); }
.skein-workbench-dock:hover .skein-workbench-dock-pin,
.skein-workbench-dock:focus-within .skein-workbench-dock-pin,
.skein-workbench-dock-pin[aria-pressed="true"] { opacity: 1; }
.skein-workbench-dock-resize { position: absolute; right: 0; bottom: 0; z-index: 3; width: 14px; height: 14px;
  cursor: nwse-resize; opacity: 0; }
.skein-workbench-dock-resize::after { content: ''; position: absolute; right: 3px; bottom: 3px; width: 7px; height: 7px;
  border-right: 1.5px solid var(--skein-border-strong, #4a4a4a); border-bottom: 1.5px solid var(--skein-border-strong, #4a4a4a); }
.skein-workbench-dock:hover .skein-workbench-dock-resize,
.skein-workbench-dock:focus-within .skein-workbench-dock-resize { opacity: 1; }
.skein-workbench-dock-ghost { position: fixed; z-index: 2000; pointer-events: none; padding: 6px 10px; color: var(--skein-text);
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-accent-line); border-radius: var(--skein-radius-m);
  box-shadow: var(--skein-shadow-2); font: 12px/1.2 var(--skein-font-ui); opacity: .92; }
    .skein-workbench-list { position: absolute; inset: 0; z-index: 2; overflow: auto; padding: 74px 24px 30px;
      display: flex; flex-direction: column; gap: 5px; background: var(--skein-bg, #1e1e1e); }
    .skein-workbench-list[hidden] { display: none; }
    .skein-workbench-list-heading { margin: 10px 0 2px; color: var(--skein-text-faint, #999);
      font: 600 10px/1.4 var(--skein-font-ui, system-ui, sans-serif); letter-spacing: .07em; text-transform: uppercase; }
    .skein-workbench-list-row { display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box;
      padding: 4px 6px; color: var(--skein-text, #dcddde); background: var(--skein-bg-secondary, #262626);
      border: 1px solid var(--skein-border, #363636); border-radius: var(--skein-radius-m, 8px); cursor: pointer; }
    .skein-workbench-list-row:hover { border-color: var(--skein-border-strong, #4a4a4a); background: var(--skein-bg-elevated, #2a2a2a); }
    .skein-workbench-list-row:focus-visible { outline: 2px solid var(--skein-accent, #7c9cff); outline-offset: -2px; }
    .skein-workbench-list-content { flex: 1; min-width: 0; height: auto; display: flex; }
    .skein-workbench-list-action { flex: none; height: 24px; padding: 0 9px; color: var(--skein-text-muted, #b3b3b3);
      background: transparent; border: 1px solid var(--skein-border, #363636); border-radius: var(--skein-radius-s, 4px);
      font: 10.5px/1 var(--skein-font-ui, system-ui, sans-serif); cursor: pointer; }
    .skein-workbench-list-action:hover { color: var(--skein-text, #dcddde); background: var(--skein-bg-hover, rgba(255,255,255,.06)); }
    .skein-workbench-list-empty { padding: 20px; color: var(--skein-text-faint, #999); font-size: 12px; }
  `
  document.head.appendChild(style)
}

interface Rendered {
  item: CanvasItem
  record: NodeRecord
  interpretation: ProtocolInterpretation | null
  wrapper: HTMLElement
  size: { w: number; h: number }
}

interface DockRendered {
  item: CanvasItem
  record: NodeRecord
  interpretation: ProtocolInterpretation | null
  box: { x: number; y: number; w: number; h: number }
}

interface RelationProvider {
  create(from: NodeId, to: NodeId, text?: string, form?: string): NodeRecord
  edit?(id: NodeId): Promise<void> | void
}

interface NoteProvider {
  create(options?: { title?: string; source?: string; path?: string }): Promise<NodeRecord>
}

interface DragState {
  nodeId: NodeId
  item: CanvasItem
  wrapper: HTMLElement
  zoom: number
  x0: number
  y0: number
}

interface PanState {
  cameraX: number
  cameraY: number
}

const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest('button, a, input, textarea, select, [contenteditable="true"]') !== null

export class WorkbenchServiceImpl extends Service implements Workbench {
  private activeCanvasId: NodeId
  private host: HTMLElement | null = null
  private root: HTMLElement | null = null
  private scene: HTMLElement | null = null
  private camera: Camera = { ...DEFAULT_CAMERA }
  private readonly rendered = new Map<NodeId, Rendered>()
  private readonly dockRendered = new Map<NodeId, DockRendered>()
  private readonly listeners = new AbortController()
  private drag: DragState | null = null
  private pan: PanState | null = null
  private refreshDeferred = false
  private edgeLayer: SVGSVGElement | null = null
  private relations: RelationProvider | undefined
  private notes: NoteProvider | undefined
  private creatingNote = false
  private connectFrom: NodeId | null = null
  private connectHint: HTMLElement | null = null
  private connectListeners: AbortController | null = null
  private listHost: HTMLElement | null = null
  private chromeHost: HTMLElement | null = null
  private readonly surfaces = new Map<WorkbenchSurface, { element: HTMLElement | null }>()
  private mode: WorkbenchView = 'canvas'
  private arrangementUndo: Record<NodeId, { x: number; y: number }> | null = null
  private stowProvider: WorkbenchStowProvider | undefined

  get viewId(): NodeId {
    return this.activeCanvasId
  }

  get listViewId(): NodeId {
    return this.ensureListFor(this.activeCanvasId)
  }

  constructor(ctx: Context) {
    super(ctx, 'workbench')
    const canvases = this.ctx.nodes.list(WORKBENCH_OWNER).filter((record) => readCanvas(record) !== null)
    const chosen =
      canvases.find((record) => readCanvas(record)?.active === true) ??
      canvases[0] ??
      this.ctx.nodes.spawn(WORKBENCH_OWNER, {
        kind: 'canvas',
        items: [],
        camera: { ...DEFAULT_CAMERA },
        dock: { ...DEFAULT_DOCK },
        active: true,
      } satisfies CanvasData as NodeData)
    const legacyList = readLegacyListView(chosen)
    for (const record of canvases) {
      const data = readCanvas(record)
      if (!data) continue
      const shouldBeActive = record.id === chosen.id
      if ((data.active === true) !== shouldBeActive) {
        this.ctx.nodes.update(record.id, WORKBENCH_OWNER, {
          ...data,
          active: shouldBeActive,
        } as CanvasData as NodeData)
      }
    }
    this.activeCanvasId = chosen.id
    this.ensureListFor(chosen.id, legacyList)
    if (legacyList) {
      const canvasData = readCanvas(chosen)
      if (canvasData) this.updateCanvas(canvasData)
    }
  }

  private ensureListFor(canvasId: NodeId, activate = false): NodeId {
    const nodes = this.ctx.nodes
    const existing = nodes.list(WORKBENCH_OWNER).find((record) => readList(record)?.source === canvasId)
    if (existing) {
      const data = readList(existing)
      if (activate && data?.active !== true) {
        nodes.update(existing.id, WORKBENCH_OWNER, {
          kind: 'list',
          source: canvasId,
          active: true,
        } as ListViewData as NodeData)
      }
      return existing.id
    }
    const id = canvasId === this.activeCanvasId && !nodes.get('workbench-list') ? 'workbench-list' : undefined
    const record = nodes.spawn(
      WORKBENCH_OWNER,
      { kind: 'list', source: canvasId, ...(activate ? { active: true } : {}) } as ListViewData as NodeData,
      id ? { id } : undefined,
    )
    return record.id
  }

  canvases(): NodeId[] {
    return this.ctx.nodes
      .list(WORKBENCH_OWNER)
      .filter((record) => readCanvas(record) !== null)
      .map((record) => record.id)
  }

  createCanvas(options: { id?: NodeId; activate?: boolean } = {}): NodeId {
    const record = this.ctx.nodes.spawn(
      WORKBENCH_OWNER,
      {
        kind: 'canvas',
        items: [],
        camera: { ...DEFAULT_CAMERA },
        dock: { ...DEFAULT_DOCK },
      } satisfies CanvasData as NodeData,
      options.id ? { id: options.id } : undefined,
    )
    this.ensureListFor(record.id)
    if (options.activate) this.setCanvas(record.id)
    return record.id
  }

  setCanvas(canvasId: NodeId): boolean {
    const next = this.ctx.nodes.get(canvasId)
    const nextData = readCanvas(next)
    if (!next || !nextData) return false
    if (canvasId === this.activeCanvasId) return true
    const current = this.ctx.nodes.get(this.activeCanvasId)
    const currentData = readCanvas(current)
    if (current && currentData) {
      this.ctx.nodes.update(current.id, WORKBENCH_OWNER, { ...currentData, active: false } as CanvasData as NodeData)
    }
    this.ctx.nodes.update(next.id, WORKBENCH_OWNER, { ...nextData, active: true } as CanvasData as NodeData)
    this.activeCanvasId = canvasId
    this.ensureListFor(canvasId)
    this.arrangementUndo = null
    if (this.mounted) this.refresh()
    return true
  }

  setRelations(relations: RelationProvider | undefined): void {
    this.relations = relations
    if (this.mounted) this.refresh()
  }

  setNotes(notes: NoteProvider | undefined): void {
    this.notes = notes
  }

  private updateCanvas(data: CanvasData): void {
    this.ctx.nodes.update(this.viewId, WORKBENCH_OWNER, data as NodeData)
  }

  refreshEdges(): void {
    this.renderEdges()
  }

  items(): CanvasItem[] {
    return (readCanvas(this.ctx.nodes.get(this.viewId))?.items ?? []).map((item) => ({ ...item }))
  }

  place(nodeId: NodeId, options: PlaceOptions = {}): CanvasItem {
    if (nodeId === this.viewId) throw new WorkbenchError('不能把 view 放进它自己')
    if (!this.ctx.nodes.get(nodeId)) throw new WorkbenchError(`节点不存在：${nodeId}`)
    const data = readCanvas(this.ctx.nodes.get(this.viewId)) ?? { kind: 'canvas', items: [], camera: { ...DEFAULT_CAMERA }, dock: { ...DEFAULT_DOCK } }
    const index = data.items.findIndex((item) => item.node === nodeId)
    const previous = index >= 0 ? data.items[index] : undefined
    const role = options.role ?? previous?.role
    const next: CanvasItem = {
      node: nodeId,
      x: options.x ?? previous?.x ?? 80 + (data.items.length % 4) * 320,
      y: options.y ?? previous?.y ?? 80 + Math.floor(data.items.length / 4) * 190,
      ...(role ? { role } : {}),
    }
    if (index >= 0) data.items[index] = next
    else data.items.push(next)
    // 显式放置也属于「接纳过」：用户之后移出时，启动不能又把它灌回来。
    const seen = new Set(data.seen ?? data.items.map((item) => item.node))
    seen.add(nodeId)
    data.seen = [...seen]
    if (data.docked?.includes(nodeId)) data.docked = data.docked.filter((id) => id !== nodeId)
    this.updateCanvas(data)
    if (this.mounted) this.refresh()
    return { ...next }
  }

  placeAtScreen(
    nodeId: NodeId,
    clientX: number,
    clientY: number,
    options: Omit<PlaceOptions, 'x' | 'y'> = {},
  ): CanvasItem | null {
    if (!this.root) return null
    const record = this.ctx.nodes.get(nodeId)
    if (!record) return null
    const role = options.role ?? 'card'
    const interpretation = this.ctx.protocols.interpret(record, role)
    const size = interpretation?.role.measure?.(record, {}) ?? { w: 150, h: 40 }
    const rect = this.root.getBoundingClientRect()
    const worldX = (clientX - rect.left - this.camera.x) / this.camera.zoom
    const worldY = (clientY - rect.top - this.camera.y) / this.camera.zoom
    return this.place(nodeId, {
      ...options,
      x: worldX - size.w / 2,
      y: worldY - size.h / 2,
    })
  }

  dropAt(
    nodeId: NodeId,
    clientX: number,
    clientY: number,
    options: Omit<PlaceOptions, 'x' | 'y'> = {},
  ): boolean {
    if (!this.ctx.nodes.get(nodeId)) return false
    const surface = this.surfaceAt(clientX, clientY)
    if (surface) {
      // 从工具栏 / 其他表面拖来的节点可能还不在 workbench 里；先落到落点，再交给 surface。
      if (!this.placeAtScreen(nodeId, clientX, clientY, options)) return false
      surface.onDrop?.(nodeId)
      this.refresh()
      return true
    }
    return this.placeAtScreen(nodeId, clientX, clientY, options) !== null
  }

  reconcileNodes(nodeIds: NodeId[]): number {
    const current = readCanvas(this.ctx.nodes.get(this.viewId)) ?? {
      kind: 'canvas',
      items: [],
      camera: { ...DEFAULT_CAMERA },
      dock: { ...DEFAULT_DOCK },
    }
    const data: CanvasData = {
      ...current,
      items: current.items.map((item) => ({ ...item })),
      camera: { ...current.camera },
    }
    // 第一次迁移：把已有 items 视作已经接纳；之后 seen 才是用户主权记录。
    const seen = new Set(data.seen ?? data.items.map((item) => item.node))
    let added = 0
    for (const nodeId of nodeIds) {
      if (!this.ctx.nodes.get(nodeId) || seen.has(nodeId)) continue
      seen.add(nodeId)
      if (data.items.some((item) => item.node === nodeId)) continue
      data.items.push({
        node: nodeId,
        x: 80 + (data.items.length % 4) * 320,
        y: 80 + Math.floor(data.items.length / 4) * 190,
      })
      added += 1
    }
    // 已删除的节点从 seen 里回收；同 id 重新出现时可再次被接纳。
    const alive = [...seen].filter((id) => this.ctx.nodes.get(id) !== null)
    data.seen = alive
    this.updateCanvas(data)
    if (this.mounted) this.refresh()
    return added
  }

  removeItem(nodeId: NodeId): boolean {
    const data = readCanvas(this.ctx.nodes.get(this.viewId))
    if (!data) return false
    const before = data.items.length
    data.items = data.items.filter((item) => item.node !== nodeId)
    if (data.items.length === before) return false
    if (data.docked?.includes(nodeId)) data.docked = data.docked.filter((id) => id !== nodeId)
    this.updateCanvas(data)
    if (this.mounted) this.refresh()
    return true
  }

  view(): WorkbenchView {
    return readList(this.ctx.nodes.get(this.listViewId))?.active === true ? 'list' : 'canvas'
  }

  setView(view: WorkbenchView): void {
    if (this.view() === view) return
    const list = this.ctx.nodes.get(this.listViewId)
    if (!list) return
    this.ctx.nodes.update(list.id, WORKBENCH_OWNER, {
      kind: 'list',
      source: this.viewId,
      active: view === 'list',
    } as ListViewData as NodeData)
    if (this.mounted) this.refresh()
  }

  stowed(): NodeId[] {
    const ids = this.stowProvider?.stowed() ?? []
    const present = new Set(this.items().map((item) => item.node))
    return ids.filter((id) => present.has(id))
  }

  docked(): NodeId[] {
    const ids = readCanvas(this.ctx.nodes.get(this.viewId))?.docked ?? []
    const present = new Set(this.items().map((item) => item.node))
    return ids.filter((id) => present.has(id))
  }

  setStowProvider(provider: WorkbenchStowProvider | undefined): void {
    this.stowProvider = provider
    if (this.mounted) this.refresh()
  }

  dropIntoDock(nodeId: NodeId): boolean {
    const data = readCanvas(this.ctx.nodes.get(this.viewId))
    if (!data || !data.items.some((item) => item.node === nodeId)) return false
    if (data.docked?.includes(nodeId)) return true
    data.docked = [...(data.docked ?? []), nodeId]
    this.updateCanvas(data)
    if (this.mounted) this.refresh()
    return true
  }

  releaseFromDock(nodeId: NodeId): boolean {
    const data = readCanvas(this.ctx.nodes.get(this.viewId))
    if (!data?.docked?.includes(nodeId)) return false
    data.docked = data.docked.filter((id) => id !== nodeId)
    this.updateCanvas(data)
    if (this.mounted) this.refresh()
    return true
  }

  private stowedSet(): Set<NodeId> {
    return new Set(this.stowed())
  }

  private dockedSet(): Set<NodeId> {
    return new Set(this.docked())
  }

  dock(): DockConfig {
    return { ...(readCanvas(this.ctx.nodes.get(this.viewId))?.dock ?? DEFAULT_DOCK) }
  }

  setDock(patch: Partial<DockConfig>): DockConfig {
    const current = readCanvas(this.ctx.nodes.get(this.viewId))
    const data: CanvasData = current ?? {
      kind: 'canvas',
      items: [],
      camera: { ...DEFAULT_CAMERA },
      dock: { ...DEFAULT_DOCK },
    }
    const next = { ...data.dock, ...patch }
    data.dock = {
      mode: next.mode === 'window' ? 'window' : 'panel',
      x: Number.isFinite(next.x) ? next.x : data.dock.x,
      y: Number.isFinite(next.y) ? next.y : data.dock.y,
      w: Number.isFinite(next.w) ? Math.max(120, next.w) : data.dock.w,
      h: Number.isFinite(next.h) ? Math.max(36, next.h) : data.dock.h,
    }
    this.updateCanvas(data)
    if (this.mounted) this.refresh()
    return { ...data.dock }
  }

  registerSurface(surface: WorkbenchSurface): () => void {
    const entry = { element: null as HTMLElement | null }
    this.surfaces.set(surface, entry)
    if (this.chromeHost) this.mountSurface(surface, entry)
    return () => {
      if (this.surfaces.get(surface) !== entry) return
      this.surfaces.delete(surface)
      entry.element?.remove()
      entry.element = null
    }
  }

  private mountSurface(surface: WorkbenchSurface, entry: { element: HTMLElement | null }): void {
    if (!this.chromeHost || entry.element) return
    const element = surface.mount()
    entry.element = element
    this.chromeHost.appendChild(element)
    surface.refresh?.()
  }

  arrange(): boolean {
    const data = readCanvas(this.ctx.nodes.get(this.viewId))
    if (!data) return false
    const stowed = this.stowedSet()
    const docked = this.dockedSet()
    const visible = data.items.filter((item) => !stowed.has(item.node) && !docked.has(item.node))
    if (visible.length === 0) return false
    this.arrangementUndo = Object.fromEntries(data.items.map((item) => [item.node, { x: item.x, y: item.y }]))
    const sorted = [...visible].sort((a, b) => a.y - b.y || a.x - b.x || a.node.localeCompare(b.node))
    const width = this.host?.clientWidth || this.root?.clientWidth || 1280
    const margin = 48
    const gapX = 24
    const gapY = 24
    let x = margin
    let y = margin
    let rowHeight = 0
    for (const item of sorted) {
      const record = this.ctx.nodes.get(item.node)
      const interpretation = record ? this.ctx.protocols.interpret(record, item.role ?? 'card') : null
      const size = record && interpretation?.role.measure ? interpretation.role.measure(record, {}) : { w: 240, h: 150 }
      if (x > margin && x + size.w > width - margin) {
        x = margin
        y += rowHeight + gapY
        rowHeight = 0
      }
      item.x = x
      item.y = y
      x += size.w + gapX
      rowHeight = Math.max(rowHeight, size.h)
    }
    this.updateCanvas(data)
    if (this.mounted) this.refresh()
    return true
  }

  canUndoArrange(): boolean {
    return this.arrangementUndo !== null
  }

  undoArrange(): boolean {
    const previous = this.arrangementUndo
    if (!previous) return false
    const data = readCanvas(this.ctx.nodes.get(this.viewId))
    if (!data) return false
    for (const item of data.items) {
      const before = previous[item.node]
      if (!before) continue
      item.x = before.x
      item.y = before.y
    }
    this.arrangementUndo = null
    this.updateCanvas(data)
    if (this.mounted) this.refresh()
    return true
  }

  mount(host: HTMLElement): void {
    this.unmount()
    injectWorkbenchStyle()
    this.host = host
    const root = document.createElement('div')
    root.className = 'skein-workbench'
    root.tabIndex = -1
    root.addEventListener('pointerdown', (event) => this.onPointerDown(event), { signal: this.listeners.signal })
    root.addEventListener('keydown', (event) => this.onKeyDown(event), { signal: this.listeners.signal })
    root.addEventListener('wheel', (event) => this.onWheel(event), { passive: false, signal: this.listeners.signal })
    root.addEventListener('dblclick', (event) => {
      void this.onDoubleClick(event)
    }, { signal: this.listeners.signal })
    const scene = document.createElement('div')
    scene.className = 'skein-workbench-scene'
    root.appendChild(scene)
    const list = document.createElement('div')
    list.className = 'skein-workbench-list'
    list.hidden = true
    root.appendChild(list)
    const chrome = document.createElement('div')
    chrome.className = 'skein-workbench-chrome'
    root.appendChild(chrome)
    host.replaceChildren(root)
    this.root = root
    this.scene = scene
    this.listHost = list
    this.chromeHost = chrome
    this.refresh()
    for (const [surface, entry] of this.surfaces) this.mountSurface(surface, entry)
  }

  unmount(): void {
    this.cancelDrag()
    this.cancelConnect()
    this.rendered.clear()
    this.dockRendered.clear()
    this.edgeLayer = null
    this.listHost = null
    this.chromeHost = null
    for (const entry of this.surfaces.values()) entry.element = null
    this.root?.remove()
    this.root = null
    this.scene = null
    this.host = null
  }

  get mounted(): boolean {
    return this.root !== null
  }

  refresh(): void {
    if (this.drag || this.pan) {
      this.refreshDeferred = true
      return
    }
    this.refreshDeferred = false
    const scene = this.scene
    if (!scene) return
    this.cancelConnect()
    for (const entry of this.rendered.values()) {
      entry.interpretation?.role.destroy?.(entry.record, {
        node: entry.record,
        role: entry.item.role ?? 'card',
        element: entry.wrapper,
      })
    }
    this.rendered.clear()
    this.dockRendered.clear()
    scene.replaceChildren()
    this.edgeLayer = null
    injectWorkbenchStyle()
    const data = readCanvas(this.ctx.nodes.get(this.viewId))
    if (!data) return
    const present = data.items.filter((item) => this.ctx.nodes.get(item.node) !== null)
    if (present.length !== data.items.length) {
      data.items = present
      const alive = new Set(present.map((item) => item.node))
      if (data.docked?.some((id) => !alive.has(id))) data.docked = data.docked.filter((id) => alive.has(id))
      this.updateCanvas(data)
    }
    this.mode = this.view()
    for (const [surface, entry] of this.surfaces) if (entry.element) surface.refresh?.()
    if (this.mode === 'list') {
      scene.hidden = true
      if (this.listHost) this.listHost.hidden = false
      this.renderList(data)
      return
    }
    scene.hidden = false
    if (this.listHost) this.listHost.hidden = true
    this.camera = { ...data.camera }
    this.applyCamera()
    const edges = this.createEdgeLayer()
    scene.appendChild(edges)
    this.edgeLayer = edges
    const stowed = this.stowedSet()
    const docked = this.dockedSet()
    for (const item of data.items) {
      if (stowed.has(item.node) || docked.has(item.node)) continue
      const wrapper = this.renderItem(item)
      scene.appendChild(wrapper)
    }
    this.renderEdges()
  }

  private renderList(data: CanvasData): void {
    const host = this.listHost
    if (!host) return
    host.replaceChildren()
    const stowedSet = this.stowedSet()
    const dockedSet = this.dockedSet()
    const visible = data.items
      .filter((item) => !stowedSet.has(item.node) && !dockedSet.has(item.node))
      .sort((a, b) => a.y - b.y || a.x - b.x || a.node.localeCompare(b.node))
    const docked = data.items
      .filter((item) => dockedSet.has(item.node) && !stowedSet.has(item.node))
      .sort((a, b) => a.y - b.y || a.x - b.x || a.node.localeCompare(b.node))
    const stowed = data.items
      .filter((item) => stowedSet.has(item.node))
      .sort((a, b) => a.y - b.y || a.x - b.x || a.node.localeCompare(b.node))
    if (visible.length === 0 && docked.length === 0 && stowed.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-workbench-list-empty'
      empty.textContent = '画布上还没有节点。'
      host.appendChild(empty)
      return
    }
    const addSection = (title: string, items: CanvasItem[]): void => {
      if (items.length === 0) return
      const heading = document.createElement('div')
      heading.className = 'skein-workbench-list-heading'
      heading.textContent = `${title} · ${items.length}`
      host.appendChild(heading)
      for (const item of items) {
        const record = this.ctx.nodes.get(item.node)
        if (!record) continue
        const interpretation = this.ctx.protocols.interpret(record, 'row')
        if (!interpretation) continue
        const row = document.createElement('div')
        row.className = 'skein-workbench-list-row'
        row.dataset.nodeId = item.node
        const content = document.createElement('div')
        content.className = 'skein-workbench-list-content'
        const width = this.host?.clientWidth
        const size = interpretation.role.measure?.(record, width ? { availW: width } : {}) ?? { w: 320, h: 44 }
        content.style.height = `${size.h}px`
        try {
          interpretation.role.render?.(record, { node: record, role: 'row', element: content })
        } catch (error) {
          this.ctx.logger.warn('列表协议渲染失败', error)
          content.textContent = '协议渲染失败'
        }
        const activate = interpretation.role.activate
        if (activate) {
          row.tabIndex = 0
          // 行内含停靠 / 取出等操作按钮，不能用 button role 包住它们。
          row.setAttribute('role', 'article')
          const a11y = interpretation.role.a11y?.(record)
          if (a11y?.label) row.setAttribute('aria-label', a11y.label)
          row.addEventListener('click', (event) => {
            if (isInteractive(event.target)) return
            this.activate(item.node)
          })
          row.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            this.activate(item.node)
          })
        }
        const actionSpec = this.stowProvider?.action?.(item.node) ?? null
        if (actionSpec) {
          const action = document.createElement('button')
          action.type = 'button'
          action.className = 'skein-workbench-list-action'
          action.textContent = actionSpec.label
          if (actionSpec.title) action.title = actionSpec.title
          action.addEventListener('click', (event) => {
            event.stopPropagation()
            event.preventDefault()
            actionSpec.run()
          })
          row.append(content, action)
        } else {
          row.append(content)
        }
        host.appendChild(row)
      }
    }
    addSection('画布', visible)
    addSection('停靠栏', docked)
    addSection('收纳槽', stowed)
  }

  private createEdgeLayer(): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.classList.add('skein-workbench-edges')
    svg.setAttribute('aria-hidden', 'true')
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
    const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker')
    marker.setAttribute('id', 'skein-workbench-arrow')
    marker.setAttribute('viewBox', '0 0 8 8')
    marker.setAttribute('refX', '7')
    marker.setAttribute('refY', '4')
    marker.setAttribute('markerWidth', '7')
    marker.setAttribute('markerHeight', '7')
    marker.setAttribute('orient', 'auto-start-reverse')
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    arrow.setAttribute('d', 'M0,0 L8,4 L0,8 z')
    arrow.setAttribute('fill', 'var(--skein-border-strong, #4a4a4a)')
    marker.appendChild(arrow)
    defs.appendChild(marker)
    svg.appendChild(defs)
    return svg
  }

  private renderEdges(): void {
    const layer = this.edgeLayer
    if (!layer) return
    // 连线几何每次从当前 canvas 数据 + 实时 DOM 重建，不能信任意
    // rendered / dockRendered 里缓存的坐标；缓存只保留角色与尺寸元数据。
    const data = readCanvas(this.ctx.nodes.get(this.viewId))
    if (data) this.collectDockRendered(data)
    const items = new Map<NodeId, CanvasItem>()
    for (const item of data?.items ?? []) items.set(item.node, item)
    const defs = layer.querySelector('defs')
    for (const child of [...layer.children]) {
      if (child !== defs) child.remove()
    }
    const entries = [...this.rendered.values(), ...this.dockRendered.values()]
    for (const entry of entries) {
      const connections = entry.interpretation?.role.connections?.(entry.record) ?? []
      for (const connection of connections) {
        const from = this.edgeBox(connection.from, items)
        const to = this.edgeBox(connection.to, items)
        if (!from || !to) continue
        if (from.w <= 0 || from.h <= 0 || to.w <= 0 || to.h <= 0) continue
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.classList.add('skein-workbench-edge')
        path.dataset.from = connection.from
        path.dataset.to = connection.to
        path.setAttribute('d', this.curve(from, to))
        path.setAttribute('marker-end', 'url(#skein-workbench-arrow)')
        layer.appendChild(path)
      }
    }
  }

  private edgeBox(nodeId: NodeId, items: ReadonlyMap<NodeId, CanvasItem>): { x: number; y: number; w: number; h: number } | null {
    const docked = this.dockRendered.get(nodeId)
    if (docked) return { ...docked.box }
    const entry = this.rendered.get(nodeId)
    if (!entry) return null
    const item = this.drag?.nodeId === nodeId ? this.drag.item : items.get(nodeId) ?? entry.item
    return { x: item.x, y: item.y, w: entry.size.w, h: entry.size.h }
  }

  private collectDockRendered(data: CanvasData): void {
    this.dockRendered.clear()
    const root = this.root
    if (!root) return
    const rootRect = root.getBoundingClientRect()
    const zoom = this.camera.zoom || 1
    const chips = new Map<NodeId, HTMLElement>()
    for (const chip of root.querySelectorAll<HTMLElement>('.skein-workbench-dock-chip[data-node-id]')) {
      const id = chip.dataset.nodeId
      if (id) chips.set(id, chip)
    }
    const docked = this.dockedSet()
    for (const item of data.items) {
      if (!docked.has(item.node)) continue
      const chip = chips.get(item.node)
      if (!chip) continue
      const record = this.ctx.nodes.get(item.node)
      if (!record) continue
      const interpretation = this.ctx.protocols.interpret(record, item.role ?? 'card')
      if (!interpretation) continue
      const rect = chip.getBoundingClientRect()
      // 停靠栏宽度不足时 chip 会被横向裁掉；被裁掉的部分不是可见节点，
      // 连线端点也不能继续画在栏外。取 chip 与滚动视口的交集。
      const viewport = chip.closest<HTMLElement>('.skein-workbench-dock-list')?.getBoundingClientRect()
      let left = rect.left
      let top = rect.top
      let right = rect.right
      let bottom = rect.bottom
      if (viewport && viewport.width > 0 && viewport.height > 0) {
        left = Math.max(left, viewport.left)
        top = Math.max(top, viewport.top)
        right = Math.min(right, viewport.right)
        bottom = Math.min(bottom, viewport.bottom)
        if (right <= left || bottom <= top) continue
      }
      this.dockRendered.set(item.node, {
        item,
        record,
        interpretation,
        box: {
          x: (left - rootRect.left - this.camera.x) / zoom,
          y: (top - rootRect.top - this.camera.y) / zoom,
          w: (right - left) / zoom,
          h: (bottom - top) / zoom,
        },
      })
    }
  }

  /** 从源框边缘接到目标框边缘；目标在左边时反向取边。 */
  private curve(from: { x: number; y: number; w: number; h: number }, to: { x: number; y: number; w: number; h: number }): string {
    const forward = to.x >= from.x + from.w / 2
    const ax = forward ? from.x + from.w : from.x
    const ay = from.y + from.h / 2
    const bx = forward ? to.x : to.x + to.w
    const by = to.y + to.h / 2
    const bend = Math.max(40, Math.abs(bx - ax) / 2)
    const c1 = ax + (forward ? bend : -bend)
    const c2 = bx + (forward ? -bend : bend)
    return `M ${ax} ${ay} C ${c1} ${ay}, ${c2} ${by}, ${bx} ${by}`
  }

  private applyCamera(): void {
    if (this.scene) {
      this.scene.style.transform = `translate(${this.camera.x}px, ${this.camera.y}px) scale(${this.camera.zoom})`
    }
    if (this.root) {
      this.root.style.backgroundPosition = `${this.camera.x}px ${this.camera.y}px`
      this.root.style.backgroundSize = `${24 * this.camera.zoom}px ${24 * this.camera.zoom}px`
    }
    for (const surface of this.surfaces.keys()) surface.camera?.(this.camera)
    if (this.edgeLayer) this.renderEdges()
  }

  private renderItem(item: CanvasItem): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.className = 'skein-workbench-node'
    wrapper.dataset.nodeId = item.node
    wrapper.style.left = `${item.x}px`
    wrapper.style.top = `${item.y}px`
    const role = item.role ?? 'card'
    wrapper.dataset.role = role
    const record = this.ctx.nodes.get(item.node)
    if (!record) {
      wrapper.appendChild(this.missing('节点已不存在'))
      return wrapper
    }
    const interpretation = this.ctx.protocols.interpret(record, role)
    if (!interpretation) {
      wrapper.appendChild(this.missing('当前协议不支持这个 role'))
      this.rendered.set(item.node, { item, record, interpretation: null, wrapper, size: { w: 0, h: 0 } })
      return wrapper
    }
    wrapper.dataset.protocol = interpretation.protocol.id
    const size = interpretation.role.measure?.(record, {}) ?? { w: 220, h: 56 }
    wrapper.style.width = `${size.w}px`
    wrapper.style.height = `${size.h}px`
    const a11y = interpretation.role.a11y?.(record)
    if (a11y) wrapper.setAttribute('aria-label', a11y.label)
    if (interpretation.role.activate) wrapper.tabIndex = 0
    if (a11y?.role && !a11y.role.startsWith('generic')) wrapper.setAttribute('role', a11y.role)
    try {
      interpretation.role.render?.(record, { node: record, role, element: wrapper })
    } catch (error) {
      this.ctx.logger.warn('协议渲染失败', error)
      wrapper.replaceChildren(this.missing('协议渲染失败'))
    }
    if (this.relations) {
      const port = document.createElement('button')
      port.type = 'button'
      port.className = 'skein-workbench-port'
      port.title = '连接到一个节点'
      port.setAttribute('aria-label', '连接到一个节点')
      port.addEventListener('pointerdown', (event) => {
        event.stopPropagation()
        event.preventDefault()
      })
      port.addEventListener('click', (event) => {
        event.stopPropagation()
        event.preventDefault()
        this.startConnect(item.node)
      })
      wrapper.appendChild(port)
    }
    this.rendered.set(item.node, { item, record, interpretation, wrapper, size })
    return wrapper
  }

  private missing(text: string): HTMLElement {
    const element = document.createElement('div')
    element.className = 'skein-workbench-missing'
    element.textContent = text
    return element
  }

  private activate(nodeId: NodeId): void {
    const entry = this.rendered.get(nodeId)
    if (!entry?.interpretation?.role.activate) return
    try {
      const result = entry.interpretation.role.activate(entry.record)
      if (result instanceof Promise) {
        void result.catch((error: unknown) => this.ctx.logger.warn('协议 activate 失败', error))
      }
    } catch (error) {
      this.ctx.logger.warn('协议 activate 失败', error)
    }
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.mode === 'list') return
    if (event.target instanceof Element && event.target.closest('.skein-workbench-chrome')) return
    if (this.ctx.pointer.active) this.ctx.pointer.cancel()
    const target = event.target instanceof Element ? event.target.closest('.skein-workbench-node') : null
    const targetId = target instanceof HTMLElement ? target.dataset.nodeId : undefined
    if (this.connectFrom) {
      event.preventDefault()
      event.stopPropagation()
      if (targetId && targetId !== this.connectFrom) this.completeConnect(targetId)
      else if (!targetId) this.cancelConnect()
      return
    }
    if (isInteractive(event.target)) return
    if (!(target instanceof HTMLElement)) {
      this.startPan(event)
      return
    }
    const nodeId = target.dataset.nodeId
    if (!nodeId) {
      this.startPan(event)
      return
    }
    const entry = this.rendered.get(nodeId)
    if (!entry) {
      this.startPan(event)
      return
    }
    this.startNodeDrag(event, nodeId, target, entry)
  }

  private startNodeDrag(event: PointerEvent, nodeId: NodeId, target: HTMLElement, entry: Rendered): void {
    const live = readCanvas(this.ctx.nodes.get(this.viewId))?.items.find((candidate) => candidate.node === nodeId) ?? entry.item
    const drag: DragState = {
      nodeId,
      item: { ...live },
      wrapper: entry.wrapper,
      zoom: this.camera.zoom,
      x0: live.x,
      y0: live.y,
    }
    this.drag = drag
    const started = this.ctx.pointer.begin(event, {
      onMove: (state) => {
        if (this.drag !== drag) return
        drag.item.x = drag.x0 + state.dx / drag.zoom
        drag.item.y = drag.y0 + state.dy / drag.zoom
        drag.wrapper.style.left = `${drag.item.x}px`
        drag.wrapper.style.top = `${drag.item.y}px`
        this.renderEdges()
      },
      onEnd: (state) => this.finishNodeDrag(drag, state),
      onCancel: () => this.cancelNodeDrag(drag),
    }, { indicator: target })
    if (!started) this.drag = null
  }

  private startPan(event: PointerEvent): void {
    const root = this.root
    if (!root) return
    const pan: PanState = {
      cameraX: this.camera.x,
      cameraY: this.camera.y,
    }
    this.pan = pan
    root.classList.add('is-panning')
    const started = this.ctx.pointer.begin(event, {
      onMove: (state) => {
        if (this.pan !== pan) return
        this.camera = { ...this.camera, x: pan.cameraX + state.dx, y: pan.cameraY + state.dy }
        this.applyCamera()
      },
      onEnd: (state) => this.finishPan(pan, state),
      onCancel: () => this.cancelPan(pan),
    }, { indicator: root })
    if (!started) {
      this.pan = null
      root.classList.remove('is-panning')
    }
  }

  private finishNodeDrag(drag: DragState, state: PointerState): void {
    if (this.drag !== drag) return
    this.drag = null
    try {
      if (!state.moved) {
        this.activate(drag.nodeId)
        return
      }
      drag.item.x = drag.x0 + state.dx / drag.zoom
      drag.item.y = drag.y0 + state.dy / drag.zoom
      const data = readCanvas(this.ctx.nodes.get(this.viewId))
      if (!data) return
      const item = data.items.find((candidate) => candidate.node === drag.nodeId)
      if (!item) return
      const target = this.dropSurfaceAt(state.event)
      item.x = drag.item.x
      item.y = drag.item.y
      drag.wrapper.style.left = `${drag.item.x}px`
      drag.wrapper.style.top = `${drag.item.y}px`
      // rendered 里的 item 是画线的坐标来源；拖拽期间只有 drag.item 在变，
      // 这里必须把落点同步回去，否则刷新前再拖别的节点，连线还会从旧位置出发。
      const rendered = this.rendered.get(drag.nodeId)
      if (rendered) {
        rendered.item.x = drag.item.x
        rendered.item.y = drag.item.y
      }
      this.updateCanvas(data)
      this.renderEdges()
      if (target) {
        target.onDrop?.(drag.nodeId)
        this.refresh()
      } else if (this.root) {
        // 卡片被拖到 workbench 之外的其他舞台表面（例如工具栏）时交给 stage
        // 路由；工具栏会接纳这个节点，并由它决定是否把卡片从画布移走。
        this.root.dispatchEvent(
          new CustomEvent('skein:node-drop', {
            bubbles: true,
            detail: {
              nodeId: drag.nodeId,
              clientX: state.event.clientX,
              clientY: state.event.clientY,
              source: this.viewId,
            },
          }),
        )
      }
    } finally {
      this.flushDeferredRefresh()
    }
  }

  private cancelNodeDrag(drag: DragState): void {
    if (this.drag !== drag) return
    this.drag = null
    this.refreshDeferred = false
    this.refresh()
  }

  private finishPan(pan: PanState, state: PointerState): void {
    if (this.pan !== pan) return
    this.pan = null
    this.root?.classList.remove('is-panning')
    if (state.moved) {
      this.camera = { ...this.camera, x: pan.cameraX + state.dx, y: pan.cameraY + state.dy }
      this.persistCamera()
    }
    this.flushDeferredRefresh()
  }

  private cancelPan(pan: PanState): void {
    if (this.pan !== pan) return
    this.pan = null
    this.root?.classList.remove('is-panning')
    const data = readCanvas(this.ctx.nodes.get(this.viewId))
    if (data) {
      this.camera = { ...data.camera }
      this.applyCamera()
    }
    this.refreshDeferred = false
    this.refresh()
  }

  private flushDeferredRefresh(): void {
    if (!this.refreshDeferred) return
    this.refreshDeferred = false
    this.refresh()
  }

  private surfaceAt(clientX: number, clientY: number): WorkbenchSurface | undefined {
    for (const [surface, entry] of this.surfaces) {
      if (!surface.onDrop || !entry.element) continue
      const rect = entry.element.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) continue
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return surface
      }
    }
    return undefined
  }

  private dropSurfaceAt(event: PointerEvent): WorkbenchSurface | undefined {
    return this.surfaceAt(event.clientX, event.clientY)
  }

  private async onDoubleClick(event: MouseEvent): Promise<void> {
    if (this.mode === 'list' || this.connectFrom || !this.notes || this.creatingNote) return
    const target = event.target instanceof Element ? event.target : null
    if (
      target?.closest(
        '.skein-workbench-node, .skein-workbench-chrome, button, a, input, textarea, select, [contenteditable="true"]',
      )
    ) {
      return
    }
    if (!this.root) return
    const rect = this.root.getBoundingClientRect()
    const worldX = (event.clientX - rect.left - this.camera.x) / this.camera.zoom
    const worldY = (event.clientY - rect.top - this.camera.y) / this.camera.zoom
    this.creatingNote = true
    try {
      const record = await this.notes.create()
      const interpretation = this.ctx.protocols.interpret(record, 'card')
      const size = interpretation?.role.measure?.(record, {}) ?? { w: 240, h: 150 }
      this.place(record.id, {
        x: Math.round(worldX - size.w / 2),
        y: Math.round(worldY - size.h / 2),
      })
    } catch (error) {
      this.ctx.logger.warn('双击新建笔记失败', error)
    } finally {
      this.creatingNote = false
    }
  }

  private onWheel(event: WheelEvent): void {
    if (this.mode === 'list') return
    event.preventDefault()
    if (!this.root) return
    const rect = this.root.getBoundingClientRect()
    const pointerX = event.clientX - rect.left
    const pointerY = event.clientY - rect.top
    const zoom = clampZoom(this.camera.zoom * Math.exp(-event.deltaY * 0.0015))
    if (zoom === this.camera.zoom) return
    const worldX = (pointerX - this.camera.x) / this.camera.zoom
    const worldY = (pointerY - this.camera.y) / this.camera.zoom
    this.camera = { x: pointerX - worldX * zoom, y: pointerY - worldY * zoom, zoom }
    this.applyCamera()
    this.persistCamera()
  }

  private persistCamera(): void {
    const data = readCanvas(this.ctx.nodes.get(this.viewId))
    if (!data) return
    data.camera = { ...this.camera }
    this.updateCanvas(data)
  }

  private startConnect(nodeId: NodeId): void {
    if (!this.relations) return
    if (this.connectFrom === nodeId) {
      this.cancelConnect()
      return
    }
    this.cancelConnect()
    this.connectFrom = nodeId
    this.root?.classList.add('is-connecting')
    this.rendered.get(nodeId)?.wrapper.classList.add('is-connecting')
    const hint = document.createElement('div')
    hint.className = 'skein-workbench-connect-hint'
    hint.textContent = '点击目标节点完成连接 · Esc 取消'
    this.root?.appendChild(hint)
    this.connectHint = hint
    this.connectListeners = new AbortController()
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        this.cancelConnect()
      },
      { signal: this.connectListeners.signal },
    )
  }

  private cancelConnect(): void {
    if (this.connectFrom) this.rendered.get(this.connectFrom)?.wrapper.classList.remove('is-connecting')
    this.connectFrom = null
    this.root?.classList.remove('is-connecting')
    this.connectHint?.remove()
    this.connectHint = null
    this.connectListeners?.abort()
    this.connectListeners = null
  }

  private completeConnect(targetId: NodeId): void {
    const from = this.connectFrom
    if (!from || !this.relations || from === targetId) return
    const items = new Map<NodeId, CanvasItem>()
    for (const item of readCanvas(this.ctx.nodes.get(this.viewId))?.items ?? []) items.set(item.node, item)
    const source = this.edgeBox(from, items)
    const target = this.edgeBox(targetId, items)
    try {
      const record = this.relations.create(from, targetId)
      if (source && target) {
        const x = (source.x + source.w / 2 + target.x + target.w / 2) / 2 - 60
        const y = (source.y + source.h / 2 + target.y + target.h / 2) / 2 - 17
        this.place(record.id, { x, y })
      } else {
        this.place(record.id)
      }
      if (this.relations.edit) void this.relations.edit(record.id)
    } catch (error) {
      this.ctx.logger.warn('创建连接失败', error)
    } finally {
      this.cancelConnect()
    }
  }

  private cancelDrag(): void {
    if (this.ctx.pointer.active) this.ctx.pointer.cancel()
    this.drag = null
    this.pan = null
    this.root?.classList.remove('is-panning')
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    const target = event.target instanceof Element ? event.target.closest('.skein-workbench-node') : null
    if (!(target instanceof HTMLElement)) return
    const nodeId = target.dataset.nodeId
    if (!nodeId) return
    event.preventDefault()
    this.activate(nodeId)
  }
}

/**
 * 左上角停靠栏。旧 UI 的 dock 是文档里的容器；v2 这里用 workbench chrome
 * surface 还原同一块交互：卡片拖进来变成停靠项，拖出去回到画布。
 */
/**
 * 左上角停靠栏。旧 UI 的 dock 是文档里的容器，节点停进去仍留在关系图里；
 * v2 这里把它做成 workbench 的世界容器：默认随画布相机移动（panel），
 * 也可以固定在窗口位置（window）。停靠项仍是 canvas.items 里的节点，
 * 因此它们的连接由 workbench 继续绘制，而不是被当成 toolbar shortcut。
 */
class WorkbenchDockSurface implements WorkbenchSurface {
  private bar: HTMLElement | null = null
  private list: HTMLElement | null = null
  private hint: HTMLElement | null = null
  private pin: HTMLButtonElement | null = null
  private resize: HTMLElement | null = null
  private cameraState: Camera = { x: 0, y: 0, zoom: 1 }
  private interacting = false
  private dockObserver: ResizeObserver | null = null

  constructor(
    private readonly ctx: Context,
    private readonly workbench: Workbench,
  ) {}

  mount(): HTMLElement {
    const bar = document.createElement('div')
    bar.className = 'skein-workbench-dock'
    bar.setAttribute('role', 'region')
    bar.setAttribute('aria-label', '停靠栏')
    const list = document.createElement('div')
    list.className = 'skein-workbench-dock-list'
    const hint = document.createElement('span')
    hint.className = 'skein-workbench-dock-hint'
    hint.textContent = '把卡片拖到这里'
    const pin = document.createElement('button')
    pin.type = 'button'
    pin.className = 'skein-workbench-dock-pin'
    pin.textContent = '📌'
    pin.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.toggleMode()
    })
    const resize = document.createElement('div')
    resize.className = 'skein-workbench-dock-resize'
    resize.title = '拖动调整大小'
    resize.setAttribute('aria-hidden', 'true')
    resize.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      this.startResize(event)
    })
    bar.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      const target = event.target
      if (target instanceof Element && target.closest('button, .skein-workbench-dock-resize')) return
      event.preventDefault()
      this.startMove(event)
    })
    list.addEventListener('scroll', () => this.workbench.refreshEdges(), { passive: true })
    bar.append(list, hint, pin, resize)
    this.bar = bar
    this.list = list
    this.hint = hint
    this.pin = pin
    this.resize = resize
    this.syncPlacement()
    return bar
  }

  refresh(): void {
    if (this.interacting) return
    const bar = this.bar
    const list = this.list
    const hint = this.hint
    if (!bar || !list || !hint) return
    bar.hidden = this.workbench.view() === 'list'
    if (bar.hidden) return
    this.syncPlacement()
    const dockedIds = new Set(this.workbench.docked())
    const docked = this.workbench.items().filter((item) => dockedIds.has(item.node))
    hint.hidden = docked.length !== 0
    list.hidden = docked.length === 0
    list.replaceChildren(...docked.map((item) => this.chip(item.node, item.role ?? 'card')))
    this.observeDockGeometry(list)
  }

  private observeDockGeometry(list: HTMLElement): void {
    if (typeof ResizeObserver === 'undefined') return
    if (!this.dockObserver) {
      this.dockObserver = new ResizeObserver(() => this.workbench.refreshEdges())
    }
    this.dockObserver.disconnect()
    this.dockObserver.observe(list)
    for (const chip of list.children) this.dockObserver.observe(chip)
    if (this.bar) this.dockObserver.observe(this.bar)
  }

  camera(camera: Camera): void {
    this.cameraState = { ...camera }
    if (!this.interacting) this.syncPlacement()
  }

  private syncPlacement(config: DockConfig = this.workbench.dock()): void {
    const bar = this.bar
    if (!bar) return
    bar.dataset.mode = config.mode
    bar.dataset.dockMode = config.mode
    bar.style.width = `${config.w}px`
    bar.style.height = `${config.h}px`
    if (config.mode === 'panel') {
      const { x, y, zoom } = this.cameraState
      bar.style.left = '0px'
      bar.style.top = '0px'
      bar.style.transformOrigin = '0 0'
      bar.style.transform = `translate(${x + config.x * zoom}px, ${y + config.y * zoom}px) scale(${zoom})`
    } else {
      bar.style.left = `${config.x}px`
      bar.style.top = `${config.y}px`
      bar.style.transform = 'none'
    }
    if (this.pin) {
      const pinned = config.mode === 'window'
      this.pin.setAttribute('aria-pressed', String(pinned))
      const label = pinned ? '已固定在窗口；点击改为随面板移动' : '随面板移动；点击固定在窗口'
      this.pin.title = label
      this.pin.setAttribute('aria-label', label)
    }
  }

  private toggleMode(): void {
    const dock = this.workbench.dock()
    const { x, y, zoom } = this.cameraState
    if (dock.mode === 'panel') {
      // 固定时保持当前屏幕位置和大小，不跳。
      this.workbench.setDock({
        mode: 'window',
        x: x + dock.x * zoom,
        y: y + dock.y * zoom,
        w: dock.w * zoom,
        h: dock.h * zoom,
      })
    } else {
      this.workbench.setDock({
        mode: 'panel',
        x: (dock.x - x) / zoom,
        y: (dock.y - y) / zoom,
        w: dock.w / zoom,
        h: dock.h / zoom,
      })
    }
  }

  private startMove(event: PointerEvent): void {
    const start = this.workbench.dock()
    const zoom = start.mode === 'panel' ? this.cameraState.zoom : 1
    let latest = { ...start }
    this.interacting = true
    const started = this.ctx.pointer.begin(event, {
      onMove: (state) => {
        latest = {
          ...start,
          x: start.x + state.dx / zoom,
          y: start.y + state.dy / zoom,
        }
        this.syncPlacement(latest)
        this.workbench.refreshEdges()
        state.event.preventDefault()
      },
      onEnd: (state) => {
        this.interacting = false
        if (state.moved) this.workbench.setDock(latest)
        else this.refresh()
      },
      onCancel: () => {
        this.interacting = false
        this.refresh()
      },
    }, { indicator: this.bar })
    if (!started) this.interacting = false
  }

  private startResize(event: PointerEvent): void {
    const start = this.workbench.dock()
    const zoom = start.mode === 'panel' ? this.cameraState.zoom : 1
    let latest = { ...start }
    this.interacting = true
    const started = this.ctx.pointer.begin(event, {
      onMove: (state) => {
        latest = {
          ...start,
          w: Math.max(120, start.w + state.dx / zoom),
          h: Math.max(36, start.h + state.dy / zoom),
        }
        this.syncPlacement(latest)
        this.workbench.refreshEdges()
        state.event.preventDefault()
      },
      onEnd: (state) => {
        this.interacting = false
        if (state.moved) this.workbench.setDock(latest)
        else this.refresh()
      },
      onCancel: () => {
        this.interacting = false
        this.refresh()
      },
    }, { indicator: null })
    if (!started) this.interacting = false
  }

  private chip(nodeId: NodeId, role: RoleName): HTMLElement {
    const record = this.ctx.nodes.get(nodeId)
    const interpretation = record ? this.ctx.protocols.interpret(record, 'shortcut') : null
    if (!record || !interpretation) {
      const missing = document.createElement('button')
      missing.type = 'button'
      missing.className = 'skein-workbench-dock-chip'
      missing.disabled = true
      missing.textContent = '不可用'
      missing.title = nodeId
      missing.dataset.nodeId = nodeId
      return missing
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'skein-workbench-dock-chip'
    button.dataset.nodeId = nodeId
    const a11y = interpretation.role.a11y?.(record)
    const label = a11y?.label ?? nodeId
    button.title = label
    button.setAttribute('aria-label', label)
    const content = document.createElement('span')
    content.className = 'skein-workbench-dock-chip-content'
    try {
      interpretation.role.render?.(record, { node: record, role: 'shortcut', element: content })
    } catch (error) {
      this.ctx.logger.warn('停靠栏快捷项渲染失败', error)
      content.textContent = label
    }
    if (content.childElementCount === 0 && !content.textContent) content.textContent = label
    button.append(content)
    const activate = interpretation.role.activate
    button.addEventListener('click', (event) => {
      if (button.dataset.suppressClick === 'true') {
        delete button.dataset.suppressClick
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (!activate) return
      try {
        const result = activate(record)
        if (result instanceof Promise) {
          void result.catch((error: unknown) => this.ctx.logger.warn('停靠项激活失败', error))
        }
      } catch (error) {
        this.ctx.logger.warn('停靠项激活失败', error)
      }
    })
    this.bindDrag(button, nodeId, label, role)
    return button
  }

  private bindDrag(button: HTMLButtonElement, nodeId: NodeId, label: string, role: RoleName): void {
    if (typeof window === 'undefined') return
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      let ghost: HTMLElement | null = null
      const cleanup = (): void => {
        ghost?.remove()
        ghost = null
      }
      const finish = (state: PointerState, canceled: boolean): void => {
        const wasDragging = ghost !== null
        const { clientX: x, clientY: y } = state
        const target = wasDragging && !canceled ? document.elementFromPoint(x, y) : null
        cleanup()
        if (wasDragging) this.interacting = false
        if (wasDragging && !canceled) {
          const inDock = target instanceof Element && target.closest('.skein-workbench-dock') !== null
          const inWorkbench = target instanceof Element && target.closest('.skein-workbench') !== null
          if (inWorkbench && !inDock) {
            // 拖回画布：解除停靠并放到落点。
            this.workbench.placeAtScreen(nodeId, x, y, { role })
            this.workbench.releaseFromDock(nodeId)
          } else if (!inWorkbench && target instanceof Element && target.closest('.skein-stage-item')) {
            // 拖到其他舞台表面（例如工具栏）：复用 stage 的通用 drop 路由。
            button.dispatchEvent(
              new CustomEvent('skein:node-drop', {
                bubbles: true,
                detail: {
                  nodeId,
                  clientX: x,
                  clientY: y,
                  source: this.workbench.viewId,
                },
              }),
            )
          }
        }
        if (wasDragging) {
          window.setTimeout(() => {
            delete button.dataset.suppressClick
          }, 0)
          this.refresh()
        }
      }
      const started = this.ctx.pointer.begin(event, {
        onMove: (state) => {
          if (!ghost) {
            this.interacting = true
            button.dataset.suppressClick = 'true'
            ghost = document.createElement('div')
            ghost.className = 'skein-workbench-dock-ghost'
            ghost.textContent = label
            document.body.append(ghost)
          }
          state.event.preventDefault()
          ghost.style.left = `${state.clientX + 10}px`
          ghost.style.top = `${state.clientY + 10}px`
        },
        onEnd: (state) => finish(state, false),
        onCancel: (state) => finish(state, true),
      }, { threshold: 6, indicator: button })
      if (!started) return
    })
  }

  onDrop(nodeId: NodeId): void {
    this.workbench.dropIntoDock(nodeId)
  }
}

const workbenchSurface = (service: WorkbenchServiceImpl): NodeProtocolRole => ({

  surface: {
    order: 10,
    placement: { kind: 'fill' },
    capabilities: { move: false, resize: false, close: false, copy: false, drop: true },
    applies: (node) => readCanvas(node)?.active === true,
  },
  a11y: () => ({ label: '工作台画布', role: 'region' }),
  mount: (_node, context) => {
    service.mount(context.element)
    return {
      focus: () => {
        const root = context.element.querySelector<HTMLElement>('.skein-workbench')
        root?.focus()
      },
      destroy: () => service.unmount(),
    }
  },
})

const canvasProtocol = (service: WorkbenchServiceImpl): NodeProtocol => ({
  id: WORKBENCH_PROTOCOL,
  label: 'Workbench',
  roles: {
    view: {
      a11y: () => ({ label: '工作台画布' }),
    },
    surface: workbenchSurface(service),
  },
})

const listProtocol: NodeProtocol = {
  id: WORKBENCH_LIST_PROTOCOL,
  label: 'Workbench list',
  roles: {
    view: {
      a11y: () => ({ label: '工作台列表' }),
    },
  },
}

export const name = 'workbench'
export const inject = ['nodes', 'protocols', 'pointer']

export function apply(ctx: Context): void {
  const service = new WorkbenchServiceImpl(ctx)
  const dock = new WorkbenchDockSurface(ctx, service)
  ctx.effect(() => () => service.unmount())
  ctx.effect(() => service.registerSurface(dock))
  ctx.effect(() => ctx.on('protocols/changed', () => service.refresh()))
  ctx.effect(() =>
    ctx.on('nodes/changed', (event) => {
      if (event.owner === WORKBENCH_OWNER || event.action !== 'remove') return
      if (service.items().some((item) => item.node === event.id)) service.refresh()
    }),
  )
  ctx.inject(['relations'], (sub) => {
    const relations = (sub as unknown as { relations: RelationProvider }).relations
    service.setRelations(relations)
    sub.effect(() => () => service.setRelations(undefined))
  })
  ctx.inject(['noteNodes'], (sub) => {
    const notes = (sub as unknown as { noteNodes: NoteProvider }).noteNodes
    service.setNotes(notes)
    sub.effect(() => () => service.setNotes(undefined))
  })
  if (typeof window !== 'undefined') {
    ctx.effect(() => {
      const onChanged = (): void => service.refresh()
      window.addEventListener('skein:content-changed', onChanged)
      return () => window.removeEventListener('skein:content-changed', onChanged)
    })
  }
  ctx.protocols.registerOwner({
    id: WORKBENCH_OWNER,
    resolve(node) {
      if (node.owner !== WORKBENCH_OWNER) return null
      if (readCanvas(node)) return WORKBENCH_PROTOCOL
      if (readList(node)) return WORKBENCH_LIST_PROTOCOL
      return null
    },
  })
  ctx.protocols.registerProtocol(WORKBENCH_OWNER, canvasProtocol(service))
  ctx.protocols.registerProtocol(WORKBENCH_OWNER, listProtocol)
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    workbench: Workbench
  }
}
