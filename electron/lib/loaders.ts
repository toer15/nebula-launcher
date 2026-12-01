import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import AdmZip from 'adm-zip'
import type { Instance, LoaderOption, Progress } from '../../shared/types'
import { downloadFile, fetchJson, fetchText } from './http'
import { getManifest } from './mojang'
import {
  backupSplitClientJars,
  clientJarPath,
  discardSplitClientJarBackups,
  installVersion,
  invalidSplitClientJars,
  invalidVersionJars,
  isVersionComplete,
  removeSplitClientJars,
  restoreSplitClientJars,
  splitClientJarsValid,
  usesSplitClientJars,
  versionJarsValid,
} from './install'
import { updateInstance } from './instances'
import { librariesDir, metaDir, versionsDir } from './paths'
import { getSettings } from './store'
import { javaMajorFor, resolveJava } from './java'

const execFileAsync = promisify(execFile)

const FABRIC_META = 'https://meta.fabricmc.net/v2'
const QUILT_META = 'https://meta.quiltmc.org/v3'
const FORGE_PROMOS = 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
const NEOFORGE_METADATA = 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml'
// NeoForge for 1.20.1 was published as `net.neoforged:forge` before the
// project renamed its artifact; newer versions use `net.neoforged:neoforge`.
const NEOFORGE_LEGACY_METADATA = 'https://maven.neoforged.net/releases/net/neoforged/forge/maven-metadata.xml'

export async function listLoaderVersions(loader: string, mcVersion: string): Promise<LoaderOption[]> {
  if (loader === 'fabric') {
    const data = (await fetchJson(`${FABRIC_META}/versions/loader/${mcVersion}`)) as any[]
    return data
      .map((row) => ({ version: row.loader.version, stable: Boolean(row.loader.stable) }))
      .filter((v, i, arr) => arr.findIndex((x) => x.version === v.version) === i)
  }
  if (loader === 'quilt') {
    const data = (await fetchJson(`${QUILT_META}/versions/loader/${mcVersion}`)) as any[]
    return data
      .map((row) => ({ version: row.loader.version, stable: Boolean(row.loader.stable) }))
      .filter((v, i, arr) => arr.findIndex((x) => x.version === v.version) === i)
  }
  if (loader === 'forge') {
    const data = (await fetchJson(FORGE_PROMOS)) as { promos: Record<string, string> }
    const results: LoaderOption[] = []
    const recommended = data.promos[`${mcVersion}-recommended`]
    const latest = data.promos[`${mcVersion}-latest`]
    if (recommended) results.push({ version: recommended, stable: true })
    if (latest && latest !== recommended) results.push({ version: latest, stable: false })
    if (results.length === 0) {
      const all = (await fetchJson('https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json')) as Record<string, string[]>
      const list = all[mcVersion] ?? []
      // The metadata file stores full ids like "1.12.2-14.23.5.2859"; the
      // installer URL is built from the Minecraft version plus the build only.
      return list.slice(-12).reverse().map((v) => ({
        version: v.startsWith(`${mcVersion}-`) ? v.slice(mcVersion.length + 1) : v,
        stable: false,
      }))
    }
    return results
  }
  if (loader === 'neoforge') {
    const legacy = mcVersion === '1.20.1'
    const xml = await fetchText(legacy ? NEOFORGE_LEGACY_METADATA : NEOFORGE_METADATA)
    const prefix = neoforgePrefix(mcVersion)
    const versions = [...xml.matchAll(/<version>([^<]+)<\/version>/g)]
      .map((m) => m[1])
      .map((v) => (legacy && v.startsWith(`${mcVersion}-`) ? v.slice(mcVersion.length + 1) : v))
      .filter((v) => (legacy ? /^\d+(\.\d+)+/.test(v) : v.startsWith(prefix)))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    return versions
      .slice(-15)
      .reverse()
      .map((v) => ({ version: v, stable: !v.includes('-beta') }))
  }
  return []
}

