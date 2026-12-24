import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from 'cordis'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import screen, { ScreenService } from '../src/index.js'

let app: BootedApp | null = null

afterEach(async () => {
  await app?.dispose()
  app = null
  // 兜底 host / 未清理的层都直接挂在 body 上，逐个测试后清场。
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
})

function newService(): { ctx: Context; service: ScreenService } {
  const ctx = new Context()
  return { ctx, service: new ScreenService(ctx) }
}

async function tick(times = 1): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

describe('screen 层（service）', () => {
  it('mount 把唯一的 screen host 挂进宿主；重复 mount 不再生成新层', () => {
    const { service } = newService()
    const host = document.createElement('div')
    document.body.append(host)
    service.mount(host)
    service.mount(host)

    const layers = document.querySelectorAll('.skein-screen')
    expect(layers).toHaveLength(1)
    const layer = layers[0]!
    expect(layer.parentElement).toBe(host)
    expect(service.host()).toBe(layer)
    host.remove()
  })

  it('未 mount 时兜底 host 挂 body；之后 mount 会把整层搬进宿主，浮层不重建', () => {
    const { service } = newService()
    const layer = service.host()
    expect(layer).not.toBeNull()
    expect(layer!.parentElement).toBe(document.body)

    // 兜底阶段就能开浮层（早期命令 / 测试）。
    const overlay = service.overlay({ label: '早期浮层' })
    expect(layer!.contains(overlay.element)).toBe(true)

    const host = document.createElement('div')
    document.body.append(host)
    service.mount(host)
    expect(service.host()).toBe(layer)
    expect(layer!.parentElement).toBe(host)
    expect(layer!.contains(overlay.element)).toBe(true)
    overlay.close()
    host.remove()
  })

  it('overlay 压栈：role / aria / label 语义齐全，Esc 只关栈顶', () => {
    const { service } = newService()
    const host = document.createElement('div')
    document.body.append(host)
    service.mount(host)

    const closed: string[] = []
    const bottom = service.overlay({
      label: '底层浮层',
      onClose: () => closed.push('bottom'),
    })
    const top = service.overlay({
      label: '顶层浮层',
      className: 'my-backdrop',
      onClose: () => closed.push('top'),
    })
    expect(service.overlays).toBe(2)

    expect(bottom.element.getAttribute('role')).toBe('dialog')
    expect(bottom.element.getAttribute('aria-modal')).toBe('true')
    expect(bottom.element.getAttribute('aria-label')).toBe('底层浮层')
    expect(bottom.element.dataset.overlay).toBe('底层浮层')
    expect(bottom.element.className).toBe('skein-screen-overlay')
    expect(top.element.className).toBe('skein-screen-overlay my-backdrop')
    // 后开的浮层在 DOM 后面（栈顶）。
    expect(bottom.element.nextElementSibling).toBe(top.element)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(closed).toEqual(['top'])
    expect(service.overlays).toBe(1)
    expect(top.element.isConnected).toBe(false)
    expect(bottom.element.isConnected).toBe(true)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(closed).toEqual(['top', 'bottom'])
    expect(service.overlays).toBe(0)
    host.remove()
  })

  it('close() 走 onClose 并把焦点还给打开浮层前的元素', async () => {
    const { service } = newService()
    const host = document.createElement('div')
    document.body.append(host)
    service.mount(host)
    const opener = document.createElement('button')
    host.append(opener)
    opener.focus()
    expect(document.activeElement).toBe(opener)

    let closed = 0
    const overlay = service.overlay({ label: '对话框', onClose: () => (closed += 1) })
    const button = document.createElement('button')
    overlay.element.append(button)
    await tick()
    expect(document.activeElement).toBe(button)

    overlay.close()
    expect(closed).toBe(1)
    overlay.close()
    expect(closed).toBe(1) // 重复 close 只生效一次。
    expect(document.activeElement).toBe(opener)
    host.remove()
  })

  it('点遮罩默认关闭；closeOnBackdrop=false 时只有显式 close 生效', () => {
    const { service } = newService()
    service.mount(document.createElement('div'))

    const plain = service.overlay({ label: '可点遮罩' })
    plain.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(service.overlays).toBe(0)

    const locked = service.overlay({ label: '不可点遮罩', closeOnBackdrop: false })
    // 点在遮罩自身（target === root）才被视为遮罩点击。
    locked.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(service.overlays).toBe(1)
    // 点在内容上不算遮罩点击。
    const content = document.createElement('div')
    locked.element.append(content)
    content.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(service.overlays).toBe(1)
    locked.close()
    expect(service.overlays).toBe(0)
  })

  it('Tab 在栈顶浮层内循环；浮层外内容不接住焦点', async () => {
    const { service } = newService()
    const host = document.createElement('div')
    document.body.append(host)
    service.mount(host)
    const outside = document.createElement('button')
    host.append(outside)

    const overlay = service.overlay({ label: '焦点圈' })
    const first = document.createElement('button')
    const last = document.createElement('button')
    overlay.element.append(first, last)
    await tick()

    last.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    expect(document.activeElement).toBe(first)
    first.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))
    expect(document.activeElement).toBe(last)
    overlay.close()
    host.remove()
  })

  it('toast 是 screen host 里的状态条；最多同时 3 条并按时消失', () => {
    vi.useFakeTimers()
    try {
      const { service } = newService()
      const host = document.createElement('div')
      document.body.append(host)
      service.mount(host)

      service.toast('第一条')
      const toast = document.querySelector('.skein-screen-toast')
      expect(toast?.getAttribute('role')).toBe('status')
      expect(toast?.textContent).toBe('第一条')
      expect(toast?.parentElement).toBe(service.host())

      service.toast('第二条', { timeout: 400 })
      service.toast('第三条')
      service.toast('第四条')
      expect(document.querySelectorAll('.skein-screen-toast')).toHaveLength(3)
      expect(document.querySelectorAll('.skein-screen-toast')[0]?.textContent).toBe('第二条')

      vi.advanceTimersByTime(500)
      expect(document.querySelectorAll('.skein-screen-toast')).toHaveLength(2)
      vi.advanceTimersByTime(1800)
      expect(document.querySelectorAll('.skein-screen-toast')).toHaveLength(0)
      host.remove()
    } finally {
      vi.useRealTimers()
    }
  })

  it('unmount 摘掉层与快捷键，浮层和 toast 一起清空', () => {
    const { service } = newService()
    const host = document.createElement('div')
    document.body.append(host)
    service.mount(host)
    service.overlay({ label: '浮层' })
    service.toast('提示')
    expect(service.overlays).toBe(1)
    expect(document.querySelectorAll('.skein-screen-toast')).toHaveLength(1)

    service.unmount()
    expect(service.overlays).toBe(0)
    expect(document.querySelector('.skein-screen')).toBeNull()
    expect(document.querySelectorAll('.skein-screen-toast')).toHaveLength(0)

    // 快捷键监听也已移除：Escape 不再抛错、也不复活浮层。
    expect(() =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    ).not.toThrow()
    expect(service.overlays).toBe(0)

    // unmount 后可以重新 mount，重新拿回一个干净层。
    service.mount(host)
    expect(service.host()).not.toBeNull()
    expect(service.overlays).toBe(0)
    host.remove()
  })
})

describe('screen 插件（apply）', () => {
  const bundle: SkeinBundle = {
    name: 'screen-skein-test',
    entries: [{ plugin: screen, required: true }],
  }

  it('apply 装上 screen 服务；dispose 时层随插件卸载', async () => {
    app = await boot({ host: { fs: memoryFs({}), store: memoryStore() }, bundle })
    expect(screen.name).toBe('screen')
    expect(app.ctx.screen).toBeInstanceOf(ScreenService)

    const host = document.createElement('div')
    document.body.append(host)
    app.ctx.screen.mount(host)
    app.ctx.screen.overlay({ label: '插件浮层' })
    expect(app.ctx.screen.overlays).toBe(1)
    expect(document.querySelectorAll('.skein-screen')).toHaveLength(1)

    await app.dispose()
    app = null
    expect(document.querySelector('.skein-screen')).toBeNull()
    host.remove()
  })
})
