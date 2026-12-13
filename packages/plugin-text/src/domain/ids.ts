import type { EntityId } from '@skein/protocol'

export const IDS_PATH = '.skein/ids.json'

/** path ↔ UUID 映射是 Data：ref 解析依赖它，丢了 ref 就断。 */
export interface IdMap {
  version: 1
  notes: Record<EntityId, { path: string }>
  /** 首次铺卡已完成的对账标记；用于崩溃后恢复，不参与 ref 解析。 */
  seeded?: boolean
}

export function emptyIdMap(): IdMap {
  return { version: 1, notes: {} }
}

export function parseIdMap(source: string): IdMap | null {
  let raw: unknown
  try {
    raw = JSON.parse(source)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const notes = (raw as { notes?: unknown }).notes
  if (!notes || typeof notes !== 'object') return null
  const result: IdMap = { version: 1, notes: {} }
  for (const [id, value] of Object.entries(notes)) {
    const path = (value as { path?: unknown } | null)?.path
    if (typeof path === 'string' && path) result.notes[id] = { path }
  }
  if ((raw as { seeded?: unknown }).seeded === true) result.seeded = true
  return result
}

export function encodeIdMap(map: IdMap): string {
  const notes: IdMap['notes'] = {}
  for (const id of Object.keys(map.notes).sort()) {
    const entry = map.notes[id]
    if (entry) notes[id] = { path: entry.path }
  }
  return `${JSON.stringify({ version: 1, notes, ...(map.seeded ? { seeded: true } : {}) }, null, 2)}\n`
}

export function pathIndex(map: IdMap): Map<string, EntityId> {
  const result = new Map<string, EntityId>()
  for (const id of Object.keys(map.notes).sort()) {
    const entry = map.notes[id]
    if (entry) result.set(entry.path, id)
  }
  return result
}

/** 不可变更新；不负责去重，去重由服务层决定。 */
export function withPath(map: IdMap, id: EntityId, path: string): IdMap {
  return { ...map, notes: { ...map.notes, [id]: { path } } }
}

export function withoutId(map: IdMap, id: EntityId): IdMap {
  const notes = { ...map.notes }
  delete notes[id]
  return { ...map, notes }
}