function neoforgePrefix(mcVersion: string): string {
  if (mcVersion === '1.20.1') return '47.'
  const parts = mcVersion.split('.')
  if (parts.length >= 2) return `${parts[1]}.${parts[2] ?? '0'}.`
  return ''
}

async function installProfile(loader: 'fabric' | 'quilt', mcVersion: string, loaderVersion: string): Promise<string> {
  const base = loader === 'fabric' ? FABRIC_META : QUILT_META
  const profile = (await fetchJson(`${base}/versions/loader/${mcVersion}/${loaderVersion}/profile/json`)) as any
  const id: string = profile.id
  // Installing the same loader build again must not rewrite a working profile.
  if (loaderVersionUsable(id, mcVersion)) return id
  const dir = path.join(versionsDir(), id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(profile, null, 2), 'utf8')
  return id
}

/** A completed loader install that still has intact, launchable jars. */
function loaderVersionUsable(versionId: string, mcVersion: string): boolean {
  const dir = path.join(versionsDir(), versionId)
  if (!fs.existsSync(path.join(dir, `${versionId}.json`))) return false
  if (!fs.existsSync(path.join(dir, '.nebula-complete'))) return false
  if (!versionJarsValid(versionId)) return false
  if (/forge/i.test(versionId) && usesSplitClientJars(mcVersion) && !splitClientJarsValid(mcVersion)) return false
  return true
}

function validateGeneratedLoaderFiles(versionId: string, mcVersion: string) {
  const invalid = [...invalidVersionJars(versionId), ...invalidSplitClientJars(mcVersion)]
  if (invalid.length > 0) {
    const names = invalid.slice(0, 3).map((file) => path.basename(file)).join(', ')
    throw new Error(`Loader installer produced corrupted files (${names}). Try installing again.`)
  }
  if (usesSplitClientJars(mcVersion) && !splitClientJarsValid(mcVersion)) {
    throw new Error('Loader installer did not create the Forge client jars. Try installing again.')
  }
}

/**
 * Forge and NeoForge installers refuse to run unless the target looks like a
 * real Minecraft directory. Nebula keeps its game files under `meta`, so give
 * the installer the launcher profile file it expects before invoking it.
 */
function ensureLauncherProfiles() {
  const file = path.join(metaDir(), 'launcher_profiles.json')
  if (fs.existsSync(file)) return
  fs.mkdirSync(metaDir(), { recursive: true })
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        profiles: {},
        settings: {},
        version: 3,
        launcherVersion: { name: 'Nebula Launcher', format: 21 },
      },
      null,
      2,
    ),
    'utf8',
  )
}

/** Old Forge installers name their version folder differently from the
 * `${mc}-forge-${build}` convention (for example the 1.7.10 installer writes
 * `1.7.10-Forge10.13.4.1614-1.7.10`). Read the id the installer itself will
 * create instead of guessing. */
function installerVersionId(jar: string, fallback: string): string {
  try {
    const zip = new AdmZip(jar)
    const direct = zip.getEntry('version.json')
    if (direct) {
      const parsed = JSON.parse(direct.getData().toString('utf8'))
      if (typeof parsed?.id === 'string' && parsed.id) return parsed.id
    }
    const profile = zip.getEntry('install_profile.json')
    if (profile) {
      const parsed = JSON.parse(profile.getData().toString('utf8'))
      const id = parsed?.versionInfo?.id ?? parsed?.install?.versionInfo?.id
      if (typeof id === 'string' && id) return id
    }
  } catch {
    /* Fall back to the conventional id. */
  }
  return fallback
}

/**
 * Forge 1.7.10 through 1.11.2 ship an installer with no headless client mode.
 * Their install profile contains everything needed, though: the full version
 * JSON and the universal jar. Lay those down directly, exactly like the
 * installer's client action would, then let installVersion fetch the rest.
 */
