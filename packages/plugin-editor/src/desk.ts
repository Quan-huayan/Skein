import type { Pointer, PointerState } from '@skein/protocol'

export type EditorDockEdge = 'left' | 'right' | 'bottom'

export interface EditorDeskRect {
  x: number
  y: number
  w: number
  h: number
}

export interface EditorDeskPaneData extends Record<string, unknown> {
  id: string
  views: string[]
  active: string | null
}

export interface EditorDeskData extends Record<string, unknown> {
  kind: 'desk'
  name?: string
  panes: EditorDeskPaneData[]
  rect: EditorDeskRect
  dock?: { edge: EditorDockEdge; size: number }
}

export interface EditorViewData extends Record<string, unknown> {
  kind: 'view'
  note: string
}

export interface DeskSurfaceOptions {
  host: HTMLElement
  pointer: Pointer
  deskId: string
  data: EditorDeskData
  onFocus(deskId: string): void
  onFocusPane(deskId: string, paneId: string): void
  onChange(deskId: string, patch: { rect?: EditorDeskRect; dock?: EditorDeskData['dock'] }): void
  onDock(deskId: string, edge: EditorDockEdge): void
  onUndock(deskId: string): void
}

const MIN_W = 280
const MIN_H = 220
const MIN_DOCK = 220

interface DragState {
  kind: 'move' | 'resize' | 'dock-resize'
  rect: EditorDeskRect
  dockSize: number
  edge?: EditorDockEdge
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value))

/** 一个 desk 内的 tab pane。tab bar 与 editor 视图都由 service 往里挂。 */
class PaneSurface {
  readonly element: HTMLElement
  readonly tabBar: HTMLElement
  readonly body: HTMLElement
  private readonly empty: HTMLElement
  private data: EditorDeskPaneData

  constructor(data: EditorDeskPaneData) {
    this.data = data
    const element = document.createElement('div')
    element.className = 'skein-desk-pane'
    element.dataset.paneId = data.id
    const tabBar = document.createElement('div')
    tabBar.className = 'skein-editor-tabs skein-desk-tabbar'
    tabBar.setAttribute('role', 'tablist')
    tabBar.setAttribute('aria-label', '编辑窗格')
    const body = document.createElement('div')
    body.className = 'skein-editor-views skein-desk-body'
    const empty = document.createElement('div')
    empty.className = 'skein-desk-empty'
    empty.textContent = '把 tab 拖进来，或按 Ctrl/⌘K 打开笔记'
    element.append(tabBar, body, empty)
    this.element = element
    this.tabBar = tabBar
    this.body = body
    this.empty = empty
    this.setData(data)
  }

  setData(data: EditorDeskPaneData): void {
    this.data = data
    this.empty.hidden = data.views.length !== 0
    this.element.classList.toggle('is-empty', data.views.length === 0)
  }

  addTab(tab: HTMLElement): void {
    this.tabBar.append(tab)
  }

  removeTab(tab: HTMLElement): void {
    tab.remove()
  }

  addView(view: HTMLElement): void {
    this.body.append(view)
  }

  removeView(view: HTMLElement): void {
    view.remove()
  }

  get views(): string[] {
    return this.data.views
  }

  dispose(): void {
    this.element.remove()
  }
}

/**
 * 一个  desk 的面板壳：负责拖 / 缩放 / 停靠，以及多个 tab pane 的容器。
 *
 * 数据在 desk 节点里，DOM 只负责交互和临时视觉。tab 与 editor 视图仍由
 * EditorService 管理，因此跨 pane / 跨 desk 移动 tab 不销毁 view。
 */
export class DeskSurface {
  readonly element: HTMLElement
  private readonly panesRoot: HTMLElement
  private readonly panes = new Map<string, PaneSurface>()
  private readonly resizeHandle: HTMLElement
  private readonly dockResizeHandle: HTMLElement
  private readonly undockButton: HTMLButtonElement
  private data: EditorDeskData
  private drag: DragState | null = null
  private dockPreview: HTMLElement | null = null
  private disposed = false
  private hosted = false

