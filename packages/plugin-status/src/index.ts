import { Service, type Context } from 'cordis'
import type {
  Meta,
  Node,
  ScreenNodeMount,
  Settings,
  UI,
  Workspace,
} from '@skein/protocol'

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
  /** v2 状态栏用：设置显隐；旧 status 插件由 settings 驱动，可不实现。 */
  setVisible?(visible: boolean, notify?: boolean): void
}

declare module 'cordis' {
  interface Context {
    status: StatusService
  }
}

const STYLE_ID = 'skein-status-style'
const CSS = `
.skein-statusbar[hidden] { display: none !important; }
.skein-statusbar { min-height: 30px; padding: 0 8px; z-index: 65; }
.skein-statusbar-items { display: flex; align-items: center; gap: 2px; min-width: 0; flex: 1 1 auto;
  overflow: hidden; }
.skein-status-chip { display: inline-flex; align-items: center; gap: 6px; height: 24px;
  padding: 0 8px; color: var(--skein-text-muted); background: transparent; border: 0;
  border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui); white-space: nowrap; }
button.skein-status-chip { cursor: pointer; }
button.skein-status-chip:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
button.skein-status-chip:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: -2px; }
.skein-status-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--skein-accent); flex: none; }
.skein-status-sep { width: 1px; height: 14px; margin: 0 4px; background: var(--skein-border); flex: none; }
.skein-status-primary { color: var(--skein-text); font-weight: 550; }
.skein-status-warning { color: var(--skein-warning); }
.skein-status-muted { color: var(--skein-text-faint); }
@media (max-width: 560px) {
  .skein-statusbar { min-height: 28px; padding: 0 4px; }
  .skein-status-chip { padding: 0 6px; }
}
`

let styleInjected = false
function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

const STATUS_NODE_TYPE = 'status'
const BAR_NODE_TYPE = 'statusbar'
const BAR_ID = 'statusbar-main'
const INSTALLED_KEY = 'status.installed'
const VISIBLE_KEY = 'status.visible'
const CONTRIBUTION_ID = /^[a-z0-9][a-z0-9._-]*$/i

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined

const formatTime = (date = new Date()): string =>
  date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })

interface MountedItem {
  contributionId: string
  handle: StatusItemHandle
  wrapper: StatusItemHandle
}

/**
 * status 插件。
 *
 * Flowing UI 的约束在这里体现为：状态栏不是 app 壳的固定 div，而是 screenRoot
 * 下的 `statusbar` 节点；每个状态项是它的 `status` 子节点。插件只贡献渲染器，
 * 节点、顺序和存在性都进 workspace doc，因此换布局 / 删除 / 复制都走同一套数据。
 */
export class StatusServiceImpl extends Service implements StatusService {
  private readonly providerCtx: Context
  private readonly contributionsById = new Map<string, StatusContribution>()
  private readonly registrationOrder: string[] = []
  private readonly mounted = new Map<string, MountedItem>()
  private bar: { nodeId: string; element: HTMLElement; childHost: HTMLElement } | null = null
  private visible = true
  private installed: boolean | undefined
  private ready = false
  private chain: Promise<void> = Promise.resolve()
  private disposed = false
  private readonly disposers: Array<() => void> = []

  constructor(
    ctx: Context,
    private readonly workspace: Workspace,
    private readonly ui: UI,
    private readonly meta: Meta,
    private readonly settings: Settings,
  ) {
    super(ctx, 'status')
    this.providerCtx = ctx
  }

