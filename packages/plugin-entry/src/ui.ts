import type { Screen, ScreenOverlay } from '@skein/protocol'
import {
  URL_PROVIDER_KIND,
  normalizeTarget,
  type EntryService,
  type EntryTone,
  type EntryView,
} from './service.js'

interface Preset {
  title: string
  target: string
  icon: string
  tone: EntryTone
}

const PRESETS: readonly Preset[] = [
  { title: '飞书', target: 'https://www.feishu.cn/', icon: '飞', tone: 'blue' },
  { title: '钉钉', target: 'https://www.dingtalk.com/', icon: '钉', tone: 'cyan' },
  { title: '腾讯文档', target: 'https://docs.qq.com/', icon: '文', tone: 'green' },
  { title: 'Notion', target: 'https://www.notion.so/', icon: 'N', tone: 'slate' },
  { title: 'GitHub', target: 'https://github.com/', icon: 'G', tone: 'violet' },
  { title: 'Figma', target: 'https://www.figma.com/', icon: 'F', tone: 'rose' },
  { title: 'Slack', target: 'https://app.slack.com/', icon: '#', tone: 'amber' },
  { title: 'ChatGPT', target: 'https://chatgpt.com/', icon: '✦', tone: 'green' },
]

const STYLE_ID = 'skein-entry-style'
const CSS = `
.skein-entry-card { width: 100%; height: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 11px;
  padding: 12px 13px; overflow: hidden; color: var(--skein-text); background: linear-gradient(135deg, var(--entry-soft), var(--skein-bg-secondary) 66%);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-1);
  cursor: pointer; transition: border-color .14s ease, box-shadow .14s ease, transform .14s ease; }
.skein-entry-card:hover { border-color: var(--entry-tone); box-shadow: var(--skein-shadow-2); transform: translateY(-1px); }
.skein-entry-missing { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; box-sizing: border-box;
  color: var(--skein-text-faint); background: var(--skein-bg-alt); border: 1px dashed var(--skein-border);
  border-radius: var(--skein-radius-m); font-size: 12px; cursor: default; }
.skein-entry-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px;
  color: #fff; background: var(--entry-tone); border-radius: 12px; font: 650 19px/1 var(--skein-font-ui);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .18); letter-spacing: -.03em; }
.skein-entry-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.skein-entry-title { color: var(--skein-text); font-size: 13.5px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-host { color: var(--skein-text-faint); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-arrow { flex: none; align-self: flex-start; color: var(--entry-tone); font: 16px/1 var(--skein-font-ui);
  transition: transform .14s ease; }
.skein-entry-card:hover .skein-entry-arrow { transform: translate(2px, -2px); }
.skein-entry-shortcut { display: flex; align-items: center; gap: 7px; width: 100%; height: 100%; padding: 0 9px; box-sizing: border-box;
  overflow: hidden; color: var(--skein-text-muted); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); font-size: 11.5px; cursor: pointer; }
.skein-entry-shortcut:hover { color: var(--skein-text); border-color: var(--skein-border-strong); }
.skein-entry-shortcut-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px;
  color: #fff; background: var(--entry-tone); border-radius: 6px; font: 600 10px/1 var(--skein-font-ui); }
.skein-entry-shortcut-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-shortcut-arrow { flex: none; color: var(--entry-tone); font-size: 11px; }
.skein-entry-row { display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; padding: 0 4px; color: var(--skein-text);
  background: transparent; border: 0; font: inherit; text-align: left; cursor: pointer; }
.skein-entry-row-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px;
  color: #fff; background: var(--entry-tone); border-radius: 8px; font: 650 12px/1 var(--skein-font-ui); }
.skein-entry-row-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.skein-entry-row-title { color: var(--skein-text); font-size: 13px; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-row-host { color: var(--skein-text-faint); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-row-kind { flex: none; color: var(--skein-text-faint); font-size: 11px; }

.skein-entry-node[data-tone="accent"] { --entry-tone: var(--skein-accent-fill); --entry-soft: var(--skein-accent-soft); }
.skein-entry-node[data-tone="violet"] { --entry-tone: #6d5efc; --entry-soft: rgba(109, 94, 252, .16); }
.skein-entry-node[data-tone="blue"] { --entry-tone: #2f6fc7; --entry-soft: rgba(55, 120, 208, .16); }
.skein-entry-node[data-tone="green"] { --entry-tone: #21845a; --entry-soft: rgba(33, 132, 90, .15); }
.skein-entry-node[data-tone="amber"] { --entry-tone: #b65f12; --entry-soft: rgba(182, 95, 18, .15); }
.skein-entry-node[data-tone="rose"] { --entry-tone: #be4161; --entry-soft: rgba(190, 65, 97, .15); }
.skein-entry-node[data-tone="slate"] { --entry-tone: #526179; --entry-soft: rgba(82, 97, 121, .16); }
.skein-entry-node[data-tone="cyan"] { --entry-tone: #177e94; --entry-soft: rgba(23, 126, 148, .15); }
.skein-entry-node[data-tone="violet"], .skein-entry-node[data-tone="blue"], .skein-entry-node[data-tone="green"],
.skein-entry-node[data-tone="amber"], .skein-entry-node[data-tone="rose"], .skein-entry-node[data-tone="slate"],
.skein-entry-node[data-tone="cyan"], .skein-entry-node[data-tone="accent"] { color: var(--skein-text); }

.skein-entry-backdrop { align-items: flex-start !important; padding-top: 6vh !important; }
.skein-entry-panel { width: min(800px, calc(100vw - 32px)); max-height: min(88vh, 860px); display: flex; flex-direction: column;
  overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-l); box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-entry-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 18px 20px 13px;
  border-bottom: 1px solid var(--skein-border); }
.skein-entry-panel-title { margin: 0; font-size: 17px; font-weight: 650; letter-spacing: -.015em; }
.skein-entry-panel-sub { margin: 4px 0 0; color: var(--skein-text-faint); font-size: 11.5px; line-height: 1.55; }
.skein-entry-panel-close { flex: none; width: 28px; height: 28px; color: var(--skein-text-faint); background: transparent; border: 0;
  border-radius: var(--skein-radius-s); cursor: pointer; }
.skein-entry-panel-close:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-entry-panel-body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 20px 18px; }
.skein-entry-section + .skein-entry-section { margin-top: 18px; }
.skein-entry-section-title { margin: 0 0 8px; color: var(--skein-text); font-size: 12px; font-weight: 650; letter-spacing: .01em; }
.skein-entry-section-desc { margin: 0 0 9px; color: var(--skein-text-faint); font-size: 11px; line-height: 1.55; }
.skein-entry-preset-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.skein-entry-preset { display: flex; align-items: center; gap: 9px; min-width: 0; padding: 9px; color: var(--skein-text);
  background: var(--skein-bg-alt); border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m);
  font: 11.5px/1.25 var(--skein-font-ui); text-align: left; cursor: pointer; transition: border-color .14s ease, background .14s ease; }
.skein-entry-preset:hover { background: var(--skein-bg-hover); border-color: var(--skein-border-strong); }
.skein-entry-preset-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px;
  color: #fff; background: var(--entry-tone); border-radius: 9px; font: 650 13px/1 var(--skein-font-ui); }
.skein-entry-preset-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.skein-entry-preset-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 600; }
.skein-entry-preset-host { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--skein-text-faint); font-size: 10px; }
.skein-entry-preset[data-tone="violet"] { --entry-tone: #6d5efc; } .skein-entry-preset[data-tone="blue"] { --entry-tone: #2f6fc7; }
.skein-entry-preset[data-tone="green"] { --entry-tone: #21845a; } .skein-entry-preset[data-tone="amber"] { --entry-tone: #b65f12; }
.skein-entry-preset[data-tone="rose"] { --entry-tone: #be4161; } .skein-entry-preset[data-tone="slate"] { --entry-tone: #526179; }
.skein-entry-preset[data-tone="cyan"] { --entry-tone: #177e94; } .skein-entry-preset[data-tone="accent"] { --entry-tone: var(--skein-accent-fill); }
.skein-entry-form { display: flex; flex-direction: column; gap: 8px; padding: 12px; background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-entry-form-row { display: grid; grid-template-columns: minmax(0, 1fr) 86px; gap: 8px; }
.skein-entry-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; color: var(--skein-text-faint); font-size: 10.5px; }
.skein-entry-input { width: 100%; height: 34px; box-sizing: border-box; padding: 0 9px; color: var(--skein-text); background: var(--skein-bg-input);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m); font: 12px/1.3 var(--skein-font-ui); }
.skein-entry-input:focus { outline: none; border-color: var(--skein-accent); box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-entry-input::placeholder { color: var(--skein-text-faint); }
.skein-entry-form-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; padding-top: 2px; }
.skein-entry-button { height: 30px; padding: 0 11px; border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s);
  color: var(--skein-text-muted); background: transparent; font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-entry-button:hover { color: var(--skein-text); background: var(--skein-bg-hover); border-color: var(--skein-border-strong); }
.skein-entry-button.is-primary { color: #fff; background: var(--skein-accent-fill); border-color: var(--skein-accent-fill); }
.skein-entry-button.is-primary:hover { background: var(--skein-accent-fill-hover); border-color: var(--skein-accent-fill-hover); }
.skein-entry-button.is-danger { color: var(--skein-danger); border-color: var(--skein-danger); }
.skein-entry-list { display: flex; flex-direction: column; gap: 7px; }
.skein-entry-item { display: flex; align-items: flex-start; gap: 10px; padding: 10px 11px; background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-entry-item-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px;
  color: #fff; background: var(--entry-tone); border-radius: 9px; font: 650 13px/1 var(--skein-font-ui); }
.skein-entry-item-icon[data-tone="violet"] { --entry-tone: #6d5efc; } .skein-entry-item-icon[data-tone="blue"] { --entry-tone: #2f6fc7; }
.skein-entry-item-icon[data-tone="green"] { --entry-tone: #21845a; } .skein-entry-item-icon[data-tone="amber"] { --entry-tone: #b65f12; }
.skein-entry-item-icon[data-tone="rose"] { --entry-tone: #be4161; } .skein-entry-item-icon[data-tone="slate"] { --entry-tone: #526179; }
.skein-entry-item-icon[data-tone="cyan"] { --entry-tone: #177e94; } .skein-entry-item-icon[data-tone="accent"] { --entry-tone: var(--skein-accent-fill); }
.skein-entry-item-main { flex: 1; min-width: 0; }
.skein-entry-item-title { color: var(--skein-text); font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-item-meta { margin-top: 2px; color: var(--skein-text-faint); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-item-target { margin-top: 3px; color: var(--skein-text-faint); font: 10px/1.4 var(--skein-font-mono); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; opacity: .75; }
.skein-entry-item-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; flex: none; max-width: 148px; }
.skein-entry-empty { padding: 15px 12px; color: var(--skein-text-faint); background: var(--skein-bg-alt); border: 1px dashed var(--skein-border);
  border-radius: var(--skein-radius-m); font-size: 11.5px; line-height: 1.6; }
.skein-entry-error { min-height: 17px; color: var(--skein-danger); font-size: 11px; }
.skein-entry-panel-foot { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 9px 20px 12px;
  border-top: 1px solid var(--skein-border); background: var(--skein-bg-secondary); }
.skein-entry-hint { margin: 0; color: var(--skein-text-faint); font-size: 10.5px; line-height: 1.5; }
.skein-entry-status { flex: none; min-height: 16px; color: var(--skein-text-faint); font-size: 10.5px; text-align: right; }
@media (max-width: 700px) {
  .skein-entry-backdrop { padding: 8px !important; }
  .skein-entry-panel { width: calc(100vw - 16px); max-height: calc(100dvh - 16px); }
  .skein-entry-panel-head, .skein-entry-panel-body, .skein-entry-panel-foot { padding-left: 13px; padding-right: 13px; }
  .skein-entry-preset-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .skein-entry-item-actions { max-width: 100px; }
}
`

