/**
 * 唯一的 Markdown 管线：预览、嵌入、history diff 都走这里。
 *
 * 安全边界：`html: false`，链接走白名单，所有自定义属性先转义。
 * 行号（token.map）写进 `data-line`，给「点预览跳源码」和同步滚动用。
 */
import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'

export const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

let mermaidSeq = 0
let mermaidModule: Promise<typeof import('mermaid')> | null = null
let mermaidReady = false

async function renderMermaid(block: HTMLElement, code: string): Promise<void> {
  try {
    mermaidModule ??= import('mermaid')
    const { default: mermaid } = await mermaidModule
    if (!mermaidReady) {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'dark' })
      mermaidReady = true
    }
    const { svg } = await mermaid.render(`skein-mermaid-${mermaidSeq++}`, code)
    block.innerHTML = svg
    block.dataset.rendered = 'loaded'
  } catch {
    block.dataset.rendered = 'failed'
  }
}

const isRemote = (src: string): boolean => /^(https?:)?\/\//i.test(src) || src.startsWith('data:image/')

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i

const md = new MarkdownIt({
  html: false,
  linkify: false,
  breaks: true,
  typographer: false,
})

md.use(footnote)

// ---- 表格外层：宽表横向滚动，不撑破正文 ----
md.renderer.rules.table_open = () => '<div class="skein-md-table-wrap"><table>'
md.renderer.rules.table_close = () => '</table></div>'

// ---- 行号：点击预览回到源码 ----
const withLine = (token: { attrJoin(name: string, value: string): void; map?: [number, number] | null }): void => {
  if (token.map) token.attrJoin('data-line', String(token.map[0]))
}
for (const rule of ['heading_open', 'paragraph_open', 'blockquote_open', 'table_open', 'fence']) {
  const base = md.renderer.rules[rule]
  md.renderer.rules[rule] = (tokens, idx, options, env, self) => {
    const token = tokens[idx]
    if (token) withLine(token)
    return base ? base(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options)
  }
}

// ---- 图片：vault 相对路径先挂起，dom 挂载后由 asset store 解析成 blob URL ----
md.renderer.rules.image = (tokens, idx, _options, _env, self) => {
  const token = tokens[idx]
  if (!token) return ''
  const src = String(token.attrGet('src') ?? '')
  if (src && /^javascript:/i.test(src)) return escapeHtml(token.content)
  const alt = self.renderInlineAsText(token.children ?? [], _options, _env)
  const title = token.attrGet('title') === null ? null : String(token.attrGet('title'))
  const attrs = [
    `alt="${escapeHtml(alt)}"`,
    `loading="lazy"`,
    'class="skein-md-image"',
    title ? `title="${escapeHtml(title)}"` : '',
  ]
    .filter(Boolean)
    .join(' ')
  if (isRemote(src)) return `<img src="${escapeHtml(src)}" ${attrs} />`
  return `<img data-vault-src="${escapeHtml(src)}" ${attrs} />`
}

// ---- 任务清单：checkbox 带源码行号 ----
md.core.ruler.after('inline', 'skein-task-list', (state) => {
  const lines: Array<number | null> = []
  for (const token of state.tokens) {
    if (token.type === 'list_item_open') {
      lines.push(token.map ? token.map[0] : null)
      continue
    }
    if (token.type === 'list_item_close') {
      lines.pop()
      continue
    }
    if (token.type !== 'inline') continue
    const line = lines.at(-1)
    if (line === null || line === undefined) continue
    const match = /^\s*\[([ xX])\]\s+/.exec(token.content)
    if (!match) continue
    token.content = token.content.slice(match[0].length)
    if (!token.children) continue
    const first = token.children[0]
    if (first && first.type === 'text') first.content = first.content.replace(/^\[[ xX]\]\s+/, '')
    const box = new state.Token('task_checkbox', 'input', 0)
    box.attrSet('type', 'checkbox')
    box.attrSet('class', 'skein-md-task')
    box.attrSet('data-line', String(line))
    box.attrSet('aria-label', match[1] !== ' ' ? '标记为未完成' : '标记为完成')
    if (match[1] !== ' ') box.attrSet('checked', 'checked')
    token.children.unshift(box)
    token.attrJoin('class', 'skein-md-task-line')
  }
})
md.renderer.rules.task_checkbox = (tokens, idx) => {
  const token = tokens[idx]
  if (!token) return ''
  const attrs = token.attrs ?? []
  const rendered = attrs
    .map(([name, value]) =>
      value === '' ? ` ${name}` : ` ${name}="${escapeHtml(String(value))}"`,
    )
    .join('')
  return `<input${rendered} />`
}

