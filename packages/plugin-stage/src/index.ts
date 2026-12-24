import { Service, type Context } from 'cordis'
import type { NodeData, NodeId, NodeRecord, PointerState } from '@skein/protocol'
import type {
  NodeProtocol,
  NodeProtocolRole,
  ProtocolInterpretation,
  SurfaceCapabilities,
  SurfaceDropInput,
  SurfaceFamily,
  SurfaceHandle,
  SurfacePlacement,
} from '@skein/plugin-protocols'

export const STAGE_OWNER = 'stage'
export const STAGE_PROTOCOL = 'stage'
export const STAGE_ID = 'stage-main'

export interface StageItem extends Record<string, unknown> {
  node: NodeId
  placement: SurfacePlacement
  /** 初始层序；数值大的在上面。拖拽开始时会把它提到最前并写回。 */
  order?: number
  /** 表面从浮动状态停靠前的大小；拖离停靠边时恢复它。 */
  restore?: { x: number; y: number; w: number; h: number }
  /** 覆盖 capabilities.fitWidth：用户手动缩放宽度后固定为 false，刷新后仍保留。 */
  fitWidth?: boolean
}

export interface StageData extends Record<string, unknown> {
  kind: 'stage'
  items: StageItem[]
  /** 多舞台：哪个舞台节点当前挂载到宿主。 */
  active?: boolean
}

export interface Stage {
  readonly nodeId: NodeId
  /** 已存在的舞台节点；每个舞台有自己的 items / 布局。 */
  stages(): NodeId[]
  /** 新建舞台节点；默认不激活。 */
  createStage(options?: { id?: NodeId; activate?: boolean }): NodeId
  /** 切换当前激活舞台；同一时间只挂载一个舞台。 */
  setStage(stageId: NodeId): boolean
  /** 舞台是否已挂到宿主；面板在未挂载时回退到 screen 浮层。 */
  readonly isMounted: boolean
  mount(host: HTMLElement): void
  unmount(): void
  refresh(): void
  items(): StageItem[]
  addSurface(nodeId: NodeId, placement?: SurfacePlacement): boolean
  setPlacement(nodeId: NodeId, placement: SurfacePlacement): boolean
  /** 隐藏/恢复一个表面：不卸载 node，也不改 placement、大小和层序。 */
  setSurfaceHidden(nodeId: NodeId, hidden: boolean): void
}

const STYLE_ID = 'skein-stage-style'
const CSS = `
.skein-stage { position: absolute; inset: 0; z-index: 0; isolation: isolate; overflow: hidden;
  pointer-events: none; }
.skein-stage-item { position: absolute; box-sizing: border-box; min-width: 0; min-height: 0;
  pointer-events: none; }
.skein-stage-item[hidden] { display: none; }
.skein-stage-content { position: relative; z-index: 0; box-sizing: border-box; width: 100%; height: 100%;
  min-width: 0; min-height: 0; pointer-events: auto; }
.skein-stage-item[data-placement="anchor"] > .skein-stage-content { width: max-content; height: auto; }
.skein-stage-item[data-fit-width="true"] > .skein-stage-content { width: max-content; }
.skein-stage-item.is-missing > .skein-stage-content { pointer-events: none; }
.skein-stage-missing { box-sizing: border-box; padding: 10px 12px; color: var(--skein-text-faint, #999);
  background: var(--skein-bg-secondary, #262626); border: 1px dashed var(--skein-border-strong, #4a4a4a);
  border-radius: var(--skein-radius-m, 8px); font: 12px/1.4 var(--skein-font-ui, system-ui, sans-serif);
  box-shadow: var(--skein-shadow-1, 0 4px 16px rgba(0,0,0,.22)); }
.skein-stage-handle { position: absolute; z-index: 5; pointer-events: auto; touch-action: none; }
.skein-stage-handle[data-dir="n"] { top: -3px; left: 8px; right: 8px; height: 6px; cursor: ns-resize; }
.skein-stage-handle[data-dir="s"] { bottom: -3px; left: 8px; right: 8px; height: 6px; cursor: ns-resize; }
.skein-stage-handle[data-dir="e"] { top: 8px; bottom: 8px; right: -3px; width: 6px; cursor: ew-resize; }
.skein-stage-handle[data-dir="w"] { top: 8px; bottom: 8px; left: -3px; width: 6px; cursor: ew-resize; }
.skein-stage-handle[data-dir="ne"] { top: -3px; right: -3px; width: 10px; height: 10px; cursor: nesw-resize; }
.skein-stage-handle[data-dir="nw"] { top: -3px; left: -3px; width: 10px; height: 10px; cursor: nwse-resize; }
.skein-stage-handle[data-dir="se"] { right: -3px; bottom: -3px; width: 10px; height: 10px; cursor: nwse-resize; }
.skein-stage-handle[data-dir="sw"] { left: -3px; bottom: -3px; width: 10px; height: 10px; cursor: nesw-resize; }
.skein-stage-handle[data-dir="se"]::after { content: ''; position: absolute; right: 3px; bottom: 3px; width: 9px; height: 9px;
  background: linear-gradient(135deg, transparent 48%, var(--skein-border-strong, #4a4a4a) 50%); opacity: .65; }
.skein-stage-handle[data-dir="dock"] { background: transparent; }
.skein-stage-handle[data-dir="dock"][data-edge="left"] { top: 0; right: 0; bottom: 0; width: 6px; cursor: ew-resize; }
.skein-stage-handle[data-dir="dock"][data-edge="right"] { top: 0; left: 0; bottom: 0; width: 6px; cursor: ew-resize; }
.skein-stage-handle[data-dir="dock"][data-edge="bottom"] { left: 0; right: 0; top: 0; height: 6px; cursor: ns-resize; }
.skein-stage-handle[data-dir="dock"][data-edge="top"] { left: 0; right: 0; bottom: 0; height: 6px; cursor: ns-resize; }
.skein-stage-handle[data-dir="dock"]:hover { background: var(--skein-accent-soft, rgba(110,168,254,.14)); }
.skein-stage-undock { position: absolute; top: 4px; right: 6px; z-index: 6; width: 24px; height: 24px; padding: 0; pointer-events: auto;
  display: inline-flex; align-items: center; justify-content: center; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); font: 14px/1 var(--skein-font-ui); cursor: pointer; }
.skein-stage-undock:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-stage-item.is-dragging .skein-stage-content { opacity: .96; }
.skein-stage-dock-preview { position: absolute; z-index: 30; pointer-events: none; display: flex; align-items: center;
  justify-content: center; color: var(--skein-accent, #7c9cff); background: var(--skein-accent-soft, rgba(110,168,254,.14));
  border: 1px dashed var(--skein-accent, #7c9cff); font: 12px/1.4 var(--skein-font-ui, system-ui, sans-serif); }
.skein-stage-dock-preview[data-edge="left"] { left: 0; top: 0; bottom: 0; width: min(340px, 36vw); }
.skein-stage-dock-preview[data-edge="right"] { right: 0; top: 0; bottom: 0; width: min(340px, 36vw); }
.skein-stage-dock-preview[data-edge="bottom"] { left: 0; right: 0; bottom: 0; height: min(280px, 34vh); }
.skein-stage-dock-preview[data-edge="top"] { left: 0; right: 0; top: 0; height: min(280px, 34vh); }
`
let styleInjected = false
const injectStyle = (): void => {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(Math.max(min, max), value))

