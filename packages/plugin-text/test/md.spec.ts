import { describe, expect, it } from 'vitest'
import { newNoteSource, parseNote, titleFromPath } from '../src/domain/md.js'
import { emptyIdMap, encodeIdMap, parseIdMap, pathIndex, withPath } from '../src/domain/ids.js'

describe('md codec', () => {
  it('取第一个 H1 作标题，跳过 frontmatter 与代码块', () => {
    const source = ['---', 'id: ignored', '---', '', '# 我的标题', '', '```', '# not a title', '```', '', '正文一段。'].join('\n')
    const parsed = parseNote(source, 'fallback')
    expect(parsed.title).toBe('我的标题')
    expect(parsed.excerpt).toBe('正文一段。')
  })

  it('没有 H1 时用文件名，并清理行内标记', () => {
    const parsed = parseNote('**加粗**与 `代码` 的一段。', titleFromPath('notes/hello world.md'))
    expect(parsed.title).toBe('hello world')
    expect(parsed.excerpt).toBe('加粗与 代码 的一段。')
  })

  it('解析 wikilink / embed / alias，不写回 md', () => {
    const source = '# A\n\n[[B]] [[C|别名]] ![[D#小节]] [[E#heading]]'
    const parsed = parseNote(source, 'A')
    expect(parsed.links.map((link) => link.target)).toEqual(['B', 'C', 'D', 'E'])
    expect(parsed.links[1]?.alias).toBe('别名')
    expect(parsed.links[2]?.embed).toBe(true)
    expect(parsed.links[3]?.embed).toBe(false)
  })

  it('新笔记有可读的 H1', () => {
    expect(parseNote(newNoteSource(), 'x').title).toBe('未命名')
  })
})

describe('ids.json', () => {
  it('编码稳定、可解析、path index 有序', () => {
    let map = emptyIdMap()
    map = withPath(map, 'b', 'notes/b.md')
    map = withPath(map, 'a', 'notes/a.md')
    const source = encodeIdMap(map)
    expect(source.indexOf('"a"')).toBeLessThan(source.indexOf('"b"'))
    const parsed = parseIdMap(source)
    expect(parsed).toEqual(map)
    expect([...pathIndex(map).entries()]).toEqual([
      ['notes/a.md', 'a'],
      ['notes/b.md', 'b'],
    ])
  })

  it('坏 JSON 返回 null，不丢原文件由调用方决定', () => {
    expect(parseIdMap('{oops')).toBeNull()
    expect(parseIdMap('{"notes":[]}')?.notes).toEqual({})
  })
})
