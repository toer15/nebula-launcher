import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { Progress } from '../../shared/types'
import { downloadFile, fetchJson, formatBytes, runPool } from './http'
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

/**
 * A jar that stops mid-write still exists and can even have a plausible size,
 * but Java rejects it with "zip END header not found". Read the zip directory
 * footer instead of trusting the file's presence.
 */
export function isValidJarFile(file: string): boolean {
  let fd: number | null = null
  try {
    const stat = fs.statSync(file)
    if (!stat.isFile() || stat.size < 22) return false
    fd = fs.openSync(file, 'r')

    const head = Buffer.alloc(4)
    fs.readSync(fd, head, 0, 4, 0)
    if (head.readUInt32LE(0) !== 0x04034b50) return false

    const tailSize = Math.min(stat.size, 65557 + 22)
    const tail = Buffer.alloc(tailSize)
    fs.readSync(fd, tail, 0, tailSize, stat.size - tailSize)
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) !== 0x06054b50) continue
      const commentLength = tail.readUInt16LE(i + 20)
      if (i + 22 + commentLength !== tail.length) continue
      const centralSize = tail.readUInt32LE(i + 12)
      const centralOffset = tail.readUInt32LE(i + 16)
      return centralOffset + centralSize <= stat.size
    }
    return false
  } catch {
    return false
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd)
      } catch {
        /* already closed */
      }
    }
  }
}

export function versionJarFiles(versionId: string): string[] {
  try {
    const dir = path.join(versionsDir(), versionId)
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.jar$/i.test(entry.name))
      .map((entry) => path.join(dir, entry.name))
  } catch {
    return []
  }
}

export function invalidVersionJars(versionId: string): string[] {
  return versionJarFiles(versionId).filter((file) => !isValidJarFile(file))
}

export function versionJarsValid(versionId: string): boolean {
  const files = versionJarFiles(versionId)
  return files.length > 0 && files.every(isValidJarFile)
}

/** Forge 1.13+ and NeoForge split the client into generated slim/extra jars. */
export function usesSplitClientJars(mcVersion: string): boolean {
  const [major, minor] = mcVersion.split('.').map((part) => Number(part))
  return major > 1 || (major === 1 && minor >= 13)
}

function splitClientJarFiles(mcVersion: string): string[] {
  const base = path.join(librariesDir(), 'net', 'minecraft', 'client')
  if (!fs.existsSync(base)) return []
  const files: string[] = []
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (entry.name !== mcVersion && !entry.name.startsWith(`${mcVersion}-`)) continue
    const dir = path.join(base, entry.name)
    for (const file of fs.readdirSync(dir)) {
      if (/-(slim|extra|srg)\.jar$/i.test(file)) files.push(path.join(dir, file))
    }
  }
  return files
}

export function invalidSplitClientJars(mcVersion: string): string[] {
  return splitClientJarFiles(mcVersion).filter((file) => !isValidJarFile(file))
}

export function splitClientJarsValid(mcVersion: string): boolean {
  if (!usesSplitClientJars(mcVersion)) return true
  const files = splitClientJarFiles(mcVersion)
  const hasSlim = files.some((file) => /-slim\.jar$/i.test(file))
  const hasExtra = files.some((file) => /-extra\.jar$/i.test(file))
  return hasSlim && hasExtra && files.every(isValidJarFile)
}

export function removeSplitClientJars(mcVersion: string) {
  for (const file of splitClientJarFiles(mcVersion)) fs.rmSync(file, { force: true })
}

export type SplitJarBackup = { source: string; backup: string }

/**
 * Forge installers write the split client jars into shared libraries. Keep a
 * copy of a working set so cancelling a new build cannot leave every Forge
 * instance for this Minecraft version with truncated jars.
 */
export function backupSplitClientJars(mcVersion: string): SplitJarBackup[] {
  restoreStaleSplitClientJarBackups(mcVersion)
  const backups: SplitJarBackup[] = []
  for (const file of splitClientJarFiles(mcVersion)) {
    if (!isValidJarFile(file)) continue
    const backup = `${file}.nebula-backup`
    try {
      fs.copyFileSync(file, backup)
      backups.push({ source: file, backup })
    } catch {
      /* best effort: the install still validates before it is marked ready */
    }
  }
  return backups
}

export function restoreStaleSplitClientJarBackups(mcVersion: string) {
  for (const file of splitClientJarFiles(mcVersion)) {
    const backup = `${file}.nebula-backup`
    if (!fs.existsSync(backup)) continue
    try {
      fs.copyFileSync(backup, file)
      fs.rmSync(backup, { force: true })
    } catch {
      /* leave it for the next attempt */
    }
  }
}

export function restoreSplitClientJars(backups: SplitJarBackup[]) {
  for (const { source, backup } of backups) {
    try {
      if (!fs.existsSync(backup)) continue
      fs.copyFileSync(backup, source)
      fs.rmSync(backup, { force: true })
    } catch {
      /* leave it for the next attempt */
    }
  }
}

