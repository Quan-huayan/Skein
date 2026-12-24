import type { Context } from 'cordis'

interface LabelCreator {
  create(text: string, options?: { note?: string }): { id: string }
}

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
 * 标签的创建界面归标签插件自己。命令只在 commands / workbench 同时可用时
 * 挂载；标签协议本身不依赖这两个可选伴侣。
 */
export function registerLabelCreate(ctx: Context, service: LabelCreator): void {
  ctx.inject(['commands', 'workbench', 'screen'], (sub) => {
    const workbench = (sub as unknown as { workbench: WorkbenchPlacer }).workbench
    const screen = (sub as unknown as { screen: { host(): HTMLElement | null } }).screen
    const form = new LabelCreateForm(service, (id) => workbench.place(id), () => screen.host())
    sub.effect(() => () => form.dispose())
    sub.effect(() =>
      sub.commands.register(
        { plugin: 'label', name: 'open' },
        (args) => form.toggle(triggerOf(args)),
        { label: '标签', icon: '＋', placement: 'topbar', order: 900, description: '新建标签' },
      ),
    )
  })
}

class LabelCreateForm {
  private popover: HTMLElement | null = null
  private trigger: HTMLElement | null = null
  private readonly listeners = new AbortController()

  constructor(
    private readonly service: LabelCreator,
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
        if (detail?.kind === 'label') return
        this.close()
      },
      { signal },
    )
    window.addEventListener(
      'skein:topbar-command',
      (event) => {
        const detail = (event as CustomEvent<{ ref?: { plugin?: string } }>).detail
        if (detail?.ref?.plugin === 'label') return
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

  private open(trigger: HTMLElement | null): void {
    if (typeof document === 'undefined') return
    const host = this.host()
    if (!host) return
    const text = field('标签文字', '例如：导数')
    const note = field('说明文件（可选）', 'notes/welcome.md')
    const inputs = [text.input, note.input]
    const element = document.createElement('div')
    element.className = 'skein-popover'
    element.dataset.kind = 'label'
    element.setAttribute('role', 'dialog')
    element.setAttribute('aria-modal', 'false')
    const titleId = 'skein-popover-label-title'
    element.setAttribute('aria-labelledby', titleId)
    const head = document.createElement('div')
    head.className = 'skein-popover-head'
    const heading = document.createElement('div')
    heading.id = titleId
    heading.className = 'skein-popover-title'
    heading.textContent = '新建标签'
    const sub = document.createElement('div')
    sub.className = 'skein-popover-sub'
    sub.textContent = '标签节点只存文字；说明是可选的 vault Markdown 引用。'
    head.append(heading, sub)
    const form = document.createElement('form')
    form.className = 'skein-form'
    form.append(text.label, note.label)
    const error = document.createElement('div')
    error.className = 'skein-form-error'
    error.setAttribute('role', 'status')
    const errorId = 'skein-popover-label-error'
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
    submit.textContent = '创建标签'
    actions.append(cancel, submit)
    form.append(error, actions)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      for (const input of inputs) input.setCustomValidity('')
      error.textContent = ''
      try {
        const value = text.input.value.trim()
        if (!value) {
          text.input.focus()
          throw new Error('请输入标签文字')
        }
        const notePath = note.input.value.trim()
        const label = this.service.create(value, notePath ? { note: notePath } : {})
        this.place(label.id)
        this.close()
      } catch (cause) {
        error.textContent = cause instanceof Error ? cause.message : String(cause)
        inputs[0]?.focus()
      }
    })
    element.append(head, form)
    this.close()
    window.dispatchEvent(new CustomEvent('skein:node-popover-open', { detail: { kind: 'label' } }))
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
