import { Service, type Context } from 'cordis'
import type {
  Box,
  Camera,
  Constraints,
  Frame,
  NodeId,
  Point,
  Rect,
  RoleAdapter,
  RoleName,
  ScreenMount,
  ScreenMountOptions,
  ScreenNodeMount,
  Size,
  Transform,
  UI,
  ViewState,
  WorkspaceDoc,
  WorldView,
} from '@skein/protocol'
import { absoluteBoxes, computeBoxes, measureNode } from './geometry.js'
import {
  LINK_FORM_ORDER,
  linkFormOf,
  placeholderAdapter,
  registerBuiltins,
} from './roles.js'
import { DragService } from './drag.js'
import { ScreenService } from './screen.js'
import { ScreenRenderer } from './screen-renderer.js'
import { Registry, findNode, project, projectFrom, resolveChildRole, walk, type ProjectedNode } from './tree.js'
import { ROLE } from './vocab.js'

const VIEWSTATE_KEY = 'viewstate'
const SVG_NS = 'http://www.w3.org/2000/svg'
const PERSIST_DEBOUNCE_MS = 120

const STYLE_ID = 'skein-ui-style'
const CSS = `
.skein-host { position: relative; width: 100%; height: 100%; }
.skein-viewport { position: absolute; inset: 0; overflow: hidden; }
.skein-root { position: absolute; inset: 0; overflow: hidden; background: var(--skein-bg);
  color: var(--skein-text); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); touch-action: none; }
.skein-root[data-role="list"] { overflow-y: auto !important; overflow-x: hidden !important; touch-action: pan-y;
  overscroll-behavior: contain; scrollbar-width: thin; }
.skein-root[data-role="list"] .skein-node[data-role="row"] { cursor: pointer; }
.skein-grid { position: absolute; inset: 0; width: 100%; height: 100%; opacity: .9; }
.skein-layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
.skein-node { position: absolute; box-sizing: border-box; }
.skein-dragging { cursor: grabbing !important; opacity: .95; z-index: 100; }
.skein-drop-target { outline: 2px solid var(--skein-accent); outline-offset: 2px; border-radius: var(--skein-radius-m); }
.skein-connecting { outline: 2px solid var(--skein-accent); outline-offset: 2px; border-radius: var(--skein-radius-m); }
.skein-connecting-target { outline: 2px solid var(--skein-accent); outline-offset: 2px; border-radius: var(--skein-radius-m);
  box-shadow: 0 0 0 5px var(--skein-accent-soft); }
.skein-connect-badge { position: fixed; z-index: 1250; pointer-events: none; max-width: 240px;
  padding: 6px 10px; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m);
  font: 12px/1.4 var(--skein-font-ui); box-shadow: var(--skein-shadow-2);
  transform: translate(14px, 14px); }
.skein-connect-badge.is-target { color: var(--skein-text); border-color: var(--skein-accent);
  box-shadow: 0 0 0 2px var(--skein-accent-soft), var(--skein-shadow-2); }
.skein-row { display: flex; align-items: center; gap: 10px; padding: 0 4px; min-width: 0; }
.skein-row-glyph { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; color: var(--skein-text-muted); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); font: 12px/1 var(--skein-font-ui); }
.skein-row-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--skein-text); font-size: 13px; font-weight: 550; }
.skein-row-kind { flex: none; color: var(--skein-text-faint); font-size: 11px; }
.skein-link-row { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 0 4px; }
.skein-link-row .skein-row-glyph { color: var(--skein-accent); }
.skein-role-dock { overflow-x: auto; overflow-y: hidden; scrollbar-width: none; touch-action: pan-x; }
.skein-role-dock::-webkit-scrollbar { display: none; }
.skein-link-node { display: flex; align-items: center; gap: 6px; padding: 0 7px 0 11px;
  background: var(--skein-bg-secondary); color: var(--skein-text-muted);
  border: 1px solid var(--skein-border); border-left: 2px solid var(--skein-accent-line);
  border-radius: var(--skein-radius-m); font-size: 12.5px; font-weight: 500;
  cursor: grab; user-select: none; box-shadow: var(--skein-shadow-1); }
.skein-link-node:hover { color: var(--skein-text); border-color: var(--skein-border-strong);
  border-left-color: var(--skein-accent); box-shadow: var(--skein-shadow-2); }
.skein-link-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-link-tag { padding: 0 7px 0 9px; font-size: 11.5px; border-radius: var(--skein-radius-s);
  border-left-width: 1px; }
.skein-link-tag .skein-link-connect, .skein-link-tag .skein-link-form { width: 18px; height: 18px; font-size: 11px; }
.skein-link-card { align-items: flex-start; flex-wrap: wrap; align-content: center; padding: 11px 12px;
  border-radius: var(--skein-radius-l); border-left: 1px solid var(--skein-border-strong);
  box-shadow: var(--skein-shadow-2); }
.skein-link-card .skein-link-text { flex: 1 1 100%; order: 2; color: var(--skein-text);
  font-size: 14px; font-weight: 600; white-space: normal; line-height: 1.35; }
.skein-link-caption { order: 1; flex: 1 1 80%; color: var(--skein-text-faint); font-size: 10px;
  letter-spacing: .08em; text-transform: uppercase; }
.skein-link-form { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 0; color: var(--skein-text-faint); background: transparent;
  border: 0; border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui); cursor: pointer;
  opacity: .25; transition: opacity .12s ease, background .12s ease; }
.skein-link-node:hover .skein-link-form, .skein-link-form:focus-visible { opacity: 1; }
.skein-link-form:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-link-card .skein-link-form, .skein-link-card .skein-link-connect { order: 3; }
.skein-link-editing { padding: 3px !important; border-color: var(--skein-accent) !important;
  box-shadow: 0 0 0 3px var(--skein-accent-soft), var(--skein-shadow-2) !important; }
.skein-link-edit { width: 100%; height: 100%; box-sizing: border-box; padding: 0 8px;
  color: var(--skein-text); background: var(--skein-bg-input); border: 0; border-radius: var(--skein-radius-s);
  font: 12.5px/1.2 var(--skein-font-ui); outline: none; }
.skein-link-edit::selection { background: var(--skein-accent-soft); }
.skein-link-connect { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 0; color: var(--skein-accent); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s);
  font: 14px/1 var(--skein-font-mono); cursor: pointer; opacity: .3; transition: opacity .12s ease, background .12s ease; }
.skein-link-node:hover .skein-link-connect, .skein-link-connect:focus-visible { opacity: 1; }
.skein-link-connect:hover { background: var(--skein-accent-soft); border-color: var(--skein-accent-line); }
.skein-connect-hint { position: fixed; left: 50%; bottom: 30px; z-index: 3000; transform: translateX(-50%);
  padding: 8px 14px; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: 999px; font: 12px/1.4 var(--skein-font-ui);
  box-shadow: var(--skein-shadow-2); pointer-events: none; }
.skein-edges { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; }
.skein-edge { fill: none; stroke: var(--skein-border-strong); stroke-width: 2; pointer-events: stroke; cursor: pointer; }
.skein-edge:hover { stroke: var(--skein-danger); }
.skein-edge-preview { fill: none; stroke: var(--skein-accent); stroke-width: 2; stroke-dasharray: 5 5; pointer-events: none; }
.skein-role-dock { background: transparent; border: 1px dashed var(--skein-border);
  border-radius: var(--skein-radius-m); opacity: .55; transition: opacity .12s ease, border-color .12s ease; }
.skein-role-dock:hover { opacity: 1; border-color: var(--skein-border-strong); }
.skein-role-flow { background: transparent; border: 1px dashed var(--skein-border);
  border-radius: var(--skein-radius-m); opacity: .45; }
.skein-dock-hint { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  color: var(--skein-text-faint); font-size: 11px; letter-spacing: .02em; pointer-events: none; }
.skein-dock { background: var(--skein-bg-secondary); border-radius: var(--skein-radius-m); }
.skein-missing { display: flex; align-items: center; justify-content: center; padding: 8px;
  color: var(--skein-text-muted); border: 1px dashed var(--skein-border-strong);
  border-radius: var(--skein-radius-m); background: var(--skein-bg-alt); }
`;