export function discardSplitClientJarBackups(backups: SplitJarBackup[]) {
  for (const { backup } of backups) fs.rmSync(backup, { force: true })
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
  // Never leave a completion marker behind while files are being replaced.
  fs.rmSync(path.join(versionDir, '.nebula-complete'), { force: true })

  // 1. Client jar
  if (version.downloads?.client) {
    const target = clientJarPath(versionId)
    if (fs.existsSync(target) && !isValidJarFile(target)) {
      // A Forge/NeoForge version jar is produced by its installer, not by the
      // vanilla client download. Only the installer may rebuild that one.
      if (/forge/i.test(versionId)) {
        throw new Error('The installed loader jar is corrupted. Reinstall the loader.')
      }
      fs.rmSync(target, { force: true })
    }
    if (options.clientJarSource && fs.existsSync(options.clientJarSource) && !fs.existsSync(target)) {
      onProgress({ stage: 'Copying client', detail: versionId, current: 0, total: 1 })
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(options.clientJarSource, target)
      onProgress({ stage: 'Copying client', detail: versionId, current: 1, total: 1 })
    } else {
      const total = version.downloads.client.size ?? 0
      let received = 0
      let lastReport = 0
      const report = (force = false) => {
        const now = Date.now()
        if (!force && now - lastReport < 150) return
        lastReport = now
        const current = total ? Math.min(received, total) : 0
        onProgress({
          stage: 'Downloading client',
          detail: total ? `${formatBytes(current)} / ${formatBytes(total)}` : `${versionId}.jar`,
          current,
          total: total || 1,
        })
      }
      onProgress({ stage: 'Downloading client', detail: `${versionId}.jar`, current: 0, total: total || 1 })
      await downloadFile(version.downloads.client.url, target, {
        signal,
        sha1: version.downloads.client.sha1,
        onBytes: (bytes) => {
          received += bytes
          report()
        },
      })
      report(true)
    }
    if (!isValidJarFile(target)) {
      throw new Error(`The client jar for ${versionId} is corrupted. Try installing again.`)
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

  // Only written once every step above succeeded. The asset stamp catches
  // objects deleted after this install without re-walking thousands of files
  // on every page load.
  fs.writeFileSync(
    path.join(versionDir, '.nebula-complete'),
    JSON.stringify({
      versionId,
      completedAt: Date.now(),
      assetsStamp: version.assetIndex ? assetStoreStamp(version.assetIndex.id) : undefined,
    }),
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
 * Cheap fingerprint of the shared asset store. Adding or removing an object
 * changes its two-character folder's mtime, so the completion marker can
 * detect a deleted asset without walking every hash on each page load. The
 * selected index is hashed as well: deleting or corrupting
 * assets/indexes/<id>.json must invalidate the version even when the object
 * folders did not change.
 */
export function assetStoreStamp(assetIndexId?: string): string {
  const objects = path.join(assetsDir(), 'objects')
  const parts: string[] = []
  try {
    parts.push(`root:${fs.statSync(objects).mtimeMs}`)
    const dirs = fs
      .readdirSync(objects, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name))
    for (const dir of dirs) {
      try {
        parts.push(`${dir.name}:${fs.statSync(path.join(objects, dir.name)).mtimeMs}`)
      } catch {
        /* a prefix that vanished is itself a change */
      }
    }
  } catch {
    return 'missing'
  }
  if (assetIndexId) {
    try {
      const indexFile = path.join(assetsDir(), 'indexes', `${assetIndexId}.json`)
      const content = fs.readFileSync(indexFile)
      parts.push(`index:${assetIndexId}:${crypto.createHash('sha1').update(content).digest('hex')}`)
    } catch {
      parts.push(`index:${assetIndexId}:missing`)
    }
  }
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex')
}

function assetsOnDisk(version: VersionJson): boolean {
  if (!version.assetIndex) return true
  const indexFile = path.join(assetsDir(), 'indexes', `${version.assetIndex.id}.json`)
  if (!fs.existsSync(indexFile)) return false
  try {
    const index = JSON.parse(fs.readFileSync(indexFile, 'utf8')) as {
      objects?: Record<string, { hash: string; size?: number }>
    }
    for (const obj of Object.values(index.objects ?? {})) {
      const objectFile = path.join(assetsDir(), 'objects', obj.hash.slice(0, 2), obj.hash)
      try {
        const stat = fs.statSync(objectFile)
        // The index records each object's size, so a truncated asset is
        // detectable without hashing every file in the store.
        if (obj.size != null && stat.size !== obj.size) return false
      } catch {
        return false
      }
    }
  } catch {
    return false
  }
  return true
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

  // Presence alone is not proof: a loader installer that was cancelled or
  // crashed can leave truncated jars behind. Validate the version jar and,
  // for Forge/NeoForge, the generated slim/extra client jars Java needs.
  if (!versionJarsValid(versionId)) return false
  if (version.inheritsFrom && /forge/i.test(versionId) && !splitClientJarsValid(version.inheritsFrom)) return false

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

  // A completed install writes a marker after the asset phase. Compare its
  // asset-store stamp first; only a changed store needs the expensive scan.
  // A marker from an older build has no stamp and is verified once.
  const marker = path.join(versionsDir(), versionId, '.nebula-complete')
  let markerData: { assetsStamp?: string; [key: string]: unknown } | null = null
  try {
    markerData = JSON.parse(fs.readFileSync(marker, 'utf8'))
  } catch {
    markerData = null
  }
  if (version.assetIndex) {
    const stamp = assetStoreStamp(version.assetIndex.id)
    if (!markerData || markerData.assetsStamp !== stamp) {
      if (!assetsOnDisk(version)) return false
      if (markerData) {
        // Another install may have added shared assets since this marker was
        // written. Record the verified stamp instead of rescanning next time.
        try {
          fs.writeFileSync(marker, JSON.stringify({ ...markerData, assetsStamp: stamp }), 'utf8')
        } catch {
          /* the marker is an optimisation, not the install itself */
        }
      }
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
