import type { NodeProtocolRole } from '@skein/plugin-protocols'
import type { EntryData, EntryRole, EntryService, EntryTone } from './service.js'
import { entryData, hostOfAction } from './service.js'

const STYLE_ID = 'skein-entry-v2-style'
const TONES = ['accent', 'violet', 'blue', 'green', 'amber', 'rose', 'slate', 'cyan'] as const satisfies readonly EntryTone[]
const TONE_COLORS: Record<EntryTone, string> = {
  accent: 'var(--skein-accent-fill, #3b6fd4)',
  violet: '#6d5efc',
  blue: '#2f6fc7',
  green: '#21845a',
  amber: '#b65f12',
  rose: '#be4161',
  slate: '#526179',
  cyan: '#177e94',
}

const CSS = `
.skein-entry-card { width: 100%; height: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 11px;
  padding: 12px 13px; overflow: hidden; color: var(--skein-text, #e8e8e8);
  background: linear-gradient(135deg, var(--entry-soft, rgba(124,156,255,.16)), var(--skein-bg-secondary, #262626) 66%);
  border: 1px solid var(--skein-border, #3a3a3a); border-radius: var(--skein-radius-m, 10px);
  box-shadow: var(--skein-shadow-1, 0 2px 8px rgba(0,0,0,.18)); cursor: pointer;
  transition: border-color .14s ease, box-shadow .14s ease, transform .14s ease; }
.skein-entry-card:hover { border-color: var(--entry-tone, #7c9cff); box-shadow: var(--skein-shadow-2, 0 8px 24px rgba(0,0,0,.34)); transform: translateY(-1px); }
.skein-entry-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px;
  color: #fff; background: var(--entry-tone, #7c9cff); border-radius: 12px; font: 650 19px/1 var(--skein-font-ui, system-ui, sans-serif);
  letter-spacing: -.03em; }
.skein-entry-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.skein-entry-title { color: var(--skein-text, #e8e8e8); font-size: 13.5px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-host { color: var(--skein-text-faint, #999); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-arrow { flex: none; align-self: flex-start; color: var(--entry-tone, #7c9cff); font: 16px/1 var(--skein-font-ui, system-ui, sans-serif); }
.skein-entry-row { display: flex; align-items: center; gap: 10px; width: 100%; height: 100%; min-width: 0; padding: 0 4px;
  box-sizing: border-box; color: var(--skein-text, #e8e8e8); background: transparent; border: 0; text-align: left; cursor: pointer; }
.skein-entry-row-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px;
  color: #fff; background: var(--entry-tone, #7c9cff); border-radius: 8px; font: 650 12px/1 var(--skein-font-ui, system-ui, sans-serif); }
.skein-entry-row-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.skein-entry-shortcut { display: flex; align-items: center; gap: 7px; width: 100%; height: 100%; padding: 0 9px;
  box-sizing: border-box; overflow: hidden; color: var(--skein-text-muted, #b3b3b3);
  background: var(--skein-bg-secondary, #262626); border: 1px solid var(--skein-border, #3a3a3a);
  border-radius: var(--skein-radius-m, 10px); font-size: 11.5px; cursor: pointer; transition: border-color .14s ease, background .14s ease; }
.skein-entry-shortcut:hover { border-color: var(--skein-border-strong, #555); background: var(--skein-bg-elevated, #2a2a2a); }
.skein-entry-shortcut-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px;
  color: #fff; background: var(--entry-tone, #7c9cff); border-radius: 6px; font: 600 10px/1 var(--skein-font-ui, system-ui, sans-serif); }
.skein-entry-shortcut-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-entry-shortcut-arrow { flex: none; color: var(--entry-tone, #7c9cff); font-size: 11px; }
${TONES.map((tone) => `.skein-entry-node[data-tone="${tone}"] { --entry-tone: ${TONE_COLORS[tone]}; --entry-soft: color-mix(in srgb, var(--entry-tone) 16%, transparent); }`).join('\n')}
`

export const injectEntryStyle = (): void => {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

const icon = (data: EntryData, className: string): HTMLElement => {
  const element = document.createElement('div')
  element.className = className
  element.textContent = data.icon
  return element
}

const text = (value: string, className: string): HTMLElement => {
  const element = document.createElement('div')
  element.className = className
  element.textContent = value
  return element
}

const renderCard = (data: EntryData, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  const root = document.createElement('div')
  root.className = 'skein-entry-card skein-entry-node'
  root.dataset.tone = data.tone
  root.title = data.description || data.title
  root.append(icon(data, 'skein-entry-icon'))
  const copy = document.createElement('div')
  copy.className = 'skein-entry-copy'
  copy.append(text(data.title, 'skein-entry-title'))
  copy.append(text(data.description || hostOfAction(data.action) || '入口', 'skein-entry-host'))
  root.append(copy, text('↗', 'skein-entry-arrow'))
  context.element.replaceChildren(root)
}

const renderRow = (data: EntryData, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  const root = document.createElement('div')
  root.className = 'skein-entry-row skein-entry-node'
  root.dataset.tone = data.tone
  root.title = data.description || data.title
  root.append(icon(data, 'skein-entry-row-icon'))
  const copy = document.createElement('div')
  copy.className = 'skein-entry-row-copy'
  copy.append(text(data.title, 'skein-entry-title'))
  copy.append(text(data.description || hostOfAction(data.action) || '入口', 'skein-entry-host'))
  root.append(copy)
  context.element.replaceChildren(root)
}

const renderShortcut = (data: EntryData, context: Parameters<NonNullable<NodeProtocolRole['render']>>[1]): void => {
  const root = document.createElement('div')
  root.className = 'skein-entry-shortcut skein-entry-node'
  root.dataset.tone = data.tone
  root.title = data.description || data.title
  root.append(icon(data, 'skein-entry-shortcut-icon'), text(data.title, 'skein-entry-shortcut-title'), text('↗', 'skein-entry-shortcut-arrow'))
  context.element.replaceChildren(root)
}

const render = (role: EntryRole): NonNullable<NodeProtocolRole['render']> => (node, context) => {
  const data = entryData(node)
  if (!data) return
  injectEntryStyle()
  if (role === 'card') renderCard(data, context)
  else if (role === 'row') renderRow(data, context)
  else renderShortcut(data, context)
}

const measure = (role: EntryRole): NonNullable<NodeProtocolRole['measure']> => () =>
  role === 'card' ? { w: 268, h: 96 } : role === 'row' ? { w: 320, h: 44 } : { w: 160, h: 36 }

export const entryRoles = (service: EntryService): Record<EntryRole, NodeProtocolRole> => ({
  card: {
    measure: measure('card'),
    render: render('card'),
    a11y: (node) => ({ label: `打开入口：${entryData(node)?.title ?? ''}`, role: 'button' }),
    activate: (node) => service.open(node.id),
  },
  row: {
    measure: measure('row'),
    render: render('row'),
    a11y: (node) => ({ label: `打开入口：${entryData(node)?.title ?? ''}`, role: 'button' }),
    activate: (node) => service.open(node.id),
  },
  shortcut: {
    measure: measure('shortcut'),
    render: render('shortcut'),
    a11y: (node) => ({ label: `打开入口：${entryData(node)?.title ?? ''}`, role: 'button' }),
    activate: (node) => service.open(node.id),
  },
})
