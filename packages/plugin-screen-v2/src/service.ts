import { Service, type Context } from 'cordis'
import type { Screen, ScreenOverlay, ScreenOverlayOptions } from '@skein/protocol'

const STYLE_ID = 'skein-screen-style'
const CSS = `
.skein-screen { position: absolute; inset: 0; z-index: 60; pointer-events: none;
  font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-screen-overlay { position: absolute; inset: 0; z-index: 1000; pointer-events: auto;
  display: flex; align-items: center; justify-content: center; padding: 24px;
  background: rgba(0,0,0,.42); backdrop-filter: blur(2px); }
.skein-screen-overlay[data-align="start"] { align-items: flex-start; padding-top: 12vh; }
.skein-screen-toast { position: absolute; left: 50%; bottom: 30px; transform: translateX(-50%);
  z-index: 1200; pointer-events: none; max-width: min(560px, calc(100vw - 32px));
  padding: 9px 15px; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: 999px;
  box-shadow: var(--skein-shadow-2); font-size: 12px; line-height: 1.45;
  animation: skein-toast-in .14s ease-out; }
@keyframes skein-toast-in { from { opacity: 0; transform: translate(-50%, 6px); } }
@media (prefers-reduced-motion: reduce) { .skein-screen-toast { animation: none; } }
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

interface OverlayEntry {
  id: number
  root: HTMLElement
  options: ScreenOverlayOptions
  previousFocus: Element | null
  closed: boolean
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => {
    if (el.hidden) return false
    if (el.getAttribute('aria-hidden') === 'true') return false
    return el.tabIndex !== -1 || el.tagName === 'INPUT'
  })
}

/**
 * screen 层：viewport 相对，不随 canvas 相机缩放。
 *
 * 这里只有「层」和「浮层栈」；desk/editor 这类持久 surface 由插件挂到
 * `host()` 下，布局进 workspace doc。这样不再有任何组件往 body 挂 fixed 层。
 */
export class ScreenService extends Service implements Screen {
  private hostEl: HTMLElement | null = null
  private readonly stack: OverlayEntry[] = []
  private nextId = 1
  private keydown: ((event: KeyboardEvent) => void) | null = null
  private readonly toasts: HTMLElement[] = []

  constructor(ctx: Context) {
    super(ctx, 'screen')
  }

  mount(host: HTMLElement): void {
    injectStyle()
    if (this.hostEl) {
      // 允许在 ui.mount 之前开浮层（测试 / 早期命令）：把整个 screen 层搬进 host，
      // 已经打开的浮层和 desk 不会因此重建。
      if (this.hostEl.parentElement !== host) host.appendChild(this.hostEl)
      return
    }
    const layer = this.createLayer()
    host.appendChild(layer)
    this.ensureKeys()
  }

  private ensureKeys(): void {
    if (this.keydown) return
    this.keydown = (event: KeyboardEvent) => {
      const top = this.stack.at(-1)
      if (!top) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        this.close(top)
        return
      }
      if (event.key !== 'Tab') return
      const items = focusables(top.root)
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]!
      const last = items.at(-1)!
      const active = document.activeElement
      if (!active || !top.root.contains(active)) {
        event.preventDefault()
        first.focus()
        return
      }
      if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', this.keydown, true)
  }

  /** 没有 ui.mount 时的兜底：仍然只有这一个 screen host，组件不用碰 body。 */
  private ensureHost(): HTMLElement {
    if (this.hostEl) return this.hostEl
    injectStyle()
    const layer = this.createLayer()
    document.body.append(layer)
    this.ensureKeys()
    return layer
  }

  private createLayer(): HTMLElement {
    const layer = document.createElement('div')
    layer.className = 'skein-screen'
    layer.dataset.screen = ''
    this.hostEl = layer
    return layer
  }

  host(): HTMLElement | null {
    return this.hostEl ?? (typeof document === 'undefined' ? null : this.ensureHost())
  }

  get overlays(): number {
    return this.stack.length
  }

  overlay(options: ScreenOverlayOptions): ScreenOverlay {
    const layer = this.ensureHost()
    const root = document.createElement('div')
    root.className = `skein-screen-overlay${options.className ? ` ${options.className}` : ''}`
    root.dataset.overlay = options.label
    root.setAttribute('role', 'dialog')
    root.setAttribute('aria-modal', 'true')
    root.setAttribute('aria-label', options.label)
    const entry: OverlayEntry = {
      id: this.nextId++,
      root,
      options,
      previousFocus: document.activeElement,
      closed: false,
    }
    layer.appendChild(root)
    this.stack.push(entry)
    root.addEventListener('pointerdown', (event) => {
      if (event.target !== root) return
      if (options.closeOnBackdrop === false) return
      event.preventDefault()
      this.close(entry)
    })
    // 让调用方先 append 内容，再聚焦第一个可交互元素。
    queueMicrotask(() => {
      if (entry.closed) return
      const target = focusables(root)[0] ?? root
      if (target === root) root.tabIndex = -1
      target.focus()
    })
    return {
      element: root,
      close: () => this.close(entry),
    }
  }

  private close(entry: OverlayEntry): void {
    if (entry.closed) return
    entry.closed = true
    const index = this.stack.indexOf(entry)
    if (index >= 0) this.stack.splice(index, 1)
    entry.root.remove()
    entry.options.onClose?.()
    const previous = entry.previousFocus
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
  }

  toast(message: string, options: { timeout?: number } = {}): void {
    const layer = this.ensureHost()
    const el = document.createElement('div')
    el.className = 'skein-screen-toast'
    el.setAttribute('role', 'status')
    el.textContent = message
    layer.appendChild(el)
    this.toasts.push(el)
    while (this.toasts.length > 3) this.toasts.shift()?.remove()
    const timeout = options.timeout ?? 2200
    setTimeout(() => {
      el.remove()
      const index = this.toasts.indexOf(el)
      if (index >= 0) this.toasts.splice(index, 1)
    }, timeout)
  }

  unmount(): void {
    if (this.keydown) {
      document.removeEventListener('keydown', this.keydown, true)
      this.keydown = null
    }
    for (const entry of [...this.stack].reverse()) {
      entry.closed = true
      entry.root.remove()
    }
    this.stack.length = 0
    for (const toast of this.toasts) toast.remove()
    this.toasts.length = 0
    this.hostEl?.remove()
    this.hostEl = null
  }

  dispose(): void {
    this.unmount()
  }
}
