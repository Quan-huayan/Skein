import type { Context } from 'cordis'
import type { EntryDraft, EntryService } from './service.js'
import type { EntryPanel } from './panel.js'
import type { EntryPreset } from './presets.js'
import { presetDraft } from './presets.js'
import { entryPresetGrid, injectEntryStyle } from './ui.js'

interface WorkbenchPlacer {
  place(nodeId: string): unknown
}

interface Field {
  label: HTMLLabelElement
  input: HTMLInputElement
}

const field = (labelText: string, placeholder: string): Field => {
  const label = document.createElement('label')
  label.className = 'skein-field'
  const caption = document.createElement('span')
  caption.className = 'skein-field-label'
  caption.textContent = labelText
  const input = document.createElement('input')
  input.className = 'skein-input'
  input.type = 'text'
  input.placeholder = placeholder
  input.autocomplete = 'off'
  input.spellcheck = false
  label.append(caption, input)
  return { label, input }
}

const triggerOf = (args: unknown): HTMLElement | null => {
  if (!args || typeof args !== 'object') return null
  const trigger = (args as { trigger?: unknown }).trigger
  return trigger instanceof HTMLElement ? trigger : null
}

/**
 * 入口的创建界面归入口插件自己；只有 commands / workbench 同时存在时才
 * 挂命令。入口协议与 provider 本身不依赖这两个可选伴侣。
 */
export function registerEntryCreate(ctx: Context, service: EntryService, panel: EntryPanel): void {
  ctx.inject(['commands', 'workbench', 'screen'], (sub) => {
    const workbench = (sub as unknown as { workbench: WorkbenchPlacer }).workbench
    const screen = (sub as unknown as { screen: { host(): HTMLElement | null } }).screen
    const form = new EntryCreateForm(service, (id) => workbench.place(id), () => screen.host())
    sub.effect(() => () => form.dispose())
    sub.effect(() =>
      sub.commands.register(
        { plugin: 'entry', name: 'open' },
        (args) => form.toggle(triggerOf(args)),
        { label: '入口', icon: '↗', placement: 'topbar', order: 910, description: '添加入口' },
      ),
    )
    sub.effect(() =>
      sub.commands.register(
        { plugin: 'entry', name: 'panel' },
        () => panel.open(),
        { label: '入口管理', icon: '☰', placement: 'topbar', order: 905, description: '管理已放置的入口' },
      ),
    )
  })
}

class EntryCreateForm {
  private popover: HTMLElement | null = null
  private trigger: HTMLElement | null = null
  private errorEl: HTMLElement | null = null
  private readonly listeners = new AbortController()

  constructor(
    private readonly service: Pick<EntryService, 'add'>,
    private readonly place: (id: string) => void,
    private readonly host: () => HTMLElement | null,
  ) {
    if (typeof document === 'undefined') return
    const signal = this.listeners.signal
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!this.popover) return
        const target = event.target
        if (target instanceof Node && (this.popover.contains(target) || this.trigger?.contains(target))) {
          return
        }
        this.close()
      },
      { capture: true, signal },
    )
    window.addEventListener(
      'keydown',
      (event) => {
        if (!this.popover) return
        if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) {
          this.close()
        }
      },
      { signal },
    )
    window.addEventListener(
      'skein:node-popover-open',
      (event) => {
        const detail = (event as CustomEvent<{ kind?: string }>).detail
        if (detail?.kind === 'entry') return
        this.close()
      },
      { signal },
    )
    window.addEventListener(
      'skein:topbar-command',
      (event) => {
        const detail = (event as CustomEvent<{ ref?: { plugin?: string } }>).detail
        if (detail?.ref?.plugin === 'entry') return
        this.close()
      },
      { signal },
    )
  }

  toggle(trigger: HTMLElement | null): void {
    if (this.popover) {
      this.close()
      return
    }
    this.open(trigger)
  }

  /** 预设一键放置：创建入口节点并放到画布，然后收起 popover。 */
  private addPreset(preset: EntryPreset): void {
    if (!this.popover) return
    try {
      const entry = this.service.add(presetDraft(preset))
      this.place(entry.id)
      this.close()
    } catch (cause) {
      if (this.errorEl) this.errorEl.textContent = cause instanceof Error ? cause.message : String(cause)
    }
  }

  private open(trigger: HTMLElement | null): void {
    if (typeof document === 'undefined') return
    const host = this.host()
    if (!host) return
    injectEntryStyle()
    const title = field('名称（可选）', '例如：Notion')
    const url = field('地址', 'https://… 或 app://…')
    const inputs = [title.input, url.input]
    const presets = entryPresetGrid((preset) => this.addPreset(preset))
    const element = document.createElement('div')
    element.className = 'skein-popover'
    element.dataset.kind = 'entry'
    element.setAttribute('role', 'dialog')
    element.setAttribute('aria-modal', 'false')
    const titleId = 'skein-popover-entry-title'
    element.setAttribute('aria-labelledby', titleId)
    const head = document.createElement('div')
    head.className = 'skein-popover-head'
    const heading = document.createElement('div')
    heading.id = titleId
    heading.className = 'skein-popover-title'
    heading.textContent = '添加入口'
    const sub = document.createElement('div')
    sub.className = 'skein-popover-sub'
    sub.textContent = '点击入口会让系统用默认应用打开；自定义协议请写成 `app://…`。'
    head.append(heading, sub)
    const form = document.createElement('form')
    form.className = 'skein-form'
    form.append(title.label, url.label)
    const error = document.createElement('div')
    error.className = 'skein-form-error'
    error.setAttribute('role', 'status')
    this.errorEl = error
    const errorId = 'skein-popover-entry-error'
    error.id = errorId
    for (const input of inputs) input.setAttribute('aria-describedby', errorId)
    const actions = document.createElement('div')
    actions.className = 'skein-form-actions'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'skein-button'
    cancel.textContent = '取消'
    cancel.addEventListener('click', () => this.close())
    const submit = document.createElement('button')
    submit.type = 'submit'
    submit.className = 'skein-button primary'
    submit.textContent = '添加入口'
    actions.append(cancel, submit)
    form.append(error, actions)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      for (const input of inputs) input.setCustomValidity('')
      error.textContent = ''
      try {
        const draft: EntryDraft = { action: { kind: 'url', url: url.input.value.trim() } }
        const name = title.input.value.trim()
        if (name) draft.title = name
        const entry = this.service.add(draft)
        this.place(entry.id)
        this.close()
      } catch (cause) {
        error.textContent = cause instanceof Error ? cause.message : String(cause)
        inputs[0]?.focus()
      }
    })
    element.append(head, presets, form)
    this.close()
    window.dispatchEvent(new CustomEvent('skein:node-popover-open', { detail: { kind: 'entry' } }))
    this.popover = element
    this.trigger = trigger
    element.style.pointerEvents = 'auto'
    host.appendChild(element)
    trigger?.setAttribute('aria-expanded', 'true')
    inputs[0]?.focus()
  }

  dispose(): void {
    this.close()
    this.listeners.abort()
  }

  close(): void {
    if (!this.popover) return
    this.popover.remove()
    this.popover = null
    this.trigger?.setAttribute('aria-expanded', 'false')
    this.trigger = null
  }
}