  constructor(private readonly options: DeskSurfaceOptions) {
    this.data = options.data
    const element = document.createElement('section')
    element.className = 'skein-editor-panel skein-desk'
    element.dataset.deskId = options.deskId
    element.tabIndex = -1
    const panesRoot = document.createElement('div')
    panesRoot.className = 'skein-desk-panes'
    const undock = document.createElement('button')
    undock.type = 'button'
    undock.className = 'skein-desk-undock'
    undock.textContent = '↗'
    undock.title = '收回为浮窗'
    undock.setAttribute('aria-label', '收回为浮窗')
    undock.hidden = true
    undock.addEventListener('click', () => this.options.onUndock(options.deskId))
    const resize = document.createElement('div')
    resize.className = 'skein-desk-resize'
    resize.title = '拖动调整面板大小'
    const dockResize = document.createElement('div')
    dockResize.className = 'skein-desk-dock-resize'
    dockResize.title = '拖动调整停靠宽度 / 高度'
    dockResize.hidden = true
    element.append(panesRoot, undock, resize, dockResize)
    this.element = element
    this.panesRoot = panesRoot
    this.resizeHandle = resize
    this.dockResizeHandle = dockResize
    this.undockButton = undock
    this.options.host.append(element)
    element.addEventListener(
      'pointerdown',
      (event) => {
        const target = event.target as HTMLElement | null
        const pane = target?.closest<HTMLElement>('.skein-desk-pane')
        if (pane?.dataset.paneId) this.options.onFocusPane(options.deskId, pane.dataset.paneId)
        else this.options.onFocus(options.deskId)
      },
      true,
    )
    element.addEventListener('keydown', () => this.options.onFocus(options.deskId), true)
    element.addEventListener('pointerdown', (event) => this.beginDeskDrag(event))
    resize.addEventListener('pointerdown', (event) => this.beginResize(event))
    dockResize.addEventListener('pointerdown', (event) => this.beginDockResize(event))
    this.syncPanes()
    this.applyLayout()
  }

  get dataValue(): EditorDeskData {
    return this.data
  }

  /** 舞台接管后，DeskSurface 只负责内容；几何与拖拽由舞台 wrapper 负责。 */
  setHosted(hosted: boolean): void {
    if (this.hosted === hosted) return
    this.hosted = hosted
    this.element.classList.toggle('is-embedded', hosted)
    if (hosted) this.cancelDrag()
    this.applyLayout()
  }

  get isHosted(): boolean {
    return this.hosted
  }

  get paneIds(): string[] {
    return [...this.panes.keys()]
  }

  pane(paneId: string): PaneSurface | undefined {
    return this.panes.get(paneId)
  }

  setData(data: EditorDeskData): void {
    this.data = data
    this.syncPanes()
    this.applyLayout()
  }

  private syncPanes(): void {
    const desired = new Set(this.data.panes.map((pane) => pane.id))
    for (const [id, pane] of this.panes) {
      if (desired.has(id)) continue
      pane.dispose()
      this.panes.delete(id)
    }
    for (const paneData of this.data.panes) {
      let pane = this.panes.get(paneData.id)
      if (!pane) {
        pane = new PaneSurface(paneData)
        this.panes.set(paneData.id, pane)
        this.panesRoot.append(pane.element)
      } else {
        pane.setData(paneData)
      }
    }
    // 顺序以数据为准；但不要每次都移动现有 pane，否则 pointerdown 期间
    // detach / reattach 会让随后的 click 丢失。
    const desiredElements = this.data.panes.map((paneData) => this.panes.get(paneData.id)?.element)
    const currentElements = [...this.panesRoot.children]
    const sameOrder =
      currentElements.length === desiredElements.length &&
      currentElements.every((element, index) => element === desiredElements[index])
    if (!sameOrder) {
      for (const element of desiredElements) {
        if (element) this.panesRoot.append(element)
      }
    }
  }

