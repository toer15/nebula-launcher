import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { Progress } from '../../shared/types'
import { downloadFile, fetchJson, runPool } from './http'
import { nativeClassifier, osName, resolveVersion, rulesAllow, type Library, type VersionJson } from './mojang'
import { assetsDir, librariesDir, versionsDir } from './paths'

const ASSET_BASE = 'https://resources.download.minecraft.net'
const LIBRARY_BASE = 'https://libraries.minecraft.net/'

export type InstallOptions = {
  concurrency?: number
  onProgress?: (progress: Progress) => void
  signal?: AbortSignal
  /** Reuse an already-downloaded client jar instead of downloading it again. */
  clientJarSource?: string
}

export function libraryPath(lib: Library): string | null {
  if (lib.downloads?.artifact?.path) return path.join(librariesDir(), lib.downloads.artifact.path)
  if (lib.name) {
    const [group, artifact, version, classifier] = lib.name.split(':')
    if (!group || !artifact || !version) return null
    const file = classifier ? `${artifact}-${version}-${classifier}.jar` : `${artifact}-${version}.jar`
    return path.join(librariesDir(), group.replace(/\./g, '/'), artifact, version, file)
  }
  return null
}

export function clientJarPath(versionId: string) {
  return path.join(versionsDir(), versionId, `${versionId}.jar`)
}

export function nativesDir(versionId: string) {
  return path.join(versionsDir(), versionId, 'natives')
}

/** Old asset indexes are served from a virtual folder instead of objects/. */
export function legacyAssetsId(version: VersionJson): string | null {
  const id = version.assetIndex?.id ?? version.assets
  return id === 'legacy' || id === 'pre-1.6' ? id : null
}

export function virtualAssetsDir(id: string) {
  return path.join(assetsDir(), 'virtual', id)
}

function mavenUrl(lib: Library): string | null {
  if (lib.downloads?.artifact?.url) return lib.downloads.artifact.url
  if (!lib.name) return null
  const [group, artifact, version, classifier] = lib.name.split(':')
  if (!group || !artifact || !version) return null
  // Old Forge profiles list Mojang libraries without an explicit repository;
  // those live on libraries.minecraft.net. Native-only entries have no main
  // artifact and must not be requested from that repository.
  if (!lib.url && lib.natives && !lib.downloads?.artifact) return null
  const base = lib.url ? (lib.url.endsWith('/') ? lib.url : `${lib.url}/`) : LIBRARY_BASE
  const rel = `${group.replace(/\./g, '/')}/${artifact}/${version}/${artifact}-${version}${classifier ? `-${classifier}` : ''}.jar`
  return base + rel
}

async function extractNatives(jarPath: string, target: string) {
  const zip = new AdmZip(jarPath)
  fs.mkdirSync(target, { recursive: true })
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue
    const name = entry.entryName
    if (name.startsWith('META-INF/')) continue
    if (!/\.(dll|so|dylib|jnilib)$/i.test(name)) continue
    const out = path.join(target, path.basename(name))
    fs.writeFileSync(out, entry.getData())
  }
}

