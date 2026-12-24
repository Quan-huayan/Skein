import { Service, type Context } from 'cordis'
import type { NodeData, NodeId, NodeRecord, PointerState } from '@skein/protocol'
import type { NodeProtocolRole, ProtocolInterpretation } from '@skein/plugin-protocols'

export const TOOLBAR_OWNER = 'toolbar'
export const TOOLBAR_PROTOCOL = 'toolbar'

export interface ToolbarData extends Record<string, unknown> {
  kind: 'topbar'
  /** 工具栏里的成员（command 节点、note、label、entry 等任意支持 shortcut 的节点）。 */
  commands?: NodeId[]
  /** 曾经 materialize 过、由命令贡献生成的 command 节点；用户拖出后不再自动加回。 */
  known?: NodeId[]
}

export interface ToolbarCommandData extends Record<string, unknown> {
  kind: 'command'
  ref: { plugin: string; name: string }
  label: string
  icon?: string
  description?: string
  order: number
}

export interface ToolbarService {
  /** 由应用壳 / 舞台提供 topbar 宿主；节点和协议负责渲染。 */
  mount(host: HTMLElement): void
  refresh(): void
  nodeId(): string
  /** 把任意支持 shortcut 的节点加入工具栏；command 贡献的节点由同步逻辑加入。 */
  addItem(nodeId: NodeId): boolean
  removeItem(nodeId: NodeId): boolean
  /** 调整工具栏成员顺序；targetId 为空时放到末尾。 */
  reorderItem(nodeId: NodeId, targetId: NodeId | null, position: 'before' | 'after' | 'end'): boolean
}

interface WorkbenchLike {
  placeAtScreen(
    nodeId: NodeId,
    clientX: number,
    clientY: number,
    options?: { role?: string },
  ): unknown
  dropAt(
    nodeId: NodeId,
    clientX: number,
    clientY: number,
    options?: { role?: string },
  ): boolean
  removeItem?(nodeId: NodeId): boolean
}

