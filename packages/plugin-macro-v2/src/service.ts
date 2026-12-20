import type { CommandContribution, CommandRef, Commands, Node, NodeData, NodeRecord, Screen, Storage } from '@skein/protocol'
import type { Context } from 'cordis'
import { Service } from 'cordis'
import type { NoteService } from '@skein/plugin-note'
import {
  normalizeSteps,
  type MacroDocument,
  type MacroNodeInfo,
  type MacroService,
  type MacroState,
  type MacroStep,
  type MacroTemplate,
  type MacroUpdate,
} from '@skein/plugin-macro/service'

export const MACRO_OWNER = 'macro'
export const MACRO_FILE = '.skein/macros.json'

export interface MacroNodeData extends Record<string, unknown> {
  kind: 'macro'
  name: string
  description?: string
  steps: MacroStep[]
}

export interface CommandNodeData extends Record<string, unknown> {
  kind: 'command'
  command: CommandRef
  label?: string
  icon?: string
  description?: string
  order?: number
}

export type MacroNodeRecordData = MacroNodeData | CommandNodeData

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const randomId = (): string => globalThis.crypto.randomUUID().slice(0, 8)
const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

export const readMacroData = (record: NodeRecord | null): MacroNodeData | null => {
  if (!record || record.owner !== MACRO_OWNER) return null
  const data = asRecord(record.data)
  if (data.kind !== 'macro') return null
  const name = asString(data.name) ?? '未命名宏'
  const description = asString(data.description)
  return {
    kind: 'macro',
    name,
    ...(description ? { description } : {}),
    steps: normalizeSteps(data.steps),
  }
}

export const readCommandData = (record: NodeRecord | null): CommandNodeData | null => {
  if (!record || record.owner !== MACRO_OWNER) return null
  const data = asRecord(record.data)
  if (data.kind !== 'command') return null
  const command = asRecord(data.command)
  const plugin = asString(command.plugin)
  const name = asString(command.name)
  if (!plugin || !name) return null
  const label = asString(data.label)
  const icon = asString(data.icon)
  const description = asString(data.description)
  const order = typeof data.order === 'number' && Number.isFinite(data.order) ? data.order : undefined
  return {
    kind: 'command',
    command: {
      plugin,
      name,
      ...(command.args === undefined ? {} : { args: command.args }),
    },
    ...(label ? { label } : {}),
    ...(icon ? { icon } : {}),
    ...(description ? { description } : {}),
    ...(order === undefined ? {} : { order }),
  }
}

const readTemplates = (bytes: Uint8Array): MacroTemplate[] => {
  try {
    const parsed = JSON.parse(decoder.decode(bytes)) as { templates?: unknown }
    if (!Array.isArray(parsed.templates)) return []
    return parsed.templates.flatMap((raw) => {
      const template = asRecord(raw)
      const id = asString(template.id)
      const name = asString(template.name)
      if (!id || !name) return []
      const description = asString(template.description)
      return [
        {
          id,
          name,
          ...(description ? { description } : {}),
          steps: normalizeSteps(template.steps),
          createdAt: asString(template.createdAt) ?? new Date().toISOString(),
          updatedAt: asString(template.updatedAt) ?? new Date().toISOString(),
        },
      ]
    })
  } catch {
    return []
  }
}

