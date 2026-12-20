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
  if (
    contribution.placement !== undefined &&
    (typeof contribution.placement !== 'string' || contribution.placement.trim() === '')
  ) {
    throw new Error(`命令贡献的 placement 不能为空：${at}`)
  }
  if (
    contribution.order !== undefined &&
    (typeof contribution.order !== 'number' || !Number.isFinite(contribution.order))
  ) {
    throw new Error(`命令贡献的 order 必须是有限数字：${at}`)
  }
  if (contribution.description !== undefined && typeof contribution.description !== 'string') {
    throw new Error(`命令贡献的 description 必须是字符串：${at}`)
  }
}

export class CommandsService extends Service implements Commands {
  private readonly providerCtx: Context
  private readonly entries = new Map<string, Registration>()

  constructor(ctx: Context) {
    super(ctx, 'commands')
    // 注册 / 注销事件从 provider 自己的 fiber 发出，不跟着调用者换 scope。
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
      // 同一 ref 注销后可能已重新注册；只注销自己这一份。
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
    // 同 order 时保持注册顺序（Array#sort 在 ES2019 起稳定）。
    return entries.sort((a, b) => (a.contribution.order ?? 100) - (b.contribution.order ?? 100))
  }
}

const CLONE_CSS = `
.skein-command-clone { position: absolute; right: -7px; top: -9px; z-index: 3; display: inline-flex;
  align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; color: var(--skein-text-muted);
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui); cursor: pointer; opacity: 0;
  box-shadow: var(--skein-shadow-1); transition: opacity .12s ease, color .12s ease, background .12s ease; }
.skein-node:hover > .skein-command-clone, .skein-command-clone:focus-visible { opacity: 1; }
.skein-command-clone:hover { color: var(--skein-accent); background: var(--skein-accent-soft);
  border-color: var(--skein-accent-line); }
`

let cloneStyleInjected = false
function injectCloneStyle(): void {
  if (cloneStyleInjected || typeof document === 'undefined') return
  cloneStyleInjected = true
  const style = document.createElement('style')
  style.id = 'skein-command-clone-style'
  style.textContent = CLONE_CSS
  document.head.append(style)
}

export const name = 'commands'
export const inject = ['ui']

export function apply(ctx: Context): void {
  injectCloneStyle()
  new CommandsService(ctx)
  ctx.ui.registerRole('command', 'button', {
    measure: () => ({ w: 150, h: 40 }),
    render(node, renderCtx) {
      const ref = node.ref as unknown as { plugin: string; name: string } | undefined
      const state = node.state?.command as
        | { label?: string; icon?: string; description?: string }
        | undefined
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'skein-command-card'
      button.style.cssText =
        'width:100%;height:100%;display:flex;align-items:center;gap:8px;padding:0 12px;color:var(--skein-text);background:var(--skein-bg-secondary);border:1px solid var(--skein-border-strong);border-radius:var(--skein-radius-m);font:12px/1.2 var(--skein-font-ui);cursor:pointer'
      if (state?.icon) {
        const icon = document.createElement('span')
        icon.textContent = state.icon
        button.append(icon)
      }
      const label = document.createElement('span')
      label.textContent = state?.label ?? ref?.name ?? node.id
      button.append(label)
      button.title = state?.description ?? state?.label ?? ref?.name ?? node.id
      if (ref) {
        button.addEventListener('click', (event) => {
          // 鼠标点击由 UI 的 pointerup activate 处理；detail=0 是键盘 / 程序点击。
          if (event.detail === 0) void ctx.commands.run(ref)
        })
      }
      renderCtx.element.append(button)
      // 功能节点克隆：功能由 macro 插件提供；它没装时按钮不出现。
      if (ctx.commands.list().some((entry) => entry.plugin === 'macro' && entry.name === 'clone')) {
        const clone = document.createElement('button')
        clone.type = 'button'
        clone.className = 'skein-command-clone'
        clone.title = '克隆功能节点'
        clone.setAttribute('aria-label', `克隆功能节点：${state?.label ?? ref?.name ?? ''}`)
        clone.textContent = '⧉'
        clone.addEventListener('pointerdown', (event) => {
          event.stopPropagation()
          event.preventDefault()
        })
        clone.addEventListener('pointerup', (event) => event.stopPropagation())
        clone.addEventListener('click', (event) => {
          event.stopPropagation()
          event.preventDefault()
          void ctx.commands.run({
            plugin: 'macro',
            name: 'clone',
            args: { id: node.id },
          })
        })
        renderCtx.element.append(clone)
      }
    },
    a11y(node) {
      const state = node.state?.command as { label?: string } | undefined
      return { label: state?.label ?? '命令', role: 'button' }
    },
    activate(node) {
      const ref = node.ref as unknown as { plugin: string; name: string } | undefined
      return ref ? { plugin: ref.plugin, name: ref.name } : undefined
    },
  })
}

export default { name, inject, apply }
