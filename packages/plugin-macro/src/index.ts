import type { Context } from 'cordis'
import type { CommandContribution, CommandRef, RoleAdapter } from '@skein/protocol'
import { MacroServiceImpl, normalizeSteps } from './service.js'
import { MacroPanel } from './ui.js'

export type {
  MacroNodeInfo,
  MacroService,
  MacroState,
  MacroStep,
  MacroStepCommand,
  MacroStepNote,
  MacroTemplate,
  MacroUpdate,
} from './service.js'
export { MACRO_FILE, MacroServiceImpl, normalizeSteps } from './service.js'
export { MacroEditor, MacroPanel } from './ui.js'

const STYLE_ID = 'skein-macro-card-style'
const CARD_CSS = `
.skein-macro-card { width: 100%; height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 4px;
  padding: 10px 12px; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-left: 3px solid var(--skein-accent);
  border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-1); cursor: pointer; }
.skein-macro-card:hover { border-color: var(--skein-accent-line); border-left-color: var(--skein-accent);
  box-shadow: var(--skein-shadow-2); }
.skein-macro-card-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
.skein-macro-card-icon { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; color: var(--skein-accent); background: var(--skein-accent-soft);
  border: 1px solid var(--skein-accent-line); border-radius: var(--skein-radius-s); font: 13px/1 var(--skein-font-ui); }
.skein-macro-card-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--skein-text); font-size: 13px; font-weight: 600; }
.skein-macro-card-desc { color: var(--skein-text-faint); font-size: 10.5px; line-height: 1.35;
  display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.skein-macro-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px;
  margin-top: auto; color: var(--skein-text-faint); font-size: 10px; }
.skein-macro-card-actions { display: flex; gap: 3px; }
.skein-macro-card-actions button { width: 24px; height: 24px; padding: 0; color: var(--skein-text-muted);
  background: transparent; border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s);
  font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-macro-card-actions button:hover { color: var(--skein-accent); background: var(--skein-accent-soft);
  border-color: var(--skein-accent-line); }
.skein-macro-shortcut { display: flex; align-items: center; gap: 6px; width: 100%; height: 100%; padding: 0 10px;
  box-sizing: border-box; overflow: hidden; color: var(--skein-text-muted); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); font-size: 11.5px; cursor: pointer; }
.skein-macro-shortcut span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`

let styleInjected = false
function injectCardStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CARD_CSS
  document.head.append(style)
}

export const name = 'macro'
export const inject = ['storage', 'commands', 'notes', 'workspace', 'ui', 'screen']

