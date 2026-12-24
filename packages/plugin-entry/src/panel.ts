import type { NodeData, NodeId, NodeRecord } from '@skein/protocol'
import type { NodeProtocolRole, ProtocolRenderContext } from '@skein/plugin-protocols'
import type { EntryDraft, EntryPatch, EntryService, EntryTone, EntryView } from './service.js'
import { ENTRY_OWNER, ENTRY_TONES, URL_PROVIDER_KIND } from './service.js'
import { presetDraft } from './presets.js'
import { entryPresetGrid, injectEntryStyle } from './ui.js'

export const ENTRY_PANEL_KIND = 'entry-panel'
export const ENTRY_PANEL_ID = 'entry-panel'
export const ENTRY_PANEL_PROTOCOL = 'entry-panel'

export interface PanelNodes {
  get(id: NodeId): NodeRecord | null
  list(owner: string): NodeRecord[]
  spawn(owner: string, data: NodeData, options?: { id?: NodeId }): NodeRecord
  update(id: NodeId, owner: string, data: NodeData): NodeRecord
}

export interface PanelStage {
  readonly isMounted: boolean
  setSurfaceHidden(nodeId: NodeId, hidden: boolean): void
  refresh(): void
}

export interface PanelRuntime {
  nodes: PanelNodes
  stage: PanelStage
}

