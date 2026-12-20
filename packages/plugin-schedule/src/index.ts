import { Service, type Context } from 'cordis'
import type { Screen, ScreenOverlay, Storage } from '@skein/protocol'
import type {} from '@skein/plugin-status'

export interface ScheduleEvent {
  id: string
  title: string
  start: string
  end?: string
  location?: string
  createdAt: string
  updatedAt: string
}

export interface ScheduleDraft {
  title: string
  start: string
  end?: string
  location?: string
}

export interface SchedulePatch {
  title?: string
  start?: string
  end?: string | null
  location?: string | null
}

export interface ScheduleService {
  list(): ScheduleEvent[]
  upcoming(limit?: number): ScheduleEvent[]
  add(draft: ScheduleDraft): Promise<ScheduleEvent>
  update(id: string, patch: SchedulePatch): Promise<ScheduleEvent | undefined>
  remove(id: string): Promise<boolean>
  open(): void
  subscribe(listener: () => void): () => void
}

declare module 'cordis' {
  interface Context {
    schedule: ScheduleService
  }
}

const STYLE_ID = 'skein-schedule-style'
const CSS = `
.skein-schedule-backdrop { align-items: flex-start !important; padding-top: 9vh !important; }
.skein-schedule-panel { width: min(600px, calc(100vw - 32px)); max-height: min(78vh, 700px); display: flex;
  flex-direction: column; overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-schedule-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
  padding: 18px 20px 12px; }
.skein-schedule-title { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.skein-schedule-sub { margin: 4px 0 0; color: var(--skein-text-faint); font-size: 11.5px; }
.skein-schedule-close { flex: none; width: 28px; height: 28px; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); cursor: pointer; }
.skein-schedule-close:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-schedule-add { display: flex; flex-direction: column; gap: 8px; padding: 0 20px 14px;
  border-bottom: 1px solid var(--skein-border); }
.skein-schedule-add-row { display: flex; gap: 8px; }
.skein-schedule-add input { min-width: 0; height: 34px; padding: 0 10px; color: var(--skein-text);
  background: var(--skein-bg-input); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); font: 12.5px/1.3 var(--skein-font-ui); }
.skein-schedule-add input[type="text"] { flex: 1; }
.skein-schedule-add input[type="datetime-local"] { flex: 1; color: var(--skein-text-muted); font-size: 11.5px; }
.skein-schedule-add input:focus { outline: none; border-color: var(--skein-accent);
  box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-schedule-add button { flex: none; height: 34px; padding: 0 14px; color: #fff;
  background: var(--skein-accent-fill); border: 1px solid var(--skein-accent-fill);
  border-radius: var(--skein-radius-m); font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-schedule-add button:hover { background: var(--skein-accent-fill-hover); }
.skein-schedule-add button:disabled { opacity: .45; cursor: default; }
.skein-schedule-filters { display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 10px 20px 6px; color: var(--skein-text-faint); font-size: 11px; }
.skein-schedule-tabs { display: inline-flex; gap: 2px; padding: 2px; background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-schedule-tabs button { height: 24px; padding: 0 9px; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui);
  cursor: pointer; }
.skein-schedule-tabs button.is-active { color: var(--skein-text); background: var(--skein-bg-secondary);
  box-shadow: var(--skein-shadow-1); }
.skein-schedule-list { flex: 1; min-height: 130px; margin: 0; padding: 0 12px 14px; overflow-y: auto;
  list-style: none; }
.skein-event { display: flex; align-items: flex-start; gap: 12px; padding: 10px 8px;
  border-bottom: 1px solid var(--skein-border); }
.skein-event:last-child { border-bottom: 0; }
.skein-event.is-past { opacity: .55; }
.skein-event-date { flex: none; width: 68px; color: var(--skein-text-muted); font-size: 10.5px; line-height: 1.4;
  text-align: right; }
.skein-event-day { display: block; color: var(--skein-text); font-size: 12px; font-weight: 600; }
.skein-event-time { display: block; color: var(--skein-text-faint); font-size: 10px; }
.skein-event-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.skein-event-title { color: var(--skein-text); font-size: 13px; font-weight: 550; overflow-wrap: anywhere; }
.skein-event-meta { color: var(--skein-text-faint); font-size: 11px; overflow-wrap: anywhere; }
.skein-event-delete { flex: none; width: 26px; height: 26px; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); cursor: pointer; opacity: .45; }
.skein-event:hover .skein-event-delete { opacity: 1; }
.skein-event-delete:hover { color: var(--skein-danger); background: var(--skein-danger-soft); }
.skein-schedule-empty { padding: 30px 20px; text-align: center; color: var(--skein-text-faint); font-size: 12px; }
.skein-schedule-foot { display: flex; align-items: center; gap: 10px; padding: 9px 20px;
  border-top: 1px solid var(--skein-border); color: var(--skein-text-faint); font-size: 11px; }
.skein-schedule-foot strong { color: var(--skein-text-muted); font-weight: 550; }
@media (max-width: 560px) {
  .skein-schedule-backdrop { padding: 20px 8px !important; }
  .skein-schedule-panel { width: calc(100vw - 16px); max-height: calc(100dvh - 40px); }
  .skein-schedule-head, .skein-schedule-add, .skein-schedule-filters, .skein-schedule-foot {
    padding-left: 14px; padding-right: 14px; }
  .skein-schedule-add-row { flex-wrap: wrap; }
  .skein-schedule-add input[type="text"] { flex-basis: 100%; }
  .skein-schedule-add input[type="datetime-local"] { flex: 1 1 45%; }
}
`

