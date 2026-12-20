import type { LayoutKind, RoleName } from '@skein/protocol'

/** v1 基础角色词表；开放词表，插件可加 `plugin/role`。 */
export const ROLE = {
  card: 'card',
  shortcut: 'shortcut',
  button: 'button',
  canvas: 'canvas',
  dock: 'dock',
  flow: 'flow',
  overlay: 'overlay',
  list: 'list',
  row: 'row',
  screen: 'screen',
  toolbar: 'toolbar',
  statusbar: 'statusbar',
  status: 'status',
  panel: 'panel',
  split: 'split',
  stack: 'stack',
  view: 'view',
  placeholder: 'ui/placeholder',
} as const

export type BaseRole = (typeof ROLE)[keyof typeof ROLE]

export const LAYOUTS: readonly LayoutKind[] = ['dock', 'free', 'flow', 'overlay']

/**
 * 各容器角色的子角色候选，按优先级排序。
 *
 * 公式：`role = first r in parent.accept where node.type.supports(r)`。
 * - canvas：note → card，command → button；
 * - dock：note → shortcut，command → button（button 优先）；
 * 容器角色排在后面，所以容器可以装容器（U5）。
 */
export const CONTAINER_ACCEPT: Record<string, RoleName[]> = {
  canvas: ['card', 'button', 'shortcut', 'canvas', 'flow', 'overlay', 'dock'],
  dock: ['button', 'shortcut', 'canvas', 'flow', 'overlay', 'dock', 'card'],
  flow: ['card', 'button', 'shortcut', 'flow', 'canvas', 'overlay', 'dock'],
  overlay: ['card', 'button', 'shortcut', 'overlay', 'canvas', 'flow', 'dock'],
  /** 列表把内容叶节点投影成行；没有 row 的旧节点仍可回退 card / button。 */
  list: ['row', 'button', 'card', 'shortcut', 'canvas', 'flow', 'overlay', 'dock'],
  screen: ['toolbar', 'statusbar', 'panel', 'view'],
  toolbar: ['view', 'shortcut'],
  statusbar: ['status'],
  panel: ['stack', 'split', 'view'],
  split: ['stack', 'split'],
  stack: ['view'],
}