  private applyLayout(): void {
    const { element } = this
    if (this.hosted) {
      delete element.dataset.dock
      element.style.left = ''
      element.style.top = ''
      element.style.right = ''
      element.style.bottom = ''
      element.style.width = ''
      element.style.height = ''
      this.undockButton.hidden = true
      this.dockResizeHandle.hidden = true
      this.resizeHandle.hidden = true
      return
    }
    const dock = this.data.dock
    if (dock) {
      const edge = dock.edge
      element.dataset.dock = edge
      element.style.left = edge === 'right' ? 'auto' : '0px'
      element.style.right = edge === 'right' ? '0px' : 'auto'
      element.style.top = edge === 'bottom' ? 'auto' : '60px'
      element.style.bottom = edge === 'bottom' ? '0px' : edge === 'left' || edge === 'right' ? '0px' : 'auto'
      element.style.width = edge === 'bottom' ? 'auto' : `${dock.size}px`
      element.style.height = edge === 'bottom' ? `${dock.size}px` : 'auto'
      this.undockButton.hidden = false
      this.dockResizeHandle.hidden = false
      this.resizeHandle.hidden = true
    } else {
      delete element.dataset.dock
      element.style.left = `${this.data.rect.x}px`
      element.style.top = `${this.data.rect.y}px`
      element.style.right = 'auto'
      element.style.bottom = 'auto'
      element.style.width = `${this.data.rect.w}px`
      element.style.height = `${this.data.rect.h}px`
      this.undockButton.hidden = true
      this.dockResizeHandle.hidden = true
      this.resizeHandle.hidden = false
    }
  }

  focus(): void {
    this.element.focus()
  }

  private hostRect(): DOMRect {
    return this.options.host.getBoundingClientRect()
  }

  private viewport(): { w: number; h: number } {
    const rect = this.hostRect()
    return {
      w: rect.width || this.options.host.clientWidth || 1440,
      h: rect.height || this.options.host.clientHeight || 900,
    }
  }

