import fs from 'node:fs'
import path from 'node:path'
import { listInstances, updateInstance } from './instances'
import { versionsDir } from './paths'

export type VersionUninstallResult = {
  removed: boolean
  freedBytes: number
  affectedInstances: string[]
}

function isSafeId(id: string) {
  return Boolean(id) && id === path.basename(id) && id !== '.' && id !== '..'
}

function directoryBytes(dir: string): number {
  let total = 0
  const stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop()!
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(full)
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size
        } catch {
          /* file disappeared while measuring */
        }
      }
    }
  }
  return total
}

function inheritsFrom(versionId: string, parentId: string): boolean {
  try {
    const jsonPath = path.join(versionsDir(), versionId, `${versionId}.json`)
    const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as { inheritsFrom?: string }
    return data.inheritsFrom === parentId
  } catch {
    return false
  }
}

/**
 * Remove the downloaded runtime files for a Minecraft version. Instances,
 * worlds, mods and settings are deliberately kept; affected instances are
 * marked as not installed so they can download the files again later.
 */
export function uninstallVersion(versionId: string): VersionUninstallResult {
  if (!isSafeId(versionId)) throw new Error('Invalid Minecraft version ID.')

  const root = path.resolve(versionsDir())
  const all = listInstances()
  const affected = all.filter((instance) => instance.mcVersion === versionId)
  const affectedIds = new Set(affected.map((instance) => instance.id))

  const targets = new Set<string>([versionId])
  for (const instance of affected) {
    if (instance.versionId && isSafeId(instance.versionId)) targets.add(instance.versionId)
  }

  if (fs.existsSync(root)) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isSafeId(entry.name)) continue
      if (inheritsFrom(entry.name, versionId)) targets.add(entry.name)
    }
  }

  // Never remove a profile that an unrelated instance still points at.
  for (const instance of all) {
    if (affectedIds.has(instance.id)) continue
    const referenced = instance.versionId ?? instance.mcVersion
    if (referenced && targets.has(referenced)) targets.delete(referenced)
  }

  let freedBytes = 0
  let removed = false
  for (const id of targets) {
    const dir = path.resolve(root, id)
    if (!dir.startsWith(`${root}${path.sep}`)) continue
    if (!fs.existsSync(dir)) continue
    freedBytes += directoryBytes(dir)
    fs.rmSync(dir, { recursive: true, force: true })
    removed = true
  }

  for (const instance of affected) {
    if (instance.installed) updateInstance(instance.id, { installed: false })
  }

  return { removed, freedBytes, affectedInstances: [...affectedIds] }
}
