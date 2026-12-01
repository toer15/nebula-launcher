import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

export const USER_AGENT = `NebulaLauncher/${app.getVersion()} (Electron; Minecraft launcher)`

export async function fetchJson<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(init.headers as any) },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} — ${url}`)
  return (await res.json()) as T
}

export async function fetchText(url: string, init: RequestInit = {}): Promise<string> {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': USER_AGENT, ...(init.headers as any) },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} — ${url}`)
  return await res.text()
}

export async function sha1File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1')
    const stream = fs.createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export type DownloadTask = {
  url: string
  dest: string
  sha1?: string
  size?: number
}

export type DownloadOptions = {
  onBytes?: (bytes: number) => void
  signal?: AbortSignal
  skipExisting?: boolean
  /** Expected SHA-1 of the finished file, verified before it is kept. */
  sha1?: string
}

const DOWNLOAD_ATTEMPTS = 3

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

export async function downloadFile(url: string, dest: string, opts: DownloadOptions = {}): Promise<void> {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true })
  if (opts.skipExisting !== false && fs.existsSync(dest)) {
    const stat = await fs.promises.stat(dest)
    if (stat.size > 0) return
  }

  // Concurrent installs can share a library or asset. A per-attempt temp name
  // keeps them from truncating each other's .part file.
  const tmp = `${dest}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.part`
  let lastError: unknown

  // An install touches thousands of files, so one dropped connection must not
  // fail the whole version. Retry transient failures a few times instead of
  // leaving the version half-installed after a single bad request.
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt++) {
    if (opts.signal?.aborted) throw new Error('Download cancelled')

    let ws: fs.WriteStream | null = null
    try {
      const res = await fetch(url, { signal: opts.signal, headers: { 'User-Agent': USER_AGENT } })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} — ${url}`)
      if (!res.body) throw new Error(`Empty response body — ${url}`)

      const reader = (res.body as any).getReader()
      const stream = fs.createWriteStream(tmp)
      ws = stream
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (opts.signal?.aborted) throw new Error('Download cancelled')
        const buf = Buffer.from(value)
        if (!stream.write(buf)) await new Promise<void>((r) => stream.once('drain', () => r()))
        opts.onBytes?.(buf.length)
      }
      await new Promise<void>((resolve, reject) => stream.end((err?: Error | null) => (err ? reject(err) : resolve())))

      if (opts.sha1) {
        const actual = await sha1File(tmp)
        if (actual.toLowerCase() !== opts.sha1.toLowerCase()) {
          await fs.promises.rm(tmp, { force: true }).catch(() => {})
          throw new Error(`Checksum mismatch for ${path.basename(dest)}`)
        }
      }

      await fs.promises.rename(tmp, dest)
      return
    } catch (err) {
      ws?.destroy()
      await fs.promises.rm(tmp, { force: true }).catch(() => {})
      lastError = err
      if (opts.signal?.aborted || attempt === DOWNLOAD_ATTEMPTS) break
      await delay(400 * attempt)
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`Download failed — ${url}`)
}

export async function runPool<T>(
  items: T[],
  worker: (item: T, index: number) => Promise<void>,
  concurrency = 8,
): Promise<void> {
  let cursor = 0
  const size = Math.max(1, Math.min(concurrency, items.length || 1))
  const runners = Array.from({ length: size }, async () => {
    while (true) {
      const index = cursor++
      if (index >= items.length) return
      await worker(items[index], index)
    }
  })
  await Promise.all(runners)
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}
