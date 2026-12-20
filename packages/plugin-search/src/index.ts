import type { Context } from 'cordis'
import type { Commands, Screen, ScreenOverlay } from '@skein/protocol'
import type { Index, IndexHit } from '@skein/core-capability-contract'

const STYLE_ID = 'skein-search-style'
const SEARCH_LIMIT = 20
const DEBOUNCE_MS = 70

const SEARCH_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>'
const FILE_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/></svg>'

function appendHighlighted(parent: HTMLElement, text: string, needle: string): void {
  if (!needle) {
    parent.textContent = text
    return
  }
  const lower = text.toLowerCase()
  let cursor = 0
  while (cursor < text.length) {
    const index = lower.indexOf(needle, cursor)
    if (index < 0) break
    if (index > cursor) parent.append(text.slice(cursor, index))
    const mark = document.createElement('mark')
    mark.textContent = text.slice(index, index + needle.length)
    parent.append(mark)
    cursor = index + needle.length
  }
  if (cursor < text.length) parent.append(text.slice(cursor))
}

const CSS = `
.skein-search-backdrop { position: fixed; inset: 0; z-index: 1400; display: flex; align-items: flex-start;
  justify-content: center; padding: clamp(56px, 12vh, 120px) 16px 16px;
  background: var(--skein-bg-veil); backdrop-filter: blur(8px) saturate(115%);
  -webkit-backdrop-filter: blur(8px) saturate(115%); }
.skein-search { display: flex; flex-direction: column; width: min(700px, 100%);
  max-height: min(660px, 74vh); overflow: hidden; background: var(--skein-bg-secondary);
  color: var(--skein-text); border: 1px solid var(--skein-border-strong);
  border-radius: 16px; box-shadow: 0 28px 90px rgba(0, 0, 0, .32), 0 2px 8px rgba(0, 0, 0, .12);
  font: var(--skein-ui-size)/1.5 var(--skein-font-ui);
  animation: skein-search-in .14s cubic-bezier(.2, .8, .2, 1); }
@keyframes skein-search-in { from { opacity: 0; transform: translateY(-8px) scale(.985); } }
.skein-search-head { display: flex; align-items: center; gap: 12px; flex: none;
  min-height: 60px; padding: 0 14px 0 18px; border-bottom: 1px solid var(--skein-border); }
.skein-search-icon { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; color: var(--skein-text-muted); }
.skein-search-icon svg, .skein-search-result-icon svg { width: 19px; height: 19px; display: block;
  fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.skein-search-input { flex: 1; min-width: 0; height: 58px; color: var(--skein-text); background: none;
  border: 0; outline: none; font: 16px/1.4 var(--skein-font-ui); font-weight: 450;
  letter-spacing: -.01em; }
.skein-search-input::placeholder { color: var(--skein-text-faint); font-weight: 400; }
.skein-search-input::-webkit-search-cancel-button { display: none; }
.skein-search-clear { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; padding: 0; color: var(--skein-text-muted); background: var(--skein-bg-alt);
  border: 1px solid transparent; border-radius: 999px; font: 12px/1 var(--skein-font-ui);
  cursor: pointer; transition: color .12s ease, background .12s ease; }
.skein-search-clear[hidden] { display: none; }
.skein-search-clear:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-search-kbd { flex: none; color: var(--skein-text-faint); background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: 6px; padding: 3px 7px;
  font: 10px/1.35 var(--skein-font-mono); }
.skein-search-list { flex: 1; min-height: 0; overflow: auto; padding: 8px; overscroll-behavior: contain; }
.skein-search-section { padding: 5px 12px 7px; color: var(--skein-text-faint);
  font-size: 10.5px; font-weight: 600; letter-spacing: .06em; }
.skein-search-result { display: grid; grid-template-columns: 30px minmax(0, 1fr) 18px; align-items: center;
  gap: 10px; width: 100%; text-align: left; padding: 10px 12px; border: 1px solid transparent;
  border-radius: 10px; background: none; color: inherit; cursor: pointer; font: inherit; }
.skein-search-result:hover { background: var(--skein-bg-hover); }
.skein-search-result.is-active { background: var(--skein-bg-elevated);
  border-color: var(--skein-border); box-shadow: inset 2px 0 0 var(--skein-accent); }
.skein-search-result-icon { display: inline-flex; align-items: center; justify-content: center;
  width: 30px; height: 30px; color: var(--skein-text-faint); }
.skein-search-result.is-active .skein-search-result-icon { color: var(--skein-accent); }
.skein-search-result-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.skein-search-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--skein-text); font-size: 14px; font-weight: 600; line-height: 1.35; }
.skein-search-sub { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.skein-search-path { flex: none; max-width: 48%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--skein-text-faint); font: 11px/1.45 var(--skein-font-mono); }
.skein-search-snippet { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--skein-text-muted); font-size: 12px; }
.skein-search-enter { color: var(--skein-accent); font: 13px/1 var(--skein-font-mono);
  text-align: center; opacity: 0; }
.skein-search-result.is-active .skein-search-enter { opacity: .9; }
.skein-search mark { color: var(--skein-accent); background: var(--skein-accent-soft);
  border-radius: 3px; padding: 0 2px; }
.skein-search-empty { display: flex; flex-direction: column; align-items: center; gap: 4px;
  padding: 42px 18px 48px; text-align: center; color: var(--skein-text-faint);
  font-size: 12.5px; }
.skein-search-empty::before { content: '⌕'; margin-bottom: 4px;
  color: var(--skein-text-faint); font-size: 26px; opacity: .5; }
.skein-search-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px;
  flex: none; padding: 8px 16px; border-top: 1px solid var(--skein-border);
  color: var(--skein-text-faint); font-size: 10.5px; }
.skein-search-status { font-variant-numeric: tabular-nums; }
.skein-search-status[data-error="true"] { color: var(--skein-danger); }
.skein-search-hint { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.skein-search-hint kbd { color: var(--skein-text-muted); background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: 4px; padding: 1px 5px;
  font: 10px/1.3 var(--skein-font-mono); }
.skein-search-hint i { color: var(--skein-text-faint); font-style: normal; margin: 0 2px; }
@media (max-width: 640px) {
  .skein-search-backdrop { padding: 8vh 10px 10px; }
  .skein-search { max-height: 80vh; border-radius: 14px; }
  .skein-search-head { min-height: 56px; padding: 0 12px 0 14px; }
  .skein-search-input { height: 54px; font-size: 16px; }
  .skein-search-hint { display: none; }
  .skein-search-path { max-width: 58%; }
}
@media (prefers-reduced-motion: reduce) {
  .skein-search { animation: none; }
}
`;

