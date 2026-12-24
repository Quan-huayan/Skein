import type { Context } from 'cordis'
import type { CommandContributionEntry, CommandRef, NodeRecord, Screen, ScreenOverlay } from '@skein/protocol'
import {
  normalizeSteps,
  type MacroDocument,
  type MacroService,
  type MacroState,
  type MacroStep,
  type MacroTemplate,
} from './service.js'
import { PanelNode, type PanelRuntime } from './panel.js'

export { PanelNode, readPanelOpen } from './panel.js'
export type { PanelNodeConfig, PanelNodes, PanelRuntime, PanelStage } from './panel.js'

const readEditorMacroId = (node: NodeRecord | null | undefined): string | null => {
  if (!node || node.owner !== 'macro') return null
  if (node.data === null || typeof node.data !== 'object' || Array.isArray(node.data)) return null
  const data = node.data as { kind?: unknown; macroId?: unknown }
  if (data.kind !== 'macro-editor-panel') return null
  return typeof data.macroId === 'string' && data.macroId ? data.macroId : null
}

const STYLE_ID = 'skein-macro-ui-style'
const CSS = `
.skein-macro-backdrop, .skein-macro-editor-backdrop { align-items: flex-start !important; padding-top: 7vh !important; }
.skein-macro-panel, .skein-macro-editor-panel { width: min(720px, calc(100vw - 32px)); max-height: min(84vh, 780px); display: flex;
  flex-direction: column; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-stage-item .skein-macro-panel, .skein-stage-item .skein-macro-editor-panel {
  width: 100%; height: 100%; max-width: none; max-height: none; }
.skein-macro-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 18px 20px 12px; }
.skein-macro-title { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.skein-macro-sub { margin: 4px 0 0; color: var(--skein-text-faint); font-size: 11.5px; }
.skein-macro-head-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.skein-macro-head-actions button, .skein-macro-action, .skein-macro-close { height: 28px; padding: 0 9px;
  color: var(--skein-text-muted); background: transparent; border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-macro-head-actions button:hover, .skein-macro-action:hover, .skein-macro-close:hover {
  color: var(--skein-text); background: var(--skein-bg-hover); border-color: var(--skein-border-strong); }
.skein-macro-head-actions .is-primary, .skein-macro-save { color: #fff; background: var(--skein-accent-fill);
  border: 1px solid var(--skein-accent-fill); border-radius: var(--skein-radius-m); height: 30px; padding: 0 12px;
  font: 11.5px/1 var(--skein-font-ui); cursor: pointer; }
.skein-macro-head-actions .is-primary:hover, .skein-macro-save:hover { background: var(--skein-accent-fill-hover); }
.skein-macro-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 0 20px 16px; }
.skein-macro-section-title { margin: 16px 0 6px; color: var(--skein-text-faint); font-size: 10.5px; font-weight: 600;
  letter-spacing: .06em; text-transform: uppercase; }
.skein-macro-section-title:first-child { margin-top: 4px; }
.skein-macro-row { display: flex; align-items: center; gap: 9px; padding: 8px 9px; margin-bottom: 5px;
  background: var(--skein-bg-alt); border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-macro-row-main { flex: 1; min-width: 0; }
.skein-macro-row-title { color: var(--skein-text); font-size: 12.5px; font-weight: 550; overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.skein-macro-row-sub { margin-top: 2px; color: var(--skein-text-faint); font-size: 10.5px; line-height: 1.4;
  overflow-wrap: anywhere; }
.skein-macro-row-badge { display: inline-flex; align-items: center; height: 17px; padding: 0 5px; margin-right: 6px;
  color: var(--skein-accent); background: var(--skein-accent-soft); border: 1px solid var(--skein-accent-line);
  border-radius: 999px; font-size: 9px; font-weight: 600; letter-spacing: .04em; vertical-align: 1px; }
.skein-macro-row-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; flex: none;
  max-width: 58%; }
.skein-macro-empty { padding: 16px 12px; color: var(--skein-text-faint); font-size: 11.5px; text-align: center;
  border: 1px dashed var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-macro-hint { margin: 8px 0 0; color: var(--skein-text-faint); font-size: 10.5px; line-height: 1.55; }
.skein-macro-editor-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 0 20px 16px; }
.skein-macro-field { display: flex; flex-direction: column; gap: 4px; margin-top: 10px; color: var(--skein-text-faint);
  font-size: 10.5px; }
.skein-macro-field input, .skein-macro-field textarea, .skein-macro-field select {
  width: 100%; box-sizing: border-box; padding: 7px 9px; color: var(--skein-text); background: var(--skein-bg-input);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m);
  font: 12px/1.45 var(--skein-font-ui); }
.skein-macro-field textarea { min-height: 72px; resize: vertical; }
.skein-macro-field input:focus, .skein-macro-field textarea:focus, .skein-macro-field select:focus {
  outline: none; border-color: var(--skein-accent); box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-macro-field-inline { flex-direction: row; align-items: center; justify-content: space-between; gap: 10px; }
.skein-macro-field-inline input { width: 16px; height: 16px; }
.skein-macro-steps { display: flex; flex-direction: column; gap: 5px; margin: 6px 0 0; padding: 0; list-style: none; }
.skein-macro-step { display: flex; align-items: center; gap: 8px; padding: 7px 8px; background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-macro-step-index { flex: none; width: 18px; color: var(--skein-text-faint); font: 10px/1 var(--skein-font-mono);
  text-align: center; }
.skein-macro-step-body { flex: 1; min-width: 0; }
.skein-macro-step-title { color: var(--skein-text); font-size: 12px; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; }
.skein-macro-step-sub { color: var(--skein-text-faint); font-size: 10px; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; }
.skein-macro-step-actions { display: flex; gap: 3px; flex: none; }
.skein-macro-step-actions button { width: 25px; height: 25px; padding: 0; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); cursor: pointer; }
.skein-macro-step-actions button:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-macro-step-actions button:disabled { opacity: .3; cursor: default; }
.skein-macro-add { display: flex; flex-direction: column; gap: 7px; padding: 10px; margin-top: 6px;
  border: 1px dashed var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-macro-add-title { color: var(--skein-text-muted); font-size: 11px; font-weight: 600; }
.skein-macro-add-row { display: flex; gap: 6px; align-items: center; }
.skein-macro-add-row > * { min-width: 0; }
.skein-macro-add-row select, .skein-macro-add-row input { flex: 1; }
.skein-macro-add-row button, .skein-macro-add > button { flex: none; height: 30px; padding: 0 10px; color: var(--skein-text);
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-macro-add-row button:hover, .skein-macro-add > button:hover { background: var(--skein-bg-hover); }
.skein-macro-error { min-height: 18px; padding-top: 7px; color: var(--skein-danger); font-size: 10.5px; }
.skein-macro-editor-foot { display: flex; justify-content: flex-end; gap: 6px; padding: 10px 20px 15px;
  border-top: 1px solid var(--skein-border); }
.skein-macro-editor-foot button { height: 30px; padding: 0 12px; color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); font: 11.5px/1 var(--skein-font-ui); cursor: pointer; }
.skein-macro-editor-foot button:hover { background: var(--skein-bg-hover); }
.skein-macro-editor-foot .skein-macro-save { color: #fff; }
@media (max-width: 620px) {
  .skein-macro-backdrop, .skein-macro-editor-backdrop { padding: 12px 8px !important; }
  .skein-macro-panel, .skein-macro-editor-panel { width: calc(100vw - 16px); max-height: calc(100dvh - 24px); }
  .skein-macro-head, .skein-macro-scroll, .skein-macro-editor-scroll, .skein-macro-editor-foot {
    padding-left: 12px; padding-right: 12px; }
  .skein-macro-row { flex-wrap: wrap; }
  .skein-macro-row-actions { max-width: 100%; justify-content: flex-start; }
  .skein-macro-add-row { flex-wrap: wrap; }
  .skein-macro-add-row select, .skein-macro-add-row input { flex-basis: 100%; }
}
`

