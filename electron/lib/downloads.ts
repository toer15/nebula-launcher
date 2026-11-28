import { BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { DownloadItem } from '../../shared/types'
import { rootDir } from './paths'

const MAX_KEPT = 60

let items: DownloadItem[] = []
const cancelled = new Set<string>()
let loaded = false

const file = () => path.join(rootDir(), 'downloads.json')

function load() {
  if (loaded) return
  loaded = true
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8'))
    if (Array.isArray(parsed)) items = parsed
  } catch {
    items = []
  }
}

function persist() {
  try {
    fs.mkdirSync(rootDir(), { recursive: true })
    fs.writeFileSync(file(), JSON.stringify(items.slice(0, MAX_KEPT), null, 2), 'utf8')
  } catch {
    /* downloads history is best effort */
  }
}

function broadcast() {
  const snapshot = listDownloads()
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('downloads:changed', snapshot)
  }
}

export function listDownloads(): DownloadItem[] {
  load()
  return items.slice(0, MAX_KEPT)
}

export type DownloadSeed = {
  kind: DownloadItem['kind']
  title: string
  detail?: string
  instanceId?: string
  imageUrl?: string
}

export function startDownload(seed: DownloadSeed): DownloadItem {
  load()
  const item: DownloadItem = {
    id: `dl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    kind: seed.kind,
    title: seed.title,
    detail: seed.detail,
    instanceId: seed.instanceId,
    imageUrl: seed.imageUrl,
    stage: 'Starting',
    current: 0,
    total: 0,
    progress: 0,
    status: 'active',
    startedAt: Date.now(),
  }
  items = [item, ...items].slice(0, MAX_KEPT)
  broadcast()
  return item
}

export function updateDownload(
  id: string,
  patch: Partial<Pick<DownloadItem, 'stage' | 'detail' | 'current' | 'total' | 'progress' | 'title'>>,
): DownloadItem | null {
  load()
  const index = items.findIndex((d) => d.id === id)
  if (index === -1) return null
  const next = { ...items[index], ...patch }
  if (patch.current !== undefined || patch.total !== undefined) {
    const total = patch.total ?? next.total
    const current = patch.current ?? next.current
    next.progress = total > 0 ? Math.min(1, current / total) : next.progress
  }
  items[index] = next
  broadcast()
  return next
}

export function finishDownload(id: string, status: 'done' | 'failed' | 'cancelled', error?: string): DownloadItem | null {
  load()
  const index = items.findIndex((d) => d.id === id)
  if (index === -1) return null
  items[index] = {
    ...items[index],
    status,
    error,
    endedAt: Date.now(),
    stage: status === 'done' ? 'Complete' : status === 'cancelled' ? 'Cancelled' : 'Failed',
    progress: status === 'done' ? 1 : items[index].progress,
    current: status === 'done' ? Math.max(1, items[index].total) : items[index].current,
  }
  persist()
  broadcast()
  return items[index]
}

export function cancelDownload(id: string): boolean {
  load()
  const item = items.find((d) => d.id === id)
  if (!item || item.status !== 'active') return false
  cancelled.add(id)
  finishDownload(id, 'cancelled')
  return true
}

export function isCancelled(id: string) {
  return cancelled.has(id)
}

export function clearFinished(): DownloadItem[] {
  load()
  items = items.filter((d) => d.status === 'active')
  persist()
  broadcast()
  return listDownloads()
}

export function activeDownloadCount(): number {
  return listDownloads().filter((d) => d.status === 'active').length
}