let styleInjected = false

function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

/**
 * 列表视图只渲染内容叶节点。容器（画布、收纳槽、flow…）不是内容，
 * 但收纳槽里的项仍按原顺序出现在列表里。
 */
function collectListLeaves(node: ProjectedNode, out: string[]): void {
  if (node.parentId !== null && !node.adapter?.layout) {
    out.push(node.id)
    return
  }
  for (const child of node.children) collectListLeaves(child, out)
}

/** 列表按视口宽度重排；用临时投影文档，绝不写回真实 doc。 */
function listProjectionDoc(doc: WorkspaceDoc, leaves: string[]): WorkspaceDoc {
  const root = doc.nodes[doc.root]
  if (!root) return doc
  return { ...doc, nodes: { ...doc.nodes, [doc.root]: { ...root, children: leaves } } }
}

class UiCamera implements Camera {
  private _x: number
  private _y: number
  private _zoom: number

  constructor(
    private readonly ui: UiService,
    readonly container: NodeId,
    initial: Transform,
  ) {
    this._x = initial.x
    this._y = initial.y
    this._zoom = initial.zoom
  }

  get x(): number {
    return this._x
  }

  get y(): number {
    return this._y
  }

  get zoom(): number {
    return this._zoom
  }

  transform(): Transform {
    return { x: this._x, y: this._y, zoom: this._zoom }
  }

  set(next: Partial<Transform>): void {
    this._x = next.x ?? this._x
    this._y = next.y ?? this._y
    this._zoom = Math.max(0.1, Math.min(8, next.zoom ?? this._zoom))
    this.ui.cameraChanged(this)
  }

  pan(dx: number, dy: number): void {
    this.set({ x: this._x + dx, y: this._y + dy })
  }

  zoomAt(point: Point, factor: number): void {
    const zoom = Math.max(0.1, Math.min(8, this._zoom * factor))
    const worldX = (point.x - this._x) / this._zoom
    const worldY = (point.y - this._y) / this._zoom
    this._zoom = zoom
    this._x = point.x - worldX * zoom
    this._y = point.y - worldY * zoom
    this.ui.cameraChanged(this)
  }
}

interface NodeView {
  el: HTMLElement
  layer: HTMLElement | null
  grid: HTMLCanvasElement | null
}

interface PanState {
  pointerId: number
  lastX: number
  lastY: number
  moved: number
}

interface DragState {
  pointerId: number
  id: string
  parent: string
  grabX: number
  grabY: number
  startClientX: number
  startClientY: number
  lastClientX: number
  lastClientY: number
  moved: number
  dx: number
  dy: number
  target: string | null
}

export class UiService extends Service implements UI {
  private readonly registry = new Registry(placeholderAdapter())
  private readonly providerCtx: Context
  private readonly readViewState: () => Promise<ViewState | undefined>
  private readonly writeViewState: (viewState: ViewState) => Promise<void>
  private readonly preferred = new Map<string, Transform>()
  private readonly cameras = new Map<string, UiCamera>()
  private readonly views = new Map<string, NodeView>()
  private tree: ProjectedNode | null = null
  private host: HTMLElement | null = null
  private rootEl: HTMLElement | null = null
  private viewport: Size = { w: 0, h: 0 }
  private boxes = new Map<string, Box>()
  private abs = new Map<string, Box>()
  private pan: PanState | null = null
  private drag: DragState | null = null
  private doc: WorkspaceDoc | null = null
  private viewMode: WorldView = 'canvas'
  /** 列表是阅读面；文档重绘后恢复滚动位置，避免收纳一行就跳回顶部。 */
  private listScrollTop = 0
  private screenTree: ProjectedNode | null = null
  private screenRenderer: ScreenRenderer | null = null
  private edgeLayer: SVGSVGElement | null = null
  private readonly edgePaths = new Map<string, SVGPathElement>()
  private connect: {
    pointerId: number
    from: string
    current: Point
    preview: SVGPathElement | null
  } | null = null
  private connectMode: { from: NodeId } | null = null
  private connectTarget: NodeId | null = null
  private connectHover: string | null = null
  private connectBadge: HTMLElement | null = null
  private connectOverlay: HTMLElement | null = null
  private connectKeydown: ((event: KeyboardEvent) => void) | null = null
  /** 当前就地编辑的关系节点；同一时间只开一个输入框。 */
  private labelEditor: { id: NodeId; input: HTMLInputElement; dispose(): void } | null = null
  /** 插件接管的 screen 节点类型。由 ViewHost 的 mountScreen 统一挂载。 */
  private readonly screenTypes = new Map<string, ScreenNodeMount>()
  private screenLeafMount: ((node: Parameters<ScreenNodeMount>[0]) => ReturnType<ScreenNodeMount>) | null = null
  private disposers: Array<() => void> = []
  private persistTimer: ReturnType<typeof setTimeout> | null = null
  private renderTimer: ReturnType<typeof setTimeout> | null = null
  private dirtyView = false
  private writeChain: Promise<void> = Promise.resolve()

  constructor(
    ctx: Context,
    private readonly screen: ScreenService,
    private readonly dragService: DragService,
  ) {
    super(ctx, 'ui')
    this.providerCtx = ctx
    // 用闭包钉住 ui 自己的 ctx：Cordis 的 traceable service 会把 this.ctx
    // 重绑到最外层调用者，ViewState 不能因此换分片。
    this.readViewState = () => ctx.meta.get<ViewState>(VIEWSTATE_KEY)
    this.writeViewState = (viewState) => ctx.meta.set<ViewState>(VIEWSTATE_KEY, viewState)
    registerBuiltins(this.registry)
  }

  /** 插件装载时一次性读回 ViewState；失败就当没有。 */
  async loadViewState(): Promise<void> {
    try {
      const saved = await this.readViewState()
      for (const [id, transform] of Object.entries(saved?.cameras ?? {})) {
        if (
          typeof transform?.x === 'number' &&
          typeof transform.y === 'number' &&
          typeof transform.zoom === 'number' &&
          Number.isFinite(transform.x) &&
          Number.isFinite(transform.y) &&
          transform.zoom > 0
        ) {
          this.preferred.set(id, { x: transform.x, y: transform.y, zoom: transform.zoom })
        }
      }
      if (saved?.view === 'list' || saved?.view === 'canvas') {
        this.viewMode = saved.view
      }
    } catch {
      // ViewState 是 Metadata：坏了只损失视角，不影响正确性。
    }
  }

