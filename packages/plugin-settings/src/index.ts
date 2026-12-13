import { Service, type Context } from 'cordis'
import type { Screen, ScreenOverlay, SettingItem, SettingSection, Settings } from '@skein/protocol'

const VALUES_KEY = 'values'
const STYLE_ID = 'skein-settings-style'
const CSS = `
.skein-settings-backdrop { position: fixed; inset: 0; z-index: 1200; display: flex; align-items: center;
  justify-content: center; background: rgba(0,0,0,.5); backdrop-filter: blur(2px); }
.skein-settings { display: flex; flex-direction: column; width: min(860px, 92vw); height: min(640px, 84vh);
  background: var(--skein-bg-secondary); color: var(--skein-text);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.5 var(--skein-font-ui); overflow: hidden; }
.skein-settings:focus { outline: none; }
.skein-settings-head { display: flex; align-items: center; justify-content: space-between;
  flex: none; padding: 14px 18px; border-bottom: 1px solid var(--skein-border); }
.skein-settings-head h2 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.skein-settings-head button { color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); padding: 5px 11px;
  font-size: 12px; cursor: pointer; }
.skein-settings-head button:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-settings-main { display: flex; flex: 1; min-height: 0; }
.skein-settings-nav { flex: none; width: 210px; padding: 10px 8px; overflow: auto;
  border-right: 1px solid var(--skein-border); background: var(--skein-bg-alt); }
.skein-settings-nav button { display: block; width: 100%; text-align: left; padding: 8px 10px;
  margin: 1px 0; color: var(--skein-text-muted); background: transparent; border: 0;
  border-radius: var(--skein-radius-s); font: 13px/1.35 var(--skein-font-ui); cursor: pointer; }
.skein-settings-nav button:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-settings-nav button.is-active { color: var(--skein-text); background: var(--skein-bg-elevated); font-weight: 600; }
.skein-settings-body { flex: 1; min-width: 0; overflow: auto; padding: 8px 22px 24px; }
.skein-settings-section { padding: 12px 0; border-bottom: 1px solid var(--skein-border); }
.skein-settings-section:last-child { border-bottom: 0; }
.skein-settings-section h3 { margin: 8px 0 4px; color: var(--skein-text); font-size: 14px; font-weight: 650; }
.skein-settings-row { display: flex; align-items: center; justify-content: space-between; gap: 22px;
  padding: 10px 0; cursor: pointer; }
.skein-settings-row + .skein-settings-row { border-top: 1px solid var(--skein-border); }
.skein-settings-copy { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.skein-settings-label { color: var(--skein-text); font-size: 13px; }
.skein-settings-desc { color: var(--skein-text-muted); font-size: 11.5px; line-height: 1.45; }
.skein-settings-check { width: 16px; height: 16px; accent-color: var(--skein-accent); cursor: pointer; }
.skein-settings-input { width: 170px; color: var(--skein-text); background: var(--skein-bg-input);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-s); padding: 5px 8px;
  font: 12px/1.4 var(--skein-font-mono); }
.skein-settings-input:focus { outline: none; border-color: var(--skein-accent); box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-settings-select { max-width: 190px; color: var(--skein-text); background: var(--skein-bg-input);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-s); padding: 5px 7px;
  font: 12px/1.4 var(--skein-font-ui); }
.skein-settings-select:focus { outline: none; border-color: var(--skein-accent); }
.skein-settings-control { display: flex; align-items: center; gap: 8px; }
.skein-settings-button { color: var(--skein-danger); background: var(--skein-danger-soft);
  border: 1px solid var(--skein-danger); border-radius: var(--skein-radius-s); padding: 5px 11px;
  font: 12px/1.2 var(--skein-font-ui); cursor: pointer; opacity: .9; }
.skein-settings-button:hover { opacity: 1; }
.skein-settings-lock { color: var(--skein-text-faint); background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: 999px; padding: 2px 8px; font-size: 10.5px; white-space: nowrap; }
.skein-settings-section-desc { margin: 0 0 6px; color: var(--skein-text-muted); font-size: 11.5px; line-height: 1.5; }
.skein-settings-empty { color: var(--skein-text-faint); padding: 12px 0; margin: 0; }
.skein-settings-foot { flex: none; padding: 10px 18px; border-top: 1px solid var(--skein-border);
  color: var(--skein-text-faint); font-size: 11.5px; }
@media (max-width: 720px) {
  .skein-settings { width: 94vw; height: min(760px, 88vh); }
  .skein-settings-main { flex-direction: column; }
  .skein-settings-nav { display: flex; width: auto; overflow-x: auto; border-right: 0;
    border-bottom: 1px solid var(--skein-border); padding: 8px; }
  .skein-settings-nav button { width: auto; white-space: nowrap; }
  .skein-settings-body { padding: 4px 18px 20px; }
}
`;

