import AdmZip from 'adm-zip'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {
  ContentKind,
  CurseForgeCategory,
  CurseForgeFile,
  CurseForgeMod,
  CurseForgeSearchResult,
  CurseForgeStatus,
  Progress,
} from '../../shared/types'
import { curseforgeFields } from './content-fields'
import { downloadFile, formatBytes } from './http'
import { addContent } from './instances'
import { contentDir } from './mods'
import { addResourcePack } from './options'
import { gameDir } from './paths'
import { getSettings } from './store'

const OFFICIAL_BASE = 'https://api.curseforge.com/v1'
// CurseForge's official API requires a key. This public mirror serves the
// same read-only catalog endpoints, so browsing works without an account.
const PUBLIC_BASE = 'https://api.curse.tools/v1'
const UA = 'NebulaLauncher/1.4.0'
export const GAME_ID = 432

export const CLASS_IDS = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  shader: 6552,
  datapack: 6945,
  world: 17,
} as const

export type CfKind = keyof typeof CLASS_IDS

export const LOADER_IDS: Record<string, number> = {
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6,
}

const SORTS: Record<string, number> = {
  featured: 1,
  popularity: 2,
  updated: 3,
  name: 4,
  downloads: 6,
}

function configuredApiKey(): string {
  return ((getSettings().curseforgeApiKey || '').trim() || (process.env.CURSEFORGE_API_KEY || '').trim())
}

export function curseforgeStatus(): CurseForgeStatus {
  const key = configuredApiKey()
  if (key) {
    return { configured: true, source: (getSettings().curseforgeApiKey || '').trim() ? 'settings' : 'environment' }
  }
  return {
    configured: true,
    source: 'proxy',
    message: 'CurseForge browsing uses a public catalog mirror — no account or API key needed.',
  }
}

async function requestFull<T>(endpoint: string, publicOnly = false): Promise<T> {
  const key = publicOnly ? '' : configuredApiKey()
  const res = await fetch(`${key ? OFFICIAL_BASE : PUBLIC_BASE}${endpoint}`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': UA,
      ...(key ? { 'x-api-key': key } : {}),
    },
  })
  if (key && !publicOnly && (res.status === 401 || res.status === 403)) {
    // Keep browsing even if a saved key was revoked or expired.
    return requestFull<T>(endpoint, true)
  }
  if (!res.ok) {
    throw new Error(
      key
        ? `CurseForge request failed (${res.status}).`
        : `The public CurseForge catalog is unavailable right now (${res.status}). Try again shortly.`,
    )
  }
  return (await res.json()) as T
}

async function request<T>(endpoint: string): Promise<T> {
  const json = await requestFull<{ data: T }>(endpoint)
  return json.data
}

function mapFile(raw: any): CurseForgeFile {
  return {
    id: raw.id,
    modId: raw.modId,
    displayName: raw.displayName,
    fileName: raw.fileName,
    fileLength: raw.fileLength,
    releaseType: raw.releaseType === 2 ? 'beta' : raw.releaseType === 3 ? 'alpha' : 'release',
    gameVersions: raw.gameVersions ?? [],
    fileDate: raw.fileDate,
    downloadUrl: raw.downloadUrl ?? null,
  }
}

function mapMod(raw: any): CurseForgeMod {
  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug,
    summary: raw.summary ?? '',
    downloadCount: raw.downloadCount ?? 0,
    dateModified: raw.dateModified,
    dateCreated: raw.dateCreated,
    logo: raw.logo?.thumbnailUrl ?? raw.logo?.url,
    screenshots: (raw.screenshots ?? []).map((s: any) => s.url).filter(Boolean),
    categories: (raw.categories ?? []).map((c: any) => c.name),
    authors: (raw.authors ?? []).map((a: any) => ({ name: a.name, url: a.url })),
    latestFiles: (raw.latestFiles ?? []).map(mapFile),
    allowModDistribution: raw.allowModDistribution,
    classId: raw.classId,
    links: raw.links
      ? { websiteUrl: raw.links.websiteUrl, sourceUrl: raw.links.sourceUrl, wikiUrl: raw.links.wikiUrl }
      : undefined,
  }
}

