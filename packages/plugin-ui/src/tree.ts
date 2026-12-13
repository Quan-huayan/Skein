import type { Node, RoleAdapter, RoleName, WorkspaceDoc } from '@skein/protocol'
import { ROLE } from './vocab.js'

export interface ProjectedNode {
  id: string
  type: string
  role: RoleName
  node: Node
  parentId: string | null
  children: ProjectedNode[]
  adapter: RoleAdapter | null
  /** 缺插件或角色解析不到时为 true；渲染成占位，doc 不动。 */
  missing: boolean
}

export interface RoleMissing {
  node: string
  type: string
  role: RoleName
}

const roleKey = (type: string, role: RoleName): string => `${type}\u0000${role}`

export class Registry {
  private readonly itemTypes = new Map<string, { supports: RoleName[] }>()
  private readonly roles = new Map<string, RoleAdapter>()
  readonly placeholder: RoleAdapter

  constructor(placeholder: RoleAdapter) {
    this.placeholder = placeholder
  }

  registerItemType(type: string, spec: { supports: RoleName[] }): () => void {
    if (!type) throw new Error('item type 不能为空')
    if (this.itemTypes.has(type)) throw new Error(`item type 重复注册：${type}`)
    this.itemTypes.set(type, { supports: [...spec.supports] })
    return () => this.itemTypes.delete(type)
  }

  registerRole(type: string, role: RoleName, adapter: RoleAdapter): () => void {
    const key = roleKey(type, role)
    if (this.roles.has(key)) throw new Error(`角色重复注册：(${type}, ${role})`)
    this.roles.set(key, adapter)
    return () => this.roles.delete(key)
  }

  supports(type: string, role: RoleName): boolean {
    return this.itemTypes.get(type)?.supports.includes(role) ?? false
  }

  adapter(type: string, role: RoleName): RoleAdapter | null {
    return this.roles.get(roleKey(type, role)) ?? null
  }

  itemType(type: string): { supports: RoleName[] } | undefined {
    return this.itemTypes.get(type)
  }
}

/** `role = first r in parent.accept where node.type.supports(r)`。 */
export function resolveChildRole(
  parent: RoleAdapter | null,
  childType: string,
  registry: Registry,
): RoleName {
  for (const role of parent?.accept ?? []) {
    if (registry.supports(childType, role)) return role
  }
  return ROLE.placeholder
}

export function projectFrom(
  doc: WorkspaceDoc,
  rootId: string,
  rootRole: RoleName,
  registry: Registry,
  onMissing: (missing: RoleMissing) => void,
): ProjectedNode | null {
  const build = (id: string, role: RoleName, parentId: string | null): ProjectedNode | null => {
    const node = doc.nodes[id]
    if (!node) return null
    const resolved = role
    const adapter = registry.adapter(node.type, resolved)
    const missing = adapter === null
    const effectiveAdapter = adapter ?? registry.placeholder
    const children = effectiveAdapter.layout
      ? (node.children ?? [])
          .map((childId) => {
            const child = doc.nodes[childId]
            if (!child) return null
            const childRole = resolveChildRole(effectiveAdapter, child.type, registry)
            return build(childId, childRole, id)
          })
          .filter((child): child is ProjectedNode => child !== null)
      : []

    if (missing) onMissing({ node: id, type: node.type, role: resolved })

    return {
      id,
      type: node.type,
      role: resolved,
      node,
      parentId,
      children,
      adapter: effectiveAdapter,
      missing,
    }
  }

  const root = doc.nodes[rootId]
  if (!root) return null
  const rootAdapter = registry.adapter(root.type, rootRole)
  if (!rootAdapter) onMissing({ node: root.id, type: root.type, role: rootRole })
  const built = build(rootId, rootRole, null)
  if (built) built.missing = rootAdapter === null
  return built
}

export function project(
  doc: WorkspaceDoc,
  registry: Registry,
  onMissing: (missing: RoleMissing) => void,
): ProjectedNode | null {
  return projectFrom(doc, doc.root, ROLE.canvas, registry, onMissing)
}

export function walk(node: ProjectedNode, visit: (node: ProjectedNode) => void): void {
  visit(node)
  for (const child of node.children) walk(child, visit)
}

export function findNode(node: ProjectedNode, id: string): ProjectedNode | null {
  if (node.id === id) return node
  for (const child of node.children) {
    const found = findNode(child, id)
    if (found) return found
  }
  return null
}