let styleInjected = false

function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

export class SettingsService extends Service implements Settings {
  private readonly providerCtx: Context
  private readonly sectionsById = new Map<string, SettingSection>()
  private values: Record<string, unknown> = {}
  private loading: Promise<void> | null = null
  private overlay: ScreenOverlay | null = null
  private backdrop: HTMLElement | null = null
  private panel: HTMLElement | null = null
  private activeSectionId: string | null = null

  constructor(
    ctx: Context,
    private readonly screen: Screen,
  ) {
    super(ctx, 'settings')
    // 设置存自己的 meta 分片，不跟着调用者换 scope。
    this.providerCtx = ctx
  }

  private ensureLoaded(): Promise<void> {
    this.loading ??= (async () => {
      const saved = await this.providerCtx.meta.get<Record<string, unknown>>(VALUES_KEY)
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        this.values = { ...saved }
      }
    })()
    return this.loading
  }

  async get<T = unknown>(key: string): Promise<T | undefined> {
    await this.ensureLoaded()
    return this.values[key] as T | undefined
  }

  async set<T = unknown>(key: string, value: T): Promise<void> {
    await this.ensureLoaded()
    this.values = { ...this.values, [key]: value }
    await this.providerCtx.meta.set(VALUES_KEY, this.values)
    this.providerCtx.emit('settings/changed', { key, value })
  }

  section(section: SettingSection): () => void {
    if (!section.id) throw new Error('设置分区缺少 id')
    if (this.sectionsById.has(section.id)) throw new Error(`设置分区重复：${section.id}`)
    const keys = new Set<string>()
    for (const existing of this.sectionsById.values()) {
      for (const item of existing.items) keys.add(item.key)
    }
    for (const item of section.items) {
      if (!item.key) throw new Error(`设置项缺少 key（分区 ${section.id}）`)
      if (keys.has(item.key)) throw new Error(`设置项重复：${item.key}`)
      keys.add(item.key)
      if ((item.kind ?? 'boolean') === 'select' && (item.options?.length ?? 0) === 0) {
        throw new Error(`select 设置项缺少 options：${item.key}`)
      }
    }
    this.sectionsById.set(section.id, section)
    this.syncPanel()
    return () => {
      this.sectionsById.delete(section.id)
      this.syncPanel()
    }
  }

  sections(): SettingSection[] {
    return [...this.sectionsById.values()].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0),
    )
  }

  get isOpen(): boolean {
    return this.panel !== null
  }

  async open(): Promise<void> {
    await this.ensureLoaded()
    if (this.panel) return
    injectStyle()
    const overlay = this.screen.overlay({
      label: '设置',
      className: 'skein-settings-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay === overlay) this.overlay = null
        this.backdrop = null
        this.panel = null
      },
    })
    this.overlay = overlay
    this.backdrop = overlay.element
    overlay.element.dataset.settings = ''
    const panel = document.createElement('section')
    panel.className = 'skein-settings'
    panel.dataset.settingsPanel = ''
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-modal', 'true')
    panel.setAttribute('aria-label', '设置')
    panel.tabIndex = -1
    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      this.close()
    })
    overlay.element.append(panel)
    this.panel = panel
    this.syncPanel()
    panel.focus()
  }

  close(): void {
    const overlay = this.overlay
    this.overlay = null
    overlay?.close()
    this.backdrop = null
    this.panel = null
  }

  private syncPanel(): void {
    const panel = this.panel
    if (!panel) return
    panel.replaceChildren()

    const head = document.createElement('header')
    head.className = 'skein-settings-head'
    const title = document.createElement('h2')
    title.textContent = '设置'
    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = '关闭'
    close.addEventListener('click', () => this.close())
    head.append(title, close)
    panel.append(head)

    const sections = this.sections()
    if (!sections.some((section) => section.id === this.activeSectionId)) {
      this.activeSectionId = sections[0]?.id ?? null
    }
    const main = document.createElement('div')
    main.className = 'skein-settings-main'
    const nav = document.createElement('nav')
    nav.className = 'skein-settings-nav'
    nav.setAttribute('aria-label', '设置分类')
    const body = document.createElement('div')
    body.className = 'skein-settings-body'

    if (sections.length === 0) {
      const empty = document.createElement('p')
      empty.className = 'skein-settings-empty'
      empty.textContent = '还没有插件注册可配置项。'
      body.append(empty)
    }

    const selectSection = (id: string): void => {
      this.activeSectionId = id
      for (const button of nav.querySelectorAll<HTMLButtonElement>('button[data-target]')) {
        const active = button.dataset.target === id
        button.classList.toggle('is-active', active)
        if (active) button.setAttribute('aria-current', 'page')
        else button.removeAttribute('aria-current')
      }
      for (const block of body.querySelectorAll<HTMLElement>('[data-section]')) {
        block.hidden = block.dataset.section !== id
      }
      body.scrollTop = 0
    }

    for (const section of sections) {
      const navButton = document.createElement('button')
      navButton.type = 'button'
      navButton.dataset.target = section.id
      navButton.textContent = section.title
      navButton.classList.toggle('is-active', section.id === this.activeSectionId)
      if (section.id === this.activeSectionId) navButton.setAttribute('aria-current', 'page')
      navButton.addEventListener('click', () => selectSection(section.id))
      nav.append(navButton)

      const block = document.createElement('section')
      block.className = 'skein-settings-section'
      block.dataset.section = section.id
      block.hidden = section.id !== this.activeSectionId
      const heading = document.createElement('h3')
      heading.textContent = section.title
      block.append(heading)
      if (section.description) {
        const description = document.createElement('p')
        description.className = 'skein-settings-section-desc'
        description.textContent = section.description
        block.append(description)
      }
      for (const item of section.items) block.append(this.row(item))
      body.append(block)
    }

    main.append(nav, body)
    panel.append(main)

    const foot = document.createElement('footer')
    foot.className = 'skein-settings-foot'
    foot.textContent = '设置存在 app-data，不进 vault，也不跨设备同步。'
    panel.append(foot)
  }

  private currentValue(item: SettingItem): unknown {
    const stored = this.values[item.key]
    if (stored !== undefined) return stored
    if (item.default !== undefined) return item.default
    switch (item.kind ?? 'boolean') {
      case 'number':
        return 0
      case 'select':
        return item.options?.[0]?.value ?? ''
      case 'text':
        return ''
      default:
        return false
    }
  }

  private row(item: SettingItem): HTMLElement {
    const row = document.createElement(item.control ? 'div' : 'label')
    row.className = 'skein-settings-row'
    row.dataset.setting = item.key
    const copy = document.createElement('span')
    copy.className = 'skein-settings-copy'
    const label = document.createElement('span')
    label.className = 'skein-settings-label'
    label.textContent = item.label
    copy.append(label)
    if (item.description) {
      const description = document.createElement('span')
      description.className = 'skein-settings-desc'
      description.textContent = item.description
      copy.append(description)
    }
    row.append(copy)

    const value = this.currentValue(item)
    if (item.control) {
      const control = item.control({
        key: item.key,
        value,
        set: (next) => {
          void this.set(item.key, next)
        },
      })
      control.classList.add('skein-settings-control')
      row.append(control)
      return row
    }

    const kind = item.kind ?? 'boolean'
    if (kind === 'select') {
      const select = document.createElement('select')
      select.className = 'skein-settings-select'
      for (const option of item.options ?? []) {
        const element = document.createElement('option')
        element.value = option.value
        element.textContent = option.label
        select.append(element)
      }
      select.value = typeof value === 'string' ? value : ''
      select.addEventListener('change', () => {
        void this.set(item.key, select.value)
      })
      row.append(select)
    } else if (kind === 'number') {
      const input = document.createElement('input')
      input.type = 'number'
      input.className = 'skein-settings-input'
      if (item.min !== undefined) input.min = String(item.min)
      if (item.max !== undefined) input.max = String(item.max)
      if (item.step !== undefined) input.step = String(item.step)
      input.value = typeof value === 'number' ? String(value) : ''
      input.addEventListener('change', () => {
        const parsed = Number(input.value)
        if (Number.isFinite(parsed)) void this.set(item.key, parsed)
      })
      row.append(input)
    } else if (kind === 'text') {
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'skein-settings-input'
      if (item.placeholder) input.placeholder = item.placeholder
      input.value = typeof value === 'string' ? value : ''
      input.addEventListener('change', () => {
        void this.set(item.key, input.value)
      })
      row.append(input)
    } else {
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.className = 'skein-settings-check'
      input.checked = value === true
      input.addEventListener('change', () => {
        void this.set(item.key, input.checked)
      })
      row.append(input)
    }
    return row
  }
}

export const name = 'settings'
export const inject = ['meta', 'commands', 'screen']

export function apply(ctx: Context): void {
  const service = new SettingsService(ctx, ctx.screen)
  ctx.commands.register(
    { plugin: 'settings', name: 'open' },
    () => service.open(),
    {
      label: '设置',
      icon: '⚙',
      placement: 'topbar',
      order: 20,
      description: '打开设置',
    },
  )
  ctx.commands.register({ plugin: 'settings', name: 'close' }, () => service.close())
  ctx.effect(() => () => service.close())
}

export default { name, inject, apply }
