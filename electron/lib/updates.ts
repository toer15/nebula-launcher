import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateState } from '../../shared/types'

let initialized = false
let checking = false
let state: UpdateState = { status: 'idle', currentVersion: '0.0.0' }
let timer: NodeJS.Timeout | null = null

function errorMessage(err: unknown) {
  const message = err instanceof Error ? err.message : String(err)
  return message.replace(/\s+/g, ' ').trim().slice(0, 500)
}

function releaseNotes(info: any): string | undefined {
  const raw = info?.releaseNotes
  const text = Array.isArray(raw)
    ? raw.map((entry) => entry?.note ?? '').join('\n\n')
    : typeof raw === 'string'
      ? raw
      : ''
  const clean = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-6])>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return clean ? clean.slice(0, 6000) : undefined
}

function broadcast() {
  const snapshot = getUpdateState()
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('updates:status', snapshot)
  }
}

function setState(patch: Partial<UpdateState>) {
  state = { ...state, ...patch }
  broadcast()
}

export function getUpdateState(): UpdateState {
  return { ...state, currentVersion: app.getVersion() }
}

function isPortable() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_DIR)
}

/** Wire GitHub Releases as the launcher's update feed. */
export function initUpdates() {
  if (initialized) return
  initialized = true
  state = { status: 'idle', currentVersion: app.getVersion() }

  if (!app.isPackaged) {
    setState({ status: 'disabled', error: 'Updates are only available in the installed desktop app.' })
    return
  }

  if (isPortable()) {
    setState({
      status: 'unsupported',
      error: 'Portable builds cannot install updates automatically. Download the latest installer from GitHub Releases.',
    })
    return
  }

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false

  autoUpdater.on('checking-for-update', () => {
    setState({ status: 'checking', error: undefined })
  })

  autoUpdater.on('update-available', (info) => {
    setState({
      status: 'available',
      availableVersion: info.version,
      releaseName: info.releaseName ?? `Nebula Launcher ${info.version}`,
      releaseNotes: releaseNotes(info),
      releaseDate: info.releaseDate,
      percent: 0,
      transferred: 0,
      total: undefined,
      error: undefined,
      checkedAt: Date.now(),
    })
  })

  autoUpdater.on('update-not-available', () => {
    setState({
      status: 'not-available',
      availableVersion: undefined,
      releaseName: undefined,
      releaseNotes: undefined,
      releaseDate: undefined,
      percent: undefined,
      transferred: undefined,
      total: undefined,
      error: undefined,
      checkedAt: Date.now(),
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    setState({
      status: 'downloading',
      percent: Math.max(0, Math.min(100, progress.percent)),
      transferred: progress.transferred,
      total: progress.total,
      error: undefined,
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    setState({
      status: 'downloaded',
      availableVersion: info.version,
      releaseName: info.releaseName ?? `Nebula Launcher ${info.version}`,
      releaseNotes: releaseNotes(info),
      releaseDate: info.releaseDate,
      percent: 100,
      error: undefined,
    })
  })

  autoUpdater.on('error', (err) => {
    setState({ status: 'error', error: errorMessage(err), checkedAt: Date.now() })
  })

  // Check shortly after launch, then periodically for long-running sessions.
  const check = () => {
    if (!checking) void checkForUpdates()
  }
  timer = setTimeout(check, 12_000)
  const interval = setInterval(check, 4 * 60 * 60 * 1000)
  app.on('before-quit', () => {
    if (timer) clearTimeout(timer)
    clearInterval(interval)
  })

  broadcast()
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (!app.isPackaged || isPortable()) return getUpdateState()
  if (checking || state.status === 'downloading' || state.status === 'downloaded') return getUpdateState()

  checking = true
  setState({ status: 'checking', error: undefined })
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    setState({ status: 'error', error: errorMessage(err), checkedAt: Date.now() })
  } finally {
    checking = false
    if (state.status === 'checking') setState({ status: 'idle' })
  }
  return getUpdateState()
}

export async function downloadUpdate(): Promise<UpdateState> {
  if (!app.isPackaged || isPortable()) return getUpdateState()
  if (state.status === 'downloading' || state.status === 'downloaded') return getUpdateState()
  if (state.status !== 'available' && state.status !== 'error') return getUpdateState()

  try {
    await autoUpdater.downloadUpdate()
  } catch (err) {
    setState({ status: 'error', error: errorMessage(err), checkedAt: Date.now() })
  }
  return getUpdateState()
}

export function installUpdate(): boolean {
  if (state.status !== 'downloaded') return false
  setImmediate(() => {
    try {
      autoUpdater.quitAndInstall(false, true)
    } catch (err) {
      setState({ status: 'error', error: errorMessage(err) })
    }
  })
  return true
}
