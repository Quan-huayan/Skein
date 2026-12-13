import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryFsHost, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { Node, Point } from '@skein/protocol'

export interface UiHarness {
  app: BootedApp
  fs: MemoryFsHost
  store: MemoryStoreHost
  dom: HTMLElement
}

export async function bootUi(seed: Record<string, string> = {}): Promise<UiHarness> {
  const fs = memoryFs(seed)
  const store = memoryStore()
  const app = await boot({ host: { fs, store }, bundle })
  await app.ctx.workspace.flush()
  const dom = document.createElement('div')
  Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
  document.body.appendChild(dom)
  app.ctx.ui.mount(dom)
  return { app, fs, store, dom }
}

export function viewport(harness: UiHarness): HTMLElement {
  const element = harness.dom.querySelector<HTMLElement>('.skein-viewport')
  if (!element) throw new Error('没有 viewport')
  return element
}

export function noteNodes(harness: UiHarness): Node[] {
  return Object.values(harness.app.ctx.workspace.doc().nodes).filter(
    (node) => node.type === 'note' && node.ref !== undefined && 'id' in node.ref && node.ref.type === 'note',
  )
}

export function blockNodes(harness: UiHarness): Node[] {
  return Object.values(harness.app.ctx.workspace.doc().nodes).filter(
    (node) => node.ref !== undefined && 'id' in node.ref && node.ref.type === 'block',
  )
}

/** 世界坐标 → 屏幕坐标（root 相机）。 */
export function screenOf(harness: UiHarness, id: string, offset: Point = { x: 0.5, y: 0.5 }): Point {
  const box = harness.app.ctx.ui.absolute(id)
  const camera = harness.app.ctx.ui.camera('root')
  return {
    x: camera.x + (box.x + box.w * offset.x) * camera.zoom,
    y: camera.y + (box.y + box.h * offset.y) * camera.zoom,
  }
}

export function pointer(
  element: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  point: Point,
  init: MouseEventInit = {},
): void {
  element.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: point.x,
      clientY: point.y,
      ...init,
    }),
  )
}

export async function drag(
  harness: UiHarness,
  from: Point,
  to: Point,
  options: { target?: Element; shift?: boolean; steps?: number } = {},
): Promise<void> {
  const target = options.target ?? viewport(harness)
  pointer(target, 'pointerdown', from, { shiftKey: options.shift ?? false })
  const vp = viewport(harness)
  const steps = options.steps ?? 4
  for (let step = 1; step <= steps; step += 1) {
    pointer(vp, 'pointermove', {
      x: from.x + ((to.x - from.x) * step) / steps,
      y: from.y + ((to.y - from.y) * step) / steps,
    })
  }
  pointer(vp, 'pointerup', to, { shiftKey: options.shift ?? false })
  await harness.app.ctx.workspace.flush()
}

export async function click(harness: UiHarness, element: Element, point?: Point): Promise<void> {
  const target = point ?? { x: 0, y: 0 }
  pointer(element, 'pointerdown', target)
  pointer(viewport(harness), 'pointerup', target)
  await harness.app.ctx.workspace.flush()
}

export async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

export function editor(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.skein-editor')
}

export function editorButton(label: string): HTMLButtonElement {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.skein-editor-head button')]
  const found = buttons.find((button) => button.textContent === label)
  if (!found) throw new Error(`编辑器里没有按钮：${label}`)
  return found
}

export async function openFirstNote(harness: UiHarness): Promise<void> {
  const card = harness.dom.querySelector<HTMLElement>('.skein-card')
  if (!card) throw new Error('没有卡片')
  const nodeId = card.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId
  if (!nodeId) throw new Error('卡片没有 node id')
  await click(harness, card, screenOf(harness, nodeId))
  await waitFor(() => editor() !== null)
  await waitFor(() => document.querySelector('.cm-editor') !== null)
}