// ---- callout：> [!note] 标题 ----
md.block.ruler.before('blockquote', 'skein-callout', (state, startLine, endLine, silent) => {
  const start = (state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0)
  const max = state.eMarks[startLine] ?? 0
  const firstLine = state.src.slice(start, max)
  const match = /^>\s*\[!([\w-]+)\]([+-])?\s*(.*)$/.exec(firstLine)
  if (!match) return false
  if (silent) return true
  const type = (match[1] ?? 'note').toLowerCase()
  const title = (match[3] ?? '').trim() || type.charAt(0).toUpperCase() + type.slice(1)
  const inner: string[] = []
  let next = startLine + 1
  while (next < endLine) {
    const lineStart = (state.bMarks[next] ?? 0) + (state.tShift[next] ?? 0)
    const lineEnd = state.eMarks[next] ?? 0
    const line = state.src.slice(lineStart, lineEnd)
    if (!/^\s*>/.test(line)) break
    inner.push(line.replace(/^\s*>\s?/, ''))
    next += 1
  }
  const token = state.push('callout', 'blockquote', 0)
  token.markup = '>'
  token.map = [startLine, next]
  token.content = inner.join('\n')
  token.attrSet('data-callout', type)
  token.attrSet('data-title', title)
  if (match[2]) token.attrSet('data-fold', match[2])
  state.line = next
  return true
})

md.renderer.rules.callout = (tokens, idx) => {
  const token = tokens[idx]
  if (!token) return ''
  const type = String(token.attrGet('data-callout') ?? 'note')
  const title = String(token.attrGet('data-title') ?? '')
  const fold = String(token.attrGet('data-fold') ?? '')
  const key = `${type}|${title}`
  return `<blockquote class="skein-md-callout" data-callout="${escapeHtml(type)}" data-title="${escapeHtml(
    title,
  )}" data-fold="${escapeHtml(fold)}" data-callout-key="${escapeHtml(key)}">
<div class="skein-md-callout-head" role="button" tabindex="0" aria-expanded="${fold === '-' ? 'false' : 'true'}">
<span class="skein-md-callout-title">${escapeHtml(title)}</span>
<span class="skein-md-callout-chevron" aria-hidden="true">⌄</span>
</div>
<div class="skein-md-callout-body">${md.render(token.content)}</div>
</blockquote>`
}

// ---- wikilink / embed ----
const parseTarget = (raw: string): { target: string; label: string } => {
  const [target = '', label] = raw.split('|')
  return { target: target.trim(), label: (label ?? target).trim() }
}

function wikilinkRule(state: {
  src: string
  pos: number
  push(type: string, tag: string, nesting: number): {
    content: string
    attrSet(name: string, value: string): void
    attrJoin(name: string, value: string): void
  }
}): boolean {
  const start = state.pos
  if (state.src.charCodeAt(start) !== 0x5b || state.src.charCodeAt(start + 1) !== 0x5b) return false
  const end = state.src.indexOf(']]', start + 2)
  if (end < 0) return false
  const inner = state.src.slice(start + 2, end)
  if (!inner.trim() || inner.includes('\n')) return false
  const { target, label } = parseTarget(inner)
  const token = state.push('wikilink', 'a', 0)
  token.content = label
  token.attrSet('class', 'skein-md-wikilink')
  token.attrSet('data-wikilink', target)
  token.attrSet('href', '#')
  state.pos = end + 2
  return true
}

function embedRule(state: {
  src: string
  pos: number
  push(type: string, tag: string, nesting: number): {
    content: string
    attrSet(name: string, value: string): void
    attrJoin(name: string, value: string): void
  }
}): boolean {
  const start = state.pos
  if (state.src.charCodeAt(start) !== 0x21) return false
  if (state.src.charCodeAt(start + 1) !== 0x5b || state.src.charCodeAt(start + 2) !== 0x5b) return false
  const end = state.src.indexOf(']]', start + 3)
  if (end < 0) return false
  const inner = state.src.slice(start + 3, end).trim()
  if (!inner || inner.includes('\n')) return false
  const { target } = parseTarget(inner)
  const token = state.push('embed', 'span', 0)
  token.content = target
  token.attrSet('class', 'skein-md-embed')
  token.attrSet('data-embed', target)
  state.pos = end + 2
  return true
}