export async function searchMods(params: {
  kind: CfKind
  query?: string
  gameVersion?: string
  loader?: string
  categoryId?: number
  sort?: keyof typeof SORTS
  index?: number
  pageSize?: number
}): Promise<CurseForgeSearchResult> {
  const query = new URLSearchParams()
  query.set('gameId', String(GAME_ID))
  query.set('classId', String(CLASS_IDS[params.kind]))
  query.set('pageSize', String(params.pageSize ?? 20))
  query.set('index', String(params.index ?? 0))
  query.set('sortField', String(SORTS[params.sort ?? 'featured']))
  query.set('sortOrder', 'desc')
  if (params.query) query.set('searchFilter', params.query)
  if (params.gameVersion) query.set('gameVersion', params.gameVersion)
  if (params.loader && LOADER_IDS[params.loader]) query.set('modLoaderType', String(LOADER_IDS[params.loader]))
  if (params.categoryId) query.set('categoryId', String(params.categoryId))

  const envelope = await requestFull<{
    data?: any[]
    pagination?: { totalCount: number; index: number; pageSize: number }
  }>(`/mods/search?${query.toString()}`)
  const items = (envelope.data ?? []).map(mapMod)
  const pagination = envelope.pagination ?? { totalCount: items.length, index: params.index ?? 0, pageSize: params.pageSize ?? 20 }
  return {
    items,
    total: pagination.totalCount ?? items.length,
    index: pagination.index ?? 0,
    pageSize: pagination.pageSize ?? 20,
  }
}

export async function getMod(modId: number): Promise<CurseForgeMod> {
  return mapMod(await request<any>(`/mods/${modId}`))
}

export async function getModDescription(modId: number): Promise<string> {
  const html = await request<string>(`/mods/${modId}/description`)
  return typeof html === 'string' ? html : ''
}

export async function getModFiles(
  modId: number,
  opts: { gameVersion?: string; loader?: string } = {},
): Promise<CurseForgeFile[]> {
  const query = new URLSearchParams({ pageSize: '50' })
  if (opts.gameVersion) query.set('gameVersion', opts.gameVersion)
  if (opts.loader && LOADER_IDS[opts.loader]) query.set('modLoaderType', String(LOADER_IDS[opts.loader]))
  const files = await request<any[]>(`/mods/${modId}/files?${query.toString()}`)
  return files.map(mapFile)
}

export async function getFile(modId: number, fileId: number): Promise<CurseForgeFile> {
  return mapFile(await request<any>(`/mods/${modId}/files/${fileId}`))
}

export async function fileDownloadUrl(modId: number, file: CurseForgeFile): Promise<string> {
  if (file.downloadUrl) return file.downloadUrl
  const url = await request<string | null>(`/mods/${modId}/files/${file.id}/download-url`)
  if (!url) {
    throw new Error('The author disabled third-party downloads for this file — download it from curseforge.com.')
  }
  return url
}

export async function getCategories(kind: CfKind): Promise<CurseForgeCategory[]> {
  const categories = await request<any[]>(`/categories?gameId=${GAME_ID}&classId=${CLASS_IDS[kind]}`)
  return categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug, iconUrl: c.iconUrl }))
}

let versionCache: { at: number; list: string[] } | null = null

export async function getGameVersions(): Promise<string[]> {
  if (versionCache && Date.now() - versionCache.at < 30 * 60 * 1000) return versionCache.list
  const versions = await request<any[]>(`/minecraft/version`)
  const list = versions
    .map((v) => v.versionString as string)
    .filter((v) => /^\d+\.\d+(\.\d+)?$/.test(v))
    .sort((a, b) => {
      const pa = a.split('.').map(Number)
      const pb = b.split('.').map(Number)
      for (let i = 0; i < 3; i++) {
        if ((pb[i] ?? 0) !== (pa[i] ?? 0)) return (pb[i] ?? 0) - (pa[i] ?? 0)
      }
      return 0
    })
  versionCache = { at: Date.now(), list }
  return list
}

