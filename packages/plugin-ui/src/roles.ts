import type { LinkForm, Node, RoleAdapter, RoleName } from '@skein/protocol'
import { CONTAINER_ACCEPT, ROLE } from './vocab.js'
import type { Registry } from './tree.js'

const layoutOf = (role: RoleName): 'free' | 'dock' | 'flow' | 'overlay' =>
  role === ROLE.canvas ? 'free' : role === ROLE.list ? 'flow' : (role as 'dock' | 'flow' | 'overlay')

export function placeholderAdapter(): RoleAdapter {
  return {
    render(node, ctx) {
      ctx.element.classList.add('skein-missing')
      ctx.element.textContent = `${node.type} · 缺少插件`
    },
    a11y(node) {
      return { label: `无法渲染的节点：${node.type}`, role: 'group' }
    },
  }
}

function containerAdapter(role: RoleName): RoleAdapter {
  return {
    layout: layoutOf(role),
    accept: CONTAINER_ACCEPT[role] ?? [],
    render(node, ctx) {
      const layout = layoutOf(role)
      ctx.element.dataset.layout = layout
      ctx.element.classList.add(`skein-role-${role.replaceAll('/', '-')}`)
      if (role === 'dock' && (node.children?.length ?? 0) === 0) {
        const hint = document.createElement('div')
        hint.className = 'skein-dock-hint'
        hint.textContent = '把卡片拖到这里'
        ctx.element.append(hint)
      }
    },
    a11y() {
      return { label: `容器：${role}`, role: 'group' }
    },
  }
}

/** 关系节点的三种可切换形态；默认 pill 就不改变既有 workspace.json 的表现。 */
export const LINK_FORM_ORDER: readonly LinkForm[] = ['pill', 'tag', 'card']
export const LINK_FORM_LABELS: Record<LinkForm, string> = {
  pill: '胶囊',
  tag: '标签',
  card: '关系卡',
}
export const LINK_FORM_SIZES: Record<LinkForm, { w: number; h: number }> = {
  pill: { w: 120, h: 34 },
  tag: { w: 104, h: 28 },
  card: { w: 220, h: 104 },
}

export function linkFormOf(node: Node): LinkForm {
  const state = node.state?.link
  if (typeof state !== 'object' || state === null) return 'pill'
  const form = (state as { form?: unknown }).form
  return form === 'tag' || form === 'card' ? form : 'pill'
}

function linkMeasure(node: Node): { w: number; h: number } {
  const form = linkFormOf(node)
  if (form === 'card') return { ...LINK_FORM_SIZES.card }
  const length = [...(node.label ?? '')].reduce(
    (total, char) => total + (/[\u4e00-\u9fff]/.test(char) ? 2 : 1),
    0,
  )
  const base = form === 'tag' ? 32 : 44
  const max = form === 'tag' ? 260 : 320
  const min = form === 'tag' ? 76 : 96
  return { w: Math.min(max, Math.max(min, length * 7 + base)), h: LINK_FORM_SIZES[form].h }
}

/** 连接短语节点：它就是一个普通节点，内容面是 `node.label`。 */
function linkAdapter(): RoleAdapter {
  return {
    measure: linkMeasure,
    render(node, ctx) {
      const element = ctx.element
      element.replaceChildren()
      const form = linkFormOf(node)
      element.classList.add('skein-link-node', `skein-link-${form}`)
      const text = document.createElement('span')
      text.className = 'skein-link-text'
      text.textContent = node.label ?? ''
      text.title = '双击修改关系'
      const submitEdit = (): void => {
        ctx.ui.editLabel(node.id)
      }
      element.addEventListener('dblclick', (event) => {
        event.preventDefault()
        event.stopPropagation()
        submitEdit()
      })

      const formButton = document.createElement('button')
      formButton.type = 'button'
      formButton.className = 'skein-link-form'
      formButton.title = `切换关系形态：${LINK_FORM_LABELS[form]}`
      formButton.setAttribute('aria-label', formButton.title)
      formButton.textContent = '◈'
      formButton.addEventListener('pointerdown', (event) => {
        event.stopPropagation()
        event.preventDefault()
      })
      formButton.addEventListener('click', (event) => {
        event.stopPropagation()
        event.preventDefault()
        ctx.ui.cycleLinkForm(node.id)
      })

      const connect = document.createElement('button')
      connect.type = 'button'
      connect.className = 'skein-link-connect'
      connect.title = '从这个连接短语继续连到其它概念'
      connect.setAttribute('aria-label', '继续连接')
      connect.textContent = '+'
      connect.addEventListener('pointerdown', (event) => event.stopPropagation())
      connect.addEventListener('click', (event) => {
        event.stopPropagation()
        ctx.ui.startConnect(node.id)
      })
      if (form === 'card') {
        const caption = document.createElement('span')
        caption.className = 'skein-link-caption'
        caption.textContent = '关系'
        element.append(caption, text, formButton, connect)
      } else {
        element.append(text, formButton, connect)
      }
    },
    a11y(node) {
      return { label: `连接短语：${node.label ?? ''}`, role: 'note' }
    },
  }
}