const DOCK_EDGES = ['top', 'right', 'bottom', 'left'] as const

const readPlacement = (raw: unknown): SurfacePlacement => {
  if (!isObject(raw)) return { kind: 'fill' }
  if (raw.kind === 'fill') return { kind: 'fill' }
  if (raw.kind === 'anchor') {
    const at = raw.at
    if (at === 'top-left' || at === 'top-right' || at === 'bottom-left' || at === 'bottom-right') {
      return { kind: 'anchor', at }
    }
  }
  if (raw.kind === 'dock') {
    const edge = raw.edge
    const size = raw.size
    if (
      typeof edge === 'string' &&
      (DOCK_EDGES as readonly string[]).includes(edge) &&
      typeof size === 'number' &&
      Number.isFinite(size)
    ) {
      return { kind: 'dock', edge: edge as (typeof DOCK_EDGES)[number], size }
    }
  }
  if (raw.kind === 'box') {
    const { x, y, w, h } = raw
    if (
      typeof x === 'number' && Number.isFinite(x) &&
      typeof y === 'number' && Number.isFinite(y) &&
      typeof w === 'number' && Number.isFinite(w) &&
      typeof h === 'number' && Number.isFinite(h)
    ) {
      return { kind: 'box', x, y, w, h }
    }
  }
  return { kind: 'fill' }
}

const readStage = (record: NodeRecord | null | undefined): StageData | null => {
  if (!record || record.owner !== STAGE_OWNER || !isObject(record.data)) return null
  if (record.data.kind !== 'stage' || !Array.isArray(record.data.items)) return null
  const items: StageItem[] = []
  const seen = new Set<NodeId>()
  for (const raw of record.data.items) {
    if (!isObject(raw) || typeof raw.node !== 'string' || !raw.node || seen.has(raw.node)) continue
    seen.add(raw.node)
    const item: StageItem = {
      node: raw.node,
      placement: readPlacement(raw.placement),
    }
    if (typeof raw.order === 'number' && Number.isFinite(raw.order)) item.order = raw.order
    if (typeof raw.fitWidth === 'boolean') item.fitWidth = raw.fitWidth
    const restore = raw.restore
    if (
      isObject(restore) &&
      typeof restore.x === 'number' && Number.isFinite(restore.x) &&
      typeof restore.y === 'number' && Number.isFinite(restore.y) &&
      typeof restore.w === 'number' && Number.isFinite(restore.w) &&
      typeof restore.h === 'number' && Number.isFinite(restore.h)
    ) {
      item.restore = { x: restore.x, y: restore.y, w: restore.w, h: restore.h }
    }
    items.push(item)
  }
  return { kind: 'stage', items, ...(isObject(record.data) && record.data.active === true ? { active: true } : {}) }
}

const isInteractive = (target: Element | null): boolean =>
  target !== null &&
  target.closest('button, a, input, textarea, select, [contenteditable="true"]') !== null

interface SurfaceLookup {
  interpretation: ProtocolInterpretation
  family: SurfaceFamily | undefined
}

interface Mounted {
  wrapper: HTMLElement
  content: HTMLElement
  handle: SurfaceHandle | null
  record: NodeRecord
  role: NodeProtocolRole | null
  protocolId: string
  handles: HTMLElement[]
  handlesKey: string
  undock: HTMLButtonElement | null
  undockKey: string
  fitObserver: ResizeObserver | null
  fitWidthKey: string
}

interface DragState {
  nodeId: NodeId
  wrapper: HTMLElement
  grabX: number
  grabY: number
  box: { x: number; y: number; w: number; h: number }
  placement: SurfacePlacement
  capabilities: SurfaceCapabilities
}

interface ResizeState {
  nodeId: NodeId
  wrapper: HTMLElement
  dir: string
  edge: string
  box: { x: number; y: number; w: number; h: number }
  placement: SurfacePlacement
  capabilities: SurfaceCapabilities
}

const HANDLE_DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const

class StageServiceImpl extends Service implements Stage {
  private activeStageId: NodeId
  private host: HTMLElement | null = null
  private root: HTMLElement | null = null
  private readonly mounted = new Map<NodeId, Mounted>()
  private readonly hidden = new Set<NodeId>()
  private scheduled = false
  private disposed = false
  private listeners: AbortController | null = null
  private drag: DragState | null = null
  private resize: ResizeState | null = null
  private dockPreview: HTMLElement | null = null

  get isMounted(): boolean {
    return this.root !== null
  }

  get nodeId(): NodeId {
    return this.activeStageId
  }