let styleInjected = false
function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

const FILE = '.skein/schedule.json'
const encoder = new TextEncoder()
const decoder = new TextDecoder()

const parseDate = (value: string): Date => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error(`日期不合法：${value}`)
  return date
}

const normalizeStart = (value: string): string => {
  if (!value || typeof value !== 'string') throw new Error('日程开始时间不能为空')
  return parseDate(value).toISOString()
}

const normalizeEnd = (value: string | undefined | null, start: string): string | undefined => {
  if (!value) return undefined
  const end = parseDate(value).toISOString()
  if (end < start) throw new Error('结束时间不能早于开始时间')
  return end
}

const localInput = (date: Date): string => {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const defaultStart = (): string => {
  const date = new Date()
  date.setMinutes(0, 0, 0)
  date.setHours(date.getHours() + 1)
  return localInput(date)
}

const defaultEnd = (start: string): string => {
  const date = new Date(start)
  date.setHours(date.getHours() + 1)
  return localInput(date)
}

const dateParts = (iso: string): { day: string; time: string; full: string } => {
  const date = new Date(iso)
  const month = date.getMonth() + 1
  const day = date.getDate()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return {
    day: `${month}/${day}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
    full: `${date.getFullYear()}-${pad(month)}-${pad(day)} ${pad(date.getHours())}:${pad(date.getMinutes())}`,
  }
}

const isEvent = (value: unknown): value is ScheduleEvent => {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Record<string, unknown>
  return typeof item.id === 'string' && typeof item.title === 'string' && typeof item.start === 'string'
}

const readEvents = (bytes: Uint8Array): ScheduleEvent[] => {
  try {
    const parsed = JSON.parse(decoder.decode(bytes)) as { events?: unknown }
    if (!Array.isArray(parsed.events)) return []
    return parsed.events.filter(isEvent).map((event) => ({
      id: event.id,
      title: event.title,
      start: event.start,
      ...(event.end ? { end: event.end } : {}),
      ...(event.location ? { location: event.location } : {}),
      createdAt: event.createdAt ?? new Date().toISOString(),
      updatedAt: event.updatedAt ?? new Date().toISOString(),
    }))
  } catch {
    return []
  }
}

const compareEvents = (a: ScheduleEvent, b: ScheduleEvent): number =>
  a.start.localeCompare(b.start) || a.createdAt.localeCompare(b.createdAt)

/** 日程服务：Data 在 `.skein/schedule.json`；面板 / 状态栏只是视图。 */
export class ScheduleServiceImpl extends Service implements ScheduleService {
  private events: ScheduleEvent[] = []
  private overlay: ScreenOverlay | null = null
  private panel: HTMLElement | null = null
  private listEl: HTMLUListElement | null = null
  private countEl: HTMLElement | null = null
  private filter: 'upcoming' | 'all' = 'upcoming'
  private readonly refreshers = new Set<() => void>()
  private saveChain: Promise<void> = Promise.resolve()
  private disposed = false
  private readonly providerCtx: Context

  constructor(
    ctx: Context,
    private readonly storage: Storage,
    private readonly screen: Screen,
  ) {
    super(ctx, 'schedule')
    this.providerCtx = ctx
  }

  async init(): Promise<void> {
    const file = await this.storage.read(FILE).catch(() => null)
    this.events = file ? readEvents(file.bytes) : []
  }

  subscribe(listener: () => void): () => void {
    this.refreshers.add(listener)
    return () => {
      this.refreshers.delete(listener)
    }
  }

  list(): ScheduleEvent[] {
    return this.events.map((event) => ({ ...event }))
  }

  upcoming(limit = 5): ScheduleEvent[] {
    const now = Date.now()
    return this.events
      .filter((event) => new Date(event.start).getTime() >= now)
      .sort(compareEvents)
      .slice(0, limit)
      .map((event) => ({ ...event }))
  }

  private touch(): void {
    this.events = [...this.events].sort(compareEvents)
    for (const refresher of this.refreshers) refresher()
    this.renderList()
  }

  private async write(): Promise<void> {
    const bytes = encoder.encode(`${JSON.stringify({ version: 1, events: this.events }, null, 2)}\n`)
    const run = this.saveChain.then(() => this.storage.write(FILE, bytes).then(() => undefined))
    this.saveChain = run.catch(() => undefined)
    await run.catch((error: unknown) => {
      this.providerCtx.logger.warn(`保存日程失败：${String(error)}`)
      this.screen.toast('日程保存失败')
    })
  }

  async add(draft: ScheduleDraft): Promise<ScheduleEvent> {
    const title = draft.title.trim()
    if (!title) throw new Error('日程标题不能为空')
    const start = normalizeStart(draft.start)
    const end = normalizeEnd(draft.end, start)
    const now = new Date().toISOString()
    const event: ScheduleEvent = {
      id: `event-${globalThis.crypto.randomUUID().slice(0, 8)}`,
      title,
      start,
      ...(end ? { end } : {}),
      ...(draft.location?.trim() ? { location: draft.location.trim() } : {}),
      createdAt: now,
      updatedAt: now,
    }
    this.events.push(event)
    this.touch()
    await this.write()
    return { ...event }
  }

  async update(id: string, patch: SchedulePatch): Promise<ScheduleEvent | undefined> {
    const event = this.events.find((item) => item.id === id)
    if (!event) return undefined
    if (patch.title !== undefined) {
      const title = patch.title.trim()
      if (!title) throw new Error('日程标题不能为空')
      event.title = title
    }
    if (patch.start !== undefined) event.start = normalizeStart(patch.start)
    if (patch.end !== undefined) {
      const end = normalizeEnd(patch.end, event.start)
      if (end) event.end = end
      else delete event.end
    }
    if (patch.location !== undefined) {
      if (patch.location?.trim()) event.location = patch.location.trim()
      else delete event.location
    }
    event.updatedAt = new Date().toISOString()
    this.touch()
    await this.write()
    return { ...event }
  }

  async remove(id: string): Promise<boolean> {
    const index = this.events.findIndex((event) => event.id === id)
    if (index < 0) return false
    this.events.splice(index, 1)
    this.touch()
    await this.write()
    return true
  }

  open(): void {
    if (this.panel) {
      this.panel.querySelector<HTMLInputElement>('.skein-schedule-title-input')?.focus()
      return
    }
    injectStyle()
    const overlay = this.screen.overlay({
      label: '日程',
      className: 'skein-schedule-backdrop',
      closeOnBackdrop: true,
      onClose: () => {
        if (this.overlay === overlay) {
          this.overlay = null
          this.panel = null
          this.listEl = null
          this.countEl = null
        }
      },
    })
    this.overlay = overlay
    const panel = document.createElement('section')
    panel.className = 'skein-schedule-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', '日程')
    this.panel = panel
    overlay.element.append(panel)

    const head = document.createElement('header')
    head.className = 'skein-schedule-head'
    const heading = document.createElement('div')
    const title = document.createElement('h2')
    title.className = 'skein-schedule-title'
    title.textContent = '日程'
    const sub = document.createElement('p')
    sub.className = 'skein-schedule-sub'
    sub.textContent = '存在 vault 的 .skein/schedule.json，随仓库一起复制'
    heading.append(title, sub)
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'skein-schedule-close'
    close.textContent = '✕'
    close.setAttribute('aria-label', '关闭日程')
    close.addEventListener('click', () => overlay.close())
    head.append(heading, close)

    const form = document.createElement('form')
    form.className = 'skein-schedule-add'
    const titleRow = document.createElement('div')
    titleRow.className = 'skein-schedule-add-row'
    const titleInput = document.createElement('input')
    titleInput.type = 'text'
    titleInput.className = 'skein-schedule-title-input'
    titleInput.placeholder = '添加日程…'
    titleInput.setAttribute('aria-label', '日程标题')
    const location = document.createElement('input')
    location.type = 'text'
    location.placeholder = '地点 / 备注（可选）'
    location.setAttribute('aria-label', '地点或备注')
    titleRow.append(titleInput, location)
    const timeRow = document.createElement('div')
    timeRow.className = 'skein-schedule-add-row'
    const start = document.createElement('input')
    start.type = 'datetime-local'
    start.setAttribute('aria-label', '开始时间')
    start.value = defaultStart()
    const end = document.createElement('input')
    end.type = 'datetime-local'
    end.setAttribute('aria-label', '结束时间（可选）')
    end.value = defaultEnd(start.value)
    const submit = document.createElement('button')
    submit.type = 'submit'
    submit.textContent = '添加'
    submit.disabled = true
    timeRow.append(start, end, submit)
    form.append(titleRow, timeRow)
    titleInput.addEventListener('input', () => {
      submit.disabled = titleInput.value.trim() === ''
    })
    start.addEventListener('change', () => {
      if (!end.value) end.value = defaultEnd(start.value)
    })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!titleInput.value.trim()) return
      void this.add({
        title: titleInput.value,
        start: start.value,
        ...(end.value ? { end: end.value } : {}),
        ...(location.value.trim() ? { location: location.value } : {}),
      })
        .then(() => {
          titleInput.value = ''
          location.value = ''
          start.value = defaultStart()
          end.value = defaultEnd(start.value)
          submit.disabled = true
          titleInput.focus()
        })
        .catch((error: unknown) => {
          this.screen.toast(error instanceof Error ? error.message : '添加失败')
        })
    })

    const filters = document.createElement('div')
    filters.className = 'skein-schedule-filters'
    const count = document.createElement('span')
    this.countEl = count
    const tabs = document.createElement('div')
    tabs.className = 'skein-schedule-tabs'
    const upcomingTab = document.createElement('button')
    upcomingTab.type = 'button'
    upcomingTab.dataset.filter = 'upcoming'
    upcomingTab.textContent = '即将到来'
    const allTab = document.createElement('button')
    allTab.type = 'button'
    allTab.dataset.filter = 'all'
    allTab.textContent = '全部'
    const setFilter = (next: 'upcoming' | 'all'): void => {
      this.filter = next
      upcomingTab.classList.toggle('is-active', next === 'upcoming')
      allTab.classList.toggle('is-active', next === 'all')
      this.renderList()
    }
    upcomingTab.addEventListener('click', () => setFilter('upcoming'))
    allTab.addEventListener('click', () => setFilter('all'))
    tabs.append(upcomingTab, allTab)
    filters.append(count, tabs)

    const list = document.createElement('ul')
    list.className = 'skein-schedule-list'
    list.setAttribute('aria-label', '日程列表')
    this.listEl = list

    const foot = document.createElement('footer')
    foot.className = 'skein-schedule-foot'
    const hint = document.createElement('span')
    hint.textContent = '状态栏显示最近一项即将到来的日程'
    foot.append(hint)

    panel.append(head, form, filters, list, foot)
    setFilter(this.filter)
    queueMicrotask(() => titleInput.focus())
  }

  private renderList(): void {
    const list = this.listEl
    if (!list || !this.panel) return
    const now = Date.now()
    const upcoming = this.events.filter((event) => new Date(event.start).getTime() >= now).length
    if (this.countEl) this.countEl.textContent = `${upcoming} 项即将到来 · ${this.events.length} 项总计`
    const tabs = this.panel.querySelectorAll<HTMLButtonElement>('.skein-schedule-tabs button')
    for (const tab of tabs) tab.classList.toggle('is-active', tab.dataset.filter === this.filter)
    const visible = this.events.filter(
      (event) => this.filter === 'all' || new Date(event.start).getTime() >= now,
    )
    list.replaceChildren()
    if (visible.length === 0) {
      const empty = document.createElement('li')
      empty.className = 'skein-schedule-empty'
      empty.textContent = this.filter === 'upcoming' ? '没有即将到来的日程' : '还没有日程'
      list.append(empty)
      return
    }
    for (const event of visible) {
      const item = document.createElement('li')
      item.className = 'skein-event'
      if (new Date(event.start).getTime() < now) item.classList.add('is-past')
      const date = document.createElement('div')
      date.className = 'skein-event-date'
      const start = dateParts(event.start)
      const startDay = document.createElement('span')
      startDay.className = 'skein-event-day'
      startDay.textContent = start.day
      const startTime = document.createElement('span')
      startTime.className = 'skein-event-time'
      startTime.textContent = start.time
      date.append(startDay, startTime)
      const body = document.createElement('div')
      body.className = 'skein-event-body'
      const title = document.createElement('span')
      title.className = 'skein-event-title'
      title.textContent = event.title
      const meta = document.createElement('span')
      meta.className = 'skein-event-meta'
      const end = event.end ? dateParts(event.end) : null
      const pieces = [
        end ? `${start.full} – ${end.time}` : start.full,
        ...(event.location ? [event.location] : []),
      ]
      meta.textContent = pieces.join(' · ')
      body.append(title, meta)
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'skein-event-delete'
      remove.textContent = '✕'
      remove.setAttribute('aria-label', `删除日程：${event.title}`)
      remove.addEventListener('click', () => {
        void this.remove(event.id)
      })
      item.append(date, body, remove)
      list.append(item)
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    this.overlay?.close()
    await this.saveChain.catch(() => undefined)
  }
}

export const name = 'schedule'
export const inject = ['storage', 'commands', 'screen']

export async function apply(ctx: Context): Promise<void> {
  const service = new ScheduleServiceImpl(ctx, ctx.storage, ctx.screen)
  await service.init()

  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'schedule', name: 'open' },
      () => service.open(),
      { label: '日程', icon: '◷', placement: 'topbar', order: 70, description: '日程管理' },
    ),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'schedule', name: 'add' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.title !== 'string' || typeof record.start !== 'string') {
        throw new Error('schedule.add 需要 { title, start }')
      }
      const end = typeof record.end === 'string' ? record.end : undefined
      const location = typeof record.location === 'string' ? record.location : undefined
      await service.add({
        title: record.title,
        start: record.start,
        ...(end ? { end } : {}),
        ...(location ? { location } : {}),
      })
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'schedule', name: 'remove' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      if (typeof record.id !== 'string') throw new Error('schedule.remove 需要 { id }')
      await service.remove(record.id)
    }),
  )

  ctx.inject(['status'], (sub) => {
    sub.effect(() =>
      sub.status.register({
        id: 'schedule',
        label: '日程',
        description: '下一项即将到来的日程，点击打开日程面板',
        order: 40,
        render: () => {
          const element = document.createElement('button')
          element.type = 'button'
          element.className = 'skein-status-chip'
          const dot = document.createElement('span')
          dot.className = 'skein-status-dot'
          const text = document.createElement('span')
          element.append(dot, text)
          const update = (): void => {
            const next = service.upcoming(1)[0]
            if (!next) {
              text.textContent = '没有日程'
              element.title = '打开日程面板'
              element.classList.remove('skein-status-warning')
            } else {
              const date = new Date(next.start)
              const today = new Date()
              const sameDay =
                date.getFullYear() === today.getFullYear() &&
                date.getMonth() === today.getMonth() &&
                date.getDate() === today.getDate()
              const day = sameDay
                ? '今天'
                : `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`
              const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
              text.textContent = `${day} ${time} ${next.title}`
              element.title = `下一项日程：${next.title}`
              const soon = date.getTime() - Date.now() < 60 * 60 * 1000
              element.classList.toggle('skein-status-warning', soon)
            }
          }
          element.addEventListener('click', () => service.open())
          const unsubscribe = service.subscribe(update)
          update()
          return {
            element,
            update,
            dispose: () => {
              unsubscribe()
            },
          }
        },
      }),
    )
  })

  ctx.effect(() => () => {
    void service.dispose()
  })
}

export default { name, inject, apply }
