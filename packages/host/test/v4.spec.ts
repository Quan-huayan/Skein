import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore, type MemoryFsHost, type MemoryStoreHost } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { EntityId, Node } from '@skein/protocol'

let app: BootedApp | null = null
let host: HTMLElement | null = null

function mount(): HTMLElement {
  host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 })
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 800 })
  document.body.appendChild(host)
  app?.ctx.ui.mount(host)
  return host
}

function noteNode(): Node {
  const node = Object.values(app?.ctx.workspace.doc().nodes ?? {}).find(
    (candidate) => candidate.type === 'note',
  )
  if (!node) throw new Error('没有 note 节点')
  return node
}

async function bootVault(
  fs: MemoryFsHost = memoryFs(),
  store: MemoryStoreHost = memoryStore(),
): Promise<BootedApp> {
  app = await boot({ host: { fs, store }, bundle })
  await app.ctx.workspace.flush()
  return app
}

afterEach(async () => {
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

describe('V4 收口', () => {
  it('自足：只拷 repo（无 meta）也能打开内容与布局', async () => {
    const fs = memoryFs({ 'notes/a.md': '# A\n\nbody\n' })
    const store = memoryStore()
    await bootVault(fs, store)
    const note = noteNode()
    await app!.ctx.workspace.apply({ op: 'move', id: note.id, parent: 'dock-main' })
    await app!.ctx.workspace.flush()
    const vaultOnly = fs.snapshot()
    expect(vaultOnly['workspace.json']).toContain('dock-main')
    await app!.dispose()

    // 新机器：只有 vault 文件，没有 meta / index 缓存。
    const freshFs = memoryFs(vaultOnly)
    const freshStore = memoryStore()
    app = null
    const second = await bootVault(freshFs, freshStore)
    const dom = mount()

    expect(second.ctx.workspace.doc().nodes['dock-main']?.children).toEqual([note.id])
    expect(second.ctx.workspace.doc().nodes[note.id]?.placement).toEqual({ x: 80, y: 80, w: 240, h: 150 })
    expect(dom.querySelectorAll('.skein-shortcut')).toHaveLength(1)
    expect(dom.querySelectorAll('.skein-card')).toHaveLength(0)
    expect(freshStore.dump('ui').viewstate).toBeUndefined()
  })

  it('写冲突进只读，不覆盖外部改动', async () => {
    const fs = memoryFs()
    await bootVault(fs)
    const note: Node = {
      id: 'note-1',
      type: 'note',
      ref: { type: 'note', id: '0193f0a0-0000-7000-8000-0000000000bb' },
      placement: { x: 10, y: 10, w: 240, h: 150 },
    }
    await app!.ctx.workspace.apply({ op: 'place', node: note, parent: 'root' })
    const external = JSON.stringify({
      schema: 1,
      root: 'root',
      nodes: { root: { id: 'root', type: 'group', children: [] } },
    })
    fs.externalWrite('workspace.json', external)
    await expect(app!.ctx.workspace.flush()).rejects.toMatchObject({ code: 'read_only' })
    expect(fs.snapshot()['workspace.json']).toBe(external)
    await expect(app!.ctx.workspace.apply({ op: 'remove', id: 'note-1' })).rejects.toMatchObject({
      code: 'read_only',
    })
  })

  it('缺插件显示占位，doc 那一行不动', async () => {
    const ghost: Node = {
      id: 'ghost',
      type: 'plugin-missing',
      ref: { type: 'plugin-missing', id: 'x' },
      placement: { x: 120, y: 120, w: 200, h: 100 },
    }
    const fs = memoryFs({
      'workspace.json': JSON.stringify({
        schema: 1,
        root: 'root',
        nodes: {
          root: { id: 'root', type: 'group', children: ['dock-main', 'ghost'] },
          'dock-main': {
            id: 'dock-main',
            type: 'dock',
            children: [],
            placement: { x: 24, y: 24, w: 760, h: 56 },
          },
          ghost,
        },
      }),
      '.skein/ids.json': JSON.stringify({ version: 1, notes: {}, seeded: true }),
    })
    await bootVault(fs)
    const dom = mount()
    expect(dom.querySelectorAll('.skein-missing')).toHaveLength(1)
    expect(app!.ctx.workspace.doc().nodes.ghost).toEqual(ghost)
  })

  it('缺插件节点被移动/保存后仍然只需要 type + ref', async () => {
    const ghost: Node = {
      id: 'ghost',
      type: 'plugin-missing',
      ref: { type: 'plugin-missing', id: 'x' },
      placement: { x: 120, y: 120, w: 200, h: 100 },
    }
    const fs = memoryFs({
      'workspace.json': JSON.stringify({
        schema: 1,
        root: 'root',
        nodes: {
          root: { id: 'root', type: 'group', children: ['dock-main', 'ghost'] },
          'dock-main': {
            id: 'dock-main',
            type: 'dock',
            children: [],
            placement: { x: 24, y: 24, w: 760, h: 56 },
          },
          ghost,
        },
      }),
      '.skein/ids.json': JSON.stringify({ version: 1, notes: {}, seeded: true }),
    })
    await bootVault(fs)
    await app!.ctx.workspace.apply({ op: 'setPlacement', id: 'ghost', box: { x: 300 } })
    await app!.ctx.workspace.flush()
    const saved = JSON.parse(fs.snapshot()['workspace.json'] ?? '{}') as { nodes: Record<string, Node> }
    expect(saved.nodes.ghost?.type).toBe('plugin-missing')
    expect(saved.nodes.ghost?.ref).toEqual({ type: 'plugin-missing', id: 'x' })
  })
})

describe('core 不含域名词', () => {
  it('Host + protocol 的源码里没有 note / block / map 标识符', async () => {
    const { readFile, readdir } = await import('node:fs/promises')
    const { join } = await import('node:path')
    const roots = [join(process.cwd(), 'packages/protocol/src'), join(process.cwd(), 'packages/host/src')]
    const files: string[] = []
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) await walk(path)
        else if (entry.name.endsWith('.ts')) files.push(path)
      }
    }
    for (const root of roots) await walk(root)
    const offenders: string[] = []
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      // 去注释与字符串后，按标识符检查；`Map` 这种类型不算域名词。
      const stripped = source
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/\/\/[^\n]*/g, ' ')
        .replace(/(['"`])(?:\\.|(?!\1).)*\1/g, ' ')
      if (/(?<![A-Za-z0-9_.])(note|block|map)(?![A-Za-z0-9_])/.test(stripped)) {
        offenders.push(file)
      }
    }
    expect(offenders).toEqual([])
  })
})
