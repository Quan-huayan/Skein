import type { Context } from 'cordis'
import type { RoleAdapter } from '@skein/protocol'
import { EntryServiceImpl, entryViewOf, URL_PROVIDER_KIND } from './service.js'
import { EntryPanel, injectEntryStyle } from './ui.js'

export type {
  EntryAction,
  EntryDraft,
  EntryPatch,
  EntryProvider,
  EntryProviderInfo,
  EntryService,
  EntryTone,
  EntryView,
  ParsedTarget,
} from './service.js'
export {
  ENTRY_CARD_SIZE,
  ENTRY_NODE_TYPE,
  ENTRY_STATE_KEY,
  ENTRY_TONES,
  EntryError,
  EntryServiceImpl,
  URL_PROVIDER_KIND,
  entryViewOf,
  hostOfAction,
  normalizeTarget,
} from './service.js'
export { EntryPanel, injectEntryStyle } from './ui.js'

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const providerLabel = (action: { kind: string; [key: string]: unknown }): string =>
  action.kind === URL_PROVIDER_KIND ? '网页 / Deep Link' : action.kind

export const name = 'entry'
export const inject = ['ui', 'workspace', 'commands', 'screen', 'external']

export function apply(ctx: Context): void {
  injectEntryStyle()
  const service = new EntryServiceImpl(ctx, ctx.workspace, ctx.ui)
  const panel = new EntryPanel(service, ctx.screen)
  ctx.effect(() => ctx.on('workspace/applied', () => panel.refresh()))
  ctx.effect(() => () => panel.close())

  const openEntry = async (args?: unknown): Promise<void> => {
    const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
    if (typeof record.id !== 'string') throw new Error('entry.open 需要 { id }')
    try {
      await service.open(record.id)
    } catch (error) {
      // 点击节点时，命令的总入口只会把错误写日志；这里补一条用户看得见的反馈。
      ctx.screen.toast(errorText(error))
      throw error
    }
  }

  const activate = (node: { id: string }): { plugin: string; name: string; args: { id: string } } => ({
    plugin: 'entry',
    name: 'open',
    args: { id: node.id },
  })

  const reset = (element: HTMLElement): void => {
    element.replaceChildren()
    element.classList.remove(
      'skein-entry-node',
      'skein-entry-card',
      'skein-entry-row',
      'skein-entry-shortcut',
      'skein-entry-missing',
    )
  }

  const missing = (element: HTMLElement, label: string): void => {
    reset(element)
    element.classList.add('skein-entry-missing')
    element.textContent = label
  }

  const card: RoleAdapter = {
    measure: () => ({ w: 268, h: 96 }),
    render(node, renderCtx) {
      const element = renderCtx.element
      const view = entryViewOf(node.id, node)
      if (!view) {
        missing(element, '入口已失效')
        return
      }
      reset(element)
      element.classList.add('skein-entry-card', 'skein-entry-node')
      element.dataset.tone = view.tone

      const icon = document.createElement('span')
      icon.className = 'skein-entry-icon'
      icon.textContent = view.icon
      icon.setAttribute('aria-hidden', 'true')
      const copy = document.createElement('div')
      copy.className = 'skein-entry-copy'
      const title = document.createElement('div')
      title.className = 'skein-entry-title'
      title.textContent = view.title
      const host = document.createElement('div')
      host.className = 'skein-entry-host'
      host.textContent = view.description || view.host || providerLabel(view.action)
      copy.append(title, host)
      const arrow = document.createElement('span')
      arrow.className = 'skein-entry-arrow'
      arrow.textContent = '↗'
      arrow.setAttribute('aria-hidden', 'true')
      element.append(icon, copy, arrow)
    },
    activate(node) {
      return entryViewOf(node.id, node) ? activate(node) : undefined
    },
    a11y(node) {
      const view = entryViewOf(node.id, node)
      return {
        label: view ? `入口：${view.title}${view.host ? `（${view.host}）` : ''}` : '失效的入口',
        role: 'button',
      }
    },
  }

  const shortcut: RoleAdapter = {
    measure: () => ({ w: 168, h: 36 }),
    render(node, renderCtx) {
      const element = renderCtx.element
      const view = entryViewOf(node.id, node)
      if (!view) {
        missing(element, '入口已失效')
        return
      }
      reset(element)
      element.classList.add('skein-entry-node')
      element.dataset.tone = view.tone
      const button = document.createElement('div')
      button.className = 'skein-entry-shortcut'
      const icon = document.createElement('span')
      icon.className = 'skein-entry-shortcut-icon'
      icon.textContent = view.icon
      icon.setAttribute('aria-hidden', 'true')
      const title = document.createElement('span')
      title.className = 'skein-entry-shortcut-title'
      title.textContent = view.title
      const arrow = document.createElement('span')
      arrow.className = 'skein-entry-shortcut-arrow'
      arrow.textContent = '↗'
      arrow.setAttribute('aria-hidden', 'true')
      button.append(icon, title, arrow)
      element.append(button)
    },
    activate(node) {
      return entryViewOf(node.id, node) ? activate(node) : undefined
    },
    a11y(node) {
      const view = entryViewOf(node.id, node)
      return { label: view ? `入口快捷方式：${view.title}` : '失效的入口快捷方式', role: 'button' }
    },
  }

  const row: RoleAdapter = {
    measure: (_node, constraints) => ({ w: Math.max(120, constraints.availW ?? 260), h: 58 }),
    render(node, renderCtx) {
      const element = renderCtx.element
      const view = entryViewOf(node.id, node)
      if (!view) {
        missing(element, '入口已失效')
        return
      }
      reset(element)
      element.classList.add('skein-entry-row', 'skein-entry-node')
      element.dataset.tone = view.tone
      const icon = document.createElement('span')
      icon.className = 'skein-entry-row-icon'
      icon.textContent = view.icon
      icon.setAttribute('aria-hidden', 'true')
      const copy = document.createElement('div')
      copy.className = 'skein-entry-row-copy'
      const title = document.createElement('div')
      title.className = 'skein-entry-row-title'
      title.textContent = view.title
      const host = document.createElement('div')
      host.className = 'skein-entry-row-host'
      host.textContent = view.description || view.host || providerLabel(view.action)
      copy.append(title, host)
      const kind = document.createElement('span')
      kind.className = 'skein-entry-row-kind'
      kind.textContent = '入口 ↗'
      element.append(icon, copy, kind)
    },
    activate(node) {
      return entryViewOf(node.id, node) ? activate(node) : undefined
    },
    a11y(node) {
      const view = entryViewOf(node.id, node)
      return { label: view ? `入口：${view.title}` : '失效的入口', role: 'button' }
    },
  }

  ctx.effect(() => ctx.ui.registerItemType('entry', { supports: ['card', 'row', 'shortcut'] }))
  ctx.effect(() => ctx.ui.registerRole('entry', 'card', card))
  ctx.effect(() => ctx.ui.registerRole('entry', 'row', row))
  ctx.effect(() => ctx.ui.registerRole('entry', 'shortcut', shortcut))

  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'entry', name: 'panel' },
      () => panel.open(),
      {
        label: '入口',
        icon: '↗',
        placement: 'topbar',
        order: 35,
        description: '外部软件入口（URL、Deep Link 与插件注册的入口）',
      },
    ),
  )
  ctx.effect(() => ctx.commands.register({ plugin: 'entry', name: 'open' }, openEntry))
}

export default { name, inject, apply }
