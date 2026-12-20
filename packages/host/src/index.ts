import { Context, Service, type Fiber } from 'cordis'
import type {
  BundleEntry,
  ExternalHost,
  FsEntry,
  FsEvent,
  FsHost,
  SkeinBundle,
  StoreEntry,
  StoreHost,
} from '@skein/protocol'

class FsService extends Service implements FsHost {
  constructor(ctx: Context, private readonly impl: FsHost) {
    super(ctx, 'fs')
  }

  read(path: string): Promise<Uint8Array | null> {
    return this.impl.read(path)
  }

  write(path: string, bytes: Uint8Array): Promise<void> {
    return this.impl.write(path, bytes)
  }

  rename(from: string, to: string): Promise<void> {
    return this.impl.rename(from, to)
  }

  delete(path: string): Promise<void> {
    return this.impl.delete(path)
  }

  list(prefix: string): Promise<FsEntry[]> {
    return this.impl.list(prefix)
  }

  watch(pattern: string): AsyncIterable<FsEvent> {
    return this.impl.watch(pattern)
  }
}

class StoreService extends Service implements StoreHost {
  constructor(ctx: Context, private readonly impl: StoreHost) {
    super(ctx, 'store')
  }

  get(scope: string, key: string): Promise<unknown> {
    return this.impl.get(scope, key)
  }

  set(scope: string, key: string, value: unknown): Promise<void> {
    return this.impl.set(scope, key, value)
  }

  delete(scope: string, key: string): Promise<void> {
    return this.impl.delete(scope, key)
  }

  list(scope: string): Promise<StoreEntry[]> {
    return this.impl.list(scope)
  }

  watch(scope: string): AsyncIterable<string> {
    return this.impl.watch(scope)
  }
}

class ExternalService extends Service implements ExternalHost {
  constructor(ctx: Context, private readonly impl: ExternalHost) {
    super(ctx, 'external')
  }

  open(target: string): Promise<void> {
    return this.impl.open(target)
  }
}

/**
 * 浏览器 / 测试环境的外部打开方式。原生宿主必须提供自己的 ExternalHost
 * （Tauri 适配在 @skein/host/tauri），这里只作为没有原生宿主时的兜底。
 */
const browserExternal: ExternalHost = {
  async open(target: string): Promise<void> {
    if (typeof window === 'undefined') throw new Error('当前环境无法打开外部入口')
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(target)?.[1]?.toLowerCase()
    if (scheme && !['http', 'https', 'mailto', 'tel'].includes(scheme)) {
      throw new Error(`浏览器演示无法唤起 ${scheme}://，请在桌面端打开这个入口`)
    }
    const opened = window.open(target, '_blank', 'noopener,noreferrer')
    if (!opened) throw new Error('浏览器拦截了新窗口，请允许弹窗后重试')
  },
}

/** 仓库目录切换。一个仓库对应一份 fs/store 与一棵独立的 Cordis 根上下文。 */
export interface VaultHost {
  /** 宿主当前默认 / 活动仓库的绝对路径。 */
  current(): Promise<string>
  /** 创建一个空的仓库目录，返回其绝对路径；不切换当前仓库。 */
  create(name: string): Promise<string>
  /** 校验并切换到已存在的仓库目录，返回规范化后的路径。 */
  open(path: string): Promise<string>
}

export interface HostPrimitives {
  fs: FsHost
  store: StoreHost
  /** 外部 URL / Deep Link；缺省时使用浏览器打开方式。 */
  external?: ExternalHost
  /** 只有原生宿主提供仓库目录管理；浏览器 dev harness 自己模拟仓库列表。 */
  vaults?: VaultHost
}

export interface BootOptions {
  host: HostPrimitives
  bundle: SkeinBundle
  /** 测试或嵌入时接管根 Context。 */
  root?: Context
}

/** 一个 bundle 条目的启动状态，供设置里的插件开关展示。 */
export interface PluginStatus {
  id: string
  label: string
  description?: string
  required: boolean
  enabled: boolean
}

