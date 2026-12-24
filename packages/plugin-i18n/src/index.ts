import { Service, type Context } from 'cordis'
import type { I18n, Locale, LocaleOption, SettingSection } from '@skein/protocol'
import { MESSAGES_EN } from './messages.js'

const LOCALE_KEY = 'i18n.locale'
type LocaleMode = Locale | 'system'

const FORM_LABELS: Record<string, string> = {
  卡片: 'Card',
  紧凑: 'Compact',
  概念节点: 'Concept node',
  便签: 'Sticky',
  文件夹: 'Folder',
  预览: 'Preview',
  封面: 'Cover',
}

const DYNAMIC: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
  [
    /^(.+?) · 核心插件，不可关闭$/,
    (match) => `${translate(match[1] ?? '')} · Core plugin, cannot be disabled`,
  ],
  [/^(\d+)\s*条结果$/, (match) => `${match[1]} results`],
  [/^已删除\s+(.+)$/, (match) => `Deleted ${match[1]}`],
  [/^删除笔记：(.+)$/, (match) => `Delete note: ${match[1]}`],
  [
    /^切换形态：(.+?)\s*→\s*(.+)$/,
    (match) =>
      `Switch form: ${FORM_LABELS[match[1] ?? ''] ?? match[1]} → ${FORM_LABELS[match[2] ?? ''] ?? match[2]}`,
  ],
  [/^已整理 (\d+) 个节点$/, (match) => `Arranged ${match[1]} nodes`],
  [/^(\d+) 个节点$/, (match) => `${match[1]} nodes`],
  [
    /^已整理 (\d+) 个节点；切回画布查看$/,
    (match) => `Arranged ${match[1]} nodes; switch back to the canvas to view`,
  ],
  [
    /^切换笔记形态：(.+)$/,
    (match) => `Switch note form: ${FORM_LABELS[match[1] ?? ''] ?? match[1]}`,
  ],
  [
    /^切换关系形态：(.+)$/,
    (match) => `Switch connector form: ${FORM_LABELS[match[1] ?? ''] ?? match[1]}`,
  ],
  [
    /^编辑连接短语 · (.+)$/,
    (match) => `Edit connector · ${FORM_LABELS[match[1] ?? ''] ?? match[1]}`,
  ],
  [/^画布 · (\d+)$/, (match) => `Canvas · ${match[1]}`],
  [/^收纳槽 · (\d+)$/, (match) => `Tray · ${match[1]}`],
  [/^待办 (\d+) · 今天 (\d+)$/, (match) => `Todos ${match[1]} · Today ${match[2]}`],
  [/^待办 (\d+)$/, (match) => `Todos ${match[1]}`],
  [/^今天 (\d{2}:\d{2}) (.+)$/, (match) => `Today ${match[1]} ${match[2]}`],
  [/^下一项日程：(.+)$/, (match) => `Next schedule: ${match[1]}`],
  [/^导出 PDF · (.+)$/, (match) => `Export PDF · ${match[1]}`],
  [/^导出 PDF：(.+)$/, (match) => `Export PDF: ${match[1]}`],
  [
    /^(A4|Letter) · (.+) · 通过系统打印对话框保存为 PDF$/,
    (match) => `${match[1]} · ${match[2]} · Save as PDF via the system print dialog`,
  ],
]

const normalizeMode = (value: unknown): LocaleMode =>
  value === 'en' || value === 'zh-CN' || value === 'system' ? value : 'zh-CN'