function installBundledForgeProfile(jarPath: string): string | null {
  try {
    const zip = new AdmZip(jarPath)
    if (zip.getEntry('version.json')) return null
    const profileEntry = zip.getEntry('install_profile.json')
    if (!profileEntry) return null
    const profile = JSON.parse(profileEntry.getData().toString('utf8'))
    const info = profile?.versionInfo
    const install = profile?.install
    if (!info?.id || !install?.path) return null

    const versionDir = path.join(versionsDir(), info.id)
    fs.mkdirSync(versionDir, { recursive: true })
    fs.writeFileSync(path.join(versionDir, `${info.id}.json`), JSON.stringify(info, null, 2), 'utf8')

    const parts = String(install.path).split(':')
    if (parts.length >= 3) {
      const [group, artifact, version, classifier] = parts
      const file = classifier ? `${artifact}-${version}-${classifier}.jar` : `${artifact}-${version}.jar`
      const dest = classifier
        ? path.join(librariesDir(), group.replace(/\./g, '/'), artifact, version, `${artifact}-${version}-${classifier}.jar`)
        : path.join(librariesDir(), group.replace(/\./g, '/'), artifact, version, file)
      const bundled = install.filePath ? zip.getEntry(String(install.filePath)) : null
      if (bundled) {
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        if (!fs.existsSync(dest)) fs.writeFileSync(dest, bundled.getData())
      }
    }
    return info.id
  } catch {
    return null
  }
}

