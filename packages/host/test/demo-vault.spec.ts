import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-default'
import type { Node } from '@skein/protocol'

const VAULT = resolve(process.cwd(), 'vaults/calculus')

function readVault(dir = VAULT): Record<string, string> {
  const files: Record<string, string> = {}
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      Object.assign(files, readVault(path))
      continue
    }
    files[relative(VAULT, path).replaceAll('\\', '/')] = readFileSync(path, 'utf8')
  }
  return files
}

let app: BootedApp | null = null
let host: HTMLElement | null = null

afterEach(async () => {
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

describe('微积分演示 vault', () => {
  it('可被当作普通 md vault 打开，28 张概念卡片都在画布上', async () => {
    const fs = memoryFs(readVault())
    app = await boot({ host: { fs, store: memoryStore() }, bundle })
    await app.ctx.workspace.flush()

    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1440 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 900 })
    document.body.append(host)
    app.ctx.ui.mount(host)

    const doc = app.ctx.workspace.doc()
    const notes = Object.values(doc.nodes).filter((node) => node.type === 'note')
    const links = Object.values(doc.nodes).filter((node) => node.type === 'link')

    expect(notes).toHaveLength(28)
    expect(new Set(notes.map((node) => node.ref && 'id' in node.ref && node.ref.id)).size).toBe(28)
    expect(links).toHaveLength(10)
    expect(doc.edges).toHaveLength(37)

    const ids = JSON.parse(fs.snapshot()['.skein/ids.json'] ?? '{}') as {
      notes: Record<string, { path: string }>
    }
    for (const node of notes) {
      const id = node.ref && 'id' in node.ref ? node.ref.id : ''
      expect(ids.notes[id]?.path).toMatch(/^notes\/.+\.md$/)
      expect(fs.bytes(ids.notes[id]!.path)).not.toBeNull()
    }
    for (const edge of doc.edges ?? []) {
      expect(doc.nodes[edge.from]).toBeDefined()
      expect(doc.nodes[edge.to]).toBeDefined()
    }

    expect(host.querySelectorAll('.skein-card')).toHaveLength(28)
    expect(host.querySelectorAll('.skein-card-missing')).toHaveLength(0)
    expect(host.textContent).toContain('微积分')
    expect(host.textContent).toContain('核心工具')
  })

  it('所有 wikilink 都能解析，没有死链', async () => {
    const fs = memoryFs(readVault())
    app = await boot({ host: { fs, store: memoryStore() }, bundle })
    await app.ctx.workspace.flush()

    const snapshot = fs.snapshot()
    const notes = Object.entries(snapshot).filter(([path]) => path.startsWith('notes/') && path.endsWith('.md'))
    const missing: string[] = []
    for (const [path, source] of notes) {
      for (const match of source.matchAll(/!?\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
        const target = (match[1] ?? '').split('#')[0]?.trim()
        if (target && !app.ctx.notes.resolveLink(target)) missing.push(`${path} → ${target}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('画布节点不重叠，且都落在 1440×900 视口内', () => {
    const doc = JSON.parse(readVault()['workspace.json'] ?? '{}') as {
      nodes: Record<string, Node>
    }
    const boxes = Object.values(doc.nodes)
      .filter((node) => node.type === 'note' || node.type === 'link')
      .map((node) => ({ id: node.id, ...node.placement! }))
    expect(boxes).toHaveLength(38)
    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.x + box.w).toBeLessThanOrEqual(1440)
      expect(box.y + box.h).toBeLessThanOrEqual(900)
    }
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i]!
        const b = boxes[j]!
        const overlaps = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
        expect(overlaps, `${a.id} 与 ${b.id} 重叠`).toBe(false)
      }
    }
  })
})
