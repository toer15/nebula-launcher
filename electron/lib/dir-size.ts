import fs from 'node:fs'
import path from 'node:path'

const STAT_BATCH = 128
const CACHE_TTL_MS = 10_000

type CachedSize = { at: number; size: number }

const cache = new Map<string, CachedSize>()
const pending = new Map<string, Promise<number>>()

function yieldToEventLoop() {
  return new Promise<void>((resolve) => setImmediate(resolve))
}

/**
 * Recursively totals a folder on the libuv threadpool, yielding to the event
 * loop as it goes. The synchronous version froze every Electron window while
 * a large instance (or a world with thousands of region files) was scanned.
 */
export async function dirSizeBytesAsync(dir: string): Promise<number> {
  let total = 0

  const walk = async (current: string): Promise<void> => {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true })
    } catch {
      return
    }

    const files: string[] = []
    const dirs: string[] = []
    for (const entry of entries) {
      if (entry.isDirectory()) dirs.push(path.join(current, entry.name))
      else if (entry.isFile()) files.push(path.join(current, entry.name))
    }

    // Stat files in small parallel batches, yielding between them, so the scan
    // is quick without starving the main process for long stretches.
    for (let index = 0; index < files.length; index += STAT_BATCH) {
      const batch = files.slice(index, index + STAT_BATCH)
      const sizes = await Promise.all(
        batch.map(async (file) => {
          try {
            return (await fs.promises.stat(file)).size
          } catch {
            return 0
          }
        }),
      )
      for (const size of sizes) total += size
      if (index + STAT_BATCH < files.length) await yieldToEventLoop()
    }

    for (const child of dirs) {
      await walk(child)
      await yieldToEventLoop()
    }
  }

  await walk(dir)
  return total
}

/**
 * Shared, short-lived cache so mounting a page (stats + worlds + content at
 * once) does not walk the same folders several times in a row.
 */
export function dirSizeBytesCached(dir: string, ttlMs = CACHE_TTL_MS): Promise<number> {
  const hit = cache.get(dir)
  if (hit && Date.now() - hit.at < ttlMs) return Promise.resolve(hit.size)

  const running = pending.get(dir)
  if (running) return running

  const task = dirSizeBytesAsync(dir)
    .then((size) => {
      cache.set(dir, { at: Date.now(), size })
      return size
    })
    .finally(() => pending.delete(dir))
  pending.set(dir, task)
  return task
}

export function invalidateDirSize(dir?: string): void {
  if (dir) cache.delete(dir)
  else cache.clear()
}
