import type { Context } from 'cordis'
import type { NodeRecord, Screen, ScreenOverlay } from '@skein/protocol'
import type { AiEvent, AiService, AiToolEvent } from './service.js'
import { AiError } from './service.js'
import { PanelNode, type PanelRuntime } from './panel.js'

const STYLE_ID = 'skein-ai-style'
const CSS = `
.skein-ai-backdrop { align-items: stretch !important; justify-content: flex-end !important;
  padding: 0 !important; background: rgba(0, 0, 0, .22) !important; backdrop-filter: blur(1px); }
.skein-ai-panel { width: min(480px, 100vw); height: 100%; display: flex; flex-direction: column;
  color: var(--skein-text); background: var(--skein-bg); border-left: 1px solid var(--skein-border-strong);
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-stage-item .skein-ai-panel { width: 100%; height: 100%; max-width: none; border-radius: 0; }
.skein-ai-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 18px 18px 12px; border-bottom: 1px solid var(--skein-border); }
.skein-ai-title { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.skein-ai-sub { margin: 4px 0 0; color: var(--skein-text-faint); font-size: 11px; }
.skein-ai-head-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.skein-ai-icon-button { height: 28px; padding: 0 8px; color: var(--skein-text-muted); background: transparent;
  border: 1px solid transparent; border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui);
  cursor: pointer; }
.skein-ai-icon-button:hover { color: var(--skein-text); background: var(--skein-bg-hover);
  border-color: var(--skein-border); }
.skein-ai-notice { margin: 10px 18px 0; padding: 8px 10px; color: var(--skein-warning);
  background: var(--skein-warning-soft); border: 1px solid var(--skein-warning);
  border-radius: var(--skein-radius-m); font-size: 11.5px; line-height: 1.5; }
.skein-ai-notice button { margin-left: 6px; color: inherit; background: transparent; border: 0;
  text-decoration: underline; cursor: pointer; font: inherit; }
.skein-ai-log { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 16px 10px;
  display: flex; flex-direction: column; gap: 10px; }
.skein-ai-empty { margin: auto; max-width: 280px; text-align: center; color: var(--skein-text-faint);
  font-size: 12px; line-height: 1.7; }
.skein-ai-message { display: flex; flex-direction: column; gap: 3px; max-width: 92%; }
.skein-ai-message.is-user { align-self: flex-end; align-items: flex-end; }
.skein-ai-message.is-assistant { align-self: flex-start; align-items: flex-start; }
.skein-ai-role { color: var(--skein-text-faint); font-size: 10px; letter-spacing: .06em; }
.skein-ai-bubble { padding: 9px 12px; border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-l); font-size: 12.5px; line-height: 1.65; white-space: pre-wrap;
  overflow-wrap: anywhere; }
.skein-ai-message.is-user .skein-ai-bubble { color: var(--skein-text); background: var(--skein-accent-soft);
  border-color: var(--skein-accent-line); border-bottom-right-radius: var(--skein-radius-s); }
.skein-ai-message.is-assistant .skein-ai-bubble { background: var(--skein-bg-secondary);
  border-bottom-left-radius: var(--skein-radius-s); }
.skein-ai-message.is-error .skein-ai-bubble { color: var(--skein-danger); background: var(--skein-danger-soft);
  border-color: var(--skein-danger); }
.skein-ai-trace { align-self: flex-start; max-width: 94%; padding: 5px 8px; color: var(--skein-text-faint);
  background: var(--skein-bg-alt); border: 1px dashed var(--skein-border); border-radius: var(--skein-radius-m);
  font: 10.5px/1.45 var(--skein-font-mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.skein-ai-trace strong { color: var(--skein-text-muted); font-weight: 600; }
.skein-ai-composer { display: flex; flex-direction: column; gap: 8px; padding: 10px 14px 14px;
  border-top: 1px solid var(--skein-border); background: var(--skein-bg-secondary); }
.skein-ai-composer textarea { width: 100%; min-height: 54px; max-height: 180px; resize: vertical;
  padding: 9px 10px; color: var(--skein-text); background: var(--skein-bg-input);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m);
  font: 12.5px/1.5 var(--skein-font-ui); }
.skein-ai-composer textarea:focus { outline: none; border-color: var(--skein-accent);
  box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-ai-composer-row { display: flex; align-items: center; justify-content: space-between; gap: 10px;
  color: var(--skein-text-faint); font-size: 10.5px; }
.skein-ai-composer-actions { display: flex; gap: 6px; }
.skein-ai-send, .skein-ai-stop { height: 32px; padding: 0 14px; border-radius: var(--skein-radius-m);
  font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-ai-send { color: #fff; background: var(--skein-accent-fill); border: 1px solid var(--skein-accent-fill); }
.skein-ai-send:hover { background: var(--skein-accent-fill-hover); }
.skein-ai-send:disabled { opacity: .45; cursor: default; }
.skein-ai-stop { color: var(--skein-text); background: transparent; border: 1px solid var(--skein-border); }
.skein-ai-stop:hover { background: var(--skein-bg-hover); }
.skein-ai-stop[hidden] { display: none; }

.skein-ai-mcp-backdrop { align-items: flex-start !important; padding-top: 8vh !important; }
.skein-ai-mcp-panel { width: min(620px, calc(100vw - 32px)); max-height: min(80vh, 720px); display: flex;
  flex-direction: column; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-stage-item .skein-ai-mcp-panel { width: 100%; height: 100%; max-width: none; max-height: none; }
.skein-ai-mcp-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 18px 18px 12px; }
.skein-ai-mcp-title { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.skein-ai-mcp-sub { margin: 4px 0 0; color: var(--skein-text-faint); font-size: 11px; }
.skein-ai-mcp-close { flex: none; width: 28px; height: 28px; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); cursor: pointer; }
.skein-ai-mcp-close:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-ai-mcp-list { flex: 1; min-height: 80px; overflow-y: auto; padding: 0 18px 10px;
  display: flex; flex-direction: column; gap: 8px; }
.skein-ai-mcp-item { display: flex; align-items: flex-start; gap: 10px; padding: 9px 10px;
  background: var(--skein-bg-alt); border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-ai-mcp-item-body { flex: 1; min-width: 0; }
.skein-ai-mcp-name { color: var(--skein-text); font-size: 12.5px; font-weight: 600; }
.skein-ai-mcp-url { color: var(--skein-text-faint); font: 10.5px/1.4 var(--skein-font-mono);
  overflow-wrap: anywhere; }
.skein-ai-mcp-error { margin-top: 3px; color: var(--skein-danger); font-size: 10.5px; line-height: 1.4;
  overflow-wrap: anywhere; }
.skein-ai-mcp-remove { flex: none; color: var(--skein-text-faint); background: transparent; border: 0;
  font: 11px/1.3 var(--skein-font-ui); cursor: pointer; }
.skein-ai-mcp-remove:hover { color: var(--skein-danger); }
.skein-ai-mcp-empty { padding: 16px 0; color: var(--skein-text-faint); font-size: 12px; text-align: center; }
.skein-ai-mcp-summary { padding: 7px 18px; color: var(--skein-text-faint); font-size: 11px;
  border-top: 1px solid var(--skein-border); }
.skein-ai-mcp-form { display: flex; flex-direction: column; gap: 8px; padding: 12px 18px 16px;
  border-top: 1px solid var(--skein-border); }
.skein-ai-mcp-form input { width: 100%; height: 34px; padding: 0 10px; color: var(--skein-text);
  background: var(--skein-bg-input); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); font: 12px/1.3 var(--skein-font-ui); }
.skein-ai-mcp-form input:focus { outline: none; border-color: var(--skein-accent);
  box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-ai-mcp-form-row { display: flex; align-items: center; gap: 8px; }
.skein-ai-mcp-form-row input[type="text"] { flex: 1; }
.skein-ai-mcp-add { flex: none; height: 34px; padding: 0 14px; color: #fff;
  background: var(--skein-accent-fill); border: 1px solid var(--skein-accent-fill);
  border-radius: var(--skein-radius-m); font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-ai-mcp-add:disabled { opacity: .45; cursor: default; }
.skein-ai-key-control { display: flex; flex-direction: column; gap: 6px; min-width: 220px; }
.skein-ai-key-row { display: flex; align-items: center; gap: 6px; }
.skein-ai-key-row input { flex: 1; min-width: 0; height: 32px; padding: 0 9px; color: var(--skein-text);
  background: var(--skein-bg-input); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); font: 12px/1.3 var(--skein-font-ui); }
.skein-ai-key-row button, .skein-ai-mcp-button { height: 32px; padding: 0 10px; color: var(--skein-text);
  background: var(--skein-bg-alt); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-ai-key-row button:hover, .skein-ai-mcp-button:hover { background: var(--skein-bg-hover); }
.skein-ai-key-state { color: var(--skein-text-faint); font-size: 10.5px; }
@media (max-width: 560px) {
  .skein-ai-panel { width: 100vw; }
  .skein-ai-mcp-backdrop { padding: 16px 8px !important; }
  .skein-ai-mcp-panel { width: calc(100vw - 16px); max-height: calc(100dvh - 32px); }
  .skein-ai-mcp-head, .skein-ai-mcp-list, .skein-ai-mcp-form, .skein-ai-mcp-summary { padding-left: 12px; padding-right: 12px; }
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

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const formatToolArgs = (tool: AiToolEvent): string => {
  try {
    return JSON.stringify(tool.arguments)
  } catch {
    return String(tool.arguments)
  }
}

/** 对话面板：只负责呈现和把用户意图交给 AiService，不直接发 HTTP。 */
export class AiPanel {
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private log: HTMLElement | null = null
  private notice: HTMLElement | null = null
  private input: HTMLTextAreaElement | null = null
  private send: HTMLButtonElement | null = null
  private stop: HTMLButtonElement | null = null
  private busy = false
  private controller: AbortController | null = null
  private history: Array<{ role: 'user' | 'assistant'; content: string }> = []
  private readonly panelNode = new PanelNode({ owner: 'ai', kind: 'ai-panel', id: 'ai-panel' })

  constructor(
    private readonly ctx: Context,
    private readonly service: AiService,
    private readonly mcpPanel: McpPanel,
    private readonly screen: Screen,
  ) {}

  close(): void {
    const overlay = this.overlay
    if (overlay) {
      overlay.close()
      return
    }
    this.controller?.abort()
    this.controller = null
    this.panelNode.hide()
  }

  open(): void {
    if (this.panelNode.usesSurface) {
      this.panelNode.show()
      this.input?.focus()
      return
    }
    if (this.panel) {
      this.input?.focus()
      return
    }
    injectStyle()
    const overlay = this.screen.overlay({
      label: 'AI 助手',
      className: 'skein-ai-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay !== overlay) return
        this.controller?.abort()
        this.controller = null
        this.overlay = null
        this.panel = null
        this.log = null
        this.notice = null
        this.input = null
        this.send = null
        this.stop = null
      },
    })
    this.overlay = overlay
    const panel = this.createPanel()
    overlay.element.append(panel)
    queueMicrotask(() => this.input?.focus())
  }

  private createPanel(): HTMLElement {
    injectStyle()
    const panel = document.createElement('aside')
    panel.className = 'skein-ai-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', 'AI 助手')
    this.panel = panel

    const head = document.createElement('header')
    head.className = 'skein-ai-head'
    const heading = document.createElement('div')
    const title = document.createElement('h2')
    title.className = 'skein-ai-title'
    title.textContent = 'AI 助手'
    const sub = document.createElement('p')
    sub.className = 'skein-ai-sub'
    sub.textContent = 'OpenAI 兼容接口 · 工具调用 · MCP'
    heading.append(title, sub)
    const actions = document.createElement('div')
    actions.className = 'skein-ai-head-actions'
    const mcpButton = this.iconButton('MCP', '管理 MCP 服务器', () => this.mcpPanel.open())
    const settingsButton = this.iconButton('设置', '打开 AI 设置', () => {
      void this.ctx.commands.run({ plugin: 'settings', name: 'open' }).catch(() => undefined)
    })
    const clearButton = this.iconButton('清空', '清空对话', () => {
      this.history = []
      this.log?.replaceChildren()
      this.showEmpty()
      this.scrollToBottom()
      this.input?.focus()
    })
    const closeButton = this.iconButton('✕', '关闭 AI 助手', () => this.close())
    actions.append(mcpButton, settingsButton, clearButton, closeButton)
    head.append(heading, actions)

    const log = document.createElement('div')
    log.className = 'skein-ai-log'
    log.setAttribute('aria-live', 'polite')
    this.log = log
    // 同一会话关闭再打开时保留对话；刷新页面才清空（这是设备内会话状态）。
    for (const message of this.history) this.appendMessage(message.role, message.content ?? '')
    this.showEmpty()

    const composer = document.createElement('div')
    composer.className = 'skein-ai-composer'
    const textarea = document.createElement('textarea')
    textarea.placeholder = '问一个问题，或让助手读写笔记…'
    textarea.setAttribute('aria-label', '对 AI 助手说的话')
    textarea.rows = 2
    this.input = textarea
    const row = document.createElement('div')
    row.className = 'skein-ai-composer-row'
    const hint = document.createElement('span')
    hint.textContent = 'Enter 发送 · Shift+Enter 换行'
    const actionsRow = document.createElement('div')
    actionsRow.className = 'skein-ai-composer-actions'
    const stop = document.createElement('button')
    stop.type = 'button'
    stop.className = 'skein-ai-stop'
    stop.textContent = '停止'
    stop.hidden = true
    this.stop = stop
    const send = document.createElement('button')
    send.type = 'button'
    send.className = 'skein-ai-send'
    send.textContent = '发送'
    send.disabled = true
    this.send = send
    stop.addEventListener('click', () => this.controller?.abort())
    send.addEventListener('click', () => {
      void this.submit()
    })
    textarea.addEventListener('input', () => {
      send.disabled = textarea.value.trim() === '' || this.busy
    })
    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        if (!send.disabled) void this.submit()
      }
    })
    actionsRow.append(stop, send)
    row.append(hint, actionsRow)
    composer.append(textarea, row)
    panel.append(head, log, composer)

    void this.refreshNotice()
    return panel
  }

  /** 舞台把 AI 面板挂进 surface 容器；关闭只隐藏，不销毁节点与 DOM。 */
  attachPanel(host: HTMLElement, node: NodeRecord): void {
    injectStyle()
    if (this.panel && this.panel.parentElement !== host) this.panel.remove()
    if (!this.panel) this.panel = this.createPanel()
    if (this.panel.parentElement !== host) host.append(this.panel)
    this.panelNode.sync(node)
  }

  detachPanel(host: HTMLElement): void {
    if (this.panel?.parentElement !== host) return
    this.panel.remove()
    this.panel = null
    this.log = null
    this.notice = null
    this.input = null
    this.send = null
    this.stop = null
  }

  focusPanel(): void {
    this.input?.focus()
  }

  setSurfaceRuntime(runtime: PanelRuntime | undefined): void {
    this.panelNode.setRuntime(runtime)
  }

  /** 插件卸载：旧浮层关闭、在途请求取消；surface 节点与 open 状态交给舞台。 */
  teardown(): void {
    const overlay = this.overlay
    if (overlay) overlay.close()
    this.controller?.abort()
    this.controller = null
  }

  private iconButton(text: string, label: string, action: () => void): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'skein-ai-icon-button'
    button.textContent = text
    button.title = label
    button.setAttribute('aria-label', label)
    button.addEventListener('click', action)
    return button
  }

  private async refreshNotice(): Promise<void> {
    if (!this.panel) return
    const config = await this.service.config().catch(() => null)
    if (!config || this.notice || !this.panel) return
    if (config.hasApiKey) return
    const notice = document.createElement('div')
    notice.className = 'skein-ai-notice'
    notice.textContent = '尚未配置 API Key。远程模型需要它；本地 OpenAI 兼容服务可以留空。'
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = '打开设置'
    button.addEventListener('click', () => {
      void this.ctx.commands.run({ plugin: 'settings', name: 'open' }).catch(() => undefined)
    })
    notice.append(button)
    this.panel.insertBefore(notice, this.log)
    this.notice = notice
  }

  private showEmpty(): void {
    if (!this.log) return
    if (this.history.length > 0) return
    const empty = document.createElement('div')
    empty.className = 'skein-ai-empty'
    empty.textContent = '可以让我概括画布上的笔记、搜索正文，或调用 MCP 工具。工具调用会显示在对话里。'
    this.log.append(empty)
  }

  private appendMessage(role: 'user' | 'assistant' | 'error', text: string): void {
    if (!this.log) return
    this.log.querySelector('.skein-ai-empty')?.remove()
    const message = document.createElement('div')
    message.className = `skein-ai-message is-${role === 'error' ? 'assistant is-error' : role}`
    const label = document.createElement('span')
    label.className = 'skein-ai-role'
    label.textContent = role === 'user' ? '你' : role === 'error' ? '连接失败' : '助手'
    const bubble = document.createElement('div')
    bubble.className = 'skein-ai-bubble'
    bubble.textContent = text
    message.append(label, bubble)
    this.log.append(message)
    this.scrollToBottom()
  }

  private appendTrace(title: string, detail?: string): void {
    if (!this.log) return
    this.log.querySelector('.skein-ai-empty')?.remove()
    const trace = document.createElement('div')
    trace.className = 'skein-ai-trace'
    const strong = document.createElement('strong')
    strong.textContent = title
    trace.append(strong)
    if (detail) trace.append(`\n${detail}`)
    this.log.append(trace)
    this.scrollToBottom()
  }

  private scrollToBottom(): void {
    if (!this.log) return
    this.log.scrollTop = this.log.scrollHeight
  }

  private setBusy(busy: boolean): void {
    this.busy = busy
    if (this.send) this.send.disabled = busy || (this.input?.value.trim() ?? '') === ''
    if (this.stop) this.stop.hidden = !busy
    if (this.input) this.input.disabled = busy
    if (!busy) {
      this.controller = null
      this.input?.focus()
    }
  }

  private async submit(): Promise<void> {
    if (this.busy || !this.input) return
    const text = this.input.value.trim()
    if (!text) return
    this.input.value = ''
    this.appendMessage('user', text)
    this.history.push({ role: 'user', content: text })
    this.setBusy(true)
    const controller = new AbortController()
    this.controller = controller
    try {
      const result = await this.service.chat({
        messages: this.history,
        signal: controller.signal,
        onEvent: (event) => this.onEvent(event),
      })
      this.history.push({ role: 'assistant', content: result.content })
      this.appendMessage('assistant', result.content || '（空响应）')
    } catch (error) {
      if (this.history.at(-1)?.role === 'user') this.history.pop()
      if (error instanceof AiError && error.code === 'aborted') {
        this.appendTrace('已停止本次回答')
      } else {
        this.appendMessage('error', error instanceof Error ? error.message : String(error))
      }
    } finally {
      this.setBusy(false)
    }
  }

  private onEvent(event: AiEvent): void {
    if (event.type === 'tool-call' && event.tool) {
      this.appendTrace(`调用工具 ${event.tool.name}`, formatToolArgs(event.tool))
      return
    }
    if (event.type === 'tool-result' && event.tool) {
      const result = event.message ?? ''
      this.appendTrace(`工具 ${event.tool.name} 返回`, result.length > 1200 ? `${result.slice(0, 1200)}…` : result)
      return
    }
    if (event.type === 'tool-error' && event.tool) {
      this.appendTrace(`工具 ${event.tool.name} 失败`, event.message ?? '')
    }
  }
}

/** MCP 服务器管理面板；设置页和 AI 面板共用。 */
export class McpPanel {
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private list: HTMLElement | null = null
  private summary: HTMLElement | null = null
  private readonly panelNode = new PanelNode({ owner: 'ai', kind: 'ai-mcp-panel', id: 'ai-mcp-panel' })

  constructor(
    private readonly service: AiService,
    private readonly screen: Screen,
  ) {}

  close(): void {
    const overlay = this.overlay
    if (overlay) {
      overlay.close()
      return
    }
    this.panelNode.hide()
  }

  open(): void {
    if (this.panelNode.usesSurface) {
      this.panelNode.show()
      void this.render()
      return
    }
    if (this.panel) return
    injectStyle()
    const overlay = this.screen.overlay({
      label: 'MCP 服务器',
      className: 'skein-ai-mcp-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay !== overlay) return
        this.overlay = null
        this.panel = null
        this.list = null
        this.summary = null
      },
    })
    this.overlay = overlay
    const panel = this.createPanel()
    overlay.element.append(panel)
  }

  private createPanel(): HTMLElement {
    injectStyle()
    const panel = document.createElement('section')
    panel.className = 'skein-ai-mcp-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', 'MCP 服务器')
    this.panel = panel

    const head = document.createElement('header')
    head.className = 'skein-ai-mcp-head'
    const heading = document.createElement('div')
    const title = document.createElement('h2')
    title.className = 'skein-ai-mcp-title'
    title.textContent = 'MCP 服务器'
    const sub = document.createElement('p')
    sub.className = 'skein-ai-mcp-sub'
    sub.textContent = 'Streamable HTTP · 工具会以 mcp__server__tool 的名字进入 AI 工具列表'
    heading.append(title, sub)
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'skein-ai-mcp-close'
    close.textContent = '✕'
    close.setAttribute('aria-label', '关闭 MCP 服务器')
    close.addEventListener('click', () => this.close())
    head.append(heading, close)

    const list = document.createElement('div')
    list.className = 'skein-ai-mcp-list'
    this.list = list
    const summary = document.createElement('div')
    summary.className = 'skein-ai-mcp-summary'
    this.summary = summary

    const form = document.createElement('form')
    form.className = 'skein-ai-mcp-form'
    const row = document.createElement('div')
    row.className = 'skein-ai-mcp-form-row'
    const name = document.createElement('input')
    name.type = 'text'
    name.placeholder = '名称（例如 GitHub）'
    name.setAttribute('aria-label', 'MCP 服务器名称')
    const url = document.createElement('input')
    url.type = 'text'
    url.placeholder = 'http(s)://…/mcp'
    url.setAttribute('aria-label', 'MCP 服务器地址')
    row.append(name, url)
    const row2 = document.createElement('div')
    row2.className = 'skein-ai-mcp-form-row'
    const token = document.createElement('input')
    token.type = 'password'
    token.placeholder = 'Bearer Token（可选）'
    token.setAttribute('aria-label', 'MCP 访问令牌（可选）')
    const add = document.createElement('button')
    add.type = 'submit'
    add.className = 'skein-ai-mcp-add'
    add.textContent = '添加并刷新'
    row2.append(token, add)
    form.append(row, row2)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!name.value.trim() || !url.value.trim()) return
      add.disabled = true
      void this.service
        .addMcpServer({
          name: name.value,
          url: url.value,
          ...(token.value.trim() ? { headers: { Authorization: `Bearer ${token.value.trim()}` } } : {}),
        })
        .then(() => {
          name.value = ''
          url.value = ''
          token.value = ''
          return this.render()
        })
        .catch((error: unknown) => {
          if (this.summary) this.summary.textContent = error instanceof Error ? error.message : String(error)
        })
        .finally(() => {
          add.disabled = false
        })
    })

    panel.append(head, list, summary, form)
    void this.render()
    return panel
  }

  /** 舞台把 MCP 面板挂进 surface 容器；关闭只隐藏，不销毁节点与 DOM。 */
  attachPanel(host: HTMLElement, node: NodeRecord): void {
    injectStyle()
    if (this.panel && this.panel.parentElement !== host) this.panel.remove()
    if (!this.panel) this.panel = this.createPanel()
    if (this.panel.parentElement !== host) host.append(this.panel)
    this.panelNode.sync(node)
    void this.render()
  }

  detachPanel(host: HTMLElement): void {
    if (this.panel?.parentElement !== host) return
    this.panel.remove()
    this.panel = null
    this.list = null
    this.summary = null
  }

  focusPanel(): void {
    this.panel?.querySelector<HTMLInputElement>('input')?.focus()
  }

  setSurfaceRuntime(runtime: PanelRuntime | undefined): void {
    this.panelNode.setRuntime(runtime)
  }

  /** 插件卸载：只有旧浮层需要关闭；surface 面板的 open 状态保留。 */
  teardown(): void {
    this.overlay?.close()
  }

  private async render(): Promise<void> {
    if (!this.list || !this.summary) return
    const servers = await this.service.mcpServers()
    this.list.replaceChildren()
    if (servers.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-ai-mcp-empty'
      empty.textContent = '还没有 MCP 服务器'
      this.list.append(empty)
    }
    const errors = this.service.mcpErrors()
    for (const server of servers) {
      const item = document.createElement('div')
      item.className = 'skein-ai-mcp-item'
      const body = document.createElement('div')
      body.className = 'skein-ai-mcp-item-body'
      const title = document.createElement('div')
      title.className = 'skein-ai-mcp-name'
      title.textContent = `${server.name} · ${server.id}`
      const url = document.createElement('div')
      url.className = 'skein-ai-mcp-url'
      url.textContent = server.url
      body.append(title, url)
      const error = errors[server.id]
      if (error) {
        const err = document.createElement('div')
        err.className = 'skein-ai-mcp-error'
        err.textContent = error
        body.append(err)
      }
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'skein-ai-mcp-remove'
      remove.textContent = '移除'
      remove.addEventListener('click', () => {
        void this.service.removeMcpServer(server.id).then(() => this.render())
      })
      item.append(body, remove)
      this.list.append(item)
    }
    this.summary.textContent = `${servers.length} 个服务器 · ${this.service.mcpToolCount()} 个 MCP 工具`
  }
}

/** 设置页里的 API Key 控件。值写 app-data Meta，不回显已保存的密钥。 */
export function apiKeyControl(service: AiService): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'skein-ai-key-control'
  const row = document.createElement('div')
  row.className = 'skein-ai-key-row'
  const input = document.createElement('input')
  input.type = 'password'
  input.placeholder = '粘贴新的 API Key'
  input.autocomplete = 'off'
  input.spellcheck = false
  input.setAttribute('aria-label', 'API Key')
  const save = document.createElement('button')
  save.type = 'button'
  save.textContent = '保存'
  const clear = document.createElement('button')
  clear.type = 'button'
  clear.textContent = '清除'
  row.append(input, save, clear)
  const state = document.createElement('span')
  state.className = 'skein-ai-key-state'
  wrap.append(row, state)

  const refresh = async (): Promise<void> => {
    const config = await service.config().catch(() => null)
    state.textContent = config?.hasApiKey ? '已保存（不会在界面中回显）' : '未配置'
  }
  save.addEventListener('click', () => {
    const value = input.value.trim()
    if (!value) return
    void service
      .setApiKey(value)
      .then(() => {
        input.value = ''
        return refresh()
      })
      .catch(() => {
        state.textContent = '保存失败'
      })
  })
  clear.addEventListener('click', () => {
    void service
      .clearApiKey()
      .then(() => refresh())
      .catch(() => {
        state.textContent = '清除失败'
      })
  })
  void refresh()
  return wrap
}

/** 设置页里的 MCP 入口控件。 */
export function mcpControl(mcpPanel: McpPanel): HTMLElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'skein-ai-mcp-button'
  button.textContent = '管理 MCP 服务器'
  button.addEventListener('click', () => mcpPanel.open())
  return button
}