export async function installVersion(versionId: string, options: InstallOptions = {}): Promise<void> {
  const { onProgress = () => {}, concurrency = 12, signal } = options

  onProgress({ stage: 'Resolving version', detail: versionId, current: 0, total: 1 })
  const version: VersionJson = await resolveVersion(versionId)

  const versionDir = path.join(versionsDir(), versionId)
  fs.mkdirSync(versionDir, { recursive: true })

  // 1. Client jar
  if (version.downloads?.client) {
    const target = clientJarPath(versionId)
    if (options.clientJarSource && fs.existsSync(options.clientJarSource) && !fs.existsSync(target)) {
      onProgress({ stage: 'Copying client', detail: versionId, current: 0, total: 1 })
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(options.clientJarSource, target)
    } else {
      onProgress({ stage: 'Downloading client', detail: `${versionId}.jar`, current: 0, total: 1 })
      await downloadFile(version.downloads.client.url, target, { signal, sha1: version.downloads.client.sha1 })
    }
  }

  // 2. Libraries
  const libs = (version.libraries ?? []).filter((lib) => rulesAllow(lib.rules))
  const natives = nativesDir(versionId)
  fs.rmSync(natives, { recursive: true, force: true })
  fs.mkdirSync(natives, { recursive: true })

  let libDone = 0
  onProgress({ stage: 'Downloading libraries', detail: `${libs.length} libraries`, current: 0, total: libs.length })
  await runPool(
    libs,
    async (lib) => {
      try {
        const dest = libraryPath(lib)
        const url = mavenUrl(lib)
        if (dest && url) await downloadFile(url, dest, { signal, sha1: lib.downloads?.artifact?.sha1 })
        const classifier = nativeClassifier(lib)
        if (classifier && lib.downloads?.classifiers?.[classifier]) {
          const native = lib.downloads.classifiers[classifier]
          const nativeDest = path.join(librariesDir(), native.path)
          await downloadFile(native.url, nativeDest, { signal, sha1: native.sha1 })
          await extractNatives(nativeDest, natives)
        }
      } catch (err: any) {
        // A missing required library is exactly what makes an installed
        // version crash on launch, so surface it instead of marking the
        // version ready while it is incomplete.
        throw new Error(`Could not install library ${lib.name}: ${err?.message ?? 'download failed'}`)
      }
      libDone++
      onProgress({ stage: 'Downloading libraries', detail: `${libDone}/${libs.length}`, current: libDone, total: libs.length })
    },
    concurrency,
  )

  // 3. Assets
  if (version.assetIndex) {
    const indexFile = path.join(assetsDir(), 'indexes', `${version.assetIndex.id}.json`)
    onProgress({ stage: 'Downloading asset index', detail: version.assetIndex.id, current: 0, total: 1 })
    await downloadFile(version.assetIndex.url, indexFile, { signal, sha1: version.assetIndex.sha1 })

    const index = JSON.parse(fs.readFileSync(indexFile, 'utf8')) as {
      objects: Record<string, { hash: string; size: number }>
    }
    const entries = Object.values(index.objects ?? {})
    let done = 0
    onProgress({ stage: 'Downloading assets', detail: `${entries.length} files`, current: 0, total: entries.length })

    await runPool(
      entries,
      async (obj) => {
        const sub = obj.hash.slice(0, 2)
        const dest = path.join(assetsDir(), 'objects', sub, obj.hash)
        if (!fs.existsSync(dest)) {
          await downloadFile(`${ASSET_BASE}/${sub}/${obj.hash}`, dest, { signal, sha1: obj.hash })
        }
        done++
        if (done % 25 === 0 || done === entries.length) {
          onProgress({ stage: 'Downloading assets', detail: `${done}/${entries.length}`, current: done, total: entries.length })
        }
      },
      Math.max(concurrency, 16),
    )

    // Minecraft 1.6 and older read assets from a plain folder tree rather than
    // the hashed objects store. Build that virtual tree so old versions get
    // their sounds, languages and textures.
    const legacyId = legacyAssetsId(version)
    if (legacyId) {
      onProgress({ stage: 'Preparing legacy assets', detail: legacyId, current: 0, total: 1 })
      const virtual = virtualAssetsDir(legacyId)
      for (const [name, obj] of Object.entries(index.objects ?? {})) {
        const source = path.join(assetsDir(), 'objects', obj.hash.slice(0, 2), obj.hash)
        const target = path.join(virtual, name)
        const relative = path.relative(virtual, target)
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) continue
        if (fs.existsSync(target)) continue
        try {
          fs.mkdirSync(path.dirname(target), { recursive: true })
          try {
            fs.linkSync(source, target)
          } catch {
            fs.copyFileSync(source, target)
          }
        } catch {
          // A missing sound or language file must not fail the install.
        }
      }
      onProgress({ stage: 'Preparing legacy assets', detail: `${entries.length} files`, current: 1, total: 1 })
    }
  }

  // 4. Logging config
  if (version.logging?.client?.file) {
    const logFile = version.logging.client.file
    const dest = path.join(assetsDir(), 'log_configs', logFile.id)
    try {
      await downloadFile(logFile.url, dest, { signal, sha1: logFile.sha1 })
    } catch {
      /* non fatal */
    }
  }

  // Only written once every step above succeeded. Completeness checks use it
  // to avoid re-walking thousands of asset objects on every page load, while
  // an interrupted install never gets one and is therefore never called ready.
  fs.writeFileSync(
    path.join(versionDir, '.nebula-complete'),
    JSON.stringify({ versionId, completedAt: Date.now() }),
    'utf8',
  )

  onProgress({ stage: 'Ready', detail: versionId, current: 1, total: 1 })
}