md.inline.ruler.before('link', 'skein-wikilink', (state) => wikilinkRule(state as never))
md.inline.ruler.before('skein-wikilink', 'skein-embed', (state) => embedRule(state as never))

md.renderer.rules.wikilink = (tokens, idx) => {
  const token = tokens[idx]
  if (!token) return ''
  return `<a href="#" class="skein-md-wikilink" data-wikilink="${escapeHtml(
    String(token.attrGet('data-wikilink') ?? ''),
  )}">${escapeHtml(token.content)}</a>`
}

md.renderer.rules.embed = (tokens, idx) => {
  const token = tokens[idx]
  if (!token) return ''
  const target = String(token.attrGet('data-embed') ?? token.content)
  if (IMAGE_EXT.test(target)) {
    return `<img data-vault-src="${escapeHtml(target)}" alt="${escapeHtml(
      target.split('/').at(-1) ?? target,
    )}" loading="lazy" class="skein-md-image skein-md-embed-image" />`
  }
  return `<span class="skein-md-embed" data-embed="${escapeHtml(target)}">↪ ${escapeHtml(target)}</span>`
}

// ---- 数学：先放占位，hydrate 时懒加载 KaTeX ----
const mathPlaceholder = (tex: string, display: boolean): string =>
  `<span class="skein-md-math" data-tex="${escapeHtml(tex)}" data-display="${
    display ? 'true' : 'false'
  }">${escapeHtml(tex)}</span>`

md.inline.ruler.after('escape', 'skein-math-inline', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x24) return false
  if (state.src.charCodeAt(state.pos + 1) === 0x24) return false
  const end = state.src.indexOf('$', state.pos + 1)
  if (end < 0 || end === state.pos + 1) return false
  if (state.src.slice(state.pos + 1, end).includes('\n')) return false
  if (!silent) {
    const token = state.push('math_inline', 'span', 0)
    token.content = state.src.slice(state.pos + 1, end)
  }
  state.pos = end + 1
  return true
})

md.renderer.rules.math_inline = (tokens, idx) => {
  const token = tokens[idx]
  return token ? mathPlaceholder(token.content, false) : ''
}

md.block.ruler.before('fence', 'skein-math-block', (state, startLine, endLine, silent) => {
  const start = (state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0)
  const max = state.eMarks[startLine] ?? 0
  if (start + 1 >= max || state.src.slice(start, start + 2) !== '$$') return false
  // 单行 $$...$$：内容与闭合都在同一行时也要走块级公式，
  // 否则内联规则会把它拆成「$ + 行内公式 + $」。
  const firstLine = state.src.slice(start + 2, max)
  const inlineClose = firstLine.indexOf('$$')
  if (inlineClose >= 0) {
    if (firstLine.slice(inlineClose + 2).trim() !== '') return false
    const content = firstLine.slice(0, inlineClose).trim()
    if (!content) return false
    if (silent) return true
    const token = state.push('math_block', 'div', 0)
    token.content = content
    token.map = [startLine, startLine + 1]
    state.line = startLine + 1
    return true
  }
  let next = startLine
  let end = -1
  while (next < endLine) {
    next += 1
    const lineStart = (state.bMarks[next] ?? 0) + (state.tShift[next] ?? 0)
    const lineEnd = state.eMarks[next] ?? 0
    if (state.src.slice(lineStart, lineEnd).trim() === '$$') {
      end = next
      break
    }
  }
  if (end < 0) return false
  if (silent) return true
  const content = state.src
    .slice(start + 2, (state.bMarks[end] ?? 0) + (state.tShift[end] ?? 0))
    .trim()
  const token = state.push('math_block', 'div', 0)
  token.content = content
  token.map = [startLine, end + 1]
  state.line = end + 1
  return true
})

md.renderer.rules.math_block = (tokens, idx) => {
  const token = tokens[idx]
  return token
    ? `<div class="skein-md-math skein-md-math-block" data-line="${token.map?.[0] ?? 0}">${mathPlaceholder(
        token.content,
        true,
      )}</div>`
    : ''
}

