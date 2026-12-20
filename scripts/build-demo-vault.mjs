#!/usr/bin/env node
/**
 * 生成演示 vault 的 workspace.json、.skein/ids.json 与 v2 .skein/nodes.json。
 *
 * 笔记正文是手写的 Markdown，本脚本只负责：
 *   - 给每篇笔记分配稳定的 UUID（同一份笔记重复生成结果不变）；
 *   - 按概念地图的坐标摆放卡片；
 *   - 生成「概念 → 连接短语 → 概念」的有向边。
 *
 * 用法：node scripts/build-demo-vault.mjs
 */
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const vault = join(root, 'vaults', 'calculus')
const notesDir = join(vault, 'notes')

const CANVAS = { w: 1440, h: 900 }
const CARD = { w: 260, h: 170 }
const CONCEPT = { w: 100, h: 100 }
const LINK = { w: 120, h: 34 }

/** 与 @skein/plugin-text 的 conceptNodeSize 保持一致。 */
function conceptNodeSize(title) {
  const weight = [...title].reduce(
    (total, char) => total + (/[\u4e00-\u9fff]/.test(char) ? 2 : 1),
    0,
  )
  if (weight <= 14) return { w: 100, h: 100 }
  return { w: Math.max(168, Math.min(320, weight * 7 + 40)), h: 48 }
}

const concepts = [
  { slug: 'calculus', x: 560, y: 380, form: 'card' },
  { slug: 'functions', x: 100, y: 250 },
  { slug: 'limits', x: 250, y: 380 },
  { slug: 'continuity', x: 180, y: 620 },
  { slug: 'epsilon-delta', x: 100, y: 500 },
  { slug: 'infinitesimal', x: 400, y: 470 },
  { slug: 'lhopital', x: 100, y: 720 },
  { slug: 'derivative', x: 560, y: 130 },
  { slug: 'rate-of-change', x: 300, y: 120 },
  { slug: 'tangent', x: 430, y: 270 },
  { slug: 'chain-rule', x: 700, y: 120 },
  { slug: 'mean-value-theorem', x: 780, y: 250 },
  { slug: 'differential', x: 430, y: 130 },
  { slug: 'integral', x: 560, y: 640 },
  { slug: 'riemann-sum', x: 300, y: 700 },
  { slug: 'definite-integral', x: 430, y: 590 },
  { slug: 'indefinite-integral', x: 430, y: 790 },
  { slug: 'ftc', x: 720, y: 790 },
  { slug: 'series', x: 920, y: 160 },
  { slug: 'taylor', x: 900, y: 300 },
  { slug: 'convergence', x: 1100, y: 250 },
  { slug: 'multivariable', x: 1030, y: 430 },
  { slug: 'partial-derivative', x: 1150, y: 560 },
  { slug: 'multiple-integral', x: 1180, y: 700 },
  { slug: 'vector-field', x: 1270, y: 420 },
  { slug: 'differential-equation', x: 870, y: 690 },
  { slug: 'modeling', x: 1020, y: 780 },
  { slug: 'optimization', x: 1050, y: 100 },
]

/**
 * 连接短语节点：`from → label → to`。位置默认取两端中心的中点，
 * 个别位于卡片顶边附近的连接显式覆盖，避免压住卡片。
 */
const links = [
  { id: 'link-foundation', label: '基础', from: 'calculus', to: 'limits' },
  {
    id: 'link-derivative',
    label: '核心工具',
    from: 'calculus',
    to: 'derivative',
    at: { x: 600, y: 320 },
  },
  { id: 'link-integral', label: '核心工具', from: 'calculus', to: 'integral' },
  {
    id: 'link-series',
    label: '无穷展开',
    from: 'calculus',
    to: 'series',
    at: { x: 720, y: 335 },
  },
  { id: 'link-multivariable', label: '推广到', from: 'calculus', to: 'multivariable' },
  { id: 'link-ode', label: '应用于', from: 'calculus', to: 'differential-equation' },
  { id: 'link-continuity', label: '保证', from: 'limits', to: 'continuity' },
  { id: 'link-tangent', label: '几何意义', from: 'derivative', to: 'tangent' },
  { id: 'link-riemann', label: '定义为', from: 'integral', to: 'riemann-sum' },
  { id: 'link-taylor', label: '展开为', from: 'series', to: 'taylor' },
]

