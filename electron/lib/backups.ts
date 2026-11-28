import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { BackupSummary } from '../../shared/types'
import { gameDir, instanceDir } from './paths'

type BackupMeta = {
  id: string
  name: string
  createdAt: number
  kind: 'manual' | 'automatic' | 'world'
  includes: string[]
}

export function backupsDir(instanceId: string) {
  return path.join(instanceDir(instanceId), 'backups')
}

function metaPath(instanceId: string, id: string) {
  return path.join(backupsDir(instanceId), `${id}.json`)
}

function readMeta(instanceId: string, id: string): BackupMeta | null {
  try {
    return JSON.parse(fs.readFileSync(metaPath(instanceId, id), 'utf8')) as BackupMeta
  } catch {
    return null
  }
}

export function listBackups(instanceId: string): BackupSummary[] {
  const dir = backupsDir(instanceId)
  if (!fs.existsSync(dir)) return []

  const out: BackupSummary[] = []
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue
    const id = file.slice(0, -5)
    const meta = readMeta(instanceId, id)
    const zip = path.join(dir, `${id}.zip`)
    if (!meta || !fs.existsSync(zip)) continue
    let sizeBytes = 0
    try {
      sizeBytes = fs.statSync(zip).size
    } catch {
      /* ignore */
    }
    out.push({
      id,
      name: meta.name,
      createdAt: meta.createdAt,
      sizeBytes,
      kind: meta.kind,
      includes: meta.includes,
    })
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
}

export type CreateBackupOptions = {
  name?: string
  kind?: BackupMeta['kind']
  includeSaves?: boolean
  includeConfigs?: boolean
  includeMods?: boolean
  includeResourcePacks?: boolean
}

export function createBackup(instanceId: string, options: CreateBackupOptions = {}): BackupSummary {
  const dir = backupsDir(instanceId)
  fs.mkdirSync(dir, { recursive: true })

  const game = gameDir(instanceId)
  const includes: string[] = []
  const zip = new AdmZip()

  const add = (label: string, relative: string) => {
    const full = path.join(game, relative)
    if (!fs.existsSync(full)) return
    zip.addLocalFolder(full, relative)
    includes.push(label)
  }

  if (options.includeSaves !== false) add('Worlds', 'saves')
  if (options.includeConfigs !== false) {
    add('Configs', 'config')
    const optionsTxt = path.join(game, 'options.txt')
    if (fs.existsSync(optionsTxt)) {
      zip.addLocalFile(optionsTxt, '')
      includes.push('options.txt')
    }
  }
  if (options.includeMods) add('Mods', 'mods')
  if (options.includeResourcePacks) add('Resource packs', 'resourcepacks')

  const id = `backup-${Date.now()}`
  const createdAt = Date.now()
  const name = options.name?.trim() || new Date(createdAt).toLocaleString()
  const kind = options.kind ?? 'manual'

  zip.writeZip(path.join(dir, `${id}.zip`))
  fs.writeFileSync(metaPath(instanceId, id), JSON.stringify({ id, name, createdAt, kind, includes }, null, 2), 'utf8')

  return {
    id,
    name,
    createdAt,
    sizeBytes: fs.statSync(path.join(dir, `${id}.zip`)).size,
    kind,
    includes,
  }
}

export function restoreBackup(instanceId: string, id: string): boolean {
  const zipPath = path.join(backupsDir(instanceId), `${id}.zip`)
  if (!fs.existsSync(zipPath)) return false
  const zip = new AdmZip(zipPath)
  zip.extractAllTo(gameDir(instanceId), true)
  return true
}

export function deleteBackup(instanceId: string, id: string): boolean {
  const zipPath = path.join(backupsDir(instanceId), `${id}.zip`)
  const meta = metaPath(instanceId, id)
  let removed = false
  for (const file of [zipPath, meta]) {
    if (fs.existsSync(file)) {
      fs.rmSync(file, { force: true })
      removed = true
    }
  }
  return removed
}

export function backupWorld(instanceId: string, worldFolder: string): BackupSummary {
  const dir = backupsDir(instanceId)
  fs.mkdirSync(dir, { recursive: true })

  const id = `backup-${Date.now()}`
  const createdAt = Date.now()
  const zip = new AdmZip()
  zip.addLocalFolder(path.join(gameDir(instanceId), 'saves', worldFolder), worldFolder)
  zip.writeZip(path.join(dir, `${id}.zip`))

  const meta: BackupMeta = {
    id,
    name: `World · ${worldFolder}`,
    createdAt,
    kind: 'world',
    includes: [worldFolder],
  }
  fs.writeFileSync(metaPath(instanceId, id), JSON.stringify(meta, null, 2), 'utf8')

  return {
    id,
    name: meta.name,
    createdAt,
    sizeBytes: fs.statSync(path.join(dir, `${id}.zip`)).size,
    kind: meta.kind,
    includes: meta.includes,
  }
}
