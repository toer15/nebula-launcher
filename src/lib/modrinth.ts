import type { Instance } from '../types'

export async function installProjectToInstance(
  instance: Instance,
  projectId: string,
  opts: {
    kind: 'mod' | 'resourcepack' | 'shader' | 'datapack'
    gameVersion?: string
    loader?: string
    world?: string
  },
): Promise<{ file: string; title: string }> {
  const gameVersion = opts.gameVersion ?? instance.mcVersion
  // Shader packs, resource packs and data packs are not loaded by Fabric,
  // Forge, Quilt or NeoForge. Sending the instance loader for those makes
  // Modrinth return zero builds, even when the pack supports this Minecraft
  // version. Only mods participate in loader filtering.
  const loader =
    opts.kind === 'mod'
      ? opts.loader ?? (instance.loader === 'vanilla' ? undefined : instance.loader)
      : undefined

  // The IPC bridge expects mcVersion/loader. Passing the raw Modrinth names
  // (game_versions/loaders) silently skipped filtering and installed the
  // newest file — often a build for a completely different Minecraft version.
  // Quilt loads Fabric mods, so ask for both instead of hiding Fabric-only
  // builds from a Quilt version.
  const loaders = loader ? (loader === 'quilt' ? ['quilt', 'fabric'] : [loader]) : []
  const versions = await window.nebula.modrinth.versions(projectId, {
    mcVersion: gameVersion,
    loader: loaders,
  })

  const version = versions[0]
  if (!version) {
    throw new Error(`No compatible build for ${gameVersion}${loader ? ` · ${loader}` : ''}.`)
  }

  const entry = await window.nebula.content.install(instance.id, projectId, version.id, opts.world)
  return { file: entry.file, title: entry.title }
}

export function timeAgo(iso: string) {
  const then = new Date(iso).getTime()
  const diff = Date.now() - then
  const days = Math.floor(diff / 86400000)
  if (days < 1) return 'today'
  if (days < 30) return `${days}d ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months}mo ago`
  return `${Math.floor(months / 12)}y ago`
}
