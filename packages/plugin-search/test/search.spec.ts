import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { boot, type BootedApp } from '@skein/host'
import { memoryFs, memoryStore } from '@skein/host/dev'
import type { SkeinBundle } from '@skein/protocol'
import protocols from '@skein/plugin-protocols'
import storage from '@skein/plugin-storage-fs'
import meta from '@skein/plugin-meta-sqlite'
import commands from '@skein/plugin-commands'
import markdownView from '@skein/plugin-markdown-view'
import note from '@skein/plugin-note'
import screen from '../../plugin-screen/src/index.js'
import search from '../src/index.js'

let app: BootedApp

const bundle: SkeinBundle = {
  name: 'search-test',
  entries: [
    { plugin: storage, isolate: 'fs', required: true },
    { plugin: meta, isolate: 'store', required: true },
    { plugin: protocols, required: true },
    { plugin: commands, required: true },
    { plugin: markdownView, required: true },
    { plugin: note, required: true },
    { plugin: screen, required: true },
    { plugin: search, required: true },
  ],
}

beforeAll(async () => {
  app = await boot({
    host: {
      fs: memoryFs({
        'notes/a.md': '# 导数\n\n导数是变化率。\n',
        'notes/b.md': '# 积分\n\n积分是累积。\n',
      }),
      store: memoryStore(),
    },
    bundle,
  })
  await waitFor(async () => (await app.ctx.index.query({ kind: 'note', limit: 10 })).length === 2)
})

afterAll(async () => {
  await app.ctx.nodes.flush()
  await app.dispose()
})

afterEach(() => {
  app.ctx.noteSearch.close()
  document.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
})

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 1500): Promise<void> {
  const started = Date.now()
  while (!(await check())) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('搜索', () => {
  it('查路径、标题和正文；空查询返回笔记', async () => {
    expect((await app.ctx.noteSearch.query('变化率')).map((result) => result.path)).toEqual(['notes/a.md'])
    expect((await app.ctx.noteSearch.query('notes/b.md')).map((result) => result.path)).toEqual(['notes/b.md'])
    expect((await app.ctx.noteSearch.query('')).length).toBe(2)
    expect((await app.ctx.noteSearch.query('变化率'))[0]?.excerpt).toContain('变化率')
  })

  it('搜索面板列出结果，点击结果打开可编辑笔记', async () => {
    app.ctx.noteSearch.open()
    expect(app.ctx.screen.overlays).toBe(1)
    const input = document.querySelector<HTMLInputElement>('.skein-search-input')
    expect(input).not.toBeNull()
    input!.value = '累积'
    input!.dispatchEvent(new Event('input', { bubbles: true }))
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 1)
    const result = document.querySelector<HTMLButtonElement>('.skein-search-result')
    expect(result?.textContent).toContain('积分')
    result!.click()
    await waitFor(() => document.querySelector('.skein-markdown-view-dialog') !== null)
    expect(app.ctx.screen.overlays).toBe(1)
    const dialog = document.querySelector('.skein-markdown-view-dialog')
    expect(dialog?.textContent).toContain('积分是累积')
    expect(dialog?.querySelector('.skein-markdown-view-edit')).not.toBeNull()
    dialog?.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
  })

  it('搜索面板：分组、匹配高亮、清空、键盘上下与 Enter', async () => {
    app.ctx.noteSearch.open()
    expect(app.ctx.screen.overlays).toBe(1)
    const input = document.querySelector<HTMLInputElement>('.skein-search-input')!
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 2)
    expect(document.querySelector('.skein-search-section')?.textContent).toBe('全部笔记')
    input.value = '变化率'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 1)
    expect(document.querySelector('.skein-search-section')?.textContent).toBe('匹配结果')
    expect(document.querySelectorAll('.skein-search-result mark').length).toBeGreaterThan(0)
    const clear = document.querySelector<HTMLButtonElement>('.skein-search-clear')!
    expect(clear.hidden).toBe(false)
    clear.click()
    await waitFor(() => document.querySelectorAll('.skein-search-result').length === 2)
    expect(document.querySelector('.skein-search-section')?.textContent).toBe('全部笔记')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.querySelector<HTMLElement>('.skein-search-result.is-active')?.dataset.index).toBe('1')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(document.querySelector<HTMLElement>('.skein-search-result.is-active')?.dataset.index).toBe('0')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await waitFor(() => document.querySelector('.skein-markdown-view-dialog') !== null)
    expect(document.querySelector('.skein-search-backdrop')).toBeNull()
    expect(app.ctx.screen.overlays).toBe(1)
    document.querySelector<HTMLButtonElement>('.skein-markdown-view-close')?.click()
  })

  it('Ctrl/Cmd+K 打开搜索', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))
    expect(document.querySelector('.skein-search-backdrop')).not.toBeNull()
    expect(app.ctx.screen.overlays).toBe(1)
    app.ctx.noteSearch.close()
    expect(app.ctx.screen.overlays).toBe(0)
  })
})