let styleInjected = false

function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

interface SearchResult {
  hit: IndexHit
  title: string
  path: string
  snippet: string
  score: number
}

const plainSnippet = (body: string): string =>
  body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/!\[\[([^\]]+)\]\]/g, '[$1]')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '[$1]')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*[-+*]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const toResult = (hit: IndexHit, needle: string): SearchResult => {
  const firstBreak = hit.text.indexOf('\n')
  const fallback = (firstBreak >= 0 ? hit.text.slice(0, firstBreak) : hit.text).trim()
  const title = hit.title?.trim() || fallback
  const body = plainSnippet(firstBreak >= 0 ? hit.text.slice(firstBreak + 1) : '')
  const path = typeof hit.meta?.path === 'string' ? hit.meta.path : ''
  const lowerTitle = title.toLowerCase()
  const lowerPath = path.toLowerCase()
  let score = 4
  if (!needle) score = 0
  else if (lowerTitle.startsWith(needle)) score = 0
  else if (lowerTitle.includes(needle)) score = 1
  else if (lowerPath.includes(needle)) score = 2
  else score = 3
  return { hit, title, path, snippet: body.slice(0, 120), score }
}

class SearchPalette {
  private overlay: ScreenOverlay | null = null
  private backdrop: HTMLElement | null = null
  private panel: HTMLElement | null = null
  private input: HTMLInputElement | null = null
  private list: HTMLElement | null = null
  private status: HTMLElement | null = null
  private clearButton: HTMLButtonElement | null = null
  private results: SearchResult[] = []
  private active = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private token = 0
  private error = ''

  constructor(
    private readonly index: Index,
    private readonly commands: Commands,
    private readonly screen: Screen,
  ) {
    window.addEventListener('keydown', this.onGlobalKey, true)
  }

