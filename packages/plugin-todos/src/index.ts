import { Service, type Context } from 'cordis'
import type { NodeData, NodeId, NodeRecord, Screen, ScreenOverlay, Storage } from '@skein/protocol'
import type {} from '@skein/plugin-status'

const PANEL_OWNER = 'todos'
const PANEL_PROTOCOL = 'todos'
const PANEL_KIND = 'todos-panel'
const PANEL_ID = 'todos-panel'

interface PanelNodes {
  get(id: NodeId): NodeRecord | null
  list(owner: string): NodeRecord[]
  spawn(owner: string, data: NodeData, options?: { id?: NodeId }): NodeRecord
  update(id: NodeId, owner: string, data: NodeData): NodeRecord
}

interface PanelStage {
  readonly isMounted: boolean
  setSurfaceHidden(nodeId: NodeId, hidden: boolean): void
  refresh(): void
}

interface PanelProtocols {
  registerOwner(owner: { id: string; resolve(node: NodeRecord): string | null }): () => void
  registerProtocol(owner: string, protocol: unknown): () => void
}

interface PanelRuntime {
  nodes: PanelNodes
  stage: PanelStage
}

const readPanelOpen = (record: NodeRecord | null | undefined): boolean | null => {
  if (!record || record.owner !== PANEL_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as { kind?: unknown; open?: unknown }
  if (data.kind !== PANEL_KIND) return null
  return data.open === true
}

export interface Todo {
  id: string
  title: string
  done: boolean
  due?: string
  createdAt: string
  updatedAt: string
}

export interface TodoDraft {
  title: string
  due?: string
}

export interface TodoPatch {
  title?: string
  done?: boolean
  due?: string | null
}

export interface TodosService {
  list(): Todo[]
  add(draft: TodoDraft): Promise<Todo>
  toggle(id: string, done?: boolean): Promise<Todo | undefined>
  update(id: string, patch: TodoPatch): Promise<Todo | undefined>
  remove(id: string): Promise<boolean>
  open(): void
  subscribe(listener: () => void): () => void
}

declare module 'cordis' {
  interface Context {
    todos: TodosService
  }
}

const STYLE_ID = 'skein-todos-style'
const CSS = `
.skein-todos-backdrop { align-items: flex-start !important; padding-top: 9vh !important; }
.skein-todos-panel { width: min(560px, calc(100vw - 32px)); max-height: min(76vh, 680px); display: flex;
  flex-direction: column; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-stage-item .skein-todos-panel { width: 100%; height: 100%; max-width: none; max-height: none; }
.skein-todos-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
  padding: 18px 20px 12px; }
.skein-todos-title { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.skein-todos-sub { margin: 4px 0 0; color: var(--skein-text-faint); font-size: 11.5px; }
.skein-todos-close { flex: none; width: 28px; height: 28px; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); cursor: pointer; }
.skein-todos-close:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-todos-add { display: flex; gap: 8px; padding: 0 20px 14px; border-bottom: 1px solid var(--skein-border); }
.skein-todos-add input[type="text"] { flex: 1; min-width: 0; height: 34px; padding: 0 10px;
  color: var(--skein-text); background: var(--skein-bg-input); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); font: 12.5px/1.3 var(--skein-font-ui); }
.skein-todos-add input[type="date"] { flex: none; width: 132px; height: 34px; padding: 0 8px;
  color: var(--skein-text-muted); background: var(--skein-bg-input); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); font: 11.5px/1.3 var(--skein-font-ui); }
.skein-todos-add input:focus { outline: none; border-color: var(--skein-accent);
  box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-todos-add button { flex: none; height: 34px; padding: 0 14px; color: #fff;
  background: var(--skein-accent-fill); border: 1px solid var(--skein-accent-fill);
  border-radius: var(--skein-radius-m); font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-todos-add button:hover { background: var(--skein-accent-fill-hover); }
.skein-todos-add button:disabled { opacity: .45; cursor: default; }
.skein-todos-filters { display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 10px 20px 6px; color: var(--skein-text-faint); font-size: 11px; }
.skein-todos-tabs { display: inline-flex; gap: 2px; padding: 2px; background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-todos-tabs button { height: 24px; padding: 0 9px; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui);
  cursor: pointer; }
.skein-todos-tabs button.is-active { color: var(--skein-text); background: var(--skein-bg-secondary);
  box-shadow: var(--skein-shadow-1); }
.skein-todos-list { flex: 1; min-height: 120px; margin: 0; padding: 0 12px 14px; overflow-y: auto;
  list-style: none; }
.skein-todo { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 6px 8px;
  border-bottom: 1px solid var(--skein-border); }
.skein-todo:last-child { border-bottom: 0; }
.skein-todo-check { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--skein-accent);
  cursor: pointer; }
.skein-todo-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.skein-todo-title { color: var(--skein-text); font-size: 12.5px; overflow-wrap: anywhere; }
.skein-todo.is-done .skein-todo-title { color: var(--skein-text-faint); text-decoration: line-through; }
.skein-todo-due { color: var(--skein-text-faint); font-size: 10.5px; }
.skein-todo-due.is-today { color: var(--skein-accent); }
.skein-todo-due.is-overdue { color: var(--skein-danger); }
.skein-todo-delete { flex: none; width: 26px; height: 26px; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); cursor: pointer; opacity: .45; }
.skein-todo:hover .skein-todo-delete { opacity: 1; }
.skein-todo-delete:hover { color: var(--skein-danger); background: var(--skein-danger-soft); }
.skein-todos-empty { padding: 28px 20px; text-align: center; color: var(--skein-text-faint); font-size: 12px; }
.skein-todos-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 9px 20px; border-top: 1px solid var(--skein-border); color: var(--skein-text-faint); font-size: 11px; }
.skein-todos-foot button { color: var(--skein-text-faint); background: transparent; border: 0;
  font: 11px/1.3 var(--skein-font-ui); cursor: pointer; }
.skein-todos-foot button:hover { color: var(--skein-text); }
@media (max-width: 560px) {
  .skein-todos-backdrop { padding: 20px 8px !important; }
  .skein-todos-panel { width: calc(100vw - 16px); max-height: calc(100dvh - 40px); }
  .skein-todos-add { flex-wrap: wrap; padding: 0 14px 12px; }
  .skein-todos-add input[type="text"] { flex-basis: 100%; }
  .skein-todos-add input[type="date"] { flex: 1; width: auto; }
  .skein-todos-head, .skein-todos-filters, .skein-todos-foot { padding-left: 14px; padding-right: 14px; }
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

const FILE = '.skein/todos.json'
const encoder = new TextEncoder()
const decoder = new TextDecoder()

interface TodoFile {
  version: 1
  todos: Todo[]
}

const isTodo = (value: unknown): value is Todo => {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    item.title.trim() !== '' &&
    typeof item.done === 'boolean'
  )
}

const readTodos = (bytes: Uint8Array): Todo[] => {
  try {
    const parsed = JSON.parse(decoder.decode(bytes)) as Partial<TodoFile>
    if (!Array.isArray(parsed.todos)) return []
    return parsed.todos.filter(isTodo).map((todo) => ({
      id: todo.id,
      title: todo.title,
      done: todo.done,
      ...(todo.due ? { due: todo.due } : {}),
      createdAt: todo.createdAt ?? new Date().toISOString(),
      updatedAt: todo.updatedAt ?? new Date().toISOString(),
    }))
  } catch {
    return []
  }
}

const localDate = (date = new Date()): string => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const normalizeDue = (due: string | undefined | null): string | undefined => {
  if (due === undefined || due === null || due === '') return undefined
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('截止日期必须是 YYYY-MM-DD')
  const parsed = new Date(`${due}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) throw new Error('截止日期不合法')
  return due
}