const systemLocale = (): Locale => {
  if (typeof navigator === 'undefined') return 'zh-CN'
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

const resolveLocale = (mode: LocaleMode): Locale =>
  mode === 'system' ? systemLocale() : mode

const translate = (source: string): string => {
  const exact = MESSAGES_EN[source]
  if (exact !== undefined) return exact
  for (const [pattern, format] of DYNAMIC) {
    const match = pattern.exec(source)
    if (match) return format(match)
  }
  return source
}

interface TranslationEntry {
  original: string
  translated: string
}

/** 只翻译 chrome，不碰正文、搜索命中、卡片标题/摘要/路径。 */
const SKIP_TEXT = [
  '.cm-editor',
  '.skein-markdown',
  '.skein-editor-preview',
  '.skein-card-title',
  '.skein-card-excerpt',
  '.skein-card-path',
  '.skein-card-preview-body',
  '.skein-card-sticky-body',
  '.skein-card-cover',
  '.skein-card-cover-body',
  '.skein-search-result',
  '.skein-entry-title',
  '.skein-entry-host',
  '.skein-entry-shortcut-title',
  '.skein-entry-row-title',
  '.skein-entry-row-host',
  '.skein-entry-item-title',
  '.skein-entry-item-meta',
  '.skein-entry-item-target',
  '.skein-history-list',
  '.skein-editor-title',
  '.skein-editor-path',
  '.skein-confirm-path',
  '.skein-editor-block',
  '.skein-desk-tab-title',
  '.skein-block-text',
  '.skein-block-source',
  '.skein-row-title',
  '.skein-row-path',
  '.skein-row-excerpt',
  '.skein-md-table-wrap',
  '.skein-md-image',
  '.skein-md-embed',
  '.skein-note-card-title',
  '.skein-note-card-excerpt',
  '.skein-note-card-path',
  '.skein-note-row-title',
  '.skein-note-row-path',
  '.skein-note-row-copy',
  '.skein-note-shortcut-title',
  '.skein-label-text',
  '.skein-label-row',
  '.skein-label-shortcut',
  '.skein-entry-card',
  '.skein-entry-row',
  '.skein-entry-shortcut',
  '.skein-entry-copy',
  '.skein-entry-row-copy',
  '.skein-pdf-card-title',
  '.skein-pdf-card-meta',
  '.skein-pdf-row-title',
  '.skein-pdf-shortcut',
  '.skein-macro-card-name',
  '.skein-macro-card-desc',
  '.skein-macro-shortcut',
  '.skein-link-text',
  '.skein-export-preview',
  '.skein-editor-cm',
  '.skein-editor-preview',
  '.skein-editor-preview-body',
  '.skein-editor-title',
  '.skein-editor-path',
  '.skein-editor-tab-main',
  '.skein-editor-block-text',
  '.skein-editor-block-meta',
  '.hud',
].join(',')

const ATTRS = ['title', 'aria-label', 'placeholder'] as const

const preservingWhitespace = (value: string): TranslationEntry | null => {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(value)
  if (!match) return null
  const core = match[2] ?? ''
  if (!core) return null
  const translatedCore = translate(core)
  if (translatedCore === core) return null
  return {
    original: value,
    translated: `${match[1] ?? ''}${translatedCore}${match[3] ?? ''}`,
  }
}

const textEntries = new Map<Text, TranslationEntry>()
const attrEntries = new Map<Element, Map<string, TranslationEntry>>()

export class I18nService extends Service implements I18n {
  private mode: LocaleMode = 'zh-CN'
  private resolved: Locale = 'zh-CN'
  private observer: MutationObserver | null = null
  private readonly onLanguageChange = (): void => {
    if (this.mode !== 'system') return
    this.applyResolved(systemLocale())
  }

  constructor(ctx: Context, private readonly section: () => () => void) {
    super(ctx, 'i18n')
    this.section()
    this.installObserver()
    if (typeof window !== 'undefined') {
      window.addEventListener('languagechange', this.onLanguageChange)
    }
    this.ctx.on('settings/changed', (event) => {
      if (event.key !== LOCALE_KEY) return
      this.mode = normalizeMode(event.value)
      this.applyResolved(resolveLocale(this.mode))
    })
  }

  async ready(): Promise<void> {
    const stored = await this.ctx.settings.get<unknown>(LOCALE_KEY)
    this.mode = stored === undefined ? 'zh-CN' : normalizeMode(stored)
    this.applyResolved(resolveLocale(this.mode))
    if (this.resolved === 'en') this.translateAll()
  }

  get locale(): Locale {
    return this.resolved
  }

  t(source: string, params?: Record<string, string | number>): string {
    let text = this.resolved === 'en' ? translate(source) : source
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        text = text.replaceAll(`{${key}}`, String(value))
      }
    }
    return text
  }

  async setLocale(locale: Locale | 'system'): Promise<void> {
    this.mode = locale
    await this.ctx.settings.set(LOCALE_KEY, locale)
    this.applyResolved(resolveLocale(locale))
    this.emitChanged()
  }

  available(): readonly LocaleOption[] {
    return [
      { value: 'system', label: this.t('跟随系统') },
      { value: 'zh-CN', label: this.t('简体中文') },
      { value: 'en', label: 'English' },
    ]
  }

  private emitChanged(): void {
    this.ctx.emit('i18n/changed', { locale: this.resolved })
  }

  private applyResolved(next: Locale): void {
    if (next === this.resolved) {
      if (typeof document !== 'undefined') {
        document.documentElement.lang = next
        document.documentElement.dataset.locale = next
      }
      return
    }
    if (next === 'en') {
      this.resolved = 'en'
      if (typeof document !== 'undefined') {
        document.documentElement.lang = 'en'
        document.documentElement.dataset.locale = 'en'
        this.translateAll()
      }
    } else {
      this.restoreAll()
      this.resolved = 'zh-CN'
      if (typeof document !== 'undefined') {
        document.documentElement.lang = 'zh-CN'
        document.documentElement.dataset.locale = 'zh-CN'
      }
    }
    this.emitChanged()
  }

  private installObserver(): void {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    this.observer = new MutationObserver((mutations) => {
      if (this.resolved !== 'en') return
      for (const mutation of mutations) {
        if (mutation.type === 'characterData') {
          if (mutation.target instanceof Text) this.translateText(mutation.target)
        } else if (mutation.type === 'attributes') {
          const target = mutation.target
          if (target instanceof Element && mutation.attributeName) {
            this.translateAttr(target, mutation.attributeName)
          }
        } else {
          if (this.isInsideSkipped(mutation.target)) continue
          for (const node of mutation.addedNodes) {
            if (node instanceof Text) this.translateText(node)
            else if (node instanceof Element) this.translateTree(node)
          }
        }
      }
    })
    this.observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...ATTRS],
    })
  }

  private translateAll(): void {
    if (typeof document === 'undefined') return
    const root = document.body
    if (!root) {
      queueMicrotask(() => this.translateAll())
      return
    }
    this.translateTree(root)
  }

  private isInsideSkipped(node: Node): boolean {
    const element = node instanceof Element ? node : node.parentElement
    return element?.closest(SKIP_TEXT) !== null
  }

  private translateTree(root: Node): void {
    if (this.resolved !== 'en') return
    if (this.isInsideSkipped(root)) return
    if (root instanceof Text) {
      this.translateText(root)
      return
    }
    if (!(root instanceof Element)) return
    if (root.tagName === 'SCRIPT' || root.tagName === 'STYLE') return
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode()
    while (node) {
      if (node instanceof Text) this.translateText(node)
      node = walker.nextNode()
    }
    this.translateAttrs(root)
    for (const element of root.querySelectorAll('*')) this.translateAttrs(element)
  }

  private translateAttrs(element: Element): void {
    for (const name of ATTRS) {
      if (element.hasAttribute(name)) this.translateAttr(element, name)
    }
  }

  private translateText(node: Text): void {
    if (this.resolved !== 'en' || !node.isConnected) return
    const parent = node.parentElement
    if (!parent || parent.closest(SKIP_TEXT)) return
    const current = node.data
    const existing = textEntries.get(node)
    if (existing) {
      if (current === existing.translated) return
      textEntries.delete(node)
    }
    const entry = preservingWhitespace(current)
    if (!entry) return
    textEntries.set(node, entry)
    node.data = entry.translated
  }

  private translateAttr(element: Element, name: string): void {
    if (this.resolved !== 'en') return
    if (!element.isConnected) return
    const current = element.getAttribute(name)
    if (current === null) return
    let entries = attrEntries.get(element)
    const existing = entries?.get(name)
    if (existing) {
      if (current === existing.translated) return
      entries?.delete(name)
    }
    const entry = preservingWhitespace(current)
    if (!entry) return
    if (!entries) {
      entries = new Map()
      attrEntries.set(element, entries)
    }
    entries.set(name, entry)
    element.setAttribute(name, entry.translated)
  }

  private restoreAll(): void {
    for (const [node, entry] of textEntries) {
      if (node.isConnected && node.data === entry.translated) node.data = entry.original
    }
    textEntries.clear()
    for (const [element, entries] of attrEntries) {
      if (!element.isConnected) continue
      for (const [name, entry] of entries) {
        if (element.getAttribute(name) === entry.translated) {
          element.setAttribute(name, entry.original)
        }
      }
    }
    attrEntries.clear()
  }

  dispose(): void {
    this.restoreAll()
    this.observer?.disconnect()
    this.observer = null
    if (typeof window !== 'undefined') {
      window.removeEventListener('languagechange', this.onLanguageChange)
    }
  }
}

export const name = 'i18n'
export const inject = ['settings']

export async function apply(ctx: Context): Promise<void> {
  const section: SettingSection = {
    id: 'language',
    title: '语言',
    description: '界面语言；切换后立即生效。',
    order: 90,
    items: [
      {
        key: LOCALE_KEY,
        label: '语言',
        kind: 'select',
        default: 'zh-CN',
        options: [
          { value: 'system', label: '跟随系统' },
          { value: 'zh-CN', label: '简体中文' },
          { value: 'en', label: 'English' },
        ],
      },
    ],
  }
  const service = new I18nService(ctx, () => ctx.settings.section(section))
  await service.ready()
  ctx.effect(() => () => service.dispose())
}

export default { name, inject, apply }
