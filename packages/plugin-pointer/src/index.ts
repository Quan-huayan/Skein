import { Service, type Context } from 'cordis'
import type { Pointer, PointerHandlers, PointerOptions, PointerState } from '@skein/protocol'

export const POINTER_DRAGGING_CLASS = 'skein-pointer-dragging'
const STYLE_ID = 'skein-pointer-style'

const CSS = `
.${POINTER_DRAGGING_CLASS}, .${POINTER_DRAGGING_CLASS} * { cursor: grabbing !important; }
`

let styleInjected = false
const injectStyle = (): void => {
  if (styleInjected || typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.append(style)
}

interface Session {
  handlers: PointerHandlers
  options: Required<Pick<PointerOptions, 'threshold'>> & { indicator: Element | null }
  startX: number
  startY: number
  lastEvent: PointerEvent
  indicator: Element | null
  moved: boolean
  controller: AbortController
}

/**
 * UI 公共指针会话服务。
 *
 * 插件只关心状态变化和业务落点，不再各自维护 window 上的 pointer 监听、
 * 松手兜底。结束路径统一收口到 finish()，并且先清状态、最后才回调，
 * 保证回调里 refresh / reopen 不会看到半截会话。
 *
 * 故意不做 pointer capture：WKWebView 上 capture 会吞掉释放事件。
 */
export class PointerService extends Service implements Pointer {
  private session: Session | null = null

  constructor(ctx: Context) {
    super(ctx, 'pointer')
    injectStyle()
  }

  get active(): boolean {
    return this.session !== null
  }

  begin(event: PointerEvent, handlers: PointerHandlers, options: PointerOptions = {}): boolean {
    if (this.session) return false
    const indicator = options.indicator ?? (event.currentTarget instanceof Element ? event.currentTarget : null)
    const session: Session = {
      handlers,
      options: {
        threshold: options.threshold ?? 3,
        indicator,
      },
      startX: event.clientX,
      startY: event.clientY,
      lastEvent: event,
      indicator,
      moved: false,
      controller: new AbortController(),
    }
    this.session = session
    this.listen(session)
    handlers.onDown?.(this.state(session, event, false))
    return true
  }

  cancel(): boolean {
    const session = this.session
    if (!session) return false
    this.finish(session, 'cancel', session.lastEvent)
    return true
  }

  private listen(session: Session): void {
    const signal = session.controller.signal
    window.addEventListener('pointermove', this.onMove, { capture: true, signal })
    window.addEventListener('pointerup', this.onUp, { capture: true, signal })
    window.addEventListener('pointercancel', this.onCancel, { capture: true, signal })
    // 不要依赖 pointerup 一定到达：WebView 可能丢掉它，底层 mouseup 还在。
    window.addEventListener('mouseup', this.onMouseUp, { capture: true, signal })
    window.addEventListener('blur', this.onBlur, { signal })
    window.addEventListener('pagehide', this.onPageHide, { signal })
    document.addEventListener('visibilitychange', this.onVisibility, { signal })
  }

  private readonly onMove = (event: PointerEvent): void => {
    const session = this.session
    if (!session) return
    session.lastEvent = event
    const moved = session.moved || this.exceeds(event, session)
    if (!moved) return
    if (!session.moved) {
      session.moved = true
      session.indicator?.classList.add(POINTER_DRAGGING_CLASS)
    }
    session.handlers.onMove?.(this.state(session, event, true))
  }

  private readonly onUp = (event: PointerEvent): void => {
    const session = this.session
    if (!session) return
    this.finish(session, 'end', event)
  }

  private readonly onCancel = (event: PointerEvent): void => {
    const session = this.session
    if (!session) return
    this.finish(session, 'cancel', event)
  }

  private readonly onMouseUp = (event: MouseEvent): void => {
    const session = this.session
    if (!session) return
    // 释放事件本身才是收尾依据，不看 button / buttons。
    this.finish(session, 'end', this.pointerReleaseEvent(session, event))
  }

  private readonly onBlur = (): void => {
    const session = this.session
    if (session) this.finish(session, 'cancel', session.lastEvent)
  }

  private readonly onVisibility = (): void => {
    if (document.visibilityState !== 'hidden') return
    const session = this.session
    if (session) this.finish(session, 'cancel', session.lastEvent)
  }

  private readonly onPageHide = (): void => {
    const session = this.session
    if (session) this.finish(session, 'cancel', session.lastEvent)
  }

  private finish(session: Session, reason: 'end' | 'cancel', event: PointerEvent): void {
    if (this.session !== session) return
    const moved = reason === 'end' ? session.moved || this.exceeds(event, session) : session.moved
    this.session = null
    session.indicator?.classList.remove(POINTER_DRAGGING_CLASS)
    session.controller.abort()
    const state = this.state(session, event, moved)
    if (reason === 'end') session.handlers.onEnd?.(state)
    else session.handlers.onCancel?.(state)
  }

  private exceeds(event: PointerEvent, session: Session): boolean {
    const dx = event.clientX - session.startX
    const dy = event.clientY - session.startY
    return Math.abs(dx) + Math.abs(dy) > session.options.threshold
  }

  private state(session: Session, event: PointerEvent, moved: boolean): PointerState {
    return {
      event,
      startX: session.startX,
      startY: session.startY,
      clientX: event.clientX,
      clientY: event.clientY,
      dx: event.clientX - session.startX,
      dy: event.clientY - session.startY,
      moved,
    }
  }

  private pointerReleaseEvent(session: Session, source: MouseEvent): PointerEvent {
    if (typeof PointerEvent === 'undefined') return source as unknown as PointerEvent
    try {
      return new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerType: session.lastEvent.pointerType || 'mouse',
        isPrimary: session.lastEvent.isPrimary,
        clientX: source.clientX,
        clientY: source.clientY,
        screenX: source.screenX,
        screenY: source.screenY,
        ctrlKey: source.ctrlKey,
        shiftKey: source.shiftKey,
        altKey: source.altKey,
        metaKey: source.metaKey,
      })
    } catch {
      return source as unknown as PointerEvent
    }
  }

}

export const name = 'pointer'

export function apply(ctx: Context): void {
  const service = new PointerService(ctx)
  ctx.effect(() => () => {
    service.cancel()
  })
}

export default { name, apply }
