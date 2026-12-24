import './legacy.css'
import { boot } from '@skein/host'
import type { HostPrimitives } from '@skein/host'
import { createTauriHost } from '@skein/host/tauri'
import { bundle } from '@skein/bundle-default'
import { VaultManager } from './vaults.js'
import { isDebugBuild } from './debug.js'
import { createShell, type ShellOptions } from './shell.js'
import demoIds from '../../../vaults/calculus/.skein/ids.json?raw'

const stage = document.getElementById('stage')
const hud = document.getElementById('hud')
const intro = document.getElementById('intro')
if (!stage || !hud) throw new Error('dev harness 缺 DOM')

// legacy 壳自己创建固定顶栏；v2 的顶栏是 toolbar 插件注册的 surface 节点。
const topbar = document.createElement('div')
topbar.className = 'topbar'
topbar.id = 'topbar'
topbar.setAttribute('role', 'toolbar')
topbar.setAttribute('aria-label', '顶栏')
topbar.hidden = true
document.body.appendChild(topbar)

function introShouldSkip(): boolean {
  if (typeof window === 'undefined') return true
  if (navigator.webdriver) return true
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  try {
    return new URLSearchParams(location.search).has('no-intro')
  } catch {
    return false
  }
}

function dismissIntro(): void {
  if (!intro) return
  intro.classList.add('is-done')
  window.setTimeout(() => intro.remove(), 280)
}

if (intro && introShouldSkip()) intro.remove()

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
let host: HostPrimitives
let vaults: VaultManager
let demoLoaded = false

/** `?vault=calculus` 把仓库里的演示 vault 装进 localStorage，方便浏览器录 demo。 */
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
    // `**/*` 默认跳过点目录，ids.json 单独带进来；没有它卡片 ref 会全部失效。
    const sources = { ...demoSources, '../../../vaults/calculus/.skein/ids.json': demoIds }
    for (const [key, source] of Object.entries(sources)) {
      const marker = '/vaults/calculus/'
      const path = key.slice(key.lastIndexOf(marker) + marker.length)
      if (!path || path.endsWith('/')) continue
      await demoHosts.fs.write(path, new TextEncoder().encode(source))
    }
    demoLoaded = true
  }
  const browserHosts = vaults.browserHosts()
  host = { fs: browserHosts.fs, store: browserHosts.store }
}

// 空 vault 先放一张欢迎笔记，验证“现成 md vault → 卡片”。
const existing = await host.fs.list('')
if (!demoLoaded && existing.length === 0) {
  await host.fs.write(
    'notes/welcome.md',
    new TextEncoder().encode(
      '# 欢迎使用 Skein\n\n拖动卡片改变位置；点卡片右下角的「连接」，再点另一张卡片，输入连接短语（例如「包含」「导致」）——连接短语会成为图上的一个节点，可以从它继续连到其它概念。也可以按住 Shift 从一张卡片拖到另一张。把卡片拖进顶部工具栏会变成按钮；滚轮缩放；双击空白处新建笔记。\n',
    ),
  )
}

const app = await boot({ host, bundle })
app.ctx.ui.mount(stage)

const debug = isDebugBuild(import.meta.env.DEV, location.search)
const shellOptions: ShellOptions = {
  debug,
  hostLabel: isTauri ? 'tauri' : 'local',
  vaults,
}
if (!isTauri) {
  shellOptions.onReset = () => {
    const hosts = vaults.browserHosts()
    hosts.fs.reset()
    hosts.store.reset()
    location.reload()
  }
}
await createShell(app, { stage, hud, topbar }, shellOptions)
if (debug) Object.assign(window, { skein: app, skeinHost: isTauri ? 'tauri' : 'local' })

if (intro?.isConnected) {
  // 等第一帧桌面画完再开圆，避免开场结束后看到空白。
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