export interface BootedApp {
  ctx: Context
  plugins: PluginStatus[]
  dispose(): Promise<void>
}

const primitiveProviders = {
  fs: (impl: FsHost) => ({
    name: 'host-fs',
    provide: ['fs'],
    apply(ctx: Context) {
      new FsService(ctx, impl)
    },
  }),
  store: (impl: StoreHost) => ({
    name: 'host-store',
    provide: ['store'],
    apply(ctx: Context) {
      new StoreService(ctx, impl)
    },
  }),
}

/**
 * 启动顺序：原语进 isolate scope → 按 bundle 装插件。
 *
 * 只有 fs scope 里能看见 `ctx.fs`，只有 store scope 里能看见 `ctx.store`。
 * 这是依赖卫生，不是安全沙箱。
 */
export async function boot(options: BootOptions): Promise<BootedApp> {
  const root = options.root ?? new Context()
  const scopes: Record<string, Context> = {}

  // 外部入口是跨插件的宿主能力，但不再走 isolate：它没有“只有某个域能碰”的
  // 隔离需求，所有需要打开外部目标的功能插件都直接 inject external。
  new ExternalService(root, options.host.external ?? browserExternal)

  const usePrimitive = async (name: 'fs' | 'store') => {
    const scope = root.isolate(name)
    scopes[name] = scope
    const provider =
      name === 'fs'
        ? primitiveProviders.fs(options.host.fs)
        : primitiveProviders.store(options.host.store)
    await scope.use(provider, undefined)
  }

  await usePrimitive('fs')
  await usePrimitive('store')

  const nameOf = (plugin: unknown): string | undefined => {
    const name = (plugin as { name?: unknown } | null)?.name
    return typeof name === 'string' && name ? name : undefined
  }
  const idOf = (entry: BundleEntry, index: number): string =>
    entry.id ?? nameOf(entry.plugin) ?? `plugin-${index}`
  const ACTIVE = 2
  const entries = options.bundle.entries
  const status = (entry: BundleEntry, index: number, enabled: boolean): PluginStatus => {
    const id = idOf(entry, index)
    const result: PluginStatus = {
      id,
      label: entry.label ?? nameOf(entry.plugin) ?? id,
      required: entry.required !== false,
      enabled,
    }
    if (entry.description) result.description = entry.description
    return result
  }
  const statuses = new Map<string, PluginStatus>()
  const optionalEntries = entries.filter((entry) => entry.required === false)
  const optionalById = new Map<string, BundleEntry>()
  for (const entry of optionalEntries) {
    const index = entries.indexOf(entry)
    optionalById.set(idOf(entry, index), entry)
  }
  const loaded: Array<{ id: string; fiber: Fiber }> = []
  const running = new Map<string, Fiber>()
  const queues = new Map<string, Promise<void>>()
  let disposing = false

  const start = async (entry: BundleEntry, id: string): Promise<Fiber> => {
    const ctx = entry.isolate ? scopes[entry.isolate] : root
    if (!ctx) {
      throw new Error(`bundle 引用了未声明的 isolate scope: ${entry.isolate}`)
    }
    const fiber = ctx.use(entry.plugin as never, undefined as never)
    try {
      // Cordis 的 inject 是硬依赖：缺服务时 fiber 停 PENDING，await 仍会
      // 立即 resolve。这里 await 只等当前 apply 完成，激活状态最后统一验收。
      await fiber
    } catch (error) {
      throw new Error(`插件加载失败：${id}`, { cause: error })
    }
    return fiber
  }

  const checkActive = (id: string, fiber: Fiber): void => {
    if (fiber.state === ACTIVE) return
    const dependencies = Object.keys(fiber.inject).join(', ') || '(none)'
    const reason =
      fiber.state === 0
        ? `依赖未就绪：${dependencies}`
        : `fiber 状态 ${fiber.state}`
    throw new Error(
      `插件未激活：${id}（${reason}）。inject 是硬依赖；可选服务请用 ctx.inject([...], callback) 或 ctx.get()。`,
    )
  }

  const awaitActive = async (id: string, fiber: Fiber): Promise<void> => {
    try {
      await fiber
    } catch (error) {
      throw new Error(`插件加载失败：${id}`, { cause: error })
    }
    checkActive(id, fiber)
  }

  const loadForBoot = async (entry: BundleEntry, id: string): Promise<Fiber> => {
    const fiber = await start(entry, id)
    loaded.push({ id, fiber })
    return fiber
  }

  // 核心插件先装；settings 就位后才能读可关闭插件的持久化开关。
  const requiredEntries = entries.filter((entry) => entry.required !== false)
  for (const entry of requiredEntries) {
    const index = entries.indexOf(entry)
    const id = idOf(entry, index)
    if (statuses.has(id)) throw new Error(`bundle 插件 id 重复：${id}`)
    await loadForBoot(entry, id)
    statuses.set(id, status(entry, index, true))
  }
  for (const entry of optionalEntries) {
    const index = entries.indexOf(entry)
    const id = idOf(entry, index)
    if (statuses.has(id)) throw new Error(`bundle 插件 id 重复：${id}`)
    // 可选插件可以声明默认关闭；没有持久化开关时，按 bundle 的默认值。
    // 没有 settings 服务的自定义 bundle 也遵循这个默认值。
    const fallback = entry.defaultEnabled !== false
    let enabled = fallback
    try {
      const saved = await root.settings.get<boolean>(`plugin.${id}`)
      if (saved !== undefined) enabled = saved
    } catch {
      enabled = fallback
    }
    if (enabled) running.set(id, await loadForBoot(entry, id))
    statuses.set(id, status(entry, index, enabled))
  }

  // await 不能证明注入满足；必须在全部插件都装完后检查真实的 fiber 状态，
  // 否则一个 enabled 的插件可能因为缺依赖永久 pending，而启动仍显示成功。
  for (const { id, fiber } of loaded) await awaitActive(id, fiber)

  const applyEnabled = async (id: string, enabled: boolean): Promise<void> => {
    const entry = optionalById.get(id)
    const current = statuses.get(id)
    if (!entry || !current || current.required) return
    if (enabled) {
      if (running.has(id)) {
        current.enabled = true
        return
      }
      const fiber = await start(entry, id)
      try {
        await awaitActive(id, fiber)
      } catch (error) {
        await fiber.dispose().catch(() => undefined)
        current.enabled = false
        throw error
      }
      running.set(id, fiber)
      current.enabled = true
    } else {
      const fiber = running.get(id)
      if (!fiber) {
        current.enabled = false
        return
      }
      running.delete(id)
      await fiber.dispose()
      current.enabled = false
    }
    root.emit('plugins/changed', { id, enabled })
  }

  const schedule = (id: string, enabled: boolean): void => {
    const previous = queues.get(id) ?? Promise.resolve()
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        if (disposing) return
        await applyEnabled(id, enabled)
      })
    queues.set(id, next)
    next.then(
      () => {
        if (queues.get(id) === next) queues.delete(id)
      },
      (error: unknown) => {
        if (queues.get(id) === next) queues.delete(id)
        root.logger.warn(`插件热切换失败：${id}`, error)
      },
    )
  }

  // settings 的 plugin.<id> 现在立即装卸 Cordis fiber，不再只影响下次启动。
  const offSettings = root.on('settings/changed', (event) => {
    if (!event.key.startsWith('plugin.') || event.key.length <= 'plugin.'.length) return
    const id = event.key.slice('plugin.'.length)
    const current = statuses.get(id)
    if (!current || current.required || disposing) return
    schedule(id, event.value !== false)
  })

  // 所有可选插件都接入后，状态栏 / 命令面板等消费者可以清理上一轮
  // 会话遗留、但这次没有贡献者的节点。
  root.emit('app/ready')

  return {
    ctx: root,
    plugins: entries.map((entry, index) => statuses.get(idOf(entry, index))!),
    async dispose() {
      disposing = true
      offSettings()
      await Promise.allSettled([...queues.values()])
      await root.fiber.dispose()
    },
  }
}