const compareTodos = (a: Todo, b: Todo): number => {
  if (a.done !== b.done) return Number(a.done) - Number(b.done)
  if (a.due && b.due && a.due !== b.due) return a.due.localeCompare(b.due)
  if (a.due && !b.due) return -1
  if (!a.due && b.due) return 1
  return a.createdAt.localeCompare(b.createdAt)
}

/**
 * 待办的服务层。Data 放 `.skein/todos.json`（随 vault 复制），
 * 面板和状态栏只是它的渲染器；状态栏贡献通过可选的 status 服务接入。
 */
export class TodosServiceImpl extends Service implements TodosService {
  private todos: Todo[] = []
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private stage: PanelStage | null = null
  private nodes: PanelNodes | null = null
  private panelNodeId: NodeId | null = null
  private openState = false
  private listEl: HTMLUListElement | null = null
  private countEl: HTMLElement | null = null
  private filter: 'open' | 'all' = 'open'
  private readonly refreshers = new Set<() => void>()
  private saveChain: Promise<void> = Promise.resolve()
  private disposed = false
  private readonly disposers: Array<() => void> = []
  private readonly providerCtx: Context

  constructor(
    ctx: Context,
    private readonly storage: Storage,
    private readonly screen: Screen,
  ) {
    super(ctx, 'todos')
    this.providerCtx = ctx
  }

