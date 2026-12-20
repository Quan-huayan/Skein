import type { CommandContributionEntry } from '@skein/protocol'
import type { Context } from 'cordis'

const STYLE_ID = 'skein-help-v2-style'
const CSS = `
.skein-help-backdrop { position: fixed; inset: 0; z-index: 1300; display: flex; align-items: flex-start;
  justify-content: center; padding: clamp(48px, 9vh, 100px) 16px 16px; background: var(--skein-bg-veil);
  backdrop-filter: blur(8px) saturate(115%); -webkit-backdrop-filter: blur(8px) saturate(115%); }
.skein-help { display: flex; flex-direction: column; width: min(760px, 100%); max-height: min(760px, 82vh);
  overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: 16px; box-shadow: 0 28px 90px rgba(0,0,0,.32), 0 2px 8px rgba(0,0,0,.12);
  font: var(--skein-ui-size)/1.5 var(--skein-font-ui); animation: skein-help-in .14s cubic-bezier(.2,.8,.2,1); }
@keyframes skein-help-in { from { opacity: 0; transform: translateY(-8px) scale(.985); } }
.skein-help-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex: none;
  padding: 18px 20px 14px; border-bottom: 1px solid var(--skein-border); }
.skein-help-head h2 { margin: 0; font-size: 18px; font-weight: 650; letter-spacing: -.02em; }
.skein-help-head p { margin: 3px 0 0; color: var(--skein-text-faint); font-size: 11px; }
.skein-help-close { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px;
  color: var(--skein-text-faint); background: transparent; border: 0; border-radius: var(--skein-radius-s);
  font: 14px/1 var(--skein-font-ui); cursor: pointer; }
.skein-help-close:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-help-body { flex: 1; min-height: 0; overflow: auto; padding: 16px 20px 18px; }
.skein-help-lead { margin: 0 0 14px; color: var(--skein-text-muted); font-size: 12.5px; line-height: 1.7; }
.skein-help-section { margin-top: 18px; }
.skein-help-section:first-of-type { margin-top: 0; }
.skein-help-section h3 { margin: 0 0 8px; color: var(--skein-text-faint); font-size: 10.5px; font-weight: 600; letter-spacing: .06em; }
.skein-help-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.skein-help-key { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 10px;
  background: var(--skein-bg-alt); border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-help-key span { min-width: 0; color: var(--skein-text); font-size: 12px; }
.skein-help-key kbd, .skein-help-tip kbd { flex: none; color: var(--skein-text-muted); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: 5px; padding: 2px 6px; font: 10px/1.3 var(--skein-font-mono); white-space: nowrap; }
.skein-help-tips { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.skein-help-tip { display: flex; align-items: center; gap: 8px; color: var(--skein-text-muted); font-size: 12px; line-height: 1.55; }
.skein-help-tip::before { content: '·'; color: var(--skein-accent); }
.skein-help-commands { display: flex; flex-direction: column; gap: 2px; }
.skein-help-command { display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; align-items: center; gap: 9px; padding: 6px 8px;
  background: transparent; border: 1px solid transparent; border-radius: var(--skein-radius-m); }
.skein-help-command:hover { background: var(--skein-bg-hover); border-color: var(--skein-border); }
.skein-help-command-icon { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px;
  color: var(--skein-accent); background: var(--skein-accent-soft); border-radius: 7px; font: 13px/1 var(--skein-font-ui); }
.skein-help-command-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.skein-help-command-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--skein-text); font-size: 12px; font-weight: 600; }
.skein-help-command-desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--skein-text-faint); font-size: 10.5px; }
.skein-help-command-run { height: 24px; padding: 0 9px; color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); font: 10.5px/1 var(--skein-font-ui); cursor: pointer; }
.skein-help-command-run:hover { color: var(--skein-text); border-color: var(--skein-border-strong); background: var(--skein-bg-hover); }
.skein-help-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex: none;
  padding: 10px 20px; border-top: 1px solid var(--skein-border); }
.skein-help-reload { height: 30px; padding: 0 12px; color: var(--skein-text); background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m); font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-help-reload:hover { border-color: var(--skein-accent); color: var(--skein-accent); }
.skein-help-foot-note { color: var(--skein-text-faint); font-size: 10.5px; }
@media (max-width: 640px) {
  .skein-help-backdrop { padding: 8vh 8px 8px; }
  .skein-help { max-height: 84vh; border-radius: 14px; }
  .skein-help-grid { grid-template-columns: 1fr; }
  .skein-help-foot-note { display: none; }
}
@media (prefers-reduced-motion: reduce) { .skein-help { animation: none; } }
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

const shortcuts: Array<{ label: string; key: string }> = [
  { label: '搜索笔记', key: 'Ctrl/⌘ K' },
  { label: '命令面板', key: 'Ctrl/⌘ Shift P' },
  { label: '关闭浮层', key: 'Esc' },
  { label: '运行命令', key: 'Enter' },
]

const tips: string[] = [
  '拖背景平移，滚轮缩放',
  '拖卡片重新布局，拖到左上停靠栏收起',
  '双击空白新建笔记',
  '顶栏「视图」切换画布 / 列表',
]

class HelpPanel {
  private overlay: HTMLElement | null = null

  constructor(private readonly ctx: Context) {}

  open(): void {
    if (typeof document === 'undefined') return
    injectStyle()
    if (this.overlay) return
    const backdrop = document.createElement('div')
    backdrop.className = 'skein-help-backdrop'
    const panel = document.createElement('section')
    panel.className = 'skein-help'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-modal', 'true')
    panel.setAttribute('aria-label', '帮助')
    panel.tabIndex = -1

    const head = document.createElement('header')
    head.className = 'skein-help-head'
    const titleWrap = document.createElement('div')
    const title = document.createElement('h2')
    title.textContent = '帮助'
    const subtitle = document.createElement('p')
    subtitle.textContent = '快捷键与当前命令'
    titleWrap.append(title, subtitle)
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'skein-help-close'
    close.textContent = '✕'
    close.title = '关闭'
    close.setAttribute('aria-label', '关闭')
    close.addEventListener('click', () => this.close())
    head.append(titleWrap, close)

    const body = document.createElement('div')
    body.className = 'skein-help-body'
    const lead = document.createElement('p')
    lead.className = 'skein-help-lead'
    lead.textContent = 'Skein 是本地优先的概念地图笔记本：Markdown 是内容，节点是对内容的引用，界面本身也是节点与协议。'
    body.append(lead)

    const shortcutSection = document.createElement('section')
    shortcutSection.className = 'skein-help-section'
    const shortcutTitle = document.createElement('h3')
    shortcutTitle.textContent = '快捷键'
    const grid = document.createElement('div')
    grid.className = 'skein-help-grid'
    for (const shortcut of shortcuts) {
      const row = document.createElement('div')
      row.className = 'skein-help-key'
      const label = document.createElement('span')
      label.textContent = shortcut.label
      const key = document.createElement('kbd')
      key.textContent = shortcut.key
      row.append(label, key)
      grid.append(row)
    }
    shortcutSection.append(shortcutTitle, grid)

    const tipSection = document.createElement('section')
    tipSection.className = 'skein-help-section'
    const tipTitle = document.createElement('h3')
    tipTitle.textContent = '画布手势'
    const tipList = document.createElement('ul')
    tipList.className = 'skein-help-tips'
    for (const tip of tips) {
      const item = document.createElement('li')
      item.className = 'skein-help-tip'
      item.textContent = tip
      tipList.append(item)
    }
    tipSection.append(tipTitle, tipList)

    const commandSection = document.createElement('section')
    commandSection.className = 'skein-help-section'
    const commandTitle = document.createElement('h3')
    commandTitle.textContent = '当前命令'
    const commandList = document.createElement('div')
    commandList.className = 'skein-help-commands'
    const entries = this.ctx.commands
      .contributions()
      .sort((a, b) => (a.contribution.order ?? 100) - (b.contribution.order ?? 100) || a.contribution.label.localeCompare(b.contribution.label, 'zh'))
    for (const entry of entries) commandList.append(this.commandRow(entry))
    commandSection.append(commandTitle, commandList)

    const foot = document.createElement('footer')
    foot.className = 'skein-help-foot'
    const reload = document.createElement('button')
    reload.type = 'button'
    reload.className = 'skein-help-reload'
    reload.textContent = '重新加载应用'
    reload.title = '重新加载界面（vault 与设置不变）'
    reload.addEventListener('click', () => {
      this.close()
      window.location.reload()
    })
    const note = document.createElement('span')
    note.className = 'skein-help-foot-note'
    note.textContent = '重新加载界面（vault 与设置不变）'
    foot.append(reload, note)

    body.append(shortcutSection, tipSection, commandSection)
    panel.append(head, body, foot)
    backdrop.append(panel)
    document.body.appendChild(backdrop)
    this.overlay = backdrop
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        this.close()
      }
    })
    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop) this.close()
    })
    document.addEventListener('keydown', this.onDocumentKey)
    panel.focus()
  }

  private readonly onDocumentKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') this.close()
  }

  close(): void {
    this.overlay?.remove()
    this.overlay = null
    if (typeof document !== 'undefined') document.removeEventListener('keydown', this.onDocumentKey)
  }

  private commandRow(entry: CommandContributionEntry): HTMLElement {
    const row = document.createElement('div')
    row.className = 'skein-help-command'
    const icon = document.createElement('span')
    icon.className = 'skein-help-command-icon'
    icon.textContent = entry.contribution.icon ?? '⌘'
    icon.setAttribute('aria-hidden', 'true')
    const copy = document.createElement('span')
    copy.className = 'skein-help-command-copy'
    const label = document.createElement('span')
    label.className = 'skein-help-command-label'
    label.textContent = entry.contribution.label
    const desc = document.createElement('span')
    desc.className = 'skein-help-command-desc'
    desc.textContent = entry.contribution.description ?? `${entry.ref.plugin} / ${entry.ref.name}`
    copy.append(label, desc)
    const run = document.createElement('button')
    run.type = 'button'
    run.className = 'skein-help-command-run'
    run.textContent = '运行'
    run.title = entry.contribution.label
    run.addEventListener('click', () => {
      this.close()
      void this.ctx.commands.run(entry.ref).catch((error: unknown) => {
        this.ctx.logger.warn('帮助面板运行命令失败', error)
      })
    })
    row.append(icon, copy, run)
    return row
  }
}

export const name = 'help'
export const inject = ['commands']

export function apply(ctx: Context): void {
  injectStyle()
  const panel = new HelpPanel(ctx)
  ctx.effect(() => () => panel.close())
  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'help', name: 'open' },
      () => panel.open(),
      { label: '帮助', icon: '?', placement: 'topbar', order: 96, description: '快捷键、画布手势与当前命令' },
    ),
  )
  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'help', name: 'reload' },
      () => {
        if (typeof window !== 'undefined') window.location.reload()
      },
      { label: '重新加载', icon: '↻', description: '重新加载界面（vault 与设置不变）' },
    ),
  )
}

export default { name, inject, apply }
