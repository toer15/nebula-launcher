import fs from 'node:fs'
import path from 'node:path'
import type { ConfigSummary } from '../../shared/types'
import { gameDir } from './paths'

const TEXT_EXT = /\.(txt|json|json5|toml|cfg|conf|properties|yml|yaml|ini|xml|md)$/i

export function configDir(instanceId: string) {
  return path.join(gameDir(instanceId), 'config')
}

function safePath(instanceId: string, relative: string): string | null {
  const base = path.resolve(gameDir(instanceId))
  const full = path.resolve(base, relative)
  if (full !== base && !full.startsWith(base + path.sep)) return null
  return full
}

function walk(dir: string, base: string, depth: number, out: ConfigSummary[]) {
  if (depth > 2) return
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, base, depth + 1, out)
      continue
    }
    if (!TEXT_EXT.test(entry.name)) continue
    try {
      const stat = fs.statSync(full)
      if (stat.size > 1024 * 1024) continue
      out.push({
        name: entry.name,
        relative: path.relative(base, full).split(path.sep).join('/'),
        sizeBytes: stat.size,
        modified: stat.mtimeMs,
        editable: true,
      })
    } catch {
      /* skip */
    }
  }
}

export function listConfigs(instanceId: string): ConfigSummary[] {
  const base = gameDir(instanceId)
  const out: ConfigSummary[] = []

  const optionsTxt = path.join(base, 'options.txt')
  if (fs.existsSync(optionsTxt)) {
    try {
      const stat = fs.statSync(optionsTxt)
      out.push({
        name: 'options.txt',
        relative: 'options.txt',
        sizeBytes: stat.size,
        modified: stat.mtimeMs,
        editable: true,
      })
    } catch {
      /* ignore */
    }
  }

  walk(path.join(base, 'config'), base, 0, out)
  return out.sort((a, b) => a.relative.localeCompare(b.relative))
}

export function readConfig(instanceId: string, relative: string): string {
  const full = safePath(instanceId, relative)
  if (!full) throw new Error('Invalid configuration path')
  if (!fs.existsSync(full)) throw new Error('Configuration file not found')
  return fs.readFileSync(full, 'utf8')
}

export function writeConfig(instanceId: string, relative: string, text: string): boolean {
  const full = safePath(instanceId, relative)
  if (!full) throw new Error('Invalid configuration path')
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text, 'utf8')
  return true
}
