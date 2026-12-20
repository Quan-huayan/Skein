import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from 'cordis'
import { POINTER_DRAGGING_CLASS, PointerService } from '../src/index.js'

let ctx: Context | null = null
let host: HTMLElement | null = null

function pointerEvent(type: string, init: MouseEventInit, pointerId?: number): PointerEvent {
  const event = new MouseEvent(type, init)
  if (pointerId !== undefined) Object.defineProperty(event, 'pointerId', { value: pointerId })
  return event as PointerEvent
}

function setup(): { target: HTMLElement; service: PointerService; onEnd: ReturnType<typeof vi.fn> } {
  ctx = new Context()
  const service = new PointerService(ctx)
  host = document.createElement('div')
  document.body.append(host)
  const target = document.createElement('div')
  target.style.width = '100px'
  target.style.height = '40px'
  host.append(target)
  const onEnd = vi.fn()
  target.addEventListener('pointerdown', (event) => {
    service.begin(event, { onEnd }, { indicator: target })
  })
  return { target, service, onEnd }
}

afterEach(async () => {
  host?.remove()
  host = null
  await ctx?.fiber.dispose()
  ctx = null
})

describe('PointerService', () => {
  it('越过阈值才开始拖动，结束时移除拖拽标识', () => {
    const { target, service, onEnd } = setup()
    const onMove = vi.fn()
    target.addEventListener('pointerdown', (event) => {
      service.cancel()
      service.begin(event, { onMove, onEnd }, { indicator: target })
    })
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
    expect(service.active).toBe(true)
    expect(target.classList.contains(POINTER_DRAGGING_CLASS)).toBe(false)

    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 11, clientY: 11 }))
    expect(onMove).not.toHaveBeenCalled()
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 30, clientY: 20 }))
    expect(onMove).toHaveBeenCalledTimes(1)
    expect(target.classList.contains(POINTER_DRAGGING_CLASS)).toBe(true)

    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 30, clientY: 20 }))
    expect(service.active).toBe(false)
    expect(target.classList.contains(POINTER_DRAGGING_CLASS)).toBe(false)
    expect(onEnd.mock.calls[0]?.[0]).toMatchObject({ moved: true, dx: 20, dy: 10 })
  })

  it('pointerup 丢失但 window 收到 mouseup 时也必须结束拖拽', () => {
    const { target, service, onEnd } = setup()
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 40, clientY: 20 }))
    expect(target.classList.contains(POINTER_DRAGGING_CLASS)).toBe(true)
    // 模拟 WebKit / WebView2 吞掉 pointerup 的情况：只派发底层 mouseup。
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0, buttons: 0, clientX: 45, clientY: 25 }))
    expect(service.active).toBe(false)
    expect(target.classList.contains(POINTER_DRAGGING_CLASS)).toBe(false)
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(onEnd.mock.calls[0]?.[0]).toMatchObject({ moved: true, clientX: 45, clientY: 25 })
  })

  it('正常 pointerup 后再收到 mouseup，不会重复结束', () => {
    const { target, service, onEnd } = setup()
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 40, clientY: 20 }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 40, clientY: 20 }))
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0, buttons: 0, clientX: 40, clientY: 20 }))
    expect(service.active).toBe(false)
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('失焦 / pointercancel 都走取消路径', async () => {
    const cancelCases: Array<(target: HTMLElement) => void> = [
      () => window.dispatchEvent(new Event('blur')),
      () => window.dispatchEvent(new MouseEvent('pointercancel', { clientX: 30, clientY: 20 })),
    ]
    for (const cancel of cancelCases) {
      const { target, service } = setup()
      const onEnd = vi.fn()
      const onCancel = vi.fn()
      target.addEventListener('pointerdown', (event) => {
        service.cancel()
        service.begin(event, { onEnd, onCancel }, { indicator: target })
      })
      target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
      window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1, clientX: 40, clientY: 20 }))
      cancel(target)
      expect(service.active).toBe(false)
      expect(target.classList.contains(POINTER_DRAGGING_CLASS)).toBe(false)
      expect(onEnd).not.toHaveBeenCalled()
      expect(onCancel).toHaveBeenCalledTimes(1)
      host?.remove()
      host = null
      await ctx?.fiber.dispose()
      ctx = null
    }
  })

  it('pointerId 在按下后变化（Wayland / 触控板）也必须正常拖动和收尾', () => {
    const { target, service, onEnd } = setup()
    const child = document.createElement('span')
    target.append(child)
    target.dispatchEvent(pointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }, 1))
    const second = service.begin(
      pointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 20, clientY: 20 }, 2),
      { onEnd: vi.fn() },
      { indicator: target },
    )
    expect(second).toBe(false)
    child.dispatchEvent(pointerEvent('pointermove', { bubbles: true, buttons: 1, clientX: 50, clientY: 20 }, 2))
    child.dispatchEvent(pointerEvent('pointerup', { bubbles: true, clientX: 50, clientY: 20 }, 2))
    expect(service.active).toBe(false)
    expect(onEnd.mock.calls[0]?.[0]).toMatchObject({ moved: true, dx: 40, dy: 10 })
  })
})