let styleInjected = false
function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.append(style)
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const stateOf = (raw: unknown): MacroState => {
  const state = asRecord(raw)
  return {
    ...(typeof state.description === 'string' && state.description ? { description: state.description } : {}),
    steps: normalizeSteps(state.steps),
  }
}

const stepLabel = (step: MacroStep): string =>
  step.kind === 'command'
    ? `运行命令 ${step.label ?? `${step.command.plugin}/${step.command.name}`}`
    : `新建笔记模板 ${step.title}`

const stepSub = (step: MacroStep): string => {
  if (step.kind === 'command') {
    const args = step.command.args === undefined ? '' : ` · ${JSON.stringify(step.command.args)}`
    return `${step.command.plugin}/${step.command.name}${args}`
  }
  return `${step.open ? '创建并打开' : '创建'} · 模板来源${step.source ? '' : '（默认标题）'}`
}

/** 宏面板：管理功能节点、克隆、放到画布、宏模板。 */
export class MacroPanel {
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private surfaceHost: HTMLElement | null = null
  private scroll: HTMLElement | null = null
  private editor: MacroEditor | null = null
  private runtime: PanelRuntime | undefined
  private readonly panelNode = new PanelNode({ owner: 'macro', kind: 'macro-panel', id: 'macro-panel' })

