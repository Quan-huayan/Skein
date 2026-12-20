import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bundle } from '@skein/bundle-v2'

interface PackageInfo {
  name: string
  plugin?: string
  services: string[]
  sources: string
}

const walk = (dir: string): string[] => {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (full.endsWith('.ts')) out.push(full)
  }
  return out
}

const packages = (): PackageInfo[] => {
  const root = resolve(process.cwd(), 'packages')
  const result: PackageInfo[] = []
  for (const entry of readdirSync(root)) {
    const dir = join(root, entry)
    if (!statSync(dir).isDirectory()) continue
    let manifest: { name?: string }
    try {
      manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string }
    } catch {
      continue
    }
    const src = join(dir, 'src')
    let files: string[] = []
    try {
      files = walk(src)
    } catch {
      // 没有 src 的包不参与。
    }
    const source = files.map((file) => readFileSync(file, 'utf8')).join('\n')
    const plugin = source.match(/export const name\s*=\s*['"]([^'"]+)['"]/)?.[1]
    const services: string[] = []
    for (const match of source.matchAll(/declare module 'cordis'\s*\{\s*interface Context\s*\{([\s\S]*?)\n\s*\}/g)) {
      for (const prop of match[1]!.matchAll(/^\s*([A-Za-z_][\w]*)\??\s*:/gm)) {
        if (prop[1]) services.push(prop[1])
      }
    }
    if (manifest.name) result.push({ name: manifest.name, ...(plugin ? { plugin } : {}), services, sources: source })
  }
  return result
}

const cycles = (edges: Map<string, Set<string>>): string[] => {
  const found = new Set<string>()
  const visit = (current: string, path: string[]): void => {
    for (const next of edges.get(current) ?? []) {
      const index = path.indexOf(next)
      if (index >= 0) {
        found.add([...path.slice(index), next].join(' -> '))
        continue
      }
      if (path.length > 12) continue
      visit(next, [...path, next])
    }
  }
  for (const node of edges.keys()) visit(node, [node])
  return [...found].sort()
}

describe('插件依赖卫生', () => {
  it('功能插件不直接适配 Tauri；宿主差异只能走 Host 服务', () => {
    const root = resolve(process.cwd(), 'packages')
    const offenders: string[] = []
    for (const entry of readdirSync(root)) {
      const dir = join(root, entry)
      if (!statSync(dir).isDirectory()) continue
      let manifest: { name?: string; dependencies?: Record<string, string> }
      try {
        manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
          name?: string
          dependencies?: Record<string, string>
        }
      } catch {
        continue
      }
      if (!manifest.name?.startsWith('@skein/plugin-')) continue
      if (manifest.dependencies?.['@tauri-apps/api']) {
        offenders.push(`${manifest.name} package.json`)
        continue
      }
      let files: string[] = []
      try {
        files = walk(join(dir, 'src'))
      } catch {
        // 没有 src 的包不参与。
      }
      for (const file of files) {
        const source = readFileSync(file, 'utf8')
        if (/@tauri-apps\/|__TAURI_INTERNALS__/.test(source)) offenders.push(`${manifest.name} ${file}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('v2 功能插件不直接管理 pointer 生命周期，统一走 ctx.pointer', () => {
    const resolved = packages()
    const bundleManifest = JSON.parse(
      readFileSync(resolve(process.cwd(), 'packages/bundle-v2/package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string> }
    const wanted = new Set(Object.keys(bundleManifest.dependencies ?? {}))
    const lifecycle =
      /addEventListener\(\s*['"]pointer(?:move|up|cancel)['"]|setPointerCapture\s*\(|lostpointercapture|buttons\s*(?:===|&)/
    const offenders = resolved
      .filter((info) => wanted.has(info.name) && info.name !== '@skein/plugin-pointer')
      .filter((info) => lifecycle.test(info.sources))
      .map((info) => info.name)
    expect(offenders).toEqual([])
  })

  it('workspace 包的 dependencies / peerDependencies 不构成环', () => {
    const files = readdirSync(resolve(process.cwd(), 'packages'))
    const manifests = new Map<string, { deps: string[] }>()
    for (const entry of files) {
      try {
        const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'packages', entry, 'package.json'), 'utf8')) as {
          name?: string
          dependencies?: Record<string, string>
          peerDependencies?: Record<string, string>
        }
        if (!manifest.name) continue
        const deps = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies }).filter((name) =>
          name.startsWith('@skein/'),
        )
        manifests.set(manifest.name, { deps })
      } catch {
        // 非包目录。
      }
    }
    const edges = new Map<string, Set<string>>()
    for (const [name, info] of manifests) {
      edges.set(name, new Set(info.deps.filter((dep) => manifests.has(dep))))
    }
    expect(cycles(edges)).toEqual([])
  })

  it('v2 bundle 的硬 inject 与可选 ctx.inject 不构成服务环；note 不反向依赖 editor', () => {
    const resolved = packages()
    const wanted = new Set(
      bundle.entries
        .map((entry) => (entry.plugin as { name?: string } | null)?.name)
        .filter((name): name is string => typeof name === 'string'),
    )
    const selected = resolved.filter((info) => info.plugin && wanted.has(info.plugin))
    const byPlugin = new Map(selected.map((info) => [info.plugin!, info]))
    const serviceOwner = new Map<string, string>()
    for (const info of selected) for (const service of info.services) serviceOwner.set(service, info.plugin!)
    const injects = (info: PackageInfo): { hard: string[]; optional: string[] } => {
      const hard = info.sources.match(/export const inject\s*=\s*\[([^\]]*)\]/)?.[1] ?? ''
      const hardNames = [...hard.matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1]!)
      const optionalNames: string[] = []
      for (const match of info.sources.matchAll(/ctx\.inject\(\[([^\]]*)\]/g)) {
        optionalNames.push(...[...match[1]!.matchAll(/['"]([^'"]+)['"]/g)].map((part) => part[1]!))
      }
      return { hard: hardNames, optional: optionalNames }
    }
    const edges = new Map<string, Set<string>>()
    for (const info of selected) {
      const { hard, optional } = injects(info)
      const targets = new Set<string>()
      for (const service of [...hard, ...optional]) {
        const owner = serviceOwner.get(service)
        if (owner && owner !== info.plugin) targets.add(owner)
      }
      edges.set(info.plugin!, targets)
    }
    expect(cycles(edges)).toEqual([])
    const note = byPlugin.get('note')
    expect(note).toBeDefined()
    expect(injects(note!).optional).not.toContain('editor')
  })
})
