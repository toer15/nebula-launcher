import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const USER_AGENT = 'NebulaLauncher/1.2.0 (Electron; Minecraft launcher)'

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
}

export async function downloadFile(url: string, dest: string, opts: DownloadOptions = {}): Promise<void> {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true })
  if (opts.skipExisting !== false && fs.existsSync(dest)) {
    const stat = await fs.promises.stat(dest)
    if (stat.size > 0) return
  }

  const tmp = `${dest}.part`
  const res = await fetch(url, { signal: opts.signal, headers: { 'User-Agent': USER_AGENT } })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} — ${url}`)
  if (!res.body) throw new Error(`Empty response body — ${url}`)

  const reader = (res.body as any).getReader()
  const ws = fs.createWriteStream(tmp)
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (opts.signal?.aborted) throw new Error('Download cancelled')
      const buf = Buffer.from(value)
      if (!ws.write(buf)) await new Promise<void>((r) => ws.once('drain', () => r()))
      opts.onBytes?.(buf.length)
    }
    await new Promise<void>((resolve, reject) => ws.end((err?: Error | null) => (err ? reject(err) : resolve())))
  } catch (err) {
    ws.destroy()
    await fs.promises.rm(tmp, { force: true }).catch(() => {})
    throw err
  }

  await fs.promises.rename(tmp, dest)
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