function linkRowAdapter(): RoleAdapter {
  return {
    measure: (node, constraints) => ({
      w: Math.max(120, constraints.availW ?? 240),
      h: 44,
    }),
    render(node, ctx) {
      const element = ctx.element
      element.replaceChildren()
      element.classList.add('skein-row', 'skein-link-row')
      const glyph = document.createElement('span')
      glyph.className = 'skein-row-glyph'
      glyph.textContent = '↗'
      glyph.setAttribute('aria-hidden', 'true')
      const label = document.createElement('span')
      label.className = 'skein-row-title'
      label.textContent = node.label ?? ''
      const kind = document.createElement('span')
      kind.className = 'skein-row-kind'
      kind.textContent = '连接短语'
      element.append(glyph, label, kind)
    },
    a11y(node) {
      return { label: `连接短语：${node.label ?? ''}`, role: 'note' }
    },
  }
}

function linkShortcutAdapter(): RoleAdapter {
  return {
    measure: () => ({ w: 112, h: 34 }),
    render(node, ctx) {
      const element = ctx.element
      element.replaceChildren()
      element.classList.add('skein-link-node', 'skein-link-shortcut')
      const text = document.createElement('span')
      text.className = 'skein-link-text'
      text.textContent = node.label ?? ''
      element.append(text)
    },
    a11y(node) {
      return { label: `连接短语：${node.label ?? ''}`, role: 'note' }
    },
  }
}

/**
 * ui 提供的容器类型。
 *
 * `group` 支持 canvas / flow / overlay / dock 四个角色；但角色解析只按父角色的
 * accept 顺序取第一个，group 在 canvas 下永远是 canvas。为了让 dock 可达，
 * 种子用 `dock` 类型（只支持 dock）——类型仍只是 supports 的声明，不是容器类型。
 */

export function registerBuiltins(registry: Registry): void {
  registry.registerItemType('group', { supports: ['canvas', 'flow', 'overlay', 'dock', 'list'] })
  registry.registerItemType('dock', { supports: ['dock'] })
  registry.registerItemType('flow', { supports: ['flow'] })
  registry.registerItemType('overlay', { supports: ['overlay'] })
  registry.registerItemType('link', { supports: ['card', 'row', 'shortcut'] })
  registry.registerRole('link', 'card', linkAdapter())
  registry.registerRole('link', 'row', linkRowAdapter())
  registry.registerRole('link', 'shortcut', linkShortcutAdapter())

  for (const role of ['canvas', 'flow', 'overlay', 'dock', 'list'] as const) {
    registry.registerRole('group', role, containerAdapter(role))
  }
  registry.registerRole('dock', 'dock', containerAdapter('dock'))
  registry.registerRole('flow', 'flow', containerAdapter('flow'))
  registry.registerRole('overlay', 'overlay', containerAdapter('overlay'))
  registry.registerItemType('command', { supports: ['button', 'view'] })
  registry.registerRole('command', 'view', { render: () => undefined })
  for (const [type, role] of [
    ['screen', ROLE.screen],
    ['toolbar', ROLE.toolbar],
    ['desk', ROLE.panel],
    ['split', ROLE.split],
    ['pane', ROLE.stack],
  ] as const) {
    registry.registerItemType(type, { supports: [role] })
    registry.registerRole(type, role, {
      layout: 'overlay',
      accept: CONTAINER_ACCEPT[role] ?? [],
    })
  }
}