  async init(): Promise<void> {
    injectStyle()
    try {
      this.installed = await this.meta.get<boolean>(INSTALLED_KEY)
      this.visible = (await this.settings.get<boolean>(VISIBLE_KEY)) !== false
    } catch {
      this.installed = undefined
      this.visible = true
    }
    this.installTypes()
    this.disposers.push(
      this.ctx.on('app/ready', () => {
        this.ready = true
        void this.sync(false).catch((error: unknown) => this.ctx.logger.warn(error))
      }),
      this.ctx.on('workspace/applied', () => {
        this.refresh()
      }),
      this.ctx.on('settings/changed', (event) => {
        if (event.key !== VISIBLE_KEY) return
        this.visible = event.value !== false
        this.applyVisibility()
      }),
      this.ctx.on('ui/mounted', () => {
        this.applyVisibility()
      }),
      this.ctx.on('plugins/changed', () => {
        this.ready = true
        void this.sync(false).catch((error: unknown) => this.ctx.logger.warn(error))
      }),
    )
    await this.sync(false).catch((error: unknown) => {
      // 只读 workspace（冲突 / 损坏 doc）时不能因为状态栏写入失败而中断整个 app。
      this.ctx.logger.warn(`状态栏初始化跳过：${String(error)}`)
    })
  }

  private installTypes(): void {
    this.disposers.push(
      this.ui.registerItemType(BAR_NODE_TYPE, { supports: ['statusbar'] }),
      this.ui.registerRole(BAR_NODE_TYPE, 'statusbar', {
        layout: 'overlay',
        accept: ['status'],
      }),
      this.ui.registerItemType(STATUS_NODE_TYPE, { supports: ['status'] }),
      this.ui.registerRole(STATUS_NODE_TYPE, 'status', {
        render: () => undefined,
        a11y: (node) => ({
          label: `状态项：${node.label ?? ''}`,
          role: 'status',
        }),
      }),
      this.ui.registerScreenType(BAR_NODE_TYPE, (node) => this.mountBar(node)),
      this.ui.registerScreenType(STATUS_NODE_TYPE, (node) => this.mountItem(node)),
    )
  }

  register(contribution: StatusContribution): () => void {
    if (!CONTRIBUTION_ID.test(contribution.id)) {
      throw new Error(`状态项 id 非法：${contribution.id}`)
    }
    if (this.contributionsById.has(contribution.id)) {
      throw new Error(`状态项重复注册：${contribution.id}`)
    }
    this.contributionsById.set(contribution.id, contribution)
    this.registrationOrder.push(contribution.id)
    void this.sync(false).catch((error: unknown) => this.ctx.logger.warn(error))
    return () => {
      if (this.contributionsById.get(contribution.id) !== contribution) return
      this.contributionsById.delete(contribution.id)
      const index = this.registrationOrder.indexOf(contribution.id)
      if (index >= 0) this.registrationOrder.splice(index, 1)
      void this.sync(false).catch((error: unknown) => this.ctx.logger.warn(error))
    }
  }

  contributions(): StatusContribution[] {
    return [...this.contributionsById.values()].sort(
      (a, b) => (a.order ?? 100) - (b.order ?? 100),
    )
  }

  ensure(force = false): Promise<void> {
    return this.sync(force)
  }

  remove(): Promise<void> {
    return this.enqueue(async () => {
      const bar = this.barNode()
      if (!bar) return
      await this.workspace.apply({ op: 'remove', id: bar.id })
      this.installed = false
      await this.meta.set(INSTALLED_KEY, false).catch(() => undefined)
    })
  }

  refresh(): void {
    for (const mounted of this.mounted.values()) mounted.handle.update?.()
  }

  private barNode(): Node | undefined {
    return Object.values(this.workspace.doc().nodes).find((node) => node.type === BAR_NODE_TYPE)
  }

  private itemNodeId(id: string): string {
    return `status-${id}`
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.chain.then(task)
    this.chain = run.catch(() => undefined)
    return run
  }