export function kindForClass(classId?: number): ContentKind {
  switch (classId) {
    case CLASS_IDS.resourcepack:
      return 'resourcepack'
    case CLASS_IDS.shader:
      return 'shader'
    case CLASS_IDS.datapack:
      return 'datapack'
    case CLASS_IDS.world:
      return 'world'
    default:
      return 'mod'
  }
}

export async function installCurseForgeContent(
  instanceId: string,
  mod: CurseForgeMod,
  file: CurseForgeFile,
  onProgress?: (progress: Progress) => void,
  world?: string,
): Promise<{ file: string; title: string; versionName: string; kind: ContentKind; size: number }> {
  const kind = kindForClass(mod.classId)
  const dir = contentDir(instanceId, kind, world)
  fs.mkdirSync(dir, { recursive: true })
  const dest = path.join(dir, file.fileName)

  const total = file.fileLength || 0
  let received = 0
  let lastReport = 0
  const report = (force = false) => {
    const now = Date.now()
    if (!force && now - lastReport < 150) return
    lastReport = now
    const current = total ? Math.min(received, total) : 0
    onProgress?.({
      stage: `Downloading ${mod.name}`,
      detail: total ? `${formatBytes(current)} / ${formatBytes(total)}` : file.fileName,
      current,
      total: total || 1,
    })
  }

  report(true)
  const url = await fileDownloadUrl(mod.id, file)
  await downloadFile(url, dest, {
    skipExisting: false,
    onBytes: (bytes) => {
      received += bytes
      report()
    },
  })
  report(true)
  const size = fs.existsSync(dest) ? fs.statSync(dest).size : file.fileLength

  addContent(instanceId, {
    file: file.fileName,
    projectId: String(mod.id),
    versionId: String(file.id),
    fileId: String(file.id),
    title: mod.name,
    versionName: file.displayName,
    iconUrl: mod.logo,
    author: mod.authors[0]?.name,
    kind,
    enabled: true,
    installedAt: Date.now(),
    size,
    provider: 'curseforge',
    ...curseforgeFields(file, kind),
    ...(kind === 'datapack' && world ? { world } : {}),
  })

  if (kind === 'resourcepack') addResourcePack(instanceId, file.fileName)

  onProgress?.({ stage: 'Installed', detail: mod.name, current: 1, total: 1 })
  return { file: file.fileName, title: mod.name, versionName: file.displayName, kind, size }
}

type CfManifest = {
  minecraft: { version: string; modLoaders: { id: string; primary: boolean }[] }
  manifestType: string
  manifestVersion: number
  name: string
  version: string
  author: string
  files: { projectID: number; fileID: number; required: boolean }[]
  overrides: string
}

function parseLoaderId(id: string): { loader: string; version?: string } {
  const [rawLoader, ...rest] = id.split('-')
  const loader = rawLoader.toLowerCase()
  const version = rest.join('-') || undefined
  if (loader === 'forge' || loader === 'neoforge' || loader === 'fabric' || loader === 'quilt') {
    return { loader, version }
  }
  return { loader: 'vanilla' }
}

async function mapLimit<T, R>(items: T[], limit: number, run: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let cursor = 0
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
      while (cursor < items.length) {
        const index = cursor++
        out[index] = await run(items[index], index)
      }
    }),
  )
  return out
}

export type CfPackResult = {
  mcVersion: string
  loader: string
  loaderVersion?: string
  name: string
  iconUrl?: string
}