  private readonly onGlobalKey = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
    if (event.altKey || event.shiftKey) return
    event.preventDefault()
    this.open()
  }

  open(): void {
    if (this.panel) {
      this.input?.focus()
      this.input?.select()
      return
    }
    this.error = ''
    const overlay = this.screen.overlay({
      label: '搜索笔记',
      className: 'skein-search-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay === overlay) this.overlay = null
        this.backdrop = null
        this.reset()
      },
    })
    this.overlay = overlay
    this.backdrop = overlay.element
    overlay.element.dataset.searchBackdrop = ''
    overlay.element.dataset.overlay = 'search'

    const panel = document.createElement('section')
    panel.className = 'skein-search'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-modal', 'true')
    panel.setAttribute('aria-label', '搜索笔记')
    panel.tabIndex = -1

    const head = document.createElement('header')
    head.className = 'skein-search-head'
    const icon = document.createElement('span')
    icon.className = 'skein-search-icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.innerHTML = SEARCH_ICON
    const input = document.createElement('input')
    input.className = 'skein-search-input'
    input.type = 'search'
    input.placeholder = '搜索笔记标题或正文…'
    input.autocomplete = 'off'
    input.spellcheck = false
    input.setAttribute('aria-label', '搜索笔记')
    input.setAttribute('aria-controls', 'skein-search-results')
    input.setAttribute('aria-autocomplete', 'list')
    const clear = document.createElement('button')
    clear.type = 'button'
    clear.className = 'skein-search-clear'
    clear.textContent = '✕'
    clear.title = '清空搜索'
    clear.setAttribute('aria-label', '清空搜索')
    clear.hidden = true
    clear.addEventListener('click', () => {
      input.value = ''
      clear.hidden = true
      input.focus()
      this.schedule('')
    })
    const kbd = document.createElement('span')
    kbd.className = 'skein-search-kbd'
    kbd.textContent = 'esc'
    head.append(icon, input, clear, kbd)

    const list = document.createElement('div')
    list.className = 'skein-search-list'
    list.id = 'skein-search-results'
    list.setAttribute('role', 'listbox')
    list.setAttribute('aria-label', '搜索结果')

    const foot = document.createElement('footer')
    foot.className = 'skein-search-foot'
    const status = document.createElement('span')
    status.className = 'skein-search-status'
    const hint = document.createElement('span')
    hint.className = 'skein-search-hint'
    const chip = (text: string): HTMLElement => {
      const element = document.createElement('kbd')
      element.textContent = text
      return element
    }
    const word = (text: string): HTMLElement => {
      const element = document.createElement('i')
      element.textContent = text
      return element
    }
    hint.append(
      chip('↑'),
      chip('↓'),
      word('选择'),
      chip('↵'),
      word('打开'),
      chip('esc'),
      word('关闭'),
    )
    foot.append(status, hint)

    panel.append(head, list, foot)
    overlay.element.append(panel)
    this.panel = panel
    this.input = input
    this.list = list
    this.status = status
    this.clearButton = clear

    input.addEventListener('input', () => {
      if (this.clearButton) this.clearButton.hidden = input.value.length === 0
      this.schedule(input.value)
    })
    input.addEventListener('keydown', (event) => this.onInputKey(event))
    input.focus()
    void this.search('')
  }

  close(): void {
    const overlay = this.overlay
    this.overlay = null
    overlay?.close()
    this.backdrop = null
    this.reset()
  }

  private reset(): void {
    this.token += 1
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.panel = null
    this.input = null
    this.list = null
    this.status = null
    this.clearButton = null
    this.results = []
    this.active = 0
    this.error = ''
  }

  dispose(): void {
    this.close()
    window.removeEventListener('keydown', this.onGlobalKey, true)
  }

  private schedule(raw: string): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.search(raw)
    }, DEBOUNCE_MS)
  }

  private async search(raw: string): Promise<void> {
    const token = ++this.token
    const query = raw.trim()
    try {
      const hits = await this.index.query(
        query ? { text: query, kind: 'note', limit: 200 } : { kind: 'note', limit: 200 },
      )
      if (token !== this.token || !this.list) return
      const needle = query.toLowerCase()
      this.results = hits
        .map((hit) => toResult(hit, needle))
        .sort((a, b) => a.score - b.score || a.title.localeCompare(b.title, 'zh'))
        .slice(0, SEARCH_LIMIT)
      this.active = 0
      this.error = ''
      this.render()
    } catch (error) {
      if (token !== this.token) return
      this.error = error instanceof Error ? error.message : '搜索失败'
      this.results = []
      this.render()
    }
  }

  private render(): void {
    const list = this.list
    if (!list) return
    const needle = (this.input?.value ?? '').trim().toLowerCase()
    list.replaceChildren()
    if (this.results.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-search-empty'
      empty.setAttribute('role', 'presentation')
      empty.textContent = this.error || (this.input?.value.trim() ? '没有匹配的笔记。' : '还没有索引到笔记。')
      list.append(empty)
    } else {
      const section = document.createElement('div')
      section.className = 'skein-search-section'
      section.setAttribute('aria-hidden', 'true')
      section.textContent = this.input?.value.trim() ? '匹配结果' : '全部笔记'
      list.append(section)
      this.results.forEach((result, index) => list.append(this.option(result, index, needle)))
    }
    if (this.status) {
      this.status.textContent =
        this.error ||
        (this.results.length > 0
          ? `${this.results.length} 条结果`
          : '')
      this.status.dataset.error = this.error ? 'true' : 'false'
    }
    const active = list.querySelector<HTMLElement>('.skein-search-result.is-active')
    if (active) {
      this.input?.setAttribute('aria-activedescendant', active.id)
      active.scrollIntoView?.({ block: 'nearest' })
    } else {
      this.input?.removeAttribute('aria-activedescendant')
    }
  }

  private option(result: SearchResult, index: number, needle: string): HTMLElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.id = `skein-search-option-${index}`
    button.className = `skein-search-result${index === this.active ? ' is-active' : ''}`
    button.dataset.index = String(index)
    button.setAttribute('role', 'option')
    button.setAttribute('aria-selected', String(index === this.active))
    button.addEventListener('pointerdown', (event) => event.preventDefault())
    button.addEventListener('pointerenter', () => {
      if (this.active === index) return
      this.active = index
      for (const candidate of this.list?.querySelectorAll<HTMLElement>('.skein-search-result') ?? []) {
        const selected = candidate === button
        candidate.classList.toggle('is-active', selected)
        candidate.setAttribute('aria-selected', String(selected))
      }
      this.input?.setAttribute('aria-activedescendant', button.id)
    })
    button.addEventListener('click', () => {
      void this.choose(index)
    })

    const icon = document.createElement('span')
    icon.className = 'skein-search-result-icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.innerHTML = FILE_ICON
    const main = document.createElement('span')
    main.className = 'skein-search-result-main'
    const title = document.createElement('span')
    title.className = 'skein-search-title'
    appendHighlighted(title, result.title || '未命名笔记', needle)
    const sub = document.createElement('span')
    sub.className = 'skein-search-sub'
    const path = document.createElement('span')
    path.className = 'skein-search-path'
    appendHighlighted(path, result.path, needle)
    sub.append(path)
    // 空查询只展示标题与路径，避免把每一行都塞满摘要；有查询时摘要用来定位命中。
    if (needle && result.snippet) {
      const snippet = document.createElement('span')
      snippet.className = 'skein-search-snippet'
      appendHighlighted(snippet, result.snippet, needle)
      sub.append(snippet)
    }
    const enter = document.createElement('span')
    enter.className = 'skein-search-enter'
    enter.setAttribute('aria-hidden', 'true')
    enter.textContent = '↵'
    main.append(title, sub)
    button.append(icon, main, enter)
    return button
  }

  private onInputKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      this.move(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      this.move(-1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void this.choose(this.active)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      this.close()
    }
  }

  private move(delta: number): void {
    if (this.results.length === 0) return
    this.active = (this.active + delta + this.results.length) % this.results.length
    this.render()
  }

  private async choose(index: number): Promise<void> {
    const result = this.results[index]
    if (!result) return
    // 先收面板再打开：打开 editor 可能创建 desk / 起 CM，不应该让搜索层继续压着。
    this.close()
    try {
      await this.commands.run({ plugin: 'text', name: 'open', args: { id: result.hit.key } })
    } catch (error) {
      console.error('打开笔记失败', error)
    }
  }
}

export const name = 'search'
export const inject = ['index', 'commands', 'screen']

export function apply(ctx: Context): void {
  injectStyle()
  const palette = new SearchPalette(ctx.index, ctx.commands, ctx.screen)
  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'search', name: 'open' },
      () => palette.open(),
      {
        label: '搜索',
        icon: '⌕',
        placement: 'topbar',
        order: 15,
        description: '搜索笔记（Ctrl/Cmd+K）',
      },
    ),
  )
  ctx.effect(() => ctx.commands.register({ plugin: 'search', name: 'close' }, () => palette.close()))
  ctx.effect(() => () => palette.dispose())
}

export default { name, inject, apply }
