import type { Drag, Node, RoleName, TabDrop } from '@skein/protocol'
import { ROLE } from './vocab.js'
import type { ProjectedNode } from './tree.js'

export interface ScreenLeafHandle {
  element: HTMLElement
  title?: string
  dirty?: boolean
  /** 有 childHost 时，ScreenRenderer 继续遍历 children 并 append 到这里。 */
  childHost?: HTMLElement
  dispose?(): void
}

export type ScreenLeafMount = (node: Node) => ScreenLeafHandle | null
export type ScreenNodeMount = (node: Node) => ScreenLeafHandle | null

export interface ScreenRendererOptions {
  active?: (containerId: string) => string | null
  onActivate?: (containerId: string, childId: string) => void
  onClose?: (childId: string) => void
  onDropTab?: (
    childId: string,
    point: { x: number; y: number },
    drop: TabDrop,
  ) => void
  drag?: Drag
}

interface Rendered {
  node: Node
  role: RoleName
  element: HTMLElement
  childHost: HTMLElement
  leaf: ScreenLeafHandle | null
  opaque: boolean
  dispose: (() => void) | null
  children: Map<string, Rendered>
}

const CLASS: Partial<Record<RoleName, string>> = {
  [ROLE.screen]: 'skein-screen-tree',
  [ROLE.toolbar]: 'skein-topbar',
  [ROLE.statusbar]: 'skein-statusbar',
  [ROLE.status]: 'skein-status-item',
  [ROLE.panel]: 'skein-screen-panel',
  [ROLE.split]: 'skein-split',
  [ROLE.stack]: 'skein-pane',
  [ROLE.view]: 'skein-screen-view',
}

/**
 * screen 树的增量 renderer。
 *
 * 按 node id 复用 element：doc apply 只更新 placement / 子节点差异，
 * 不重建整棵 DOM；叶子视图由 mountLeaf 提供 element，生命周期跟着节点走。
 */
