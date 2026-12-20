import { Service, type Context } from 'cordis'
import type {
  CommandContribution,
  CommandRef,
  Commands,
  Node,
  Screen,
  Storage,
  UI,
  Workspace,
} from '@skein/protocol'
import type { NoteHost } from '@skein/plugin-text'

export interface MacroStepCommand {
  id: string
  kind: 'command'
  command: CommandRef
  label?: string
}

export interface MacroStepNote {
  id: string
  kind: 'note'
  title: string
  source?: string
  open?: boolean
}

export type MacroStep = MacroStepCommand | MacroStepNote

export interface MacroState {
  description?: string
  steps: MacroStep[]
}

export interface MacroTemplate {
  id: string
  name: string
  description?: string
  steps: MacroStep[]
  createdAt: string
  updatedAt: string
}

export interface MacroNodeInfo {
  id: string
  type: 'command' | 'macro'
  label: string
  description?: string
  steps: number
}

export interface MacroDocument {
  name: string
  description?: string
  steps: MacroStep[]
}

export interface MacroUpdate {
  name?: string
  description?: string
  steps?: unknown
}

export interface MacroService {
  functionalNodes(): MacroNodeInfo[]
  getMacro(id: string): MacroDocument | null
  templates(): MacroTemplate[]
  createMacro(name?: string, steps?: MacroStep[], description?: string): Promise<Node>
  updateMacro(id: string, update: MacroUpdate): Promise<Node>
  cloneNode(id: string): Promise<Node | null>
  runNode(id: string): Promise<void>
  saveTemplate(id: string, name?: string): Promise<MacroTemplate>
  removeTemplate(id: string): Promise<boolean>
  createFromTemplate(templateId: string, name?: string): Promise<Node | null>
  placeCommand(ref: CommandRef, contribution?: CommandContribution): Promise<Node>
}

declare module 'cordis' {
  interface Context {
    macro: MacroService
  }
}

const FILE = '.skein/macros.json'
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const randomId = (): string => globalThis.crypto.randomUUID().slice(0, 8)

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

const stepId = (): string => `step-${randomId()}`

const normalizeCommand = (raw: unknown): MacroStepCommand | null => {
  const step = asRecord(raw)
  const command = asRecord(step.command)
  const plugin = asString(command.plugin)
  const name = asString(command.name)
  if (!plugin || !name) return null
  const label = asString(step.label)
  return {
    id: asString(step.id) ?? stepId(),
    kind: 'command',
    command: {
      plugin,
      name,
      ...(command.args === undefined ? {} : { args: command.args }),
    },
    ...(label ? { label } : {}),
  }
}

const normalizeStep = (raw: unknown): MacroStep | null => {
  const step = asRecord(raw)
  if (step.kind === 'command') return normalizeCommand(raw)
  if (step.kind === 'note') {
    const title = asString(step.title) ?? '未命名笔记'
    return {
      id: asString(step.id) ?? stepId(),
      kind: 'note',
      title,
      ...(typeof step.source === 'string' ? { source: step.source } : {}),
      ...(step.open === true ? { open: true } : {}),
    }
  }
  return null
}

export const normalizeSteps = (raw: unknown): MacroStep[] =>
  Array.isArray(raw)
    ? raw.map(normalizeStep).filter((step): step is MacroStep => step !== null)
    : []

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
      return [{
        id,
        name,
        ...(description ? { description } : {}),
        steps: normalizeSteps(template.steps),
        createdAt: asString(template.createdAt) ?? new Date().toISOString(),
        updatedAt: asString(template.updatedAt) ?? new Date().toISOString(),
      }]
    })
  } catch {
    return []
  }
}

const stateOf = (node: Node): MacroState => {
  const state = asRecord(node.state?.macro)
  const description = asString(state.description)
  return {
    ...(description ? { description } : {}),
    steps: normalizeSteps(state.steps),
  }
}

const macroLabel = (node: Node): string => node.label?.trim() || '未命名宏'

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

/**
 * 宏：doc 里的 macro 节点是一份可复用工作流，节点 label 是名字，state.macro.steps
 * 是有序动作。命令步骤调用任意命令（包括功能节点克隆出来的命令），笔记步骤按
 * Markdown 模板新建一篇笔记节点；模板文件让宏在 vault 里可复制、可重建。
 */
export class MacroServiceImpl extends Service implements MacroService {
  private templateList: MacroTemplate[] = []
  private readonly running = new Set<string>()
  private saveChain: Promise<void> = Promise.resolve()
  private readonly providerCtx: Context

  constructor(
    ctx: Context,
    private readonly storage: Storage,
    private readonly commands: Commands,
    private readonly notes: NoteHost,
    private readonly workspace: Workspace,
    private readonly ui: UI,
    private readonly screen: Screen,
  ) {
    super(ctx, 'macro')
    this.providerCtx = ctx
  }

  async init(): Promise<void> {
    const file = await this.storage.read(FILE).catch(() => null)
    this.templateList = file ? readTemplates(file.bytes) : []
  }

