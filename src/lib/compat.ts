import type { CurseForgeFile, CurseForgeMod, InstalledContent, Instance, ModrinthSearchHit } from '../types'

export type LoadableKind = 'mod' | 'resourcepack' | 'shader' | 'datapack' | 'world' | 'modpack'

export type ContentRequirement = {
  /** Minecraft versions the project supports (empty means unknown). */
  mcVersions: string[]
  /** Mod loaders the project supports (only meaningful for mods). */
  loaders: string[]
}

export type Compatibility = {
  compatible: boolean
  /** Short sentence shown on the card when the content cannot go into this version. */
  notice?: string
}

const MOD_LOADERS = ['fabric', 'forge', 'neoforge', 'quilt'] as const

const LOADER_LABEL: Record<string, string> = {
  vanilla: 'Vanilla',
  fabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  quilt: 'Quilt',
}

function versionRank(value: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(value)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)]
}

/** Newest first, duplicates and non-numeric versions removed. */
export function newestVersions(list: string[]): string[] {
  return Array.from(new Set(list))
    .filter((value) => versionRank(value))
    .sort((a, b) => {
      const first = versionRank(a)!
      const second = versionRank(b)!
      for (let i = 0; i < 3; i++) {
        if (first[i] !== second[i]) return second[i] - first[i]
      }
      return 0
    })
}

function isLoader(value: string) {
  return (MOD_LOADERS as readonly string[]).includes(value.toLowerCase())
}

function labelFor(loader: string) {
  return LOADER_LABEL[loader.toLowerCase()] ?? loader
}

function versionLabel(instance: Instance, kind: LoadableKind) {
  return kind === 'mod' && instance.loader !== 'vanilla'
    ? `${labelFor(instance.loader)} ${instance.mcVersion}`
    : instance.mcVersion
}

function acceptedLoaders(loader: string, required: string[]) {
  if (required.includes(loader)) return true
  // Quilt runs Fabric mods.
  return loader === 'quilt' && required.includes('fabric')
}

function loaderWorks(instance: Instance, kind: LoadableKind, required: string[]) {
  if (kind !== 'mod' || required.length === 0) return true
  // Nebula installs a matching loader on vanilla versions automatically.
  if (instance.loader === 'vanilla') return true
  return acceptedLoaders(instance.loader, required)
}

function versionWorks(instance: Instance, required: string[]) {
  return required.length === 0 || required.includes(instance.mcVersion)
}

function instanceWorks(instance: Instance, kind: LoadableKind, requirement: ContentRequirement) {
  return versionWorks(instance, requirement.mcVersions) && loaderWorks(instance, kind, requirement.loaders)
}

function recommendLoader(required: string[], current?: string) {
  const order = ['fabric', 'neoforge', 'forge', 'quilt']
  if (current && required.includes(current)) return current
  return order.find((loader) => required.includes(loader)) ?? required[0]
}

export function modrinthRequirement(hit: ModrinthSearchHit, kind: LoadableKind): ContentRequirement {
  return {
    mcVersions: hit.versions ?? [],
    loaders:
      kind === 'mod'
        ? Array.from(new Set((hit.categories ?? []).map((category) => category.toLowerCase()).filter(isLoader)))
        : [],
  }
}

/** Builds requirements from a real file list (not the project's latest-files shortcut). */
export function curseforgeFilesRequirement(files: CurseForgeFile[], kind: LoadableKind): ContentRequirement {
  const gameVersions = files.flatMap((file) => file.gameVersions ?? [])
  const mcVersions = gameVersions.filter((value) => /^\d+\.\d+(\.\d+)?$/.test(value))
  const loaders =
    kind === 'mod'
      ? Array.from(new Set(gameVersions.map((value) => value.toLowerCase()).filter(isLoader)))
      : []
  return { mcVersions, loaders }
}

export function curseforgeRequirement(mod: CurseForgeMod, kind: LoadableKind): ContentRequirement {
  return curseforgeFilesRequirement(mod.latestFiles ?? [], kind)
}

/**
 * Decides whether a catalog entry can be installed into the chosen version.
 * When it cannot, the notice names the loader/version the user should switch to.
 */
