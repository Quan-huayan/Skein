import { Service, type Context } from 'cordis'
import type { SettingSection } from '@skein/protocol'

/** 主题模式：跟随系统 / 固定深色 / 固定浅色。 */
export type ThemeMode = 'system' | 'dark' | 'light'
/** 字体族：系统无衬线 / 衬线 / 等宽。 */
export type FontMode = 'sans' | 'serif' | 'mono'

export const THEME_KEY = 'appearance.theme'
export const UI_FONT_KEY = 'appearance.uiFont'
export const TEXT_FONT_KEY = 'appearance.textFont'
export const TEXT_SIZE_KEY = 'appearance.textSize'

export const DEFAULT_THEME: ThemeMode = 'system'
export const DEFAULT_UI_FONT: FontMode = 'sans'
export const DEFAULT_TEXT_FONT: FontMode = 'sans'
export const DEFAULT_TEXT_SIZE = '16'

const STYLE_ID = 'skein-appearance-style'
const FONT_STACKS: Record<FontMode, string> = {
  sans: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
  serif:
    '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, "Songti SC", "Noto Serif CJK SC", "SimSun", serif',
  mono: '"JetBrains Mono", "SFMono-Regular", "Cascadia Code", "Consolas", "Liberation Mono", "Noto Sans Mono CJK SC", monospace',
}
const MONO_STACK = FONT_STACKS.mono

const CSS = `
:root {
  color-scheme: dark;
  --skein-bg: #1e1e1e;
  --skein-bg-veil: rgba(0, 0, 0, 0.62);
  --skein-bg-alt: #1a1a1a;
  --skein-bg-secondary: #262626;
  --skein-bg-elevated: #2a2a2a;
  --skein-bg-hover: rgba(255, 255, 255, 0.06);
  --skein-active-line: rgba(255, 255, 255, 0.035);
  --skein-bg-input: #1a1a1a;
  --skein-border: #363636;
  --skein-border-strong: #4a4a4a;
  --skein-text: #dcddde;
  --skein-text-muted: #b3b3b3;
  --skein-text-faint: #999999;
  --skein-accent: #6ea8fe;
  --skein-accent-hover: #8ab8ff;
  --skein-accent-fill: #3b6fd4;
  --skein-accent-fill-hover: #467ce0;
  --skein-accent-soft: rgba(110, 168, 254, 0.14);
  --skein-accent-line: rgba(110, 168, 254, 0.42);
  --skein-danger: #ff8f8f;
  --skein-danger-soft: rgba(255, 143, 143, 0.12);
  --skein-warning: #f0c674;
  --skein-warning-soft: rgba(240, 198, 116, 0.12);
  --skein-success: #7bd88f;
  --skein-success-soft: rgba(123, 216, 143, 0.12);
  --skein-info: #6ea8fe;
  --skein-info-soft: rgba(110, 168, 254, 0.12);
  --skein-grid: rgba(255, 255, 255, 0.075);
  --skein-shadow-1: 0 1px 2px rgba(0, 0, 0, 0.28);
  --skein-shadow-2: 0 8px 24px rgba(0, 0, 0, 0.34);
  --skein-shadow-3: 0 24px 70px rgba(0, 0, 0, 0.5);
  --skein-radius-s: 4px;
  --skein-radius-m: 8px;
  --skein-radius-l: 12px;
  --skein-ui-size: 13px;
  --skein-font-ui: ${FONT_STACKS.sans};
  --skein-font-text: ${FONT_STACKS.sans};
  --skein-font-mono: ${MONO_STACK};
  --skein-text-size: 16px;
}
:root[data-skein-theme="light"] {
  color-scheme: light;
  --skein-bg: #ffffff;
  --skein-bg-veil: rgba(255, 255, 255, 0.76);
  --skein-bg-alt: #f4f4f4;
  --skein-bg-secondary: #ffffff;
  --skein-bg-elevated: #f5f5f5;
  --skein-bg-hover: rgba(0, 0, 0, 0.055);
  --skein-active-line: rgba(0, 0, 0, 0.035);
  --skein-bg-input: #ffffff;
  --skein-border: #dcdcdc;
  --skein-border-strong: #c2c2c2;
  --skein-text: #222222;
  --skein-text-muted: #666666;
  --skein-text-faint: #6b6b6b;
  --skein-accent: #2f6fd0;
  --skein-accent-hover: #255cb0;
  --skein-accent-fill: #2f6fd0;
  --skein-accent-fill-hover: #255cb0;
  --skein-accent-soft: rgba(47, 111, 208, 0.1);
  --skein-accent-line: rgba(47, 111, 208, 0.35);
  --skein-danger: #c03434;
  --skein-danger-soft: rgba(192, 52, 52, 0.1);
  --skein-warning: #8a6100;
  --skein-warning-soft: rgba(183, 132, 30, 0.12);
  --skein-success: #1f7a3c;
  --skein-success-soft: rgba(31, 122, 60, 0.1);
  --skein-info: #2f6fd0;
  --skein-info-soft: rgba(47, 111, 208, 0.1);
  --skein-grid: rgba(0, 0, 0, 0.06);
  --skein-shadow-1: 0 1px 2px rgba(0, 0, 0, 0.08);
  --skein-shadow-2: 0 8px 24px rgba(0, 0, 0, 0.12);
  --skein-shadow-3: 0 24px 70px rgba(0, 0, 0, 0.18);
}
:root[data-skein-ui-font="serif"] { --skein-font-ui: ${FONT_STACKS.serif}; }
:root[data-skein-ui-font="mono"] { --skein-font-ui: ${MONO_STACK}; }
:root[data-skein-text-font="serif"] { --skein-font-text: ${FONT_STACKS.serif}; }
:root[data-skein-text-font="mono"] { --skein-font-text: ${MONO_STACK}; }

html, body {
  margin: 0;
  height: 100%;
  background: var(--skein-bg);
  color: var(--skein-text);
  font-family: var(--skein-font-ui);
  font-size: var(--skein-ui-size);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
body { overflow: hidden; }
* { box-sizing: border-box; }
::selection { background: var(--skein-accent-soft); color: var(--skein-text); }
button, input, select, textarea { font-family: inherit; }
:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: 2px; }
* { scrollbar-width: thin; scrollbar-color: var(--skein-border-strong) transparent; }
*::-webkit-scrollbar { width: 10px; height: 10px; }
*::-webkit-scrollbar-thumb {
  background: var(--skein-border-strong);
  border: 3px solid transparent;
  border-radius: 999px;
  background-clip: content-box;
}
*::-webkit-scrollbar-thumb:hover { background-color: var(--skein-text-faint); }
*::-webkit-scrollbar-track { background: transparent; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
    scroll-behavior: auto !important;
  }
}
`;