async function runInstaller(
  jarUrl: string,
  fileName: string,
  fallbackId: string,
  mcVersion: string,
  onDetail?: (detail: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const cacheDir = path.join(metaDir(), 'installers')
  fs.mkdirSync(cacheDir, { recursive: true })
  const jar = path.join(cacheDir, fileName)
  onDetail?.('Downloading loader installer…')
  await downloadFile(jarUrl, jar, { skipExisting: false, signal })

  const bundledId = installBundledForgeProfile(jar)
  if (bundledId) {
    onDetail?.('Installing Forge profile…')
    return bundledId
  }

  const expectedId = installerVersionId(jar, fallbackId)
  if (loaderVersionUsable(expectedId, mcVersion)) {
    onDetail?.('Using installed loader files…')
    return expectedId
  }

  // Copy the working generated jars before touching them, so a cancel or
  // failure can put the previous install back exactly as it was.
  const splitBackups = usesSplitClientJars(mcVersion) ? backupSplitClientJars(mcVersion) : []

  // This version has no usable install: make sure a half-written marker or
  // generated jar can never keep it looking ready while the installer runs.
  const versionDir = path.join(versionsDir(), expectedId)
  fs.rmSync(path.join(versionDir, '.nebula-complete'), { force: true })
  const repairs = [...invalidVersionJars(expectedId), ...invalidSplitClientJars(mcVersion)]
  for (const file of repairs) fs.rmSync(file, { force: true })
  // Rebuild both generated client jars if either one is missing or broken;
  // the Forge installer recreates the pair together.
  if (usesSplitClientJars(mcVersion) && !splitClientJarsValid(mcVersion)) removeSplitClientJars(mcVersion)
  if (repairs.length > 0) onDetail?.('Repairing loader files…')

  ensureLauncherProfiles()
  const java = await resolveJava(javaMajorFor(mcVersion))
  onDetail?.('Running loader installer…')
  let installerFailure = ''
  try {
    await execFileAsync(java.path, ['-jar', jar, '--installClient', metaDir()], {
      cwd: metaDir(),
      timeout: 8 * 60 * 1000,
      // Forge logs every patched class. The default 1 MB exec buffer kills the
      // installer mid-split and leaves truncated jars, so give it room.
      maxBuffer: 32 * 1024 * 1024,
      // Cancelling the install must also terminate the Java installer, not
      // just stop waiting for it. execFile kills the child on abort.
      signal,
    })
  } catch (err: any) {
    if (signal?.aborted) {
      restoreSplitClientJars(splitBackups)
      throw new Error('Installation cancelled')
    }
    const output = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}`.trim()
    installerFailure = `${err?.message ?? 'Loader installer failed.'}\n${output}`.trim()
    if (!fs.existsSync(path.join(versionsDir(), expectedId, `${expectedId}.json`))) {
      restoreSplitClientJars(splitBackups)
      throw new Error(`Loader installer failed. ${output.slice(-800)}`)
    }
  }

  let versionId = expectedId
  if (!fs.existsSync(path.join(versionsDir(), versionId, `${versionId}.json`))) {
    const dirs = fs.existsSync(versionsDir()) ? fs.readdirSync(versionsDir()) : []
    const match = dirs.find((d) => d.toLowerCase().includes(expectedId.toLowerCase()))
    if (!match) {
      restoreSplitClientJars(splitBackups)
      throw new Error(`Loader installer finished but version "${expectedId}" was not created.`)
    }
    versionId = match
  }
  try {
    validateGeneratedLoaderFiles(versionId, mcVersion)
  } catch (err: any) {
    restoreSplitClientJars(splitBackups)
    if (installerFailure) throw new Error(`Loader installer failed. ${installerFailure.slice(-800)}`)
    throw err
  }
  if (installerFailure) {
    restoreSplitClientJars(splitBackups)
    throw new Error(`Loader installer failed. ${installerFailure.slice(-800)}`)
  }
  discardSplitClientJarBackups(splitBackups)
  return versionId
}

/**
 * Forge builds before 1.10 put the Minecraft version at the end of the Maven
 * artifact name too (1.7.10-10.13.4.1614-1.7.10). Look the exact artifact up
 * instead of always assuming `${mcVersion}-${build}`.
 */
async function forgeArtifactVersion(mcVersion: string, loaderVersion: string): Promise<string> {
  const plain = `${mcVersion}-${loaderVersion}`
  try {
    const all = (await fetchJson('https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json')) as Record<string, string[]>
    const list = all[mcVersion] ?? []
    const match =
      list.find((v) => v === plain) ??
      list.find((v) => v === `${plain}-${mcVersion}`) ??
      list.find((v) => v.startsWith(`${plain}-`))
    if (match) return match
  } catch {
    /* The plain name works for current Forge builds. */
  }
  return plain
}

export async function installLoader(
  loader: string,
  mcVersion: string,
  loaderVersion: string,
  onDetail?: (detail: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  if (loader === 'vanilla') return mcVersion
  if (loader === 'fabric' || loader === 'quilt') {
    onDetail?.(`Fetching ${loader} profile…`)
    return installProfile(loader, mcVersion, loaderVersion)
  }
  if (loader === 'forge') {
    const id = `${mcVersion}-forge-${loaderVersion}`
    if (loaderVersionUsable(id, mcVersion)) return id
    const artifact = await forgeArtifactVersion(mcVersion, loaderVersion)
    const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${artifact}/forge-${artifact}-installer.jar`
    return runInstaller(url, `forge-${artifact}-installer.jar`, id, mcVersion, onDetail, signal)
  }
  if (loader === 'neoforge') {
    const id = `neoforge-${loaderVersion}`
    const legacy = mcVersion === '1.20.1'
    // The 1.20.1 NeoForge installer still writes a Forge-style version id.
    const legacyId = `${mcVersion}-forge-${loaderVersion}`
    if (loaderVersionUsable(id, mcVersion)) return id
    if (legacy && loaderVersionUsable(legacyId, mcVersion)) return legacyId
    const artifact = legacy ? `${mcVersion}-${loaderVersion}` : loaderVersion
    const group = legacy ? 'forge' : 'neoforge'
    const fallbackId = legacy ? legacyId : id
    const url = `https://maven.neoforged.net/releases/net/neoforged/${group}/${artifact}/${group}-${artifact}-installer.jar`
    return runInstaller(url, `${group}-${artifact}-installer.jar`, fallbackId, mcVersion, onDetail, signal)
  }
  throw new Error(`Unsupported loader: ${loader}`)
}

export async function defaultLoaderVersion(loader: string, mcVersion: string): Promise<string | undefined> {
  if (loader === 'vanilla') return undefined
  const options = await listLoaderVersions(loader, mcVersion)
  if (options.length === 0) return undefined
  const stable = options.find((o) => o.stable)
  return stable?.version ?? options[0].version
}

