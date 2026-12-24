import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type StorageLike } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import { bundle as bundleV2 } from '@skein/bundle-v2'
import { VaultManager } from '../src/vaults.js'
import { registerVaultUi } from '../src/vault-ui.js'

let app: BootedApp | null = null
let dom: HTMLElement | null = null

afterEach(async () => {
  app?.ctx.stage?.unmount()
  document.querySelector('.skein-vaults')?.closest('[data-vaults]')?.remove()
  dom?.remove()
  dom = null
  await app?.dispose()
  app = null
})

function memoryStorage(): StorageLike {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    key(index) {
      return [...map.keys()][index] ?? null
    },
    getItem(key) {
      return map.get(key) ?? null
    },
    setItem(key, value) {
      map.set(key, value)
    },
    removeItem(key) {
      map.delete(key)
    },
  }
}

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('仓库面板', () => {
  it('列出仓库，新建后把切换意图交给组装层', async () => {
    const manager = await VaultManager.create({ storage: memoryStorage() })
    const switched: string[] = []
    app = await boot({ host: { fs: memoryFs(), store: memoryStore() }, bundle })
    dom = document.createElement('div')
    Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(dom)
    app.ctx.ui.mount(dom)
    registerVaultUi(app.ctx, manager, async (id) => {
      switched.push(id)
    })

    await app.ctx.commands.run({ plugin: 'vaults', name: 'switch' })
    await waitFor(() => document.querySelector('.skein-vaults') !== null)
    expect(document.querySelector('.skein-vaults-item.is-current')?.textContent).toContain('本地仓库')

    const input = document.querySelector<HTMLInputElement>('.skein-vaults-input')!
    input.value = '数学'
    input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await waitFor(() => manager.list().length === 2 && switched.length === 1)
    expect(manager.current().name).toBe('本地仓库')
    expect(manager.list().map((entry) => entry.name)).toContain('数学')
    expect(switched[0]).toBe(manager.list()[1]!.id)
  })

  it('v2 面板是 stage surface：关闭保留节点 / DOM，重新打开复用', async () => {
    const manager = await VaultManager.create({ storage: memoryStorage() })
    app = await boot({ host: { fs: memoryFs(), store: memoryStore() }, bundle: bundleV2 })
    dom = document.createElement('div')
    Object.defineProperty(dom, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(dom, 'clientHeight', { configurable: true, value: 800 })
    document.body.append(dom)
    app.ctx.stage.mount(dom)
    registerVaultUi(app.ctx, manager, async () => undefined)
    await new Promise((resolve) => setTimeout(resolve, 20))

    await app.ctx.commands.run({ plugin: 'vaults', name: 'switch' })
    await waitFor(() => document.querySelector('.skein-vaults') !== null)
    expect(document.querySelector('.skein-screen-overlay')).toBeNull()
    expect(app.ctx.nodes.get('vaults-panel')?.data).toMatchObject({ kind: 'vaults-panel', open: true })
    const wrapper = document.querySelector<HTMLElement>('.skein-stage-item[data-node-id="vaults-panel"]')!
    const panel = wrapper.querySelector<HTMLElement>('.skein-vaults')!
    expect(panel.querySelector('.skein-vaults-item.is-current')?.textContent).toContain('本地仓库')

    wrapper.querySelector<HTMLButtonElement>('.skein-vaults-close')!.click()
    await waitFor(() => wrapper.hidden === true)
    expect(app.ctx.nodes.get('vaults-panel')).not.toBeNull()
    expect(wrapper.querySelector('.skein-vaults')).toBe(panel)

    await app.ctx.commands.run({ plugin: 'vaults', name: 'switch' })
    await waitFor(() => wrapper.hidden === false)
    expect(document.querySelector('.skein-vaults')).toBe(panel)
  })
})