export function checkCompatibility(
  target: Instance | undefined,
  kind: LoadableKind,
  requirement: ContentRequirement,
  instances: Instance[] = [],
): Compatibility {
  if (!target || kind === 'modpack') return { compatible: true }
  if (instanceWorks(target, kind, requirement)) return { compatible: true }

  const chosen = versionLabel(target, kind)
  const compatibleInstance = instances.find(
    (instance) => instance.id !== target.id && instanceWorks(instance, kind, requirement),
  )
  if (compatibleInstance) {
    return {
      compatible: false,
      notice: `Not compatible with ${chosen}. Switch to ${compatibleInstance.name} (${versionLabel(compatibleInstance, kind)}) instead.`,
    }
  }

  const versions = newestVersions(requirement.mcVersions)
  const versionOk = versionWorks(target, requirement.mcVersions)
  const nextVersion = versionOk ? target.mcVersion : versions[0]
  if (!nextVersion) {
    const noun =
      kind === 'resourcepack'
        ? 'resource pack'
        : kind === 'shader'
          ? 'shader pack'
          : kind === 'datapack'
            ? 'data pack'
            : kind === 'world'
              ? 'world'
              : 'mod'
    return {
      compatible: false,
      notice: `Not compatible with ${chosen}. This ${noun} does not list a compatible build.`,
    }
  }

  const nextLoader = kind === 'mod' ? recommendLoader(requirement.loaders, versionOk ? target.loader : undefined) : undefined
  const next = nextLoader ? `${labelFor(nextLoader)} ${nextVersion}` : nextVersion
  return {
    compatible: false,
    notice: `Not compatible with ${chosen}. Switch this version to ${next} instead.`,
  }
}

export type InstalledCompatibility = {
  status: 'compatible' | 'incompatible' | 'unknown'
  compatible: boolean
  known: boolean
  versions: string[]
  loaders: string[]
  /** Compact "Works with …" line shown under every installed item. */
  detail: string
  /** Full list, used as the tooltip so no supported version is hidden. */
  title: string
  notice?: string
}

function compareVersions(first: string, second: string): number {
  const left = versionRank(first)
  const right = versionRank(second)
  if (!left || !right) return first.localeCompare(second)
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) return left[index] - right[index]
  }
  return 0
}

function sortVersions(list: string[]): string[] {
  return Array.from(new Set(list.filter(Boolean))).sort((first, second) => {
    const left = versionRank(first)
    const right = versionRank(second)
    if (left && right) return compareVersions(second, first)
    if (left) return -1
    if (right) return 1
    return first.localeCompare(second)
  })
}

function versionListLabel(versions: string[], max = 6): string {
  const sorted = sortVersions(versions)
  if (sorted.length <= max) return sorted.join(', ')
  return `${sorted.slice(0, max).join(', ')} +${sorted.length - max} more`
}

/** Turns a dependency expression such as `>=1.20.1` or `[1.20,1.21)` into words. */
export function humanizeVersionRange(expression: string): string {
  const trimmed = expression.trim()
  if (!trimmed) return ''
  if (trimmed.includes('||')) {
    return trimmed
      .split('||')
      .map((part) => humanizeVersionRange(part))
      .filter(Boolean)
      .join(' or ')
  }

  if (
    (trimmed.startsWith('[') || trimmed.startsWith('(')) &&
    (trimmed.endsWith(']') || trimmed.endsWith(')'))
  ) {
    const [lowerRaw, upperRaw] = trimmed.slice(1, -1).split(',')
    const lower = (lowerRaw ?? '').trim()
    const upper = (upperRaw ?? '').trim()
    if (lower && upper) return `${lower} – ${upper}`
    if (lower) return `${lower} or newer`
    if (upper) return `${upper} or older`
  }

  const operator = /^(>=|>|<=|<|=|~|\^)\s*(.+)$/.exec(trimmed)
  if (operator) {
    const [, symbol, version] = operator
    if (symbol === '>=' || symbol === '~' || symbol === '^') return `${version} or newer`
    if (symbol === '>') return `newer than ${version}`
    if (symbol === '<=') return `${version} or older`
    if (symbol === '<') return `older than ${version}`
    return version
  }
  return trimmed
}