  private beginDeskDrag(event: PointerEvent): void {
    if (this.hosted || event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (!target?.closest('.skein-desk-tabbar')) return
    if (target.closest('.skein-editor-tab, button, input, .skein-desk-resize, .skein-desk-dock-resize')) return
    if (this.data.dock) return
    event.preventDefault()
    const rect = this.data.rect
    this.startDrag(event, { kind: 'move', rect: { ...rect }, dockSize: 0 }, {
      onMove: (pointer) => {
        const drag = this.drag
        if (!drag) return
        const host = this.hostRect()
        const { w, h } = this.viewport()
        const x = clamp(drag.rect.x + pointer.dx, 0, Math.max(0, w - 80))
        const y = clamp(drag.rect.y + pointer.dy, 0, Math.max(0, h - 80))
        this.element.style.left = `${x}px`
        this.element.style.top = `${y}px`
        this.element.style.right = 'auto'
        this.element.style.bottom = 'auto'
        const edge = this.edgeAt(pointer.clientX - host.left, pointer.clientY - host.top)
        this.showDockPreview(edge)
      },
      onEnd: (pointer) => {
        const drag = this.drag
        this.endDrag()
        this.hideDockPreview()
        if (!drag || !pointer.moved) return
        const host = this.hostRect()
        const edge = this.edgeAt(pointer.clientX - host.left, pointer.clientY - host.top)
        if (edge) {
          this.options.onDock(this.options.deskId, edge)
          return
        }
        const position = this.element.getBoundingClientRect()
        this.options.onChange(this.options.deskId, {
          rect: {
            ...drag.rect,
            x: Math.round(position.left - host.left),
            y: Math.round(position.top - host.top),
          },
        })
      },
      onCancel: () => {
        this.endDrag()
        this.hideDockPreview()
      },
    })
  }

  private beginResize(event: PointerEvent): void {
    if (this.hosted || event.button !== 0 || this.data.dock) return
    event.preventDefault()
    event.stopPropagation()
    this.startDrag(event, { kind: 'resize', rect: { ...this.data.rect }, dockSize: 0 }, {
      indicator: null,
      onMove: (pointer) => {
        const drag = this.drag
        if (!drag) return
        const { w, h } = this.viewport()
        const width = clamp(drag.rect.w + pointer.dx, MIN_W, Math.max(MIN_W, w))
        const height = clamp(drag.rect.h + pointer.dy, MIN_H, Math.max(MIN_H, h))
        this.element.style.width = `${width}px`
        this.element.style.height = `${height}px`
      },
      onEnd: (pointer) => {
        const drag = this.drag
        this.endDrag()
        if (!drag || !pointer.moved) return
        const rect = this.element.getBoundingClientRect()
        const host = this.hostRect()
        this.options.onChange(this.options.deskId, {
          rect: {
            ...drag.rect,
            x: Math.round(rect.left - host.left),
            y: Math.round(rect.top - host.top),
            w: Math.round(rect.width),
            h: Math.round(rect.height),
          },
        })
      },
      onCancel: () => this.endDrag(),
    })
  }

  private beginDockResize(event: PointerEvent): void {
    const dock = this.data.dock
    if (this.hosted || event.button !== 0 || !dock) return
    event.preventDefault()
    event.stopPropagation()
    this.startDrag(event, {
      kind: 'dock-resize',
      rect: { ...this.data.rect },
      dockSize: dock.size,
      edge: dock.edge,
    }, {
      indicator: null,
      onMove: (pointer) => {
        const drag = this.drag
        if (!drag) return
        const { w, h } = this.viewport()
        const size =
          drag.edge === 'left'
            ? drag.dockSize + pointer.dx
            : drag.edge === 'right'
              ? drag.dockSize - pointer.dx
              : drag.dockSize - pointer.dy
        const max = drag.edge === 'bottom' ? Math.max(MIN_DOCK, h - 200) : Math.max(MIN_DOCK, w - 200)
        const next = clamp(size, MIN_DOCK, max)
        if (drag.edge === 'bottom') this.element.style.height = `${next}px`
        else this.element.style.width = `${next}px`
        drag.dockSize = next
      },
      onEnd: (pointer) => {
        const drag = this.drag
        this.endDrag()
        if (!drag || !pointer.moved) return
        const edge = drag.edge
        if (!edge) return
        this.options.onChange(this.options.deskId, {
          dock: { edge, size: Math.round(drag.dockSize) },
        })
      },
      onCancel: () => this.endDrag(),
    })
  }

  private startDrag(
    event: PointerEvent,
    state: DragState,
    handlers: {
      onMove(pointer: PointerState, drag: DragState): void
      onEnd(pointer: PointerState, drag: DragState): void
      onCancel(pointer: PointerState, drag: DragState): void
      threshold?: number
      indicator?: Element | null
    },
  ): void {
    this.cancelDrag()
    this.drag = state
    this.element.classList.add('is-dragging')
    const started = this.options.pointer.begin(event, {
      onMove: (pointer) => {
        if (this.drag !== state) return
        handlers.onMove(pointer, state)
      },
      onEnd: (pointer) => {
        if (this.drag !== state) return
        handlers.onEnd(pointer, state)
      },
      onCancel: (pointer) => {
        if (this.drag !== state) return
        handlers.onCancel(pointer, state)
      },
    }, {
      threshold: handlers.threshold ?? 3,
      indicator: handlers.indicator === undefined ? this.element : handlers.indicator,
    })
    if (!started) {
      this.drag = null
      this.element.classList.remove('is-dragging')
    }
  }

  private endDrag(): void {
    this.drag = null
    this.element.classList.remove('is-dragging')
  }

  private cancelDrag(): void {
    if (this.drag && this.options.pointer.active) this.options.pointer.cancel()
    this.drag = null
    this.element.classList.remove('is-dragging')
    this.hideDockPreview()
  }

  private edgeAt(x: number, y: number): EditorDockEdge | null {
    const { w, h } = this.viewport()
    const threshold = Math.min(56, Math.max(28, Math.min(w, h) * 0.08))
    if (x <= threshold) return 'left'
    if (w - x <= threshold) return 'right'
    if (h - y <= threshold) return 'bottom'
    return null
  }

  private showDockPreview(edge: EditorDockEdge | null): void {
    if (!edge) {
      this.hideDockPreview()
      return
    }
    if (!this.dockPreview) {
      this.dockPreview = document.createElement('div')
      this.dockPreview.className = 'skein-dock-preview'
      this.options.host.append(this.dockPreview)
    }
    this.dockPreview.dataset.edge = edge
    this.dockPreview.textContent =
      edge === 'left' ? '停靠到左侧' : edge === 'right' ? '停靠到右侧' : '停靠到底部'
  }

  private hideDockPreview(): void {
    this.dockPreview?.remove()
    this.dockPreview = null
  }

  setPaneActive(paneId: string, active: boolean): void {
    const pane = this.panes.get(paneId)
    pane?.element.classList.toggle('is-active-pane', active)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.cancelDrag()
    for (const pane of this.panes.values()) pane.dispose()
    this.panes.clear()
    this.element.remove()
  }
}