const localParts = (): { date: string; time: string; datetime: string } => {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`
  return { date, time, datetime: `${date} ${time}` }
}

const fillVariables = (text: string, title: string): string => {
  const { date, time, datetime } = localParts()
  return text.replace(/\{\{\s*(date|time|datetime|title)\s*\}\}/g, (_match, key: string) => {
    if (key === 'date') return date
    if (key === 'time') return time
    if (key === 'datetime') return datetime
    return title
  })
}

export interface MacroWorkbench {
  place(nodeId: string, options?: { x?: number; y?: number }): unknown
  items(): Array<{ node: string; x: number; y: number }>
}

/**
 * v2 宏服务：命令节点和宏节点都是 owner `macro` 的普通 NodeRecord。
 * 不依赖 Workspace / UI；循环、模板与变量替换沿用旧宏的语义。
 */
export class MacroV2ServiceImpl extends Service implements MacroService {
  private templateList: MacroTemplate[] = []
  private readonly running = new Set<string>()
  private saveChain: Promise<void> = Promise.resolve()
  private readonly providerCtx: Context
  private workbench: MacroWorkbench | undefined

  constructor(
    ctx: Context,
    private readonly storage: Storage,
    private readonly commands: Commands,
    private readonly notes: NoteService,
    private readonly screen: Screen,
  ) {
    super(ctx, 'macro')
    this.providerCtx = ctx
  }

  setWorkbench(workbench: MacroWorkbench | undefined): void {
    this.workbench = workbench
  }

  async init(): Promise<void> {
    const file = await this.storage.read(MACRO_FILE).catch(() => null)
    this.templateList = file ? readTemplates(file.bytes) : []
  }

  private place(id: string): void {
    this.workbench?.place(id)
  }

  functionalNodes(): MacroNodeInfo[] {
    const nodes: MacroNodeInfo[] = []
    for (const record of this.providerCtx.nodes.list(MACRO_OWNER)) {
      const macro = readMacroData(record)
      if (macro) {
        nodes.push({
          id: record.id,
          type: 'macro',
          label: macro.name,
          ...(macro.description ? { description: macro.description } : {}),
          steps: macro.steps.length,
        })
        continue
      }
      const command = readCommandData(record)
      if (!command) continue
      nodes.push({
        id: record.id,
        type: 'command',
        label: command.label ?? command.command.name,
        ...(command.description ? { description: command.description } : {}),
        steps: 0,
      })
    }
    return nodes.sort((a, b) => a.type.localeCompare(b.type) || a.label.localeCompare(b.label))
  }

  getMacro(id: string): MacroDocument | null {
    const record = this.providerCtx.nodes.get(id)
    const macro = readMacroData(record)
    if (!macro) return null
    return {
      name: macro.name,
      ...(macro.description ? { description: macro.description } : {}),
      steps: macro.steps,
    }
  }

  templates(): MacroTemplate[] {
    return this.templateList.map((template) => ({
      ...template,
      steps: normalizeSteps(template.steps),
    }))
  }

  async createMacro(name = '新宏', steps?: MacroStep[], description?: string): Promise<Node> {
    const title = name.trim() || '新宏'
    const data: MacroNodeData = {
      kind: 'macro',
      name: title,
      ...(description?.trim() ? { description: description.trim() } : {}),
      steps: normalizeSteps(steps ?? []),
    }
    const record = this.providerCtx.nodes.spawn(MACRO_OWNER, data as unknown as NodeData)
    this.place(record.id)
    return record as unknown as Node
  }

  async updateMacro(id: string, update: MacroUpdate): Promise<Node> {
    const record = this.providerCtx.nodes.get(id)
    const current = readMacroData(record)
    if (!current) throw new Error(`宏节点不存在：${id}`)
    const name = update.name === undefined ? current.name : update.name.trim()
    if (!name) throw new Error('宏名称不能为空')
    const description =
      update.description === undefined ? current.description : update.description.trim() || undefined
    const steps = update.steps === undefined ? current.steps : normalizeSteps(update.steps)
    const data: MacroNodeData = {
      kind: 'macro',
      name,
      ...(description ? { description } : {}),
      steps,
    }
    const next = this.providerCtx.nodes.update(id, MACRO_OWNER, data as unknown as NodeData)
    return next as unknown as Node
  }

  async cloneNode(id: string): Promise<Node | null> {
    const source = this.providerCtx.nodes.get(id)
    if (!source || source.owner !== MACRO_OWNER) return null
    const data = JSON.parse(JSON.stringify(source.data)) as NodeData
    if (readMacroData(source) === null && readCommandData(source) === null) return null
    const copy = this.providerCtx.nodes.spawn(MACRO_OWNER, data)
    const item = this.workbench?.items().find((candidate) => candidate.node === id)
    if (item) this.workbench?.place(copy.id, { x: item.x + 28, y: item.y + 28 })
    else this.place(copy.id)
    return copy as unknown as Node
  }

  async placeCommand(ref: CommandRef, contribution?: CommandContribution): Promise<Node> {
    const exists = this.commands.list().some((entry) => entry.plugin === ref.plugin && entry.name === ref.name)
    if (!exists) throw new Error(`命令不存在：${ref.plugin}/${ref.name}`)
    const data: CommandNodeData = {
      kind: 'command',
      command: {
        plugin: ref.plugin,
        name: ref.name,
        ...(ref.args === undefined ? {} : { args: ref.args }),
      },
      label: contribution?.label ?? ref.name,
      ...(contribution?.icon ? { icon: contribution.icon } : {}),
      ...(contribution?.description ? { description: contribution.description } : {}),
      ...(contribution?.order !== undefined ? { order: contribution.order } : {}),
    }
    const record = this.providerCtx.nodes.spawn(MACRO_OWNER, data as unknown as NodeData)
    this.place(record.id)
    return record as unknown as Node
  }

  async runNode(id: string): Promise<void> {
    const record = this.providerCtx.nodes.get(id)
    if (!record || record.owner !== MACRO_OWNER) throw new Error(`节点不存在：${id}`)
    const command = readCommandData(record)
    if (command) {
      await this.commands.run(command.command)
      return
    }
    const macro = readMacroData(record)
    if (macro) {
      await this.runMacro(record.id, macro)
      return
    }
    throw new Error('只有命令节点或宏节点可以运行')
  }

  private async runMacro(id: string, macro: MacroNodeData): Promise<void> {
    if (this.running.has(id)) throw new Error('这个宏已经在运行')
    if (macro.steps.length === 0) {
      this.screen.toast(`宏「${macro.name}」还没有步骤`)
      return
    }
    this.running.add(id)
    try {
      for (const step of macro.steps) {
        if (step.kind === 'command') {
          await this.commands.run(step.command)
          continue
        }
        const title = fillVariables(step.title, step.title).trim() || '未命名笔记'
        const source = fillVariables(step.source ?? `# ${title}\n\n`, title)
        const created = await this.notes.create({ title, source })
        if (step.open) {
          await this.commands.run({ plugin: 'text', name: 'open', args: { id: created.id } })
        }
      }
      this.screen.toast(`宏「${macro.name}」完成`)
    } catch (error) {
      this.providerCtx.logger.warn(`宏 ${macro.name} 执行失败：${String(error)}`)
      this.screen.toast(`宏「${macro.name}」失败：${error instanceof Error ? error.message : String(error)}`)
      throw error
    } finally {
      this.running.delete(id)
    }
  }

  private async saveTemplates(): Promise<void> {
    const bytes = encoder.encode(`${JSON.stringify({ version: 1, templates: this.templateList }, null, 2)}\n`)
    const run = this.saveChain.then(() => this.storage.write(MACRO_FILE, bytes).then(() => undefined))
    this.saveChain = run.catch(() => undefined)
    await run
  }

  async saveTemplate(id: string, name?: string): Promise<MacroTemplate> {
    const macro = this.getMacro(id)
    if (!macro) throw new Error(`宏节点不存在：${id}`)
    const title = (name ?? macro.name).trim() || macro.name
    const now = new Date().toISOString()
    const existing = this.templateList.find((template) => template.name === title)
    const template: MacroTemplate = existing
      ? {
          ...existing,
          name: title,
          ...(macro.description ? { description: macro.description } : {}),
          steps: normalizeSteps(macro.steps),
          updatedAt: now,
        }
      : {
          id: `macro-template-${randomId()}`,
          name: title,
          ...(macro.description ? { description: macro.description } : {}),
          steps: normalizeSteps(macro.steps),
          createdAt: now,
          updatedAt: now,
        }
    this.templateList = [...this.templateList.filter((entry) => entry.id !== template.id), template]
    await this.saveTemplates()
    return template
  }

  async removeTemplate(id: string): Promise<boolean> {
    const next = this.templateList.filter((template) => template.id !== id)
    if (next.length === this.templateList.length) return false
    this.templateList = next
    await this.saveTemplates()
    return true
  }

  async createFromTemplate(templateId: string, name?: string): Promise<Node | null> {
    const template = this.templateList.find((entry) => entry.id === templateId)
    if (!template) return null
    return this.createMacro(name?.trim() || template.name, normalizeSteps(template.steps), template.description)
  }

  async dispose(): Promise<void> {
    this.running.clear()
    await this.saveChain.catch(() => undefined)
  }
}

export type { MacroState }