const STYLE_ID = 'skein-toolbar-style'
const CSS = `
.skein-stage-item .topbar { position: relative; top: auto; right: auto; left: auto; bottom: auto; max-width: 100%; }
.skein-stage-item[data-fit-width="true"] .topbar { max-width: none; }
.skein-stage-item[data-placement="box"] .topbar, .skein-stage-item[data-dock] .topbar {
  width: 100%; height: 100%; max-width: none; box-sizing: border-box; }
.skein-stage-item[data-dock="left"] .topbar, .skein-stage-item[data-dock="right"] .topbar {
  flex-direction: column; align-items: stretch; justify-content: flex-start; padding: 34px 4px 4px;
  overflow-x: hidden; overflow-y: auto; }
.skein-stage-item[data-dock="top"] .topbar, .skein-stage-item[data-dock="bottom"] .topbar {
  padding-right: 34px; }
.topbar button.skein-toolbar-shortcut { padding: 0; background: transparent; border: 0; }
.skein-command-shortcut { display: flex; align-items: center; gap: 6px; width: 100%; height: 100%; padding: 0 10px;
  box-sizing: border-box; color: var(--skein-text); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui); overflow: hidden; white-space: nowrap; }
.skein-command-shortcut .skein-command-icon { flex: none; }
.skein-topbar-reorder-indicator { position: fixed; z-index: 3000; width: 2px; border-radius: 1px;
  background: var(--skein-accent, #7c9cff); pointer-events: none; }
.topbar-grip { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 32px;
  color: var(--skein-text-faint); cursor: grab; font: 12px/1 var(--skein-font-ui); user-select: none; touch-action: none; }
.topbar-grip:active { cursor: grabbing; }
.skein-toolbar-shortcut-content { display: flex; width: 100%; height: 100%; min-width: 0; }
.skein-toolbar-shortcut-content > * { width: 100%; height: 100%; }
.topbar .skein-toolbar-shortcut-content .skein-note-shortcut,
.topbar .skein-toolbar-shortcut-content .skein-label-shortcut,
.topbar .skein-toolbar-shortcut-content .skein-link-shortcut { height: 100%; }
.skein-toolbar-missing { color: var(--skein-text-faint); font-size: 11px; }
.skein-command-card { box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 8px;
  width: 100%; height: 100%; padding: 0 12px; overflow: hidden; color: var(--skein-text);
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-1);
  font: 12px/1.2 var(--skein-font-ui); cursor: pointer; user-select: none; }
.skein-command-card:hover { border-color: var(--skein-accent); background: var(--skein-bg-elevated); }
.skein-command-card .skein-command-icon { flex: none; color: var(--skein-accent); font: 13px/1 var(--skein-font-ui); }
.skein-command-card-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-topbar-more { color: var(--skein-text-muted); }
.skein-more-list { display: flex; flex-direction: column; gap: 2px; max-height: 62vh; overflow: auto; }
.skein-more-item { display: grid; grid-template-columns: 28px minmax(0, 1fr); align-items: center; gap: 9px; width: 100%;
  padding: 7px 8px; text-align: left; color: inherit; background: transparent; border: 1px solid transparent;
  border-radius: var(--skein-radius-m); cursor: pointer; font: inherit; }
.skein-more-item:hover, .skein-more-item:focus-visible { background: var(--skein-bg-hover); border-color: var(--skein-border); outline: none; }
.skein-more-item-icon { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px;
  color: var(--skein-accent); background: var(--skein-accent-soft); border-radius: 7px; font: 13px/1 var(--skein-font-ui); }
.skein-more-item-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.skein-more-item-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--skein-text); font-size: 12px; font-weight: 600; }
.skein-more-item-desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--skein-text-faint); font-size: 10.5px; }
.skein-command-ghost { position: fixed; z-index: 2000; pointer-events: none; padding: 6px 10px; color: var(--skein-text);
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-accent-line); border-radius: var(--skein-radius-m);
  box-shadow: var(--skein-shadow-2); font: 12px/1.2 var(--skein-font-ui); opacity: .92; }
`
let styleInjected = false
const injectToolbarStyle = (): void => {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

const toolbarData = (record: NodeRecord | null | undefined): ToolbarData | null => {
  if (!record || record.owner !== TOOLBAR_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as { kind?: unknown; commands?: unknown; known?: unknown }
  if (data.kind !== 'topbar') return null
  return {
    kind: 'topbar',
    ...(Array.isArray(data.commands)
      ? { commands: data.commands.filter((id): id is string => typeof id === 'string' && id.length > 0) }
      : {}),
    ...(Array.isArray(data.known)
      ? { known: data.known.filter((id): id is string => typeof id === 'string' && id.length > 0) }
      : {}),
  }
}

const commandData = (record: NodeRecord | null | undefined): ToolbarCommandData | null => {
  if (!record || record.owner !== TOOLBAR_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as Record<string, unknown>
  if (data.kind !== 'command') return null
  const ref = data.ref
  if (ref === null || typeof ref !== 'object' || Array.isArray(ref)) return null
  const plugin = (ref as Record<string, unknown>).plugin
  const name = (ref as Record<string, unknown>).name
  if (typeof plugin !== 'string' || typeof name !== 'string') return null
  if (typeof data.label !== 'string' || typeof data.order !== 'number') return null
  return {
    kind: 'command',
    ref: { plugin, name },
    label: data.label,
    ...(typeof data.icon === 'string' ? { icon: data.icon } : {}),
    ...(typeof data.description === 'string' ? { description: data.description } : {}),
    order: data.order,
  }
}

const commandId = (ref: { plugin: string; name: string }): NodeId => {
  const safe = (value: string): string => value.replace(/[^a-zA-Z0-9._-]+/g, '-')
  return `toolbar-command-${safe(ref.plugin)}-${safe(ref.name)}`
}

const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform)

const commandButton = (
  command: ToolbarCommandData,
  run: (command: ToolbarCommandData, trigger: HTMLButtonElement) => void,
): HTMLButtonElement => {
  const button = document.createElement('button')
  button.type = 'button'
  button.title = command.description ?? command.label
  if (command.icon) {
    const glyph = document.createElement('span')
    glyph.className = 'skein-command-icon'
    glyph.setAttribute('aria-hidden', 'true')
    glyph.textContent = command.icon
    button.append(glyph)
  }
  button.append(document.createTextNode(command.label))
  let shortcutHint = ''
  if (command.ref.plugin === 'search' && command.ref.name === 'open') {
    shortcutHint = isMac() ? '⌘K' : 'Ctrl K'
    const kbd = document.createElement('span')
    kbd.className = 'skein-kbd'
    kbd.textContent = shortcutHint
    button.append(kbd)
  }
  if ((command.ref.plugin === 'label' || command.ref.plugin === 'entry') && command.ref.name === 'open') {
    button.setAttribute('aria-haspopup', 'dialog')
    button.setAttribute('aria-expanded', 'false')
  }
  const visibleLabel = `${command.label}${shortcutHint}`
  button.setAttribute('aria-label', command.description && command.description !== command.label ? `${visibleLabel}，${command.description}` : visibleLabel)
  button.addEventListener('click', (event) => {
    if (button.dataset.suppressClick === 'true') {
      delete button.dataset.suppressClick
      event.preventDefault()
      event.stopPropagation()
      return
    }
    run(command, button)
  })
  return button
}

const commandCard = (command: ToolbarCommandData): HTMLElement => {
  const card = document.createElement('div')
  card.className = 'skein-command-card'
  if (command.icon) {
    const glyph = document.createElement('span')
    glyph.className = 'skein-command-icon'
    glyph.textContent = command.icon
    card.append(glyph)
  }
  const label = document.createElement('span')
  label.className = 'skein-command-card-label'
  label.textContent = command.label
  card.append(label)
  card.title = command.description ?? command.label
  return card
}

const runCommand = (ctx: Context) => (command: ToolbarCommandData, trigger: HTMLButtonElement): void => {
  window.dispatchEvent(new CustomEvent('skein:topbar-command', { detail: { ref: command.ref } }))
  void ctx.commands
    .run({ plugin: command.ref.plugin, name: command.ref.name, args: { trigger } })
    .catch((error: unknown) => {
      ctx.logger.warn('顶栏命令失败', error)
    })
}

const separator = (): HTMLElement => {
  const element = document.createElement('div')
  element.className = 'skein-sep'
  return element
}

type ToolbarReorderTarget = { id: NodeId | null; position: 'before' | 'after' | 'end' }

class ToolbarServiceImpl extends Service implements ToolbarService {
  private readonly roots = new Set<HTMLElement>()
  private currentId: string
  private workbench: WorkbenchLike | undefined
  private moreButton: HTMLButtonElement | null = null
  private moreMenu: HTMLElement | null = null
  private moreMenuController: AbortController | null = null
  private dragging = false
  private refreshDeferred = false
  /** 本会话里真正注册过的 topbar 命令贡献；用于区分「插件还没加载」与「贡献被移除」。 */
  private readonly seenCommands = new Set<NodeId>()
  private activeCommands = new Set<NodeId>()

  constructor(ctx: Context) {
    super(ctx, 'toolbar')
    this.currentId = this.ensureNode().id
    this.syncCommandNodes()
  }

  private ensureNode(): NodeRecord {
    const existing = this.ctx.nodes.list(TOOLBAR_OWNER).find((record) => toolbarData(record) !== null)
    if (existing) return existing
    const id = this.ctx.nodes.get('toolbar-main') ? undefined : 'toolbar-main'
    return this.ctx.nodes.spawn(
      TOOLBAR_OWNER,
      { kind: 'topbar' } satisfies ToolbarData as NodeData,
      id ? { id } : {},
    )
  }

  private syncCommandNodes(): void {
    const entries = this.ctx.commands.contributions('topbar')
    const wanted = new Set<NodeId>()
    for (const entry of entries) {
      const id = commandId(entry.ref)
      wanted.add(id)
      const data: ToolbarCommandData = {
        kind: 'command',
        ref: { plugin: entry.ref.plugin, name: entry.ref.name },
        label: entry.contribution.label,
        ...(entry.contribution.icon ? { icon: entry.contribution.icon } : {}),
        ...(entry.contribution.description ? { description: entry.contribution.description } : {}),
        order: entry.contribution.order ?? 100,
      }
      const existing = this.ctx.nodes.get(id)
      if (existing) {
        if (existing.owner === TOOLBAR_OWNER) this.ctx.nodes.update(id, TOOLBAR_OWNER, data as NodeData)
      } else {
        this.ctx.nodes.spawn(TOOLBAR_OWNER, data as NodeData, { id })
      }
    }
    for (const id of wanted) this.seenCommands.add(id)
    this.activeCommands = new Set(wanted)
    for (const node of this.ctx.nodes.list(TOOLBAR_OWNER)) {
      if (commandData(node) && !wanted.has(node.id) && this.seenCommands.has(node.id)) {
        this.ctx.nodes.remove(node.id, TOOLBAR_OWNER)
      }
    }

    const topbar = this.ensureNode()
    const data = toolbarData(topbar) ?? { kind: 'topbar' }
    const commands = [...(data.commands ?? [])]
    // known 记录「已经由命令贡献 materialize 过」的 command 节点：
    // 用户把按钮拖出工具栏后它会留在 known 里，后续 sync 不会自动加回。
    const known = new Set(data.known ?? commands)
    let changed = false

    for (let index = commands.length - 1; index >= 0; index -= 1) {
      const id = commands[index]!
      if (!this.ctx.nodes.get(id)) {
        commands.splice(index, 1)
        changed = true
        continue
      }
      const command = commandData(this.ctx.nodes.get(id))
      if (command && !wanted.has(id) && this.seenCommands.has(id)) {
        commands.splice(index, 1)
        changed = true
      }
    }
    for (const id of [...known]) {
      if (!wanted.has(id) && !this.ctx.nodes.get(id)) {
        known.delete(id)
        changed = true
      }
    }
    for (const entry of entries) {
      const id = commandId(entry.ref)
      if (known.has(id)) continue
      known.add(id)
      changed = true
      if (commands.includes(id)) continue
      const order = entry.contribution.order ?? 100
      let index = commands.length
      for (let i = 0; i < commands.length; i += 1) {
        const command = commandData(this.ctx.nodes.get(commands[i]!))
        if (command && command.order > order) {
          index = i
          break
        }
      }
      commands.splice(index, 0, id)
    }
    this.currentId = topbar.id
    if (
      changed ||
      data.known === undefined ||
      data.commands === undefined ||
      commands.length !== data.commands.length ||
      commands.some((id, index) => id !== data.commands?.[index])
    ) {
      this.ctx.nodes.update(topbar.id, TOOLBAR_OWNER, {
        kind: 'topbar',
        commands,
        known: [...known],
      } as NodeData)
    }
  }

  /** 命令贡献当前是否已注册。还没加载的可选插件不能把历史 command 节点当成已移除。 */
  isCommandActive(nodeId: NodeId): boolean {
    return this.activeCommands.has(nodeId)
  }

  private isToolbarItem(node: NodeRecord): boolean {
    if (node.id === this.currentId) return false
    return commandData(node) !== null || this.ctx.protocols.interpret(node, 'shortcut') !== null
  }

  addItem(nodeId: NodeId): boolean {
    const record = this.ctx.nodes.get(nodeId)
    if (!record || !this.isToolbarItem(record)) return false
    const topbar = this.ensureNode()
    const data = toolbarData(topbar) ?? { kind: 'topbar' }
    const commands = [...(data.commands ?? [])]
    const known = new Set(data.known ?? commands)
    if (commandData(record)) known.add(nodeId)
    if (commands.includes(nodeId)) return true
    commands.push(nodeId)
    this.ctx.nodes.update(topbar.id, TOOLBAR_OWNER, {
      kind: 'topbar',
      commands,
      known: [...known],
    } as NodeData)
    this.currentId = topbar.id
    // 拖进工具栏是移动：同一个节点不再占着画布上的卡片位置。
    this.workbench?.removeItem?.(nodeId)
    this.refresh()
    return true
  }

  removeItem(nodeId: NodeId): boolean {
    const topbar = this.ensureNode()
    const data = toolbarData(topbar) ?? { kind: 'topbar' }
    const commands = [...(data.commands ?? [])]
    const index = commands.indexOf(nodeId)
    if (index < 0) return false
    commands.splice(index, 1)
    const known = new Set(data.known ?? commands)
    known.add(nodeId)
    this.ctx.nodes.update(topbar.id, TOOLBAR_OWNER, {
      kind: 'topbar',
      commands,
      known: [...known],
    } as NodeData)
    this.currentId = topbar.id
    this.refresh()
    return true
  }

  nodeId(): string {
    return this.currentId
  }

  setWorkbench(workbench: WorkbenchLike | undefined): void {
    this.workbench = workbench
  }

  bindMore(button: HTMLButtonElement, entries: Array<{ id: NodeId; command: ToolbarCommandData }>): void {
    this.moreButton = button
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.toggleMore(button, entries)
    })
  }

  closeMore(): void {
    this.moreMenu?.remove()
    this.moreMenu = null
    this.moreMenuController?.abort()
    this.moreMenuController = null
    this.moreButton?.setAttribute('aria-expanded', 'false')
    this.moreButton = null
  }

  private toggleMore(button: HTMLButtonElement, entries: Array<{ id: NodeId; command: ToolbarCommandData }>): void {
    if (this.moreMenu) {
      this.closeMore()
      return
    }
    this.closeMore()
    const host = this.ctx.screen.host()
    if (!host) return
    this.moreButton = button
    button.setAttribute('aria-expanded', 'true')
    const menu = document.createElement('div')
    menu.className = 'skein-popover skein-more-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('aria-label', '更多命令')
    menu.dataset.kind = 'more'
    const head = document.createElement('div')
    head.className = 'skein-popover-head'
    const title = document.createElement('div')
    title.className = 'skein-popover-title'
    title.textContent = '更多命令'
    head.append(title)
    const list = document.createElement('div')
    list.className = 'skein-more-list'
    for (const { command } of entries) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'skein-more-item'
      item.setAttribute('role', 'menuitem')
      item.title = command.description ?? command.label
      const icon = document.createElement('span')
      icon.className = 'skein-more-item-icon'
      icon.textContent = command.icon ?? '⌘'
      icon.setAttribute('aria-hidden', 'true')
      const copy = document.createElement('span')
      copy.className = 'skein-more-item-copy'
      const label = document.createElement('span')
      label.className = 'skein-more-item-label'
      label.textContent = command.label
      const desc = document.createElement('span')
      desc.className = 'skein-more-item-desc'
      desc.textContent = command.description ?? `${command.ref.plugin} / ${command.ref.name}`
      copy.append(label, desc)
      item.append(icon, copy)
      item.addEventListener('click', () => {
        this.closeMore()
        void this.ctx.commands
          .run({ plugin: command.ref.plugin, name: command.ref.name })
          .catch((error: unknown) => this.ctx.logger.warn('更多命令运行失败', error))
      })
      list.append(item)
    }
    menu.append(head, list)
    menu.style.pointerEvents = 'auto'
    host.appendChild(menu)
    this.moreMenu = menu
    this.moreMenuController = new AbortController()
    const signal = this.moreMenuController.signal
    const onPointer = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (menu.contains(target) || button.contains(target)) return
      this.closeMore()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') this.closeMore()
    }
    document.addEventListener('pointerdown', onPointer, { capture: true, signal })
    document.addEventListener('keydown', onKey, { capture: true, signal })
  }

  reorderItem(nodeId: NodeId, targetId: NodeId | null, position: 'before' | 'after' | 'end'): boolean {
    const topbar = this.ensureNode()
    const data = toolbarData(topbar) ?? { kind: 'topbar' }
    const commands = [...(data.commands ?? [])]
    const from = commands.indexOf(nodeId)
    if (from < 0 || targetId === nodeId) return false
    commands.splice(from, 1)
    let index = commands.length
    if (targetId) {
      const target = commands.indexOf(targetId)
      if (target >= 0) index = target + (position === 'after' ? 1 : 0)
    }
    commands.splice(index, 0, nodeId)
    const known = new Set(data.known ?? commands)
    this.ctx.nodes.update(topbar.id, TOOLBAR_OWNER, {
      kind: 'topbar',
      commands,
      known: [...known],
    } as NodeData)
    this.currentId = topbar.id
    this.refresh()
    return true
  }

  bindTopbarButton(button: HTMLButtonElement, nodeId: NodeId, command: ToolbarCommandData): void {
    this.bindToolbarDrag(button, nodeId, command.label, command.icon, 'command')
  }

  bindToolbarItem(button: HTMLButtonElement, nodeId: NodeId, label: string, role = 'card'): void {
    this.bindToolbarDrag(button, nodeId, label, undefined, role)
  }

  private bindToolbarDrag(
    button: HTMLButtonElement,
    nodeId: NodeId,
    label: string,
    icon: string | undefined,
    role: string,
  ): void {
    if (!this.workbench || typeof window === 'undefined') return
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      const topbar = button.closest<HTMLElement>('.topbar')
      let ghost: HTMLElement | null = null
      let indicator: HTMLElement | null = null
      const itemElements = (): HTMLElement[] => {
        if (!topbar) return []
        return [...topbar.querySelectorAll<HTMLElement>('[data-node-id]')].filter(
          (element) => element.dataset.nodeId !== nodeId,
        )
      }
      const targetAt = (x: number, y: number): ToolbarReorderTarget | null => {
        if (!topbar) return null
        const element = document.elementFromPoint(x, y)
        if (!(element instanceof Element) || element.closest('.topbar') !== topbar) return null
        const candidate = element.closest<HTMLElement>('[data-node-id]')
        if (candidate && topbar.contains(candidate)) {
          const id = candidate.dataset.nodeId
          if (!id || id === nodeId) return null
          const rect = candidate.getBoundingClientRect()
          return { id, position: x < rect.left + rect.width / 2 ? 'before' : 'after' }
        }
        // 间隙 / grip / more 上：按横向位置找最近插入点。
        for (const item of itemElements()) {
          const rect = item.getBoundingClientRect()
          if (x < rect.left + rect.width / 2) return { id: item.dataset.nodeId ?? null, position: 'before' }
        }
        const items = itemElements()
        if (items.length === 0) return null
        return { id: null, position: 'end' }
      }
      const showIndicator = (target: ToolbarReorderTarget | null): void => {
        if (!target || !topbar) {
          indicator?.remove()
          indicator = null
          return
        }
        let rect: DOMRect | null = null
        const targetId = target.id
        if (targetId) {
          const candidate = [...topbar.querySelectorAll<HTMLElement>('[data-node-id]')].find(
            (element) => element.dataset.nodeId === targetId,
          )
          rect = candidate?.getBoundingClientRect() ?? null
        }
        if (!rect) {
          const items = itemElements()
          rect = items[items.length - 1]?.getBoundingClientRect() ?? topbar.getBoundingClientRect()
          target = { id: null, position: 'end' }
        }
        const top = rect.top + 4
        const height = Math.max(12, rect.height - 8)
        const left = target.position === 'end' ? rect.right + 1 : target.position === 'before' ? rect.left - 2 : rect.right + 1
        if (!indicator) {
          indicator = document.createElement('div')
          indicator.className = 'skein-topbar-reorder-indicator'
          document.body.append(indicator)
        }
        indicator.style.left = `${left}px`
        indicator.style.top = `${top}px`
        indicator.style.height = `${height}px`
      }
      const cleanup = (): void => {
        ghost?.remove()
        ghost = null
        indicator?.remove()
        indicator = null
      }
      const finish = (state: PointerState | null, canceled: boolean): void => {
        const wasDragging = ghost !== null
        const x = state?.clientX ?? 0
        const y = state?.clientY ?? 0
        const target = wasDragging && !canceled && state ? document.elementFromPoint(x, y) : null
        const reorder = wasDragging && !canceled && state ? targetAt(x, y) : null
        cleanup()
        this.dragging = false
        const deferred = this.refreshDeferred
        this.refreshDeferred = false
        if (wasDragging && !canceled && state) {
          if (reorder) {
            this.reorderItem(nodeId, reorder.id, reorder.position)
          } else if (target instanceof Element && target.closest('.skein-workbench')) {
            const placed = this.workbench?.dropAt(nodeId, x, y, { role })
            // 从工具栏拖到画布是「移动」：只有真正放下后才从工具栏成员里移除。
            if (placed) this.removeItem(nodeId)
          }
        }
        if (wasDragging) window.setTimeout(() => {
          delete button.dataset.suppressClick
        }, 0)
        if (deferred) this.refresh()
      }
      const started = this.ctx.pointer.begin(event, {
        onMove: (state) => {
          if (!ghost) {
            this.dragging = true
            this.closeMore()
            button.dataset.suppressClick = 'true'
            ghost = document.createElement('div')
            ghost.className = 'skein-command-ghost'
            ghost.textContent = icon ? `${icon} ${label}` : label
            document.body.appendChild(ghost)
          }
          state.event.preventDefault()
          const reorder = targetAt(state.clientX, state.clientY)
          showIndicator(reorder)
          if (ghost) {
            ghost.hidden = reorder !== null
            if (!ghost.hidden) {
              ghost.style.left = `${state.clientX + 10}px`
              ghost.style.top = `${state.clientY + 10}px`
            }
          }
        },
        onEnd: (state) => finish(state, false),
        onCancel: (state) => finish(state, true),
      }, { threshold: 6, indicator: button })
      if (!started) return
    })
  }

  mount(host: HTMLElement): void {
    this.roots.add(host)
    this.refresh()
  }

  attachRoot(root: HTMLElement): void {
    this.roots.add(root)
    this.refresh()
  }

  detachRoot(root: HTMLElement): void {
    this.roots.delete(root)
    if (this.moreButton && root.contains(this.moreButton)) this.closeMore()
    root.remove()
  }

  refresh(): void {
    if (this.dragging) {
      this.refreshDeferred = true
      return
    }
    this.closeMore()
    this.syncCommandNodes()
    if (this.roots.size === 0) return
    const node = this.ensureNode()
    this.currentId = node.id
    for (const root of this.roots) {
      const interpretation = this.ctx.protocols.interpret(node, 'topbar')
      if (!interpretation) continue
      try {
        interpretation.role.render?.(node, { node, role: 'topbar', element: root })
        root.hidden = false
      } catch (error) {
        this.ctx.logger.warn('顶部工具栏渲染失败', error)
      }
    }
  }

  dispose(): void {
    if (this.dragging && this.ctx.pointer.active) this.ctx.pointer.cancel()
    this.closeMore()
    this.roots.clear()
  }
}