  functionalNodes(): MacroNodeInfo[] {
    const nodes: MacroNodeInfo[] = []
    for (const node of Object.values(this.workspace.doc().nodes)) {
      if (node.type !== 'command' && node.type !== 'macro') continue
      const state = asRecord(node.state)
      const command = asRecord(state.command)
      const macro = asRecord(state.macro)
      const label =
        node.type === 'macro'
          ? macroLabel(node)
          : asString(command.label) ?? (node.ref && 'name' in node.ref ? String(node.ref.name) : node.type)
      const description = asString(node.type === 'macro' ? macro.description : command.description)
      nodes.push({
        id: node.id,
        type: node.type,
        label,
        ...(description ? { description } : {}),
        steps: node.type === 'macro' ? normalizeSteps(macro.steps).length : 0,
      })
    }
    return nodes.sort((a, b) => a.type.localeCompare(b.type) || a.label.localeCompare(b.label))
  }

  getMacro(id: string): MacroDocument | null {
    const node = this.workspace.doc().nodes[id]
    if (!node || node.type !== 'macro') return null
    const state = stateOf(node)
    return {
      name: macroLabel(node),
      ...(state.description ? { description: state.description } : {}),
      steps: state.steps,
    }
  }

  templates(): MacroTemplate[] {
    return this.templateList.map((template) => ({
      ...template,
      steps: normalizeSteps(template.steps),
    }))
  }

  private nextPlacement(w: number, h: number): { x: number; y: number; w: number; h: number } {
    const doc = this.workspace.doc()
    let base = { x: 80, y: 80 }
    try {
      const view = this.ui.box(doc.root)
      const camera = this.ui.camera(doc.root)
      if (view.w > 0 && view.h > 0) {
        base = {
          x: Math.round((view.w / 2 - camera.x) / camera.zoom - w / 2),
          y: Math.round((view.h / 2 - camera.y) / camera.zoom - h / 2),
        }
      }
    } catch {
      // headless：落在默认网格。
    }
    const occupied = Object.values(doc.nodes)
      .map((node) => node.placement)
      .filter((box): box is NonNullable<typeof box> => box !== undefined)
    const overlaps = (x: number, y: number): boolean =>
      occupied.some(
        (box) => x < box.x + box.w + 16 && x + w + 16 > box.x && y < box.y + box.h + 16 && y + h + 16 > box.y,
      )
    let candidate = base
    for (let step = 0; step < 40; step += 1) {
      const x = Math.round(base.x + (step % 5) * (w + 24))
      const y = Math.round(base.y + Math.floor(step / 5) * (h + 24))
      candidate = { x, y }
      if (!overlaps(x, y)) break
    }
    return { x: candidate.x, y: candidate.y, w, h }
  }

  async createMacro(name = '新宏', steps?: MacroStep[], description?: string): Promise<Node> {
    const title = name.trim() || '新宏'
    const node: Node = {
      id: `macro-${randomId()}`,
      type: 'macro',
      label: title,
      placement: this.nextPlacement(260, 104),
      state: {
        macro: {
          steps: normalizeSteps(steps ?? []),
          ...(description?.trim() ? { description: description.trim() } : {}),
        },
      },
    }
    await this.workspace.apply({ op: 'place', node, parent: this.workspace.doc().root })
    return node
  }

  async updateMacro(id: string, update: MacroUpdate): Promise<Node> {
    const node = this.workspace.doc().nodes[id]
    if (!node || node.type !== 'macro') throw new Error(`宏节点不存在：${id}`)
    if (update.name !== undefined) {
      const name = update.name.trim()
      if (!name) throw new Error('宏名称不能为空')
      await this.workspace.apply({ op: 'setLabel', id, label: name })
    }
    if (update.steps !== undefined || update.description !== undefined) {
      const state = stateOf(this.workspace.doc().nodes[id] as Node)
      await this.workspace.apply({
        op: 'setState',
        id,
        role: 'macro',
        patch: {
          ...(update.steps === undefined ? { steps: state.steps } : { steps: normalizeSteps(update.steps) }),
          ...(update.description === undefined
            ? state.description ? { description: state.description } : {}
            : { description: update.description.trim() }),
        },
      })
    }
    return this.workspace.doc().nodes[id] as Node
  }

  private isScreenNode(id: string): boolean {
    const doc = this.workspace.doc()
    if (!doc.screenRoot) return false
    const seen = new Set<string>()
    const visit = (nodeId: string): boolean => {
      if (seen.has(nodeId)) return false
      seen.add(nodeId)
      if (nodeId === id) return true
      return (doc.nodes[nodeId]?.children ?? []).some(visit)
    }
    return visit(doc.screenRoot)
  }

  private parentOf(id: string): string | undefined {
    return Object.values(this.workspace.doc().nodes).find((node) => node.children?.includes(id))?.id
  }

  private commandSize(node: Node): { w: number; h: number } {
    return node.type === 'macro' ? { w: 260, h: 104 } : { w: 150, h: 40 }
  }