export const MOD_LOADERS = ['fabric', 'neoforge', 'forge', 'quilt'] as const

export const LOADER_NAMES: Record<string, string> = {
  fabric: 'Fabric',
  neoforge: 'NeoForge',
  forge: 'Forge',
  quilt: 'Quilt',
}

/**
 * Mods only load when Minecraft runs through a mod loader. A vanilla version
 * gets one installed automatically the first time a mod is added, and a mod
 * built for a different loader is rejected instead of silently doing nothing.
 */
export async function ensureModLoader(
  instance: Instance,
  hints: string[],
  onProgress: (progress: Progress) => void,
): Promise<Instance> {
  const supported = Array.from(
    new Set(
      hints
        .map((hint) => hint.trim().toLowerCase())
        .filter((hint) => (MOD_LOADERS as readonly string[]).includes(hint)),
    ),
  )

  if (instance.loader !== 'vanilla') {
    // Quilt can load Fabric mods, so those are compatible too.
    const accepted = instance.loader === 'quilt' ? ['quilt', 'fabric'] : [instance.loader]
    if (supported.length > 0 && !supported.some((loader) => accepted.includes(loader))) {
      const names = supported.map((loader) => LOADER_NAMES[loader] ?? loader).join(' / ')
      throw new Error(
        `This mod is built for ${names}, but this version runs ${LOADER_NAMES[instance.loader] ?? instance.loader}. Install it into a ${names} version instead.`,
      )
    }
    return instance
  }

  const order = (['fabric', 'neoforge', 'forge', 'quilt'] as const).filter(
    (loader) => supported.length === 0 || supported.includes(loader),
  )

  let loader: (typeof MOD_LOADERS)[number] | null = null
  let loaderVersion: string | undefined
  for (const candidate of order) {
    const version = await defaultLoaderVersion(candidate, instance.mcVersion).catch(() => undefined)
    if (version) {
      loader = candidate
      loaderVersion = version
      break
    }
  }

  if (!loader || !loaderVersion) {
    throw new Error(
      `No mod loader exists for Minecraft ${instance.mcVersion}, so mods cannot load on it. Use a newer Minecraft version for mods.`,
    )
  }

  const settings = getSettings()
  const label = LOADER_NAMES[loader]

  onProgress({
    stage: 'Preparing mod loader',
    detail: `${label} ${loaderVersion} for ${instance.mcVersion}`,
    current: 0,
    total: 1,
  })
  if (!(await isVersionComplete(instance.mcVersion))) {
    await installVersion(instance.mcVersion, { onProgress, concurrency: settings.downloadConcurrency })
  }

  onProgress({ stage: 'Installing mod loader', detail: `${label} ${loaderVersion}`, current: 0, total: 1 })
  const versionId = await installLoader(loader, instance.mcVersion, loaderVersion, (detail) =>
    onProgress({ stage: 'Installing mod loader', detail, current: 0, total: 1 }),
  )
  // Never skip because the version jar and JSON happen to exist: a loader
  // install can stop after writing them but before its libraries are in place.
  if (!(await isVersionComplete(versionId))) {
    await installVersion(versionId, {
      onProgress,
      concurrency: settings.downloadConcurrency,
      clientJarSource: clientJarPath(instance.mcVersion),
    })
  }

  const updated = updateInstance(instance.id, {
    loader: loader as Instance['loader'],
    loaderVersion,
    versionId,
    installed: true,
  })
  onProgress({ stage: 'Mod loader ready', detail: `${label} ${loaderVersion}`, current: 1, total: 1 })
  return updated ?? { ...instance, loader: loader as Instance['loader'], loaderVersion, versionId, installed: true }
}

export async function loaderSupports(loader: string, mcVersion: string): Promise<boolean> {
  try {
    const manifest = await getManifest()
    if (!manifest.versions.some((v) => v.id === mcVersion)) return false
    const options = await listLoaderVersions(loader, mcVersion)
    return options.length > 0
  } catch {
    return false
  }
}
