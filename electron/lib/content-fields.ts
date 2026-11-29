import type { ContentKind, CurseForgeFile, InstalledContent, ModrinthVersion } from '../../shared/types'

/** The compatibility fields stored on an installed content entry. */
export type ContentCompatibilityFields = Pick<
  InstalledContent,
  'gameVersions' | 'gameVersionRange' | 'loaders'
>

const MOD_LOADERS = new Set(['fabric', 'forge', 'neoforge', 'quilt'])

export function isModLoader(value: string): boolean {
  return MOD_LOADERS.has(value.toLowerCase())
}

/**
 * CurseForge mixes Minecraft versions and loader names in `gameVersions`
 * (for example `1.20.1`, `Forge`, `Java 17`). Keep only the game versions.
 */
export function isMinecraftVersion(value: string): boolean {
  return /^(\d+\.\d+(?:\.\d+)?(?:-(?:pre|rc)\d+)?|[ab]\d+(?:\.\d+)*|\d{2}w\d{2}[a-z])$/i.test(
    value.trim(),
  )
}

function cleanLoaders(values: string[] | undefined): string[] | undefined {
  const loaders = Array.from(
    new Set((values ?? []).map((value) => value.toLowerCase()).filter(isModLoader)),
  )
  return loaders.length > 0 ? loaders : undefined
}

export function modrinthFields(version: ModrinthVersion, kind: ContentKind): ContentCompatibilityFields {
  const gameVersions = Array.from(new Set((version.game_versions ?? []).filter(Boolean)))
  const loaders = kind === 'mod' ? cleanLoaders(version.loaders) : undefined
  return {
    ...(gameVersions.length > 0 ? { gameVersions } : {}),
    ...(loaders ? { loaders } : {}),
  }
}

export function curseforgeFields(file: CurseForgeFile, kind: ContentKind): ContentCompatibilityFields {
  const all = file.gameVersions ?? []
  const gameVersions = Array.from(new Set(all.filter(isMinecraftVersion)))
  const loaders = kind === 'mod' ? cleanLoaders(all) : undefined
  return {
    ...(gameVersions.length > 0 ? { gameVersions } : {}),
    ...(loaders ? { loaders } : {}),
  }
}