type ToolbarRenderEntry =
  | { id: NodeId; kind: 'command'; command: ToolbarCommandData }
  | { id: NodeId; kind: 'node'; node: NodeRecord; interpretation: ProtocolInterpretation }
  | { id: NodeId; kind: 'missing' }

const toolbarNodeButton = (
  ctx: Context,
  service: ToolbarServiceImpl,
  nodeId: NodeId,
  node: NodeRecord,
  interpretation: ProtocolInterpretation,
): HTMLButtonElement => {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'skein-toolbar-shortcut'
  button.dataset.nodeId = nodeId
  const content = document.createElement('span')
  content.className = 'skein-toolbar-shortcut-content'
  const a11y = interpretation.role.a11y?.(node)
  const label = a11y?.label ?? nodeId
  button.title = label
  button.setAttribute('aria-label', label)
  try {
    interpretation.role.render?.(node, { node, role: 'shortcut', element: content })
  } catch (error) {
    ctx.logger.warn('工具栏快捷项渲染失败', error)
    content.textContent = label
  }
  if (content.childElementCount === 0 && !content.textContent) content.textContent = label
  button.append(content)
  const activate = interpretation.role.activate
  if (activate) {
    button.addEventListener('click', (event) => {
      if (button.dataset.suppressClick === 'true') {
        delete button.dataset.suppressClick
        event.preventDefault()
        event.stopPropagation()
        return
      }
      try {
        const result = activate(node)
        if (result instanceof Promise) {
          void result.catch((error: unknown) => ctx.logger.warn('工具栏快捷项激活失败', error))
        }
      } catch (error) {
        ctx.logger.warn('工具栏快捷项激活失败', error)
      }
    })
  }
  service.bindToolbarItem(button, nodeId, label, 'card')
  return button
}

