/** md codec：纯函数，只读不写 frontmatter；md 是序列化格式，不是身份。 */

export interface ParsedLink {
  target: string
  alias?: string
  embed: boolean
}

export interface ParsedNote {
  title: string
  excerpt: string
  links: ParsedLink[]
}

const FENCE = /^```/
const HEADING = /^#{1,6}\s+/
const TITLE = /^#\s+(.+?)\s*$/

function stripFrontmatter(lines: string[]): string[] {
  if (lines[0]?.trim() !== '---') return lines
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i]?.trim() === '---') return lines.slice(i + 1)
  }
  return lines
}

function plain(text: string): string {
  return text
    .replace(/!\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]/g, (_match, target: string, alias?: string) => alias ?? target)
    .replace(/\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]/g, (_match, target: string, alias?: string) => alias ?? target)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function parseNote(source: string, fallbackTitle: string): ParsedNote {
  const lines = stripFrontmatter(source.split(/\r?\n/))
  let title = ''
  let excerpt = ''
  let inFence = false

  for (const line of lines) {
    if (FENCE.test(line.trim())) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    if (!title) {
      const match = TITLE.exec(line)
      if (match?.[1]) {
        title = plain(match[1])
        continue
      }
    }
    if (!excerpt && line.trim() && !HEADING.test(line) && line.trim() !== '---') {
      excerpt = plain(line).slice(0, 180)
    }
  }

  const links: ParsedLink[] = []
  const pattern = /(!?)\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g
  for (const match of source.matchAll(pattern)) {
    const target = match[2]?.trim()
    if (!target) continue
    const link: ParsedLink = { target, embed: match[1] === '!' }
    if (match[3]) link.alias = match[3].trim()
    links.push(link)
  }

  return {
    title: title || plain(fallbackTitle) || '未命名',
    excerpt,
    links,
  }
}

export function newNoteSource(title = '未命名'): string {
  return `# ${title}\n\n`
}

export function titleFromPath(path: string): string {
  const name = path.split('/').at(-1) ?? path
  return name.replace(/\.md$/i, '')
}

export function normalizeTarget(target: string): string {
  return target.replace(/\.md$/i, '').trim()
}