// ---- 代码块：带语言标签 / 复制按钮的容器，语法高亮在 hydrate 时懒加载 ----
// 不用 markdown-it 的默认 fence，因为它只产出裸 <pre>；复制和语言标签都需要外层。
md.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx]
  if (!token) return ''
  const info = token.info.trim()
  const lang = info.split(/\s+/)[0] ?? ''
  const code = escapeHtml(token.content)
  if (lang === 'mermaid') {
    return `<div class="skein-md-mermaid" data-code="${escapeHtml(token.content)}" data-line="${
      token.map?.[0] ?? 0
    }"><pre><code>${code}</code></pre></div>`
  }
  const label = lang || 'text'
  return `<div class="skein-md-code" data-code="${escapeHtml(token.content)}" data-lang="${escapeHtml(
    lang,
  )}" data-line="${token.map?.[0] ?? 0}">
<div class="skein-md-code-head"><span class="skein-md-code-lang">${escapeHtml(label)}</span><button type="button" class="skein-md-copy" data-copy>复制</button></div>
<pre><code class="language-${escapeHtml(lang || 'text')}">${code}</code></pre></div>`
}

let highlightModule: Promise<typeof import('highlight.js/lib/common')> | null = null

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 权限被拒 / 非安全上下文时退到选区复制。
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

/**
 * 代码块交互：复制按钮即时可用；语法高亮懒加载 highlight.js，只对认识的
 * 语言着色。不认识的语言保留等宽源码，不让格式错误破坏阅读。
 */
async function hydrateCodeBlocks(root: HTMLElement): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>('.skein-md-code[data-code]')]
  if (blocks.length === 0) return
  for (const block of blocks) {
    const button = block.querySelector<HTMLButtonElement>('[data-copy]')
    if (button) {
      button.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        void copyText(block.dataset.code ?? '').then((ok) => {
          if (!button.isConnected) return
          button.textContent = ok ? '已复制' : '复制失败'
          button.dataset.copied = ok ? 'true' : 'false'
          setTimeout(() => {
            if (!button.isConnected) return
            button.textContent = '复制'
            delete button.dataset.copied
          }, 1400)
        })
      })
    }
  }
  const languages = blocks.map((block) => (block.dataset.lang ?? '').trim().toLowerCase())
  if (!languages.some(Boolean)) return
  let hljs: (typeof import('highlight.js/lib/common'))['default'] | undefined
  try {
    highlightModule ??= import('highlight.js/lib/common')
    const loaded = await highlightModule
    hljs = loaded.default
  } catch {
    return
  }
  if (!hljs) return
  for (const [index, block] of blocks.entries()) {
    const lang = languages[index] ?? ''
    if (!lang || !hljs.getLanguage(lang)) continue
    const code = block.querySelector<HTMLElement>('pre code')
    if (!code) continue
    try {
      code.innerHTML = hljs.highlight(block.dataset.code ?? '', {
        language: lang,
        ignoreIllegals: true,
      }).value
      block.dataset.highlighted = 'true'
    } catch {
      // 高亮失败保留 escape 过的源码。
    }
  }
}

/** 源文件里带 frontmatter 时跳过它。 */
function stripFrontmatter(source: string): string {
  const lines = source.split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return source
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i]?.trim() === '---') return lines.slice(i + 1).join('\n')
  }
  return source
}

export function renderMarkdown(source: string): string {
  return md.render(stripFrontmatter(source))
}

export interface MarkdownHooks {
  assetUrl?(src: string): Promise<string | null>
  openImage?(src: string): void
  toggleTask?(line: number, checked: boolean): void
  openWikilink?(target: string): void
  embed?(target: string, depth: number): Promise<string | null>
  onLine?(line: number): void
  /** callout 折叠态：key 是 `type|title`，返回 true 表示收起。 */
  calloutFolded?(key: string): boolean | undefined
  toggleCallout?(key: string, folded: boolean): void
}

