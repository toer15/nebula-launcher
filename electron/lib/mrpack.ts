import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { ContentKind, Progress } from '../../shared/types'
import { downloadFile, runPool } from './http'
import { gameDir } from './paths'
import { addContent } from './instances'
import { getVersion } from './modrinth'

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
  onProgress({ stage: 'Downloading modpack', detail: file.filename, current: 0, total: 1 })
  await downloadFile(file.url, tmp, { skipExisting: false })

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
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue
    const name = entry.entryName
    let relative: string | null = null
    if (name.startsWith('overrides/')) relative = name.slice('overrides/'.length)
    else if (name.startsWith('client-overrides/')) relative = name.slice('client-overrides/'.length)
    if (!relative) continue
    const dest = path.join(target, relative)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, entry.getData())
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
  for (const entry of files) {
    const kind = kindFor(entry.path)
    if (!kind) continue
    const file = entry.path.split('/').pop()
    if (!file) continue
    addContent(instanceId, {
      file,
      projectId: '',
      versionId,
      title: file.replace(/\.(jar|zip)$/i, ''),
      versionName: '',
      kind,
      enabled: true,
      installedAt: Date.now(),
      size: entry.fileSize,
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
