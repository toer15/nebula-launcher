import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import type { LogContent, LogSummary } from '../../shared/types'
import { gameDir } from './paths'

const MAX_READ = 512 * 1024

export function logsDir(instanceId: string) {
  return path.join(gameDir(instanceId), 'logs')
}

export function crashDir(instanceId: string) {
  return path.join(gameDir(instanceId), 'crash-reports')
}

function collect(dir: string, kind: 'log' | 'crash', out: LogSummary[]) {
  if (!fs.existsSync(dir)) return
  for (const file of fs.readdirSync(dir)) {
    const full = path.join(dir, file)
    try {
      const stat = fs.statSync(full)
      if (!stat.isFile()) continue
      out.push({ name: file, path: full, kind, sizeBytes: stat.size, modified: stat.mtimeMs })
    } catch {
      /* skip */
    }
  }
}

export function listLogs(instanceId: string): LogSummary[] {
  const out: LogSummary[] = []
  collect(logsDir(instanceId), 'log', out)
  collect(crashDir(instanceId), 'crash', out)
  return out.sort((a, b) => b.modified - a.modified)
}

export function readLog(instanceId: string, name: string): LogContent {
  const candidates = [path.join(logsDir(instanceId), name), path.join(crashDir(instanceId), name)]
  for (const full of candidates) {
    const resolved = path.resolve(full)
    if (!resolved.startsWith(path.resolve(gameDir(instanceId)))) continue
    if (!fs.existsSync(resolved)) continue

    let text: string
    if (name.endsWith('.gz')) {
      text = zlib.gunzipSync(fs.readFileSync(resolved)).toString('utf8')
    } else {
      text = fs.readFileSync(resolved, 'utf8')
    }
    const truncated = text.length > MAX_READ
    return { name, text: truncated ? text.slice(-MAX_READ) : text, truncated }
  }
  throw new Error('Log file not found')
}