let styleInjected = false
/** 节点卡片和面板共用一套样式；插件启动时先注入，面板打开时再兜底。 */
export function injectEntryStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.append(style)
}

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

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const targetOf = (view: EntryView): string =>
  view.action.kind === URL_PROVIDER_KIND && typeof view.action.url === 'string' ? view.action.url : ''

export class EntryPanel {
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private list: HTMLElement | null = null
  private nameInput: HTMLInputElement | null = null
  private iconInput: HTMLInputElement | null = null
  private targetInput: HTMLInputElement | null = null
  private descriptionInput: HTMLInputElement | null = null
  private submit: HTMLButtonElement | null = null
  private cancelEdit: HTMLButtonElement | null = null
  private formTitle: HTMLElement | null = null
  private error: HTMLElement | null = null
  private status: HTMLElement | null = null
  private editingId: string | null = null
  private confirmingId: string | null = null
  private confirmingTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly service: EntryService,
    private readonly screen: Screen,
  ) {}

  close(): void {
    this.overlay?.close()
  }

  open(): void {
    if (this.panel) {
      this.nameInput?.focus()
      return
    }
    injectEntryStyle()
    this.editingId = null
    this.confirmingId = null
    const overlay = this.screen.overlay({
      label: '入口',
      className: 'skein-entry-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay !== overlay) return
        this.resetEditing()
        this.overlay = null
        this.panel = null
        this.list = null
        this.nameInput = null
        this.iconInput = null
        this.targetInput = null
        this.descriptionInput = null
        this.submit = null
        this.cancelEdit = null
        this.formTitle = null
        this.error = null
        this.status = null
        if (this.confirmingTimer) clearTimeout(this.confirmingTimer)
        this.confirmingTimer = null
      },
    })
    this.overlay = overlay

    const panel = element('section', 'skein-entry-panel')
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', '入口')
    this.panel = panel
    overlay.element.append(panel)

    const head = element('header', 'skein-entry-panel-head')
    const heading = element('div', '')
    const title = element('h2', 'skein-entry-panel-title', '入口')
    const sub = element(
      'p',
      'skein-entry-panel-sub',
      '把别的软件接进画布：URL、Deep Link，以及插件注册的入口。',
    )
    heading.append(title, sub)
    const close = element('button', 'skein-entry-panel-close', '✕')
    close.type = 'button'
    close.setAttribute('aria-label', '关闭入口面板')
    close.addEventListener('click', () => overlay.close())
    head.append(heading, close)

    const body = element('div', 'skein-entry-panel-body')
    body.append(this.buildPresets(), this.buildForm(), this.buildEntries())

    const foot = element('div', 'skein-entry-panel-foot')
    const hint = element(
      'p',
      'skein-entry-hint',
      '入口和笔记一样是节点：可以拖动、连线，拖进顶栏会变成按钮。',
    )
    const status = element('span', 'skein-entry-status')
    status.setAttribute('aria-live', 'polite')
    this.status = status
    foot.append(hint, status)

    panel.append(head, body, foot)
    this.renderList()
    queueMicrotask(() => this.nameInput?.focus())
  }

  /** 工作区里新增 / 删除入口时，面板若开着就刷新列表。 */
  refresh(): void {
    if (!this.panel) return
    this.renderList()
  }

  private buildPresets(): HTMLElement {
    const section = element('section', 'skein-entry-section')
    const title = element('h3', 'skein-entry-section-title', '常用软件')
    const desc = element(
      'p',
      'skein-entry-section-desc',
      '点一下直接把入口放到画布中央；具体项目地址可以放上去后再编辑。',
    )
    const grid = element('div', 'skein-entry-preset-grid')
    for (const preset of PRESETS) {
      const button = element('button', 'skein-entry-preset')
      button.type = 'button'
      button.dataset.tone = preset.tone
      button.title = `添加入口：${preset.title}`
      button.setAttribute('aria-label', `添加入口：${preset.title}`)
      const icon = element('span', 'skein-entry-preset-icon', preset.icon)
      icon.setAttribute('aria-hidden', 'true')
      const copy = element('span', 'skein-entry-preset-copy')
      const name = element('span', 'skein-entry-preset-name', preset.title)
      const host = element('span', 'skein-entry-preset-host', preset.target.replace(/^https?:\/\//, '').replace(/\/$/, ''))
      copy.append(name, host)
      button.append(icon, copy)
      button.addEventListener('click', () => {
        void this.add({
          title: preset.title,
          icon: preset.icon,
          tone: preset.tone,
          action: { kind: URL_PROVIDER_KIND, url: preset.target },
        })
      })
      grid.append(button)
    }
    section.append(title, desc, grid)
    return section
  }

  private buildForm(): HTMLElement {
    const section = element('section', 'skein-entry-section')
    const title = element('h3', 'skein-entry-section-title', '自定义入口')
    this.formTitle = title
    const form = element('form', 'skein-entry-form')
    form.autocomplete = 'off'

    const row = element('div', 'skein-entry-form-row')
    const nameField = element('label', 'skein-entry-field', '名称')
    const name = element('input', 'skein-entry-input') as HTMLInputElement
    name.type = 'text'
    name.placeholder = '留空用域名'
    name.maxLength = 80
    name.setAttribute('aria-label', '入口名称')
    nameField.append(name)
    const iconField = element('label', 'skein-entry-field', '图标')
    const icon = element('input', 'skein-entry-input') as HTMLInputElement
    icon.type = 'text'
    icon.placeholder = '↗'
    icon.maxLength = 2
    icon.setAttribute('aria-label', '入口图标')
    iconField.append(icon)
    row.append(nameField, iconField)

    const targetField = element('label', 'skein-entry-field', '地址')
    const target = element('input', 'skein-entry-input') as HTMLInputElement
    target.type = 'text'
    target.placeholder = 'https://… 或 notion://…'
    target.inputMode = 'url'
    target.spellcheck = false
    target.setAttribute('aria-label', '入口地址')
    targetField.append(target)

    const descField = element('label', 'skein-entry-field', '说明（可选）')
    const description = element('input', 'skein-entry-input') as HTMLInputElement
    description.type = 'text'
    description.placeholder = '这个入口通向哪里'
    description.maxLength = 200
    description.setAttribute('aria-label', '入口说明')
    descField.append(description)

    const error = element('div', 'skein-entry-error')
    error.setAttribute('role', 'alert')
    this.error = error

    const actions = element('div', 'skein-entry-form-actions')
    const cancel = element('button', 'skein-entry-button', '取消')
    cancel.type = 'button'
    cancel.hidden = true
    cancel.addEventListener('click', () => {
      this.resetEditing()
      this.say('')
      if (this.nameInput) this.nameInput.focus()
      this.renderList()
    })
    const submit = element('button', 'skein-entry-button is-primary', '做成节点')
    submit.type = 'submit'
    actions.append(cancel, submit)

    form.append(row, targetField, descField, error, actions)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      void this.submitForm()
    })

    this.nameInput = name
    this.iconInput = icon
    this.targetInput = target
    this.descriptionInput = description
    this.submit = submit
    this.cancelEdit = cancel
    section.append(title, form)
    return section
  }

  private buildEntries(): HTMLElement {
    const section = element('section', 'skein-entry-section')
    const title = element('h3', 'skein-entry-section-title', '已放置')
    const list = element('div', 'skein-entry-list')
    this.list = list
    section.append(title, list)
    return section
  }

  private resetEditing(): void {
    this.editingId = null
    this.confirmingId = null
    if (this.formTitle) this.formTitle.textContent = '自定义入口'
    if (this.submit) this.submit.textContent = '做成节点'
    if (this.cancelEdit) this.cancelEdit.hidden = true
    if (this.nameInput) this.nameInput.value = ''
    if (this.iconInput) this.iconInput.value = ''
    if (this.targetInput) this.targetInput.value = ''
    if (this.descriptionInput) this.descriptionInput.value = ''
    if (this.error) this.error.textContent = ''
  }

  private say(message: string): void {
    if (this.status) this.status.textContent = message
  }

  private fail(error: unknown): void {
    if (this.error) this.error.textContent = errorText(error)
  }

  private async add(draft: Parameters<EntryService['add']>[0]): Promise<void> {
    try {
      await this.service.add(draft)
      this.overlay?.close()
      this.screen.toast('已放到画布')
    } catch (error) {
      this.fail(error)
    }
  }

  private async submitForm(): Promise<void> {
    const title = this.nameInput?.value.trim() ?? ''
    const icon = this.iconInput?.value.trim() ?? ''
    const target = this.targetInput?.value.trim() ?? ''
    const description = this.descriptionInput?.value.trim() ?? ''
    if (!target) {
      this.fail('地址不能为空')
      return
    }
    let parsedHost = ''
    try {
      parsedHost = normalizeTarget(target).host
    } catch (error) {
      this.fail(error)
      return
    }
    this.fail('')
    const action = { kind: URL_PROVIDER_KIND, url: target }
    try {
      if (this.editingId) {
        await this.service.update(this.editingId, {
          title: title || parsedHost,
          icon,
          // 传空字符串才能清掉说明；省略字段表示保持原值。
          description,
          action,
        })
        this.say('已更新入口')
        this.resetEditing()
        this.renderList()
        this.nameInput?.focus()
        return
      }
      await this.add({ title: title || parsedHost, icon, description, action })
    } catch (error) {
      this.fail(error)
    }
  }

  private renderList(): void {
    if (!this.list) return
    this.list.replaceChildren()
    const entries = this.service.list()
    if (entries.length === 0) {
      this.list.append(
        element(
          'div',
          'skein-entry-empty',
          '还没有入口。点上面的常用软件，或者填一个自己的 URL / Deep Link。',
        ),
      )
      return
    }
    const providers = new Map(this.service.providers().map((provider) => [provider.kind, provider.label]))
    for (const entry of entries) {
      const item = element('article', 'skein-entry-item')
      item.dataset.entryId = entry.id

      const icon = element('span', 'skein-entry-item-icon', entry.icon)
      icon.dataset.tone = entry.tone
      icon.setAttribute('aria-hidden', 'true')

      const main = element('div', 'skein-entry-item-main')
      const title = element('div', 'skein-entry-item-title', entry.title)
      const providerLabel = providers.get(entry.action.kind) ?? entry.action.kind
      const metaText = [entry.host || providerLabel, entry.description].filter(Boolean).join(' · ')
      const meta = element('div', 'skein-entry-item-meta', metaText || '外部入口')
      main.append(title, meta)
      const target = targetOf(entry)
      if (target) {
        const targetLine = element('div', 'skein-entry-item-target', target)
        main.append(targetLine)
      }

      const actions = element('div', 'skein-entry-item-actions')
      const open = element('button', 'skein-entry-button', '打开')
      open.type = 'button'
      open.addEventListener('click', () => {
        void this.openEntry(entry)
      })
      actions.append(open)
      if (entry.action.kind === URL_PROVIDER_KIND) {
        const edit = element('button', 'skein-entry-button', '编辑')
        edit.type = 'button'
        edit.addEventListener('click', () => {
          this.beginEdit(entry)
        })
        actions.append(edit)
      }
      const remove = element(
        'button',
        'skein-entry-button',
        this.confirmingId === entry.id ? '确认移除' : '移除',
      )
      remove.type = 'button'
      remove.classList.toggle('is-danger', this.confirmingId === entry.id)
      remove.addEventListener('click', () => {
        void this.removeEntry(entry)
      })
      actions.append(remove)

      item.append(icon, main, actions)
      this.list.append(item)
    }
  }

  private beginEdit(entry: EntryView): void {
    this.editingId = entry.id
    this.confirmingId = null
    if (this.formTitle) this.formTitle.textContent = '编辑入口'
    if (this.submit) this.submit.textContent = '保存修改'
    if (this.cancelEdit) this.cancelEdit.hidden = false
    if (this.nameInput) this.nameInput.value = entry.title
    if (this.iconInput) this.iconInput.value = entry.icon
    if (this.targetInput) this.targetInput.value = targetOf(entry)
    if (this.descriptionInput) this.descriptionInput.value = entry.description
    this.fail('')
    this.say('')
    this.renderList()
    this.formTitle?.scrollIntoView?.({ block: 'nearest' })
    this.nameInput?.focus()
  }

  private async openEntry(entry: EntryView): Promise<void> {
    try {
      await this.service.open(entry.id)
      this.overlay?.close()
    } catch (error) {
      this.fail(error)
      this.screen.toast(errorText(error))
    }
  }

  private async removeEntry(entry: EntryView): Promise<void> {
    if (this.confirmingId !== entry.id) {
      this.confirmingId = entry.id
      if (this.confirmingTimer) clearTimeout(this.confirmingTimer)
      this.confirmingTimer = setTimeout(() => {
        this.confirmingTimer = null
        this.confirmingId = null
        this.renderList()
      }, 3000)
      this.renderList()
      return
    }
    this.confirmingId = null
    if (this.confirmingTimer) clearTimeout(this.confirmingTimer)
    this.confirmingTimer = null
    try {
      const removed = await this.service.remove(entry.id)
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
