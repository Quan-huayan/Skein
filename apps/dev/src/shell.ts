import type { BootedApp } from '@skein/host'
import type { CommandRef, SettingItem } from '@skein/protocol'
import type { VaultController } from './vaults.js'
import { registerVaultUi } from './vault-ui.js'

export interface ShellElements {
  stage: HTMLElement
  hud: HTMLElement
  /** 空容器：按钮全部来自 `placement: 'topbar'` 的命令贡献。 */
  topbar: HTMLElement
}

export interface ShellOptions {
  debug: boolean
  hostLabel: string
  /** 切换仓库只在组装层可用；测试 / 嵌入方不传时不渲染仓库入口。 */
  vaults?: VaultController
  onReset?: () => void
}

/**
 * dev 壳的接线：HUD、顶栏、双击画布、快捷键。
 *
 * 顶栏不写死任何按钮：插件注册命令时带 `{ label, icon, placement: 'topbar' }`，
 * 壳只负责把贡献渲染成按钮并 `commands.run`。设置面板属于 settings 插件，
 * 连「设置」按钮也由它自己贡献。
 */
export async function createShell(
  app: BootedApp,
  elements: ShellElements,
  options: ShellOptions,
): Promise<() => void> {
  const { stage, hud } = elements
  const settingsService = app.ctx.settings

  const devItems: SettingItem[] = [
    {
      key: 'debug.hud',
      label: '显示开发者面板',
      description: 'vault 路径、相机位置与操作提示',
      kind: 'boolean',
      default: options.debug,
    },
  ]
  if (options.debug && options.onReset) {
    devItems.push({
      key: 'dev.reset',
      label: '重置 vault',
      description: '清空本地 vault 与 meta，然后重新载入',
      control: () => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'skein-settings-button'
        button.textContent = '重置'
        button.addEventListener('click', () => options.onReset?.())
        return button
      },
    })
  }
  const unregisterDev = settingsService.section({
    id: 'dev',
    title: '开发者',
    description: '调试信息与本地数据操作',
    items: devItems,
  })

  const pluginItems: SettingItem[] = [...app.plugins]
    .sort((a, b) => Number(a.required) - Number(b.required))
    .map((plugin) => {
      if (plugin.required) {
        const item: SettingItem = {
          key: `plugin.${plugin.id}`,
          label: plugin.label,
          description: plugin.description
            ? `${plugin.description} · 核心插件，不可关闭`
            : '核心插件，不可关闭',
          control: () => {
            const badge = document.createElement('span')
            badge.className = 'skein-settings-lock'
            badge.textContent = '核心'
            return badge
          },
        }
        return item
      }
      const item: SettingItem = {
        key: `plugin.${plugin.id}`,
        label: plugin.label,
        kind: 'boolean',
        default: plugin.enabled,
      }
      if (plugin.description) item.description = plugin.description
      return item
    })
  const unregisterPlugins = settingsService.section({
    id: 'plugins',
    title: '插件',
    description: '开关立即生效；核心插件不可关闭。',
    items: pluginItems,
  })

  const switchVault = async (id: string): Promise<void> => {
    const vaults = options.vaults
    if (!vaults) return
    try {
      // 先 flush 并拆掉当前 Cordis root，随后才切换宿主当前仓库；反过来会把
      // 这篇旧仓库的未保存内容写进新仓库。
      await app.dispose()
      try {
        await vaults.activate(id)
      } catch (error) {
        console.error('[skein] 切换仓库失败', error)
        try {
          sessionStorage.setItem(
            'skein:vault-error',
            error instanceof Error ? error.message : '切换仓库失败',
          )
        } catch {
          // private mode / 无 storage：刷新后仍回到旧仓库即可。
        }
      }
    } catch (error) {
      console.error('[skein] 保存当前仓库失败', error)
    }
    location.reload()
  }

  const unregisterVaultUi = options.vaults
    ? registerVaultUi(app.ctx, options.vaults, switchVault)
    : () => undefined

  let hudVisible = (await settingsService.get<boolean>('debug.hud')) ?? options.debug
  let disposed = false

  let vaultPaths: string[] = []
  const refreshVault = async (): Promise<void> => {
    vaultPaths = (await app.ctx.storage.list('')).map((entry) => entry.path)
  }
  await refreshVault()

  const noteCount = (): number =>
    Object.values(app.ctx.workspace.doc().nodes).filter(
      (node) =>
        node.type === 'note' && node.ref !== undefined && 'id' in node.ref && node.ref.type === 'note',
    ).length

  const render = (conflict = false): void => {
    if (!hudVisible) return
    const camera = app.ctx.ui.camera('root')
    hud.innerHTML = [
      `host: ${options.hostLabel} · vault: ${vaultPaths.join(', ') || '(empty)'}`,
      `notes: <b>${noteCount()}</b> · camera: x=<b>${camera.x.toFixed(0)}</b> y=<b>${camera.y.toFixed(0)}</b> zoom=<b>${camera.zoom.toFixed(2)}</b>`,
      '拖动卡片 · 从端口拖线或 Shift+拖拽建立概念连接 · 空白处拖动平移',
      '滚轮缩放 · 双击空白新建',
      conflict ? '<span class="conflict">写入冲突：只读，不覆盖</span>' : '',
    ]
      .filter(Boolean)
      .join('\n')
  }

  hud.hidden = !hudVisible

  const runCommand = async (ref: CommandRef): Promise<void> => {
    try {
      await app.ctx.commands.run(ref)
      await refreshVault()
      render()
    } catch (error) {
      console.error(`[skein] 命令失败：${ref.plugin}/${ref.name}`, error)
    }
  }

  const syncToolbar = async (): Promise<void> => {
    if (disposed) return
    const doc = app.ctx.workspace.doc()
    const screenRoot = doc.screenRoot
    if (!screenRoot) return
    let toolbar = Object.values(doc.nodes).find((node) => node.type === 'toolbar')
    if (!toolbar) {
      const node = { id: 'toolbar-main', type: 'toolbar', children: [] }
      await app.ctx.workspace.apply({ op: 'place', node, parent: screenRoot })
      toolbar = node
    }
    const entries = app.ctx.commands.contributions('topbar')
    const desired = new Set(entries.map((entry) => `command-${entry.ref.plugin}-${entry.ref.name}`))
    // 工具条是贡献的投影：插件停用 / 命令注销后，旧 command 节点不能继续留成死按钮。
    const stale = (app.ctx.workspace.doc().nodes[toolbar.id]?.children ?? []).filter((childId) => {
      const child = app.ctx.workspace.doc().nodes[childId]
      return child?.type === 'command' && !desired.has(childId)
    })
    for (const childId of stale) {
      await app.ctx.workspace.apply({ op: 'remove', id: childId })
    }
    for (const entry of entries) {
      const id = `command-${entry.ref.plugin}-${entry.ref.name}`
      const current = app.ctx.workspace.doc()
      const existing = current.nodes[id]
      if (!existing) {
        await app.ctx.workspace.apply({
          op: 'place',
          node: {
            id,
            type: 'command',
            ref: entry.ref,
            state: {
              command: {
                label: entry.contribution.label,
                icon: entry.contribution.icon,
                description: entry.contribution.description,
                order: entry.contribution.order ?? 100,
              },
            },
          },
          parent: toolbar.id,
        })
        const order = entry.contribution.order ?? 100
        const children = app.ctx.workspace.doc().nodes[toolbar.id]?.children ?? []
        let index = 0
        for (const childId of children) {
          if (childId === id) continue
          const sibling = app.ctx.workspace.doc().nodes[childId]
          const siblingOrder = (sibling?.state?.command as { order?: number } | undefined)?.order ?? 100
          if (siblingOrder <= order) index += 1
        }
        await app.ctx.workspace.apply({ op: 'move', id, parent: toolbar.id, index })
      } else {
        await app.ctx.workspace.apply({
          op: 'setState',
          id,
          role: 'command',
          patch: {
            label: entry.contribution.label,
            icon: entry.contribution.icon,
            description: entry.contribution.description,
            order: entry.contribution.order ?? 100,
          },
        })
      }
    }
  }

  const createNote = (point?: { x: number; y: number }): void => {
    void runCommand({ plugin: 'text', name: 'create', ...(point ? { args: point } : {}) })
  }

  const onDoubleClick = (event: MouseEvent): void => {
    // 列表是阅读面；双击行不应该在背后新建卡片。
    if (app.ctx.ui.view() === 'list') return
    const target = event.target as HTMLElement | null
    if (
      target?.closest(
        '.skein-card, .skein-shortcut, .skein-block-card, .skein-editor, .skein-settings, .skein-desk, .skein-screen',
      )
    ) {
      return
    }
    const rect = stage.getBoundingClientRect()
    const world = app.ctx.ui.toWorld(app.ctx.workspace.doc().root, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    })
    createNote({ x: Math.round(world.x - 120), y: Math.round(world.y - 75) })
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'n') return
    const target = event.target
    if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return
    event.preventDefault()
    createNote()
  }

  const offCamera = app.ctx.on('ui/camera', () => render())
  const offApplied = app.ctx.on('workspace/applied', () => {
    void refreshVault().then(() => render())
  })
  const offConflict = app.ctx.on('workspace/conflict', () => render(true))
  const offSettings = app.ctx.on('settings/changed', (event) => {
    if (event.key !== 'debug.hud') return
    hudVisible = event.value === true
    hud.hidden = !hudVisible
    if (hudVisible) void refreshVault().then(() => render())
  })
  const offCommands = app.ctx.on('commands/changed', () => {
    void syncToolbar()
  })

  stage.addEventListener('dblclick', onDoubleClick)
  window.addEventListener('keydown', onKeyDown)
  await syncToolbar()
  render()

  return () => {
    disposed = true
    unregisterDev()
    unregisterPlugins()
    unregisterVaultUi()
    offCamera()
    offApplied()
    offConflict()
    offSettings()
    offCommands()
    stage.removeEventListener('dblclick', onDoubleClick)
    window.removeEventListener('keydown', onKeyDown)
    hud.hidden = true
  }
}
