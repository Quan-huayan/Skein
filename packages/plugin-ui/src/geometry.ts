import type { Box, Constraints, RoleName, Size } from '@skein/protocol'
import type { ProjectedNode } from './tree.js'

const DEFAULT_SIZE: Record<string, Size> = {
  card: { w: 240, h: 150 },
  shortcut: { w: 132, h: 34 },
  button: { w: 96, h: 34 },
  canvas: { w: 0, h: 0 },
  dock: { w: 0, h: 48 },
  flow: { w: 280, h: 0 },
  overlay: { w: 0, h: 0 },
}

export const DOCK_PADDING = 8
export const DOCK_GAP = 8
export const LIST_PADDING = 20
export const LIST_TOP = 64
export const LIST_GAP = 10
export const LIST_MAX_WIDTH = 960

export function defaultSize(role: RoleName): Size {
  return DEFAULT_SIZE[role] ?? { w: 200, h: 120 }
}

export function measureNode(node: ProjectedNode, constraints: Constraints): Size {
  const measured = node.adapter?.measure?.(node.node, constraints)
  if (measured) return measured
  return defaultSize(node.role)
}

/**
 * 计算每个节点相对父容器的 box。
 *
 * 只跑 flow / dock / overlay；free 直接用 placement（布局不碰）。
 * 位置属于布局，不进 doc——除了 free 的 placement。
 */
export function computeBoxes(root: ProjectedNode, viewport: Size): Map<string, Box> {
  const boxes = new Map<string, Box>()

  const visit = (node: ProjectedNode, box: Box): void => {
    boxes.set(node.id, box)
    if (!node.adapter?.layout) return
    const layout = node.adapter.layout
    if (layout === 'free') {
      for (const child of node.children) {
        const placement = child.node.placement
        if (placement) {
          visit(child, { ...placement })
        } else {
          const size = measureNode(child, { availW: box.w, availH: box.h })
          visit(child, { x: 0, y: 0, w: size.w, h: size.h })
        }
      }
      return
    }
    if (layout === 'dock') {
      let x = DOCK_PADDING
      let maxHeight = 0
      for (const child of node.children) {
        const size = measureNode(child, { availW: box.w, availH: box.h })
        const height = Math.max(size.h, box.h - DOCK_PADDING * 2)
        visit(child, { x, y: DOCK_PADDING, w: size.w, h: height })
        x += size.w + DOCK_GAP
        maxHeight = Math.max(maxHeight, height)
      }
      return
    }
    if (layout === 'flow') {
      // list 是居中的纵向阅读列；普通 flow 仍保持贴边堆叠。
      const list = node.role === 'list'
      const padding = list ? LIST_PADDING : 0
      const gap = list ? LIST_GAP : DOCK_GAP
      const usable = Math.max(0, box.w - padding * 2)
      const width = list ? Math.min(usable, LIST_MAX_WIDTH) : usable
      const left = list ? padding + Math.max(0, (usable - width) / 2) : 0
      let y = list ? LIST_TOP : 0
      for (const child of node.children) {
        const size = measureNode(child, { availW: width, availH: box.h })
        visit(child, { x: left, y, w: list ? width : size.w, h: size.h })
        y += size.h + gap
      }
      return
    }
    // overlay：有 placement 用 placement，否则铺满。
    for (const child of node.children) {
      visit(child, child.node.placement ?? { x: 0, y: 0, w: box.w, h: box.h })
    }
  }

  visit(root, { x: 0, y: 0, w: viewport.w, h: viewport.h })
  return boxes
}

export function absoluteBoxes(boxes: Map<string, Box>, root: ProjectedNode): Map<string, Box> {
  const result = new Map<string, Box>()
  const visit = (node: ProjectedNode, offsetX: number, offsetY: number): void => {
    const box = boxes.get(node.id) ?? { x: 0, y: 0, w: 0, h: 0 }
    result.set(node.id, { x: offsetX + box.x, y: offsetY + box.y, w: box.w, h: box.h })
    for (const child of node.children) visit(child, offsetX + box.x, offsetY + box.y)
  }
  visit(root, 0, 0)
  return result
}