/** 管理面板节点只存 owner=entry / data.kind=entry-panel / open。 */
export const readPanelOpen = (record: NodeRecord | null | undefined): boolean | null => {
  if (!record || record.owner !== ENTRY_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as { kind?: unknown; open?: unknown }
  if (data.kind !== ENTRY_PANEL_KIND) return null
  return data.open === true
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const TONE_LABELS: Record<EntryTone, string> = {
  accent: '强调',
  violet: '紫',
  blue: '蓝',
  green: '绿',
  amber: '琥珀',
  rose: '玫红',
  slate: '灰蓝',
  cyan: '青',
}

const targetOf = (view: EntryView): string =>
  view.action.kind === URL_PROVIDER_KIND && typeof view.action.url === 'string' ? String(view.action.url) : ''

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const CONFIRM_TIMEOUT = 3000

/**
 * 入口管理面板：列出 / 打开 / 编辑 / 删除入口节点。
 *
 * 作为 stage surface 节点（owner `entry`、protocol `entry-panel`、
 * data `{ kind: 'entry-panel', open }`）。
 */
export class EntryPanel {
  private panel: HTMLElement | null = null
  private listEl: HTMLElement | null = null
  private statusEl: HTMLElement | null = null
  private errorEl: HTMLElement | null = null
  private formTitleEl: HTMLElement | null = null
  private titleInput: HTMLInputElement | null = null
  private iconInput: HTMLInputElement | null = null
  private toneSelect: HTMLSelectElement | null = null
  private targetInput: HTMLInputElement | null = null
  private descriptionInput: HTMLInputElement | null = null
  private submitButton: HTMLButtonElement | null = null
  private cancelEditButton: HTMLButtonElement | null = null
  private editingId: NodeId | null = null
  private confirmingId: NodeId | null = null
  private confirmingTimer: ReturnType<typeof setTimeout> | null = null
  private placer: ((id: string) => void) | null = null
  private stage: PanelStage | null = null
  private nodes: PanelNodes | null = null
  private panelNodeId: NodeId | null = null
  private openState = false

  constructor(private readonly service: EntryService) {}

  get isOpen(): boolean {
    return this.openState
  }

  /** workbench 可选；没有工作台时创建入口只落节点，不放置。 */
  setPlacer(placer: ((id: string) => void) | null): void {
    this.placer = placer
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

  open(): void {
    if (!this.stage?.isMounted || !this.nodes) return
    this.openSurface()
  }

  close(): void {
    if (!this.stage) return
    const id = this.panelNodeId
    this.openState = false
    if (!id) return
    this.stage.setSurfaceHidden(id, true)
    const nodes = this.nodes
    const record = nodes?.get(id)
    if (nodes && record && readPanelOpen(record) !== false) {
      nodes.update(id, ENTRY_OWNER, { kind: ENTRY_PANEL_KIND, open: false } as NodeData)
    }
  }

  /** 工作区里新增 / 删除入口时，面板若开着就刷新列表。 */
  refresh(): void {
    if (!this.panel) return
    this.renderList()
  }

  /** 插件卸载：surface 节点与 DOM 交给舞台。 */
  teardown(): void {
    if (this.confirmingTimer) clearTimeout(this.confirmingTimer)
    this.confirmingTimer = null
  }

  private findPanelNode(): NodeRecord | null {
    const nodes = this.nodes
    if (!nodes) return null
    for (const record of nodes.list(ENTRY_OWNER)) {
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
      const id = nodes.get(ENTRY_PANEL_ID) ? undefined : ENTRY_PANEL_ID
      record = nodes.spawn(ENTRY_OWNER, { kind: ENTRY_PANEL_KIND, open } as NodeData, id ? { id } : undefined)
    } else if (readPanelOpen(record) !== open) {
      record = nodes.update(record.id, ENTRY_OWNER, { kind: ENTRY_PANEL_KIND, open } as NodeData)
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
    this.renderList()
    this.focusForm()
  }

  /** 舞台把管理面板挂进 surface 容器；关闭只隐藏，不销毁节点与 DOM。 */
  attachPanel(host: HTMLElement, node: NodeRecord): void {
    injectEntryStyle()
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
    this.statusEl = null
    this.errorEl = null
    this.formTitleEl = null
    this.titleInput = null
    this.iconInput = null
    this.toneSelect = null
    this.targetInput = null
    this.descriptionInput = null
    this.submitButton = null
    this.cancelEditButton = null
    if (this.confirmingTimer) clearTimeout(this.confirmingTimer)
    this.confirmingTimer = null
    this.confirmingId = null
  }

  focusPanel(): void {
    this.focusForm()
  }

  private focusForm(): void {
    if (this.editingId) {
      this.titleInput?.focus()
      return
    }
    this.targetInput?.focus()
  }

  // ---- DOM ----

  private createPanel(): HTMLElement {
    injectEntryStyle()
    const panel = element('section', 'skein-entry-hub')
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', '入口')
    panel.tabIndex = -1
    this.panel = panel
    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      this.close()
    })

    const head = element('header', 'skein-entry-hub-head')
    const heading = element('div', '')
    const title = element('h2', 'skein-entry-hub-title', '入口')
    const sub = element(
      'p',
      'skein-entry-hub-sub',
      '把别的软件接进画布：URL、Deep Link，以及插件注册的入口。',
    )
    heading.append(title, sub)
    const close = element('button', 'skein-entry-hub-close', '✕')
    close.type = 'button'
    close.setAttribute('aria-label', '关闭入口面板')
    close.addEventListener('click', () => this.close())
    head.append(heading, close)

    const body = element('div', 'skein-entry-hub-body')
    body.append(this.buildPresets(), this.buildForm(), this.buildEntries())

    const foot = element('footer', 'skein-entry-hub-foot')
    const hint = element('p', 'skein-entry-hub-hint', '入口和笔记一样是节点：可以拖动、连线，拖进顶栏会变成按钮。')
    const status = element('span', 'skein-entry-hub-status')
    status.setAttribute('aria-live', 'polite')
    this.statusEl = status
    foot.append(hint, status)

    panel.append(head, body, foot)
    this.resetEditing()
    return panel
  }

  private buildPresets(): HTMLElement {
    const section = element('section', 'skein-entry-hub-section')
    const title = element('h3', 'skein-entry-hub-section-title', '常用软件')
    const desc = element(
      'p',
      'skein-entry-hub-section-desc',
      '点一下直接把入口放到画布中央；具体项目地址可以放上去后再编辑。',
    )
    const grid = entryPresetGrid((preset) => {
      this.addDraft(presetDraft(preset))
    })
    section.append(title, desc, grid)
    return section
  }

  private buildForm(): HTMLElement {
    const section = element('section', 'skein-entry-hub-section')
    const title = element('h3', 'skein-entry-hub-section-title', '自定义入口')
    this.formTitleEl = title
    const form = element('form', 'skein-entry-hub-form')
    form.autocomplete = 'off'

    const row = element('div', 'skein-entry-hub-form-row')
    const titleField = this.buildField('名称', this.buildInput('入口名称', '留空用域名', 80))
    const iconField = this.buildField('图标', this.buildInput('入口图标', '↗', 2))
    const toneField = this.buildField('色调', this.buildToneSelect())
    row.append(titleField, iconField, toneField)

    const targetField = this.buildField('地址', this.buildTargetInput())
    const descriptionField = this.buildField('说明（可选）', this.buildInput('入口说明', '这个入口通向哪里', 200))

    const error = element('div', 'skein-entry-hub-error')
    error.setAttribute('role', 'alert')
    this.errorEl = error

    const actions = element('div', 'skein-entry-hub-form-actions')
    const cancel = element('button', 'skein-entry-hub-button', '取消')
    cancel.type = 'button'
    cancel.hidden = true
    cancel.addEventListener('click', () => {
      this.resetEditing()
      this.say('')
      this.focusForm()
      this.renderList()
    })
    const submit = element('button', 'skein-entry-hub-button is-primary', '做成节点')
    submit.type = 'submit'
    this.submitButton = submit
    this.cancelEditButton = cancel
    actions.append(cancel, submit)

    form.append(row, targetField, descriptionField, error, actions)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      this.submitForm()
    })
    section.append(title, form)
    return section
  }

  private buildField(labelText: string, control: HTMLElement): HTMLElement {
    const field = element('label', 'skein-entry-hub-field')
    const caption = element('span', 'skein-entry-hub-field-label', labelText)
    field.append(caption, control)
    return field
  }

  private buildInput(label: string, placeholder: string, maxLength: number): HTMLInputElement {
    const input = document.createElement('input')
    input.type = 'text'
    input.placeholder = placeholder
    input.maxLength = maxLength
    input.setAttribute('aria-label', label)
    return input
  }

  private buildTargetInput(): HTMLInputElement {
    const input = this.buildInput('入口地址', 'https://… 或 notion://…', 2048)
    input.inputMode = 'url'
    input.spellcheck = false
    this.targetInput = input
    return input
  }

  private buildToneSelect(): HTMLSelectElement {
    const select = document.createElement('select')
    select.className = 'skein-entry-hub-select'
    select.setAttribute('aria-label', '入口色调')
    for (const tone of ENTRY_TONES) {
      const option = document.createElement('option')
      option.value = tone
      option.textContent = TONE_LABELS[tone]
      select.append(option)
    }
    select.value = 'accent'
    this.toneSelect = select
    return select
  }

  private buildEntries(): HTMLElement {
    const section = element('section', 'skein-entry-hub-section')
    const title = element('h3', 'skein-entry-hub-section-title', '已放置')
    const list = element('div', 'skein-entry-hub-list')
    this.listEl = list
    section.append(title, list)
    return section
  }

  private renderList(): void {
    const list = this.listEl
    if (!list) return
    list.replaceChildren()
    const entries = this.service.list()
    if (entries.length === 0) {
      list.append(
        element(
          'div',
          'skein-entry-hub-empty',
          '还没有入口。点上面的常用软件，或者填一个自己的 URL / Deep Link。',
        ),
      )
      return
    }
    const providers = new Map(this.service.providers().map((provider) => [provider.kind, provider.label]))
    for (const entry of entries) list.append(this.buildItem(entry, providers.get(entry.action.kind) ?? entry.action.kind))
  }

  private buildItem(entry: EntryView, providerLabel: string): HTMLElement {
    const item = element('article', 'skein-entry-hub-item')
    item.dataset.entryId = entry.id

    const icon = element('span', 'skein-entry-hub-item-icon', entry.icon)
    icon.dataset.tone = entry.tone
    icon.setAttribute('aria-hidden', 'true')

    const main = element('div', 'skein-entry-hub-item-main')
    const title = element('div', 'skein-entry-hub-item-title', entry.title)
    const metaText = [entry.host || providerLabel, entry.description].filter(Boolean).join(' · ')
    main.append(title, element('div', 'skein-entry-hub-item-meta', metaText || '外部入口'))
    const target = targetOf(entry)
    if (target) main.append(element('div', 'skein-entry-hub-item-target', target))

    const actions = element('div', 'skein-entry-hub-item-actions')
    const open = element('button', 'skein-entry-hub-button', '打开')
    open.type = 'button'
    open.setAttribute('aria-label', `打开入口：${entry.title}`)
    open.addEventListener('click', () => {
      void this.openEntry(entry)
    })
    const edit = element('button', 'skein-entry-hub-button', '编辑')
    edit.type = 'button'
    edit.setAttribute('aria-label', `编辑入口：${entry.title}`)
    edit.addEventListener('click', () => this.beginEdit(entry))
    const remove = element('button', 'skein-entry-hub-button', this.confirmingId === entry.id ? '确认移除' : '移除')
    remove.type = 'button'
    remove.setAttribute('aria-label', `移除入口：${entry.title}`)
    remove.classList.toggle('is-danger', this.confirmingId === entry.id)
    remove.addEventListener('click', () => this.removeEntry(entry))
    actions.append(open, edit, remove)

    item.append(icon, main, actions)
    return item
  }

  // ---- 行为 ----

  private say(message: string): void {
    if (this.statusEl) this.statusEl.textContent = message
  }

  private fail(error: unknown): void {
    if (this.errorEl) this.errorEl.textContent = errorText(error)
  }

  private addDraft(draft: EntryDraft): void {
    try {
      const entry = this.service.add(draft)
      this.placer?.(entry.id)
      this.say('已放到画布')
      this.close()
    } catch (error) {
      this.fail(error)
    }
  }

  private submitForm(): void {
    const title = this.titleInput?.value.trim() ?? ''
    const icon = this.iconInput?.value.trim() ?? ''
    const tone = (this.toneSelect?.value ?? 'accent') as EntryTone
    const target = this.targetInput?.value.trim() ?? ''
    const description = this.descriptionInput?.value.trim() ?? ''

    if (this.editingId) {
      const id = this.editingId
      const current = this.service.get(id)
      if (!current) {
        this.fail('入口不存在')
        this.resetEditing()
        this.renderList()
        return
      }
      const patch: EntryPatch = { icon, tone, ...(description ? { description } : { description: '' }) }
      if (title && title !== current.title) patch.title = title
      if (current.action.kind === URL_PROVIDER_KIND) {
        if (!target) {
          this.fail('地址不能为空')
          return
        }
        patch.action = { kind: URL_PROVIDER_KIND, url: target }
      }
      try {
        this.service.update(id, patch)
        this.say('已更新入口')
        this.resetEditing()
        this.renderList()
        this.focusForm()
      } catch (error) {
        this.fail(error)
      }
      return
    }

    if (!target) {
      this.fail('地址不能为空')
      return
    }
    const draft: EntryDraft = { icon, tone, action: { kind: URL_PROVIDER_KIND, url: target } }
    if (title) draft.title = title
    if (description) draft.description = description
    this.addDraft(draft)
  }

  private beginEdit(entry: EntryView): void {
    this.editingId = entry.id
    this.confirmingId = null
    if (this.confirmingTimer) clearTimeout(this.confirmingTimer)
    this.confirmingTimer = null
    if (this.formTitleEl) this.formTitleEl.textContent = '编辑入口'
    if (this.submitButton) this.submitButton.textContent = '保存修改'
    if (this.cancelEditButton) this.cancelEditButton.hidden = false
    if (this.titleInput) this.titleInput.value = entry.title
    if (this.iconInput) this.iconInput.value = entry.icon
    if (this.toneSelect) this.toneSelect.value = entry.tone
    if (this.targetInput) this.targetInput.value = targetOf(entry)
    if (this.descriptionInput) this.descriptionInput.value = entry.description
    this.fail('')
    this.say('')
    this.renderList()
    this.titleInput?.focus()
  }

  private resetEditing(): void {
    this.editingId = null
    this.confirmingId = null
    if (this.confirmingTimer) clearTimeout(this.confirmingTimer)
    this.confirmingTimer = null
    if (this.formTitleEl) this.formTitleEl.textContent = '自定义入口'
    if (this.submitButton) this.submitButton.textContent = '做成节点'
    if (this.cancelEditButton) this.cancelEditButton.hidden = true
    if (this.titleInput) this.titleInput.value = ''
    if (this.iconInput) this.iconInput.value = ''
    if (this.toneSelect) this.toneSelect.value = 'accent'
    if (this.targetInput) this.targetInput.value = ''
    if (this.descriptionInput) this.descriptionInput.value = ''
    if (this.errorEl) this.errorEl.textContent = ''
  }

  private async openEntry(entry: EntryView): Promise<void> {
    try {
      await this.service.open(entry.id)
      this.say('')
      this.close()
    } catch (error) {
      this.fail(error)
    }
  }

  private removeEntry(entry: EntryView): void {
    if (this.confirmingId !== entry.id) {
      this.confirmingId = entry.id
      if (this.confirmingTimer) clearTimeout(this.confirmingTimer)
      this.confirmingTimer = setTimeout(() => {
        this.confirmingTimer = null
        this.confirmingId = null
        this.renderList()
      }, CONFIRM_TIMEOUT)
      this.renderList()
      return
    }
    this.confirmingId = null
    if (this.confirmingTimer) clearTimeout(this.confirmingTimer)
    this.confirmingTimer = null
    try {
      const removed = this.service.remove(entry.id)
      if (removed) {
        if (this.editingId === entry.id) this.resetEditing()
        this.say('已移除入口')
      }
      this.renderList()
    } catch (error) {
      this.fail(error)
    }
  }
}

/** surface role：几何 / 显隐归舞台，DOM 归面板。 */
export const entryPanelSurfaceRole = (
  panel: EntryPanel,
): Pick<NodeProtocolRole, 'surface' | 'a11y' | 'mount'> => ({
  surface: {
    order: 61,
    placement: { kind: 'box', x: 300, y: 110, w: 640, h: 660 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 360,
      minH: 320,
    },
    dragHandle: '.skein-entry-hub-head',
    applies: (node: NodeRecord) => readPanelOpen(node) !== null,
  },
  a11y: () => ({ label: '入口' }),
  mount: (node: NodeRecord, context: ProtocolRenderContext) => {
    panel.attachPanel(context.element, node)
    return {
      focus: () => panel.focusPanel(),
      destroy: () => panel.detachPanel(context.element),
    }
  },
})
