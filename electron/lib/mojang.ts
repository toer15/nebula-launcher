import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { MinecraftVersion } from '../../shared/types'
import { fetchJson } from './http'
import { versionsDir } from './paths'

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const CACHE_MS = 10 * 60 * 1000

export type Rule = {
  action: 'allow' | 'disallow'
  os?: { name?: string; arch?: string; version?: string }
  features?: Record<string, boolean>
}

export type Library = {
  name: string
  downloads?: {
    artifact?: { url: string; sha1: string; size: number; path: string }
    classifiers?: Record<string, { url: string; sha1: string; size: number; path: string }>
  }
  natives?: Record<string, string>
  rules?: Rule[]
  extract?: { exclude?: string[] }
  url?: string
}

export type VersionJson = {
  id: string
  type: string
  mainClass: string
  inheritsFrom?: string
  assetIndex?: { id: string; sha1: string; size: number; url: string; totalSize?: number }
  assets?: string
  downloads?: {
    client?: { url: string; sha1: string; size: number }
    server?: { url: string; sha1: string; size: number }
  }
  libraries: Library[]
  arguments?: { game?: (string | { rules: Rule[]; value: string | string[] })[]; jvm?: (string | { rules: Rule[]; value: string | string[] })[] }
  minecraftArguments?: string
  javaVersion?: { component: string; majorVersion: number }
  logging?: { client?: { argument: string; file: { id: string; sha1: string; size: number; url: string } } }
  releaseTime?: string
  time?: string
}

export const osName = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux'
export const osArch = process.arch === 'x64' ? 'x86_64' : process.arch === 'ia32' ? 'x86' : process.arch

export function rulesAllow(rules: Rule[] | undefined, features: Record<string, boolean> = {}): boolean {
  if (!rules || rules.length === 0) return true
  let allowed = false
  for (const rule of rules) {
    if (rule.features) {
      const match = Object.entries(rule.features).every(([key, value]) => Boolean(features[key]) === value)
      if (!match) continue
    }
    if (rule.os) {
      if (rule.os.name && rule.os.name !== osName) continue
      if (rule.os.arch && rule.os.arch !== osArch) continue
      if (rule.os.version) {
        try {
          if (!new RegExp(rule.os.version).test(os.release())) continue
        } catch {
          continue
        }
      }
    }
    if (rule.action === 'allow') allowed = true
    else if (rule.action === 'disallow') allowed = false
  }
  return allowed
}

export function flattenArguments(
  args: (string | { rules: Rule[]; value: string | string[] })[] | undefined,
  features: Record<string, boolean> = {},
): string[] {
  if (!args) return []
  const out: string[] = []
  for (const arg of args) {
    if (typeof arg === 'string') {
      out.push(arg)
    } else if (arg && rulesAllow(arg.rules, features)) {
      if (Array.isArray(arg.value)) out.push(...arg.value)
      else out.push(arg.value)
    }
  }
  return out
}

let manifestCache: { at: number; data: { latest: { release: string; snapshot: string }; versions: MinecraftVersion[] } } | null = null

export async function getManifest(force = false) {
  if (!force && manifestCache && Date.now() - manifestCache.at < CACHE_MS) return manifestCache.data
  const data = await fetchJson(MANIFEST_URL)
  manifestCache = { at: Date.now(), data }
  return data as { latest: { release: string; snapshot: string }; versions: MinecraftVersion[] }
}

export async function getVersionJson(id: string): Promise<VersionJson> {
  const local = path.join(versionsDir(), id, `${id}.json`)
  if (fs.existsSync(local)) {
    try {
      return JSON.parse(fs.readFileSync(local, 'utf8'))
    } catch {
      /* fall through to network */
    }
  }
  const manifest = await getManifest()
  const entry = manifest.versions.find((v) => v.id === id)
  if (!entry) throw new Error(`Minecraft version "${id}" was not found in the Mojang manifest.`)
  const json = (await fetchJson(entry.url)) as VersionJson
  fs.mkdirSync(path.dirname(local), { recursive: true })
  fs.writeFileSync(local, JSON.stringify(json, null, 2), 'utf8')
  return json
}

/**
 * Libraries are the same artifact when group, artifact and classifier match,
 * regardless of version. Loader metadata (Fabric's ASM, Forge's patched
 * modules, ...) replaces the vanilla version instead of being added next to
 * it. Keeping both put duplicate classes on the classpath, which Fabric
 * rejects outright ("duplicate ASM classes found on classpath").
 */
function libraryKey(lib: Library): string {
  const [group, artifact, , classifier] = (lib.name ?? '').split(':')
  if (!group || !artifact) return lib.name
  return `${group}:${artifact}${classifier ? `:${classifier}` : ''}`
}

function mergeLibraries(parent: Library[], child: Library[]): Library[] {
  const map = new Map<string, Library>()
  for (const lib of parent) map.set(libraryKey(lib), lib)
  for (const lib of child) map.set(libraryKey(lib), lib)
  return [...map.values()]
}

function splitLegacyArguments(value?: string): string[] {
  return value ? value.split(/\s+/).filter(Boolean) : []
}

export function mergeVersion(parent: VersionJson, child: VersionJson): VersionJson {
  const inheritedGame = parent.arguments?.game ?? splitLegacyArguments(parent.minecraftArguments)
  const inheritedJvm = parent.arguments?.jvm ?? []
  const ownGame = child.arguments?.game ?? splitLegacyArguments(child.minecraftArguments)
  const ownJvm = child.arguments?.jvm ?? []
  const merged: VersionJson = {
    ...parent,
    ...child,
    id: child.id,
    mainClass: child.mainClass || parent.mainClass,
    libraries: mergeLibraries(parent.libraries ?? [], child.libraries ?? []),
    assetIndex: child.assetIndex ?? parent.assetIndex,
    assets: child.assets ?? parent.assets,
    downloads: { ...(parent.downloads ?? {}), ...(child.downloads ?? {}) },
    javaVersion: child.javaVersion ?? parent.javaVersion,
    logging: child.logging ?? parent.logging,
    releaseTime: child.releaseTime ?? parent.releaseTime,
    time: child.time ?? parent.time,
  }

  if (parent.arguments || child.arguments) {
    // A loader may add argument groups (Fabric, Forge 1.13+) while the parent
    // still uses the old space-separated `minecraftArguments` string, or the
    // other way around (Forge 1.12.2 and older). Keep both forms instead of
    // dropping one and launching with no classpath or player arguments.
    merged.arguments = {
      game: [...inheritedGame, ...ownGame],
      jvm: [...inheritedJvm, ...ownJvm],
    }
    delete merged.minecraftArguments
  } else {
    merged.minecraftArguments = child.minecraftArguments ?? parent.minecraftArguments
  }

  return merged
}

export async function resolveVersion(id: string): Promise<VersionJson> {
  const json = await getVersionJson(id)
  if (!json.inheritsFrom) return json
  const parent = await resolveVersion(json.inheritsFrom)
  return mergeVersion(parent, json)
}

export function nativeClassifier(lib: Library): string | undefined {
  if (!lib.natives) return undefined
  const key = lib.natives[osName]
  if (!key) return undefined
  return key.replace('${arch}', process.arch === 'ia32' ? '32' : '64')
}