  constructor(ctx: Context) {
    super(ctx, 'stage')
    const stages = this.ctx.nodes.list(STAGE_OWNER).filter((record) => readStage(record) !== null)
    let chosen = stages.find((record) => readStage(record)?.active === true) ?? stages[0]
    if (!chosen) {
      const id = this.ctx.nodes.get(STAGE_ID) ? undefined : STAGE_ID
      chosen = this.ctx.nodes.spawn(
        STAGE_OWNER,
        { kind: 'stage', items: [], active: true } satisfies StageData as NodeData,
        id ? { id } : {},
      )
    } else if (readStage(chosen)?.active !== true) {
      chosen = this.ctx.nodes.update(chosen.id, STAGE_OWNER, {
        ...readStage(chosen)!,
        active: true,
      } satisfies StageData as NodeData)
    }
    for (const record of stages) {
      if (record.id === chosen.id) continue
      const data = readStage(record)
      if (data?.active) {
        this.ctx.nodes.update(record.id, STAGE_OWNER, { ...data, active: false } satisfies StageData as NodeData)
      }
    }
    this.activeStageId = chosen.id
  }

  stages(): NodeId[] {
    return this.ctx.nodes
      .list(STAGE_OWNER)
      .filter((record) => readStage(record) !== null)
      .map((record) => record.id)
  }

  createStage(options: { id?: NodeId; activate?: boolean } = {}): NodeId {
    const record = this.ctx.nodes.spawn(
      STAGE_OWNER,
      { kind: 'stage', items: [], active: false } satisfies StageData as NodeData,
      options.id ? { id: options.id } : {},
    )
    if (options.activate) this.setStage(record.id)
    return record.id
  }

  setStage(stageId: NodeId): boolean {
    if (stageId === this.activeStageId) return true
    const next = this.ctx.nodes.get(stageId)
    const nextData = readStage(next)
    if (!next || !nextData) return false
    const current = this.ctx.nodes.get(this.activeStageId)
    const currentData = readStage(current)
    if (current && currentData) {
      this.ctx.nodes.update(current.id, STAGE_OWNER, { ...currentData, active: false } as StageData as NodeData)
    }
    this.ctx.nodes.update(next.id, STAGE_OWNER, { ...nextData, active: true } as StageData as NodeData)
    this.activeStageId = stageId
    this.refresh()
    return true
  }

  private data(): StageData {
    return readStage(this.ctx.nodes.get(this.nodeId)) ?? { kind: 'stage', items: [] }
  }

  private write(items: StageItem[]): void {
    const current = this.data()
    if (JSON.stringify(current.items) === JSON.stringify(items)) return
    this.ctx.nodes.update(this.nodeId, STAGE_OWNER, {
      kind: 'stage',
      items,
      ...(current.active ? { active: true } : {}),
    } satisfies StageData as NodeData)
  }

  private surfaceOf(node: NodeRecord): SurfaceLookup | null {
    const interpretation = this.ctx.protocols.interpret(node, 'surface')
    if (!interpretation || !interpretation.role.mount) return null
    const family = interpretation.role.surface
    if (family?.applies && !family.applies(node)) return null
    return { interpretation, family }
  }

  private surfaceExcluded(node: NodeRecord): boolean {
    const interpretation = this.ctx.protocols.interpret(node, 'surface')
    if (!interpretation || !interpretation.role.mount) return false
    const family = interpretation.role.surface
    if (!family?.applies) return false
    try {
      return !family.applies(node)
    } catch (error) {
      this.ctx.logger.warn('表面过滤失败', error)
      return false
    }
  }

  private placementOf(surface: SurfaceLookup, record: NodeRecord): SurfacePlacement {
    const defined = surface.family?.placement
    if (undefined === defined) return { kind: 'fill' }
    if (typeof defined === 'function') {
      try {
        return readPlacement(defined(record))
      } catch (error) {
        this.ctx.logger.warn('表面默认落位失败', error)
        return { kind: 'fill' }
      }
    }
    return readPlacement(defined)
  }

