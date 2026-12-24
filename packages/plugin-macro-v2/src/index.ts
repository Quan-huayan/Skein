import type { CommandContribution, CommandRef, NodeRecord, Screen } from '@skein/protocol'
import type { Context } from 'cordis'
import type { MacroService } from '@skein/plugin-macro/service'
import type { NodeProtocol, NodeProtocolRole } from '@skein/plugin-protocols'
import type {} from '@skein/plugin-note'
import type {} from '@skein/plugin-protocols'
import { MacroPanel, type PanelStage } from '@skein/plugin-macro/ui'
import { MacroV2ServiceImpl, MACRO_OWNER, readCommandData, readMacroData } from './service.js'

export { MACRO_FILE, MACRO_OWNER, MacroV2ServiceImpl, readCommandData, readMacroData } from './service.js'
export type { CommandNodeData, MacroNodeData } from './service.js'

const STYLE_ID = 'skein-macro-v2-card-style'
const CSS = `
.skein-macro-card { width: 100%; height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 4px;
  padding: 10px 12px; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-left: 3px solid var(--skein-accent);
  border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-1); cursor: pointer; }
.skein-macro-card:hover { border-color: var(--skein-accent-line); border-left-color: var(--skein-accent); box-shadow: var(--skein-shadow-2); }
.skein-macro-card-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
.skein-macro-card-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px;
  color: var(--skein-accent); background: var(--skein-accent-soft); border: 1px solid var(--skein-accent-line);
  border-radius: var(--skein-radius-s); font: 13px/1 var(--skein-font-ui); }
.skein-macro-card-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--skein-text); font-size: 13px; font-weight: 600; }
.skein-macro-card-desc { color: var(--skein-text-faint); font-size: 10.5px; line-height: 1.35;
  display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.skein-macro-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: auto;
  color: var(--skein-text-faint); font-size: 10px; }
.skein-macro-card-actions { display: flex; gap: 3px; }
.skein-macro-card-actions button { width: 24px; height: 24px; padding: 0; color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-macro-card-actions button:hover { color: var(--skein-accent); background: var(--skein-accent-soft); border-color: var(--skein-accent-line); }
.skein-macro-shortcut { display: flex; align-items: center; gap: 6px; width: 100%; height: 100%; padding: 0 10px;
  box-sizing: border-box; overflow: hidden; color: var(--skein-text-muted); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); font-size: 11.5px; cursor: pointer; }
.skein-macro-shortcut span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`
let styleInjected = false
const injectStyle = (): void => {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

const renderCard = (
  service: MacroV2ServiceImpl,
  screen: Screen,
  node: NodeRecord,
  context: Parameters<NonNullable<NodeProtocolRole['render']>>[1],
): void => {
  const macro = readMacroData(node)
  const command = readCommandData(node)
  const element = document.createElement('div')
  element.className = 'skein-macro-card'
  const head = document.createElement('div')
  head.className = 'skein-macro-card-head'
  const icon = document.createElement('span')
  icon.className = 'skein-macro-card-icon'
  icon.textContent = macro ? '⌘' : command?.icon || '▸'
  const name = document.createElement('span')
  name.className = 'skein-macro-card-name'
  name.textContent = macro?.name ?? command?.label ?? command?.command.name ?? '宏节点'
  head.append(icon, name)
  element.append(head)
  const descriptionText = macro?.description ?? command?.description ?? (command ? `${command.command.plugin}/${command.command.name}` : '')
  if (descriptionText) {
    const description = document.createElement('div')
    description.className = 'skein-macro-card-desc'
    description.textContent = descriptionText
    element.append(description)
  }
  const foot = document.createElement('div')
  foot.className = 'skein-macro-card-foot'
  const count = document.createElement('span')
  count.textContent = macro ? `${macro.steps.length} 个步骤` : '命令'
  const actions = document.createElement('div')
  actions.className = 'skein-macro-card-actions'
  const run = document.createElement('button')
  run.type = 'button'
  run.title = macro ? '运行宏' : '运行命令'
  run.setAttribute('aria-label', `${run.title}：${name.textContent ?? ''}`)
  run.textContent = '▶'
  run.addEventListener('pointerdown', (event) => event.stopPropagation())
  run.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    void service.runNode(node.id).catch((error: unknown) => {
      screen.toast(error instanceof Error ? error.message : '运行宏失败')
    })
  })
  const clone = document.createElement('button')
  clone.type = 'button'
  clone.title = '克隆节点'
  clone.setAttribute('aria-label', `克隆节点：${name.textContent ?? ''}`)
  clone.textContent = '⧉'
  clone.addEventListener('pointerdown', (event) => event.stopPropagation())
  clone.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    void service.cloneNode(node.id).catch(() => undefined)
  })
  actions.append(run, clone)
  foot.append(count, actions)
  element.append(foot)
  context.element.replaceChildren(element)
}

