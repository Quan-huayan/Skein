import { describe, expect, it } from 'vitest'
import { hydrateMarkdown, renderMarkdown } from '../src/domain/markdown.js'

describe('markdown 预览渲染', () => {
  it('标题、段落、列表、代码块、引用', () => {
    const html = renderMarkdown('# A\n\npara **b**\n\n- x\n- y\n\n```js\nconst a = 1\n```\n\n> quote\n')
    expect(html).toContain('<h1 data-line="0">A</h1>')
    expect(html).toContain('para <strong>b</strong>')
    expect(html).toContain('<ul>')
    expect(html).toContain('const a = 1')
    expect(html).toContain('quote')
  })

  it('转义 HTML，不执行笔记里的标签', () => {
    const html = renderMarkdown('<img src=x onerror=alert(1)>\n\n**<b>bold</b>**')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;img')
  })

  it('链接只放行安全协议', () => {
    expect(renderMarkdown('[ok](https://example.com)')).toContain('<a href="https://example.com"')
    expect(renderMarkdown('[bad](javascript:alert(1))')).not.toContain('<a ')
  })

  it('wikilink 保留别名', () => {
    expect(renderMarkdown('[[Note|Alias]]')).toContain('class="skein-md-wikilink"')
    expect(renderMarkdown('[[Note|Alias]]')).toContain('>Alias</a>')
    expect(renderMarkdown('[[Note]]')).toContain('>Note</a>')
  })

  it('忽略 frontmatter', () => {
    const html = renderMarkdown('---\ntags: [a]\n---\n\n# 标题\n')
    expect(html).not.toContain('tags')
    expect(html).toContain('data-line="1"')
    expect(html).toContain('>标题</h1>')
  })

  it('代码块带语言、复制按钮；hydrate 后由 highlight.js 着色', async () => {
    const html = renderMarkdown('```ts\nconst answer: number = 42\n```\n')
    expect(html).toContain('class="skein-md-code"')
    expect(html).toContain('class="skein-md-code-lang">ts</span>')
    expect(html).toContain('data-copy')
    expect(html).toContain('class="language-ts"')
    const root = document.createElement('div')
    root.innerHTML = html
    await hydrateMarkdown(root, {})
    expect(root.querySelector('.skein-md-code')?.getAttribute('data-highlighted')).toBe('true')
    expect(root.querySelector('.skein-md-code code .hljs-keyword')).not.toBeNull()
  })

  it('公式：多行 $$ 块与单行 $$...$$ 都输出 display 占位', () => {
    const multiline = renderMarkdown('$$\na^2+b^2=c^2\n$$')
    expect(multiline).toContain('class="skein-md-math skein-md-math-block"')
    expect(multiline).toContain('data-display="true"')
    const single = renderMarkdown('$$F=ma$$')
    expect(single).toContain('class="skein-md-math skein-md-math-block"')
    expect(single).toContain('data-display="true"')
    expect(single).toContain('data-tex="F=ma"')
  })
})
