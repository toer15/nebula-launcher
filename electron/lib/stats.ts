import fs from 'node:fs'
import path from 'node:path'
import type { InstanceStats } from '../../shared/types'
import { gameDir } from './paths'
import { listContent } from './mods'
import { listBackups } from './backups'
import { listScreenshots } from './screenshots'
import { getInstance } from './instances'
import { dirSizeBytesCached } from './dir-size'

function countWorlds(id: string): number {
  // The overview only needs the number of world folders. Reading every
  // level.dat and walking each world's size is reserved for the Worlds tab,
  // where the user explicitly asked for it.
  try {
    const saves = path.join(gameDir(id), 'saves')
    return fs.readdirSync(saves, { withFileTypes: true }).filter((entry) => entry.isDirectory()).length
  } catch {
    return 0
  }
}

export async function getInstanceStats(id: string): Promise<InstanceStats> {
  const instance = getInstance(id)
  const content = listContent(id)
  const worlds = countWorlds(id)
  const diskBytes = await dirSizeBytesCached(gameDir(id))
  const backups = listBackups(id)
  const screenshots = listScreenshots(id)

  const count = (kind: string) => content.filter((c) => c.kind === kind).length

  return {
    mods: count('mod'),
    resourcePacks: count('resourcepack'),
    shaders: count('shader'),
    datapacks: count('datapack'),
    worlds,
    screenshots: screenshots.length,
    backups: backups.length,
    diskBytes,
    lastPlayed: instance?.lastPlayed,
    playTimeMs: instance?.playTimeMs ?? 0,
  }
}