const renderShortcut = (
  node: NodeRecord,
  context: Parameters<NonNullable<NodeProtocolRole['render']>>[1],
): void => {
  const macro = readMacroData(node)
  const command = readCommandData(node)
  const element = document.createElement('div')
  element.className = 'skein-macro-shortcut'
  const icon = document.createElement('span')
  icon.textContent = macro ? '⌘' : command?.icon || '▸'
  const label = document.createElement('span')
  label.textContent = macro?.name ?? command?.label ?? command?.command.name ?? '宏节点'
  element.append(icon, label)
  context.element.replaceChildren(element)
}

const MACRO_PANEL_PROTOCOL = 'macro-panel'
const MACRO_EDITOR_PROTOCOL = 'macro-editor-panel'
type MacroPanelKind = 'macro-panel' | 'macro-editor-panel' | null

const macroPanelKind = (node: NodeRecord): MacroPanelKind => {
  if (node.owner !== MACRO_OWNER) return null
  if (node.data === null || typeof node.data !== 'object' || Array.isArray(node.data)) return null
  const kind = (node.data as { kind?: unknown }).kind
  return kind === 'macro-panel' || kind === 'macro-editor-panel' ? kind : null
}

const macroPanelSurfaceRole = (panel: MacroPanel): NodeProtocolRole => ({
  surface: {
    order: 78,
    placement: { kind: 'box', x: 380, y: 80, w: 620, h: 640 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 360,
      minH: 300,
    },
    dragHandle: '.skein-macro-head',
    applies: (node: NodeRecord) => macroPanelKind(node) === 'macro-panel',
  },
  a11y: () => ({ label: '宏' }),
  mount: (node: NodeRecord, context: { element: HTMLElement }) => {
    panel.attachPanel(context.element, node)
    return {
      focus: () => panel.focusPanel(),
      destroy: () => panel.detachPanel(context.element),
    }
  },
})

const macroEditorSurfaceRole = (panel: MacroPanel): NodeProtocolRole => ({
  surface: {
    order: 80,
    placement: { kind: 'box', x: 420, y: 90, w: 720, h: 700 },
    capabilities: {
      move: true,
      resize: true,
      dock: ['top', 'right', 'bottom', 'left'],
      minW: 380,
      minH: 320,
    },
    dragHandle: '.skein-macro-head',
    applies: (node: NodeRecord) => macroPanelKind(node) === 'macro-editor-panel',
  },
  a11y: () => ({ label: '编辑宏' }),
  mount: (node: NodeRecord, context: { element: HTMLElement }) => {
    panel.attachEditorPanel(context.element, node)
    return {
      focus: () => panel.focusEditorPanel(),
      destroy: () => panel.detachEditorPanel(context.element),
    }
  },
})

export const name = 'macro-v2'
export const inject = ['storage', 'commands', 'screen', 'noteNodes', 'nodes', 'protocols']