const STYLE_ID = 'skein-screen-renderer-style'
const CSS = `
.skein-screen-tree { position: absolute; inset: 0; pointer-events: none; }
.skein-screen-tree > * { pointer-events: auto; }
.skein-screen-panel { position: absolute; pointer-events: auto; }
/* 手机：面板不超出视口；100dvh 会跟着软键盘 / 地址栏变，旧 WebView 退回 vh。 */
@media (max-width: 760px) {
  .skein-screen-panel {
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 72px);
    max-height: calc(100dvh - 72px);
  }
}
.skein-topbar { position: absolute; top: 14px; right: 14px; z-index: 80; display: flex;
  align-items: center; gap: 2px; max-width: calc(100vw - 28px); padding: 3px;
  overflow-x: auto; scrollbar-width: none; border-radius: var(--skein-radius-m);
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  box-shadow: var(--skein-shadow-2); pointer-events: auto; }
.skein-topbar::-webkit-scrollbar { display: none; }
.skein-topbar button { height: 30px; display: inline-flex; align-items: center; gap: 6px;
  padding: 0 9px; color: var(--skein-text-muted); background: transparent; border: 0;
  border-radius: var(--skein-radius-s); font: 12px/1 var(--skein-font-ui); cursor: pointer;
  touch-action: none; user-select: none; -webkit-user-select: none;
  transition: color .12s ease, background .12s ease; }
.skein-topbar button:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-topbar button:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: -2px; }
.skein-topbar .topbar-icon { font-size: 14px; line-height: 1; opacity: .9; }
.skein-topbar .topbar-label { line-height: 1; }
.skein-statusbar { position: absolute; left: 0; right: 0; bottom: 0; z-index: 70;
  display: flex; align-items: center; gap: 2px; min-height: 28px; padding: 0 10px;
  overflow-x: auto; scrollbar-width: none; color: var(--skein-text-muted);
  background: var(--skein-bg-secondary); border-top: 1px solid var(--skein-border);
  font: 11px/1.3 var(--skein-font-ui); pointer-events: auto; }
.skein-statusbar::-webkit-scrollbar { display: none; }
.skein-status-item { display: inline-flex; align-items: center; min-width: 0; flex: none; }
.skein-screen-split { display: flex; min-width: 0; min-height: 0; flex: 1; }
.skein-screen-split > .skein-pane { flex: 1 1 0; min-width: 0; min-height: 0; }
.skein-screen-split > .skein-pane + .skein-pane { border-left: 1px solid var(--skein-border); }
.skein-screen-split[data-orientation="column"] { flex-direction: column; }
.skein-screen-split[data-orientation="column"] > .skein-pane + .skein-pane {
  border-left: 0; border-top: 1px solid var(--skein-border); }
.skein-pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; flex: 1; }
.skein-pane > .skein-desk-body { flex: 1; min-height: 0; position: relative; overflow: hidden; }
.skein-screen-view { position: relative; }
.skein-screen-view[hidden] { display: none; }
.skein-screen-mounted { box-sizing: border-box; }
.skein-tab-ghost { position: fixed; z-index: 2000; pointer-events: none; max-width: 220px;
  padding: 7px 11px; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m);
  box-shadow: var(--skein-shadow-2); font: 12px/1.3 var(--skein-font-ui);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.skein-dock-preview { position: absolute; z-index: 900; pointer-events: none;
  display: flex; align-items: center; justify-content: center; padding: 16px;
  color: var(--skein-accent); background: var(--skein-accent-soft);
  border: 2px dashed var(--skein-accent); border-radius: var(--skein-radius-m);
  font: 12px/1.4 var(--skein-font-ui); letter-spacing: .01em;
  transition: opacity .1s ease; }
.skein-dock-preview[data-edge="left"] { left: 0; top: 0; bottom: 0; width: min(340px, 36vw); border-left: 0; border-radius: 0; }
.skein-dock-preview[data-edge="right"] { right: 0; top: 0; bottom: 0; width: min(340px, 36vw); border-right: 0; border-radius: 0; }
.skein-dock-preview[data-edge="bottom"] { left: 0; right: 0; bottom: 0; height: min(280px, 34vh); border-bottom: 0; border-radius: 0; }
`;

function injectStyle(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.append(style)
}

export class ScreenRenderer {
  private root: Rendered | null = null
  private rootElement: HTMLElement | null = null
  private dockPreview: HTMLElement | null = null

  constructor(
    private readonly host: HTMLElement,
    private readonly mountLeaf: ScreenLeafMount,
    private readonly mountNode?: ScreenNodeMount,
    private readonly options: ScreenRendererOptions = {},
  ) {
    injectStyle()
    host.classList.add('skein-screen-layer')
  }

  apply(tree: ProjectedNode | null): void {
    if (!tree) {
      this.clear()
      return
    }
    const next = this.reconcile(tree, this.root ?? undefined)
    this.root = next
    if (this.rootElement !== next.element) {
      this.rootElement?.remove()
      this.rootElement = next.element
      this.host.append(next.element)
    }
  }

  dispose(): void {
    this.hideDockPreview()
    this.clear()
    this.host.classList.remove('skein-screen-layer')
  }

  private clear(): void {
    if (this.root) this.destroy(this.root)
    this.root = null
    this.rootElement = null
  }

  private reconcile(node: ProjectedNode, existing: Rendered | undefined): Rendered {
    const mounted =
      this.mountNode && node.role !== ROLE.screen
        ? this.mountNode(node.node)
        : null
    if (mounted) {
      if (existing && existing.element === mounted.element) {
        existing.node = node.node
        existing.role = node.role
        if (mounted.childHost) {
          existing.opaque = false
          existing.childHost = mounted.childHost
        }
        if (existing.opaque) return existing
        this.update(existing, node)
        this.reconcileChildren(existing, node)
        return existing
      }
      if (existing) this.destroy(existing)
      const created = this.createMounted(node, mounted)
      // 首次挂载的容器节点（desk / statusbar）也必须立刻渲染 children；
      // 之前只在后续 apply 时才补，导致启动时已经存在的子节点要等下一次变更。
      if (!created.opaque) {
        this.update(created, node)
        this.reconcileChildren(created, node)
      }
      return created
    }
    if (existing?.opaque) {
      this.destroy(existing)
      existing = undefined
    }
    const rendered: Rendered =
      existing && existing.role === node.role && existing.node.type === node.type
        ? existing
        : this.create(node)
    rendered.node = node.node
    rendered.role = node.role
    this.update(rendered, node)
    this.reconcileChildren(rendered, node)
    return rendered
  }