let styleInjected = false
function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const existing = document.getElementById(STYLE_ID)
  if (existing) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

export function resolveTheme(mode: ThemeMode, systemPrefersLight: boolean): 'dark' | 'light' {
  if (mode === 'light') return 'light'
  if (mode === 'dark') return 'dark'
  return systemPrefersLight ? 'light' : 'dark'
}

const asTheme = (value: unknown): ThemeMode =>
  value === 'dark' || value === 'light' || value === 'system' ? value : DEFAULT_THEME
const asFont = (value: unknown, fallback: FontMode): FontMode =>
  value === 'sans' || value === 'serif' || value === 'mono' ? value : fallback
const asSize = (value: unknown): string => {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return DEFAULT_TEXT_SIZE
  return String(Math.max(13, Math.min(22, Math.round(number))))
}

/**
 * 外观插件：唯一负责主题 / 字体 token 的能力。
 *
 * 其它插件只消费 `var(--skein-*)`，不 import 本包；换主题是替换 token，
 * 不是每个组件自己判断深浅色。
 */
export class AppearanceService extends Service {
  private media: MediaQueryList | null = null
  private offSettings: (() => void) | null = null
  private offSection: (() => void) | null = null
  private readonly onChange = (event: MediaQueryListEvent): void => {
    if (this.theme !== 'system') return
    this.applyResolved(event.matches ? 'light' : 'dark')
  }

  constructor(ctx: Context, private readonly settingsSection: () => () => void) {
    super(ctx, 'appearance')
    injectStyle()
    this.offSection = this.settingsSection()
    this.install()
  }

  private theme: ThemeMode = DEFAULT_THEME
  private uiFont: FontMode = DEFAULT_UI_FONT
  private textFont: FontMode = DEFAULT_TEXT_FONT
  private textSize = DEFAULT_TEXT_SIZE