  private sortItems(items: StageItem[]): StageItem[] {
    return [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  }

  private syncItems(): void {
    const current = this.data()
    const items = current.items.map((item) => ({ ...item }))
    const byNode = new Map(items.map((item) => [item.node, item]))
    let changed = false

    // 节点被 owner 删掉时清掉引用；插件被停用但节点还在时保留引用。
    for (let index = items.length - 1; index >= 0; index -= 1) {
      const nodeId = items[index]!.node
      const record = this.ctx.nodes.get(nodeId)
      if (!record || this.surfaceExcluded(record)) {
        items.splice(index, 1)
        byNode.delete(nodeId)
        changed = true
      }
    }

    for (const record of this.ctx.nodes.list()) {
      if (byNode.has(record.id)) continue
      const surface = this.surfaceOf(record)
      if (!surface) continue
      const item: StageItem = {
        node: record.id,
        placement: this.placementOf(surface, record),
        order: surface.family?.order ?? 0,
      }
      items.push(item)
      byNode.set(item.node, item)
      changed = true
    }

    // 旧版本把 editor desk 也当作 fill 表面写入 stage；现在几何交给舞台，
    // 已有 fill item 迁移成协议给的 box / dock 默认落位。
    for (const item of items) {
      if (item.placement.kind !== 'fill') continue
      const record = this.ctx.nodes.get(item.node)
      if (!record) continue
      const surface = this.surfaceOf(record)
      if (!surface) continue
      const fallback = this.placementOf(surface, record)
      if (fallback.kind === 'fill') continue
      item.placement = fallback
      changed = true
    }

    const sorted = this.sortItems(items)
    if (sorted.some((item, index) => item.node !== items[index]?.node) || changed) {
      this.write(sorted)
    }
  }

  addSurface(nodeId: NodeId, placement?: SurfacePlacement): boolean {
    const record = this.ctx.nodes.get(nodeId)
    if (!record) return false
    const surface = this.surfaceOf(record)
    if (!surface) return false
    const items = this.data().items.map((item) => ({ ...item }))
    const existing = items.find((item) => item.node === nodeId)
    if (existing) {
      if (placement) existing.placement = placement
    } else {
      items.push({
        node: nodeId,
        placement: placement ? readPlacement(placement) : this.placementOf(surface, record),
        order: surface.family?.order ?? 0,
      })
    }
    this.write(this.sortItems(items))
    if (this.root) this.render()
    return true
  }

  setPlacement(nodeId: NodeId, placement: SurfacePlacement): boolean {
    return this.setItemPlacement(nodeId, placement)
  }

  private setItemPlacement(
    nodeId: NodeId,
    placement: SurfacePlacement,
    fitWidth?: boolean,
    restore?: { x: number; y: number; w: number; h: number },
  ): boolean {
    const items = this.data().items.map((item) => ({ ...item }))
    const item = items.find((candidate) => candidate.node === nodeId)
    if (!item) return false
    const previous = item.placement
    item.placement = readPlacement(placement)
    if (item.placement.kind === 'dock') {
      if (previous.kind === 'box') {
        item.restore = { ...previous }
      } else if (previous.kind !== 'dock' && restore) {
        // 从 anchor（例如默认顶栏）直接拖到边缘时，没有旧的 box 数据；
        // 用拖动开始时量到的视觉盒保存 restore，收回时才不会变成贴满屏幕的巨型窗。
        item.restore = { ...restore }
      }
    } else if (item.placement.kind === 'box') {
      delete item.restore
    }
    if (fitWidth !== undefined) item.fitWidth = fitWidth
    this.write(items)
    if (this.root) this.render()
    // 舞台是几何真相；表面可以用 place 把最终结果镜像到自己的数据。
    this.mounted.get(nodeId)?.handle?.place?.(item.placement)
    return true
  }

  setSurfaceHidden(nodeId: NodeId, hidden: boolean): void {
    if (hidden) this.hidden.add(nodeId)
    else this.hidden.delete(nodeId)
    const entry = this.mounted.get(nodeId)
    if (entry) entry.wrapper.hidden = hidden
    if (hidden && (this.drag?.nodeId === nodeId || this.resize?.nodeId === nodeId)) this.cancelInteraction()
  }

  items(): StageItem[] {
    return this.data().items.map((item) => ({ ...item, placement: { ...item.placement } }))
  }

  private viewport(): { w: number; h: number } {
    const rect = this.root?.getBoundingClientRect()
    const w = rect && rect.width > 0 ? rect.width : this.host?.clientWidth || this.root?.clientWidth || 1440
    const h = rect && rect.height > 0 ? rect.height : this.host?.clientHeight || this.root?.clientHeight || 900
    return { w, h }
  }

  private rootRect(): DOMRect {
    const rect = this.root?.getBoundingClientRect()
    if (rect && rect.width > 0 && rect.height > 0) return rect
    const { w, h } = this.viewport()
    return { left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  }

  private boxOf(wrapper: HTMLElement): { x: number; y: number; w: number; h: number } {
    const root = this.rootRect()
    const rect = wrapper.getBoundingClientRect()
    return {
      x: rect.left - root.left,
      y: rect.top - root.top,
      w: rect.width,
      h: rect.height,
    }
  }

  private applyPlacement(
    nodeId: NodeId,
    wrapper: HTMLElement,
    placement: SurfacePlacement,
    capabilities?: SurfaceCapabilities,
    item?: StageItem,
  ): void {
    if (this.drag?.nodeId === nodeId || this.resize?.nodeId === nodeId) return
    const { w: vw, h: vh } = this.viewport()
    const minW = Math.max(24, capabilities?.minW ?? 160)
    const minH = Math.max(24, capabilities?.minH ?? 80)
    wrapper.style.left = ''
    wrapper.style.top = ''
    wrapper.style.right = ''
    wrapper.style.bottom = ''
    wrapper.style.width = ''
    wrapper.style.height = ''
    delete wrapper.dataset.anchor
    delete wrapper.dataset.dock
    delete wrapper.dataset.fitWidth
    wrapper.dataset.placement = placement.kind
    if (placement.kind === 'fill') {
      wrapper.style.left = '0'
      wrapper.style.top = '0'
      wrapper.style.width = '100%'
      wrapper.style.height = '100%'
      return
    }
    if (placement.kind === 'anchor') {
      const { at } = placement
      wrapper.dataset.anchor = at
      if (at.startsWith('top')) wrapper.style.top = '14px'
      else wrapper.style.bottom = '14px'
      if (at.endsWith('right')) wrapper.style.right = '14px'
      else wrapper.style.left = '14px'
      return
    }
    if (placement.kind === 'box') {
      const fitWidth = capabilities?.fitWidth === true && item?.fitWidth !== false
      const width = Math.min(Math.max(placement.w, minW), vw)
      const height = Math.min(Math.max(placement.h, minH), vh)
      const x = clamp(placement.x, 0, vw - width)
      const y = clamp(placement.y, 0, vh - height)
      wrapper.style.left = `${x}px`
      wrapper.style.top = `${y}px`
      wrapper.style.height = `${height}px`
      if (fitWidth) {
        wrapper.dataset.fitWidth = 'true'
        wrapper.style.width = 'max-content'
      } else {
        wrapper.style.width = `${width}px`
      }
      return
    }
    const horizontal = placement.edge === 'left' || placement.edge === 'right'
    const maxSize = horizontal ? vw : vh
    const minSize = Math.min(maxSize, horizontal ? minW : minH)
    const size = clamp(placement.size, minSize, maxSize)
    wrapper.dataset.dock = placement.edge
    if (placement.edge === 'left') {
      wrapper.style.left = '0'
      wrapper.style.top = '0'
      wrapper.style.width = `${size}px`
      wrapper.style.height = '100%'
    } else if (placement.edge === 'right') {
      wrapper.style.right = '0'
      wrapper.style.top = '0'
      wrapper.style.width = `${size}px`
      wrapper.style.height = '100%'
    } else if (placement.edge === 'bottom') {
      wrapper.style.left = '0'
      wrapper.style.bottom = '0'
      wrapper.style.width = '100%'
      wrapper.style.height = `${size}px`
    } else {
      wrapper.style.left = '0'
      wrapper.style.top = '0'
      wrapper.style.width = '100%'
      wrapper.style.height = `${size}px`
    }
  }

  private missing(text: string): HTMLElement {
    const element = document.createElement('div')
    element.className = 'skein-stage-missing'
    element.textContent = text
    return element
  }

  private syncHandles(entry: Mounted, nodeId: NodeId, placement: SurfacePlacement, capabilities?: SurfaceCapabilities): void {
    let key = 'none'
    if (entry.handle && capabilities?.resize) {
      if (placement.kind === 'box') key = 'box'
      else if (placement.kind === 'dock') key = `dock:${placement.edge}`
    }
    if (entry.handlesKey !== key) {
      for (const handle of entry.handles) handle.remove()
      entry.handles = []
      entry.handlesKey = key
      const add = (dir: string, edge?: string): void => {
        const handle = document.createElement('div')
        handle.className = 'skein-stage-handle'
        handle.dataset.dir = dir
        if (edge) handle.dataset.edge = edge
        handle.title = dir === 'dock' ? '拖动调整停靠大小' : '拖动调整大小'
        entry.wrapper.append(handle)
        entry.handles.push(handle)
      }
      if (key === 'box') {
        for (const dir of HANDLE_DIRS) add(dir)
      } else if (key.startsWith('dock')) {
        add('dock', placement.kind === 'dock' ? placement.edge : undefined)
      }
    }
    const undockKey = placement.kind === 'dock' && capabilities?.move ? 'undock' : 'none'
    if (entry.undockKey !== undockKey) {
      entry.undock?.remove()
      entry.undock = null
      entry.undockKey = undockKey
      if (undockKey !== 'none') {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'skein-stage-undock'
        button.textContent = '↗'
        button.title = '收回为浮窗'
        button.setAttribute('aria-label', '收回为浮窗')
        button.addEventListener('click', () => this.undockSurface(nodeId))
        entry.wrapper.append(button)
        entry.undock = button
      }
    }
  }

  private syncFitObserver(
    entry: Mounted,
    nodeId: NodeId,
    placement: SurfacePlacement,
    capabilities?: SurfaceCapabilities,
    item?: StageItem,
  ): void {
    const key =
      placement.kind === 'box' && capabilities?.fitWidth === true && item?.fitWidth !== false ? 'box' : 'none'
    if (entry.fitWidthKey === key) return
    entry.fitObserver?.disconnect()
    entry.fitObserver = null
    entry.fitWidthKey = key
    if (key === 'none' || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (this.drag?.nodeId === nodeId || this.resize?.nodeId === nodeId) return
      const current = this.data().items.find((item) => item.node === nodeId)
      if (!current || current.placement.kind !== 'box') return
      const width = Math.round(entry.wrapper.getBoundingClientRect().width)
      if (width > 0 && Math.abs(width - current.placement.w) > 1) {
        this.setPlacement(nodeId, { ...current.placement, w: width })
      }
    })
    observer.observe(entry.wrapper)
    entry.fitObserver = observer
  }

  private unmountItem(item: NodeId): void {
    const entry = this.mounted.get(item)
    if (!entry) return
    try {
      entry.handle?.destroy?.()
    } catch (error) {
      this.ctx.logger.warn('表面卸载失败', error)
    }
    entry.fitObserver?.disconnect()
    entry.fitObserver = null
    entry.wrapper.remove()
    this.mounted.delete(item)
  }

  private mountItem(nodeId: NodeId, item: StageItem, index: number, record: NodeRecord): HTMLElement {
    const existing = this.mounted.get(nodeId)
    const lookup = this.surfaceOf(record)
    const sameRole = Boolean(
      existing && lookup && existing.role === lookup.interpretation.role,
    )

    if (existing) {
      if (sameRole && existing.handle) {
        existing.wrapper.hidden = this.hidden.has(nodeId)
        existing.wrapper.dataset.order = String(index)
        existing.wrapper.style.zIndex = String(index + 1)
        this.applyPlacement(nodeId, existing.wrapper, item.placement, lookup?.family?.capabilities, item)
        if (existing.record !== record) {
          existing.record = record
          existing.handle.update?.(record)
        }
        this.syncHandles(existing, nodeId, item.placement, lookup?.family?.capabilities)
        this.syncFitObserver(existing, nodeId, item.placement, lookup?.family?.capabilities, item)
        return existing.wrapper
      }
      this.unmountItem(nodeId)
    }

    const wrapper = document.createElement('div')
    wrapper.className = 'skein-stage-item'
    wrapper.dataset.nodeId = nodeId
    wrapper.dataset.order = String(index)
    wrapper.style.zIndex = String(index + 1)
    wrapper.hidden = this.hidden.has(nodeId)
    const content = document.createElement('div')
    content.className = 'skein-stage-content'
    wrapper.append(content)
    this.applyPlacement(nodeId, wrapper, item.placement, lookup?.family?.capabilities, item)

    // 表面挂载时可能立刻检查 DOM 是否已连接（例如 toolbar 的 root 集合）。
    this.root?.append(wrapper)

    if (!lookup) {
      wrapper.classList.add('is-missing')
      content.append(this.missing('这个表面当前没有可用的协议'))
      this.mounted.set(nodeId, {
        wrapper,
        content,
        handle: null,
        record,
        role: null,
        protocolId: '',
        handles: [],
        handlesKey: 'none',
        undock: null,
        undockKey: 'none',
        fitObserver: null,
        fitWidthKey: 'none',
      })
      return wrapper
    }

    const interpretation = lookup.interpretation
    wrapper.dataset.protocol = interpretation.protocol.id
    const a11y = interpretation.role.a11y?.(record)
    if (a11y) {
      // 表面 wrapper 是 region；内部的 toolbar / workbench 保持自己的 role。
      wrapper.setAttribute('role', a11y.role && a11y.role !== 'toolbar' ? a11y.role : 'region')
      wrapper.setAttribute('aria-label', a11y.label)
    }
    try {
      const handle = interpretation.role.mount?.(record, {
        node: record,
        role: 'surface',
        element: content,
      })
      if (!handle) {
        wrapper.classList.add('is-missing')
        content.replaceChildren(this.missing('表面尚未就绪'))
        this.mounted.set(nodeId, {
          wrapper,
          content,
          handle: null,
          record,
          role: interpretation.role,
          protocolId: interpretation.protocol.id,
          handles: [],
          handlesKey: 'none',
          undock: null,
          undockKey: 'none',
          fitObserver: null,
          fitWidthKey: 'none',
        })
        return wrapper
      }
      const entry: Mounted = {
        wrapper,
        content,
        handle,
        record,
        role: interpretation.role,
        protocolId: interpretation.protocol.id,
        handles: [],
        handlesKey: 'none',
        undock: null,
        undockKey: 'none',
        fitObserver: null,
        fitWidthKey: 'none',
      }
      this.mounted.set(nodeId, entry)
      this.syncHandles(entry, nodeId, item.placement, lookup.family?.capabilities)
      this.syncFitObserver(entry, nodeId, item.placement, lookup.family?.capabilities, item)
    } catch (error) {
      this.ctx.logger.warn('表面挂载失败', error)
      wrapper.classList.add('is-missing')
      content.replaceChildren(this.missing('表面挂载失败'))
      this.mounted.set(nodeId, {
        wrapper,
        content,
        handle: null,
        record,
        role: interpretation.role,
        protocolId: interpretation.protocol.id,
        handles: [],
        handlesKey: 'none',
        undock: null,
        undockKey: 'none',
        fitObserver: null,
        fitWidthKey: 'none',
      })
    }
    return wrapper
  }

  private render(): void {
    const root = this.root
    if (!root) return
    injectStyle()
    const items = this.data().items
    const desired = new Set<NodeId>()
    for (const item of items) {
      if (this.ctx.nodes.get(item.node)) desired.add(item.node)
    }
    // 先卸载不再需要的表面，再挂新表面：同一服务从一个宿主换到另一个宿主时，
    // 旧句柄的 destroy 不能把新挂载的 DOM 一起收走。
    for (const nodeId of [...this.mounted.keys()]) {
      if (!desired.has(nodeId)) this.unmountItem(nodeId)
    }
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]!
      const record = this.ctx.nodes.get(item.node)
      if (!record) continue
      this.mountItem(item.node, item, index, record)
    }
    // 保持 DOM 顺序与 z-order 数据一致；只在顺序变化时移动 wrapper。
    const desiredWrappers = items
      .filter((item) => desired.has(item.node))
      .map((item) => this.mounted.get(item.node)?.wrapper)
      .filter((wrapper): wrapper is HTMLElement => wrapper !== undefined)
    const currentWrappers = [...root.children].filter((element): element is HTMLElement =>
      element instanceof HTMLElement && element.classList.contains('skein-stage-item'),
    )
    if (
      currentWrappers.length !== desiredWrappers.length ||
      currentWrappers.some((wrapper, index) => wrapper !== desiredWrappers[index])
    ) {
      for (const wrapper of desiredWrappers) root.append(wrapper)
    }
  }

  private raiseSurface(nodeId: NodeId): void {
    const items = this.sortItems(this.data().items.map((item) => ({ ...item })))
    if (items.length === 0) return
    if (items[items.length - 1]?.node === nodeId) return
    const target = items.find((item) => item.node === nodeId)
    if (!target) return
    const max = items.reduce((value, item) => Math.max(value, item.order ?? 0), 0)
    target.order = max + 1
    this.write(this.sortItems(items))
    if (this.root) this.render()
  }

  private dockEdgeAt(event: PointerEvent, capabilities: SurfaceCapabilities): 'top' | 'right' | 'bottom' | 'left' | null {
    const allowed = capabilities.dock
    if (!allowed || allowed.length === 0) return null
    const rect = this.rootRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const threshold = Math.min(56, Math.max(28, Math.min(rect.width, rect.height) * 0.08))
    const checks: Array<['left' | 'right' | 'bottom' | 'top', boolean]> = [
      ['left', x <= threshold],
      ['right', rect.width - x <= threshold],
      ['bottom', rect.height - y <= threshold],
      ['top', y <= threshold],
    ]
    for (const [edge, hit] of checks) {
      if (hit && allowed.includes(edge)) return edge
    }
    return null
  }

  private showDockPreview(edge: 'top' | 'right' | 'bottom' | 'left' | null): void {
    if (!edge) {
      this.dockPreview?.remove()
      this.dockPreview = null
      return
    }
    if (!this.root) return
    if (!this.dockPreview) {
      this.dockPreview = document.createElement('div')
      this.dockPreview.className = 'skein-stage-dock-preview'
      this.root.append(this.dockPreview)
    }
    this.dockPreview.dataset.edge = edge
    this.dockPreview.textContent =
      edge === 'left' ? '停靠到左侧' : edge === 'right' ? '停靠到右侧' : edge === 'top' ? '停靠到顶部' : '停靠到底部'
  }

  private cancelInteraction(): void {
    if ((this.drag || this.resize) && this.ctx.pointer.active) this.ctx.pointer.cancel()
    this.drag = null
    this.resize = null
    this.dockPreview?.remove()
    this.dockPreview = null
  }

  private startDrag(nodeId: NodeId, wrapper: HTMLElement, event: PointerEvent, capabilities: SurfaceCapabilities): void {
    this.cancelInteraction()
    const item = this.data().items.find((candidate) => candidate.node === nodeId)
    const current = this.boxOf(wrapper)
    const box = item?.placement.kind === 'dock' && item.restore
      ? { x: current.x, y: current.y, w: item.restore.w, h: item.restore.h }
      : current
    const state: DragState = {
      nodeId,
      wrapper,
      grabX: event.clientX - (this.rootRect().left + box.x),
      grabY: event.clientY - (this.rootRect().top + box.y),
      box,
      placement: item?.placement ?? { kind: 'box', ...box },
      capabilities,
    }
    this.drag = state
    wrapper.classList.add('is-dragging')
    this.raiseSurface(nodeId)
    event.preventDefault()
    const started = this.ctx.pointer.begin(event, {
      onMove: (pointer) => this.onDragMove(state, pointer),
      onEnd: (pointer) => this.finishDrag(state, pointer),
      onCancel: (pointer) => this.cancelDrag(state, pointer),
    }, { indicator: wrapper })
    if (!started) {
      this.drag = null
      wrapper.classList.remove('is-dragging')
    }
  }

  private onDragMove(drag: DragState, pointer: PointerState): void {
    if (this.drag !== drag) return
    const event = pointer.event
    const { w: vw, h: vh } = this.viewport()
    const rootRect = this.rootRect()
    const width = Math.min(drag.box.w, vw)
    const height = Math.min(drag.box.h, vh)
    const x = clamp(event.clientX - rootRect.left - drag.grabX, 0, vw - width)
    const y = clamp(event.clientY - rootRect.top - drag.grabY, 0, vh - height)
    drag.wrapper.style.left = `${x}px`
    drag.wrapper.style.top = `${y}px`
    drag.wrapper.style.right = 'auto'
    drag.wrapper.style.bottom = 'auto'
    drag.wrapper.style.width = `${width}px`
    drag.wrapper.style.height = `${height}px`
    this.showDockPreview(this.dockEdgeAt(event, drag.capabilities))
    event.preventDefault()
  }

  private finishDrag(drag: DragState, pointer: PointerState): void {
    if (this.drag !== drag) return
    this.drag = null
    drag.wrapper.classList.remove('is-dragging')
    this.dockPreview?.remove()
    this.dockPreview = null
    if (!pointer.moved) return
    const box = this.boxOf(drag.wrapper)
    const edge = this.dockEdgeAt(pointer.event, drag.capabilities)
    if (edge) {
      const item = this.data().items.find((candidate) => candidate.node === drag.nodeId)
      const keepRestore =
        item && item.placement.kind !== 'dock' && item.placement.kind !== 'box' ? { ...drag.box } : undefined
      this.setItemPlacement(
        drag.nodeId,
        {
          kind: 'dock',
          edge,
          size: edge === 'left' || edge === 'right' ? box.w : box.h,
        },
        undefined,
        keepRestore,
      )
    } else {
      this.setPlacement(drag.nodeId, { kind: 'box', ...box })
    }
    pointer.event.preventDefault()
  }

  private cancelDrag(drag: DragState, pointer: PointerState): void {
    if (this.drag !== drag) return
    this.drag = null
    drag.wrapper.classList.remove('is-dragging')
    this.dockPreview?.remove()
    this.dockPreview = null
    if (pointer.moved) this.setPlacement(drag.nodeId, drag.placement)
  }

  private startResize(nodeId: NodeId, wrapper: HTMLElement, dir: string, edge: string, event: PointerEvent, placement: SurfacePlacement, capabilities: SurfaceCapabilities): void {
    this.cancelInteraction()
    const state: ResizeState = {
      nodeId,
      wrapper,
      dir,
      edge,
      box: this.boxOf(wrapper),
      placement,
      capabilities,
    }
    this.resize = state
    this.raiseSurface(nodeId)
    event.preventDefault()
    event.stopPropagation()
    const started = this.ctx.pointer.begin(event, {
      onMove: (pointer) => this.onResizeMove(state, pointer),
      onEnd: (pointer) => this.finishResize(state, pointer),
      onCancel: (pointer) => this.cancelResize(state, pointer),
    }, { threshold: 2, indicator: null })
    if (!started) this.resize = null
  }

  private onResizeMove(state: ResizeState, pointer: PointerState): void {
    if (this.resize !== state) return
    const event = pointer.event
    const dx = pointer.dx
    const dy = pointer.dy
    const { w: vw, h: vh } = this.viewport()
    const minW = Math.max(24, state.capabilities.minW ?? 160)
    const minH = Math.max(24, state.capabilities.minH ?? 80)
    if (state.placement.kind === 'dock') {
      const root = this.rootRect()
      const edge = state.edge
      if (edge === 'left' || edge === 'right') {
        const raw = edge === 'left' ? event.clientX - root.left : root.right - event.clientX
        const size = clamp(raw, Math.min(minW, vw), vw)
        state.wrapper.style.width = `${size}px`
      } else {
        const raw = edge === 'bottom' ? root.bottom - event.clientY : event.clientY - root.top
        const size = clamp(raw, Math.min(minH, vh), vh)
        state.wrapper.style.height = `${size}px`
      }
      event.preventDefault()
      return
    }
    let { x, y, w, h } = state.box
    if (state.dir.includes('e')) w = state.box.w + dx
    if (state.dir.includes('w')) {
      x = state.box.x + dx
      w = state.box.w - dx
    }
    if (state.dir.includes('s')) h = state.box.h + dy
    if (state.dir.includes('n')) {
      y = state.box.y + dy
      h = state.box.h - dy
    }
    if (w < minW) {
      if (state.dir.includes('w')) x -= minW - w
      w = minW
    }
    if (h < minH) {
      if (state.dir.includes('n')) y -= minH - h
      h = minH
    }
    if (x < 0) {
      w += x
      x = 0
    }
    if (y < 0) {
      h += y
      y = 0
    }
    if (x + w > vw) w = vw - x
    if (y + h > vh) h = vh - y
    w = Math.max(Math.min(w, vw), Math.min(minW, vw))
    h = Math.max(Math.min(h, vh), Math.min(minH, vh))
    state.wrapper.style.left = `${x}px`
    state.wrapper.style.top = `${y}px`
    state.wrapper.style.right = 'auto'
    state.wrapper.style.bottom = 'auto'
    state.wrapper.style.width = `${w}px`
    state.wrapper.style.height = `${h}px`
    event.preventDefault()
  }

  private finishResize(state: ResizeState, pointer: PointerState): void {
    if (this.resize !== state) return
    this.resize = null
    if (!pointer.moved) return
    const box = this.boxOf(state.wrapper)
    if (state.placement.kind === 'dock') {
      this.setPlacement(state.nodeId, {
        kind: 'dock',
        edge: state.placement.edge,
        size: state.placement.edge === 'left' || state.placement.edge === 'right' ? box.w : box.h,
      })
    } else {
      // 工具栏这类 fitWidth 表面：用户一旦横向缩放，就固定为用户给的宽度，
      // 否则 applyPlacement 会立刻按内容宽度把它弹回去。
      const horizontal = state.dir.includes('e') || state.dir.includes('w')
      this.setItemPlacement(
        state.nodeId,
        { kind: 'box', ...box },
        state.capabilities.fitWidth === true && horizontal ? false : undefined,
      )
    }
    pointer.event.preventDefault()
  }

  private cancelResize(state: ResizeState, pointer: PointerState): void {
    if (this.resize !== state) return
    this.resize = null
    if (pointer.moved) this.setPlacement(state.nodeId, state.placement)
  }

  private undockSurface(nodeId: NodeId): void {
    const item = this.data().items.find((candidate) => candidate.node === nodeId)
    if (!item || item.placement.kind !== 'dock') return
    const mounted = this.mounted.get(nodeId)
    const rect = mounted ? this.boxOf(mounted.wrapper) : null
    const restore = item.restore
    const w = restore?.w ?? rect?.w ?? 480
    const h = restore?.h ?? rect?.h ?? 360
    const { w: vw, h: vh } = this.viewport()
    const x = restore?.x ?? Math.max(0, (vw - w) / 2)
    const y = restore?.y ?? Math.max(0, (vh - h) / 2)
    this.setPlacement(nodeId, { kind: 'box', x, y, w, h })
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return
    const target = event.target instanceof Element ? event.target : null
    if (!target) return
    const wrapper = target.closest<HTMLElement>('.skein-stage-item')
    const nodeId = wrapper?.dataset.nodeId
    if (!wrapper || !nodeId) return
    const entry = this.mounted.get(nodeId)
    if (!entry?.handle) return
    const capabilities = entry.role?.surface?.capabilities
    if (!capabilities) return
    const handle = target.closest<HTMLElement>('.skein-stage-handle')
    if (handle) {
      if (!capabilities.resize) return
      const item = this.data().items.find((candidate) => candidate.node === nodeId)
      if (!item) return
      this.startResize(nodeId, wrapper, handle.dataset.dir ?? '', handle.dataset.edge ?? '', event, item.placement, capabilities)
      return
    }
    if (!capabilities.move) return
    if (isInteractive(target)) return
    const dragHandle = entry.role?.surface?.dragHandle
    if (dragHandle && !target.closest(dragHandle)) return
    this.startDrag(nodeId, wrapper, event, capabilities)
  }

  private onNodeDrop(event: Event): void {
    const detail = (event as CustomEvent<Partial<SurfaceDropInput> & { clientX?: number; clientY?: number }>).detail
    if (!detail || typeof detail.nodeId !== 'string' || typeof detail.clientX !== 'number' || typeof detail.clientY !== 'number') {
      return
    }
    if (typeof document === 'undefined') return
    const target = document
      .elementFromPoint(detail.clientX, detail.clientY)
      ?.closest<HTMLElement>('.skein-stage-item')
    const targetId = target?.dataset.nodeId
    if (!targetId || targetId === detail.nodeId) return
    const entry = this.mounted.get(targetId)
    if (!entry?.handle?.drop || !entry.role?.surface?.capabilities?.drop) return
    try {
      entry.handle.drop({
        nodeId: detail.nodeId,
        clientX: detail.clientX,
        clientY: detail.clientY,
        ...(detail.source ? { source: detail.source } : {}),
      })
    } catch (error) {
      this.ctx.logger.warn('表面接收拖入节点失败', error)
    }
  }

  private schedule(): void {
    if (this.scheduled || this.disposed) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      if (this.disposed) return
      try {
        this.syncItems()
        if (this.root) this.render()
      } catch (error) {
        this.ctx.logger.warn('舞台刷新失败', error)
      }
    })
  }

  refresh(): void {
    this.syncItems()
    if (this.root) this.render()
  }

  mount(host: HTMLElement): void {
    if (this.root && this.host === host) {
      this.refresh()
      return
    }
    if (this.root) this.unmount()
    injectStyle()
    const root = document.createElement('div')
    root.className = 'skein-stage'
    root.setAttribute('role', 'region')
    root.setAttribute('aria-label', '舞台')
    host.append(root)
    this.host = host
    this.root = root
    const listeners = new AbortController()
    this.listeners = listeners
    root.addEventListener('pointerdown', (event) => this.onPointerDown(event), { signal: listeners.signal })
    root.addEventListener('skein:node-drop', (event) => this.onNodeDrop(event), { signal: listeners.signal })
    window.addEventListener('resize', () => {
      if (this.root) this.render()
    }, { passive: true, signal: listeners.signal })
    this.refresh()
  }

  unmount(): void {
    this.cancelInteraction()
    this.listeners?.abort()
    this.listeners = null
    for (const nodeId of [...this.mounted.keys()]) this.unmountItem(nodeId)
    this.root?.remove()
    this.root = null
    this.host = null
  }

  dispose(): void {
    this.disposed = true
    this.unmount()
  }

  /** 节点变化 / 协议变化后重扫表面集合。 */
  notifyChanged(): void {
    this.schedule()
  }
}

const stageProtocol: NodeProtocol = {
  id: STAGE_PROTOCOL,
  label: '舞台',
  roles: {
    stage: {
      a11y: () => ({ label: '舞台', role: 'region' }),
    },
  },
}

export const name = 'stage'
export const inject = ['nodes', 'protocols', 'pointer']

export function apply(ctx: Context): void {
  const service = new StageServiceImpl(ctx)
  ctx.effect(() =>
    ctx.protocols.registerOwner({
      id: STAGE_OWNER,
      resolve(node) {
        return node.owner === STAGE_OWNER && readStage(node) ? STAGE_PROTOCOL : null
      },
    }),
  )
  ctx.effect(() => ctx.protocols.registerProtocol(STAGE_OWNER, stageProtocol))
  ctx.effect(() =>
    ctx.on('nodes/changed', (event) => {
      if (event.owner === STAGE_OWNER) return
      service.notifyChanged()
    }),
  )
  ctx.effect(() => ctx.on('protocols/changed', () => service.notifyChanged()))
  ctx.effect(() => ctx.on('plugins/changed', () => service.notifyChanged()))
  ctx.effect(() => () => service.dispose())
  service.refresh()
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    stage: Stage
  }
}
