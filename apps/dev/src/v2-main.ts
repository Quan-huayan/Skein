import './theme.css'
import { boot } from '@skein/host'
import type { HostPrimitives } from '@skein/host'
import { createTauriHost } from '@skein/host/tauri'
import { bundle } from '@skein/bundle-v2'
import { VaultManager } from './vaults.js'
import { registerVaultUi } from './vault-ui.js'
import demoIds from '../../../vaults/calculus/.skein/ids.json?raw'
import demoNodes from '../../../vaults/calculus/.skein/nodes.json?raw'
import type { SettingItem } from '@skein/protocol'
import { isDebugBuild } from './debug.js'

const stage = document.getElementById('stage')
const intro = document.getElementById('intro')
const hud = document.getElementById('hud')
if (!stage) throw new Error('dev harness 缺 DOM')

document.getElementById('topbar')?.remove()

const introShouldSkip = (): boolean => {
  if (typeof window === 'undefined') return true
  if (navigator.webdriver) return true
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  try {
    return new URLSearchParams(location.search).has('no-intro')
  } catch {
    return false
  }
}

const dismissIntro = (): void => {
  if (!intro) return
  intro.classList.add('is-done')
  window.setTimeout(() => intro.remove(), 280)
}

if (intro && introShouldSkip()) intro.remove()

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
let host: HostPrimitives
let vaults: VaultManager

/** `?vault=calculus` 在浏览器里装载演示 vault（含 v2 节点图）。 */
const demoSources = import.meta.glob('../../../vaults/calculus/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

if (isTauri) {
  const [{ invoke }, { listen }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ])
  host = createTauriHost({
    invoke,
    listen: (event, handler) => listen(event, (payload) => handler(payload.payload as never)),
  })
  vaults = await VaultManager.create({ storage: window.localStorage, backend: host.vaults })
} else {
  vaults = await VaultManager.create({ storage: window.localStorage })
  const wantedVault = new URLSearchParams(location.search).get('vault')
  if (wantedVault === 'calculus') {
    vaults.ensureLocalVault('calculus', '微积分演示')
    await vaults.activate('calculus')
    const demoHosts = vaults.browserHosts()
    demoHosts.fs.reset()
    demoHosts.store.reset()
    const sources = {
      ...demoSources,
      '../../../vaults/calculus/.skein/ids.json': demoIds,
      '../../../vaults/calculus/.skein/nodes.json': demoNodes,
    }
    for (const [key, source] of Object.entries(sources)) {
      const marker = '/vaults/calculus/'
      const path = key.slice(key.lastIndexOf(marker) + marker.length)
      if (!path || path.endsWith('/')) continue
      await demoHosts.fs.write(path, new TextEncoder().encode(source))
    }
  }
  const browserHosts = vaults.browserHosts()
  host = { fs: browserHosts.fs, store: browserHosts.store }
}

if ((await host.fs.list('')).length === 0) {
  await host.fs.write(
    'notes/welcome.md',
    new TextEncoder().encode(
      '# 欢迎使用 Skein\n\nSkein 是一个本地优先的概念地图笔记本：Markdown 是内容，节点是对内容的引用，界面本身也是节点与协议。\n\n## 从这里开始\n\n- 右上角「标签」创建标签；把 `notes/welcome.md` 填进说明路径，再点标签上的 ◈ 阅读这份说明。\n- 右上角「入口」把常用软件变成节点，点击后在系统默认应用里打开。\n- 按 `Ctrl/⌘K` 搜索笔记；拖动卡片，拖背景平移，滚轮缩放。\n',
    ),
  )
}

const app = await boot({ host, bundle })

const switchVault = async (id: string): Promise<void> => {
  try {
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
registerVaultUi(app.ctx, vaults, switchVault)

const settings = app.ctx.settings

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
const unregisterPlugins = settings.section({
  id: 'plugins',
  title: '插件',
  order: 20,
  description: '开关立即生效；核心插件不可关闭。',
  items: pluginItems,
})

const debug = isDebugBuild(import.meta.env.DEV, location.search)
const unregisterDev = settings.section({
  id: 'dev',
  title: '开发者',
  order: 80,
  description: '调试信息与本地数据操作',
  items: [
    {
      key: 'debug.hud',
      label: '显示开发者面板',
      description: 'v2 节点 / owner / 工作台调试信息',
      kind: 'boolean',
      default: debug,
    },
  ],
})

let hudVisible = (await settings.get<boolean>('debug.hud')) ?? debug

const renderHud = (): void => {
  if (!hud) return
  if (!hudVisible) {
    hud.hidden = true
    return
  }
  const records = app.ctx.nodes.list()
  const owners = [...new Set(records.map((record) => record.owner))].sort()
  const items = app.ctx.workbench.items()
  const vaultName = vaults.current().name
  hud.hidden = false
  hud.replaceChildren()
  const lines: Array<[string, string, string]> = [
    ['host: ', isTauri ? 'tauri' : 'local', ` · vault: ${vaultName}`],
    ['nodes: ', String(records.length), ` · owners: ${owners.length} · items: ${items.length} · view: ${app.ctx.workbench.view()}`],
    ['owners: ', owners.join(', ') || '(none)', ''],
    ['v2', ' · 顶栏命令可拖入画布 · Ctrl/⌘+K 搜索 · Ctrl/⌘+Shift+P 命令', ''],
  ]
  for (const [prefix, value, suffix] of lines) {
    const line = document.createElement('div')
    const label = document.createElement('b')
    label.textContent = prefix
    line.append(label, document.createTextNode(`${value}${suffix}`))
    hud.append(line)
  }
}

app.ctx.on('settings/changed', (event) => {
  if (event.key !== 'debug.hud') return
  hudVisible = event.value !== false
  renderHud()
})
window.addEventListener('skein:content-changed', renderHud)
window.setInterval(renderHud, 1000)
renderHud()

// 只接纳从未进入过画布的节点；用户移出过的卡片不会被启动重新灌回。
app.ctx.workbench.reconcileNodes(app.ctx.noteNodes.list().map((note) => note.id))

// 壳只负责挂舞台：表面（workbench / toolbar / editor desk）由 stage 节点按
// surface role 挂载。screen 只承载瞬态浮层。
app.ctx.stage.mount(stage)
app.ctx.screen.mount(stage)

if (intro?.isConnected) {
  window.requestAnimationFrame(() => {
    intro.classList.add('is-playing')
    intro.dataset.introDone = 'false'
    const finish = (): void => {
      if (!intro.isConnected || intro.dataset.introDone === 'true') return
      intro.dataset.introDone = 'true'
      dismissIntro()
    }
    window.setTimeout(finish, 820)
    intro.addEventListener('pointerdown', finish)
    window.addEventListener('keydown', finish, { once: true })
  })
}

if (import.meta.env.DEV) Object.assign(window, { skein: app, skeinVaults: vaults })
