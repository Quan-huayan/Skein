import type { CommandContribution, CommandRef, NodeRecord } from '@skein/protocol'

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
  createMacro(name?: string, steps?: MacroStep[], description?: string): Promise<NodeRecord>
  updateMacro(id: string, update: MacroUpdate): Promise<NodeRecord>
  cloneNode(id: string): Promise<NodeRecord | null>
  runNode(id: string): Promise<void>
  saveTemplate(id: string, name?: string): Promise<MacroTemplate>
  removeTemplate(id: string): Promise<boolean>
  createFromTemplate(templateId: string, name?: string): Promise<NodeRecord | null>
  placeCommand(ref: CommandRef, contribution?: CommandContribution): Promise<NodeRecord>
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
