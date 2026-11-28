import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Instance, InstalledContent } from '../../shared/types'
import { gameDir, indexFile, instanceDir, instancesDir, metaFile } from './paths'
import { getSettings } from './store'

export type InstanceMeta = {
  content: InstalledContent[]
}

const DEFAULT_META: InstanceMeta = { content: [] }

function readIndex(): Instance[] {
  try {
    const raw = fs.readFileSync(indexFile(), 'utf8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeIndex(list: Instance[]) {
  fs.mkdirSync(instancesDir(), { recursive: true })
  fs.writeFileSync(indexFile(), JSON.stringify(list, null, 2), 'utf8')
}

export function listInstances(): Instance[] {
  return readIndex().sort((a, b) => (b.lastPlayed ?? b.createdAt) - (a.lastPlayed ?? a.createdAt))
}

export function getInstance(id: string): Instance | null {
  return readIndex().find((i) => i.id === id) ?? null
}

export type CreateInstanceInput = {
  name: string
  mcVersion: string
  loader?: Instance['loader']
  loaderVersion?: string
  versionId?: string
  iconUrl?: string
  icon?: string
  description?: string
  artSeed?: number
  installed?: boolean
  memoryMb?: number
  modpack?: Instance['modpack']
}

export function createInstance(input: CreateInstanceInput): Instance {
  const settings = getSettings()
  const id = crypto.randomUUID()
  const instance: Instance = {
    id,
    name: input.name.trim() || 'New Instance',
    mcVersion: input.mcVersion,
    loader: input.loader ?? 'vanilla',
    loaderVersion: input.loaderVersion,
    versionId: input.versionId ?? input.mcVersion,
    createdAt: Date.now(),
    playTimeMs: 0,
    iconUrl: input.iconUrl,
    icon: input.icon,
    description: input.description,
    artSeed: input.artSeed ?? Math.floor(Math.random() * 360),
    memoryMb: input.memoryMb ?? settings.memoryMb,
    jvmArgs: '',
    installed: input.installed ?? false,
    modpack: input.modpack,
  }

  fs.mkdirSync(path.join(gameDir(id), 'mods'), { recursive: true })
  fs.mkdirSync(path.join(gameDir(id), 'resourcepacks'), { recursive: true })
  fs.mkdirSync(path.join(gameDir(id), 'shaderpacks'), { recursive: true })
  fs.mkdirSync(path.join(gameDir(id), 'saves'), { recursive: true })
  fs.writeFileSync(metaFile(id), JSON.stringify(DEFAULT_META, null, 2), 'utf8')

  const list = readIndex()
  list.push(instance)
  writeIndex(list)
  return instance
}

export function updateInstance(id: string, patch: Partial<Instance>): Instance | null {
  const list = readIndex()
  const index = list.findIndex((i) => i.id === id)
  if (index === -1) return null
  list[index] = { ...list[index], ...patch, id }
  writeIndex(list)
  return list[index]
}

export function duplicateInstance(id: string): Instance | null {
  const source = getInstance(id)
  if (!source) return null

  const newId = crypto.randomUUID()
  const from = instanceDir(id)
  const to = instanceDir(newId)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.cpSync(from, to, { recursive: true })

  const copy: Instance = {
    ...source,
    id: newId,
    name: `${source.name} (copy)`,
    createdAt: Date.now(),
    lastPlayed: undefined,
    playTimeMs: 0,
  }

  const index = readIndex()
  index.push(copy)
  writeIndex(index)
  return copy
}

export function deleteInstance(id: string): boolean {
  const list = readIndex()
  const next = list.filter((i) => i.id !== id)
  if (next.length === list.length) return false
  writeIndex(next)
  fs.rmSync(instanceDir(id), { recursive: true, force: true })
  return true
}

export function readMeta(id: string): InstanceMeta {
  try {
    const raw = fs.readFileSync(metaFile(id), 'utf8')
    const parsed = JSON.parse(raw)
    return { content: Array.isArray(parsed.content) ? parsed.content : [] }
  } catch {
    return { ...DEFAULT_META, content: [] }
  }
}

export function writeMeta(id: string, meta: InstanceMeta) {
  fs.writeFileSync(metaFile(id), JSON.stringify(meta, null, 2), 'utf8')
}

export function addContent(id: string, entry: InstalledContent) {
  const meta = readMeta(id)
  // A data pack with the same file name can live in more than one world.
  meta.content = meta.content.filter(
    (c) => !(c.file === entry.file && c.kind === entry.kind && c.world === entry.world),
  )
  meta.content.push(entry)
  writeMeta(id, meta)
}

export function removeContentEntry(id: string, file: string, world?: string) {
  const meta = readMeta(id)
  meta.content = meta.content.filter((c) => !(c.file === file && (world === undefined || c.world === world)))
  writeMeta(id, meta)
}

export function touchPlayed(id: string, sessionMs: number) {
  const instance = getInstance(id)
  if (!instance) return
  updateInstance(id, { lastPlayed: Date.now(), playTimeMs: (instance.playTimeMs ?? 0) + sessionMs })
}
