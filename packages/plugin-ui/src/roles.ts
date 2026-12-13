import type { RoleAdapter, RoleName } from '@skein/protocol'
import { CONTAINER_ACCEPT, ROLE } from './vocab.js'
import type { Registry } from './tree.js'

const layoutOf = (role: RoleName): 'free' | 'dock' | 'flow' | 'overlay' =>
  role === ROLE.canvas ? 'free' : (role as 'dock' | 'flow' | 'overlay')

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
      ctx.element.dataset.layout = layoutOf(role)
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

/** 连接短语节点：它就是一个普通节点，内容面是 `node.label`。 */
function linkAdapter(): RoleAdapter {
  return {
    measure: (node) => {
      const length = (node.label ?? '').length
      return { w: Math.min(320, Math.max(96, length * 14 + 60)), h: 34 }
    },
    render(node, ctx) {
      const element = ctx.element
      element.replaceChildren()
      element.classList.add('skein-link-node')
      const text = document.createElement('span')
      text.className = 'skein-link-text'
      text.textContent = node.label ?? ''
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
      element.append(text, connect)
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
  registry.registerItemType('group', { supports: ['canvas', 'flow', 'overlay', 'dock'] })
  registry.registerItemType('dock', { supports: ['dock'] })
  registry.registerItemType('flow', { supports: ['flow'] })
  registry.registerItemType('overlay', { supports: ['overlay'] })
  registry.registerItemType('link', { supports: ['card'] })
  registry.registerRole('link', 'card', linkAdapter())

  for (const role of ['canvas', 'flow', 'overlay', 'dock'] as const) {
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