  private createMounted(node: ProjectedNode, mounted: ScreenLeafHandle): Rendered {
    mounted.element.dataset.nodeId = node.id
    mounted.element.dataset.role = node.role
    mounted.element.classList.add("skein-screen-mounted")
    let childHost = mounted.childHost ?? mounted.element
    if (node.role === ROLE.panel) childHost = this.preparePanel(mounted.element)
    return {
      node: node.node,
      role: node.role,
      element: mounted.element,
      childHost,
      leaf: mounted,
      opaque: mounted.childHost === undefined && node.role !== ROLE.panel,
      dispose: mounted.dispose ?? null,
      children: new Map(),
    }
  }

  private preparePanel(element: HTMLElement): HTMLElement {
    const existing = element.querySelector<HTMLElement>("[data-screen-body]")
    if (existing) return existing
    const head = document.createElement("header")
    head.className = "skein-desk-head"
    const tabs = document.createElement("div")
    tabs.className = "skein-desk-tabs"
    tabs.setAttribute("role", "tablist")
    tabs.setAttribute("aria-label", "打开的笔记")
    tabs.dataset.screenTabs = ""
    head.append(tabs)
    const body = document.createElement("div")
    body.className = "skein-desk-body"
    body.dataset.screenBody = ""
    const empty = document.createElement("div")
    empty.className = "skein-desk-empty"
    empty.textContent = "从画布双击笔记，或把卡片拖到这里"
    body.append(empty)
    const resize = element.querySelector(".skein-desk-resize")
    if (resize) element.insertBefore(head, resize)
    else element.append(head)
    if (resize) element.insertBefore(body, resize)
    else element.append(body)
    return body
  }

  private create(node: ProjectedNode): Rendered {
    const element = document.createElement(
      node.role === ROLE.panel ? 'section' : 'div',
    )
    element.className = CLASS[node.role] ?? 'skein-screen-node'
    element.dataset.nodeId = node.id
    element.dataset.role = node.role
    if (node.role === ROLE.stack) element.dataset.pane = node.id
    if (node.role === ROLE.toolbar) element.dataset.toolbar = node.id
    let leaf: ScreenLeafHandle | null = null
    let childHost = element
    if (node.role === ROLE.stack) {
      const head = document.createElement('header')
      head.className = 'skein-desk-head'
      const tabs = document.createElement('div')
      tabs.className = 'skein-desk-tabs'
      tabs.setAttribute('role', 'tablist')
      tabs.dataset.screenTabs = ''
      head.append(tabs)
      const body = document.createElement('div')
      body.className = 'skein-desk-body'
      body.dataset.screenBody = ''
      const empty = document.createElement('div')
      empty.className = 'skein-desk-empty'
      empty.textContent = '把 tab 拖到这里，或从搜索打开笔记'
      body.append(empty)
      element.append(head, body)
      childHost = body
    }
    if (node.role === ROLE.view) {
      leaf = this.mountLeaf(node.node)
      if (leaf) element.append(leaf.element)
      else element.classList.add('skein-missing')
      childHost = element
    }
    return {
      node: node.node,
      role: node.role,
      element,
      childHost,
      leaf,
      opaque: false,
      dispose: leaf?.dispose ?? null,
      children: new Map(),
    }
  }

