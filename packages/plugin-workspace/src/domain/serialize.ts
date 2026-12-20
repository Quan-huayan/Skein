import type { DocError, Node, Result, WorkspaceDoc } from '@skein/protocol'
import { WORKSPACE_SCHEMA } from './constants.js'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** 种子里的工具栏；空 dock 是默认布局的一部分，不是代码里的区域。 */
export const DOCK_NODE_ID = 'dock-main'
export const SCREEN_ROOT_ID = 'screen'
export const DESK_NODE_ID = 'desk-main'
export const TOOLBAR_NODE_ID = 'toolbar-main'
/** 新用户的写作面板：足够宽，不逼用户先拖大。 */
export const DESK_PLACEMENT = { x: 840, y: 72, w: 576, h: 656 }

/**
 * 种子里的写作面板位置。
 *
 * 桌面（≥1200×700）用右侧留白的默认位置；窄视口（手机、竖屏、小窗口）
 * 如果还用 (840, 72) 会直接落在屏幕外，第一次新建笔记就看不到编辑器，
 * 所以按视口铺满。位置只在新建 vault 时算一次，之后布局归用户。
 */
function seedDeskPlacement(): { x: number; y: number; w: number; h: number } {
  if (typeof window === 'undefined') return { ...DESK_PLACEMENT }
  const { innerWidth, innerHeight } = window
  if (!innerWidth || (innerWidth >= 1200 && innerHeight >= 700)) {
    return { ...DESK_PLACEMENT }
  }
  return {
    x: 8,
    y: 64,
    w: Math.max(280, innerWidth - 16),
    h: Math.max(320, innerHeight - 72),
  }
}

/** screen 层的种子：一个空 desk。它是 Data，用户可以移走、改大小、删掉。 */
function screenSeed(): { screenRoot: string; nodes: Record<string, Node> } {
  const screen: Node = {
    id: SCREEN_ROOT_ID,
    type: 'screen',
    children: [DESK_NODE_ID, TOOLBAR_NODE_ID],
  }
  const toolbar: Node = {
    id: TOOLBAR_NODE_ID,
    type: 'toolbar',
    children: [],
  }
  const desk: Node = {
    id: DESK_NODE_ID,
    type: 'desk',
    children: [],
    placement: seedDeskPlacement(),
  }
  return {
    screenRoot: SCREEN_ROOT_ID,
    nodes: {
      [SCREEN_ROOT_ID]: screen,
      [DESK_NODE_ID]: desk,
      [TOOLBAR_NODE_ID]: toolbar,
    },
  }
}

export function createSeedDoc(): WorkspaceDoc {
  const root: Node = { id: 'root', type: 'group', children: [DOCK_NODE_ID] }
  const dock: Node = {
    id: DOCK_NODE_ID,
    type: 'dock',
    children: [],
    placement: { x: 24, y: 24, w: 760, h: 56 },
  }
  const screen = screenSeed()
  return {
    schema: WORKSPACE_SCHEMA,
    root: 'root',
    screenRoot: screen.screenRoot,
    nodes: { root, [DOCK_NODE_ID]: dock, ...screen.nodes },
    edges: [],
  }
}

export function encodeDoc(doc: WorkspaceDoc): Uint8Array {
  return encoder.encode(`${JSON.stringify(doc, null, 2)}\n`)
}

export function decodeDoc(bytes: Uint8Array): Result<WorkspaceDoc, DocError> {
  let raw: unknown
  try {
    raw = JSON.parse(decoder.decode(bytes))
  } catch {
    return { ok: false, error: { code: 'invalid_doc', message: 'workspace.json 不是合法 JSON' } }
  }
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: { code: 'invalid_doc', message: 'workspace.json 顶层不是对象' } }
  }
  return { ok: true, value: raw as WorkspaceDoc }
}

/**
 * v1 只有 schema 1；加载时迁移。
 * schema 太新 → 只读占位，不丢数据。
 */
export function migrate(doc: WorkspaceDoc): Result<WorkspaceDoc, DocError> {
  if (doc.schema === WORKSPACE_SCHEMA) {
    if (doc.screenRoot && doc.nodes[doc.screenRoot]) return { ok: true, value: doc }
    // screen 层是后加的：旧 workspace.json 没有它，补一个空 desk，布局仍归用户。
    const screen = screenSeed()
    return {
      ok: true,
      value: {
        ...doc,
        screenRoot: screen.screenRoot,
        nodes: { ...doc.nodes, ...screen.nodes },
      },
    }
  }
  if (doc.schema > WORKSPACE_SCHEMA) {
    return {
      ok: false,
      error: { code: 'schema', message: `doc schema 太新：${doc.schema} > ${WORKSPACE_SCHEMA}，进入只读` },
    }
  }
  return {
    ok: false,
    error: { code: 'schema', message: `没有到 schema ${WORKSPACE_SCHEMA} 的迁移路径（当前 ${doc.schema}）` },
  }
}
