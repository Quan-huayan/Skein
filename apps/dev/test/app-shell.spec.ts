import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { BootedApp } from '@skein/host'

/**
 *  应用壳（apps/dev/src/main.ts）的接线测试。
 *
 * main 在模块顶层读取 #stage / #hud 并完成全部启动：boot(bundle) →
 * reconcileNodes → stage.mount(stage) → screen.mount(stage) → HUD。这里预先把壳
 * DOM 摆进 jsdom 再动态 import，等价于打开一次 dev 页面（无浏览器、无截图）。
 */

let app: BootedApp
let stageEl: HTMLElement
let hudEl: HTMLElement
const intervals = new Set<ReturnType<typeof setInterval>>()

async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

beforeAll(async () => {
  // dev 入口用浏览器 localStorage 保存仓库索引；jsdom 默认没有可用的实现。
  const data = new Map<string, string>()
  const storage = {
    get length() {
      return data.size
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, String(value))
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
    clear: () => data.clear(),
  }
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage })
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: storage })

  stageEl = document.createElement('div')
  stageEl.id = 'stage'
  Object.defineProperty(stageEl, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(stageEl, 'clientHeight', { configurable: true, value: 800 })
  hudEl = document.createElement('div')
  hudEl.id = 'hud'
  document.body.append(stageEl, hudEl)

  // main 顶层注册了常驻 HUD 刷新 interval；抓下来，dispose 后统一清掉。
  const originalSetInterval = window.setInterval.bind(window) as unknown as (
    handler: TimerHandler,
    timeout?: number,
  ) => ReturnType<typeof setInterval>
  window.setInterval = ((handler: TimerHandler, timeout?: number) => {
    const id = originalSetInterval(handler, timeout)
    intervals.add(id)
    return id
  }) as unknown as typeof window.setInterval

  await import('../src/main.js')
  const booted = (window as unknown as { skein?: BootedApp }).skein
  if (!booted) throw new Error('main 没有在 window.skein 暴露应用（仅在 DEV 构建下）')
  app = booted
  await waitFor(() => app.ctx.noteNodes.list().length >= 1)
})

afterAll(async () => {
  for (const id of intervals) clearInterval(id)
  intervals.clear()
  stageEl.remove()
  hudEl.remove()
  await app?.dispose()
  document.body.replaceChildren()
})

const hostChild = (className: string): Element | null =>
  [...stageEl.children].find((child) => child.classList.contains(className)) ?? null

describe('应用壳接线（main）', () => {
  it('stage.mount 后 workbench / toolbar / editor surface 都在 stage 内', async () => {
    await waitFor(() => stageEl.querySelector('.skein-stage .skein-workbench') !== null)
    await waitFor(() => stageEl.querySelector('.skein-stage .topbar') !== null)
    // 顶栏来自 toolbar surface，渲染的是命令贡献而不是壳写死的按钮。
    expect(stageEl.querySelector('.skein-stage .topbar')?.textContent).toContain('新建笔记')
    expect(stageEl.querySelector('.skein-stage .topbar')?.textContent).toContain('设置')

    // 舞台是壳宿主的直接子节点；workbench / 顶栏都在舞台内，不是 body 浮层。
    expect(hostChild('skein-stage')).not.toBeNull()
    expect(stageEl.querySelector('.skein-stage .skein-workbench')?.closest('.skein-screen')).toBeNull()
    expect(stageEl.querySelector('.skein-stage .topbar')?.closest('.skein-screen')).toBeNull()

    // 壳启动时 reconcileNodes：从未进过画布的笔记被灌进 workbench。
    const note = app.ctx.noteNodes.list()[0]!
    expect(app.ctx.workbench.items().some((item) => item.node === note.id)).toBe(true)

    // editor desk 也是 stage surface：打开笔记后面板挂在舞台里，不在 screen 层。
    await app.ctx.editor.open(note.id)
    await waitFor(() => stageEl.querySelector('.skein-stage .skein-editor-panel') !== null)
    const panel = stageEl.querySelector('.skein-stage .skein-editor-panel')!
    expect(panel.closest('.skein-screen')).toBeNull()
    expect(document.querySelector('.skein-screen .skein-editor-panel')).toBeNull()
    await app.ctx.editor.closeAll()
    await waitFor(() => panel.closest<HTMLElement>('.skein-stage-item')?.hidden === true)
  })

  it('screen 层挂在壳宿主下，浮层与 toast 都不进 body 也不进舞台', () => {
    // 壳调用过 screen.mount(stage)：唯一 screen host，与舞台同级。
    const layer = hostChild('skein-screen')!
    expect(layer).not.toBeNull()
    expect(document.querySelectorAll('.skein-screen')).toHaveLength(1)

    app.ctx.screen.toast('壳层提示')
    const toast = document.querySelector('.skein-screen-toast')
    expect(toast?.parentElement).toBe(layer)

    const overlay = app.ctx.screen.overlay({ label: '壳层浮层' })
    expect(app.ctx.screen.overlays).toBe(1)
    const overlayEl = overlay.element
    expect(overlayEl.parentElement).toBe(layer)
    // 浮层不属于任何 stage surface。
    expect(overlayEl.closest('.skein-stage')).toBeNull()
    expect(overlayEl.closest('.skein-workbench')).toBeNull()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(app.ctx.screen.overlays).toBe(0)
    expect(layer.querySelector('.skein-screen-overlay')).toBeNull()
  })

  it('HUD 由壳注册的 debug.hud 设置驱动，内容反映当前仓库状态', async () => {
    // vitest 是 DEV 构建：isDebugBuild 默认打开 HUD；hud 元素由 index.html 提供。
    expect(hudEl.hidden).toBe(false)
    expect(hudEl.textContent).toContain('host: local')
    expect(hudEl.textContent).toContain('view: canvas')
    expect(hudEl.textContent).toContain('')

    // dev 分区 + debug.hud 由壳注册；开关立即生效（settings/changed → renderHud）。
    const dev = app.ctx.settings.sections().find((section) => section.id === 'dev')
    expect(dev?.items.map((item) => item.key)).toContain('debug.hud')
    await app.ctx.settings.set('debug.hud', false)
    await waitFor(() => hudEl.hidden === true)
    await app.ctx.settings.set('debug.hud', true)
    await waitFor(() => hudEl.hidden === false)
  })
})