/** Install a CurseForge modpack (.zip with manifest.json + overrides) into an existing instance. */
export async function installCurseForgePack(
  instanceId: string,
  mod: CurseForgeMod,
  file: CurseForgeFile,
  onProgress: (progress: Progress) => void,
): Promise<CfPackResult> {
  const tmp = path.join(os.tmpdir(), `nebula-cf-${file.id}.zip`)
  const packTotal = file.fileLength || 0
  let packReceived = 0
  let packReported = 0
  const reportPack = (force = false) => {
    const now = Date.now()
    if (!force && now - packReported < 150) return
    packReported = now
    const current = packTotal ? Math.min(packReceived, packTotal) : 0
    onProgress({
      stage: 'Downloading modpack',
      detail: packTotal ? `${formatBytes(current)} / ${formatBytes(packTotal)}` : file.fileName,
      current,
      total: packTotal || 1,
    })
  }

  reportPack(true)
  await downloadFile(await fileDownloadUrl(mod.id, file), tmp, {
    skipExisting: false,
    onBytes: (bytes) => {
      packReceived += bytes
      reportPack()
    },
  })
  reportPack(true)

  const zip = new AdmZip(tmp)
  const manifestEntry = zip.getEntry('manifest.json')
  if (!manifestEntry) throw new Error('That file is not a valid CurseForge modpack (no manifest.json).')
  const manifest = JSON.parse(manifestEntry.getData().toString('utf8')) as CfManifest

  const target = gameDir(instanceId)
  fs.mkdirSync(target, { recursive: true })

  const overrideRoot = (manifest.overrides || 'overrides').replace(/\/$/, '')
  onProgress({ stage: 'Extracting overrides', detail: overrideRoot, current: 0, total: 1 })
  let extracted = 0
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue
    const name = entry.entryName
    if (!name.startsWith(`${overrideRoot}/`)) continue
    const relative = name.slice(overrideRoot.length + 1)
    const dest = path.join(target, relative)
    await fs.promises.mkdir(path.dirname(dest), { recursive: true })
    await fs.promises.writeFile(dest, entry.getData())
    extracted += 1
    if (extracted % 50 === 0) await new Promise<void>((resolve) => setImmediate(resolve))
  }

  const files = (manifest.files ?? []).filter((f) => f.required !== false)
  let done = 0
  onProgress({ stage: 'Downloading modpack files', detail: `${files.length} files`, current: 0, total: files.length })

  await mapLimit(files, 4, async (entry) => {
    try {
      const [cfFile, innerMod] = await Promise.all([getFile(entry.projectID, entry.fileID), getMod(entry.projectID)])
      const url = await fileDownloadUrl(entry.projectID, cfFile)
      const dest = path.join(target, 'mods', cfFile.fileName)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      await downloadFile(url, dest, { skipExisting: true })
      addContent(instanceId, {
        file: cfFile.fileName,
        projectId: String(innerMod.id),
        versionId: String(cfFile.id),
        fileId: String(cfFile.id),
        title: innerMod.name,
        versionName: cfFile.displayName,
        iconUrl: innerMod.logo,
        author: innerMod.authors[0]?.name,
        kind: 'mod',
        enabled: true,
        installedAt: Date.now(),
        size: cfFile.fileLength,
        provider: 'curseforge',
        ...curseforgeFields(cfFile, 'mod'),
      })
    } catch {
      /* a single blocked file should not stop the whole pack */
    }
    done++
    onProgress({ stage: 'Downloading modpack files', detail: `${done}/${files.length}`, current: done, total: files.length })
  })

  fs.rmSync(tmp, { force: true })

  const primaryLoader = manifest.minecraft?.modLoaders?.find((l) => l.primary) ?? manifest.minecraft?.modLoaders?.[0]
  const parsed = primaryLoader ? parseLoaderId(primaryLoader.id) : { loader: 'vanilla' as const }

  onProgress({ stage: 'Pack files ready', detail: manifest.name, current: 1, total: 1 })

  return {
    mcVersion: manifest.minecraft?.version ?? '1.20.1',
    loader: parsed.loader,
    loaderVersion: parsed.version,
    name: manifest.name || mod.name,
    iconUrl: mod.logo,
  }
}
