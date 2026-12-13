import type { Box, DocError, DocOp, Node, Result, WorkspaceDoc } from '@skein/protocol'

const ok = <T>(value: T): Result<T, never> => ({ ok: true, value })
const err = (code: DocError['code'], message: string, nodeId?: string): Result<never, DocError> => ({
  ok: false,
  error: nodeId === undefined ? { code, message } : { code, message, nodeId },
})

const hasRef = (node: Node): boolean => node.ref !== undefined
const hasChildren = (node: Node): boolean => node.children !== undefined
const hasLabel = (node: Node): boolean => node.label !== undefined
const contentFaces = (node: Node): number =>
  [hasRef(node), hasChildren(node), hasLabel(node)].filter(Boolean).length

const isDescendant = (nodes: Record<string, Node>, ancestor: string, candidate: string): boolean => {
  const stack = [...(nodes[ancestor]?.children ?? [])]
  const seen = new Set<string>()
  while (stack.length > 0) {
    const id = stack.pop()!
    if (id === candidate) return true
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...(nodes[id]?.children ?? []))
  }
  return false
}

const collectSubtree = (nodes: Record<string, Node>, id: string): string[] => {
  const result: string[] = []
  const stack = [id]
  while (stack.length > 0) {
    const current = stack.pop()!
    result.push(current)
    stack.push(...(nodes[current]?.children ?? []))
  }
  return result
}

const finiteBox = (box: Partial<Box>): boolean =>
  Object.entries(box).every(([key, value]) => {
    if (!['x', 'y', 'w', 'h'].includes(key)) return false
    return typeof value === 'number' && Number.isFinite(value) && (key === 'w' || key === 'h' ? value >= 0 : true)
  })

/**
 * 纯函数编辑：不改参数，返回新 doc；预期失败返回 Err，不 throw。
 *
 * 结构合法性在这里判；角色接受（not_accepted）在 ui/workspace 边界判，
 * 因为角色是 `(父角色, type)` 的派生，不是 doc 的事实。
 */
