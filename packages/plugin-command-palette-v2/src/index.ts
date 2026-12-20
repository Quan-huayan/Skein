import type { CommandContributionEntry } from '@skein/protocol'
import type { Context } from 'cordis'

const STYLE_ID = 'skein-command-palette-style'
const CSS = `
.skein-command-palette-backdrop { position: fixed; inset: 0; z-index: 1500; display: flex; align-items: flex-start;
  justify-content: center; padding: clamp(56px, 12vh, 120px) 16px 16px; background: var(--skein-bg-veil);
  backdrop-filter: blur(8px) saturate(115%); -webkit-backdrop-filter: blur(8px) saturate(115%); }
.skein-command-palette { display: flex; flex-direction: column; width: min(640px, 100%); max-height: min(620px, 74vh);
  overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: 16px; box-shadow: 0 28px 90px rgba(0,0,0,.32), 0 2px 8px rgba(0,0,0,.12);
  font: var(--skein-ui-size)/1.5 var(--skein-font-ui); animation: skein-cmd-in .14s cubic-bezier(.2,.8,.2,1); }
@keyframes skein-cmd-in { from { opacity: 0; transform: translateY(-8px) scale(.985); } }
.skein-command-palette-head { display: flex; align-items: center; gap: 12px; flex: none; min-height: 58px;
  padding: 0 14px 0 18px; border-bottom: 1px solid var(--skein-border); }
.skein-command-palette-icon { flex: none; color: var(--skein-text-muted); font: 18px/1 var(--skein-font-mono); }
.skein-command-palette-input { flex: 1; min-width: 0; height: 56px; color: var(--skein-text); background: none;
  border: 0; outline: none; font: 16px/1.4 var(--skein-font-ui); }
.skein-command-palette-input::placeholder { color: var(--skein-text-faint); }
.skein-command-palette-input:focus, .skein-command-palette-input:focus-visible { outline: none; }
.skein-command-palette-kbd { flex: none; color: var(--skein-text-faint); background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: 6px; padding: 3px 7px; font: 10px/1.35 var(--skein-font-mono); }
.skein-command-palette-list { flex: 1; min-height: 0; overflow: auto; padding: 8px; overscroll-behavior: contain; }
.skein-command-palette-item { display: grid; grid-template-columns: 28px minmax(0, 1fr) auto 18px; align-items: center; gap: 10px;
  width: 100%; padding: 9px 12px; text-align: left; color: inherit; background: none; border: 1px solid transparent;
  border-radius: 10px; cursor: pointer; font: inherit; }
.skein-command-palette-item:hover { background: var(--skein-bg-hover); }
.skein-command-palette-item.is-active { background: var(--skein-bg-elevated); border-color: var(--skein-border);
  box-shadow: inset 2px 0 0 var(--skein-accent); }
.skein-command-palette-item-icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px;
  color: var(--skein-text-faint); background: var(--skein-bg-alt); border: 1px solid var(--skein-border);
  border-radius: 8px; font: 14px/1 var(--skein-font-ui); }
.skein-command-palette-item.is-active .skein-command-palette-item-icon { color: var(--skein-accent);
  border-color: var(--skein-accent-line); background: var(--skein-accent-soft); }
.skein-command-palette-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.skein-command-palette-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--skein-text);
  font-size: 13px; font-weight: 600; }
.skein-command-palette-desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--skein-text-muted);
  font-size: 11.5px; }
.skein-command-palette-ref { color: var(--skein-text-faint); font: 10px/1.4 var(--skein-font-mono); white-space: nowrap; }
.skein-command-palette-enter { color: var(--skein-accent); font: 13px/1 var(--skein-font-mono); opacity: 0; }
.skein-command-palette-item.is-active .skein-command-palette-enter { opacity: .9; }
.skein-command-palette-empty { padding: 36px 18px 42px; text-align: center; color: var(--skein-text-faint); font-size: 12.5px; }
.skein-command-palette-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex: none;
  padding: 8px 16px; border-top: 1px solid var(--skein-border); color: var(--skein-text-faint); font-size: 10.5px; }
.skein-command-palette-hint { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.skein-command-palette-hint kbd { color: var(--skein-text-muted); background: var(--skein-bg-alt); border: 1px solid var(--skein-border);
  border-radius: 4px; padding: 1px 5px; font: 10px/1.3 var(--skein-font-mono); }
.skein-command-palette-hint i { font-style: normal; margin: 0 2px; color: var(--skein-text-faint); }
@media (max-width: 640px) {
  .skein-command-palette-backdrop { padding: 8vh 10px 10px; }
  .skein-command-palette-hint { display: none; }
}
@media (prefers-reduced-motion: reduce) { .skein-command-palette { animation: none; } }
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

const textOf = (entry: CommandContributionEntry): string =>
  `${entry.contribution.label} ${entry.contribution.description ?? ''} ${entry.ref.plugin} ${entry.ref.name}`.toLowerCase()

class CommandPalette {
  private overlay: HTMLElement | null = null
  private input: HTMLInputElement | null = null
  private list: HTMLElement | null = null
  private entries: CommandContributionEntry[] = []
  private filtered: CommandContributionEntry[] = []
  private active = 0

  constructor(private readonly ctx: Context) {}

  open(): void {
    if (typeof document === 'undefined') return
    injectStyle()
    if (this.overlay) {
      this.input?.focus()
      this.input?.select()
      return
    }
    const backdrop = document.createElement('div')
    backdrop.className = 'skein-command-palette-backdrop'
    const panel = document.createElement('section')
    panel.className = 'skein-command-palette'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-modal', 'true')
    panel.setAttribute('aria-label', '命令面板')
    const head = document.createElement('div')
    head.className = 'skein-command-palette-head'
    const icon = document.createElement('span')
    icon.className = 'skein-command-palette-icon'
    icon.textContent = '⌘'
    icon.setAttribute('aria-hidden', 'true')
    const input = document.createElement('input')
    input.className = 'skein-command-palette-input'
    input.type = 'text'
    input.placeholder = '搜索命令…'
    input.autocomplete = 'off'
    input.spellcheck = false
    input.setAttribute('aria-label', '搜索命令')
    input.setAttribute('aria-controls', 'skein-command-palette-list')
    input.setAttribute('aria-autocomplete', 'list')
    const kbd = document.createElement('span')
    kbd.className = 'skein-command-palette-kbd'
    kbd.textContent = 'esc'
    head.append(icon, input, kbd)

    const list = document.createElement('div')
    list.className = 'skein-command-palette-list'
    list.id = 'skein-command-palette-list'
    list.setAttribute('role', 'listbox')
    list.setAttribute('aria-label', '命令')
    const footer = document.createElement('div')
    footer.className = 'skein-command-palette-foot'
    const status = document.createElement('span')
    const hint = document.createElement('span')
    hint.className = 'skein-command-palette-hint'
    const chip = (text: string): HTMLElement => {
      const element = document.createElement('kbd')
      element.textContent = text
      return element
    }
    const word = (text: string): HTMLElement => {
      const element = document.createElement('i')
      element.textContent = text
      return element
    }
    hint.append(chip('↑'), chip('↓'), word('选择'), chip('↵'), word('运行'), chip('esc'), word('关闭'))
    footer.append(status, hint)
    panel.append(head, list, footer)
    backdrop.appendChild(panel)
    document.body.appendChild(backdrop)
    this.overlay = backdrop
    this.input = input
    this.list = list
    this.entries = this.ctx.commands
      .contributions()
      .sort((a, b) => (a.contribution.order ?? 100) - (b.contribution.order ?? 100) || a.contribution.label.localeCompare(b.contribution.label, 'zh'))
    this.active = 0
    input.addEventListener('input', () => this.render())
    input.addEventListener('keydown', (event) => this.onKey(event))
    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop) this.close()
    })
    document.addEventListener('keydown', this.onDocumentKey)
    input.focus()
    this.render()
  }

  close(): void {
    this.overlay?.remove()
    this.overlay = null
    this.input = null
    this.list = null
    this.filtered = []
    this.active = 0
    if (typeof document !== 'undefined') document.removeEventListener('keydown', this.onDocumentKey)
  }

  private readonly onDocumentKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') this.close()
  }

  private render(): void {
    const list = this.list
    if (!list) return
    const query = (this.input?.value ?? '').trim().toLowerCase()
    this.filtered = this.entries.filter((entry) => !query || textOf(entry).includes(query))
    this.active = Math.min(this.active, Math.max(0, this.filtered.length - 1))
    list.replaceChildren()
    const status = this.overlay?.querySelector<HTMLElement>('.skein-command-palette-foot > span')
    if (status) status.textContent = query ? `${this.filtered.length} 条结果` : `${this.entries.length} 个命令`
    if (this.filtered.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-command-palette-empty'
      empty.textContent = '没有匹配的命令。'
      list.appendChild(empty)
      return
    }
    this.filtered.forEach((entry, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.id = `skein-command-palette-item-${index}`
      button.className = `skein-command-palette-item${index === this.active ? ' is-active' : ''}`
      button.setAttribute('role', 'option')
      button.setAttribute('aria-selected', String(index === this.active))
      button.addEventListener('pointerenter', () => {
        if (this.active === index) return
        this.active = index
        this.render()
      })
      button.addEventListener('click', () => this.run(entry))
      const icon = document.createElement('span')
      icon.className = 'skein-command-palette-item-icon'
      icon.textContent = entry.contribution.icon ?? '⌘'
      icon.setAttribute('aria-hidden', 'true')
      const copy = document.createElement('span')
      copy.className = 'skein-command-palette-copy'
      const label = document.createElement('span')
      label.className = 'skein-command-palette-label'
      label.textContent = entry.contribution.label
      const desc = document.createElement('span')
      desc.className = 'skein-command-palette-desc'
      desc.textContent = entry.contribution.description ?? `${entry.ref.plugin} / ${entry.ref.name}`
      copy.append(label, desc)
      const ref = document.createElement('span')
      ref.className = 'skein-command-palette-ref'
      ref.textContent = `${entry.ref.plugin}/${entry.ref.name}`
      const enter = document.createElement('span')
      enter.className = 'skein-command-palette-enter'
      enter.textContent = '↵'
      button.append(icon, copy, ref, enter)
      list.appendChild(button)
    })
    this.input?.setAttribute('aria-activedescendant', `skein-command-palette-item-${this.active}`)
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (this.filtered.length > 0) {
        this.active = (this.active + 1) % this.filtered.length
        this.render()
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (this.filtered.length > 0) {
        this.active = (this.active - 1 + this.filtered.length) % this.filtered.length
        this.render()
      }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const entry = this.filtered[this.active]
      if (entry) this.run(entry)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      this.close()
    }
  }

  private run(entry: CommandContributionEntry): void {
    this.close()
    void this.ctx.commands.run(entry.ref).catch((error: unknown) => {
      this.ctx.logger.warn('命令面板运行失败', error)
    })
  }
}

export const name = 'command-palette'
export const inject = ['commands']

export function apply(ctx: Context): void {
  injectStyle()
  const palette = new CommandPalette(ctx)
  ctx.effect(() => () => palette.close())
  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'commands', name: 'palette' },
      () => palette.open(),
      { label: '命令', icon: '⌘', placement: 'topbar', order: 25, description: '命令面板（Ctrl/⌘+Shift+P）' },
    ),
  )
  if (typeof document !== 'undefined') {
    ctx.effect(() => {
      const onKey = (event: KeyboardEvent): void => {
        if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.key.toLowerCase() !== 'p') return
        event.preventDefault()
        palette.open()
      }
      document.addEventListener('keydown', onKey)
      return () => document.removeEventListener('keydown', onKey)
    })
  }
}

export default { name, inject, apply }