export async function apply(ctx: Context): Promise<void> {
  injectCardStyle()
  const service = new MacroServiceImpl(
    ctx,
    ctx.storage,
    ctx.commands,
    ctx.notes,
    ctx.workspace,
    ctx.ui,
    ctx.screen,
  )
  await service.init()
  const panel = new MacroPanel(ctx, service, ctx.screen)

  const card: RoleAdapter = {
    measure: () => ({ w: 260, h: 104 }),
    render(node, renderCtx) {
      const element = renderCtx.element
      element.replaceChildren()
      element.classList.add('skein-macro-card')
      const head = document.createElement('div')
      head.className = 'skein-macro-card-head'
      const icon = document.createElement('span')
      icon.className = 'skein-macro-card-icon'
      icon.textContent = '⌘'
      const name = document.createElement('span')
      name.className = 'skein-macro-card-name'
      name.textContent = node.label ?? '未命名宏'
      head.append(icon, name)
      const state = {
        description: typeof (node.state?.macro as { description?: unknown } | undefined)?.description === 'string'
          ? String((node.state?.macro as { description?: string }).description)
          : undefined,
        steps: normalizeSteps((node.state?.macro as { steps?: unknown } | undefined)?.steps),
      }
      if (state.description) {
        const description = document.createElement('div')
        description.className = 'skein-macro-card-desc'
        description.textContent = state.description
        element.append(head, description)
      } else {
        element.append(head)
      }
      const foot = document.createElement('div')
      foot.className = 'skein-macro-card-foot'
      const count = document.createElement('span')
      count.textContent = `${state.steps.length} 个步骤`
      const actions = document.createElement('div')
      actions.className = 'skein-macro-card-actions'
      const run = document.createElement('button')
      run.type = 'button'
      run.title = '运行宏'
      run.setAttribute('aria-label', `运行宏：${node.label ?? ''}`)
      run.textContent = '▶'
      run.addEventListener('pointerdown', (event) => event.stopPropagation())
      run.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        void service.runNode(node.id).catch((error: unknown) => {
          ctx.screen.toast(error instanceof Error ? error.message : '运行宏失败')
        })
      })
      const clone = document.createElement('button')
      clone.type = 'button'
      clone.title = '克隆宏'
      clone.setAttribute('aria-label', `克隆宏：${node.label ?? ''}`)
      clone.textContent = '⧉'
      clone.addEventListener('pointerdown', (event) => event.stopPropagation())
      clone.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        void service.cloneNode(node.id).catch((error: unknown) => {
          ctx.screen.toast(error instanceof Error ? error.message : '克隆失败')
        })
      })
      actions.append(run, clone)
      foot.append(count, actions)
      element.append(foot)
    },
    activate(node) {
      return { plugin: 'macro', name: 'run', args: { id: node.id } }
    },
    a11y(node) {
      return { label: `宏：${node.label ?? ''}`, role: 'button' }
    },
  }

  const shortcut: RoleAdapter = {
    measure: () => ({ w: 150, h: 34 }),
    render(node, renderCtx) {
      const element = renderCtx.element
      element.replaceChildren()
      const button = document.createElement('div')
      button.className = 'skein-macro-shortcut'
      const icon = document.createElement('span')
      icon.textContent = '⌘'
      const label = document.createElement('span')
      label.textContent = node.label ?? '宏'
      button.append(icon, label)
      element.append(button)
    },
    activate(node) {
      return { plugin: 'macro', name: 'run', args: { id: node.id } }
    },
    a11y(node) {
      return { label: `宏快捷方式：${node.label ?? ''}`, role: 'button' }
    },
  }

  ctx.effect(() => ctx.ui.registerItemType('macro', { supports: ['card', 'shortcut'] }))
  ctx.effect(() => ctx.ui.registerRole('macro', 'card', card))
  ctx.effect(() => ctx.ui.registerRole('macro', 'shortcut', shortcut))

  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'macro', name: 'open' },
      () => panel.open(),
      {
        label: '宏',
        icon: '⌘',
        placement: 'topbar',
        order: 95,
        description: '宏、功能节点克隆与模板',
      },
    ),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'create' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      const name = typeof record.name === 'string' ? record.name : undefined
      await service.createMacro(name)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'run' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('macro.run 需要 { id }')
      await service.runNode(record.id)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'clone' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('macro.clone 需要 { id }')
      const node = await service.cloneNode(record.id)
      if (!node) throw new Error('只能克隆命令节点或宏节点')
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'update' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('macro.update 需要 { id }')
      await service.updateMacro(record.id, {
        ...(typeof record.name === 'string' ? { name: record.name } : {}),
        ...(typeof record.description === 'string' ? { description: record.description } : {}),
        ...(record.steps === undefined ? {} : { steps: record.steps }),
      })
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'save-template' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('macro.save-template 需要 { id }')
      await service.saveTemplate(record.id, typeof record.name === 'string' ? record.name : undefined)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'from-template' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.templateId !== 'string') throw new Error('macro.from-template 需要 { templateId }')
      await service.createFromTemplate(record.templateId, typeof record.name === 'string' ? record.name : undefined)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'remove-template' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('macro.remove-template 需要 { id }')
      await service.removeTemplate(record.id)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'place-command' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      const plugin = typeof record.plugin === 'string' ? record.plugin : ''
      const name = typeof record.name === 'string' ? record.name : ''
      if (!plugin || !name) throw new Error('macro.place-command 需要 { plugin, name }')
      const ref: CommandRef = {
        plugin,
        name,
        ...(record.args === undefined ? {} : { args: record.args }),
      }
      const contribution = ctx.commands.contributions().find(
        (entry) => entry.ref.plugin === plugin && entry.ref.name === name,
      )?.contribution
      await service.placeCommand(ref, contribution as CommandContribution | undefined)
    }),
  )

  ctx.effect(() => () => {
    panel.close()
    void service.dispose()
  })
}

export default { name, inject, apply }
