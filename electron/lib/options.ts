import fs from 'node:fs'
import path from 'node:path'
import { gameDir } from './paths'

export function optionsPath(instanceId: string) {
  return path.join(gameDir(instanceId), 'options.txt')
}

export function readOptions(instanceId: string): Record<string, string> {
  const file = optionsPath(instanceId)
  if (!fs.existsSync(file)) return {}
  const out: Record<string, string> = {}
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    out[line.slice(0, idx)] = line.slice(idx + 1)
  }
  return out
}

export function writeOptions(instanceId: string, options: Record<string, string>): boolean {
  const file = optionsPath(instanceId)
  const text = Object.entries(options)
    .map(([key, value]) => `${key}:${value}`)
    .join('\n')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${text}\n`, 'utf8')
  return true
}

export function resourcePackList(instanceId: string): string[] {
  const raw = readOptions(instanceId).resourcePacks
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

export function setResourcePackList(instanceId: string, list: string[]): boolean {
  const options = readOptions(instanceId)
  options.resourcePacks = JSON.stringify(list)
  return writeOptions(instanceId, options)
}

/** Add a pack as `file/<name>` (the format Minecraft uses for local packs). */
export function addResourcePack(instanceId: string, filename: string): boolean {
  const list = resourcePackList(instanceId)
  const entry = `file/${filename}`
  if (!list.includes(entry)) list.push(entry)
  return setResourcePackList(instanceId, list)
}

export function removeResourcePack(instanceId: string, filename: string): boolean {
  const list = resourcePackList(instanceId).filter((p) => p !== `file/${filename}` && p !== filename)
  return setResourcePackList(instanceId, list)
}

/** Reorder packs; the first entry is the highest priority in Minecraft's UI. */
export function setResourcePackOrder(instanceId: string, order: string[]): boolean {
  const existing = resourcePackList(instanceId)
  const normalized = order.map((name) => (name.startsWith('file/') || name === 'vanilla' ? name : `file/${name}`))
  const rest = existing.filter((name) => !normalized.includes(name))
  return setResourcePackList(instanceId, [...normalized, ...rest])
}
