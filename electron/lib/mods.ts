import fs from 'node:fs'
import path from 'node:path'
import type { ContentKind, InstalledContent } from '../../shared/types'
import { gameDir } from './paths'
import { addContent, readMeta, removeContentEntry, writeMeta } from './instances'
import { addResourcePack } from './options'

export function contentDir(instanceId: string, kind: ContentKind, world?: string): string {
  const base = gameDir(instanceId)
  switch (kind) {
    case 'mod':
      return path.join(base, 'mods')
    case 'resourcepack':
      return path.join(base, 'resourcepacks')
    case 'shader':
      return path.join(base, 'shaderpacks')
    case 'datapack':
      return world ? path.join(base, 'saves', world, 'datapacks') : path.join(base, 'datapacks')
    case 'world':
      return path.join(base, 'saves')
  }
}

function entryDir(instanceId: string, entry: InstalledContent): string {
  return contentDir(instanceId, entry.kind, entry.world)
}

export function listContent(instanceId: string): InstalledContent[] {
  const result: InstalledContent[] = []

  for (const entry of readMeta(instanceId).content) {
    const dir = entryDir(instanceId, entry)
    const enabledPath = path.join(dir, entry.file)
    const disabledPath = path.join(dir, `${entry.file}.disabled`)
    const enabled = fs.existsSync(enabledPath)
    if (!enabled && !fs.existsSync(disabledPath)) continue
    result.push({ ...entry, enabled })
  }

  return result.sort((a, b) => a.title.localeCompare(b.title))
}

export function listContentByKind(instanceId: string, kind: ContentKind, world?: string): InstalledContent[] {
  return listContent(instanceId).filter((entry) => entry.kind === kind && (!world || entry.world === world))
}

export function toggleContent(instanceId: string, file: string, world?: string): boolean {
  const entry = readMeta(instanceId).content.find(
    (c) => c.file === file && (world === undefined || c.world === world),
  )
  if (!entry) return false

  const dir = entryDir(instanceId, entry)
  const enabledPath = path.join(dir, file)
  const disabledPath = path.join(dir, `${file}.disabled`)

  if (fs.existsSync(enabledPath)) {
    fs.renameSync(enabledPath, disabledPath)
    return false
  }
  if (fs.existsSync(disabledPath)) {
    fs.renameSync(disabledPath, enabledPath)
    return true
  }
  return false
}

export function removeContent(instanceId: string, file: string, world?: string): boolean {
  const entry = readMeta(instanceId).content.find(
    (c) => c.file === file && (world === undefined || c.world === world),
  )
  if (!entry) return false

  const dir = entryDir(instanceId, entry)
  for (const candidate of [path.join(dir, file), path.join(dir, `${file}.disabled`)]) {
    fs.rmSync(candidate, { force: true })
  }
  removeContentEntry(instanceId, file, entry.world)
  return true
}

export function recordContent(instanceId: string, entry: InstalledContent): void {
  addContent(instanceId, entry)
}

/**
 * Copies every mod, resource pack, shader pack and data pack installed in one
 * version into another. Each version keeps its own files — nothing is moved
 * out of the source version, and existing files in the destination are kept.
 */
export function copyContent(fromId: string, toId: string): number {
  if (fromId === toId) return 0
  const source = readMeta(fromId).content
  const target = readMeta(toId)
  let copied = 0

  for (const entry of source) {
    if (entry.kind === 'datapack' && entry.world && !fs.existsSync(path.join(gameDir(toId), 'saves', entry.world))) {
      continue
    }

    const sourceDir = entryDir(fromId, entry)
    const destDir = contentDir(toId, entry.kind, entry.world)
    const enabled = path.join(sourceDir, entry.file)
    const disabled = path.join(sourceDir, `${entry.file}.disabled`)
    const from = fs.existsSync(enabled) ? enabled : fs.existsSync(disabled) ? disabled : null
    if (!from) continue

    const isEnabled = from === enabled
    const dest = path.join(destDir, isEnabled ? entry.file : `${entry.file}.disabled`)
    if (fs.existsSync(dest)) continue

    fs.mkdirSync(destDir, { recursive: true })
    fs.copyFileSync(from, dest)

    if (!target.content.some((item) => item.file === entry.file && item.kind === entry.kind && item.world === entry.world)) {
      target.content.push({ ...entry, installedAt: Date.now() })
    }
    if (isEnabled && entry.kind === 'resourcepack' && !entry.world) addResourcePack(toId, entry.file)
    copied++
  }

  writeMeta(toId, target)
  return copied
}

export function dirSizeMb(instanceId: string): number {
  const total = dirSizeBytes(gameDir(instanceId))
  return total / (1024 * 1024)
}

export function dirSizeBytes(dir: string): number {
  let total = 0
  if (!fs.existsSync(dir)) return total
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    try {
      if (entry.isDirectory()) total += dirSizeBytes(full)
      else total += fs.statSync(full).size
    } catch {
      /* ignore */
    }
  }
  return total
}
