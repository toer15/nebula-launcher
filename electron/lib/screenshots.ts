import fs from 'node:fs'
import path from 'node:path'
import type { ScreenshotSummary } from '../../shared/types'
import { gameDir } from './paths'

const IMAGE_EXT = /\.(png|jpe?g|webp)$/i

export function screenshotsDir(instanceId: string) {
  return path.join(gameDir(instanceId), 'screenshots')
}

export function mediaUrl(file: string) {
  return `nebula-media://local/?p=${encodeURIComponent(file)}`
}

export function listScreenshots(instanceId: string): ScreenshotSummary[] {
  const dir = screenshotsDir(instanceId)
  if (!fs.existsSync(dir)) return []

  const out: ScreenshotSummary[] = []
  for (const file of fs.readdirSync(dir)) {
    if (!IMAGE_EXT.test(file)) continue
    const full = path.join(dir, file)
    try {
      const stat = fs.statSync(full)
      if (!stat.isFile()) continue
      out.push({
        name: file,
        path: full,
        url: mediaUrl(full),
        sizeBytes: stat.size,
        modified: stat.mtimeMs,
      })
    } catch {
      /* skip unreadable */
    }
  }
  return out.sort((a, b) => b.modified - a.modified)
}

export function deleteScreenshot(instanceId: string, name: string): boolean {
  const dir = screenshotsDir(instanceId)
  const full = path.resolve(dir, name)
  if (!full.startsWith(path.resolve(dir))) return false
  if (!fs.existsSync(full)) return false
  fs.rmSync(full, { force: true })
  return true
}
