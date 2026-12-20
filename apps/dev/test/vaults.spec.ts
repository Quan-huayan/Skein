import { describe, expect, it } from 'vitest'
import type { VaultHost } from '@skein/host'
import type { StorageLike } from '@skein/host/dev'
import { VaultManager } from '../src/vaults.js'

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

function backend(): { host: VaultHost; opened: string[]; created: string[] } {
  const opened: string[] = []
  const created: string[] = []
  const host: VaultHost = {
    async current() {
      return '/home/me/SkeinVault'
    },
    async create(name) {
      created.push(name)
      return `/home/me/${name}`
    },
    async open(path) {
      opened.push(path)
      return path
    },
  }
  return { host, opened, created }
}

describe('仓库管理', () => {
  it('浏览器默认仓库沿用旧前缀，新仓库用独立前缀，切换后仍能读回', async () => {
    const storage = memoryStorage()
    const manager = await VaultManager.create({ storage })
    expect(manager.current()).toMatchObject({ id: 'default', name: '本地仓库' })
    await expect(manager.browserHosts().fs.list('')).resolves.toEqual([])

    const defaultHosts = manager.browserHosts()
    await defaultHosts.fs.write('notes/default.md', new TextEncoder().encode('# Default\n'))
    await defaultHosts.store.set('workspace', 'camera', { x: 1 })

    const created = await manager.create('数学')
    await manager.activate(created.id)
    const mathHosts = manager.browserHosts()
    expect(await mathHosts.fs.list('')).toEqual([])
    expect(await mathHosts.store.get('workspace', 'camera')).toBeUndefined()
    await mathHosts.fs.write('notes/math.md', new TextEncoder().encode('# Math\n'))

    // 新 context 启动：从持久化列表读回 active，两个仓库互不污染。
    const second = await VaultManager.create({ storage })
    expect(second.current().id).toBe(created.id)
    expect(Object.keys(second.browserHosts().fs.snapshot())).toEqual(['notes/math.md'])
    await second.activate('default')
    expect(Object.keys(second.browserHosts().fs.snapshot())).toEqual(['notes/default.md'])
    expect(await second.browserHosts().store.get('workspace', 'camera')).toEqual({ x: 1 })
  })

  it('原生宿主：启动时同步活动仓库，创建 / 打开文件夹都只切换后端', async () => {
    const { host, opened, created } = backend()
    const storage = memoryStorage()
    const manager = await VaultManager.create({ storage, backend: host })
    expect(manager.canOpenFolder).toBe(true)
    expect(manager.current()).toMatchObject({ path: '/home/me/SkeinVault', name: 'SkeinVault' })
    expect(opened).toEqual(['/home/me/SkeinVault'])

    const vault = await manager.create('Work')
    expect(created).toEqual(['Work'])
    expect(manager.list().map((entry) => entry.name)).toEqual(['SkeinVault', 'Work'])
    await manager.activate(vault.id)
    expect(opened.at(-1)).toBe('/home/me/Work')

    const folder = manager.addFolder('/tmp/Notes')
    expect(manager.list().map((entry) => entry.path)).toContain('/tmp/Notes')
    await manager.activate(folder.id)
    expect(opened.at(-1)).toBe('/tmp/Notes')

    const second = await VaultManager.create({ storage, backend: host })
    expect(second.current().id).toBe(folder.id)
    expect(opened.at(-1)).toBe('/tmp/Notes')
  })
})