  constructor(
    private readonly ctx: Context,
    private readonly service: MacroService,
    private readonly screen: Screen,
  ) {}

  close(): void {
    const overlay = this.overlay
    if (overlay) {
      overlay.close()
      return
    }
    if (!this.panelNode.usesSurface) return
    this.panelNode.hide()
    this.editor?.close()
  }

  open(): void {
    if (this.panelNode.usesSurface) {
      this.panelNode.show()
      this.render()
      this.focusPanel()
      return
    }
    if (this.panel) return
    injectStyle()
    const overlay = this.screen.overlay({
      label: '宏',
      className: 'skein-macro-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay !== overlay) return
        this.editor?.close()
        this.editor = null
        this.overlay = null
        this.panel = null
        this.scroll = null
      },
    })
    this.overlay = overlay
    const panel = this.createPanel()
    overlay.element.append(panel)
    this.focusPanel()
  }

  private createPanel(): HTMLElement {
    injectStyle()
    const panel = document.createElement('section')
    panel.className = 'skein-macro-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', '宏')
    this.panel = panel

    const head = document.createElement('header')
    head.className = 'skein-macro-head'
    const heading = document.createElement('div')
    const title = document.createElement('h2')
    title.className = 'skein-macro-title'
    title.textContent = '宏'
    const sub = document.createElement('p')
    sub.className = 'skein-macro-sub'
    sub.textContent = '功能节点 · 克隆 · 笔记模板 · 可复用宏模板'
    heading.append(title, sub)
    const actions = document.createElement('div')
    actions.className = 'skein-macro-head-actions'
    const create = document.createElement('button')
    create.type = 'button'
    create.className = 'is-primary'
    create.textContent = '新建宏'
    create.addEventListener('click', () => {
      void this.createMacro()
    })
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'skein-macro-close'
    close.textContent = '关闭'
    close.addEventListener('click', () => this.close())
    actions.append(create, close)
    head.append(heading, actions)

    const scroll = document.createElement('div')
    scroll.className = 'skein-macro-scroll'
    this.scroll = scroll
    panel.append(head, scroll)
    this.render()
    return panel
  }

  attachPanel(host: HTMLElement, node: NodeRecord): void {
    injectStyle()
    this.surfaceHost = host
    this.panelNode.sync(node)
    if (this.panel && this.panel.parentElement !== host) this.panel.remove()
    if (!this.panel) this.panel = this.createPanel()
    if (this.panel.parentElement !== host) host.append(this.panel)
    this.render()
  }

  detachPanel(host: HTMLElement): void {
    if (this.panel?.parentElement !== host) return
    this.panel.remove()
    this.panel = null
    this.surfaceHost = null
    this.scroll = null
  }

  focusPanel(): void {
    this.panel?.querySelector<HTMLElement>('button')?.focus()
  }

  focusEditorPanel(): void {
    this.editor?.focusPanel()
  }

  setSurfaceRuntime(runtime: PanelRuntime | undefined): void {
    this.runtime = runtime
    this.panelNode.setRuntime(runtime)
    this.editor?.setSurfaceRuntime(runtime)
  }

  teardown(): void {
    const overlay = this.overlay
    if (overlay) overlay.close()
    this.editor?.teardown()
    this.editor = null
  }

  attachEditorPanel(host: HTMLElement, node: NodeRecord): void {
    const macroId = readEditorMacroId(node)
    if (!macroId) return
    if (!this.editor || this.editor.macroId !== macroId) {
      this.editor?.teardown()
      this.editor = this.createEditor(macroId)
    }
    this.editor.setSurfaceRuntime(this.runtime)
    this.editor.attachPanel(host, node)
  }

  detachEditorPanel(host: HTMLElement): void {
    this.editor?.detachPanel(host)
  }

  private async createMacro(): Promise<void> {
    const count = this.service.functionalNodes().filter((node) => node.type === 'macro').length
    const node = await this.service.createMacro(`新宏 ${count + 1}`).catch((error: unknown) => {
      this.screen.toast(error instanceof Error ? error.message : '新建宏失败')
      return null
    })
    if (!node) return
    this.render()
    this.openEditor(node.id)
  }

  private createEditor(id: string): MacroEditor {
    const editor = new MacroEditor(this.ctx, this.service, this.screen, id, () => {
      if (!editor.usesSurface) this.editor = null
      this.render()
    })
    editor.setSurfaceRuntime(this.runtime)
    return editor
  }

  private openEditor(id: string): void {
    if (this.editor?.usesSurface) {
      this.editor.openFor(id)
      return
    }
    if (this.editor) this.editor.close()
    const editor = this.createEditor(id)
    this.editor = editor
    editor.open()
  }

  private commandEntries(): CommandContributionEntry[] {
    return this.ctx.commands.contributions()
  }

  private render(): void {
    const scroll = this.scroll
    if (!scroll) return
    scroll.replaceChildren()

    const nodes = this.service.functionalNodes()
    scroll.append(this.sectionTitle('画布上的功能节点'))
    if (nodes.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-macro-empty'
      empty.textContent = '把顶栏按钮拖到画布，或从下面的命令列表放到画布。'
      scroll.append(empty)
    }
    for (const node of nodes) {
      const row = document.createElement('div')
      row.className = 'skein-macro-row'
      const main = document.createElement('div')
      main.className = 'skein-macro-row-main'
      const title = document.createElement('div')
      title.className = 'skein-macro-row-title'
      const badge = document.createElement('span')
      badge.className = 'skein-macro-row-badge'
      badge.textContent = node.type === 'macro' ? '宏' : '命令'
      title.append(badge, node.label)
      const sub = document.createElement('div')
      sub.className = 'skein-macro-row-sub'
      sub.textContent =
        node.type === 'macro'
          ? `${node.steps} 个步骤${node.description ? ` · ${node.description}` : ''}`
          : node.description ?? node.id
      main.append(title, sub)
      const actions = document.createElement('div')
      actions.className = 'skein-macro-row-actions'
      actions.append(
        this.action('运行', () => {
          void this.service
            .runNode(node.id)
            .then(() => this.render())
            .catch((error: unknown) => {
              this.screen.toast(error instanceof Error ? error.message : '运行失败')
            })
        }),
        this.action('克隆', () => {
          void this.service
            .cloneNode(node.id)
            .then(() => this.render())
            .catch((error: unknown) => {
              this.screen.toast(error instanceof Error ? error.message : '克隆失败')
            })
        }),
      )
      if (node.type === 'macro') {
        actions.append(
          this.action('编辑', () => this.openEditor(node.id)),
          this.action('存为模板', () => {
            void this.service
              .saveTemplate(node.id)
              .then(() => {
                this.screen.toast('已保存为宏模板')
                this.render()
              })
              .catch((error: unknown) => {
                this.screen.toast(error instanceof Error ? error.message : '保存模板失败')
              })
          }),
        )
      }
      row.append(main, actions)
      scroll.append(row)
    }

    scroll.append(this.sectionTitle('插件命令'))
    const entries = this.commandEntries()
    if (entries.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-macro-empty'
      empty.textContent = '没有带按钮贡献的命令'
      scroll.append(empty)
    }
    for (const entry of entries) {
      const row = document.createElement('div')
      row.className = 'skein-macro-row'
      const main = document.createElement('div')
      main.className = 'skein-macro-row-main'
      const title = document.createElement('div')
      title.className = 'skein-macro-row-title'
      title.textContent = `${entry.contribution.icon ?? '·'} ${entry.contribution.label}`
      const sub = document.createElement('div')
      sub.className = 'skein-macro-row-sub'
      sub.textContent = `${entry.ref.plugin}/${entry.ref.name}${entry.contribution.description ? ` · ${entry.contribution.description}` : ''}`
      main.append(title, sub)
      const actions = document.createElement('div')
      actions.className = 'skein-macro-row-actions'
      actions.append(
        this.action('放到画布', () => {
          void this.service
            .placeCommand(entry.ref, entry.contribution)
            .then(() => this.render())
            .catch((error: unknown) => {
              this.screen.toast(error instanceof Error ? error.message : '放到画布失败')
            })
        }),
      )
      row.append(main, actions)
      scroll.append(row)
    }

    scroll.append(this.sectionTitle('宏模板'))
    const templates = this.service.templates()
    if (templates.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-macro-empty'
      empty.textContent = '在宏的「存为模板」里把当前步骤组合保存下来，之后可以按模板新建节点。'
      scroll.append(empty)
    }
    for (const template of templates) {
      scroll.append(this.templateRow(template))
    }
    const hint = document.createElement('p')
    hint.className = 'skein-macro-hint'
    hint.textContent =
      '模板中的笔记步骤支持 {{date}} / {{time}} / {{title}} 占位符。新建的宏会先出现在画布上，再按模板步骤执行；模板只是约定，不会覆盖已有笔记。'
    scroll.append(hint)
  }

  private templateRow(template: MacroTemplate): HTMLElement {
    const row = document.createElement('div')
    row.className = 'skein-macro-row'
    const main = document.createElement('div')
    main.className = 'skein-macro-row-main'
    const title = document.createElement('div')
    title.className = 'skein-macro-row-title'
    title.textContent = template.name
    const sub = document.createElement('div')
    sub.className = 'skein-macro-row-sub'
    sub.textContent = `${template.steps.length} 个步骤${template.description ? ` · ${template.description}` : ''}`
    main.append(title, sub)
    const actions = document.createElement('div')
    actions.className = 'skein-macro-row-actions'
    actions.append(
      this.action('新建节点', () => {
        void this.service
          .createFromTemplate(template.id)
          .then((node) => {
            this.render()
            if (node) this.openEditor(node.id)
          })
          .catch((error: unknown) => {
            this.screen.toast(error instanceof Error ? error.message : '按模板新建失败')
          })
      }),
      this.action('删除模板', () => {
        void this.service
          .removeTemplate(template.id)
          .then(() => this.render())
          .catch((error: unknown) => {
            this.screen.toast(error instanceof Error ? error.message : '删除模板失败')
          })
      }),
    )
    row.append(main, actions)
    return row
  }

  private sectionTitle(text: string): HTMLElement {
    const heading = document.createElement('div')
    heading.className = 'skein-macro-section-title'
    heading.textContent = text
    return heading
  }

  private action(label: string, run: () => void): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'skein-macro-action'
    button.textContent = label
    button.addEventListener('click', run)
    return button
  }
}

