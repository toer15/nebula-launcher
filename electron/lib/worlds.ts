import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { dialog } from 'electron'
import AdmZip from 'adm-zip'
import type { WorldSummary } from '../../shared/types'
import { gameDir } from './paths'
import { dirSizeBytesCached } from './dir-size'

const GAMEMODES: Record<number, string> = { 0: 'Survival', 1: 'Creative', 2: 'Adventure', 3: 'Spectator' }
const DIFFICULTIES: Record<number, string> = { 0: 'Peaceful', 1: 'Easy', 2: 'Normal', 3: 'Hard' }

/* --------------------------------------------------------------- NBT reader */

type NbtRead = { value: unknown; offset: number }

function readString(buf: Buffer, offset: number): NbtRead {
  const len = buf.readUInt16BE(offset)
  const value = buf.toString('utf8', offset + 2, offset + 2 + len)
  return { value, offset: offset + 2 + len }
}

function readPayload(buf: Buffer, offset: number, type: number): NbtRead {
  switch (type) {
    case 1:
      return { value: buf.readInt8(offset), offset: offset + 1 }
    case 2:
      return { value: buf.readInt16BE(offset), offset: offset + 2 }
    case 3:
      return { value: buf.readInt32BE(offset), offset: offset + 4 }
    case 4:
      return { value: Number(buf.readBigInt64BE(offset)), offset: offset + 8 }
    case 5:
      return { value: buf.readFloatBE(offset), offset: offset + 4 }
    case 6:
      return { value: buf.readDoubleBE(offset), offset: offset + 8 }
    case 7: {
      const len = buf.readInt32BE(offset)
      return { value: buf.subarray(offset + 4, offset + 4 + len), offset: offset + 4 + len }
    }
    case 8:
      return readString(buf, offset)
    case 9: {
      const elemType = buf.readUInt8(offset)
      const len = buf.readInt32BE(offset + 1)
      let cursor = offset + 5
      const list: unknown[] = []
      for (let i = 0; i < len; i++) {
        const r = readPayload(buf, cursor, elemType)
        list.push(r.value)
        cursor = r.offset
      }
      return { value: list, offset: cursor }
    }
    case 10: {
      let cursor = offset
      const obj: Record<string, unknown> = {}
      while (cursor < buf.length) {
        const t = buf.readUInt8(cursor)
        cursor += 1
        if (t === 0) break
        const name = readString(buf, cursor)
        cursor = name.offset
        const r = readPayload(buf, cursor, t)
        obj[String(name.value)] = r.value
        cursor = r.offset
      }
      return { value: obj, offset: cursor }
    }
    case 11: {
      const len = buf.readInt32BE(offset)
      const arr: number[] = []
      for (let i = 0; i < len; i++) arr.push(buf.readInt32BE(offset + 4 + i * 4))
      return { value: arr, offset: offset + 4 + len * 4 }
    }
    case 12: {
      const len = buf.readInt32BE(offset)
      const arr: number[] = []
      for (let i = 0; i < len; i++) arr.push(Number(buf.readBigInt64BE(offset + 4 + i * 8)))
      return { value: arr, offset: offset + 4 + len * 8 }
    }
    default:
      return { value: null, offset }
  }
}

export function readLevelDat(file: string): Record<string, unknown> | null {
  try {
    const raw = fs.readFileSync(file)
    const buf = raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw) : raw
    const type = buf.readUInt8(0)
    const name = readString(buf, 1)
    const payload = readPayload(buf, name.offset, type)
    return payload.value as Record<string, unknown>
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------- helpers */

export function dirSizeBytes(dir: string): number {
  let total = 0
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      try {
        if (entry.isDirectory()) total += dirSizeBytes(full)
        else total += fs.statSync(full).size
      } catch {
        /* skip unreadable entry */
      }
    }
  } catch {
    /* missing dir */
  }
  return total
}

export function savesDir(instanceId: string) {
  return path.join(gameDir(instanceId), 'saves')
}

