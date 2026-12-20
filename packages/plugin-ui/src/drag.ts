import { Service, type Context } from 'cordis'
import type {
  Drag,
  DragHandlers,
  DragPayload,
  DragState,
} from '@skein/protocol'

interface Session {
  payload: DragPayload
  handlers: DragHandlers
  pointerId: number
  startX: number
  startY: number
  moved: boolean
  capture: Element | null
}

/**
 * 指针拖拽会话的唯一入口。
 *
 * 只负责 threshold / pointer capture / move/up/cancel / cleanup；
 * payload 的语义、drop zone、ghost、DocOp 提交由调用方决定。
 */
export class DragService extends Service implements Drag {
  private session: Session | null = null

  constructor(ctx: Context) {
    super(ctx, 'drag')
  }

  get active(): boolean {
    return this.session !== null
  }

  begin(
    payload: DragPayload,
    event: PointerEvent,
    handlers: DragHandlers,
  ): boolean {
    if (this.session || event.button !== 0) return false
    const capture =
      event.currentTarget instanceof Element ? event.currentTarget : null
    // 不在这里 setPointerCapture：有些 WebView 在 pointerdown 就捕获后不再派发
    // click，顶栏按钮会变成“拖得动、点不动”。等真正越过阈值再捕获。
    this.session = {
      payload,
      handlers,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      capture,
    }
    handlers.onStart?.()
    window.addEventListener('pointermove', this.move)
    window.addEventListener('pointerup', this.up)
    window.addEventListener('pointercancel', this.cancelEvent)
    return true
  }

  cancel(): void {
    const session = this.session
    if (!session) return
    this.cleanup()
    session.handlers.onCancel?.()
  }

  private move = (event: PointerEvent): void => {
    const session = this.session
    if (!session || event.pointerId !== session.pointerId) return
    const dx = event.clientX - session.startX
    const dy = event.clientY - session.startY
    const threshold = session.handlers.threshold ?? 5
    if (!session.moved && Math.hypot(dx, dy) < threshold) return
    if (!session.moved) {
      session.moved = true
      try {
        session.capture?.setPointerCapture?.(session.pointerId)
      } catch {
        // 元素在拖动前已经被 screen reconcile 换掉时，window 上的监听仍然够用。
      }
    }
    session.handlers.onMove(this.state(event, dx, dy, true))
  }

  private up = (event: PointerEvent): void => {
    const session = this.session
    if (!session || event.pointerId !== session.pointerId) return
    const dx = event.clientX - session.startX
    const dy = event.clientY - session.startY
    const moved = session.moved
    this.cleanup()
    session.handlers.onEnd(this.state(event, dx, dy, moved))
  }

  private cancelEvent = (event: PointerEvent): void => {
    const session = this.session
    if (!session || event.pointerId !== session.pointerId) return
    this.cleanup()
    session.handlers.onCancel?.()
  }

  private state(
    event: PointerEvent,
    dx: number,
    dy: number,
    moved: boolean,
  ): DragState {
    return { event, dx, dy, moved }
  }

  private cleanup(): void {
    const session = this.session
    if (!session) return
    this.session = null
    try {
      session.capture?.releasePointerCapture?.(session.pointerId)
    } catch {
      // 捕获元素已经移除时忽略；浏览器会自动释放。
    }
    window.removeEventListener('pointermove', this.move)
    window.removeEventListener('pointerup', this.up)
    window.removeEventListener('pointercancel', this.cancelEvent)
  }
}
