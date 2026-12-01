import { spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { Instance, Settings } from '../../shared/types'
import { javaMajorFor, resolveJava } from './java'
import { flattenArguments, resolveVersion, rulesAllow, type VersionJson } from './mojang'
import { assetsDir, gameDir, librariesDir } from './paths'
import { clientJarPath, legacyAssetsId, libraryPath, nativesDir, virtualAssetsDir } from './install'

export type AuthProfile = {
  username: string
  uuid: string
  accessToken: string
  userType: 'legacy' | 'msa'
  /** Microsoft account email, when available. */
  email?: string
}

export function offlineProfile(username: string): AuthProfile {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest('hex')
  const uuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20)}`
  return { username, uuid, accessToken: '0', userType: 'legacy' }
}

export type LaunchContext = {
  instance: Instance
  settings: Settings
  auth: AuthProfile
  onLog: (line: string) => void
  onExit: (code: number | null) => void
}

export function buildClasspath(version: VersionJson, versionId: string): string {
  const parts: string[] = []
  const jar = clientJarPath(versionId)
  if (fs.existsSync(jar)) parts.push(jar)
  else if (version.inheritsFrom) {
    // Loader versions normally get their own copy of the client jar, but fall
    // back to the parent jar if an older install never made one.
    const inherited = clientJarPath(version.inheritsFrom)
    if (fs.existsSync(inherited)) parts.push(inherited)
  }
  for (const lib of version.libraries ?? []) {
    if (!rulesAllow(lib.rules)) continue
    // Libraries with a `natives` block still have a normal artifact holding
    // their classes (LWJGL, jinput, ...). Only the classifier jars are native
    // files and those are extracted separately; the main jar must stay on the
    // classpath or versions up to 1.18 crash before the main menu.
    const p = libraryPath(lib)
    if (p && fs.existsSync(p)) parts.push(p)
  }
  return [...new Set(parts)].join(path.delimiter)
}

export function buildArguments(
  version: VersionJson,
  versionId: string,
  instance: Instance,
  settings: Settings,
  auth: AuthProfile,
): string[] {
  const natives = nativesDir(versionId)
  const classpath = buildClasspath(version, versionId)
  const game = gameDir(instance.id)
  const assets = assetsDir()
  const legacyAssets = legacyAssetsId(version)
  const logConfig = version.logging?.client?.file
    ? path.join(assetsDir(), 'log_configs', version.logging.client.file.id)
    : undefined

  const placeholders: Record<string, string> = {
    // Official launchers add logging.client.argument, which points at the
    // downloaded log4j config. Without it Minecraft 1.12+ never writes
    // logs/latest.log, so launches leave no diagnosable output behind.
    path: logConfig ?? '',
    auth_player_name: auth.username,
    version_name: versionId,
    game_directory: game,
    assets_root: assets,
    game_assets: legacyAssets ? virtualAssetsDir(legacyAssets) : path.join(assets, 'virtual', 'legacy'),
    assets_index_name: version.assetIndex?.id ?? version.assets ?? 'legacy',
    auth_uuid: auth.uuid,
    auth_access_token: auth.accessToken,
    // Minecraft 1.6 expects the old `token:<accessToken>:<uuid>` form.
    auth_session: `token:${auth.accessToken}:${auth.uuid}`,
    clientid: '',
    auth_xuid: '',
    user_type: auth.userType,
    version_type: version.type ?? 'release',
    user_properties: '{}',
    resolution_width: String(settings.gameWidth),
    resolution_height: String(settings.gameHeight),
    quickPlayPath: '',
    launcher_name: 'Nebula',
    launcher_version: app.getVersion(),
    classpath,
    classpath_separator: path.delimiter,
    library_directory: librariesDir(),
    natives_directory: natives,
  }

  const substitute = (value: string) =>
    value.replace(/\$\{([^}]+)\}/g, (_, key: string) => placeholders[key] ?? '')

  const jvmArgs: string[] = []
  if (version.arguments?.jvm?.length) {
    jvmArgs.push(...flattenArguments(version.arguments.jvm).map(substitute))
  } else {
    jvmArgs.push(`-Djava.library.path=${natives}`, '-cp', classpath)
  }
  if (version.logging?.client?.argument) {
    jvmArgs.unshift(substitute(version.logging.client.argument))
  }

  // Per-version memory and JVM flags are set on the instance; the settings
  // values are defaults for new versions and extra flags for every launch.
  const memory = Math.max(1024, instance.memoryMb || settings.memoryMb || 4096)
  const extra = [settings.jvmArgs, instance.jvmArgs]
    .filter(Boolean)
    .flatMap((value) => value!.split(/\s+/).filter(Boolean))

  const gameArgs: string[] = []
  if (version.arguments?.game?.length) {
    gameArgs.push(...flattenArguments(version.arguments.game).map(substitute))
  } else if (version.minecraftArguments) {
    gameArgs.push(...version.minecraftArguments.split(/\s+/).map(substitute))
  }

  const cleanGameArgs = gameArgs.filter((arg, i, arr) => {
    if (arg === '') {
      const prev = arr[i - 1]
      return !(prev && prev.includes('quickPlay'))
    }
    return true
  })

  return [
    `-Xmx${memory}M`,
    `-Xms${Math.min(1024, memory)}M`,
    ...(version.arguments?.jvm ? [] : []),
    ...jvmArgs,
    ...extra,
    version.mainClass,
    ...cleanGameArgs,
  ]
}

export async function launch(instance: Instance, settings: Settings, auth: AuthProfile, onLog: (line: string) => void, onExit: (code: number | null) => void): Promise<ChildProcess> {
  const versionId = instance.versionId ?? instance.mcVersion
  const version = await resolveVersion(versionId)
  const java = await resolveJava(
    javaMajorFor(instance.mcVersion, version.javaVersion?.majorVersion),
    instance.javaPath || settings.javaPath,
  )
  const args = buildArguments(version, versionId, instance, settings, auth)

  const cwd = gameDir(instance.id)
  fs.mkdirSync(cwd, { recursive: true })

  onLog(`[launcher] Using Java ${java.version} (${java.path})`)
  onLog(`[launcher] Launching ${versionId} in ${cwd}`)

  const child = spawn(java.path, args, {
    cwd,
    windowsHide: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env },
  })

  const emit = (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim()) onLog(line)
    }
  }

  child.stdout?.on('data', emit)
  child.stderr?.on('data', emit)
  child.on('error', (err) => onLog(`[launcher] ${err.message}`))
  child.on('close', (code) => {
    onLog(`[launcher] Process exited with code ${code ?? 0}`)
    onExit(code)
  })

  return child
}
