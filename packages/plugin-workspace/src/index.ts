import { Service, type Context } from 'cordis'
import type {
  ConnectIntentEvent,
  DocError,
  DocOp,
  Hash,
  Node,
  SkeinError,
  Storage,
  UI,
  Workspace,
  WorkspaceDoc,
} from '@skein/protocol'
import { apply as applyOp } from './domain/apply.js'
import { WORKSPACE_PATH } from './domain/constants.js'
import { createSeedDoc, decodeDoc, encodeDoc, migrate } from './domain/serialize.js'
import { validate } from './domain/validate.js'

export class WorkspaceOpError extends Error implements SkeinError {
  readonly code: string
  constructor(readonly detail: DocError) {
    super(`${detail.code}: ${detail.message}`)
    this.name = 'WorkspaceOpError'
    this.code = detail.code
  }
}

export class ReadOnlyWorkspaceError extends Error implements SkeinError {
  readonly code = 'read_only'
  constructor(message = '工作区处于只读冲突态，不覆盖磁盘') {
    super(message)
    this.name = 'ReadOnlyWorkspaceError'
  }
}

const isConflict = (
  error: unknown,
): error is { code: 'conflict'; path: string; expected: Hash | null; actual: Hash | null } =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'conflict'

const SAVE_DEBOUNCE_MS = 120
const randomId = (): string => globalThis.crypto.randomUUID()
const OPERATION = Symbol.for('skein.operation')
/** 连接短语节点的 item type；它和普通概念节点一样只是 doc 里的一个节点。 */
const LINK_NODE_TYPE = 'link'
const LINK_NODE_SIZE = { w: 120, h: 34 }

const parentOf = (doc: WorkspaceDoc, id: string): string | undefined =>
  Object.values(doc.nodes).find((node) => node.children?.includes(id))?.id

const isLinkNode = (node: Node): boolean => node.type === LINK_NODE_TYPE

export class WorkspaceService extends Service implements Workspace {
  private current: WorkspaceDoc = createSeedDoc()
  private hash: Hash | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private dirty = false
  private readOnly = false
  private pendingOperation: string | undefined
  fresh = false
  private chain: Promise<void> = Promise.resolve()

  constructor(
    ctx: Context,
    private readonly storage: Storage,
    private readonly ui: UI,
    private readonly providerCtx: Context,
  ) {
    super(ctx, 'workspace')
  }

  doc(): WorkspaceDoc {
    return this.current
  }

  /**
   * 概念连接：两端都不是连接短语节点时，先建一个短语节点，再连两条有向边
   * `源概念 → 短语节点 → 目标概念`。从短语节点继续出边时只加一条边，
   * 这样一源多目标共享同一个连接短语，但数据仍是普通有向图。
   */
  async connectNodes(event: ConnectIntentEvent): Promise<void> {
    const doc = this.current
    const from = doc.nodes[event.from]
    const to = doc.nodes[event.to]
    if (!from || !to || event.from === event.to) return

    const edge = (fromId: string, toId: string) => ({
      id: `edge-${randomId().slice(0, 8)}`,
      from: fromId,
      to: toId,
    })

    if (isLinkNode(from) || isLinkNode(to)) {
      await this.apply({ op: 'connect', edge: edge(event.from, event.to) })
      return
    }

    const label = event.label?.trim()
    if (!label) return
    const parent = parentOf(doc, event.from)
    if (!parent) return
    const nodeId = `link-${randomId().slice(0, 8)}`
    await this.apply({
      op: 'place',
      node: {
        id: nodeId,
        type: LINK_NODE_TYPE,
        label,
        placement: event.placement ?? { x: 0, y: 0, ...LINK_NODE_SIZE },
      },
      parent,
    })
    await this.apply({ op: 'connect', edge: edge(event.from, nodeId) })
    await this.apply({ op: 'connect', edge: edge(nodeId, event.to) })
  }

  async load(): Promise<void> {
    const file = await this.storage.read(WORKSPACE_PATH)
    if (!file) {
      this.fresh = true
      this.current = createSeedDoc()
      this.dirty = true
      await this.save()
      this.ui.applyDoc(this.current)
      this.providerCtx.emit('workspace/ready', { doc: this.current })
      return
    }

    this.hash = file.hash
    const decoded = decodeDoc(file.bytes)
    if (!decoded.ok) {
      this.enterReadOnly(decoded.error.message)
      return
    }
    const migrated = migrate(decoded.value)
    if (!migrated.ok) {
      this.enterReadOnly(migrated.error.message)
      return
    }
    const validated = validate(migrated.value)
    if (!validated.ok) {
      this.enterReadOnly(validated.error.message)
      return
    }
    this.current = validated.value
    this.ui.applyDoc(this.current)
    this.providerCtx.emit('workspace/ready', { doc: this.current })
  }

