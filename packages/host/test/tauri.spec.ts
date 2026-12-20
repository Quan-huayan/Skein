import { describe, expect, it, vi } from 'vitest'
import { createTauriHost, type TauriApi } from '../src/tauri.js'

describe('Tauri host adapter', () => {
  it('外部打开由 Tauri 适配层提供，功能插件不直接调用 Tauri', async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === 'open_external') return undefined
      throw new Error(`unexpected command: ${command}`)
    }) as unknown as TauriApi['invoke']
    const host = createTauriHost({
      invoke,
      listen: vi.fn(async () => () => undefined),
    })
    await host.external?.open('https://example.com/docs')
    expect(invoke).toHaveBeenCalledWith('open_external', { target: 'https://example.com/docs' })
  })
})
