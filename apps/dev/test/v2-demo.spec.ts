import { afterEach, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import { bundle } from '@skein/bundle-v2'
import nodesRaw from '../../../vaults/calculus/.skein/nodes.json?raw'
import idsRaw from '../../../vaults/calculus/.skein/ids.json?raw'

const demoSources = import.meta.glob('../../../vaults/calculus/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

let app: BootedApp | null = null
let host: HTMLElement | null = null

afterEach(async () => {
  app?.ctx.workbench?.unmount()
  document.querySelectorAll('.skein-screen').forEach((element) => element.remove())
  host?.remove()
  host = null
  await app?.dispose()
  app = null
})

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('v2 演示 vault', () => {
  it('nodes.json 承载 28 note / 10 relation / 37 条边与编辑器 desk', async () => {
    const fs = memoryFs({})
    for (const [key, source] of Object.entries(demoSources)) {
      const marker = '/vaults/calculus/'
      const path = key.slice(key.lastIndexOf(marker) + marker.length)
      if (!path || path.endsWith('/')) continue
      await fs.write(path, new TextEncoder().encode(source))
    }
    await fs.write('.skein/nodes.json', new TextEncoder().encode(nodesRaw))
    await fs.write('.skein/ids.json', new TextEncoder().encode(idsRaw))
    app = await boot({ host: { fs, store: memoryStore() }, bundle })
    expect(app.ctx.noteNodes.list()).toHaveLength(28)
    expect(app.ctx.relations.list()).toHaveLength(10)
    expect(app.ctx.workbench.items()).toHaveLength(38)
    const calculus = app.ctx.noteNodes.findByPath('notes/calculus.md')!
    expect((calculus.data as { links?: string[] }).links?.length).toBe(1)

    host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1440 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 900 })
    document.body.append(host)
    app.ctx.workbench.mount(host)
    await waitFor(() => host!.querySelectorAll('.skein-workbench-edge').length === 37)
    await waitFor(() => document.querySelectorAll('.v2-editor-panel').length === 1)
    expect(document.querySelectorAll('.v2-editor-tab')).toHaveLength(1)
    expect(document.querySelector('.v2-editor-tab')?.textContent).toContain('微积分')
  })
})