/** 剩余的「概念 → 概念」直连边。 */
const directEdges = [
  ['calculus', 'functions'],
  ['limits', 'epsilon-delta'],
  ['limits', 'infinitesimal'],
  ['limits', 'lhopital'],
  ['derivative', 'rate-of-change'],
  ['derivative', 'chain-rule'],
  ['derivative', 'mean-value-theorem'],
  ['derivative', 'differential'],
  ['derivative', 'optimization'],
  ['integral', 'definite-integral'],
  ['integral', 'indefinite-integral'],
  ['integral', 'ftc'],
  ['series', 'convergence'],
  ['multivariable', 'partial-derivative'],
  ['multivariable', 'multiple-integral'],
  ['multivariable', 'vector-field'],
  ['differential-equation', 'modeling'],
]

function headingOf(source, file) {
  const match = /^#\s+(.+?)\s*$/m.exec(source)
  if (!match?.[1]) throw new Error(`${file} 缺少一级标题`)
  return match[1].trim()
}

function uuidFor(slug) {
  const hex = createHash('sha1').update(`skein/calculus/${slug}`).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

const overlap = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

async function main() {
  const files = (await readdir(notesDir)).filter((file) => file.endsWith('.md')).sort()
  const expected = concepts.map((concept) => `${concept.slug}.md`).sort()
  if (JSON.stringify(files) !== JSON.stringify(expected)) {
    throw new Error(`notes/ 与布局清单不一致：\n  实际 ${files.join(', ')}\n  期望 ${expected.join(', ')}`)
  }

  const notes = new Map()
  const titles = new Map()
  for (const concept of concepts) {
    const file = `${concept.slug}.md`
    const path = join(notesDir, file)
    const source = await readFile(path, 'utf8')
    const title = headingOf(source, file)
    if (titles.has(title)) throw new Error(`标题重复：${title}`)
    const form = concept.form ?? 'node'
    const size = form === 'card' ? CARD : conceptNodeSize(title)
    notes.set(concept.slug, {
      ...concept,
      form,
      file,
      title,
      id: uuidFor(concept.slug),
      box: { x: concept.x, y: concept.y, ...size },
    })
    titles.set(title, concept.slug)
  }

  const positions = new Map(concepts.map((concept) => [concept.slug, notes.get(concept.slug).box]))
  const linkNodes = links.map((link) => {
    const from = positions.get(link.from)
    const to = positions.get(link.to)
    const at = link.at ?? {
      x: (from.x + from.w / 2 + to.x + to.w / 2) / 2,
      y: (from.y + from.h / 2 + to.y + to.h / 2) / 2,
    }
    return {
      ...link,
      box: { x: Math.round(at.x - LINK.w / 2), y: Math.round(at.y - LINK.h / 2), ...LINK },
    }
  })

  const boxes = [
    ...[...notes.values()].map((note) => ({ id: `note:${note.slug}`, ...note.box })),
    ...linkNodes.map((link) => ({ id: `link:${link.id}`, ...link.box })),
  ]
  for (const box of boxes) {
    if (box.x < 0 || box.y < 0 || box.x + box.w > CANVAS.w || box.y + box.h > CANVAS.h) {
      throw new Error(`${box.id} 超出 ${CANVAS.w}×${CANVAS.h}：${JSON.stringify(box)}`)
    }
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (overlap(boxes[i], boxes[j])) {
        throw new Error(`节点重叠：${boxes[i].id} 与 ${boxes[j].id}`)
      }
    }
  }

  const nodes = {
    root: { id: 'root', type: 'group', children: ['dock-main'] },
    'dock-main': {
      id: 'dock-main',
      type: 'dock',
      children: [],
      placement: { x: 24, y: 24, w: 760, h: 56 },
    },
    screen: { id: 'screen', type: 'screen', children: ['desk-main', 'toolbar-main'] },
    'desk-main': {
      id: 'desk-main',
      type: 'desk',
      children: [],
      placement: { x: 840, y: 72, w: 576, h: 656 },
    },
    'toolbar-main': { id: 'toolbar-main', type: 'toolbar', children: [] },
  }
  const ids = { version: 1, notes: {}, seeded: true }

  for (const note of notes.values()) {
    const nodeId = `note-${note.id}`
    nodes.root.children.push(nodeId)
    nodes[nodeId] = {
      id: nodeId,
      type: 'note',
      ref: { type: 'note', id: note.id },
      placement: { ...note.box },
      ...(note.form === 'node' ? { state: { card: { form: 'node' } } } : {}),
    }
    ids.notes[note.id] = { path: `notes/${note.file}` }
  }
  for (const link of linkNodes) {
    nodes.root.children.push(link.id)
    nodes[link.id] = {
      id: link.id,
      type: 'link',
      label: link.label,
      placement: { ...link.box },
    }
  }

  const edges = []
  const pairs = new Set()
  const addEdge = (fromId, toId) => {
    if (!nodes[fromId] || !nodes[toId]) throw new Error(`连接端点不存在：${fromId} → ${toId}`)
    const key = `${fromId}\0${toId}`
    if (pairs.has(key)) throw new Error(`重复连接：${fromId} → ${toId}`)
    pairs.add(key)
    edges.push({ id: `edge-${String(edges.length + 1).padStart(3, '0')}`, from: fromId, to: toId })
  }
  const noteNodeId = (slug) => {
    const note = notes.get(slug)
    if (!note) throw new Error(`未知概念：${slug}`)
    return `note-${note.id}`
  }
  for (const link of linkNodes) {
    addEdge(noteNodeId(link.from), link.id)
    addEdge(link.id, noteNodeId(link.to))
  }
  for (const [from, to] of directEdges) addEdge(noteNodeId(from), noteNodeId(to))

  // 所有 wikilink 必须能解析到标题或文件名，避免演示 vault 出现死链。
  for (const note of notes.values()) {
    const source = await readFile(join(notesDir, note.file), 'utf8')
    for (const match of source.matchAll(/!?\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
      const target = (match[1] ?? '').split('#')[0].trim()
      if (!target) continue
      const fileKey = target.replace(/\.md$/i, '')
      if (!titles.has(target) && !notes.has(fileKey)) {
        throw new Error(`${note.file} 中的链接无法解析：${target}`)
      }
    }
  }

  const doc = {
    schema: 1,
    root: 'root',
    screenRoot: 'screen',
    nodes,
    edges,
  }
  // 同一份概念地图的 v2 节点视图：note / relation / workbench / editor 全部进 nodes.json。
  // 直连边写进源 note 的 links，由 note 协议的 connections 能力声明给 workbench。
  const directTargets = new Map()
  for (const [from, to] of directEdges) {
    const list = directTargets.get(from) ?? []
    list.push(to)
    directTargets.set(from, list)
  }
  const noteNodeIdOf = (slug) => `note-${notes.get(slug).id}`
  const v2Nodes = []
  for (const note of notes.values()) {
    const links = directTargets.get(note.slug)?.map(noteNodeIdOf) ?? []
    v2Nodes.push({
      id: noteNodeIdOf(note.slug),
      owner: 'note',
      data: {
        kind: 'markdown',
        path: `notes/${note.file}`,
        ...(note.form === 'card' ? {} : { form: note.form }),
        ...(links.length > 0 ? { links } : {}),
      },
    })
  }
  for (const link of linkNodes) {
    v2Nodes.push({
      id: link.id,
      owner: 'relation',
      data: {
        kind: 'relation',
        from: noteNodeIdOf(link.from),
        to: noteNodeIdOf(link.to),
        text: link.label,
        form: 'pill',
      },
    })
  }
  const v2Items = [
    ...[...notes.values()].map((note) => ({ node: noteNodeIdOf(note.slug), x: note.x, y: note.y })),
    ...linkNodes.map((link) => ({ node: link.id, x: link.box.x, y: link.box.y })),
  ]
  v2Nodes.push({
    id: 'canvas-demo',
    owner: 'workbench',
    data: {
      kind: 'canvas',
      items: v2Items,
      camera: { x: 0, y: 0, zoom: 1 },
      dock: { mode: 'panel', x: 24, y: 24, w: 760, h: 56 },
      view: 'canvas',
    },
  })
  v2Nodes.push({
    id: 'demo-view',
    owner: 'editor',
    data: { kind: 'view', note: noteNodeIdOf('calculus') },
  })
  v2Nodes.push({
    id: 'demo-desk',
    owner: 'editor',
    data: {
      kind: 'desk',
      name: '微积分',
      panes: [{ id: 'demo-pane', views: ['demo-view'], active: 'demo-view' }],
      rect: { x: 840, y: 72, w: 576, h: 656 },
    },
  })
  const v2DocText = `${JSON.stringify({ version: 1, nodes: v2Nodes }, null, 2)}\n`

  const docText = `${JSON.stringify(doc, null, 2)}\n`
  const idsText = `${JSON.stringify(
    {
      version: 1,
      notes: Object.fromEntries(Object.entries(ids.notes).sort(([a], [b]) => a.localeCompare(b))),
      seeded: true,
    },
    null,
    2,
  )}\n`
  await writeFile(join(vault, 'workspace.json'), docText)
  await writeFile(join(vault, '.skein', 'ids.json'), idsText)
  await writeFile(join(vault, '.skein', 'nodes.json'), v2DocText)

  console.log(
    `演示 vault：${notes.size} 篇笔记、${linkNodes.length} 个连接短语、${edges.length} 条边、${v2Nodes.length} 个 v2 节点 → ${vault}`,
  )
}

await main()