const missingToolbarButton = (label: string): HTMLButtonElement => {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'skein-toolbar-missing'
  button.dataset.nodeId = label
  button.textContent = '不可用'
  button.title = label
  button.setAttribute('aria-label', `${label}（当前不可用）`)
  button.disabled = true
  return button
}

const topbarRole = (ctx: Context, service: ToolbarServiceImpl): NodeProtocolRole => ({
  a11y: () => ({ label: '顶部工具栏', role: 'toolbar' }),
  render: (node, context) => {
    const container = context.element
    const ids = toolbarData(node)?.commands ?? []
    const entries: ToolbarRenderEntry[] = []
    for (const id of ids) {
      const record = ctx.nodes.get(id)
      if (!record) continue
      const command = commandData(record)
      if (command) {
        if (!service.isCommandActive(id)) continue
        entries.push({ id, kind: 'command', command })
        continue
      }
      const interpretation = ctx.protocols.interpret(record, 'shortcut')
      if (interpretation) entries.push({ id, kind: 'node', node: record, interpretation })
      else entries.push({ id, kind: 'missing' })
    }
    const isPinned = (command: ToolbarCommandData): boolean =>
      command.order <= 30 ||
      (command.ref.plugin === 'help' && command.ref.name === 'open') ||
      (command.ref.plugin === 'label' && command.ref.name === 'open') ||
      (command.ref.plugin === 'entry' && command.ref.name === 'open')
    const pinned: ToolbarRenderEntry[] = []
    const overflow: Array<{ id: NodeId; command: ToolbarCommandData }> = []
    for (const entry of entries) {
      if (entry.kind === 'command' && !isPinned(entry.command)) {
        overflow.push({ id: entry.id, command: entry.command })
      } else {
        pinned.push(entry)
      }
    }
    const children: HTMLElement[] = []
    const grip = document.createElement('span')
    grip.className = 'topbar-grip'
    grip.textContent = '⋮'
    grip.title = '拖动工具栏'
    grip.setAttribute('aria-hidden', 'true')
    children.push(grip)
    let separatorAdded = false
    for (const entry of pinned) {
      if (entry.kind === 'command' && !separatorAdded && entry.command.order >= 900) {
        children.push(separator())
        separatorAdded = true
      }
      if (entry.kind === 'command') {
        const button = commandButton(entry.command, runCommand(ctx))
        button.dataset.nodeId = entry.id
        service.bindTopbarButton(button, entry.id, entry.command)
        children.push(button)
      } else if (entry.kind === 'node') {
        children.push(toolbarNodeButton(ctx, service, entry.id, entry.node, entry.interpretation))
      } else {
        children.push(missingToolbarButton(entry.id))
      }
    }
    if (overflow.length > 0) {
      const more = document.createElement('button')
      more.type = 'button'
      more.className = 'skein-topbar-more'
      more.title = '更多命令'
      more.setAttribute('aria-haspopup', 'menu')
      more.setAttribute('aria-expanded', 'false')
      more.setAttribute('aria-label', '更多命令')
      const glyph = document.createElement('span')
      glyph.className = 'skein-command-icon'
      glyph.setAttribute('aria-hidden', 'true')
      glyph.textContent = '⋯'
      more.append(glyph, document.createTextNode('更多'))
      service.bindMore(more, overflow)
      children.push(more)
    }
    container.replaceChildren(...children)
  },
})

