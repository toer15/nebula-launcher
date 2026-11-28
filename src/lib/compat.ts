import type { CurseForgeFile, CurseForgeMod, Instance, ModrinthSearchHit } from '../types'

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
