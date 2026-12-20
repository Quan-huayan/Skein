import type { Context } from 'cordis'
import type { NodeId, ScreenOverlay } from '@skein/protocol'
import type { Workbench, WorkbenchView } from '@skein/plugin-workbench'

const STYLE_ID = 'skein-organize-v2-style'
const CSS = `
.skein-screen-overlay.skein-organize-backdrop { display: block; padding: 0; background: transparent; backdrop-filter: none; -webkit-backdrop-filter: none; }
.skein-organize-panel { position: absolute; top: 58px; right: 14px; width: min(304px, calc(100vw - 28px));
  max-height: calc(100vh - 76px); overflow: auto; box-sizing: border-box; padding: 14px; color: var(--skein-text);
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-l); box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-organize-panel:focus { outline: none; }
.skein-organize-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.skein-organize-head h2 { margin: 0; font-size: 14px; font-weight: 650; letter-spacing: -.01em; }
.skein-organize-close { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;
  color: var(--skein-text-faint); background: transparent; border: 0; border-radius: var(--skein-radius-s);
  font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-organize-close:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-organize-label { margin: 12px 0 6px; color: var(--skein-text-faint); font-size: 10.5px; font-weight: 600; letter-spacing: .06em; }
.skein-organize-label:first-of-type { margin-top: 0; }
.skein-organize-segment { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-organize-segment button { display: flex; align-items: center; justify-content: center; gap: 6px; height: 30px;
  color: var(--skein-text-muted); background: transparent; border: 1px solid transparent; border-radius: var(--skein-radius-s);
  font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-organize-segment button:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-organize-segment button.is-active { color: var(--skein-text); background: var(--skein-bg-secondary);
  border-color: var(--skein-border); box-shadow: var(--skein-shadow-1); }
.skein-organize-desc { margin: 7px 0 0; color: var(--skein-text-muted); font-size: 11.5px; line-height: 1.5; }
.skein-organize-action { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%;
  box-sizing: border-box; padding: 8px 10px; color: var(--skein-text); background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); font: 12px/1.3 var(--skein-font-ui);
  text-align: left; cursor: pointer; }
.skein-organize-action + .skein-organize-action { margin-top: 5px; }
.skein-organize-action:hover { border-color: var(--skein-border-strong); background: var(--skein-bg-hover); }
.skein-organize-action:disabled { opacity: .45; cursor: default; }
.skein-organize-action[hidden] { display: none; }
.skein-organize-action small { flex: none; color: var(--skein-text-faint); font-size: 10.5px; }
.skein-organize-hint { margin: 12px 0 0; padding-top: 10px; color: var(--skein-text-faint); border-top: 1px solid var(--skein-border);
  font-size: 11px; line-height: 1.55; }
@media (max-width: 560px) { .skein-organize-panel { top: 52px; right: 8px; width: calc(100vw - 16px); } }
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

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined

class OrganizerPanel {
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private readonly viewButtons = new Map<WorkbenchView, HTMLButtonElement>()
  private viewDesc: HTMLElement | null = null
  private arrangeButton: HTMLButtonElement | null = null
  private arrangeMeta: HTMLElement | null = null
  private undoButton: HTMLButtonElement | null = null
  private unstowButton: HTMLButtonElement | null = null
  private unstowMeta: HTMLElement | null = null

  constructor(
    private readonly ctx: Context,
    private readonly workbench: Workbench,
  ) {}

  open(): void {
    if (this.panel) {
      this.panel.focus()
      return
    }
    injectStyle()
    const overlay = this.ctx.screen.overlay({
      label: '视图与整理',
      className: 'skein-organize-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay !== overlay) return
        this.overlay = null
        this.panel = null
        this.viewButtons.clear()
      },
    })
    this.overlay = overlay
    overlay.element.dataset.organize = ''
    const panel = document.createElement('section')
    panel.className = 'skein-organize-panel'
    panel.tabIndex = -1
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', '视图与整理')
    panel.dataset.organizePanel = ''
    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      this.close()
    })
    this.panel = panel

    const head = document.createElement('header')
    head.className = 'skein-organize-head'
    const title = document.createElement('h2')
    title.textContent = '视图与整理'
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'skein-organize-close'
    close.textContent = '✕'
    close.title = '关闭'
    close.setAttribute('aria-label', '关闭')
    close.addEventListener('click', () => this.close())
    head.append(title, close)

    const viewLabel = document.createElement('div')
    viewLabel.className = 'skein-organize-label'
    viewLabel.textContent = '视图'
    const segment = document.createElement('div')
    segment.className = 'skein-organize-segment'
    segment.setAttribute('role', 'group')
    segment.setAttribute('aria-label', '工作区视图')
    for (const view of ['canvas', 'list'] as const) {
      const button = document.createElement('button')
      button.type = 'button'
      const glyph = document.createElement('span')
      glyph.textContent = view === 'canvas' ? '▦' : '☰'
      glyph.setAttribute('aria-hidden', 'true')
      const label = document.createElement('span')
      label.textContent = view === 'canvas' ? '画布' : '列表'
      button.append(glyph, label)
      button.addEventListener('click', () => {
        this.workbench.setView(view)
        this.close()
      })
      segment.append(button)
      this.viewButtons.set(view, button)
    }
    const viewDesc = document.createElement('p')
    viewDesc.className = 'skein-organize-desc'
    this.viewDesc = viewDesc

    const arrangeLabel = document.createElement('div')
    arrangeLabel.className = 'skein-organize-label'
    arrangeLabel.textContent = '整理'
    const arrange = document.createElement('button')
    arrange.type = 'button'
    arrange.className = 'skein-organize-action'
    const arrangeCopy = document.createElement('span')
    arrangeCopy.textContent = '整理画布'
    const arrangeMeta = document.createElement('small')
    this.arrangeButton = arrange
    this.arrangeMeta = arrangeMeta
    arrange.append(arrangeCopy, arrangeMeta)
    arrange.addEventListener('click', () => {
      const ok = this.workbench.arrange()
      if (!ok) {
        this.ctx.screen.toast('画布上没有可整理的节点')
      }
      this.refresh()
    })
    const undo = document.createElement('button')
    undo.type = 'button'
    undo.className = 'skein-organize-action'
    undo.textContent = '撤销上次整理'
    undo.hidden = true
    undo.addEventListener('click', () => {
      if (this.workbench.undoArrange()) this.ctx.screen.toast('已撤销整理')
      this.refresh()
    })
    this.undoButton = undo
    const unstow = document.createElement('button')
    unstow.type = 'button'
    unstow.className = 'skein-organize-action'
    const unstowCopy = document.createElement('span')
    unstowCopy.textContent = '取出停靠栏全部'
    const unstowMeta = document.createElement('small')
    this.unstowButton = unstow
    this.unstowMeta = unstowMeta
    unstow.append(unstowCopy, unstowMeta)
    unstow.addEventListener('click', () => {
      const count = this.workbench.unstowAll()
      if (count > 0) this.ctx.screen.toast(`已取出 ${count} 个节点`)
      this.refresh()
    })
    const hint = document.createElement('p')
    hint.className = 'skein-organize-hint'
    hint.textContent = '画布上可把卡片拖进左上角停靠栏；列表里可逐行停靠 / 取出。整理只改位置，不改内容。'
    panel.append(head, viewLabel, segment, viewDesc, arrangeLabel, arrange, undo, unstow, hint)
    overlay.element.append(panel)
    this.refresh()
    panel.focus()
  }

  close(): void {
    const overlay = this.overlay
    this.overlay = null
    this.panel = null
    this.viewButtons.clear()
    overlay?.close()
  }

  refresh(): void {
    if (!this.panel) return
    const view = this.workbench.view()
    for (const [id, button] of this.viewButtons) {
      const active = id === view
      button.classList.toggle('is-active', active)
      button.setAttribute('aria-pressed', String(active))
    }
    if (this.viewDesc) {
      this.viewDesc.textContent =
        view === 'canvas'
          ? '自由位置、连接与七种卡片形态。'
          : '单列扫读；位置和形态保持不动，可逐行停靠。'
    }
    const items = this.workbench.items()
    const visible = items.filter((item) => !item.hidden).length
    const stowed = items.length - visible
    if (this.arrangeMeta) this.arrangeMeta.textContent = visible > 0 ? `${visible} 个节点` : '暂无可整理节点'
    if (this.arrangeButton) this.arrangeButton.disabled = visible === 0
    if (this.undoButton) this.undoButton.hidden = !this.workbench.canUndoArrange()
    if (this.unstowButton) this.unstowButton.hidden = stowed === 0
    if (this.unstowMeta) this.unstowMeta.textContent = `${stowed} 个`
  }
}

export const name = 'organize-v2'
export const inject = ['commands', 'screen', 'workbench']

export function apply(ctx: Context): void {
  injectStyle()
  const organizer = new OrganizerPanel(ctx, ctx.workbench)
  ctx.effect(() => () => organizer.close())
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'organize', name: 'open' }, () => organizer.open(), {
      label: '视图',
      icon: '▦',
      placement: 'topbar',
      order: 12,
      description: '切换画布 / 列表，整理画布与停靠',
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'organize', name: 'view' }, (args) => {
      const view = asString(asRecord(args).view)
      if (view !== 'canvas' && view !== 'list') throw new Error('organize.view 需要 view: canvas | list')
      ctx.workbench.setView(view)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'organize', name: 'arrange' }, () => {
      if (!ctx.workbench.arrange()) throw new Error('没有可整理的节点')
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'organize', name: 'undo' }, () => {
      if (!ctx.workbench.undoArrange()) throw new Error('没有可撤销的整理')
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'organize', name: 'stow' }, (args) => {
      const id = asString(asRecord(args).id)
      if (!id) throw new Error('organize.stow 需要 { id }')
      if (!ctx.workbench.setStowed(id, true)) throw new Error(`节点不在画布上：${id}`)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'organize', name: 'unstow' }, (args) => {
      const id = asString(asRecord(args).id)
      if (!id) throw new Error('organize.unstow 需要 { id }')
      if (!ctx.workbench.setStowed(id, false)) throw new Error(`节点不在画布上：${id}`)
    }),
  )
}

export default { name, inject, apply }
