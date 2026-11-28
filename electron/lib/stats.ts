import type { InstanceStats } from '../../shared/types'
import { gameDir } from './paths'
import { listContent } from './mods'
import { listWorlds } from './worlds'
import { listBackups } from './backups'
import { listScreenshots } from './screenshots'
import { getInstance } from './instances'
import { dirSizeBytesCached } from './dir-size'

export async function getInstanceStats(id: string): Promise<InstanceStats> {
  const instance = getInstance(id)
  const content = listContent(id)
  const [worlds, diskBytes] = await Promise.all([
    listWorlds(id),
    dirSizeBytesCached(gameDir(id)),
  ])
  const backups = listBackups(id)
  const screenshots = listScreenshots(id)

  const count = (kind: string) => content.filter((c) => c.kind === kind).length

  return {
    mods: count('mod'),
    resourcePacks: count('resourcepack'),
    shaders: count('shader'),
    datapacks: count('datapack'),
    worlds: worlds.length,
    screenshots: screenshots.length,
    backups: backups.length,
    diskBytes,
    lastPlayed: instance?.lastPlayed,
    playTimeMs: instance?.playTimeMs ?? 0,
  }
}