const surfaceRole = (service: ToolbarServiceImpl): NodeProtocolRole => ({
  surface: {
    order: 100,
    placement: { kind: 'anchor', at: 'top-right' },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      close: true,
      copy: false,
      drop: true,
      fitWidth: true,
      minW: 240,
      minH: 42,
    },
    dragHandle: '.topbar',
    applies: (node) => toolbarData(node) !== null,
  },
  a11y: () => ({ label: '顶部工具栏', role: 'toolbar' }),
  mount: (_node, context) => {
    const root = document.createElement('div')
    root.className = 'topbar'
    root.setAttribute('role', 'toolbar')
    root.setAttribute('aria-label', '顶栏')
    context.element.append(root)
    service.attachRoot(root)
    return {
      focus: () => root.querySelector<HTMLElement>('button')?.focus(),
      drop: (input) => service.addItem(input.nodeId),
      destroy: () => service.detachRoot(root),
    }
  },
})

const commandShortcutRole = (ctx: Context): NodeProtocolRole => ({
  a11y: (node) => ({ label: `命令：${commandData(node)?.label ?? ''}`, role: 'button' }),
  render: (node, context) => {
    const command = commandData(node)
    if (!command) return
    const element = document.createElement('span')
    element.className = 'skein-command-shortcut'
    if (command.icon) {
      const glyph = document.createElement('span')
      glyph.className = 'skein-command-icon'
      glyph.setAttribute('aria-hidden', 'true')
      glyph.textContent = command.icon
      element.append(glyph)
    }
    element.append(command.label)
    context.element.replaceChildren(element)
  },
  activate: (node) => {
    const command = commandData(node)
    if (!command) return
    window.dispatchEvent(new CustomEvent('skein:topbar-command', { detail: { ref: command.ref } }))
    return ctx.commands.run({ plugin: command.ref.plugin, name: command.ref.name })
  },
})

