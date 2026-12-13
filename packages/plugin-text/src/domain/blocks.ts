/** block 的结构定位：heading 路径 + 段内序号 + 短哈希；不写 md。 */
export interface BlockLocator {
  heading: string
  index: number
  hash: string
  /** 用户写的 `^id`；有它就优先按 id 跟随，不再依赖序号。 */
  id?: string
}

/** 一个可单独放置的 md block；位置由 heading 路径 + 序号 + 短哈希定位。 */
export interface ParsedBlock {
  locator: BlockLocator
  text: string
  /** 块末尾 / 单独一行写的 `^id`，不进入正文。 */
  id?: string
  /** 0-based 起始行，给编辑器滚动用。 */
  line: number
}

/** FNV-1a 32-bit，同步、短、稳定；只用于发现漂移，不是身份。 */
export function shortHash(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

const TITLE = /^(#{1,6})\s+(.*)$/
const FENCE = /^\s*```/
const BLOCK_ID = /^\s*\^([\p{L}\p{N}_-]+)\s*$/u
const TRAILING_ID = /(?:^|\s)\^([\p{L}\p{N}_-]+)\s*$/u

function headingText(raw: string): string {
  return raw.replace(/\s+#+\s*$/, '').trim()
}

/**
 * md → block。
 *
 * 标题进入 heading 路径；连续非空行算一个 block；空行切块；
 * 围栏代码块整体算一个 block。frontmatter 不参与。
 */
export function parseBlocks(source: string): ParsedBlock[] {
  const all = source.split(/\r?\n/)
  let start = 0
  if (all[0]?.trim() === '---') {
    for (let i = 1; i < all.length; i += 1) {
      if (all[i]?.trim() === '---') {
        start = i + 1
        break
      }
    }
  }

  const stack: Array<{ level: number; text: string }> = []
  const blocks: ParsedBlock[] = []
  let sectionIndex = 0
  let buffer: string[] = []
  let bufferLine = 0
  let inFence = false

  const flush = (line: number): void => {
    let text = buffer.join('\n').trim()
    buffer = []
    if (!text) return
    let id: string | undefined
    const trailing = TRAILING_ID.exec(text)
    if (trailing) {
      id = trailing[1]
      text = text.slice(0, trailing.index).trim()
    }
    if (!text) return
    blocks.push({
      locator: {
        heading: stack.map((entry) => entry.text).join(' / '),
        index: sectionIndex,
        hash: shortHash(text),
        ...(id ? { id } : {}),
      },
      text,
      ...(id ? { id } : {}),
      line,
    })
    sectionIndex += 1
  }

  for (let i = start; i < all.length; i += 1) {
    const line = all[i] ?? ''
    if (FENCE.test(line)) {
      if (!inFence) {
        flush(i)
        inFence = true
        bufferLine = i
      }
      buffer.push(line)
      if (inFence && buffer.length > 1) {
        inFence = false
        flush(bufferLine)
      }
      continue
    }
    if (inFence) {
      buffer.push(line)
      continue
    }
    const title = TITLE.exec(line)
    if (title) {
      flush(i)
      const level = title[1]?.length ?? 1
      while (stack.length > 0 && (stack.at(-1)?.level ?? 0) >= level) stack.pop()
      stack.push({ level, text: headingText(title[2] ?? '') })
      sectionIndex = 0
      continue
    }
    if (!line.trim()) {
      flush(bufferLine)
      continue
    }
    // 空行后的单独 `^id` 附着到上一个 block，不单独成为 block。
    const standalone = BLOCK_ID.exec(line)
    if (standalone && buffer.length === 0) {
      const last = blocks.at(-1)
      if (last && standalone[1]) {
        last.id = standalone[1]
        last.locator.id = standalone[1]
        continue
      }
    }
    if (buffer.length === 0) bufferLine = i
    buffer.push(line)
  }
  flush(bufferLine)
  return blocks
}

/**
 * 尽力跟随：先按 heading + index + hash 精确命中；否则在同一 heading 下按 hash 找；
 * 再退到全文档 hash。text 被编辑过就找不到 → 调用方渲染占位。
 */
export function resolveBlockLocator(source: string, locator: BlockLocator): ParsedBlock | null {
  const blocks = parseBlocks(source)
  if (locator.id) {
    const byId = blocks.find((block) => block.id === locator.id)
    if (byId) return byId
  }
  const inSection = blocks.filter((block) => block.locator.heading === locator.heading)
  const exact = inSection[locator.index]
  if (exact && exact.locator.hash === locator.hash) return exact
  return (
    inSection.find((block) => block.locator.hash === locator.hash) ??
    blocks.find((block) => block.locator.hash === locator.hash) ??
    null
  )
}

export function snippet(text: string, length = 140): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > length ? `${flat.slice(0, length)}…` : flat
}