  async cloneNode(id: string): Promise<Node | null> {
    const doc = this.workspace.doc()
    const source = doc.nodes[id]
    if (!source || (source.type !== 'command' && source.type !== 'macro')) return null
    const parentId = this.parentOf(id)
    const targetParent = parentId && !this.isScreenNode(parentId) ? parentId : doc.root
    const size = this.commandSize(source)
    const placement = source.placement
      ? { ...source.placement, x: source.placement.x + 28, y: source.placement.y + 28 }
      : this.nextPlacement(size.w, size.h)
    const copy: Node = {
      id: `${source.type}-clone-${randomId()}`,
      type: source.type,
      ...(source.label !== undefined ? { label: source.label } : {}),
      ...(source.ref !== undefined
        ? { ref: JSON.parse(JSON.stringify(source.ref)) as NonNullable<Node['ref']> }
        : {}),
      ...(source.state !== undefined
        ? { state: JSON.parse(JSON.stringify(source.state)) as NonNullable<Node['state']> }
        : {}),
      placement,
    }
    await this.workspace.apply({ op: 'place', node: copy, parent: targetParent })
    return copy
  }

  async placeCommand(ref: CommandRef, contribution?: CommandContribution): Promise<Node> {
    const exists = this.commands.list().some((entry) => entry.plugin === ref.plugin && entry.name === ref.name)
    if (!exists) throw new Error(`命令不存在：${ref.plugin}/${ref.name}`)
    let id = `command-${ref.plugin}-${ref.name}-${randomId()}`
    while (this.workspace.doc().nodes[id]) id = `command-${ref.plugin}-${ref.name}-${randomId()}`
    const node: Node = {
      id,
      type: 'command',
      ref: JSON.parse(JSON.stringify(ref)) as CommandRef,
      state: {
        command: {
          label: contribution?.label ?? ref.name,
          ...(contribution?.icon ? { icon: contribution.icon } : {}),
          ...(contribution?.description ? { description: contribution.description } : {}),
          ...(contribution?.order !== undefined ? { order: contribution.order } : {}),
        },
      },
      placement: this.nextPlacement(150, 40),
    }
    await this.workspace.apply({ op: 'place', node, parent: this.workspace.doc().root })
    return node
  }

  async runNode(id: string): Promise<void> {
    const node = this.workspace.doc().nodes[id]
    if (!node) throw new Error(`节点不存在：${id}`)
    if (node.type === 'macro') {
      await this.runMacro(id)
      return
    }
    if (node.type === 'command' && node.ref && 'plugin' in node.ref && 'name' in node.ref) {
      await this.commands.run(node.ref)
      return
    }
    throw new Error('只有命令节点或宏节点可以运行')
  }

  private async runMacro(id: string): Promise<void> {
    if (this.running.has(id)) throw new Error('这个宏已经在运行')
    const node = this.workspace.doc().nodes[id]
    if (!node || node.type !== 'macro') throw new Error(`宏节点不存在：${id}`)
    const name = macroLabel(node)
    const steps = stateOf(node).steps
    if (steps.length === 0) {
      this.screen.toast(`宏「${name}」还没有步骤`)
      return
    }
    this.running.add(id)
    try {
      for (const step of steps) {
        if (step.kind === 'command') {
          await this.commands.run(step.command)
          continue
        }
        const titleTemplate = fillVariables(step.title, step.title)
        const title = titleTemplate.trim() || '未命名笔记'
        const source = fillVariables(step.source ?? `# ${title}\n\n`, title)
        const created = await this.notes.create({ title, source })
        if (step.open) {
          await this.commands.run({ plugin: 'text', name: 'open', args: { id: created.id } })
        }
      }
      this.screen.toast(`宏「${name}」完成`)
    } catch (error) {
      this.providerCtx.logger.warn(`宏 ${name} 执行失败：${String(error)}`)
      this.screen.toast(`宏「${name}」失败：${error instanceof Error ? error.message : String(error)}`)
      throw error
    } finally {
      this.running.delete(id)
    }
  }

  private async saveTemplates(): Promise<void> {
    const bytes = encoder.encode(`${JSON.stringify({ version: 1, templates: this.templateList }, null, 2)}\n`)
    const run = this.saveChain.then(() => this.storage.write(FILE, bytes).then(() => undefined))
    this.saveChain = run.catch(() => undefined)
    await run
  }

  async saveTemplate(id: string, name?: string): Promise<MacroTemplate> {
    const node = this.workspace.doc().nodes[id]
    if (!node || node.type !== 'macro') throw new Error(`宏节点不存在：${id}`)
    const title = (name ?? macroLabel(node)).trim() || macroLabel(node)
    const state = stateOf(node)
    const now = new Date().toISOString()
    const existing = this.templateList.find((template) => template.name === title)
    const template: MacroTemplate = existing
      ? {
          ...existing,
          name: title,
          ...(state.description ? { description: state.description } : {}),
          steps: normalizeSteps(state.steps),
          updatedAt: now,
        }
      : {
          id: `macro-template-${randomId()}`,
          name: title,
          ...(state.description ? { description: state.description } : {}),
          steps: normalizeSteps(state.steps),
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

export const MACRO_FILE = FILE