  private update(rendered: Rendered, node: ProjectedNode): void {
    if (rendered.opaque) return
    if ((node.role === ROLE.panel || node.role === ROLE.statusbar) && !rendered.leaf) {
      const placement = node.node.placement
      if (placement) {
        rendered.element.style.left = `${placement.x}px`
        rendered.element.style.top = `${placement.y}px`
        rendered.element.style.width = `${placement.w}px`
        rendered.element.style.height = `${placement.h}px`
        rendered.element.style.zIndex = String((node.node as { z?: number }).z ?? 1)
      }
    }
    if (node.role === ROLE.split) {
      const state = (node.node.state?.split ?? {}) as {
        orientation?: 'row' | 'column'
        ratio?: number
      }
      rendered.element.dataset.orientation = state.orientation ?? 'row'
      rendered.element.style.flexDirection =
        state.orientation === 'column' ? 'column' : 'row'
    }
  }

  private reconcileChildren(rendered: Rendered, node: ProjectedNode): void {
    if (rendered.opaque || node.role === ROLE.view) {
      rendered.children.clear()
      return
    }
    const alive = new Set<string>()
    for (const child of node.children) {
      alive.add(child.id)
      const next = this.reconcile(child, rendered.children.get(child.id))
      rendered.children.set(child.id, next)
      rendered.childHost.append(next.element)
    }
    for (const [id, child] of rendered.children) {
      if (alive.has(id)) continue
      this.destroy(child)
      rendered.children.delete(id)
    }
    if (node.role === ROLE.stack || node.role === ROLE.panel) {
      this.renderTabs(rendered, node)
    }
  }

  private dockEdgeAt(x: number, y: number): 'left' | 'right' | 'bottom' | null {
    const rect = this.host.getBoundingClientRect()
    const threshold = Math.min(56, Math.max(28, Math.min(rect.width, rect.height) * 0.08))
    if (x - rect.left <= threshold) return 'left'
    if (rect.right - x <= threshold) return 'right'
    if (rect.bottom - y <= threshold) return 'bottom'
    return null
  }

  private showDockPreview(edge: 'left' | 'right' | 'bottom'): void {
    if (!this.dockPreview) {
      this.dockPreview = document.createElement('div')
      this.dockPreview.className = 'skein-dock-preview'
      this.host.append(this.dockPreview)
    }
    this.dockPreview.dataset.edge = edge
    this.dockPreview.textContent =
      edge === 'left' ? '停靠到左侧' : edge === 'right' ? '停靠到右侧' : '停靠到底部'
  }

  private hideDockPreview(): void {
    this.dockPreview?.remove()
    this.dockPreview = null
  }