export async function isVersionInstalled(versionId: string): Promise<boolean> {
  const jar = clientJarPath(versionId)
  const json = path.join(versionsDir(), versionId, `${versionId}.json`)
  return fs.existsSync(jar) && fs.existsSync(json)
}

/**
 * A version is only complete when every library it needs (and its extracted
 * natives) is on disk. A loader install that crashed after writing the version
 * jar/JSON would otherwise look ready and then crash on launch.
 */
export async function isVersionComplete(versionId: string): Promise<boolean> {
  if (!(await isVersionInstalled(versionId))) return false

  let version: VersionJson
  try {
    version = await resolveVersion(versionId)
  } catch {
    return false
  }

  let needsNatives = false
  for (const lib of version.libraries ?? []) {
    if (!rulesAllow(lib.rules)) continue

    const classifier = nativeClassifier(lib)
    if (classifier) {
      needsNatives = true
      const native = lib.downloads?.classifiers?.[classifier]
      if (native && !fs.existsSync(path.join(librariesDir(), native.path))) return false
      continue
    }

    // Only require libraries the installer can actually fetch (an artifact
    // URL, a repository URL, or the default Mojang library repository),
    // otherwise an entry with just a path would force a reinstall every time
    // and never succeed.
    if (!mavenUrl(lib)) continue
    const target = libraryPath(lib)
    if (target && !fs.existsSync(target)) return false
  }

  if (needsNatives) {
    const extracted = nativesDir(versionId)
    if (!fs.existsSync(extracted) || fs.readdirSync(extracted).length === 0) return false
  }

  // A completed install writes a marker after the asset phase. Without one
  // (an older install or one cancelled during assets) verify every object the
  // version references, since the client jar and libraries can be complete
  // while the asset store is not.
  const marker = path.join(versionsDir(), versionId, '.nebula-complete')
  if (!fs.existsSync(marker) && version.assetIndex) {
    const indexFile = path.join(assetsDir(), 'indexes', `${version.assetIndex.id}.json`)
    if (!fs.existsSync(indexFile)) return false
    try {
      const index = JSON.parse(fs.readFileSync(indexFile, 'utf8')) as {
        objects?: Record<string, { hash: string }>
      }
      for (const obj of Object.values(index.objects ?? {})) {
        if (!fs.existsSync(path.join(assetsDir(), 'objects', obj.hash.slice(0, 2), obj.hash))) return false
      }
    } catch {
      return false
    }
  }

  const legacy = legacyAssetsId(version)
  if (legacy) {
    const virtual = virtualAssetsDir(legacy)
    if (!fs.existsSync(virtual) || fs.readdirSync(virtual).length === 0) return false
  }

  return true
}

export async function versionInstalledSize(versionId: string): Promise<number> {
  const jar = clientJarPath(versionId)
  try {
    return fs.statSync(jar).size
  } catch {
    return 0
  }
}

export async function fetchAssetIndexSummary(versionId: string) {
  const version = await resolveVersion(versionId)
  if (!version.assetIndex) return null
  const data = await fetchJson<{ objects: Record<string, { size: number }> }>(version.assetIndex.url)
  const count = Object.keys(data.objects ?? {}).length
  const size = Object.values(data.objects ?? {}).reduce((acc, o) => acc + o.size, 0)
  return { count, size, id: version.assetIndex.id, totalSize: version.assetIndex.totalSize }
}

export { osName }
