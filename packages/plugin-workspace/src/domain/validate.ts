import type { DocError, Node, Result, WorkspaceDoc } from '@skein/protocol'

const fail = (code: DocError['code'], message: string, nodeId?: string): Result<never, DocError> => ({
  ok: false,
  error: nodeId === undefined ? { code, message } : { code, message, nodeId },
})

const finite = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value)

/**
 * doc 是树：单根、无环、每个节点只有一个父；ref 与 children 互斥。
 * 加载与 apply 后都可以跑一遍；派生层坏了不该让 doc 跟着坏。
 */
export function validate(doc: WorkspaceDoc): Result<WorkspaceDoc, DocError> {
  if (!doc || typeof doc !== 'object') return fail('invalid_doc', 'doc 不是对象')
  if (!finite(doc.schema) || doc.schema < 1) return fail('schema', `非法 schema：${String(doc.schema)}`)
  if (!doc.nodes || typeof doc.nodes !== 'object') return fail('invalid_doc', 'doc.nodes 必须是对象')
  if (!doc.root || !doc.nodes[doc.root]) return fail('invalid_doc', `根节点不存在：${String(doc.root)}`)
  if (doc.screenRoot !== undefined) {
    if (!doc.nodes[doc.screenRoot]) return fail('invalid_doc', `screen 根节点不存在：${String(doc.screenRoot)}`)
    if (doc.screenRoot === doc.root) return fail('invalid_doc', 'world 根与 screen 根不能相同')
  }

  const nodes = doc.nodes
  const ids = new Set(Object.keys(nodes))
  const parentOf = new Map<string, string>()

  for (const [key, node] of Object.entries(nodes)) {
    if (!node || typeof node !== 'object') return fail('invalid_doc', `节点不是对象：${key}`, key)
    if (node.id !== key) return fail('invalid_doc', `节点 id 与键不一致：${key}`, key)
    if (typeof node.type !== 'string' || !node.type) return fail('invalid_node', `节点缺少 type：${key}`, key)
    const hasRef = node.ref !== undefined
    const hasChildren = node.children !== undefined
    const hasLabel = node.label !== undefined
    if ([hasRef, hasChildren, hasLabel].filter(Boolean).length !== 1) {
      return fail('invalid_node', `节点必须且只能有 ref / children / label 之一：${key}`, key)
    }
    if (hasLabel && (typeof node.label !== 'string' || node.label.trim() === '')) {
      return fail('invalid_node', `label 必须是非空字符串：${key}`, key)
    }
    if (node.placement) {
      const { x, y, w, h } = node.placement
      if (![x, y, w, h].every(finite) || w < 0 || h < 0) {
        return fail('invalid_node', `placement 含非法数值：${key}`, key)
      }
    }
    if (node.children) {
      const seen = new Set<string>()
      for (const child of node.children) {
        if (!ids.has(child)) return fail('invalid_doc', `子节点不存在：${child}`, key)
        if (seen.has(child)) return fail('invalid_doc', `子节点重复：${child}`, key)
        seen.add(child)
        if (parentOf.has(child)) return fail('invalid_doc', `节点有多个父节点：${child}`, child)
        parentOf.set(child, key)
      }
    }
  }

  const roots = doc.screenRoot === undefined ? [doc.root] : [doc.root, doc.screenRoot]
  for (const root of roots) {
    if (parentOf.has(root)) return fail('invalid_doc', `根节点有父节点：${root}`, root)
  }

  // 从两个根遍历：必须覆盖所有节点且无环；两棵树不能重叠。
  const visited = new Set<string>()
  const stack = [...roots]
  while (stack.length > 0) {
    const id = stack.pop()!
    if (visited.has(id)) return fail('invalid_doc', `环或重复访问：${id}`, id)
    visited.add(id)
    stack.push(...(nodes[id]?.children ?? []))
  }
  if (visited.size !== ids.size) {
    const orphan = [...ids].find((id) => !visited.has(id))
    return fail('invalid_doc', `存在不可达节点：${String(orphan)}`, orphan)
  }

  if (doc.edges !== undefined) {
    if (!Array.isArray(doc.edges)) return fail('invalid_doc', 'edges 必须是数组')
    const edgeIds = new Set<string>()
    const pairs = new Set<string>()
    for (const edge of doc.edges) {
      if (!edge || typeof edge !== 'object') return fail('invalid_doc', '连接不是对象')
      if (typeof edge.id !== 'string' || !edge.id) return fail('invalid_doc', '连接缺少 id')
      if (edgeIds.has(edge.id)) return fail('invalid_doc', `连接 id 重复：${edge.id}`)
      edgeIds.add(edge.id)
      if (!ids.has(edge.from)) return fail('invalid_doc', `连接起点不存在：${edge.from}`, edge.from)
      if (!ids.has(edge.to)) return fail('invalid_doc', `连接终点不存在：${edge.to}`, edge.to)
      if (edge.from === edge.to) return fail('invalid_doc', '连接不能指向自己', edge.from)
      const pair = `${edge.from}\u0000${edge.to}`
      if (pairs.has(pair)) return fail('invalid_doc', `重复连接：${edge.from} → ${edge.to}`)
      pairs.add(pair)
    }
  }

  return { ok: true, value: doc }
}

export function isContentNode(node: Node): boolean {
  return node.ref !== undefined || node.label !== undefined
}

export function isContainerNode(node: Node): boolean {
  return node.children !== undefined
}