/** 宏编辑器：管理步骤、命令参数与笔记模板，不改正在运行的节点。 */
export class MacroEditor {
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private surfaceHost: HTMLElement | null = null
  private readonly panelNode = new PanelNode({ owner: 'macro', kind: 'macro-editor-panel', id: 'macro-editor-panel' })
  private opening = false
  private steps: MacroStep[] = []
  private stepList: HTMLElement | null = null
  private error: HTMLElement | null = null
  private nameInput: HTMLInputElement | null = null
  private descriptionInput: HTMLInputElement | null = null

  constructor(
    private readonly ctx: Context,
    private readonly service: MacroService,
    private readonly screen: Screen,
    private id: string,
    private readonly onSaved: () => void,
  ) {}

  get macroId(): string {
    return this.id
  }

  get usesSurface(): boolean {
    return this.panelNode.usesSurface
  }

  openFor(id: string): void {
    this.id = id
    this.open()
  }

  open(): void {
    const macro = this.service.getMacro(this.id)
    if (!macro) {
      this.screen.toast('宏节点不存在')
      return
    }
    injectStyle()
    this.steps = macro.steps.map((step) => JSON.parse(JSON.stringify(step)) as MacroStep)
    if (this.panelNode.usesSurface) {
      this.opening = true
      const record = this.panelNode.show({ macroId: this.id })
      this.opening = false
      if (!record) return
      this.mountPanel(macro)
      this.focusPanel()
      return
    }
    const overlay = this.screen.overlay({
      label: '编辑宏',
      className: 'skein-macro-editor-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay !== overlay) return
        this.overlay = null
        this.panel = null
        this.stepList = null
        this.error = null
        this.nameInput = null
        this.descriptionInput = null
      },
    })
    this.overlay = overlay
    overlay.element.append(this.createPanel(macro))
    this.focusPanel()
  }

  private createPanel(macro: MacroDocument): HTMLElement {
    injectStyle()
    const panel = document.createElement('section')
    panel.className = 'skein-macro-editor-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', `编辑宏：${macro.name}`)
    this.panel = panel

    const head = document.createElement('header')
    head.className = 'skein-macro-head'
    const heading = document.createElement('div')
    const title = document.createElement('h2')
    title.className = 'skein-macro-title'
    title.textContent = '编辑宏'
    const sub = document.createElement('p')
    sub.className = 'skein-macro-sub'
    sub.textContent = '步骤按顺序执行；命令参数用 JSON 填写'
    heading.append(title, sub)
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'skein-macro-close'
    close.textContent = '关闭'
    close.addEventListener('click', () => this.close())
    head.append(heading, close)

    const scroll = document.createElement('div')
    scroll.className = 'skein-macro-editor-scroll'
    const name = this.field(scroll, '名称', 'input') as HTMLInputElement
    name.value = macro.name
    this.nameInput = name
    const description = this.field(scroll, '说明（可选）', 'input') as HTMLInputElement
    description.value = macro.description ?? ''
    this.descriptionInput = description

    const stepTitle = document.createElement('div')
    stepTitle.className = 'skein-macro-section-title'
    stepTitle.textContent = '步骤'
    scroll.append(stepTitle)
    const list = document.createElement('ol')
    list.className = 'skein-macro-steps'
    this.stepList = list
    scroll.append(list)

    const addCommand = document.createElement('div')
    addCommand.className = 'skein-macro-add'
    const addCommandTitle = document.createElement('div')
    addCommandTitle.className = 'skein-macro-add-title'
    addCommandTitle.textContent = '添加命令步骤'
    const commandRow = document.createElement('div')
    commandRow.className = 'skein-macro-add-row'
    const select = document.createElement('select')
    select.setAttribute('aria-label', '选择要运行的命令')
    const contributions = this.ctx.commands.contributions().filter((entry) => entry.ref.plugin !== 'macro')
    for (const entry of contributions) {
      const option = document.createElement('option')
      option.value = `${entry.ref.plugin}/${entry.ref.name}`
      option.textContent = `${entry.contribution.icon ?? ''} ${entry.contribution.label} (${entry.ref.plugin}/${entry.ref.name})`
      option.dataset.index = String(contributions.indexOf(entry))
      select.append(option)
    }
    const argsInput = document.createElement('input')
    argsInput.type = 'text'
    argsInput.placeholder = '参数 JSON（可空）'
    argsInput.setAttribute('aria-label', '命令参数 JSON')
    const add = document.createElement('button')
    add.type = 'button'
    add.textContent = '添加'
    add.addEventListener('click', () => {
      const entry = contributions.find((item) => `${item.ref.plugin}/${item.ref.name}` === select.value)
      if (!entry) return
      let args: unknown
      if (argsInput.value.trim()) {
        try {
          args = JSON.parse(argsInput.value)
        } catch {
          this.say('命令参数不是合法 JSON')
          return
        }
      }
      this.steps.push({
        id: `step-${globalThis.crypto.randomUUID().slice(0, 8)}`,
        kind: 'command',
        command: { ...entry.ref, ...(args === undefined ? {} : { args }) },
        label: entry.contribution.label,
      })
      argsInput.value = ''
      this.renderSteps()
    })
    commandRow.append(select, argsInput, add)
    addCommand.append(addCommandTitle, commandRow)

    const addNote = document.createElement('div')
    addNote.className = 'skein-macro-add'
    const addNoteTitle = document.createElement('div')
    addNoteTitle.className = 'skein-macro-add-title'
    addNoteTitle.textContent = '添加笔记模板步骤'
    const noteTitle = document.createElement('input')
    noteTitle.type = 'text'
    noteTitle.placeholder = '笔记标题，支持 {{date}}'
    noteTitle.setAttribute('aria-label', '模板笔记标题')
    const noteSource = document.createElement('textarea')
    noteSource.placeholder = 'Markdown 模板源，例如 # {{title}}\n\n## 今日记录\n'
    noteSource.setAttribute('aria-label', '模板笔记正文')
    const noteRow = document.createElement('div')
    noteRow.className = 'skein-macro-add-row'
    const openLabel = document.createElement('label')
    openLabel.style.cssText = 'display:flex;align-items:center;gap:5px;color:var(--skein-text-muted);font-size:10.5px'
    const open = document.createElement('input')
    open.type = 'checkbox'
    open.checked = true
    openLabel.append(open, '创建后打开')
    const addNoteButton = document.createElement('button')
    addNoteButton.type = 'button'
    addNoteButton.textContent = '添加'
    addNoteButton.addEventListener('click', () => {
      this.steps.push({
        id: `step-${globalThis.crypto.randomUUID().slice(0, 8)}`,
        kind: 'note',
        title: noteTitle.value.trim() || '未命名笔记',
        ...(noteSource.value ? { source: noteSource.value } : {}),
        ...(open.checked ? { open: true } : {}),
      })
      noteTitle.value = ''
      noteSource.value = ''
      this.renderSteps()
    })
    noteRow.append(openLabel, addNoteButton)
    addNote.append(addNoteTitle, noteTitle, noteSource, noteRow)

    const error = document.createElement('div')
    error.className = 'skein-macro-error'
    this.error = error
    scroll.append(addCommand, addNote, error)

    const foot = document.createElement('footer')
    foot.className = 'skein-macro-editor-foot'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = '取消'
    cancel.addEventListener('click', () => this.close())
    const save = document.createElement('button')
    save.type = 'button'
    save.className = 'skein-macro-save'
    save.textContent = '保存'
    save.addEventListener('click', () => {
      const nameValue = this.nameInput?.value.trim() ?? ''
      if (!nameValue) {
        this.say('宏名称不能为空')
        return
      }
      void this.service
        .updateMacro(this.id, {
          name: nameValue,
          description: this.descriptionInput?.value ?? '',
          steps: this.steps,
        })
        .then(() => {
          this.close()
          this.onSaved()
        })
        .catch((errorValue: unknown) => {
          this.say(errorValue instanceof Error ? errorValue.message : '保存失败')
        })
    })
    foot.append(cancel, save)
    panel.append(head, scroll, foot)
    this.renderSteps()
    return panel
  }

  private mountPanel(macro: MacroDocument): void {
    const panel = this.createPanel(macro)
    this.panel = panel
    if (this.surfaceHost) this.surfaceHost.replaceChildren(panel)
  }

  attachPanel(host: HTMLElement, node: NodeRecord): void {
    injectStyle()
    this.surfaceHost = host
    this.panelNode.sync(node)
    const macroId = readEditorMacroId(node)
    if (macroId) this.id = macroId
    if (this.opening) return
    const macro = this.service.getMacro(this.id)
    if (!macro) return
    this.steps = macro.steps.map((step) => JSON.parse(JSON.stringify(step)) as MacroStep)
    if (!this.panel || this.panel.parentElement !== host) {
      const panel = this.createPanel(macro)
      host.replaceChildren(panel)
    }
  }

  detachPanel(host: HTMLElement): void {
    if (this.panel?.parentElement !== host) return
    this.panel.remove()
    this.panel = null
    this.surfaceHost = null
    this.stepList = null
    this.error = null
    this.nameInput = null
    this.descriptionInput = null
  }

  focusPanel(): void {
    this.nameInput?.focus()
  }

  setSurfaceRuntime(runtime: PanelRuntime | undefined): void {
    this.panelNode.setRuntime(runtime)
  }

  teardown(): void {
    const overlay = this.overlay
    if (overlay) overlay.close()
  }

  close(): void {
    const overlay = this.overlay
    if (overlay) {
      overlay.close()
      return
    }
    if (!this.panelNode.usesSurface) return
    this.panelNode.hide()
  }

  private field(parent: HTMLElement, label: string, kind: 'input'): HTMLElement {
    const wrap = document.createElement('label')
    wrap.className = 'skein-macro-field'
    wrap.textContent = label
    const input = document.createElement('input')
    input.type = 'text'
    wrap.append(input)
    parent.append(wrap)
    return kind === 'input' ? input : input
  }

  private renderSteps(): void {
    const list = this.stepList
    if (!list) return
    list.replaceChildren()
    if (this.steps.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-macro-empty'
      empty.textContent = '还没有步骤；在下面添加命令或笔记模板。'
      list.append(empty)
      return
    }
    this.steps.forEach((step, index) => {
      const item = document.createElement('li')
      item.className = 'skein-macro-step'
      const stepIndex = document.createElement('span')
      stepIndex.className = 'skein-macro-step-index'
      stepIndex.textContent = String(index + 1)
      const body = document.createElement('div')
      body.className = 'skein-macro-step-body'
      const title = document.createElement('div')
      title.className = 'skein-macro-step-title'
      title.textContent = stepLabel(step)
      const sub = document.createElement('div')
      sub.className = 'skein-macro-step-sub'
      sub.textContent = stepSub(step)
      body.append(title, sub)
      const actions = document.createElement('div')
      actions.className = 'skein-macro-step-actions'
      const up = document.createElement('button')
      up.type = 'button'
      up.textContent = '↑'
      up.title = '上移'
      up.disabled = index === 0
      up.addEventListener('click', () => {
        const previous = this.steps[index - 1]
        if (!previous) return
        this.steps.splice(index - 1, 0, this.steps.splice(index, 1)[0] as MacroStep)
        this.renderSteps()
      })
      const down = document.createElement('button')
      down.type = 'button'
      down.textContent = '↓'
      down.title = '下移'
      down.disabled = index === this.steps.length - 1
      down.addEventListener('click', () => {
        const next = this.steps[index + 1]
        if (!next) return
        this.steps.splice(index + 1, 0, this.steps.splice(index, 1)[0] as MacroStep)
        this.renderSteps()
      })
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.textContent = '✕'
      remove.title = '删除步骤'
      remove.addEventListener('click', () => {
        this.steps.splice(index, 1)
        this.renderSteps()
      })
      actions.append(up, down, remove)
      item.append(stepIndex, body, actions)
      list.append(item)
    })
  }

  private say(message: string): void {
    if (this.error) this.error.textContent = message
  }
}

export type { CommandRef }