  private sync(force: boolean): Promise<void> {
    return this.enqueue(async () => {
      if (this.disposed) return
      const doc = this.workspace.doc()
      const screenRoot = doc.screenRoot
      if (!screenRoot) return
      let bar = this.barNode()
      if (!bar) {
        if (!force && this.installed === true) return
        const id = doc.nodes[BAR_ID] ? `${BAR_ID}-${Date.now()}` : BAR_ID
        await this.workspace.apply({
          op: 'place',
          node: { id, type: BAR_NODE_TYPE, children: [] },
          parent: screenRoot,
        })
        this.installed = true
        await this.meta.set(INSTALLED_KEY, true).catch(() => undefined)
        bar = this.barNode()
      }
      if (!bar) return
      await this.syncItems(bar)
    })
  }

  private async syncItems(bar: Node): Promise<void> {
    const contributions = this.contributions()
    const desired = contributions.map((entry) => this.itemNodeId(entry.id))
    const desiredSet = new Set(desired)

    // 只在 app/ready 之后清掉“贡献者已经不存在”的节点；启动中途其它插件
    // 可能还没来得及注册，不能把它们的持久状态项误删。
    const cleanup = this.ready
    let doc = this.workspace.doc()
    if (cleanup) {
      const stale = (bar.children ?? []).filter((id) => !desiredSet.has(id))
      for (const id of stale) {
        const node = doc.nodes[id]
        if (node?.type !== STATUS_NODE_TYPE) continue
        await this.workspace.apply({ op: 'remove', id })
        doc = this.workspace.doc()
      }
    }

    for (const contribution of contributions) {
      const id = this.itemNodeId(contribution.id)
      const label = contribution.label ?? contribution.id
      let node = doc.nodes[id]
      if (!node) {
        await this.workspace.apply({
          op: 'place',
          node: {
            id,
            type: STATUS_NODE_TYPE,
            label,
            state: { status: { id: contribution.id } },
          },
          parent: bar.id,
        })
        doc = this.workspace.doc()
        node = doc.nodes[id]
      } else if (node.label !== label) {
        await this.workspace.apply({ op: 'setLabel', id, label })
        doc = this.workspace.doc()
        node = doc.nodes[id]
      }
      if (node && node.state?.status === undefined) {
        await this.workspace.apply({
          op: 'setState',
          id,
          role: 'status',
          patch: { id: contribution.id },
        })
        doc = this.workspace.doc()
      }
    }

    // 保持贡献者声明的顺序；bar 是容器，status 子节点就是它的可见内容。
    doc = this.workspace.doc()
    const current = (bar.children ?? []).filter((id) => doc.nodes[id]?.type === STATUS_NODE_TYPE)
    if (current.join('|') !== desired.join('|')) {
      for (const [index, id] of desired.entries()) {
        if (!doc.nodes[id]) continue
        await this.workspace.apply({ op: 'move', id, parent: bar.id, index })
        doc = this.workspace.doc()
      }
    }
  }

  private mountBar(node: Node): NonNullable<ReturnType<ScreenNodeMount>> {
    injectStyle()
    if (!this.bar || this.bar.nodeId !== node.id) {
      const element = document.createElement('footer')
      element.className = 'skein-statusbar'
      element.setAttribute('role', 'status')
      element.setAttribute('aria-label', '状态栏')
      element.dataset.statusbar = node.id
      element.hidden = !this.visible
      const childHost = document.createElement('div')
      childHost.className = 'skein-statusbar-items'
      element.append(childHost)
      this.bar = { nodeId: node.id, element, childHost }
    }
    const bar = this.bar
    return {
      element: bar.element,
      title: '状态栏',
      childHost: bar.childHost,
      dispose: () => {
        if (this.bar?.element === bar.element) this.bar = null
      },
    }
  }

