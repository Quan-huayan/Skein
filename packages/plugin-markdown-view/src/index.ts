import type { Storage } from '@skein/protocol'
import type { Context } from 'cordis'
import { Service } from 'cordis'
import type { MarkdownIt } from 'markdown-it'

let markdownPromise: Promise<MarkdownIt> | null = null
const loadMarkdown = (): Promise<MarkdownIt> => {
  markdownPromise ??= import('markdown-it').then(({ default: MarkdownIt }) => {
    const markdown = new MarkdownIt({
      html: false,
      linkify: false,
      breaks: true,
      typographer: false,
    })
    markdown.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
      const token = tokens[idx]
      if (token) {
        token.attrSet('target', '_blank')
        token.attrSet('rel', 'noopener noreferrer')
      }
      return self.renderToken(tokens, idx, options)
    }
    return markdown
  })
  return markdownPromise
}

const STYLE_ID = 'skein-markdown-view-style'
const DIALOG_CLASS = 'skein-markdown-view-backdrop'

export const injectMarkdownViewStyle = (): void => {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    .skein-markdown-view-backdrop {
      position: fixed; inset: 0; z-index: 10000; display: flex; align-items: center; justify-content: center;
      padding: 24px; background: rgba(0, 0, 0, .55);
    }
    .skein-markdown-view-dialog {
      width: min(720px, 100%); max-height: min(84vh, 780px); display: flex; flex-direction: column;
      overflow: hidden; color: var(--skein-text, #e8e8e8); background: var(--skein-bg-secondary, #262626);
      border: 1px solid var(--skein-border, #3a3a3a); border-radius: 12px;
      box-shadow: 0 18px 56px rgba(0, 0, 0, .45);
      font: 14px/1.6 var(--skein-font-ui, system-ui, sans-serif);
    }
    .skein-markdown-view-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
      padding: 16px 18px 12px; border-bottom: 1px solid var(--skein-border, #3a3a3a); }
    .skein-markdown-view-title { margin: 0; font-size: 17px; font-weight: 650; }
    .skein-markdown-view-path { margin-top: 4px; color: var(--skein-text-faint, #999); font: 11px/1.4 var(--skein-font-mono, ui-monospace, monospace); }
    .skein-markdown-view-close { flex: none; width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent;
      color: var(--skein-text-faint, #999); font: 20px/1 var(--skein-font-ui, system-ui, sans-serif); cursor: pointer; }
    .skein-markdown-view-close:hover { color: var(--skein-text, #e8e8e8); background: rgba(255,255,255,.08); }
    .skein-markdown-view-actions { flex: none; display: flex; align-items: center; gap: 6px; }
    .skein-markdown-view-edit { height: 28px; padding: 0 10px; border: 1px solid var(--skein-border, #3a3a3a); border-radius: 7px;
      color: var(--skein-text-muted, #b3b3b3); background: transparent; font: 11px/1 var(--skein-font-ui, system-ui, sans-serif); cursor: pointer; }
    .skein-markdown-view-edit:hover { color: var(--skein-text, #e8e8e8); background: rgba(255,255,255,.08); }
    .skein-markdown-view-editor { flex: 1; min-height: 0; display: flex; padding: 16px 20px 0; }
    .skein-markdown-view-textarea { flex: 1; width: 100%; min-height: 320px; resize: none; border: 0; outline: none;
      background: transparent; color: inherit; font: 13px/1.65 var(--skein-font-mono, ui-monospace, monospace); }
    .skein-markdown-view-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px;
      padding: 10px 20px 14px; border-top: 1px solid var(--skein-border, #3a3a3a); }
    .skein-markdown-view-button { height: 30px; padding: 0 12px; border: 1px solid var(--skein-border, #3a3a3a); border-radius: 7px;
      color: var(--skein-text-muted, #b3b3b3); background: transparent; font: 11px/1 var(--skein-font-ui, system-ui, sans-serif); cursor: pointer; }
    .skein-markdown-view-button:hover { color: var(--skein-text, #e8e8e8); background: rgba(255,255,255,.08); }
    .skein-markdown-view-button.is-primary { color: #fff; background: var(--skein-accent, #7c9cff); border-color: var(--skein-accent, #7c9cff); }
    .skein-markdown-view-button:disabled { opacity: .55; cursor: default; }
    .skein-markdown-view-editor-error { margin: auto 12px 0 0; color: var(--skein-danger, #ff8f8f); font-size: 11px; }
    .skein-markdown-view-body { flex: 1; min-height: 0; overflow: auto; padding: 16px 20px 20px;
  font-family: var(--skein-font-text); font-size: var(--skein-text-size, 16px); line-height: 1.7; }
    .skein-markdown-view-body h1, .skein-markdown-view-body h2, .skein-markdown-view-body h3 { margin: 1.1em 0 .45em; }
    .skein-markdown-view-body h1:first-child, .skein-markdown-view-body h2:first-child, .skein-markdown-view-body h3:first-child { margin-top: 0; }
    .skein-markdown-view-body :not(pre) > code { padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,.08); }
    .skein-markdown-view-body pre { padding: 11px 13px; overflow: auto; border-radius: 8px; background: rgba(0,0,0,.24); }
    .skein-markdown-view-body blockquote { margin: 1em 0; padding-left: 12px; border-left: 3px solid var(--skein-border, #444); color: var(--skein-text-muted, #b3b3b3); }
    .skein-markdown-view-body table { border-collapse: collapse; margin: 1em 0; }
    .skein-markdown-view-body th, .skein-markdown-view-body td { padding: 5px 9px; border: 1px solid var(--skein-border, #3a3a3a); }
    .skein-markdown-view-body a { color: var(--skein-accent, #7c9cff); }
    .skein-markdown-view-error { color: var(--skein-danger, #ff8f8f); }
  `
  document.head.appendChild(style)
}

const closeMarkdownView = (): void => {
  if (typeof document === 'undefined') return
  document.querySelector(`.${DIALOG_CLASS}`)?.remove()
}

const showMarkdownView = (
  title: string,
  path: string,
  html: string | null,
  error: string | null,
  onEdit?: () => void,
): void => {
  if (typeof document === 'undefined') return
  closeMarkdownView()
  injectMarkdownViewStyle()
  const backdrop = document.createElement('div')
  backdrop.className = DIALOG_CLASS
  const dialog = document.createElement('div')
  dialog.className = 'skein-markdown-view-dialog'
  dialog.setAttribute('role', 'dialog')
  dialog.setAttribute('aria-modal', 'true')
  const titleId = 'skein-markdown-view-title'
  dialog.setAttribute('aria-labelledby', titleId)
  const head = document.createElement('div')
  head.className = 'skein-markdown-view-head'
  const heading = document.createElement('h2')
  heading.id = titleId
  heading.className = 'skein-markdown-view-title'
  heading.textContent = title
  const pathLine = document.createElement('div')
  pathLine.className = 'skein-markdown-view-path'
  pathLine.textContent = path
  const titles = document.createElement('div')
  titles.append(heading, pathLine)
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'skein-markdown-view-close'
  close.textContent = '×'
  close.setAttribute('aria-label', '关闭')
  const actions = document.createElement('div')
  actions.className = 'skein-markdown-view-actions'
  if (onEdit) {
    const edit = document.createElement('button')
    edit.type = 'button'
    edit.className = 'skein-markdown-view-edit'
    edit.textContent = '编辑'
    edit.addEventListener('click', onEdit)
    actions.appendChild(edit)
  }
  actions.appendChild(close)
  head.append(titles, actions)
  const body = document.createElement('div')
  body.className = 'skein-markdown-view-body'
  if (error) {
    const message = document.createElement('p')
    message.className = 'skein-markdown-view-error'
    message.textContent = error
    body.appendChild(message)
  } else {
    body.innerHTML = html ?? ''
  }
  dialog.append(head, body)
  backdrop.appendChild(dialog)
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    closeDialog()
  }
  function closeDialog(): void {
    backdrop.remove()
    document.removeEventListener('keydown', onKey)
  }
  close.addEventListener('click', closeDialog)
  backdrop.addEventListener('pointerdown', (event) => {
    if (event.target === backdrop) closeDialog()
  })
  document.addEventListener('keydown', onKey)
  document.body.appendChild(backdrop)
  close.focus()
}

const showMarkdownEditor = (
  title: string,
  path: string,
  source: string,
  onSave: (source: string) => Promise<void>,
  onCancel: () => void,
): void => {
  if (typeof document === 'undefined') return
  closeMarkdownView()
  injectMarkdownViewStyle()
  const backdrop = document.createElement('div')
  backdrop.className = DIALOG_CLASS
  const dialog = document.createElement('div')
  dialog.className = 'skein-markdown-view-dialog'
  dialog.setAttribute('role', 'dialog')
  dialog.setAttribute('aria-modal', 'true')
  const titleId = 'skein-markdown-view-title'
  dialog.setAttribute('aria-labelledby', titleId)
  const head = document.createElement('div')
  head.className = 'skein-markdown-view-head'
  const heading = document.createElement('h2')
  heading.id = titleId
  heading.className = 'skein-markdown-view-title'
  heading.textContent = title
  const pathLine = document.createElement('div')
  pathLine.className = 'skein-markdown-view-path'
  pathLine.textContent = path
  const titles = document.createElement('div')
  titles.append(heading, pathLine)
  head.append(titles)
  const editor = document.createElement('div')
  editor.className = 'skein-markdown-view-editor'
  const textarea = document.createElement('textarea')
  textarea.className = 'skein-markdown-view-textarea'
  textarea.value = source
  textarea.setAttribute('aria-label', 'Markdown 源码')
  editor.appendChild(textarea)
  const foot = document.createElement('div')
  foot.className = 'skein-markdown-view-foot'
  const error = document.createElement('div')
  error.className = 'skein-markdown-view-editor-error'
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'skein-markdown-view-button'
  cancel.textContent = '取消'
  const save = document.createElement('button')
  save.type = 'button'
  save.className = 'skein-markdown-view-button is-primary'
  save.textContent = '保存'
  foot.append(error, cancel, save)
  dialog.append(head, editor, foot)
  backdrop.appendChild(dialog)
  const cancelEdit = (): void => {
    closeDialog()
    onCancel()
  }
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    cancelEdit()
  }
  function closeDialog(): void {
    backdrop.remove()
    document.removeEventListener('keydown', onKey)
  }
  cancel.addEventListener('click', cancelEdit)
  backdrop.addEventListener('pointerdown', (event) => {
    if (event.target === backdrop) cancelEdit()
  })
  save.addEventListener('click', () => {
    save.disabled = true
    error.textContent = ''
    void onSave(textarea.value).catch((cause: unknown) => {
      error.textContent = cause instanceof Error ? cause.message : String(cause)
      save.disabled = false
    })
  })
  document.addEventListener('keydown', onKey)
  document.body.appendChild(backdrop)
  textarea.focus()
}

export interface MarkdownViewOpenOptions {
  /** 允许编辑并写回原 Markdown 文件。 */
  editable?: boolean
}

export interface MarkdownView {
  open(title: string, path: string, options?: MarkdownViewOpenOptions): Promise<void>
}

export class MarkdownViewServiceImpl extends Service implements MarkdownView {
  constructor(
    ctx: Context,
    private readonly storage: Storage,
  ) {
    super(ctx, 'markdownView')
  }

  async open(title: string, path: string, options: MarkdownViewOpenOptions = {}): Promise<void> {
    let source: string | null = null
    let html: string | null = null
    let error: string | null = null
    try {
      const file = await this.storage.read(path)
      if (!file) throw new Error(`找不到 Markdown 文件：${path}`)
      source = new TextDecoder().decode(file.bytes)
      const markdown = await loadMarkdown()
      html = markdown.render(source)
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    }
    const editable = options.editable === true && source !== null
    showMarkdownView(
      title,
      path,
      html,
      error,
      editable
        ? () => {
            showMarkdownEditor(
              title,
              path,
              source ?? '',
              async (next) => {
                await this.storage.write(path, new TextEncoder().encode(next))
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('skein:content-changed', { detail: { path } }))
                }
                await this.open(title, path, options)
              },
              () => {
                void this.open(title, path, options)
              },
            )
          }
        : undefined,
    )
  }
}

export const name = 'markdown-view'
export const inject = ['storage']

export function apply(ctx: Context): void {
  new MarkdownViewServiceImpl(ctx, ctx.storage)
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    markdownView: MarkdownView
  }
}
