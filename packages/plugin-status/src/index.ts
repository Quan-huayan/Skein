import { Service, type Context } from 'cordis'
import type { NodeData, NodeId, NodeRecord } from '@skein/protocol'
import type { NodeProtocolRole } from '@skein/plugin-protocols'

/** 一个状态项的可渲染内容；贡献者可以在内部更新，不必重建节点。 */
export interface StatusItemHandle {
  element: HTMLElement
  update?(): void
  dispose?(): void
}

/**
 * 插件贡献给状态栏的一项。贡献是“状态项的渲染器”，节点仍在 workspace doc 里：
 * 状态项节点由 status 插件按贡献生成/移除，用户看到的是可持久化的 screen 数据。
 */
export interface StatusContribution {
  /** 稳定 id；会用于 status 节点 id。 */
  id: string
  label?: string
  description?: string
  order?: number
  render(): StatusItemHandle
}

export interface StatusService {
  register(contribution: StatusContribution): () => void
  contributions(): StatusContribution[]
  /** 重新同步节点。force=true 会在用户删掉状态栏后重新创建。 */
  ensure(force?: boolean): Promise<void>
  /** 移除整个 statusbar 子树；之后需要 ensure(true) 或设置里的按钮恢复。 */
  remove(): Promise<void>
  /** 让所有已挂载的状态项刷新一次。 */
  refresh(): void
  /**  状态栏用：设置显隐；旧 status 插件由 settings 驱动，可不实现。 */
  setVisible?(visible: boolean, notify?: boolean): void
}

declare module 'cordis' {
  interface Context {
    status: StatusService
  }
}


