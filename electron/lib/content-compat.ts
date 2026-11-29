import AdmZip from 'adm-zip'
import fs from 'node:fs'
import path from 'node:path'
import type { ContentKind, InstalledContent } from '../../shared/types'
import { getFile } from './curseforge'
import { curseforgeFields, modrinthFields, type ContentCompatibilityFields } from './content-fields'
import { readMeta, writeMeta } from './instances'
import { contentDir, listContent } from './mods'
import { getVersion } from './modrinth'

/** Cached lookups so a library refresh does not re-hit the same API. */
const lookupCache = new Map<string, ContentCompatibilityFields | null>()

function cacheKey(entry: InstalledContent): string {
  return [entry.provider ?? '', entry.versionId ?? '', entry.fileId ?? '', entry.file].join(':')
}

function knownVersions(entry: InstalledContent): boolean {
  return Boolean(entry.gameVersions?.length || entry.gameVersionRange)
}

function mergeFields(
  remote: ContentCompatibilityFields | null,
  local: ContentCompatibilityFields | null,
): ContentCompatibilityFields | null {
  const gameVersions = remote?.gameVersions?.length ? remote.gameVersions : local?.gameVersions
  const gameVersionRange = remote?.gameVersionRange ?? local?.gameVersionRange
  const loaders = remote?.loaders?.length ? remote.loaders : local?.loaders
  if (!gameVersions?.length && !gameVersionRange && !loaders?.length) return null
  return {
    ...(gameVersions?.length ? { gameVersions } : {}),
    ...(gameVersionRange ? { gameVersionRange } : {}),
    ...(loaders?.length ? { loaders } : {}),
  }
}

function archivePath(instanceId: string, entry: InstalledContent): string {
  const dir = contentDir(instanceId, entry.kind, entry.world)
  const enabled = path.join(dir, entry.file)
  const disabled = `${enabled}.disabled`
  if (fs.existsSync(enabled)) return enabled
  if (fs.existsSync(disabled)) return disabled
  return enabled
}