const commandRole = (ctx: Context): NodeProtocolRole => ({
  measure: () => ({ w: 150, h: 40 }),
  a11y: (node) => ({ label: `命令：${commandData(node)?.label ?? ''}`, role: 'button' }),
  render: (node, context) => {
    const command = commandData(node)
    if (!command) return
    context.element.replaceChildren(commandCard(command))
  },
  activate: (node) => {
    const command = commandData(node)
    if (!command) return
    window.dispatchEvent(new CustomEvent('skein:topbar-command', { detail: { ref: command.ref } }))
    return ctx.commands.run({ plugin: command.ref.plugin, name: command.ref.name })
  },
})

export const name = 'toolbar'
export const inject = ['nodes', 'protocols', 'commands', 'pointer', 'screen']

export function apply(ctx: Context): void {
  injectToolbarStyle()
  const service = new ToolbarServiceImpl(ctx)
  ctx.inject(['workbench'], (sub) => {
    const workbench = (sub as unknown as { workbench?: WorkbenchLike }).workbench
    service.setWorkbench(workbench)
    sub.effect(() => () => service.setWorkbench(undefined))
  })
  ctx.protocols.registerOwner({
    id: TOOLBAR_OWNER,
    resolve(node) {
      return node.owner === TOOLBAR_OWNER && (toolbarData(node) || commandData(node)) ? TOOLBAR_PROTOCOL : null
    },
  })
  ctx.protocols.registerProtocol(TOOLBAR_OWNER, {
    id: TOOLBAR_PROTOCOL,
    label: '顶部工具栏',
    roles: {
      topbar: topbarRole(ctx, service),
      surface: surfaceRole(service),
      command: commandRole(ctx),
      shortcut: commandShortcutRole(ctx),
    },
  })
  ctx.effect(() => ctx.on('commands/changed', () => service.refresh()))
  ctx.effect(() => ctx.on('protocols/changed', () => service.refresh()))
  ctx.effect(() =>
    ctx.on('nodes/changed', (event) => {
      if (event.owner === TOOLBAR_OWNER || event.action !== 'remove') return
      const topbar = ctx.nodes.list(TOOLBAR_OWNER).find((record) => toolbarData(record) !== null)
      if (topbar && toolbarData(topbar)?.commands?.includes(event.id)) service.refresh()
    }),
  )
  ctx.effect(() => () => service.dispose())
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    toolbar: ToolbarService
  }
}