export function apply(doc: WorkspaceDoc, op: DocOp): Result<WorkspaceDoc, DocError> {
  const nodes = { ...doc.nodes }
  const root = doc.root

  switch (op.op) {
    case 'place': {
      if (nodes[op.node.id]) {
        return err('duplicate_id', `节点已存在：${op.node.id}`, op.node.id)
      }
      if (op.node.id === root || op.node.id === doc.screenRoot) {
        return err('duplicate_id', '不能覆盖根节点', op.node.id)
      }
      if (contentFaces(op.node) !== 1) {
        return err('invalid_node', '节点必须且只能有 ref / children / label 之一', op.node.id)
      }
      if (hasLabel(op.node) && !op.node.label?.trim()) {
        return err('invalid_node', 'label 不能为空', op.node.id)
      }
      if (op.node.children?.includes(op.node.id)) {
        return err('invalid_node', '节点不能以自己为子节点', op.node.id)
      }
      const parent = nodes[op.parent]
      if (!parent) return err('not_found', `父节点不存在：${op.parent}`, op.parent)
      if (hasRef(parent)) {
        return err('not_accepted', `内容节点不能容纳子节点：${op.parent}`, op.parent)
      }
      if (op.node.placement && !finiteBox(op.node.placement)) {
        return err('invalid_node', 'placement 含非法数值', op.node.id)
      }
      const children = [...(parent.children ?? [])]
      const index = op.index === undefined ? children.length : Math.max(0, Math.min(op.index, children.length))
      children.splice(index, 0, op.node.id)
      nodes[op.parent] = { ...parent, children }
      nodes[op.node.id] = op.placement === undefined
        ? op.node
        : { ...op.node, placement: op.placement }
      return ok({ ...doc, nodes })
    }

    case 'move': {
      if (op.id === root || op.id === doc.screenRoot) {
        return err('immutable_root', '根节点不能移动', op.id)
      }
      const node = nodes[op.id]
      if (!node) return err('not_found', `节点不存在：${op.id}`, op.id)
      if (op.placement && !finiteBox(op.placement)) {
        return err('invalid_node', 'placement 含非法数值', op.id)
      }
      const parent = nodes[op.parent]
      if (!parent) return err('not_found', `父节点不存在：${op.parent}`, op.parent)
      if (op.parent === op.id) return err('cycle', '节点不能移动到自己里面', op.id)
      if (isDescendant(nodes, op.id, op.parent)) {
        return err('cycle', '节点不能移动到自己的后代里', op.id)
      }
      if (hasRef(parent)) {
        return err('not_accepted', `内容节点不能容纳子节点：${op.parent}`, op.parent)
      }
      const oldParentId = Object.keys(nodes).find((id) => nodes[id]?.children?.includes(op.id))
      if (oldParentId === undefined) {
        return err('invalid_doc', `找不到节点的父节点：${op.id}`, op.id)
      }
      const oldParent = nodes[oldParentId]!
      if (oldParentId === op.parent) {
        // 同父移动：没给 index 就原地不动（拖动不应重排兄弟/z 序）。
        const children = [...(oldParent.children ?? [])]
        if (op.index !== undefined) {
          const from = children.indexOf(op.id)
          if (from >= 0) children.splice(from, 1)
          const index = Math.max(0, Math.min(op.index, children.length))
          children.splice(index, 0, op.id)
        }
        nodes[op.parent] = { ...oldParent, children }
      } else {
        nodes[oldParentId] = {
          ...oldParent,
          children: (oldParent.children ?? []).filter((id) => id !== op.id),
        }
        const nextParent = nodes[op.parent]!
        const children = [...(nextParent.children ?? [])]
        const index = op.index === undefined ? children.length : Math.max(0, Math.min(op.index, children.length))
        children.splice(index, 0, op.id)
        nodes[op.parent] = { ...nextParent, children }
      }
      if (op.placement) nodes[op.id] = { ...node, placement: op.placement }
      return ok({ ...doc, nodes })
    }

    case 'remove': {
      if (op.id === root || op.id === doc.screenRoot) {
        return err('immutable_root', '根节点不能删除', op.id)
      }
      if (!nodes[op.id]) return err('not_found', `节点不存在：${op.id}`, op.id)
      const parentId = Object.keys(nodes).find((id) => nodes[id]?.children?.includes(op.id))
      const removed = new Set(collectSubtree(nodes, op.id))
      for (const id of removed) delete nodes[id]
      if (parentId !== undefined) {
        const parent = nodes[parentId]!
        nodes[parentId] = { ...parent, children: (parent.children ?? []).filter((id) => id !== op.id) }
      }
      // 删节点时把它两端的连接一起删掉，不留悬空 edge。
      if (doc.edges === undefined) return ok({ ...doc, nodes })
      const edges = doc.edges.filter((edge) => !removed.has(edge.from) && !removed.has(edge.to))
      return ok({ ...doc, nodes, edges })
    }

    case 'setPlacement': {
      const node = nodes[op.id]
      if (!node) return err('not_found', `节点不存在：${op.id}`, op.id)
      if (op.box === null) {
        const { placement: _removed, ...rest } = node
        nodes[op.id] = rest
        return ok({ ...doc, nodes })
      }
      if (!finiteBox(op.box)) return err('invalid_node', 'placement 含非法数值', op.id)
      nodes[op.id] = { ...node, placement: { x: 0, y: 0, w: 0, h: 0, ...node.placement, ...op.box } }
      return ok({ ...doc, nodes })
    }

    case 'setLabel': {
      const node = nodes[op.id]
      if (!node) return err('not_found', `节点不存在：${op.id}`, op.id)
      if (!hasLabel(node)) return err('invalid_node', `节点没有 label 内容面：${op.id}`, op.id)
      if (!op.label.trim()) return err('invalid_node', 'label 不能为空', op.id)
      nodes[op.id] = { ...node, label: op.label }
      return ok({ ...doc, nodes })
    }

    case 'setState': {
      const node = nodes[op.id]
      if (!node) return err('not_found', `节点不存在：${op.id}`, op.id)
      const state = { ...(node.state ?? {}) }
      if (op.patch === null) {
        delete state[op.role]
      } else if (
        typeof op.patch === 'object' &&
        op.patch !== null &&
        !Array.isArray(op.patch) &&
        typeof state[op.role] === 'object' &&
        state[op.role] !== null &&
        !Array.isArray(state[op.role])
      ) {
        state[op.role] = { ...(state[op.role] as Record<string, unknown>), ...(op.patch as Record<string, unknown>) }
      } else {
        state[op.role] = op.patch
      }
      if (Object.keys(state).length === 0) {
        const { state: _empty, ...rest } = node
        nodes[op.id] = rest
      } else {
        nodes[op.id] = { ...node, state }
      }
      return ok({ ...doc, nodes })
    }

    case 'connect': {
      const { edge } = op
      if (typeof edge.id !== 'string' || !edge.id) {
        return err('invalid_node', '连接缺少 id')
      }
      if (!nodes[edge.from]) return err('not_found', `连接起点不存在：${edge.from}`, edge.from)
      if (!nodes[edge.to]) return err('not_found', `连接终点不存在：${edge.to}`, edge.to)
      if (edge.from === edge.to) return err('invalid_doc', '不能连接到自己', edge.from)
      const edges = doc.edges ?? []
      if (edges.some((candidate) => candidate.id === edge.id)) {
        return err('duplicate_id', `连接已存在：${edge.id}`)
      }
      if (edges.some((candidate) => candidate.from === edge.from && candidate.to === edge.to)) {
        return err('duplicate_id', `重复连接：${edge.from} → ${edge.to}`)
      }
      return ok({ ...doc, edges: [...edges, edge] })
    }

    case 'disconnect': {
      const edges = doc.edges ?? []
      if (!edges.some((edge) => edge.id === op.id)) {
        return err('not_found', `连接不存在：${op.id}`)
      }
      return ok({ ...doc, edges: edges.filter((edge) => edge.id !== op.id) })
    }

    default: {
      const exhausted: never = op
      return err('invalid_node', `未知操作：${JSON.stringify(exhausted)}`)
    }
  }
}