  async init(): Promise<void> {
    await this.load()
  }

  subscribe(listener: () => void): () => void {
    this.refreshers.add(listener)
    return () => {
      this.refreshers.delete(listener)
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    for (const dispose of this.disposers.splice(0)) dispose()
    this.overlay?.close()
    await this.saveChain.catch(() => undefined)
  }

  private async load(): Promise<void> {
    const file = await this.storage.read(FILE).catch(() => null)
    this.todos = file ? readTodos(file.bytes) : []
  }

  private async persist(): Promise<void> {
    const body: TodoFile = { version: 1, todos: this.todos }
    const bytes = encoder.encode(`${JSON.stringify(body, null, 2)}\n`)
    const run = this.saveChain.then(() => this.storage.write(FILE, bytes).then(() => undefined))
    this.saveChain = run.catch(() => undefined)
    await run
  }

  private touch(): void {
    this.todos = [...this.todos].sort(compareTodos)
    this.refresh()
  }

  private refresh(): void {
    for (const refresher of this.refreshers) refresher()
    this.renderList()
  }

  list(): Todo[] {
    return this.todos.map((todo) => ({ ...todo }))
  }

  private async write(): Promise<void> {
    await this.persist().catch((error: unknown) => {
      this.providerCtx.logger.warn(`保存待办失败：${String(error)}`)
      this.screen.toast('待办保存失败')
    })
  }

  async add(draft: TodoDraft): Promise<Todo> {
    const title = draft.title.trim()
    if (!title) throw new Error('待办标题不能为空')
    const now = new Date().toISOString()
    const due = normalizeDue(draft.due)
    const todo: Todo = {
      id: `todo-${globalThis.crypto.randomUUID().slice(0, 8)}`,
      title,
      done: false,
      ...(due ? { due } : {}),
      createdAt: now,
      updatedAt: now,
    }
    this.todos.push(todo)
    this.touch()
    await this.write()
    return { ...todo }
  }

  async toggle(id: string, done?: boolean): Promise<Todo | undefined> {
    const todo = this.todos.find((item) => item.id === id)
    if (!todo) return undefined
    const next = !todo.done
    if (done !== undefined && done === todo.done) return { ...todo }
    todo.done = done ?? next
    todo.updatedAt = new Date().toISOString()
    this.touch()
    await this.write()
    return { ...todo }
  }

  async update(id: string, patch: TodoPatch): Promise<Todo | undefined> {
    const todo = this.todos.find((item) => item.id === id)
    if (!todo) return undefined
    if (patch.title !== undefined) {
      const title = patch.title.trim()
      if (!title) throw new Error('待办标题不能为空')
      todo.title = title
    }
    if (patch.done !== undefined) todo.done = patch.done
    if (patch.due !== undefined) {
      const due = normalizeDue(patch.due)
      if (due) todo.due = due
      else delete todo.due
    }
    todo.updatedAt = new Date().toISOString()
    this.touch()
    await this.write()
    return { ...todo }
  }

  async remove(id: string): Promise<boolean> {
    const index = this.todos.findIndex((item) => item.id === id)
    if (index < 0) return false
    this.todos.splice(index, 1)
    this.touch()
    await this.write()
    return true
  }

  open(): void {
    if (this.stage?.isMounted && this.nodes) {
      this.openSurface()
      return
    }
    if (this.panel) {
      this.panel.querySelector<HTMLInputElement>('.skein-todos-new')?.focus()
      return
    }
    injectStyle()
    const overlay = this.screen.overlay({
      label: '待办',
      className: 'skein-todos-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay === overlay) {
          this.overlay = null
          this.panel = null
          this.listEl = null
          this.countEl = null
          this.openState = false
        }
      },
    })
    this.overlay = overlay
    const panel = this.createPanel()
    overlay.element.append(panel)
    this.openState = true
    queueMicrotask(() => panel.querySelector<HTMLInputElement>('.skein-todos-new')?.focus())
  }

  private createPanel(): HTMLElement {
    const panel = document.createElement('section')
    panel.className = 'skein-todos-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', '待办')
    this.panel = panel
    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      this.close()
    })

    const head = document.createElement('header')
    head.className = 'skein-todos-head'
    const heading = document.createElement('div')
    const title = document.createElement('h2')
    title.className = 'skein-todos-title'
    title.textContent = '待办'
    const sub = document.createElement('p')
    sub.className = 'skein-todos-sub'
    sub.textContent = '存在 vault 的 .skein/todos.json，随仓库一起复制'
    heading.append(title, sub)
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'skein-todos-close'
    close.textContent = '✕'
    close.setAttribute('aria-label', '关闭待办')
    close.addEventListener('click', () => this.close())
    head.append(heading, close)

    const form = document.createElement('form')
    form.className = 'skein-todos-add'
    const input = document.createElement('input')
    input.type = 'text'
    input.className = 'skein-todos-new'
    input.placeholder = '添加待办…'
    input.setAttribute('aria-label', '待办标题')
    const date = document.createElement('input')
    date.type = 'date'
    date.setAttribute('aria-label', '截止日期（可选）')
    const submit = document.createElement('button')
    submit.type = 'submit'
    submit.textContent = '添加'
    submit.disabled = true
    form.append(input, date, submit)
    input.addEventListener('input', () => {
      submit.disabled = input.value.trim() === ''
    })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!input.value.trim()) return
      void this.add({ title: input.value, ...(date.value ? { due: date.value } : {}) })
        .then(() => {
          input.value = ''
          date.value = ''
          submit.disabled = true
          input.focus()
        })
        .catch((error: unknown) => {
          this.screen.toast(error instanceof Error ? error.message : '添加失败')
        })
    })

    const filters = document.createElement('div')
    filters.className = 'skein-todos-filters'
    const count = document.createElement('span')
    this.countEl = count
    const tabs = document.createElement('div')
    tabs.className = 'skein-todos-tabs'
    const openTab = document.createElement('button')
    openTab.type = 'button'
    openTab.dataset.filter = 'open'
    openTab.textContent = '未完成'
    const allTab = document.createElement('button')
    allTab.type = 'button'
    allTab.dataset.filter = 'all'
    allTab.textContent = '全部'
    const setFilter = (next: 'open' | 'all'): void => {
      this.filter = next
      openTab.classList.toggle('is-active', next === 'open')
      allTab.classList.toggle('is-active', next === 'all')
      this.renderList()
    }
    openTab.addEventListener('click', () => setFilter('open'))
    allTab.addEventListener('click', () => setFilter('all'))
    tabs.append(openTab, allTab)
    filters.append(count, tabs)

    const list = document.createElement('ul')
    list.className = 'skein-todos-list'
    list.setAttribute('aria-label', '待办列表')
    this.listEl = list

    const foot = document.createElement('footer')
    foot.className = 'skein-todos-foot'
    const hint = document.createElement('span')
    hint.textContent = '点击状态栏的待办摘要可以随时回到这里'
    const allToggle = document.createElement('button')
    allToggle.type = 'button'
    allToggle.textContent = '切换全部 / 未完成'
    allToggle.addEventListener('click', () => setFilter(this.filter === 'open' ? 'all' : 'open'))
    foot.append(hint, allToggle)

    panel.append(head, form, filters, list, foot)
    setFilter(this.filter)
    return panel
  }

  private findPanelNode(): NodeRecord | null {
    const nodes = this.nodes
    if (!nodes) return null
    for (const record of nodes.list(PANEL_OWNER)) {
      if (readPanelOpen(record) !== null) return record
    }
    return null
  }

  private ensurePanelNode(open: boolean): NodeRecord | null {
    const nodes = this.nodes
    if (!nodes) return null
    let record = this.panelNodeId ? nodes.get(this.panelNodeId) : null
    if (!record || readPanelOpen(record) === null) record = this.findPanelNode()
    if (!record) {
      const id = nodes.get(PANEL_ID) ? undefined : PANEL_ID
      record = nodes.spawn(
        PANEL_OWNER,
        { kind: PANEL_KIND, open } as NodeData,
        id ? { id } : undefined,
      )
    } else if (readPanelOpen(record) !== open) {
      record = nodes.update(record.id, PANEL_OWNER, { kind: PANEL_KIND, open } as NodeData)
    }
    this.panelNodeId = record.id
    return record
  }

  private openSurface(): void {
    const record = this.ensurePanelNode(true)
    if (!record) return
    this.openState = true
    this.stage?.setSurfaceHidden(record.id, false)
    this.stage?.refresh()
    this.panel?.querySelector<HTMLInputElement>('.skein-todos-new')?.focus()
  }

  private close(): void {
    const overlay = this.overlay
    if (overlay) {
      this.overlay = null
      overlay.close()
      this.panel = null
      this.listEl = null
      this.countEl = null
      this.openState = false
      return
    }
    if (!this.stage) return
    const id = this.panelNodeId
    this.openState = false
    if (!id) return
    this.stage.setSurfaceHidden(id, true)
    const nodes = this.nodes
    const record = nodes?.get(id)
    if (nodes && record && readPanelOpen(record) !== false) {
      nodes.update(id, PANEL_OWNER, { kind: PANEL_KIND, open: false } as NodeData)
    }
  }

  /** 舞台把待办面板挂进 surface 容器；关闭只隐藏，不销毁节点与 DOM。 */
  attachPanel(host: HTMLElement, node: NodeRecord): void {
    injectStyle()
    const open = readPanelOpen(node)
    if (open !== null) {
      this.panelNodeId = node.id
      this.openState = open
    }
    if (this.panel && this.panel.parentElement !== host) this.panel.remove()
    if (!this.panel) this.panel = this.createPanel()
    if (this.panel.parentElement !== host) host.append(this.panel)
    this.renderList()
    this.stage?.setSurfaceHidden(node.id, open !== true)
  }

  detachPanel(host: HTMLElement): void {
    if (this.panel?.parentElement !== host) return
    this.panel.remove()
    this.panel = null
    this.listEl = null
    this.countEl = null
  }

  focusPanel(): void {
    this.panel?.querySelector<HTMLInputElement>('.skein-todos-new')?.focus()
  }

  setSurfaceRuntime(runtime: PanelRuntime | undefined): void {
    this.stage = runtime?.stage ?? null
    this.nodes = runtime?.nodes ?? null
    if (!this.nodes) return
    const existing = this.findPanelNode()
    if (!existing) return
    this.panelNodeId = existing.id
    this.openState = readPanelOpen(existing) === true
    this.stage?.setSurfaceHidden(existing.id, !this.openState)
  }

  private renderList(): void {
    const list = this.listEl
    if (!list || !this.panel) return
    const open = this.todos.filter((todo) => !todo.done).length
    if (this.countEl) this.countEl.textContent = `${open} 项未完成 · ${this.todos.length} 项总计`
    const tabs = this.panel.querySelectorAll<HTMLButtonElement>('.skein-todos-tabs button')
    for (const tab of tabs) tab.classList.toggle('is-active', tab.dataset.filter === this.filter)
    const today = localDate()
    const visible = this.todos.filter((todo) => this.filter === 'all' || !todo.done)
    list.replaceChildren()
    if (visible.length === 0) {
      const empty = document.createElement('li')
      empty.className = 'skein-todos-empty'
      empty.textContent = this.filter === 'open' ? '没有未完成的待办' : '还没有待办'
      list.append(empty)
      return
    }
    for (const todo of visible) {
      const item = document.createElement('li')
      item.className = 'skein-todo'
      item.classList.toggle('is-done', todo.done)
      const check = document.createElement('input')
      check.type = 'checkbox'
      check.className = 'skein-todo-check'
      check.checked = todo.done
      check.setAttribute('aria-label', `${todo.done ? '标记为未完成' : '标记为完成'}：${todo.title}`)
      check.addEventListener('change', () => {
        void this.toggle(todo.id, check.checked)
      })
      const body = document.createElement('div')
      body.className = 'skein-todo-body'
      const title = document.createElement('span')
      title.className = 'skein-todo-title'
      title.textContent = todo.title
      body.append(title)
      if (todo.due) {
        const due = document.createElement('span')
        due.className = 'skein-todo-due'
        due.textContent =
          todo.due === today ? `今天 · ${todo.due}` : todo.due < today && !todo.done ? `已过期 · ${todo.due}` : todo.due
        if (todo.due === today) due.classList.add('is-today')
        if (todo.due < today && !todo.done) due.classList.add('is-overdue')
        body.append(due)
      }
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'skein-todo-delete'
      remove.textContent = '✕'
      remove.setAttribute('aria-label', `删除待办：${todo.title}`)
      remove.addEventListener('click', () => {
        void this.remove(todo.id)
      })
      item.append(check, body, remove)
      list.append(item)
    }
  }
}