  private enterReadOnly(reason: string): void {
    this.readOnly = true
    this.providerCtx.logger.error(`workspace 只读：${reason}`)
    this.providerCtx.emit('workspace/conflict', {
      path: WORKSPACE_PATH,
      expected: this.hash,
      actual: null,
    })
    this.ui.applyDoc(this.current)
  }

  async apply(op: DocOp): Promise<void> {
    if (this.readOnly) throw new ReadOnlyWorkspaceError()
    const operation = (this.ctx as unknown as Record<symbol, unknown>)[OPERATION]
    if (typeof operation === 'object' && operation !== null) {
      const id = (operation as { id?: unknown }).id
      if (typeof id === 'string') this.pendingOperation = id
    }
    const result = applyOp(this.current, op)
    if (!result.ok) throw new WorkspaceOpError(result.error)
    this.current = result.value
    this.dirty = true
    this.ui.applyDoc(this.current)
    this.providerCtx.emit('workspace/applied', { op, doc: this.current })
    this.scheduleSave()
  }

  private scheduleSave(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.enqueueSave().catch(() => {
        // 失败已经进入只读态；错误通过 workspace/conflict 报出。
      })
    }, SAVE_DEBOUNCE_MS)
  }

  private enqueueSave(): Promise<void> {
    const run = this.chain.then(() => this.saveNow())
    this.chain = run.catch(() => undefined)
    return run
  }

  async save(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    return this.enqueueSave()
  }

  private async saveNow(): Promise<void> {
    if (this.readOnly) throw new ReadOnlyWorkspaceError()
    const bytes = encodeDoc(this.current)
    const storage =
      this.pendingOperation === undefined
        ? this.storage
        : this.providerCtx.extend({ [OPERATION]: { id: this.pendingOperation } }).storage
    try {
      const result = await storage.write(
        WORKSPACE_PATH,
        bytes,
        this.hash === null ? undefined : { expectedHash: this.hash },
      )
      this.hash = result.hash
      this.dirty = false
      this.pendingOperation = undefined
    } catch (error) {
      if (isConflict(error)) {
        this.readOnly = true
        this.providerCtx.emit('workspace/conflict', {
          path: WORKSPACE_PATH,
          expected: error.expected,
          actual: error.actual,
        })
        throw new ReadOnlyWorkspaceError()
      }
      throw error
    }
  }

  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    await this.chain
    if (this.dirty && !this.readOnly) await this.save()
  }

  async shutdown(): Promise<void> {
    await this.flush().catch(() => undefined)
  }
}

export const name = 'workspace'
export const inject = ['storage', 'meta', 'ui', 'commands']

export async function apply(ctx: Context): Promise<void> {
  const service = new WorkspaceService(ctx, ctx.storage, ctx.ui, ctx)
  await service.load()

  // tree 只发 intent；doc 的合法性在这里落一次。
  ctx.on('ui/move-intent', (event) => {
    const op: DocOp =
      event.placement === undefined
        ? { op: 'move', id: event.id, parent: event.parent }
        : { op: 'move', id: event.id, parent: event.parent, placement: event.placement }
    void service.apply(op).catch((error: unknown) => ctx.logger.error(error))
  })
  ctx.on('ui/activate', (event) => {
    void ctx.commands.run(event.ref).catch((error: unknown) => ctx.logger.error(error))
  })
  ctx.on('ui/connect-intent', (event) => {
    void service.connectNodes(event).catch((error: unknown) => ctx.logger.error(error))
  })
  ctx.on('ui/disconnect-intent', (event) => {
    void service.apply({ op: 'disconnect', id: event.id }).catch((error: unknown) => ctx.logger.error(error))
  })
  // item type / adapter 变化会改变角色解析，doc 不动，投影重建。
  ctx.on('ui/registry-changed', () => {
    ctx.ui.applyDoc(service.doc())
  })

  ctx.effect(() => () => service.shutdown())
}

export default { name, inject, apply }
