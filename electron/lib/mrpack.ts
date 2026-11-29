import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { ContentKind, Progress } from '../../shared/types'
import { downloadFile, formatBytes, runPool } from './http'
import { gameDir } from './paths'
import { addContent } from './instances'
import { getProjects, getVersion } from './modrinth'

type MrpackIndex = {
  formatVersion: number
  game: string
  versionId: string
  name: string
  summary?: string
  files: {
    path: string
    hashes: Record<string, string>
    env?: { client?: string; server?: string }
    downloads: string[]
    fileSize: number
  }[]
  dependencies: Record<string, string>
}

export type ModpackResult = {
  mcVersion: string
  loader: string
  loaderVersion?: string
  name: string
}

function parseModrinthDownload(url: string | undefined): { projectId: string; versionId: string } | null {
  if (!url) return null
  const match = url.match(/\/data\/([^/]+)\/versions\/([^/]+)(?:\/|$)/i)
  if (!match) return null
  return { projectId: match[1], versionId: match[2] }
}

export async function installMrpack(
  instanceId: string,
  projectId: string,
  versionId: string,
  onProgress: (p: Progress) => void,
): Promise<ModpackResult> {
  const version = await getVersion(versionId)
  const file = version.files.find((f) => f.filename.endsWith('.mrpack')) ?? version.files[0]
  if (!file) throw new Error('This modpack version has no downloadable file.')

  const tmp = path.join(os.tmpdir(), `nebula-${versionId}.mrpack`)
  const packTotal = file.size || 0
  let packReceived = 0
  let packReported = 0
  const reportPack = (force = false) => {
    const now = Date.now()
    if (!force && now - packReported < 150) return
    packReported = now
    const current = packTotal ? Math.min(packReceived, packTotal) : 0
    onProgress({
      stage: 'Downloading modpack',
      detail: packTotal ? `${formatBytes(current)} / ${formatBytes(packTotal)}` : file.filename,
      current,
      total: packTotal || 1,
    })
  }

  reportPack(true)
  await downloadFile(file.url, tmp, {
    skipExisting: false,
    onBytes: (bytes) => {
      packReceived += bytes
      reportPack()
    },
  })
  reportPack(true)

  onProgress({ stage: 'Reading modpack', detail: 'modrinth.index.json', current: 0, total: 1 })
  const zip = new AdmZip(tmp)
  const indexEntry = zip.getEntry('modrinth.index.json')
  if (!indexEntry) throw new Error('This file is not a valid Modrinth modpack (.mrpack).')
  const index = JSON.parse(indexEntry.getData().toString('utf8')) as MrpackIndex

  const target = gameDir(instanceId)
  fs.mkdirSync(target, { recursive: true })

  const files = index.files.filter((f) => f.env?.client !== 'unsupported')
  let done = 0
  onProgress({ stage: 'Downloading modpack files', detail: `${files.length} files`, current: 0, total: files.length })

  await runPool(
    files,
    async (entry) => {
      const dest = path.join(target, entry.path)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      const url = entry.downloads[0]
      if (url) {
        try {
          await downloadFile(url, dest, { skipExisting: false })
        } catch {
          /* one optional file failing should not stop the pack */
        }
      }
      done++
      onProgress({ stage: 'Downloading modpack files', detail: `${done}/${files.length}`, current: done, total: files.length })
    },
    10,
  )

  onProgress({ stage: 'Extracting overrides', detail: 'overrides/', current: 0, total: 1 })
  let extracted = 0
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue
    const name = entry.entryName
    let relative: string | null = null
    if (name.startsWith('overrides/')) relative = name.slice('overrides/'.length)
    else if (name.startsWith('client-overrides/')) relative = name.slice('client-overrides/'.length)
    if (!relative) continue
    const dest = path.join(target, relative)
    await fs.promises.mkdir(path.dirname(dest), { recursive: true })
    await fs.promises.writeFile(dest, entry.getData())
    extracted += 1
    if (extracted % 50 === 0) await new Promise<void>((resolve) => setImmediate(resolve))
  }

  fs.rmSync(tmp, { force: true })

  // Register the pack's jar/zip files so they show up (and can be toggled)
  // in the instance's Mods / Resource Packs / Shaders tabs.
  const kindFor = (p: string): ContentKind | null => {
    if (p.startsWith('mods/') && p.endsWith('.jar')) return 'mod'
    if (p.startsWith('resourcepacks/')) return 'resourcepack'
    if (p.startsWith('shaderpacks/')) return 'shader'
    if (p.startsWith('datapacks/')) return 'datapack'
    return null
  }
  const packFiles = files.flatMap((entry) => {
    const kind = kindFor(entry.path)
    const file = entry.path.split('/').pop()
    if (!kind || !file) return []
    return [
      {
        entry,
        kind,
        file,
        source: parseModrinthDownload(entry.downloads?.[0]),
      },
    ]
  })

  // Modrinth download URLs carry the project and version IDs. Resolve them
  // once so pack files keep their real artwork and full project names.
  const projectIds = [...new Set(packFiles.map((item) => item.source?.projectId).filter(Boolean))] as string[]
  const projects = new Map<string, { id: string; title: string; icon_url: string | null }>()
  if (projectIds.length > 0) {
    onProgress({ stage: 'Reading mod details', detail: `${projectIds.length} projects`, current: 0, total: 1 })
    for (let index = 0; index < projectIds.length; index += 100) {
      try {
        const resolved = await getProjects(projectIds.slice(index, index + 100))
        for (const project of resolved) projects.set(project.id, project)
      } catch {
        // Pack installation should still succeed if artwork metadata is unavailable.
      }
    }
  }

  for (const { entry, kind, file, source } of packFiles) {
    const project = source ? projects.get(source.projectId) : undefined
    const fallbackTitle = file.replace(/\.(jar|zip)$/i, '')
    addContent(instanceId, {
      file,
      projectId: project?.id ?? '',
      versionId: source?.versionId ?? '',
      title: project?.title ?? fallbackTitle,
      versionName: fallbackTitle,
      iconUrl: project?.icon_url ?? undefined,
      kind,
      enabled: true,
      installedAt: Date.now(),
      size: entry.fileSize,
      ...(source ? { provider: 'modrinth' as const } : { provider: 'manual' as const }),
    })
  }

  const dependencies = index.dependencies ?? {}
  let loader = 'vanilla'
  let loaderVersion: string | undefined
  if (dependencies['fabric-loader']) {
    loader = 'fabric'
    loaderVersion = dependencies['fabric-loader']
  } else if (dependencies['quilt-loader']) {
    loader = 'quilt'
    loaderVersion = dependencies['quilt-loader']
  } else if (dependencies['neoforge']) {
    loader = 'neoforge'
    loaderVersion = dependencies['neoforge']
  } else if (dependencies['forge']) {
    loader = 'forge'
    loaderVersion = dependencies['forge']
  }

  onProgress({ stage: 'Ready', detail: index.name, current: 1, total: 1 })

  return {
    mcVersion: dependencies.minecraft ?? '1.20.1',
    loader,
    loaderVersion,
    name: index.name,
  }
}
