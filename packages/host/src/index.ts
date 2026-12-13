import { Context, Service } from 'cordis'
import type {
  BundleEntry,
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

export interface HostPrimitives {
  fs: FsHost
  store: StoreHost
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
  const load = async (entry: BundleEntry): Promise<void> => {
    const ctx = entry.isolate ? scopes[entry.isolate] : root
    if (!ctx) {
      throw new Error(`bundle 引用了未声明的 isolate scope: ${entry.isolate}`)
    }
    await ctx.use(entry.plugin as never, undefined as never)
  }

  // 核心插件先装；settings 就位后才能读可关闭插件的持久化开关。
  const entries = options.bundle.entries
  const statuses = new Map<string, PluginStatus>()
  const requiredEntries = entries.filter((entry) => entry.required !== false)
  const optionalEntries = entries.filter((entry) => entry.required === false)
  for (const entry of requiredEntries) {
    const index = entries.indexOf(entry)
    const id = idOf(entry, index)
    if (statuses.has(id)) throw new Error(`bundle 插件 id 重复：${id}`)
    await load(entry)
    statuses.set(id, status(entry, index, true))
  }
  for (const entry of optionalEntries) {
    const index = entries.indexOf(entry)
    const id = idOf(entry, index)
    if (statuses.has(id)) throw new Error(`bundle 插件 id 重复：${id}`)
    let enabled = true
    try {
      enabled = (await root.settings.get<boolean>(`plugin.${id}`)) !== false
    } catch {
      // 没有 settings 服务的自定义 bundle 保持旧行为：默认开启。
      enabled = true
    }
    if (enabled) await load(entry)
    statuses.set(id, status(entry, index, enabled))
  }

  return {
    ctx: root,
    plugins: entries.map((entry, index) => statuses.get(idOf(entry, index))!),
    async dispose() {
      await root.fiber.dispose()
    },
  }
}