export async function apply(ctx: Context): Promise<void> {
  injectStyle()
  const service = new MacroV2ServiceImpl(ctx, ctx.storage, ctx.commands, ctx.noteNodes, ctx.screen)
  await service.init()
  const panel = new MacroPanel(ctx, service, ctx.screen)
  ctx.inject(['stage'], (sub) => {
    const stage = (sub as unknown as { stage: PanelStage }).stage
    panel.setSurfaceRuntime({ nodes: ctx.nodes, stage })
    sub.effect(() => () => panel.setSurfaceRuntime(undefined))
  })

  const protocol: NodeProtocol = {
    id: 'macro',
    label: '宏',
    roles: {
      card: {
        measure: () => ({ w: 260, h: 104 }),
        render: (node, context) => renderCard(service, ctx.screen, node, context),
        activate: (node) => service.runNode(node.id),
        a11y: (node) => ({
          label: `宏：${readMacroData(node)?.name ?? readCommandData(node)?.label ?? '宏节点'}`,
          role: 'article',
        }),
      },
      shortcut: {
        measure: () => ({ w: 150, h: 34 }),
        render: (node, context) => renderShortcut(node, context),
        activate: (node) => service.runNode(node.id),
        a11y: (node) => ({
          label: `宏快捷方式：${readMacroData(node)?.name ?? readCommandData(node)?.label ?? '宏节点'}`,
          role: 'button',
        }),
      },
    },
  }
  ctx.effect(() =>
    ctx.protocols.registerOwner({
      id: MACRO_OWNER,
      resolve(node) {
        if (node.owner !== MACRO_OWNER) return null
        const panelKind = macroPanelKind(node)
        if (panelKind === 'macro-panel') return MACRO_PANEL_PROTOCOL
        if (panelKind === 'macro-editor-panel') return MACRO_EDITOR_PROTOCOL
        return readMacroData(node) !== null || readCommandData(node) !== null ? 'macro' : null
      },
    }),
  )
  ctx.effect(() => ctx.protocols.registerProtocol(MACRO_OWNER, protocol))
  ctx.effect(() =>
    ctx.protocols.registerProtocol(MACRO_OWNER, {
      id: MACRO_PANEL_PROTOCOL,
      label: '宏',
      roles: { surface: macroPanelSurfaceRole(panel) },
    }),
  )
  ctx.effect(() =>
    ctx.protocols.registerProtocol(MACRO_OWNER, {
      id: MACRO_EDITOR_PROTOCOL,
      label: '编辑宏',
      roles: { surface: macroEditorSurfaceRole(panel) },
    }),
  )

  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'open' }, () => panel.open(), {
      label: '宏',
      icon: '⌘',
      placement: 'topbar',
      order: 95,
      description: '宏、功能节点克隆与模板',
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'macro', name: 'create' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      const nameValue = typeof record.name === 'string' ? record.name : undefined
      await service.createMacro(nameValue)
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
      const nameValue = typeof record.name === 'string' ? record.name : ''
      if (!plugin || !nameValue) throw new Error('macro.place-command 需要 { plugin, name }')
      const ref: CommandRef = {
        plugin,
        name: nameValue,
        ...(record.args === undefined ? {} : { args: record.args }),
      }
      const contribution = ctx.commands.contributions().find(
        (entry) => entry.ref.plugin === plugin && entry.ref.name === nameValue,
      )?.contribution
      await service.placeCommand(ref, contribution as CommandContribution | undefined)
    }),
  )
  ctx.inject(['workbench'], (sub) => {
    const workbench = (sub as unknown as { workbench: Parameters<typeof service.setWorkbench>[0] }).workbench
    service.setWorkbench(workbench)
    sub.effect(() => () => service.setWorkbench(undefined))
  })
  ctx.effect(() => () => {
    panel.teardown()
    void service.dispose()
  })
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    macro: MacroService
  }
}

export type {
  MacroDocument,
  MacroNodeInfo,
  MacroService,
  MacroState,
  MacroStep,
  MacroStepCommand,
  MacroStepNote,
  MacroTemplate,
  MacroUpdate,
} from '@skein/plugin-macro/service'