/** Checks one Minecraft version against a dependency expression. */
export function versionMatchesExpression(version: string, expression: string): boolean {
  const value = version.trim()
  const expr = expression.trim()
  if (!value || !expr) return false
  if (expr === '*' || expr.toLowerCase() === 'any') return true
  if (expr === value) return true

  if (expr.includes('||')) {
    return expr.split('||').some((part) => versionMatchesExpression(value, part.trim()))
  }

  if (
    (expr.startsWith('[') || expr.startsWith('(')) &&
    (expr.endsWith(']') || expr.endsWith(')'))
  ) {
    const [lowerRaw, upperRaw] = expr.slice(1, -1).split(',')
    const lower = (lowerRaw ?? '').trim()
    const upper = (upperRaw ?? '').trim()
    if (lower) {
      const comparison = compareVersions(value, lower)
      if (expr.startsWith('[') ? comparison < 0 : comparison <= 0) return false
    }
    if (upper) {
      const comparison = compareVersions(value, upper)
      if (expr.endsWith(']') ? comparison > 0 : comparison >= 0) return false
    }
    return true
  }

  const parts = expr.split(/\s+/).filter(Boolean)
  if (parts.length > 1) return parts.every((part) => versionMatchesExpression(value, part))

  if (/[xX*]/.test(expr)) {
    const prefix = expr.replace(/[xX*]/g, '').replace(/\.$/, '')
    return value === prefix || value.startsWith(`${prefix}.`)
  }

  const operator = /^(>=|>|<=|<|=|~|\^)\s*(.+)$/.exec(expr)
  if (!operator) return false
  const [, symbol, target] = operator
  const wanted = target.trim()
  const comparison = compareVersions(value, wanted)
  if (symbol === '>=') return comparison >= 0
  if (symbol === '>') return comparison > 0
  if (symbol === '<=') return comparison <= 0
  if (symbol === '<') return comparison < 0
  if (symbol === '=') return comparison === 0
  if (symbol === '~') return value === wanted || value.startsWith(`${wanted.split('.').slice(0, 2).join('.')}.`)
  if (symbol === '^') return value === wanted || value.startsWith(`${wanted.split('.')[0]}.`)
  return false
}

function loaderListLabel(loaders: string[]): string {
  return loaders.map(labelFor).join(' / ')
}

const installedCache = new WeakMap<InstalledContent, { key: string; result: InstalledCompatibility }>()

/**
 * Compatibility of an already-installed file with the version that owns it.
 * Uses the metadata stored at install time (or read back from the file) and
 * only returns `incompatible` when the author actually declared a mismatch.
 */
export function installedContentCompatibility(
  target: Instance | undefined,
  entry: InstalledContent,
): InstalledCompatibility {
  const key = target ? `${target.id}|${target.mcVersion}|${target.loader}` : 'none'
  const cached = installedCache.get(entry)
  if (cached && cached.key === key) return cached.result
  const result = computeInstalledCompatibility(target, entry)
  installedCache.set(entry, { key, result })
  return result
}

function computeInstalledCompatibility(
  target: Instance | undefined,
  entry: InstalledContent,
): InstalledCompatibility {
  const versions = sortVersions(entry.gameVersions ?? [])
  const range = entry.gameVersionRange
  const loaders = entry.kind === 'mod' ? (entry.loaders ?? []).map((value) => value.toLowerCase()) : []
  const versionKnown = versions.length > 0 || Boolean(range)
  const loaderKnown = loaders.length > 0

  if (!versionKnown && !loaderKnown) {
    return {
      status: 'unknown',
      compatible: true,
      known: false,
      versions,
      loaders,
      detail: 'Compatibility not listed by the author',
      title: 'This file does not declare which Minecraft versions or loaders it supports.',
    }
  }

  const versionOk = !versionKnown
    ? true
    : versions.length > 0
      ? versions.includes(target?.mcVersion ?? '')
      : versionMatchesExpression(target?.mcVersion ?? '', range!)
  const loaderOk =
    !loaderKnown || Boolean(target && target.loader !== 'vanilla' && acceptedLoaders(target.loader, loaders))
  const compatible = Boolean(target) && versionOk && loaderOk

  const parts: string[] = []
  if (versionKnown) {
    parts.push(versions.length > 0 ? versionListLabel(versions) : humanizeVersionRange(range!))
  }
  if (loaderKnown) parts.push(loaderListLabel(loaders))
  const detail = `Works with ${parts.join(' · ')}`

  const fullVersions = versions.length > 0 ? versions.join(', ') : range ? humanizeVersionRange(range) : ''
  const fullLoaders = loaderKnown ? loaderListLabel(loaders) : ''
  const title = [fullVersions ? `Minecraft ${fullVersions}` : '', fullLoaders].filter(Boolean).join(' · ')

  let notice: string | undefined
  if (!compatible) {
    const chosen = target ? versionLabel(target, entry.kind) : 'this version'
    if (!versionOk) {
      notice = `Not compatible with ${chosen}. ${detail}.`
    } else if (!loaderOk && target) {
      notice = `This build is for ${fullLoaders}, but this version uses ${labelFor(target.loader)}. ${detail}.`
    } else {
      notice = `Not compatible with ${chosen}. ${detail}.`
    }
  }

  return {
    status: compatible ? 'compatible' : 'incompatible',
    compatible,
    known: true,
    versions,
    loaders,
    detail,
    title,
    notice,
  }
}
