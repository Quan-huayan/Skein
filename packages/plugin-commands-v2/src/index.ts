import { Service, type Context } from 'cordis'
import type {
  CommandContribution,
  CommandContributionEntry,
  CommandRef,
  Commands,
  SkeinError,
} from '@skein/protocol'

export class CommandNotFoundError extends Error implements SkeinError {
  readonly code = 'command_not_found'
  constructor(readonly ref: CommandRef) {
    super(`命令未注册：${ref.plugin}/${ref.name}`)
    this.name = 'CommandNotFoundError'
  }
}

export class DuplicateCommandError extends Error implements SkeinError {
  readonly code = 'duplicate_command'
  constructor(readonly ref: CommandRef) {
    super(`命令重复注册：${ref.plugin}/${ref.name}`)
    this.name = 'DuplicateCommandError'
  }
}

interface Registration {
  ref: CommandRef
  handler: (args?: unknown) => Promise<void> | void
  contribution?: CommandContribution
}

const keyOf = (ref: CommandRef): string => `${ref.plugin}\u0000${ref.name}`

function assertContribution(ref: CommandRef, contribution: CommandContribution): void {
  const at = `${ref.plugin}/${ref.name}`
  if (typeof contribution.label !== 'string' || contribution.label.trim() === '') {
    throw new Error(`命令贡献缺少 label：${at}`)
  }
  if (contribution.icon !== undefined && typeof contribution.icon !== 'string') {
    throw new Error(`命令贡献的 icon 必须是字符串：${at}`)
  }
}

export class CommandsService extends Service implements Commands {
  private readonly providerCtx: Context
  private readonly entries = new Map<string, Registration>()

  constructor(ctx: Context) {
    super(ctx, 'commands')
    this.providerCtx = ctx
  }

  register(
    ref: CommandRef,
    handler: (args?: unknown) => Promise<void> | void,
    contribution?: CommandContribution,
  ): () => void {
    const key = keyOf(ref)
    if (this.entries.has(key)) throw new DuplicateCommandError(ref)
    if (contribution) assertContribution(ref, contribution)
    const entry: Registration = {
      ref,
      handler,
      ...(contribution ? { contribution } : {}),
    }
    this.entries.set(key, entry)
    this.providerCtx.emit('commands/changed', { ref })

    return () => {
      if (this.entries.get(key) !== entry) return
      this.entries.delete(key)
      this.providerCtx.emit('commands/changed', { ref })
    }
  }

  async run(ref: CommandRef): Promise<void> {
    const entry = this.entries.get(keyOf(ref))
    if (!entry) throw new CommandNotFoundError(ref)
    await entry.handler(ref.args)
  }

  list(): CommandRef[] {
    return [...this.entries.values()].map((entry) => entry.ref)
  }

  contributions(placement?: string): CommandContributionEntry[] {
    const entries: CommandContributionEntry[] = []
    for (const entry of this.entries.values()) {
      const contribution = entry.contribution
      if (!contribution) continue
      if (placement !== undefined && contribution.placement !== placement) continue
      entries.push({ ref: entry.ref, contribution })
    }
    return entries.sort((a, b) => (a.contribution.order ?? 100) - (b.contribution.order ?? 100))
  }
}

export const name = 'commands'
export function apply(ctx: Context): void {
  new CommandsService(ctx)
}

export default { name, apply }