  private mountItem(node: Node): NonNullable<ReturnType<ScreenNodeMount>> | null {
    const id = asString(asRecord(node.state?.status).id)
    if (!id) return null
    const contribution = this.contributionsById.get(id)
    if (!contribution) return null
    const cached = this.mounted.get(node.id)
    if (cached?.contributionId === id) return cached.wrapper
    if (cached) {
      cached.wrapper.dispose?.()
      this.mounted.delete(node.id)
    }
    const handle = contribution.render()
    const wrapper: StatusItemHandle = {
      element: handle.element,
      ...(handle.update ? { update: () => handle.update?.() } : {}),
      dispose: () => {
        const current = this.mounted.get(node.id)
        if (current?.wrapper === wrapper) this.mounted.delete(node.id)
        handle.dispose?.()
      },
    }
    if (handle.update) {
      // 挂载时先对齐一次（贡献者的 render 可能只创建 DOM，更新由 service 触发）。
      queueMicrotask(() => {
        if (this.mounted.get(node.id)?.wrapper === wrapper) handle.update?.()
      })
    }
    this.mounted.set(node.id, {
      contributionId: id,
      handle,
      wrapper,
    })
    return wrapper
  }

  private applyVisibility(): void {
    if (this.bar) this.bar.element.hidden = !this.visible
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    for (const dispose of this.disposers.splice(0)) dispose()
    for (const mounted of this.mounted.values()) mounted.handle.dispose?.()
    this.mounted.clear()
    await this.chain.catch(() => undefined)
  }
}

export const name = 'status'
export const inject = ['workspace', 'ui', 'meta', 'settings', 'commands']
export async function apply(ctx: Context): Promise<void> {
  const service = new StatusServiceImpl(ctx, ctx.workspace, ctx.ui, ctx.meta, ctx.settings)
  await service.init()

  ctx.effect(() =>
    ctx.commands.register({ plugin: 'status', name: 'install' }, async () => {
      await service.ensure(true)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'status', name: 'remove' }, async () => {
      await service.remove()
    }),
  )

  ctx.effect(() => {
    const disposeSection = ctx.settings.section({
      id: 'status',
      title: '状态栏',
      description: '状态栏是 screen 文档里的 statusbar 容器；下面是显示偏好。',
      items: [
        {
          key: VISIBLE_KEY,
          label: '显示状态栏',
          description: '只隐藏显示，不删除 workspace.json 里的状态栏节点',
          kind: 'boolean',
          default: true,
        },
        {
          key: 'status.reinstall',
          label: '重新安装状态栏',
          description: '用户删掉 statusbar 节点后，可以用这个按钮把它放回 screen 根',
          control: () => {
            const button = document.createElement('button')
            button.type = 'button'
            button.className = 'skein-settings-button'
            button.textContent = '重新安装'
            button.addEventListener('click', () => {
              void service.ensure(true).catch(() => undefined)
            })
            return button
          },
        },
      ],
    })
    return disposeSection
  })

  ctx.effect(() => () => {
    void service.dispose()
  })

  // 内置状态：当前时间与笔记数。它们和第三方贡献走同一个 Register API。
  ctx.effect(() =>
    service.register({
      id: 'clock',
      label: '时间',
      order: 10,
      render() {
        const element = document.createElement('span')
        element.className = 'skein-status-chip'
        element.textContent = formatTime()
        const timer = setInterval(() => {
          element.textContent = formatTime()
        }, 20_000)
        return {
          element,
          update: () => {
            element.textContent = formatTime()
          },
          dispose: () => clearInterval(timer),
        }
      },
    }),
  )

  ctx.effect(() =>
    service.register({
      id: 'notes',
      label: '笔记数',
      order: 20,
      render() {
        const element = document.createElement('span')
        element.className = 'skein-status-chip'
        const dot = document.createElement('span')
        dot.className = 'skein-status-dot'
        const text = document.createElement('span')
        element.append(dot, text)
        const update = (): void => {
          const count = Object.values(ctx.workspace.doc().nodes).filter(
            (node) => node.type === 'note',
          ).length
          text.textContent = `${count} 篇笔记`
          element.title = '画布上的笔记卡片数'
        }
        update()
        return { element, update }
      },
    }),
  )
}

export default { name, inject, apply }