const todosSurfaceRole = (service: TodosServiceImpl) => ({
  surface: {
    order: 62,
    placement: { kind: 'box', x: 320, y: 130, w: 560, h: 620 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 320,
      minH: 280,
    },
    dragHandle: '.skein-todos-head',
    applies: (node: NodeRecord) => readPanelOpen(node) !== null,
  },
  a11y: () => ({ label: '待办' }),
  mount: (node: NodeRecord, context: { element: HTMLElement }) => {
    service.attachPanel(context.element, node)
    return {
      focus: () => service.focusPanel(),
      destroy: () => service.detachPanel(context.element),
    }
  },
})

export const name = 'todos'
export const inject = ['storage', 'commands', 'screen']

export async function apply(ctx: Context): Promise<void> {
  const service = new TodosServiceImpl(ctx, ctx.storage, ctx.screen)
  await service.init()

  ctx.inject(['nodes', 'protocols', 'stage'], (sub) => {
    const nodes = (sub as unknown as { nodes: PanelNodes }).nodes
    const protocols = (sub as unknown as { protocols: PanelProtocols }).protocols
    const stage = (sub as unknown as { stage: PanelStage }).stage
    service.setSurfaceRuntime({ nodes, stage })
    sub.effect(() =>
      protocols.registerOwner({
        id: PANEL_OWNER,
        resolve: (node) => (readPanelOpen(node) !== null ? PANEL_PROTOCOL : null),
      }),
    )
    sub.effect(() =>
      protocols.registerProtocol(PANEL_OWNER, {
        id: PANEL_PROTOCOL,
        label: '待办',
        roles: { surface: todosSurfaceRole(service) },
      }),
    )
    sub.effect(() => () => service.setSurfaceRuntime(undefined))
  })

  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'todos', name: 'open' },
      () => service.open(),
      { label: '待办', icon: '✓', placement: 'topbar', order: 60, description: '待办列表' },
    ),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'todos', name: 'add' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.title !== 'string') throw new Error('todos.add 需要 { title }')
      const due = typeof record.due === 'string' ? record.due : undefined
      await service.add({ title: record.title, ...(due ? { due } : {}) })
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'todos', name: 'toggle' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('todos.toggle 需要 { id }')
      await service.toggle(record.id)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'todos', name: 'remove' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('todos.remove 需要 { id }')
      await service.remove(record.id)
    }),
  )

  // status 是可选伴侣插件；用户停用它时待办仍能独立使用。
  ctx.inject(['status'], (sub) => {
    sub.effect(() =>
      sub.status.register({
        id: 'todos',
        label: '待办',
        description: '未完成待办数量，点击打开待办面板',
        order: 30,
        render: () => {
          const element = document.createElement('button')
          element.type = 'button'
          element.className = 'skein-status-chip'
          const text = document.createElement('span')
          element.append(text)
          const update = (): void => {
            const open = service.list().filter((todo) => !todo.done).length
            const today = localDate()
            const dueToday = service
              .list()
              .filter((todo) => !todo.done && todo.due === today).length
            const overdue = service
              .list()
              .filter((todo) => !todo.done && todo.due !== undefined && todo.due < today).length
            text.textContent = open === 0 ? '待办已清空' : dueToday > 0 ? `待办 ${open} · 今天 ${dueToday}` : `待办 ${open}`
            if (overdue > 0) text.classList.add('skein-status-warning')
            else text.classList.remove('skein-status-warning')
            element.title = `${open} 项未完成${dueToday ? `，${dueToday} 项今天到期` : ''}${overdue ? `，${overdue} 项已过期` : ''}`
          }
          element.addEventListener('click', () => service.open())
          const unsubscribe = service.subscribe(update)
          update()
          return {
            element,
            update,
            dispose: () => {
              unsubscribe()
            },
          }
        },
      }),
    )
  })

  ctx.effect(() => () => {
    void service.dispose()
  })
}

export default { name, inject, apply }
