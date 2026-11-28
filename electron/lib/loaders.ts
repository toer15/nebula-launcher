import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import type { Instance, LoaderOption, Progress } from '../../shared/types'
import { downloadFile, fetchJson, fetchText } from './http'
import { getManifest } from './mojang'
import { clientJarPath, installVersion, isVersionComplete } from './install'
import { updateInstance } from './instances'
import { metaDir, versionsDir } from './paths'
import { getSettings } from './store'
import { resolveJava } from './java'

const execFileAsync = promisify(execFile)

const FABRIC_META = 'https://meta.fabricmc.net/v2'
const QUILT_META = 'https://meta.quiltmc.org/v3'
const FORGE_PROMOS = 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
const NEOFORGE_METADATA = 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml'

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
      return list.slice(-12).reverse().map((v) => ({ version: v, stable: false }))
    }
    return results
  }
  if (loader === 'neoforge') {
    const xml = await fetchText(NEOFORGE_METADATA)
    const prefix = neoforgePrefix(mcVersion)
    const versions = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1])
    return versions
      .filter((v) => v.startsWith(prefix))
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
  const dir = path.join(versionsDir(), id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(profile, null, 2), 'utf8')
  return id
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

function installerJavaMajor(mcVersion: string): number {
  const match = /^1\.(\d+)(?:\.(\d+))?/.exec(mcVersion)
  if (!match) return 21
  const minor = Number(match[1])
  const patch = Number(match[2] ?? 0)
  if (minor > 20 || (minor === 20 && patch >= 5)) return 21
  if (minor >= 18) return 17
  if (minor === 17) return 16
  return 8
}

async function runInstaller(
  jarUrl: string,
  fileName: string,
  expectedId: string,
  mcVersion: string,
  onDetail?: (detail: string) => void,
): Promise<string> {
  const cacheDir = path.join(metaDir(), 'installers')
  fs.mkdirSync(cacheDir, { recursive: true })
  const jar = path.join(cacheDir, fileName)
  onDetail?.('Downloading loader installer…')
  await downloadFile(jarUrl, jar, { skipExisting: false })

  ensureLauncherProfiles()
  const java = await resolveJava(installerJavaMajor(mcVersion))
  onDetail?.('Running loader installer…')
  try {
    await execFileAsync(java.path, ['-jar', jar, '--installClient', metaDir()], { timeout: 8 * 60 * 1000 })
  } catch (err: any) {
    const output = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}`.trim()
    if (!fs.existsSync(path.join(versionsDir(), expectedId, `${expectedId}.json`))) {
      throw new Error(`Loader installer failed. ${output.slice(-800)}`)
    }
  }

  if (!fs.existsSync(path.join(versionsDir(), expectedId, `${expectedId}.json`))) {
    const dirs = fs.existsSync(versionsDir()) ? fs.readdirSync(versionsDir()) : []
    const match = dirs.find((d) => d.toLowerCase().includes(expectedId.toLowerCase()))
    if (match) return match
    throw new Error(`Loader installer finished but version "${expectedId}" was not created.`)
  }
  return expectedId
}

export async function installLoader(
  loader: string,
  mcVersion: string,
  loaderVersion: string,
  onDetail?: (detail: string) => void,
): Promise<string> {
  if (loader === 'vanilla') return mcVersion
  if (loader === 'fabric' || loader === 'quilt') {
    onDetail?.(`Fetching ${loader} profile…`)
    return installProfile(loader, mcVersion, loaderVersion)
  }
  if (loader === 'forge') {
    const id = `${mcVersion}-forge-${loaderVersion}`
    const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${mcVersion}-${loaderVersion}/forge-${mcVersion}-${loaderVersion}-installer.jar`
    return runInstaller(url, `forge-${mcVersion}-${loaderVersion}-installer.jar`, id, mcVersion, onDetail)
  }
  if (loader === 'neoforge') {
    const id = `neoforge-${loaderVersion}`
    const url = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${loaderVersion}/neoforge-${loaderVersion}-installer.jar`
    return runInstaller(url, `neoforge-${loaderVersion}-installer.jar`, id, mcVersion, onDetail)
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