export async function listWorlds(instanceId: string): Promise<WorldSummary[]> {
  const saves = savesDir(instanceId)
  if (!fs.existsSync(saves)) return []

  const worlds: WorldSummary[] = []
  for (const entry of fs.readdirSync(saves, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = path.join(saves, entry.name)
    const root = readLevelDat(path.join(dir, 'level.dat'))
    const level = (root?.Data ?? root ?? {}) as Record<string, any>
    const dpDir = path.join(dir, 'datapacks')
    const datapacks = fs.existsSync(dpDir) ? fs.readdirSync(dpDir).filter((f) => f.endsWith('.zip') || f.endsWith('.jar')) : []

    worlds.push({
      folder: entry.name,
      name: typeof level.LevelName === 'string' ? level.LevelName : entry.name,
      gamemode: GAMEMODES[Number(level.GameType)] ?? undefined,
      difficulty: DIFFICULTIES[Number(level.Difficulty)] ?? undefined,
      hardcore: Boolean(level.hardcore),
      lastPlayed: Number(level.LastPlayed) || undefined,
      sizeBytes: 0,
      version: typeof level?.Version?.Name === 'string' ? level.Version.Name : undefined,
      datapacks,
    })
  }
  // Sizes are measured without blocking the main process, in parallel.
  await Promise.all(
    worlds.map(async (world) => {
      world.sizeBytes = await dirSizeBytesCached(path.join(saves, world.folder))
    }),
  )

  return worlds.sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
}

export function deleteWorld(instanceId: string, folder: string): boolean {
  const dir = path.join(savesDir(instanceId), folder)
  if (!fs.existsSync(dir)) return false
  fs.rmSync(dir, { recursive: true, force: true })
  return true
}

export async function importWorld(instanceId: string): Promise<WorldSummary | null> {
  const result = await dialog.showOpenDialog({
    title: 'Import a Minecraft world',
    properties: ['openFile'],
    filters: [{ name: 'World archive', extensions: ['zip'] }],
  })
  if (result.canceled || result.filePaths.length === 0) return null

  const saves = savesDir(instanceId)
  fs.mkdirSync(saves, { recursive: true })

  const zip = new AdmZip(result.filePaths[0])
  const entries = zip.getEntries()
  const hasRootLevel = entries.some((e) => e.entryName === 'level.dat')
  const baseName = path.basename(result.filePaths[0], path.extname(result.filePaths[0]))
  const target = path.join(saves, hasRootLevel ? baseName : baseName)

  if (hasRootLevel) {
    zip.extractAllTo(target, true)
  } else {
    // The archive contains a single top-level folder: extract it into saves/.
    zip.extractAllTo(saves, true)
    const first = entries.find((e) => e.entryName.includes('/level.dat'))
    if (first) {
      const folder = first.entryName.split('/')[0]
      const extracted = path.join(saves, folder)
      if (fs.existsSync(extracted)) return (await listWorlds(instanceId)).find((w) => w.folder === folder) ?? null
    }
    return null
  }

  return (await listWorlds(instanceId)).find((w) => w.folder === path.basename(target)) ?? null
}

export async function exportWorld(instanceId: string, folder: string): Promise<string | null> {
  const dir = path.join(savesDir(instanceId), folder)
  if (!fs.existsSync(dir)) return null

  const result = await dialog.showSaveDialog({
    title: 'Export world',
    defaultPath: `${folder}.zip`,
    filters: [{ name: 'World archive', extensions: ['zip'] }],
  })
  if (result.canceled || !result.filePath) return null

  const zip = new AdmZip()
  zip.addLocalFolder(dir, folder)
  zip.writeZip(result.filePath)
  return result.filePath
}

export function openWorldFolder(instanceId: string, folder: string): boolean {
  const dir = path.join(savesDir(instanceId), folder)
  if (!fs.existsSync(dir)) return false
  return true
}