  private install(): void {
    if (typeof document === 'undefined') return
    this.media = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: light)')
      : null
    this.media?.addEventListener('change', this.onChange)
    this.applyResolved(resolveTheme(DEFAULT_THEME, this.media?.matches ?? false))
    void this.load()
    this.offSettings = this.ctx.on('settings/changed', (event) => {
      if (event.key === THEME_KEY) {
        this.theme = asTheme(event.value)
        this.applyResolved(resolveTheme(this.theme, this.media?.matches ?? false))
      } else if (event.key === UI_FONT_KEY) {
        this.uiFont = asFont(event.value, DEFAULT_UI_FONT)
        document.documentElement.dataset.skeinUiFont = this.uiFont
      } else if (event.key === TEXT_FONT_KEY) {
        this.textFont = asFont(event.value, DEFAULT_TEXT_FONT)
        document.documentElement.dataset.skeinTextFont = this.textFont
      } else if (event.key === TEXT_SIZE_KEY) {
        this.textSize = asSize(event.value)
        document.documentElement.style.setProperty('--skein-text-size', `${this.textSize}px`)
      }
    })
  }

  private async load(): Promise<void> {
    const [theme, uiFont, textFont, textSize] = await Promise.all([
      this.ctx.settings.get<unknown>(THEME_KEY),
      this.ctx.settings.get<unknown>(UI_FONT_KEY),
      this.ctx.settings.get<unknown>(TEXT_FONT_KEY),
      this.ctx.settings.get<unknown>(TEXT_SIZE_KEY),
    ])
    this.theme = asTheme(theme)
    this.uiFont = asFont(uiFont, DEFAULT_UI_FONT)
    this.textFont = asFont(textFont, DEFAULT_TEXT_FONT)
    this.textSize = asSize(textSize)
    this.applyResolved(resolveTheme(this.theme, this.media?.matches ?? false))
    if (typeof document === 'undefined') return
    document.documentElement.dataset.skeinUiFont = this.uiFont
    document.documentElement.dataset.skeinTextFont = this.textFont
    document.documentElement.style.setProperty('--skein-text-size', `${this.textSize}px`)
  }

  private applyResolved(theme: 'dark' | 'light'): void {
    if (typeof document === 'undefined') return
    document.documentElement.dataset.skeinTheme = theme
  }

  resolved(): 'dark' | 'light' {
    return resolveTheme(this.theme, this.media?.matches ?? false)
  }

  dispose(): void {
    this.media?.removeEventListener('change', this.onChange)
    this.offSettings?.()
    this.offSettings = null
    this.offSection?.()
    this.offSection = null
  }
}

export const name = 'appearance'
export const inject = ['settings']

export function apply(ctx: Context): void {
  const section: SettingSection = {
    id: 'appearance',
    title: '外观',
    description: '主题、字体与阅读尺寸；只影响界面，不改笔记内容。',
    items: [
      {
        key: THEME_KEY,
        label: '主题',
        description: '跟随系统，或固定深色 / 浅色',
        kind: 'select',
        default: DEFAULT_THEME,
        options: [
          { value: 'system', label: '跟随系统' },
          { value: 'dark', label: '深色' },
          { value: 'light', label: '浅色' },
        ],
      },
      {
        key: UI_FONT_KEY,
        label: '界面字体',
        description: '标签、按钮与设置面板',
        kind: 'select',
        default: DEFAULT_UI_FONT,
        options: [
          { value: 'sans', label: '系统无衬线' },
          { value: 'serif', label: '衬线' },
          { value: 'mono', label: '等宽' },
        ],
      },
      {
        key: TEXT_FONT_KEY,
        label: '正文字体',
        description: '编辑区与阅读视图；代码块始终等宽',
        kind: 'select',
        default: DEFAULT_TEXT_FONT,
        options: [
          { value: 'sans', label: '系统无衬线' },
          { value: 'serif', label: '衬线' },
          { value: 'mono', label: '等宽' },
        ],
      },
      {
        key: TEXT_SIZE_KEY,
        label: '正文大小',
        description: '14 – 22 px',
        kind: 'number',
        default: 16,
        min: 14,
        max: 22,
        step: 1,
      },
    ],
  }
  const service = new AppearanceService(ctx, () => ctx.settings.section(section))
  ctx.effect(() => () => service.dispose())
}

export default { name, inject, apply }