function readJson(zip: AdmZip, name: string): any | null {
  const entry = zip.getEntry(name)
  if (!entry || entry.isDirectory) return null
  try {
    return JSON.parse(entry.getData().toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

function rangeValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined
  if (Array.isArray(value)) {
    const parts = value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    return parts.length > 0 ? parts.map((item) => item.trim()).join(' || ') : undefined
  }
  return undefined
}

function fabricCompatibility(zip: AdmZip): ContentCompatibilityFields | null {
  const data = readJson(zip, 'fabric.mod.json')
  if (!data) return null
  const range = rangeValue(data?.depends?.minecraft)
  return {
    ...(range ? { gameVersionRange: range } : {}),
    loaders: ['fabric'],
  }
}

function quiltCompatibility(zip: AdmZip): ContentCompatibilityFields | null {
  const data = readJson(zip, 'quilt.mod.json')
  if (!data) return null
  const depends = data?.quilt_loader?.depends
  let minecraft: unknown
  if (Array.isArray(depends)) {
    minecraft = depends.find((item: any) => String(item?.id ?? '').toLowerCase() === 'minecraft')?.versions
  } else if (depends && typeof depends === 'object') {
    minecraft = (depends as Record<string, unknown>).minecraft
  }
  const range = rangeValue(minecraft)
  return {
    ...(range ? { gameVersionRange: range } : {}),
    loaders: ['quilt'],
  }
}

function tomlCompatibility(zip: AdmZip): ContentCompatibilityFields | null {
  const neoEntry = zip.getEntry('META-INF/neoforge.mods.toml')
  const forgeEntry = zip.getEntry('META-INF/mods.toml')
  const entry = neoEntry ?? forgeEntry
  if (!entry || entry.isDirectory) return null

  let range: string | undefined
  try {
    const text = entry.getData().toString('utf8').replace(/^\uFEFF/, '')
    // Every [[dependencies.<modid>]] table ends where the next one starts.
    const blocks = text.split(/^\s*\[\[dependencies\.[^\]]*\]\]\s*$/m)
    for (const block of blocks.slice(1)) {
      if (!/modId\s*=\s*["']minecraft["']/i.test(block)) continue
      range = /versionRange\s*=\s*["']([^"']+)["']/i.exec(block)?.[1]?.trim()
      break
    }
  } catch {
    return null
  }

  return {
    ...(range && range !== '*' ? { gameVersionRange: range } : {}),
    // Newer NeoForge jars are unambiguous. A plain mods.toml can belong to
    // either Forge or old NeoForge, so leave the loader unset instead of
    // greying out a mod that would actually load.
    ...(neoEntry ? { loaders: ['neoforge'] } : {}),
  }
}

function modCompatibility(zip: AdmZip): ContentCompatibilityFields | null {
  return (
    quiltCompatibility(zip) ??
    fabricCompatibility(zip) ??
    tomlCompatibility(zip)
  )
}

/**
 * Resource pack `pack_format` numbers mapped to every Minecraft release that
 * uses them. Kept as explicit versions so the UI can list exactly which
 * versions a pack supports instead of showing an opaque range.
 */
const PACK_FORMATS: { format: number; versions: string[] }[] = [
  {
    format: 1,
    versions: [
      '1.6.1',
      '1.6.2',
      '1.6.4',
      '1.7.2',
      '1.7.4',
      '1.7.5',
      '1.7.6',
      '1.7.7',
      '1.7.8',
      '1.7.9',
      '1.7.10',
      '1.8',
      '1.8.1',
      '1.8.2',
      '1.8.3',
      '1.8.4',
      '1.8.5',
      '1.8.6',
      '1.8.7',
      '1.8.8',
      '1.8.9',
    ],
  },
  { format: 2, versions: ['1.9', '1.9.1', '1.9.2', '1.9.3', '1.9.4', '1.10', '1.10.1', '1.10.2'] },
  { format: 3, versions: ['1.11', '1.11.1', '1.11.2', '1.12', '1.12.1', '1.12.2'] },
  {
    format: 4,
    versions: ['1.13', '1.13.1', '1.13.2', '1.14', '1.14.1', '1.14.2', '1.14.3', '1.14.4'],
  },
  { format: 5, versions: ['1.15', '1.15.1', '1.15.2', '1.16', '1.16.1'] },
  { format: 6, versions: ['1.16.2', '1.16.3', '1.16.4', '1.16.5'] },
  { format: 7, versions: ['1.17', '1.17.1'] },
  { format: 8, versions: ['1.18', '1.18.1', '1.18.2'] },
  { format: 9, versions: ['1.19', '1.19.1', '1.19.2'] },
  { format: 12, versions: ['1.19.3'] },
  { format: 13, versions: ['1.19.4'] },
  { format: 15, versions: ['1.20', '1.20.1'] },
  { format: 18, versions: ['1.20.2'] },
  { format: 22, versions: ['1.20.3', '1.20.4'] },
  { format: 32, versions: ['1.20.5', '1.20.6'] },
  { format: 34, versions: ['1.21', '1.21.1'] },
  { format: 42, versions: ['1.21.2', '1.21.3'] },
  { format: 46, versions: ['1.21.4'] },
  { format: 55, versions: ['1.21.5'] },
  { format: 63, versions: ['1.21.6'] },
  { format: 64, versions: ['1.21.7', '1.21.8'] },
]

function packFormatRange(zip: AdmZip): { min: number; max: number } | null {
  const data = readJson(zip, 'pack.mcmeta')
  const pack = data?.pack
  if (!pack || typeof pack !== 'object') return null

  const supported = pack.supported_formats
  if (Array.isArray(supported)) {
    const numbers = supported.map(Number).filter((value) => Number.isFinite(value))
    if (numbers.length > 0) return { min: Math.min(...numbers), max: Math.max(...numbers) }
  } else if (supported && typeof supported === 'object') {
    const min = Number(supported.min_inclusive)
    const max = Number(supported.max_inclusive)
    if (Number.isFinite(min) && Number.isFinite(max)) return { min, max }
  }

  const format = Number(pack.pack_format)
  if (Number.isFinite(format)) return { min: format, max: format }
  return null
}

function resourcePackCompatibility(zip: AdmZip): ContentCompatibilityFields | null {
  const range = packFormatRange(zip)
  if (!range) return null
  const gameVersions = Array.from(
    new Set(
      PACK_FORMATS.filter((item) => item.format >= range.min && item.format <= range.max).flatMap(
        (item) => item.versions,
      ),
    ),
  )
  return gameVersions.length > 0 ? { gameVersions } : null
}

/** Reads version/loader metadata straight out of an installed jar or zip. */
export async function readLocalCompatibility(
  filePath: string,
  kind: ContentKind,
): Promise<ContentCompatibilityFields | null> {
  if (kind === 'world' || kind === 'shader') return null

  let buffer: Buffer
  try {
    const stat = await fs.promises.stat(filePath)
    // A huge archive would freeze the main process while AdmZip reads it. Mods
    // and packs are almost always far below this, so skip only the outliers.
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return null
    // Read off the main thread; parsing only the zip directory and the small
    // metadata entry then costs a fraction of the old synchronous full read.
    buffer = await fs.promises.readFile(filePath)
  } catch {
    return null
  }

  let zip: AdmZip
  try {
    zip = new AdmZip(buffer)
  } catch {
    return null
  }

  try {
    if (kind === 'mod') return modCompatibility(zip)
    if (kind === 'resourcepack') return resourcePackCompatibility(zip)
    return null
  } catch {
    return null
  }
}

async function lookupCompatibility(
  instanceId: string,
  entry: InstalledContent,
): Promise<ContentCompatibilityFields | null> {
  const key = cacheKey(entry)
  if (lookupCache.has(key)) return lookupCache.get(key) ?? null

  let remote: ContentCompatibilityFields | null = null

  try {
    if (entry.provider === 'curseforge' && entry.projectId) {
      const fileId = Number(entry.fileId || entry.versionId)
      if (Number.isFinite(fileId) && fileId > 0) {
        remote = curseforgeFields(await getFile(Number(entry.projectId), fileId), entry.kind)
      }
    } else if (entry.versionId) {
      remote = modrinthFields(await getVersion(entry.versionId), entry.kind)
    }
  } catch {
    // Offline, a removed project or a missing CurseForge key: the local file
    // metadata is still enough to grey the entry out correctly.
  }

  // Read the archive only when the provider did not disclose versions. Most
  // installed files have remote metadata, so this avoids opening hundreds of
  // jars synchronously on the main process during a library refresh.
  let local: ContentCompatibilityFields | null = null
  if (!remote?.gameVersions?.length && !remote?.gameVersionRange) {
    await new Promise<void>((resolve) => setImmediate(resolve))
    local = await readLocalCompatibility(archivePath(instanceId, entry), entry.kind)
  }

  const merged = mergeFields(remote, local)
  lookupCache.set(key, merged)
  return merged
}

async function forEachLimit<T>(items: T[], limit: number, run: (item: T) => Promise<void>) {
  let cursor = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const item = items[cursor++]
        await run(item)
      }
    }),
  )
}

/**
 * Fills in `gameVersions`, `gameVersionRange` and `loaders` for every
 * installed mod/resource pack that does not have them yet, then persists the
 * result so the library can show per-version compatibility offline later.
 */
export async function enrichContent(instanceId: string): Promise<InstalledContent[]> {
  const entries = listContent(instanceId)
  const pending = entries.filter((entry) => !knownVersions(entry))
  if (pending.length === 0) return entries

  const meta = readMeta(instanceId)
  let changed = false

  await forEachLimit(pending, 4, async (entry) => {
    const fields = await lookupCompatibility(instanceId, entry)
    if (!fields) return
    const stored = meta.content.find(
      (item) => item.file === entry.file && item.kind === entry.kind && item.world === entry.world,
    )
    if (!stored) return
    Object.assign(stored, fields)
    changed = true
  })

  if (changed) writeMeta(instanceId, meta)
  return changed ? listContent(instanceId) : entries
}
