import { describe, expect, it } from 'vitest'
import { parseBlocks, resolveBlockLocator, shortHash } from '../src/domain/blocks.js'

const SOURCE = [
  '---',
  'tags: [demo]',
  '---',
  '# A',
  '',
  '第一段。',
  '',
  '## B',
  '',
  '- one',
  '- two',
  '',
  '```ts',
  'const x = 1',
  '```',
  '',
  '# C',
  '',
  '最后一段。',
].join('\n')

describe('block 解析与定位', () => {
  it('heading 路径、序号与短哈希', () => {
    const blocks = parseBlocks(SOURCE)
    expect(blocks).toHaveLength(4)
    expect(blocks[0]?.locator).toMatchObject({ heading: 'A', index: 0 })
    expect(blocks[1]?.locator).toMatchObject({ heading: 'A / B', index: 0 })
    expect(blocks[2]?.locator).toMatchObject({ heading: 'A / B', index: 1 })
    expect(blocks[2]?.text).toContain('const x = 1')
    expect(blocks[3]?.locator).toMatchObject({ heading: 'C', index: 0 })
    expect(blocks[0]?.locator.hash).toHaveLength(8)
  })

  it('精确命中；前置插入后按 hash 跟随', () => {
    const block = parseBlocks(SOURCE)[3]!
    expect(resolveBlockLocator(SOURCE, block.locator)?.text).toBe('最后一段。')
    const edited = '# C\n\n新插入一段。\n\n最后一段。\n'
    const resolved = resolveBlockLocator(edited, block.locator)
    expect(resolved?.text).toBe('最后一段。')
    expect(resolved?.locator.index).toBe(1)
  })

  it('内容被编辑后定位失败', () => {
    const block = parseBlocks(SOURCE)[0]!
    const edited = '# A\n\n第一段改了。\n'
    expect(resolveBlockLocator(edited, block.locator)).toBeNull()
  })

  it('^id 附着到上一块，且优先按 id 跟随', () => {
    const source = '# A\n\n第一段。\n\n^intro\n\n第二段。\n'
    const blocks = parseBlocks(source)
    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.id).toBe('intro')
    expect(blocks[0]?.locator.id).toBe('intro')
    expect(blocks[0]?.text).toBe('第一段。')
    expect(blocks[1]?.text).toBe('第二段。')
    // 序号故意给错，id 仍然命中。
    const moved = resolveBlockLocator(source, { ...blocks[0]!.locator, index: 99 })
    expect(moved?.text).toBe('第一段。')
  })

  it('中文 ^id 也识别', () => {
    const blocks = parseBlocks('# A\n\n中文块。\n\n^核心\n')
    expect(blocks[0]?.id).toBe('核心')
    expect(blocks[0]?.text).toBe('中文块。')
  })

  it('行尾 ^id 也不进正文', () => {
    const blocks = parseBlocks('# A\n\n第一段。 ^badge\n')
    expect(blocks[0]?.id).toBe('badge')
    expect(blocks[0]?.text).toBe('第一段。')
  })

  it('短哈希稳定且区分内容', () => {
    expect(shortHash('abc')).toBe(shortHash('abc'))
    expect(shortHash('abc')).not.toBe(shortHash('abd'))
    expect(shortHash('')).toHaveLength(8)
  })
})