const STYLE_ID = 'skein-status-style'
const CSS = `
.skein-statusbar { position: relative; display: flex; align-items: center; box-sizing: border-box;
  width: 100%; height: 100%; min-height: 30px; padding: 0 10px; color: var(--skein-text-muted);
  background: color-mix(in srgb, var(--skein-bg-secondary) 92%, transparent);
  border-top: 1px solid var(--skein-border); font: 11px/1 var(--skein-font-ui); pointer-events: auto;
  backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
.skein-statusbar[hidden] { display: none !important; }
.skein-statusbar-items { display: flex; align-items: center; gap: 2px; min-width: 0; flex: 1 1 auto; overflow: hidden; }
.skein-statusbar .skein-status-chip { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px;
  color: var(--skein-text-muted); background: transparent; border: 0; border-radius: var(--skein-radius-s);
  font: 11px/1 var(--skein-font-ui); white-space: nowrap; }
.skein-statusbar button.skein-status-chip { cursor: pointer; }
.skein-statusbar button.skein-status-chip:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-statusbar button.skein-status-chip:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: -2px; }
.skein-status-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--skein-accent); flex: none; }
.skein-status-warning { color: var(--skein-warning); }
@media (max-width: 560px) {
  .skein-statusbar { min-height: 28px; padding: 0 4px; }
  .skein-statusbar .skein-status-chip { padding: 0 6px; }
}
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

const CONTRIBUTION_ID = /^[a-z0-9][a-z0-9._-]*$/i
const STATUS_OWNER = 'status'
const STATUS_BAR_ID = 'statusbar-main'

interface StatusbarData extends Record<string, unknown> {
  kind: 'statusbar'
  visible: boolean
  items?: NodeId[]
}

interface StatusItemData extends Record<string, unknown> {
  kind: 'status-item'
  contributionId: string
  label: string
  description?: string
  order: number
}

const statusbarData = (record: NodeRecord | null | undefined): StatusbarData | null => {
  if (!record || record.owner !== STATUS_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as { kind?: unknown; visible?: unknown; items?: unknown }
  if (data.kind !== 'statusbar') return null
  return {
    kind: 'statusbar',
    visible: data.visible !== false,
    ...(Array.isArray(data.items)
      ? { items: data.items.filter((id): id is string => typeof id === 'string' && id.length > 0) }
      : {}),
  }
}

const statusItemData = (record: NodeRecord | null | undefined): StatusItemData | null => {
  if (!record || record.owner !== STATUS_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  if (data.kind !== 'status-item') return null
  if (typeof data.contributionId !== 'string' || typeof data.label !== 'string' || typeof data.order !== 'number') return null
  return {
    kind: 'status-item',
    contributionId: data.contributionId,
    label: data.label,
    ...(typeof data.description === 'string' ? { description: data.description } : {}),
    order: data.order,
  }
}

const statusItemId = (contributionId: string): NodeId => `status-${contributionId}`

interface Mounted {
  contributionId: string
  handle: StatusItemHandle
  element: HTMLElement
}

interface StageVisibility {
  setSurfaceHidden(nodeId: NodeId, hidden: boolean): void
}

class StatusServiceImpl extends Service implements StatusService {
  private readonly contributionsById = new Map<string, StatusContribution>()
  private readonly registrationOrder: string[] = []
  private readonly mounted = new Map<string, Mounted>()
  private bar: { element: HTMLElement; items: HTMLElement } | null = null
  private host: HTMLElement | null = null
  private stage: StageVisibility | null = null
  private node: NodeRecord | null = null
  private visible = true
  private disposed = false

  constructor(ctx: Context) {
    super(ctx, 'status')
    this.node = this.ensureNode()
  }

  private ensureNode(): NodeRecord {
    const existing = this.ctx.nodes.list(STATUS_OWNER).find((record) => statusbarData(record) !== null)
    if (existing) {
      this.visible = statusbarData(existing)?.visible !== false
      this.node = existing
      return existing
    }
    const id = this.ctx.nodes.get(STATUS_BAR_ID) ? undefined : STATUS_BAR_ID
    const record = this.ctx.nodes.spawn(
      STATUS_OWNER,
      { kind: 'statusbar', visible: this.visible } as NodeData,
      id ? { id } : {},
    )
    this.node = record
    this.visible = statusbarData(record)?.visible !== false
    return record
  }

  init(): void {
    this.node = this.ensureNode()
    this.render()
    this.applyVisibility()
  }

  register(contribution: StatusContribution): () => void {
    if (!CONTRIBUTION_ID.test(contribution.id)) throw new Error(`状态项 id 非法：${contribution.id}`)
    if (this.contributionsById.has(contribution.id)) throw new Error(`状态项重复注册：${contribution.id}`)
    this.contributionsById.set(contribution.id, contribution)
    this.registrationOrder.push(contribution.id)
    this.render()
    return () => {
      if (this.contributionsById.get(contribution.id) !== contribution) return
      this.contributionsById.delete(contribution.id)
      const index = this.registrationOrder.indexOf(contribution.id)
      if (index >= 0) this.registrationOrder.splice(index, 1)
      this.removeMounted(contribution.id)
      this.render()
    }
  }

  contributions(): StatusContribution[] {
    return [...this.contributionsById.values()].sort((a, b) => (a.order ?? 100) - (b.order ?? 100))
  }

  ensure(force = false): Promise<void> {
    if (force || !this.bar) {
      if (this.bar && force) {
        this.bar.element.remove()
        this.bar = null
      }
      this.node = this.ensureNode()
      this.mountBar()
    }
    this.render()
    this.applyVisibility()
    return Promise.resolve()
  }

  remove(): Promise<void> {
    this.disposeMounted()
    this.bar?.element.remove()
    this.bar = null
    this.host = null
    for (const node of [...this.ctx.nodes.list(STATUS_OWNER)]) {
      if (statusbarData(node) || statusItemData(node)) this.ctx.nodes.remove(node.id, STATUS_OWNER)
    }
    this.node = null
    return Promise.resolve()
  }

  refresh(): void {
    for (const mounted of this.mounted.values()) mounted.handle.update?.()
  }

  setVisible(visible: boolean, notify = false): void {
    const changed = this.visible !== visible
    this.visible = visible
    this.applyVisibility()
    if (notify && changed) this.ctx.screen.toast(visible ? '状态栏已显示' : '状态栏已隐藏')
    const node = this.node ? this.ctx.nodes.get(this.node.id) : null
    if (node && statusbarData(node)?.visible !== visible) {
      this.node = this.ctx.nodes.update(node.id, STATUS_OWNER, { kind: 'statusbar', visible } as NodeData)
    }
  }

  setStage(stage: StageVisibility | undefined): void {
    this.stage = stage ?? null
    this.applyVisibility()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.disposeMounted()
    this.bar?.element.remove()
    this.bar = null
    this.host = null
    this.contributionsById.clear()
    this.registrationOrder.length = 0
  }

  /** 舞台把一个状态栏表面容器交给插件；bar 归插件，几何 / 层级 / 生命周期归舞台。 */
  attachBar(host: HTMLElement): void {
    if (this.disposed) return
    if (this.host !== host) {
      this.bar?.element.remove()
      this.bar = null
      this.host = host
    }
    this.mountBar()
    this.render()
    this.applyVisibility()
  }

  detachBar(host: HTMLElement): void {
    if (this.host !== host) return
    this.bar?.element.remove()
    this.bar = null
    this.host = null
  }

  private applyVisibility(): void {
    if (this.bar) this.bar.element.hidden = !this.visible
    if (this.node) this.stage?.setSurfaceHidden(this.node.id, !this.visible)
  }

  private mountBar(): void {
    if (this.disposed || this.bar || !this.host || typeof document === 'undefined') return
    injectStyle()
    const bar = document.createElement('div')
    bar.className = 'skein-statusbar skein-statusbar'
    if (this.node) bar.dataset.statusbar = this.node.id
    bar.setAttribute('role', 'status')
    bar.setAttribute('aria-label', '状态栏')
    bar.hidden = !this.visible
    const items = document.createElement('div')
    items.className = 'skein-statusbar-items'
    bar.append(items)
    this.host.append(bar)
    this.bar = { element: bar, items }
    this.applyVisibility()
  }

  private syncItemNodes(contributions: StatusContribution[]): void {
    const wanted = new Set<NodeId>()
    for (const contribution of contributions) {
      const id = statusItemId(contribution.id)
      wanted.add(id)
      const data: StatusItemData = {
        kind: 'status-item',
        contributionId: contribution.id,
        label: contribution.label ?? '',
        ...(contribution.description ? { description: contribution.description } : {}),
        order: contribution.order ?? 100,
      }
      const existing = this.ctx.nodes.get(id)
      if (existing) {
        if (existing.owner === STATUS_OWNER) this.ctx.nodes.update(id, STATUS_OWNER, data as NodeData)
      } else {
        this.ctx.nodes.spawn(STATUS_OWNER, data as NodeData, { id })
      }
    }
    for (const node of this.ctx.nodes.list(STATUS_OWNER)) {
      if (statusItemData(node) && !wanted.has(node.id)) this.ctx.nodes.remove(node.id, STATUS_OWNER)
    }
    const bar = this.node ?? this.ensureNode()
    this.node = bar
    const ids = contributions.map((contribution) => statusItemId(contribution.id))
    const current = statusbarData(bar)?.items ?? []
    if (current.length !== ids.length || current.some((id, index) => id !== ids[index])) {
      this.ctx.nodes.update(bar.id, STATUS_OWNER, { kind: 'statusbar', visible: this.visible, items: ids } as NodeData)
    }
  }

  private render(): void {
    if (this.disposed) return
    const contributions = this.contributions()
    this.syncItemNodes(contributions)
    if (!this.bar) return
    if (this.node && this.bar.element.dataset.statusbar !== this.node.id) {
      this.bar.element.dataset.statusbar = this.node.id
    }
    for (const contribution of contributions) {
      if (this.mounted.has(contribution.id)) continue
      const handle = contribution.render()
      this.mounted.set(contribution.id, {
        contributionId: contribution.id,
        handle,
        element: handle.element,
      })
    }
    const live = new Set(contributions.map((contribution) => contribution.id))
    for (const id of [...this.mounted.keys()]) {
      if (!live.has(id)) this.removeMounted(id)
    }
    const desired = contributions.map((contribution) => this.mounted.get(contribution.id)?.element).filter((element): element is HTMLElement => element !== undefined)
    const current = [...this.bar.items.children]
    if (desired.length !== current.length || desired.some((element, index) => element !== current[index])) {
      this.bar.items.replaceChildren(...desired)
    }
    for (const mounted of this.mounted.values()) mounted.handle.update?.()
  }

  private removeMounted(id: string): void {
    const mounted = this.mounted.get(id)
    if (!mounted) return
    this.mounted.delete(id)
    mounted.handle.dispose?.()
    mounted.element.remove()
  }

  private disposeMounted(): void {
    for (const id of [...this.mounted.keys()]) this.removeMounted(id)
  }
}

const surfaceRole = (service: StatusServiceImpl): NodeProtocolRole => ({
  surface: {
    order: 30,
    placement: { kind: 'dock', edge: 'bottom', size: 30 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 160,
      minH: 28,
    },
    dragHandle: '.skein-statusbar',
    applies: (node) => statusbarData(node) !== null,
  },
  a11y: () => ({ label: '状态栏' }),
  mount: (_node, context) => {
    service.attachBar(context.element)
    return {
      destroy: () => service.detachBar(context.element),
    }
  },
})

export const name = 'status'
export const inject = ['nodes', 'protocols', 'screen']

export function apply(ctx: Context): void {
  injectStyle()
  const service = new StatusServiceImpl(ctx)
  service.init()
  ctx.inject(['stage'], (sub) => {
    const stage = (sub as unknown as { stage?: StageVisibility }).stage
    service.setStage(stage)
    sub.effect(() => () => service.setStage(undefined))
  })
  ctx.effect(() =>
    ctx.protocols.registerOwner({
      id: STATUS_OWNER,
      resolve(node) {
        return node.owner === STATUS_OWNER && (statusbarData(node) || statusItemData(node)) ? 'status' : null
      },
    }),
  )
  ctx.effect(() =>
    ctx.protocols.registerProtocol(STATUS_OWNER, {
      id: 'status',
      label: '状态栏',
      roles: {
        surface: surfaceRole(service),
        statusbar: {
          a11y: () => ({ label: '状态栏' }),
          render: () => undefined,
        },
        'status-item': {
          measure: () => ({ w: 120, h: 28 }),
          a11y: (node) => ({ label: `状态项：${statusItemData(node)?.label ?? ''}` }),
          render: () => undefined,
        },
      },
    }),
  )
  ctx.effect(() => () => service.dispose())
  ctx.inject(['settings'], (sub) => {
    sub.effect(() =>
      sub.settings.section({
        id: 'status',
        title: '状态栏',
        order: 30,
        description: '状态栏显示待办 / 日程等摘要；这里控制显示。',
        items: [
          {
            key: 'status.visible',
            label: '显示状态栏',
            description: '只隐藏显示，不删除各插件贡献',
            kind: 'boolean',
            default: true,
          },
        ],
      }),
    )
    sub.effect(() =>
      sub.on('settings/changed', (event) => {
        if (event.key !== 'status.visible') return
        service.setVisible(event.value !== false, true)
      }),
    )
    void sub.settings
      .get<boolean>('status.visible')
      .then((value) => service.setVisible(value !== false))
      .catch(() => undefined)
  })
}

export default { name, inject, apply }