  private renderTabs(rendered: Rendered, node: ProjectedNode): void {
    const head = rendered.element.querySelector<HTMLElement>(
      ':scope > .skein-desk-head',
    )
    const tabs = head?.querySelector<HTMLElement>('[data-screen-tabs]')
    if (!tabs || !head) return
    tabs.replaceChildren()
    const active = this.options.active?.(node.id) ?? null
    const views = node.children.filter((child) => child.role === ROLE.view)
    for (const child of views) {
      const renderedChild = rendered.children.get(child.id)
      const title =
        renderedChild?.leaf?.title ??
        (typeof child.node.label === 'string' ? child.node.label : child.type)
      const selected = active ? child.id === active : child.id === views[0]?.id
      if (renderedChild) renderedChild.element.hidden = !selected
      const tab = document.createElement('div')
      tab.className = `skein-desk-tab${selected ? ' is-active' : ''}`
      tab.dataset.editorId = child.id
      tab.setAttribute('role', 'tab')
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
      const label = document.createElement('span')
      label.className = 'skein-desk-tab-title'
      label.textContent = title
      tab.append(label)
      if (renderedChild?.leaf?.dirty) {
        const dot = document.createElement('span')
        dot.className = 'skein-desk-tab-dot'
        dot.title = '未保存'
        tab.append(dot)
      }
      if (this.options.onClose) {
        const close = document.createElement('span')
        close.className = 'skein-desk-tab-close'
        close.title = '关闭视图'
        close.setAttribute('aria-hidden', 'true')
        close.textContent = '✕'
        close.addEventListener('pointerdown', (event) => event.stopPropagation())
        close.addEventListener('click', (event) => {
          event.stopPropagation()
          this.options.onClose?.(child.id)
        })
        tab.append(close)
      }
      if (this.options.onDropTab && this.options.drag) {
        tab.addEventListener('pointerdown', (event) => {
          const drag = this.options.drag
          if (!drag || event.button !== 0) return
          let ghost: HTMLElement | null = null
          const started = drag.begin(
            { kind: 'tab', id: child.id, from: node.id },
            event,
            {
              onMove: (state) => {
                if (!ghost) {
                  ghost = document.createElement('div')
                  ghost.className = 'skein-tab-ghost'
                  ghost.textContent = title
                  document.body.append(ghost)
                }
                ghost.style.left = `${state.event.clientX + 12}px`
                ghost.style.top = `${state.event.clientY + 12}px`
                const edge = this.dockEdgeAt(state.event.clientX, state.event.clientY)
                if (edge) this.showDockPreview(edge)
                else this.hideDockPreview()
              },
              onEnd: (state) => {
                ghost?.remove()
                ghost = null
                this.hideDockPreview()
                if (!state.moved) return
                const point = { x: state.event.clientX, y: state.event.clientY }
                const dockEdge = this.dockEdgeAt(point.x, point.y)
                const target = document
                  .elementFromPoint?.(point.x, point.y)
                  ?.closest<HTMLElement>('[data-pane], [data-desk]')
                let mode: TabDrop['mode'] = target ? 'move' : 'float'
                let containerId = target?.dataset.pane ?? target?.dataset.desk
                let index: number | undefined
                if (dockEdge) {
                  mode = `dock-${dockEdge}` as TabDrop['mode']
                  containerId = undefined
                } else if (target) {
                  const rect = target.getBoundingClientRect()
                  const x = point.x - rect.left
                  const y = point.y - rect.top
                  const edge = Math.min(30, Math.min(rect.width, rect.height) * 0.25)
                  if (x < edge) mode = 'split-left'
                  else if (x > rect.width - edge) mode = 'split-right'
                  else if (y < edge) mode = 'split-up'
                  else if (y > rect.height - edge) mode = 'split-down'
                  if (mode === 'move') {
                    const tabs = [
                      ...target.querySelectorAll<HTMLElement>('.skein-desk-tab'),
                    ].filter((candidate) => candidate.dataset.editorId !== child.id)
                    index = tabs.filter((candidate) => {
                      const tabRect = candidate.getBoundingClientRect()
                      return point.x > tabRect.left + tabRect.width / 2
                    }).length
                  }
                }
                if ((state.event.altKey || state.event.metaKey) && !dockEdge) mode = 'duplicate'
                this.options.onDropTab?.(child.id, point, {
                  mode,
                  ...(containerId ? { containerId } : {}),
                  ...(index === undefined ? {} : { index }),
                })
              },
              onCancel: () => {
                ghost?.remove()
                ghost = null
                this.hideDockPreview()
              },
            },
          )
          if (started) event.preventDefault()
        })
      }
      tab.addEventListener('click', () => {
        this.options.onActivate?.(node.id, child.id)
      })
      tab.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          this.options.onActivate?.(node.id, child.id)
        } else if ((event.key === 'Delete' || event.key === 'Backspace') && this.options.onClose) {
          event.preventDefault()
          this.options.onClose(child.id)
        }
      })
      tabs.append(tab)
    }
    if (head) {
      head.hidden =
        views.length === 0 &&
        node.children.some((child) => child.role === ROLE.split)
    }
    const empty = rendered.childHost.querySelector<HTMLElement>(".skein-desk-empty")
    if (empty) empty.hidden = node.children.length > 0
    rendered.element.classList.toggle('is-empty', views.length === 0)
  }

  private destroy(rendered: Rendered): void {
    for (const child of rendered.children.values()) this.destroy(child)
    rendered.children.clear()
    rendered.dispose?.()
    rendered.element.remove()
  }
}
