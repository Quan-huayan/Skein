import type { Screen } from '@skein/protocol'
import type { Context } from 'cordis'
import { EditSession } from '@skein/plugin-editor/session'
import type { NoteHostAdapter } from './host.js'

interface PoolEntry {
  session: EditSession
  users: number
  ready: Promise<void>
}

/**
 * 同一篇笔记的共享编辑会话池。
 *
 * 多视图（复制视图 / 多个 pane）共享同一个 EditSession：buffer、undo、dirty、草稿、
 * 保存都只有一份；只有当最后一个视图关闭时才 dispose 会话。
 */
export class SessionPool {
  private readonly entries = new Map<string, PoolEntry>()

  constructor(
    private readonly ctx: Context,
    private readonly adapter: NoteHostAdapter,
    private readonly screen: Screen,
  ) {}

  async acquire(noteId: string): Promise<EditSession> {
    let entry = this.entries.get(noteId)
    if (!entry) {
      const session = new EditSession(this.ctx, this.adapter, this.screen, noteId)
      const ready = (async () => {
        await this.adapter.prime(noteId)
        await session.ready()
      })()
      entry = { session, users: 0, ready }
      this.entries.set(noteId, entry)
      try {
        await ready
      } catch (error) {
        if (this.entries.get(noteId) === entry) this.entries.delete(noteId)
        throw error
      }
    } else {
      await entry.ready
    }
    entry.users += 1
    return entry.session
  }

  release(noteId: string): void {
    const entry = this.entries.get(noteId)
    if (!entry) return
    entry.users = Math.max(0, entry.users - 1)
    if (entry.users > 0) return
    this.entries.delete(noteId)
    entry.session.dispose()
  }

  disposeAll(): void {
    for (const entry of this.entries.values()) entry.session.dispose()
    this.entries.clear()
  }
}