/** 把 `<img data-vault-src>` 解析成 blob URL，并挂上 checkbox / 链接 / 嵌入交互。 */
export async function hydrateMarkdown(root: HTMLElement, hooks: MarkdownHooks, depth = 0): Promise<void> {
  const images = [...root.querySelectorAll<HTMLImageElement>('img[data-vault-src]')]
  await Promise.all(
    images.map(async (img) => {
      const src = img.dataset.vaultSrc ?? ''
      if (!src || !hooks.assetUrl) return
      const url = await hooks.assetUrl(src).catch(() => null)
      if (url) {
        img.src = url
        img.dataset.loaded = 'true'
      } else {
        img.classList.add('skein-md-image-missing')
        img.alt = `找不到：${src}`
      }
    }),
  )

  for (const box of root.querySelectorAll<HTMLInputElement>('input.skein-md-task')) {
    box.addEventListener('change', () => {
      const line = Number(box.dataset.line)
      if (Number.isFinite(line)) hooks.toggleTask?.(line, box.checked)
    })
  }

  for (const callout of root.querySelectorAll<HTMLElement>('.skein-md-callout')) {
    const head = callout.querySelector<HTMLElement>('.skein-md-callout-head')
    const body = callout.querySelector<HTMLElement>('.skein-md-callout-body')
    if (!head || !body) continue
    const rawKey = callout.dataset.calloutKey ?? ''
    const scope = callout.closest<HTMLElement>('[data-callout-scope]')?.dataset.calloutScope
    const key = scope && rawKey ? `${scope}|${rawKey}` : rawKey
    let folded = hooks.calloutFolded?.(key) ?? callout.dataset.fold === '-'
    const apply = (next: boolean): void => {
      folded = next
      callout.dataset.folded = next ? 'true' : 'false'
      head.setAttribute('aria-expanded', String(!next))
      body.hidden = next
    }
    apply(folded)
    const toggle = (): void => {
      apply(!folded)
      if (key) hooks.toggleCallout?.(key, folded)
    }
    head.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      toggle()
    })
    head.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      event.stopPropagation()
      toggle()
    })
  }

  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[data-wikilink]')) {
    link.addEventListener('click', (event) => {
      event.preventDefault()
      const target = link.dataset.wikilink ?? ''
      if (target) hooks.openWikilink?.(target)
    })
  }

  for (const image of root.querySelectorAll<HTMLImageElement>('img.skein-md-image')) {
    if (!hooks.openImage) continue
    image.addEventListener('click', () => {
      const src = image.dataset.vaultSrc ?? image.getAttribute('src') ?? ''
      if (src) hooks.openImage?.(src)
    })
  }

  const embeds = [...root.querySelectorAll<HTMLElement>('[data-embed]')]
  await Promise.all(
    embeds.map(async (el) => {
      const target = el.dataset.embed ?? ''
      if (!target || !hooks.embed) return
      const html = await hooks.embed(target, depth + 1).catch(() => null)
      if (html === null) return
      el.innerHTML = html
      await hydrateMarkdown(el, hooks, depth + 1)
    }),
  )

  await hydrateCodeBlocks(root)

  const math = [...root.querySelectorAll<HTMLElement>('.skein-md-math[data-tex]')]
  if (math.length > 0) {
    try {
      const { default: katex } = await import('katex')
      for (const el of math) {
        const tex = el.dataset.tex ?? ''
        const display = el.dataset.display === 'true'
        try {
          el.innerHTML = katex.renderToString(tex, { displayMode: display, throwOnError: false, output: 'html' })
          el.dataset.rendered = 'true'
        } catch {
          el.classList.add('skein-md-math-error')
        }
      }
    } catch {
      // 没有 KaTeX 就保留源码文本；不阻断其它元素的 hydration。
    }
  }

  for (const block of root.querySelectorAll<HTMLElement>('.skein-md-mermaid[data-code]')) {
    if (block.dataset.rendered) continue
    const code = block.dataset.code ?? ''
    if (!code.trim()) continue
    const schedule = (): void => {
      if (block.dataset.rendered === 'loaded' || block.dataset.rendered === 'failed') return
      block.dataset.rendered = 'pending'
      void renderMermaid(block, code)
    }
    // Mermaid 是最大的异步依赖；真正滚到附近才下载，长文里没看它就不付这 600KB。
    if (typeof IntersectionObserver === 'undefined') {
      schedule()
      continue
    }
    block.dataset.rendered = 'queued'
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        delete block.dataset.rendered
        schedule()
      },
      { rootMargin: '320px' },
    )
    observer.observe(block)
  }

  if (hooks.onLine) {
    root.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null
      if (!target || target.closest('a, input, img, button')) return
      const line = target.closest<HTMLElement>('[data-line]')?.dataset.line
      if (line) hooks.onLine?.(Number(line))
    })
  }
}