  mount(host: HTMLElement): void {
    if (this.host === host) {
      this.refreshLayout()
      return
    }
    this.unmount()
    injectStyle()
    this.host = host
    host.classList.add('skein-host')
    const rootEl = document.createElement('div')
    rootEl.className = 'skein-viewport'
    host.appendChild(rootEl)
    this.rootEl = rootEl
    this.attachEvents(rootEl)
    this.screen.mount(host)
    this.providerCtx.emit('ui/mounted')
    this.render()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => {
        this.viewport = { w: host.clientWidth, h: host.clientHeight }
        this.refreshLayout()
      })
      observer.observe(host)
      this.disposers.push(() => observer.disconnect())
    } else if (typeof window !== 'undefined') {
      const onResize = () => {
        this.viewport = { w: host.clientWidth, h: host.clientHeight }
        this.refreshLayout()
      }
      window.addEventListener('resize', onResize)
      this.disposers.push(() => window.removeEventListener('resize', onResize))
    }
  }

  unmount(): void {
    this.cancelLabelEdit()
    for (const dispose of this.disposers.splice(0)) dispose()
    for (const view of this.views.values()) {
      const node = this.tree ? findNode(this.tree, view.el.dataset.nodeId ?? '') : null
      if (node?.adapter?.destroy) node.adapter.destroy(node.node, this.contextFor(node, view))
    }
    this.views.clear()
    this.edgeLayer = null
    this.connect = null
    this.cancelConnect()
    this.screenRenderer?.dispose()
    this.screenRenderer = null
    this.screen.unmount()
    this.providerCtx.emit('ui/unmounted')
    if (this.host) this.host.replaceChildren()
    this.host = null
    this.rootEl = null
  }

  applyDoc(doc: WorkspaceDoc): void {
    this.doc = doc
    const report = (missing: { node: string; type: string; role: string }): void => {
      this.providerCtx.emit('ui/role-missing', missing)
    }
    const canvasTree = project(doc, this.registry, report)
    if (this.viewMode === 'list' && canvasTree) {
      const leaves: string[] = []
      collectListLeaves(canvasTree, leaves)
      this.tree = projectFrom(listProjectionDoc(doc, leaves), doc.root, ROLE.list, this.registry, report)
    } else {
      this.tree = canvasTree
    }
    // screen 树的投影从 world 树里独立出来；渲染由 screen renderer 接管（增量 reconcile）。
    this.screenTree =
      doc.screenRoot === undefined
        ? null
        : projectFrom(doc, doc.screenRoot, ROLE.screen, this.registry, report)
    this.screenRenderer?.apply(this.screenTree)
    this.syncCameras()
    if (this.rootEl) this.render()
  }

  private syncCameras(): void {
    const rootId = this.doc?.root
    // 视图切换不丢相机：列表模式只需要 root 也保留，nextPlacement / HUD 还会读它。
    if (rootId && this.doc?.nodes[rootId] && !this.cameras.has(rootId)) {
      const initial = this.preferred.get(rootId) ?? { x: 0, y: 0, zoom: 1 }
      this.cameras.set(rootId, new UiCamera(this, rootId, initial))
    }
    const available = new Set<string>()
    if (this.tree) {
      walk(this.tree, (node) => {
        if (node.adapter?.layout !== 'free') return
        available.add(node.id)
        if (this.cameras.has(node.id)) return
        const initial = this.preferred.get(node.id) ?? { x: 0, y: 0, zoom: 1 }
        this.cameras.set(node.id, new UiCamera(this, node.id, initial))
      })
    }
    for (const id of [...this.cameras.keys()]) {
      if (id === rootId) continue
      if (this.viewMode === 'canvas' && !available.has(id)) this.cameras.delete(id)
    }
  }

  /** screen 投影，供 screen renderer / 测试读取；world 与 screen 不共享 DOM。 */
  screenTreeRoot(): ProjectedNode | null {
    return this.screenTree
  }

  mountScreen(
    host: HTMLElement,
    mount: ScreenNodeMount,
    options?: ScreenMountOptions,
  ): ScreenMount {
    this.screenRenderer?.dispose()
    this.screenLeafMount = mount
    const renderer = new ScreenRenderer(host, () => null, (node) => this.mountScreenNode(node), {
      ...options,
      drag: this.dragService,
    })
    this.screenRenderer = renderer
    renderer.apply(this.screenTree)
    return {
      refresh: () => {
        renderer.apply(this.screenTree)
      },
      dispose: () => {
        if (this.screenRenderer !== renderer) return
        renderer.dispose()
        this.screenRenderer = null
        this.screenLeafMount = null
      },
    }
  }

  /** screen 节点先问插件注册的 renderer，再退给 ViewHost 的 desk/editor/command 宿主。 */
  private mountScreenNode(node: Parameters<ScreenNodeMount>[0]) {
    const custom = this.screenTypes.get(node.type)
    if (custom) {
      const mounted = custom(node)
      if (mounted) return mounted
    }
    return this.screenLeafMount?.(node) ?? null
  }

  private render(): void {
    if (this.renderTimer !== null) {
      clearTimeout(this.renderTimer)
      this.renderTimer = null
    }
    // 外部 doc 变更会重建整棵 world DOM；输入框也随之作废，先摘掉监听避免 blur 再写一次。
    this.cancelLabelEdit()
    const previousRoot = this.rootEl?.querySelector<HTMLElement>('.skein-root') ?? null
    if (previousRoot?.dataset.role === 'list') this.listScrollTop = previousRoot.scrollTop
    if (!this.rootEl || !this.tree) {
      if (this.rootEl) this.rootEl.replaceChildren()
      return
    }
    for (const view of this.views.values()) {
      const node = findNode(this.tree, view.el.dataset.nodeId ?? '')
      if (node?.adapter?.destroy) node.adapter.destroy(node.node, this.contextFor(node, view))
    }
    this.views.clear()
    this.drag = null
    this.connect = null
    this.edgeLayer = null
    this.edgePaths.clear()
    this.rootEl.replaceChildren()
    this.viewport = {
      w: this.rootEl.clientWidth || this.host?.clientWidth || 0,
      h: this.rootEl.clientHeight || this.host?.clientHeight || 0,
    }
    this.recomputeLayout()
    this.buildDom(this.tree, this.rootEl, true)
    if (this.viewMode === 'list') {
      const nextRoot = this.rootEl.querySelector<HTMLElement>('.skein-root')
      if (nextRoot) nextRoot.scrollTop = this.listScrollTop
    }
    this.paint()
  }

  private renderEdges(): void {
    const layer = this.edgeLayer
    if (!layer) return
    layer.replaceChildren()
    this.edgePaths.clear()
    for (const edge of this.doc?.edges ?? []) {
      const from = this.edgeBox(edge.from)
      const to = this.edgeBox(edge.to)
      if (!from || !to) continue
      const path = document.createElementNS(SVG_NS, 'path')
      path.classList.add('skein-edge')
      path.dataset.edge = edge.id
      path.setAttribute('d', this.curve(from, to))
      path.setAttribute('marker-end', 'url(#skein-arrow)')
      const title = document.createElementNS(SVG_NS, 'title')
      title.textContent = '点击删除连接'
      path.append(title)
      path.addEventListener('pointerdown', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.providerCtx.emit('ui/disconnect-intent', { id: edge.id })
      })
      layer.appendChild(path)
      this.edgePaths.set(edge.id, path)
    }
  }

  /** 拖动中的节点用临时位移参与连线计算，避免线等到松手才跟上。 */
  private edgeBox(id: NodeId): Box | undefined {
    const box = this.abs.get(id)
    if (!box) return undefined
    const drag = this.drag
    if (!drag || drag.id !== id) return box
    return { ...box, x: box.x + drag.dx, y: box.y + drag.dy }
  }

  private updateDraggedEdges(id: NodeId, dx: number, dy: number): void {
    if (!this.edgeLayer) return
    for (const edge of this.doc?.edges ?? []) {
      if (edge.from !== id && edge.to !== id) continue
      const path = this.edgePaths.get(edge.id)
      const from = this.abs.get(edge.from)
      const to = this.abs.get(edge.to)
      if (!path || !from || !to) continue
      const fromBox = edge.from === id ? { ...from, x: from.x + dx, y: from.y + dy } : from
      const toBox = edge.to === id ? { ...to, x: to.x + dx, y: to.y + dy } : to
      path.setAttribute('d', this.curve(fromBox, toBox))
    }
  }

  /** 从源框边缘接到目标框边缘；目标在左边时反向取边。 */
  private curve(from: Box, to: Box, toPoint = false): string {
    const forward = toPoint || to.x >= from.x + from.w / 2
    const ax = forward ? from.x + from.w : from.x
    const ay = from.y + from.h / 2
    const bx = forward ? to.x : to.x + to.w
    const by = to.y + to.h / 2
    const bend = Math.max(40, Math.abs(bx - ax) / 2)
    const c1 = ax + (forward ? bend : -bend)
    const c2 = bx + (forward ? -bend : bend)
    return `M ${ax} ${ay} C ${c1} ${ay}, ${c2} ${by}, ${bx} ${by}`
  }

  private startConnectDrag(event: PointerEvent, from: string): void {
    const rootEl = this.rootEl
    if (!rootEl) return
    const rect = rootEl.getBoundingClientRect()
    const world = this.screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top })
    this.connect = { pointerId: event.pointerId, from, current: world, preview: null }
    this.views.get(from)?.el.classList.add('skein-connecting')
    const badge = document.createElement('div')
    badge.className = 'skein-connect-badge'
    badge.textContent = '拖到目标卡片'
    badge.style.left = `${event.clientX}px`
    badge.style.top = `${event.clientY}px`
    this.screen.host()?.append(badge)
    this.connectBadge = badge
    rootEl.setPointerCapture?.(event.pointerId)
    event.preventDefault()
  }

  private drawConnectPreview(): void {
    if (!this.connect || !this.edgeLayer) return
    const from = this.abs.get(this.connect.from)
    if (!from) return
    const target = this.connectHover ? this.abs.get(this.connectHover) : undefined
    const to = target
      ? { x: target.x, y: target.y + target.h / 2, w: 0, h: 0 }
      : { x: this.connect.current.x, y: this.connect.current.y, w: 0, h: 0 }
    if (!this.connect.preview) {
      const path = document.createElementNS(SVG_NS, 'path')
      path.classList.add('skein-edge-preview')
      path.setAttribute('marker-end', 'url(#skein-arrow)')
      this.edgeLayer.appendChild(path)
      this.connect.preview = path
    }
    this.connect.preview.setAttribute('d', this.curve(from, to, true))
  }

  private nodeAt(world: Point, excluded: string | null): ProjectedNode | null {
    if (!this.tree) return null
    let hit: ProjectedNode | null = null
    walk(this.tree, (node) => {
      if (node.id === excluded || node.parentId === null || node.adapter?.layout) return
      const box = this.abs.get(node.id)
      if (!box) return
      if (world.x >= box.x && world.x <= box.x + box.w && world.y >= box.y && world.y <= box.y + box.h) {
        hit = node
      }
    })
    return hit
  }

  private contextFor(node: ProjectedNode, view: NodeView) {
    return { node: node.node, role: node.role, ui: this, element: view.el, layer: view.layer }
  }

  private buildDom(node: ProjectedNode, parent: HTMLElement, isRoot: boolean): NodeView {
    const el = document.createElement('div')
    el.className = 'skein-node'
    el.dataset.nodeId = node.id
    el.dataset.role = node.role
    el.dataset.type = node.type
    if (node.missing) el.dataset.missing = 'true'
    el.style.position = 'absolute'
    if (isRoot) {
      el.classList.add('skein-root')
      el.style.inset = '0'
      el.style.overflow = 'hidden'
    }
    parent.appendChild(el)

    let layer: HTMLElement | null = null
    let grid: HTMLCanvasElement | null = null
    let childHost: HTMLElement = el
    if (node.adapter?.layout === 'free') {
      grid = document.createElement('canvas')
      grid.className = 'skein-grid'
      el.appendChild(grid)
      layer = document.createElement('div')
      layer.className = 'skein-layer'
      if (isRoot) {
        const svg = document.createElementNS(SVG_NS, 'svg')
        svg.classList.add('skein-edges')
        const defs = document.createElementNS(SVG_NS, 'defs')
        const marker = document.createElementNS(SVG_NS, 'marker')
        marker.setAttribute('id', 'skein-arrow')
        marker.setAttribute('viewBox', '0 0 8 8')
        marker.setAttribute('refX', '7')
        marker.setAttribute('refY', '4')
        marker.setAttribute('markerWidth', '7')
        marker.setAttribute('markerHeight', '7')
        marker.setAttribute('orient', 'auto-start-reverse')
        const arrow = document.createElementNS(SVG_NS, 'path')
        arrow.setAttribute('d', 'M0,0 L8,4 L0,8 z')
        arrow.setAttribute('fill', 'var(--skein-border-strong)')
        marker.append(arrow)
        defs.append(marker)
        svg.append(defs)
        layer.appendChild(svg)
        this.edgeLayer = svg
      }
      el.appendChild(layer)
      childHost = layer
    } else if (node.adapter?.layout) {
      el.classList.add('skein-container')
    }

    const view: NodeView = { el, layer, grid }
    this.views.set(node.id, view)
    node.adapter?.render?.(node.node, this.contextFor(node, view))
    // free 容器只建视口附近的 DOM；10k 节点时这是主要省时点。
    const visible =
      node.adapter?.layout === 'free' && this.viewport.w > 0 && this.viewport.h > 0
        ? this.visibleRect(node)
        : null
    for (const child of node.children) {
      const childBox = this.boxes.get(child.id)
      if (visible && childBox) {
        const margin = 160
        if (
          childBox.x > visible.x + visible.w + margin ||
          childBox.x + childBox.w < visible.x - margin ||
          childBox.y > visible.y + visible.h + margin ||
          childBox.y + childBox.h < visible.y - margin
        ) {
          continue
        }
      }
      this.buildDom(child, childHost, false)
    }
    return view
  }

  /** 容器内容层当前可见的区域（容器自身局部坐标）。 */
  private visibleRect(container: ProjectedNode): { x: number; y: number; w: number; h: number } {
    const box = this.boxes.get(container.id)
    const width = box?.w || this.viewport.w
    const height = box?.h || this.viewport.h
    const camera = this.cameras.get(container.id) ?? { x: 0, y: 0, zoom: 1 }
    return {
      x: -camera.x / camera.zoom,
      y: -camera.y / camera.zoom,
      w: width / camera.zoom,
      h: height / camera.zoom,
    }
  }

  private recomputeLayout(): void {
    if (!this.tree) {
      this.boxes = new Map()
      this.abs = new Map()
      return
    }
    this.boxes = computeBoxes(this.tree, this.viewport)
    this.abs = absoluteBoxes(this.boxes, this.tree)
  }

  /** 布局与相机都就位后，统一写 DOM 的位置/变换并画网格。 */
  private paint(): void {
    if (!this.tree) return
    walk(this.tree, (node) => {
      const view = this.views.get(node.id)
      if (!view) return
      const box = this.boxes.get(node.id)
      if (node.parentId !== null && box) {
        view.el.style.left = `${box.x}px`
        view.el.style.top = `${box.y}px`
        view.el.style.width = `${box.w}px`
        view.el.style.height = `${box.h}px`
      }
      if (view.layer && node.adapter?.layout === 'free') {
        const camera = this.cameras.get(node.id)
        if (camera) {
          const t = camera.transform()
          view.layer.style.transform = `translate(${t.x}px, ${t.y}px) scale(${t.zoom})`
          this.drawGrid(view, t)
        }
      }
    })
    this.renderEdges()
  }

  /** 相机即时更新：先动 transform / 网格，再（下一帧）重算可视 DOM。 */
  private applyCameraDom(container: NodeId): void {
    const view = this.views.get(container)
    const camera = this.cameras.get(container)
    if (!view || !camera) return
    const t = camera.transform()
    if (view.layer) view.layer.style.transform = `translate(${t.x}px, ${t.y}px) scale(${t.zoom})`
    this.drawGrid(view, t)
  }

  private scheduleRender(): void {
    if (!this.rootEl || this.renderTimer !== null) return
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null
      this.render()
    }, 16)
  }

  private drawGrid(view: NodeView, transform: Transform): void {
    const canvas = view.grid
    if (!canvas) return
    const width = view.el.clientWidth || this.viewport.w
    const height = view.el.clientHeight || this.viewport.h
    if (width <= 0 || height <= 0) return
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    let context: CanvasRenderingContext2D | null = null
    try {
      context = canvas.getContext('2d')
    } catch {
      return
    }
    if (!context) return
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, width, height)
    let step = 24 * transform.zoom
    while (step < 14) step *= 2
    while (step > 96) step /= 2
    const offsetX = (((transform.x % step) + step) % step) - step
    const offsetY = (((transform.y % step) + step) % step) - step
    const color = getComputedStyle(view.el).getPropertyValue('--skein-grid').trim()
    context.fillStyle = color || 'rgba(255,255,255,.055)'
    const radius = Math.max(0.8, Math.min(1.35, transform.zoom * 1.1))
    for (let x = offsetX; x <= width + step; x += step) {
      for (let y = offsetY; y <= height + step; y += step) {
        context.beginPath()
        context.arc(x, y, radius, 0, Math.PI * 2)
        context.fill()
      }
    }
  }

  cameraChanged(camera: UiCamera): void {
    this.providerCtx.emit('ui/camera', { container: camera.container, ...camera.transform() })
    this.applyCameraDom(camera.container)
    this.scheduleRender()
    this.dirtyView = true
    if (this.persistTimer !== null) clearTimeout(this.persistTimer)
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null
      void this.flushViewState()
    }, PERSIST_DEBOUNCE_MS)
  }

  private attachEvents(rootEl: HTMLElement): void {
    const onWheel = (event: WheelEvent) => {
      // 列表是阅读面：滚轮交给浏览器滚动，不缩放相机。
      if (this.viewMode === 'list') return
      // 收纳槽内容超出宽度时，滚轮横向滚动槽，而不是缩放画布。
      const tray = (event.target as HTMLElement | null)?.closest<HTMLElement>('.skein-role-dock')
      if (tray && tray.scrollWidth > tray.clientWidth) {
        const before = tray.scrollLeft
        tray.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
        if (tray.scrollLeft !== before) {
          event.preventDefault()
          return
        }
      }
      const camera = this.rootCamera()
      if (!camera) return
      event.preventDefault()
      const rect = rootEl.getBoundingClientRect()
      const factor = Math.exp(-event.deltaY * 0.0015)
      camera.zoomAt({ x: event.clientX - rect.left, y: event.clientY - rect.top }, factor)
    }
    rootEl.addEventListener('wheel', onWheel, { passive: false })
    this.disposers.push(() => rootEl.removeEventListener('wheel', onWheel))

    const onPointerDown = (event: PointerEvent) => {
      if (this.viewMode === 'list') return
      if (event.button !== 0) return
      const target = event.target as HTMLElement | null
      const nodeEl = target?.closest<HTMLElement>('[data-node-id]')
      const node = nodeEl && this.tree ? findNode(this.tree, nodeEl.dataset.nodeId ?? '') : null
      if (this.connectMode) {
        if (node && node.parentId !== null && !node.adapter?.layout && node.id !== this.connectMode.from) {
          this.completeConnect(this.connectMode.from, node.id)
        } else {
          this.cancelConnect()
        }
        event.preventDefault()
        return
      }
      if (node && node.parentId !== null && !node.adapter?.layout) {
        const abs = this.abs.get(node.id)
        if (abs) {
          if (event.shiftKey) {
            this.startConnectDrag(event, node.id)
            return
          }
          const rect = rootEl.getBoundingClientRect()
          const world = this.screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top })
          this.drag = {
            pointerId: event.pointerId,
            id: node.id,
            parent: node.parentId,
            grabX: world.x - abs.x,
            grabY: world.y - abs.y,
            startClientX: event.clientX,
            startClientY: event.clientY,
            lastClientX: event.clientX,
            lastClientY: event.clientY,
            moved: 0,
            dx: 0,
            dy: 0,
            target: null,
          }
          this.views.get(node.id)?.el.classList.add('skein-dragging')
          rootEl.setPointerCapture?.(event.pointerId)
          event.preventDefault()
          return
        }
      }
      if (target?.closest('[data-missing="true"]')) return
      const role = nodeEl?.dataset.role
      if (nodeEl && role !== ROLE.canvas && nodeEl.dataset.layout !== 'free' && !nodeEl.classList.contains('skein-container')) {
        return
      }
      this.pan = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY, moved: 0 }
      rootEl.setPointerCapture?.(event.pointerId)
      event.preventDefault()
    }
    const onPointerMove = (event: PointerEvent) => {
      if (this.connect && this.connect.pointerId === event.pointerId) {
        const rect = rootEl.getBoundingClientRect()
        const world = this.screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top })
        this.connect.current = world
        const hover = this.nodeAt(world, this.connect.from)
        if (hover?.id !== this.connectHover) {
          if (this.connectHover) this.views.get(this.connectHover)?.el.classList.remove('skein-connecting-target')
          this.connectHover = hover?.id ?? null
          if (this.connectHover) this.views.get(this.connectHover)?.el.classList.add('skein-connecting-target')
        }
        if (this.connectBadge) {
          this.connectBadge.textContent = hover ? '松开建立连接' : '拖到目标卡片'
          this.connectBadge.classList.toggle('is-target', hover !== null)
          this.connectBadge.style.left = `${event.clientX}px`
          this.connectBadge.style.top = `${event.clientY}px`
        }
        this.drawConnectPreview()
        event.preventDefault()
        return
      }
      if (this.drag && (event.pointerId === undefined || this.drag.pointerId === event.pointerId)) {
        const drag = this.drag
        const rect = rootEl.getBoundingClientRect()
        const world = this.screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top })
        drag.moved += Math.abs(event.clientX - drag.lastClientX) + Math.abs(event.clientY - drag.lastClientY)
        drag.lastClientX = event.clientX
        drag.lastClientY = event.clientY
        const zoom = this.rootCamera()?.zoom ?? 1
        const dx = (event.clientX - drag.startClientX) / zoom
        const dy = (event.clientY - drag.startClientY) / zoom
        drag.dx = dx
        drag.dy = dy
        const view = this.views.get(drag.id)
        if (view) view.el.style.transform = `translate(${dx}px, ${dy}px)`
        this.updateDraggedEdges(drag.id, dx, dy)
        this.highlightTarget(this.findDropTarget(world, drag.id)?.id ?? null)
        event.preventDefault()
        return
      }
      if (!this.pan || this.pan.pointerId !== event.pointerId) return
      const dx = event.clientX - this.pan.lastX
      const dy = event.clientY - this.pan.lastY
      this.pan.lastX = event.clientX
      this.pan.lastY = event.clientY
      this.pan.moved += Math.abs(dx) + Math.abs(dy)
      this.rootCamera()?.pan(dx, dy)
    }
    const onPointerUp = (event: PointerEvent) => {
      if (this.connect && this.connect.pointerId === event.pointerId) {
        const connect = this.connect
        this.connect = null
        connect.preview?.remove()
        this.views.get(connect.from)?.el.classList.remove('skein-connecting')
        if (this.connectHover) this.views.get(this.connectHover)?.el.classList.remove('skein-connecting-target')
        this.connectHover = null
        this.connectBadge?.remove()
        this.connectBadge = null
        rootEl.releasePointerCapture?.(event.pointerId)
        const rect = rootEl.getBoundingClientRect()
        const world = this.screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top })
        const target = this.nodeAt(world, connect.from)
        if (target) this.completeConnect(connect.from, target.id)
        return
      }
      if (this.drag && (event.pointerId === undefined || this.drag.pointerId === event.pointerId)) {
        const drag = this.drag
        this.drag = null
        rootEl.releasePointerCapture?.(event.pointerId)
        const view = this.views.get(drag.id)
        view?.el.classList.remove('skein-dragging')
        if (view) view.el.style.transform = ''
        this.highlightTarget(null)
        const dragged = this.tree ? findNode(this.tree, drag.id) : null
        const target = drag.target && this.tree ? findNode(this.tree, drag.target) : null
        if (drag.moved <= 3) {
          this.emitActivate(drag.id)
          return
        }
        const toolbar = document
          .elementFromPoint?.(event.clientX, event.clientY)
          ?.closest<HTMLElement>('[data-toolbar]')
        if (toolbar?.dataset.toolbar) {
          const draggedNode = this.tree ? findNode(this.tree, drag.id) : null
          const type = draggedNode?.node.type
          if (type === "command" || type === "note") {
            this.providerCtx.emit('ui/move-intent', {
              id: drag.id,
              parent: toolbar.dataset.toolbar,
            });
          }
          return
        }
        if (dragged && target?.adapter && drag.moved > 3) {
          const role = resolveChildRole(target.adapter, dragged.type, this.registry)
          if (role !== ROLE.placeholder) {
            if (target.adapter.layout === 'free') {
              const rect = rootEl.getBoundingClientRect()
              const world = this.screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top })
              const targetAbs = this.abs.get(target.id) ?? { x: 0, y: 0, w: 0, h: 0 }
              const remembered = dragged.node.placement
              const roleAdapter = this.registry.adapter(dragged.type, role)
              const measured = roleAdapter?.measure?.(dragged.node, {})
              this.providerCtx.emit('ui/move-intent', {
                id: drag.id,
                parent: target.id,
                placement: {
                  x: Math.round(world.x - drag.grabX - targetAbs.x),
                  y: Math.round(world.y - drag.grabY - targetAbs.y),
                  w: remembered?.w ?? measured?.w ?? targetAbs.w,
                  h: remembered?.h ?? measured?.h ?? targetAbs.h,
                },
              })
            } else {
              this.providerCtx.emit('ui/move-intent', { id: drag.id, parent: target.id })
            }
            return
          }
        }
        this.invalidate()
        return
      }
      if (!this.pan || this.pan.pointerId !== event.pointerId) return
      const moved = this.pan.moved
      this.pan = null
      rootEl.releasePointerCapture?.(event.pointerId)
      if (moved < 4) this.activateAt(event)
    }
    const onClick = (event: MouseEvent) => {
      if (this.viewMode !== 'list') return
      if (event.button !== 0) return
      const target = event.target as HTMLElement | null
      if (target?.closest('button, a, input, textarea, select, [contenteditable="true"]')) return
      const nodeEl = target?.closest<HTMLElement>('[data-node-id]')
      const id = nodeEl?.dataset.nodeId
      if (!id || !this.tree || id === this.tree.id) return
      const node = findNode(this.tree, id)
      if (!node || node.adapter?.layout) return
      this.emitActivate(id)
    }
    rootEl.addEventListener('pointerdown', onPointerDown)
    rootEl.addEventListener('pointermove', onPointerMove)
    rootEl.addEventListener('pointerup', onPointerUp)
    rootEl.addEventListener('pointercancel', onPointerUp)
    rootEl.addEventListener('click', onClick)
    this.disposers.push(() => {
      rootEl.removeEventListener('pointerdown', onPointerDown)
      rootEl.removeEventListener('pointermove', onPointerMove)
      rootEl.removeEventListener('pointerup', onPointerUp)
      rootEl.removeEventListener('pointercancel', onPointerUp)
      rootEl.removeEventListener('click', onClick)
    })
  }

  private findDropTarget(world: Point, draggedId: string): ProjectedNode | null {
    if (!this.tree) return null
    const dragged = findNode(this.tree, draggedId)
    if (!dragged) return null
    const excluded = new Set<string>()
    walk(dragged, (node) => excluded.add(node.id))
    let best: ProjectedNode | null = null
    let bestDepth = -1
    walk(this.tree, (node) => {
      if (excluded.has(node.id)) return
      if (!node.adapter?.layout) return
      const box = this.abs.get(node.id)
      if (!box) return
      if (
        world.x < box.x ||
        world.x > box.x + box.w ||
        world.y < box.y ||
        world.y > box.y + box.h
      ) {
        return
      }
      if (resolveChildRole(node.adapter, dragged.type, this.registry) === ROLE.placeholder) return
      const depth = this.ancestry(node.id).length
      if (depth > bestDepth) {
        best = node
        bestDepth = depth
      }
    })
    return best
  }

  private highlightTarget(next: string | null): void {
    if (!this.drag) return
    if (this.drag.target === next) return
    if (this.drag.target) this.views.get(this.drag.target)?.el.classList.remove('skein-drop-target')
    this.drag.target = next
    if (next) this.views.get(next)?.el.classList.add('skein-drop-target')
  }

  private activateAt(event: PointerEvent): void {
    const target = event.target as HTMLElement | null
    const nodeEl = target?.closest<HTMLElement>('[data-node-id]')
    if (!nodeEl) return
    this.emitActivate(nodeEl.dataset.nodeId ?? '')
  }

  private emitActivate(id: string): void {
    if (!this.tree) return
    const node = findNode(this.tree, id)
    if (!node) return
    const ref = node.adapter?.activate?.(node.node)
    if (ref) this.providerCtx.emit('ui/activate', { node: node.id, ref })
  }

  private rootCamera(): UiCamera | null {
    if (!this.tree) return null
    return this.cameras.get(this.tree.id) ?? null
  }

  private screenToWorld(point: Point): Point {
    const camera = this.rootCamera()
    if (!camera) return { ...point }
    return { x: (point.x - camera.x) / camera.zoom, y: (point.y - camera.y) / camera.zoom }
  }

  private ancestry(id: string): ProjectedNode[] {
    const path: ProjectedNode[] = []
    let node = this.tree ? findNode(this.tree, id) : null
    while (node) {
      path.unshift(node)
      node = node.parentId && this.tree ? findNode(this.tree, node.parentId) : null
    }
    return path
  }

  measure(id: NodeId, constraints: Constraints): Size {
    const node = this.tree ? findNode(this.tree, id) : null
    if (!node) return { w: 0, h: 0 }
    return measureNode(node, constraints)
  }

  box(id: NodeId): Box {
    return this.boxes.get(id) ?? { x: 0, y: 0, w: 0, h: 0 }
  }

  absolute(id: NodeId): Box {
    return this.abs.get(id) ?? { x: 0, y: 0, w: 0, h: 0 }
  }

  setBox(id: NodeId, box: Partial<Box>): void {
    if (!this.tree) return
    const node = findNode(this.tree, id)
    if (!node || !node.parentId) throw new Error(`节点不存在：${id}`)
    const parent = findNode(this.tree, node.parentId)
    if (parent?.adapter?.layout !== 'free') {
      throw new Error(`setBox 只在 free 布局下合法：${id}`)
    }
    const current = this.boxes.get(id) ?? { x: 0, y: 0, w: 0, h: 0 }
    const next = { ...current, ...box }
    this.boxes.set(id, next)
    const view = this.views.get(id)
    if (view) {
      view.el.style.left = `${next.x}px`
      view.el.style.top = `${next.y}px`
      view.el.style.width = `${next.w}px`
      view.el.style.height = `${next.h}px`
    }
    this.abs = absoluteBoxes(this.boxes, this.tree)
  }

  setTransform(id: NodeId, transform: Transform): void {
    this.camera(id).set(transform)
  }

  toLocal(id: NodeId, point: Point): Point {
    const path = this.ancestry(id)
    let q = this.screenToWorld(point)
    for (const node of path) {
      if (node.parentId === null) continue
      const box = this.boxes.get(node.id)
      if (!box) continue
      q = { x: q.x - box.x, y: q.y - box.y }
    }
    return q
  }

  toWorld(id: NodeId, point: Point): Point {
    if (!this.tree) return { ...point }
    let q = this.screenToWorld(point)
    const path = this.ancestry(id).slice(1, -1)
    for (const node of path) {
      if (node.adapter?.layout !== 'free') continue
      const camera = this.cameras.get(node.id)
      if (!camera) continue
      q = { x: (q.x - camera.x) / camera.zoom, y: (q.y - camera.y) / camera.zoom }
    }
    return q
  }

  hitTest(point: Point): NodeId | null {
    if (!this.tree) return null
    const world = this.screenToWorld(point)
    let hit: string | null = null
    walk(this.tree, (node) => {
      if (node.parentId === null) return
      const box = this.abs.get(node.id)
      if (!box) return
      if (world.x >= box.x && world.x <= box.x + box.w && world.y >= box.y && world.y <= box.y + box.h) {
        hit = node.id
      }
    })
    return hit ?? this.tree.id
  }

  query(rect: Rect): NodeId[] {
    if (!this.tree) return []
    const world = this.screenToWorld({ x: rect.x, y: rect.y })
    const ids: string[] = []
    walk(this.tree, (node) => {
      if (node.parentId === null) return
      const box = this.abs.get(node.id)
      if (!box) return
      if (box.x < world.x + rect.w && box.x + box.w > world.x && box.y < world.y + rect.h && box.y + box.h > world.y) {
        ids.push(node.id)
      }
    })
    return ids
  }

  invalidate(_id?: NodeId): void {
    if (this.rootEl && this.tree) this.render()
    else this.refreshLayout()
  }

  sample(t: number): Frame {
    return { at: t, boxes: Object.fromEntries(this.abs) }
  }

  camera(container: NodeId): Camera {
    const camera = this.cameras.get(container)
    if (camera) return camera
    const node = this.tree ? findNode(this.tree, container) : null
    if (!node || node.adapter?.layout !== 'free') {
      throw new Error(`camera 只对 free 容器有意义：${container}`)
    }
    const initial = this.preferred.get(container) ?? { x: 0, y: 0, zoom: 1 }
    const created = new UiCamera(this, container, initial)
    this.cameras.set(container, created)
    return created
  }

  beginConnectDrag(id: NodeId, event: PointerEvent): void {
    if (!this.doc?.nodes[id]) return;
    this.startConnectDrag(event, id);
  }

  startConnect(id: NodeId): void {
    if (!this.rootEl) return
    if (this.connectMode?.from === id) {
      this.cancelConnect()
      return
    }
    this.cancelConnect()
    if (!this.doc?.nodes[id]) return
    this.connectMode = { from: id }
    this.views.get(id)?.el.classList.add('skein-connecting')
    const hint = document.createElement('div')
    hint.className = 'skein-connect-hint'
    hint.textContent = '点击目标概念建立连接 · Esc 取消'
    this.screen.host()?.append(hint)
    this.connectOverlay = hint
    this.connectKeydown = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      this.cancelConnect()
    }
    window.addEventListener('keydown', this.connectKeydown, true)
  }

  private cancelConnect(): void {
    if (this.connectMode) this.views.get(this.connectMode.from)?.el.classList.remove('skein-connecting')
    if (this.connectTarget) this.views.get(this.connectTarget)?.el.classList.remove('skein-connecting-target')
    this.connectMode = null
    this.connectTarget = null
    if (this.connectHover) this.views.get(this.connectHover)?.el.classList.remove('skein-connecting-target')
    this.connectHover = null
    this.connectBadge?.remove()
    this.connectBadge = null
    this.connectOverlay?.remove()
    this.connectOverlay = null
    if (this.connectKeydown) {
      window.removeEventListener('keydown', this.connectKeydown, true)
      this.connectKeydown = null
    }
  }

  private completeConnect(from: NodeId, to: NodeId): void {
    if (from === to) {
      this.cancelConnect()
      return
    }
    const fromNode = this.doc?.nodes[from]
    const toNode = this.doc?.nodes[to]
    if (!fromNode || !toNode) {
      this.cancelConnect()
      return
    }
    this.connectTarget = to
    this.views.get(to)?.el.classList.add('skein-connecting-target')
    // 连接短语节点本身可以继续出边：这是普通有向边，不再新建短语节点。
    if (fromNode.type === 'link' || toNode.type === 'link') {
      this.providerCtx.emit('ui/connect-intent', { from, to })
      this.cancelConnect()
      return
    }
    // 直接落默认关系节点；工作区创建完成后会发 ui/label-edit，
    // 输入框接管焦点并选中「关系」，用户直接打字即可改名。
    const label = '关系'
    const placement = this.linkPlacement(from, to, label)
    this.providerCtx.emit('ui/connect-intent', {
      from,
      to,
      label,
      ...(placement ? { placement } : {}),
    })
    this.cancelConnect()
  }

  /**
   * 关系节点插入后立刻进入内联编辑。输入框取代节点内容，Enter / 失焦提交，
   * Esc 取消。提交只发 intent，label 的真相仍由 workspace 写。
   */
  editLabel(id: NodeId): void {
    if (this.labelEditor?.id === id) {
      this.labelEditor.input.focus()
      return
    }
    this.cancelLabelEdit()
    const node = this.doc?.nodes[id]
    const view = this.views.get(id)
    if (!node || node.type !== 'link' || !view) return

    const input = document.createElement('input')
    input.type = 'text'
    input.className = 'skein-link-edit'
    input.value = node.label ?? ''
    input.autocomplete = 'off'
    input.spellcheck = false
    input.setAttribute('aria-label', '修改关系短语')
    input.addEventListener('pointerdown', (event) => event.stopPropagation())
    input.addEventListener('dblclick', (event) => event.stopPropagation())
    view.el.classList.add('skein-link-editing')
    view.el.replaceChildren(input)

    let settled = false
    const settle = (commit: boolean): void => {
      if (settled) return
      settled = true
      input.removeEventListener('keydown', onKeyDown)
      input.removeEventListener('blur', onBlur)
      if (this.labelEditor?.id === id) this.labelEditor = null
      view.el.classList.remove('skein-link-editing')
      const next = input.value.trim()
      if (commit && next && next !== (node.label ?? '')) {
        this.providerCtx.emit('ui/label-intent', { id, label: next })
      } else {
        this.invalidate()
      }
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        settle(false)
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        settle(true)
      }
    }
    const onBlur = (): void => settle(true)
    input.addEventListener('keydown', onKeyDown)
    input.addEventListener('blur', onBlur)
    this.labelEditor = {
      id,
      input,
      dispose: () => {
        settled = true
        input.removeEventListener('keydown', onKeyDown)
        input.removeEventListener('blur', onBlur)
      },
    }
    queueMicrotask(() => {
      if (!input.isConnected) return
      input.focus()
      input.select()
    })
  }

  private cancelLabelEdit(): void {
    const editor = this.labelEditor
    if (!editor) return
    this.labelEditor = null
    editor.dispose()
    const view = this.views.get(editor.id)
    view?.el.classList.remove('skein-link-editing')
  }

  cycleLinkForm(id: NodeId): void {
    const node = this.doc?.nodes[id]
    if (!node || node.type !== 'link') return
    const current = linkFormOf(node)
    const index = LINK_FORM_ORDER.indexOf(current)
    const next = LINK_FORM_ORDER[(index + 1) % LINK_FORM_ORDER.length] ?? 'pill'
    this.providerCtx.emit('ui/link-form-intent', { id, form: next })
  }

  private linkPlacement(from: NodeId, to: NodeId, label: string): Box | undefined {
    const fromBox = this.abs.get(from)
    const toBox = this.abs.get(to)
    if (!fromBox || !toBox) return undefined
    const parentId = this.tree ? findNode(this.tree, from)?.parentId : null
    const parentBox = parentId ? this.abs.get(parentId) : undefined
    const w = Math.min(320, Math.max(96, label.length * 14 + 60))
    const h = 34
    const cx = (fromBox.x + fromBox.w / 2 + toBox.x + toBox.w / 2) / 2
    const cy = (fromBox.y + fromBox.h / 2 + toBox.y + toBox.h / 2) / 2
    return {
      x: Math.round(cx - (parentBox?.x ?? 0) - w / 2),
      y: Math.round(cy - (parentBox?.y ?? 0) - h / 2),
      w,
      h,
    }
  }

  registerItemType(type: string, spec: { supports: RoleName[] }): () => void {
    const dispose = this.registry.registerItemType(type, spec)
    this.providerCtx.emit('ui/registry-changed')
    return () => {
      dispose()
      this.providerCtx.emit('ui/registry-changed')
    }
  }

  registerRole(type: string, role: RoleName, adapter: RoleAdapter): () => void {
    const dispose = this.registry.registerRole(type, role, adapter)
    this.providerCtx.emit('ui/registry-changed')
    return () => {
      dispose()
      this.providerCtx.emit('ui/registry-changed')
    }
  }

  registerScreenType(type: string, mount: ScreenNodeMount): () => void {
    if (!type) throw new Error('screen node type 不能为空')
    if (this.screenTypes.has(type)) throw new Error(`screen node type 重复注册：${type}`)
    this.screenTypes.set(type, mount)
    // 已挂载的 screen 树里可能已经有这个类型；立刻重放一次，让 leaf 接管 DOM。
    this.screenRenderer?.apply(this.screenTree)
    return () => {
      if (this.screenTypes.get(type) !== mount) return
      this.screenTypes.delete(type)
      this.screenRenderer?.apply(this.screenTree)
    }
  }

  view(): WorldView {
    return this.viewMode
  }

  setView(view: WorldView): void {
    if (view !== 'canvas' && view !== 'list') return
    if (this.viewMode === view) return
    this.viewMode = view
    this.dirtyView = true
    this.drag = null
    this.pan = null
    this.providerCtx.emit('ui/view', { view })
    if (this.doc) this.applyDoc(this.doc)
    if (this.persistTimer !== null) clearTimeout(this.persistTimer)
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null
      void this.flushViewState()
    }, PERSIST_DEBOUNCE_MS)
  }

  async flushViewState(): Promise<void> {
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer)
      this.persistTimer = null
    }
    if (!this.dirtyView) return this.writeChain
    this.dirtyView = false
    const cameras: Record<string, Transform> = {}
    for (const [id, camera] of this.cameras) cameras[id] = camera.transform()
    this.writeChain = this.writeChain
      .then(() => this.writeViewState({ cameras, view: this.viewMode }))
      .catch(() => undefined)
    return this.writeChain
  }

  private refreshLayout(): void {
    if (!this.rootEl) return
    this.viewport = {
      w: this.rootEl.clientWidth || this.host?.clientWidth || this.viewport.w,
      h: this.rootEl.clientHeight || this.host?.clientHeight || this.viewport.h,
    }
    this.recomputeLayout()
    this.paint()
  }

  dispose(): Promise<void> {
    this.unmount()
    return this.flushViewState()
  }
}

export const name = 'ui'
export const inject = ['meta']
export { ScreenService } from './screen.js'
export {
  LINK_FORM_LABELS,
  LINK_FORM_ORDER,
  LINK_FORM_SIZES,
  linkFormOf,
} from './roles.js'

export async function apply(ctx: Context): Promise<void> {
  const screen = new ScreenService(ctx)
  const drag = new DragService(ctx)
  const service = new UiService(ctx, screen, drag)
  await service.loadViewState()
  // 工作区插入关系节点后，让输入框直接接过光标；插件不需要知道别处的 DOM。
  ctx.on('ui/label-edit', (event) => service.editLabel(event.id))
  ctx.effect(() => () => {
    service.dispose()
    screen.dispose()
  })
}

export default { name, inject, apply }
