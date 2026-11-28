import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import AdmZip from 'adm-zip'
import type { LuantiInstallProgress, LuantiServer, LuantiServerList, LuantiStatus } from '../../shared/types'
import { downloadFile, fetchJson } from './http'
import { luantiDir } from './paths'
import { getSettings, setSettings } from './store'

const execFileAsync = promisify(execFile)

const SERVER_LIST_URL = 'https://servers.luanti.org/list'
const LATEST_RELEASE_URL = 'https://api.github.com/repos/luanti-org/luanti/releases/latest'
const LUANTI_EXE = process.platform === 'win32' ? 'luanti.exe' : 'luanti'
const MINETEST_EXE = process.platform === 'win32' ? 'minetest.exe' : 'minetest'

type GithubRelease = {
  tag_name: string
  assets: { name: string; size: number; browser_download_url: string }[]
}

type RawServer = Record<string, any>

function truthy(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true'
}

function numberFrom(value: unknown, fallback = 0): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function mapServer(raw: RawServer): LuantiServer | null {
  const address = String(raw.address ?? '').trim()
  const port = numberFrom(raw.port)
  if (!address || !Number.isInteger(port) || port <= 0 || port > 65535) return null

  return {
    id: `${address}:${port}`,
    name: String(raw.name || 'Unnamed server').trim(),
    address,
    port,
    gameid: String(raw.gameid || 'unknown').trim(),
    version: String(raw.version || '').trim(),
    clients: numberFrom(raw.clients),
    clientsMax: numberFrom(raw.clients_max),
    description: String(raw.description || '').trim(),
    password: truthy(raw.password),
    creative: truthy(raw.creative),
    damage: truthy(raw.damage),
    pvp: truthy(raw.pvp),
    ping: numberFrom(raw.ping),
    uptime: numberFrom(raw.uptime),
    url:
      typeof raw.url === 'string' && /^https?:\/\//i.test(raw.url.trim()) ? raw.url.trim() : undefined,
    continent: typeof raw.geo_continent === 'string' ? raw.geo_continent : undefined,
    mapgen: typeof raw.mapgen === 'string' ? raw.mapgen : undefined,
  }
}

export async function listLuantiServers(): Promise<LuantiServerList> {
  const raw = (await fetchJson<any>(SERVER_LIST_URL)) as Record<string, any>
  const rows: RawServer[] = Array.isArray(raw?.list) ? raw.list : Array.isArray(raw) ? raw : []
  const servers = rows.map(mapServer).filter((server): server is LuantiServer => Boolean(server))
  const totals = raw?.total ?? {}
  const totalsMax = raw?.total_max ?? {}

  return {
    servers,
    onlineServers: numberFrom(totals.servers, servers.length),
    onlinePlayers: numberFrom(totals.clients, servers.reduce((sum, server) => sum + server.clients, 0)),
    maxServers: numberFrom(totalsMax.servers, servers.length),
    maxPlayers: numberFrom(totalsMax.clients, servers.reduce((sum, server) => sum + server.clientsMax, 0)),
    fetchedAt: Date.now(),
  }
}

export function findLuantiIn(root: string, depth = 5): string | null {
  if (!fs.existsSync(root)) return null
  for (const name of [LUANTI_EXE, MINETEST_EXE]) {
    const direct = path.join(root, name)
    if (fs.existsSync(direct)) return direct
    const inBin = path.join(root, 'bin', name)
    if (fs.existsSync(inBin)) return inBin
  }
  if (depth <= 0) return null

  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return null
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'games' || entry.name === 'worlds') continue
    const candidate = findLuantiIn(path.join(root, entry.name), depth - 1)
    if (candidate) return candidate
  }
  return null
}

export async function readLuantiVersion(executable: string): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(executable, ['--version'], {
      cwd: path.dirname(executable),
      timeout: 10000,
      windowsHide: true,
    })
    const text = `${stdout}\n${stderr}`.trim()
    const match = text.match(/(?:Luanti|Minetest)\s+([0-9][^\s]*)/i)
    if (match) return match[1]
    const firstLine = text.split(/\r?\n/).find((line) => line.trim())
    return firstLine?.trim().slice(0, 40) || null
  } catch {
    return null
  }
}

function candidateRoots(): { root: string; source: 'system' }[] {
  const roots: string[] = []
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Luanti'))
    if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Minetest'))
    roots.push(
      'C:\\Program Files\\Luanti',
      'C:\\Program Files (x86)\\Luanti',
      'C:\\Program Files\\Minetest',
      'C:\\Program Files (x86)\\Minetest',
    )
    if (process.env.USERPROFILE) {
      roots.push(path.join(process.env.USERPROFILE, 'Luanti'))
      roots.push(path.join(process.env.USERPROFILE, 'Minetest'))
    }
  } else {
    roots.push('/usr/bin', '/usr/local/bin', '/opt/homebrew/bin')
  }

  return roots
    .filter(Boolean)
    .map((root) => ({ root, source: 'system' as const }))
}

function statusFor(executable: string, source: LuantiStatus['source']): Promise<LuantiStatus> {
  return readLuantiVersion(executable).then((version) => ({
    installed: true,
    path: executable,
    version: version ?? undefined,
    source,
  }))
}

export async function luantiStatus(): Promise<LuantiStatus> {
  const customPath = getSettings().luantiPath.trim()
  if (customPath) {
    try {
      const stat = fs.statSync(customPath)
      const executable = stat.isDirectory() ? findLuantiIn(customPath) : customPath
      if (executable && fs.existsSync(executable)) return await statusFor(executable, 'custom')
    } catch {
      // A stale custom path should not hide a managed or system install.
    }
  }

  const managed = findLuantiIn(luantiDir())
  if (managed) return await statusFor(managed, 'managed')

  for (const candidate of candidateRoots()) {
    const executable = findLuantiIn(candidate.root, 3)
    if (executable) return await statusFor(executable, 'system')
  }

  return { installed: false, source: 'missing' }
}

function releaseAsset(release: GithubRelease): { name: string; size: number; url: string } {
  if (process.platform !== 'win32') {
    throw new Error('Automatic Luanti install is available on Windows. Download Luanti from luanti.org/download.')
  }
  const suffix = process.arch === 'ia32' ? '-win32.zip' : '-win64.zip'
  const asset = release.assets.find(
    (entry) => entry.name.startsWith('luanti-') && entry.name.endsWith(suffix),
  )
  if (!asset) throw new Error(`The latest Luanti release (${release.tag_name}) has no Windows download.`)
  return { name: asset.name, size: asset.size, url: asset.browser_download_url }
}

function luantiConfigCandidates(executable: string, source: LuantiStatus['source']): string[] {
  const exeDir = path.dirname(executable)
  const portable = [
    path.resolve(exeDir, '..', 'minetest.conf'),
    path.resolve(exeDir, '..', '..', 'minetest.conf'),
    path.join(exeDir, 'minetest.conf'),
  ]
  const home = process.env.HOME || process.env.USERPROFILE || ''
  const envData = (process.env.MINETEST_USER_PATH || process.env.LUANTI_USER_PATH || '').trim()
  const user: string[] = []
  if (envData) user.push(path.join(envData, 'minetest.conf'))
  if (process.platform === 'win32' && process.env.APPDATA) {
    user.push(path.join(process.env.APPDATA, 'Luanti', 'minetest.conf'))
    user.push(path.join(process.env.APPDATA, 'Minetest', 'minetest.conf'))
  } else if (process.platform === 'darwin') {
    user.push(path.join(home, 'Library', 'Application Support', 'Luanti', 'minetest.conf'))
    user.push(path.join(home, 'Library', 'Application Support', 'Minetest', 'minetest.conf'))
  } else {
    user.push(path.join(home, '.minetest', 'minetest.conf'))
    user.push(path.join(home, '.luanti', 'minetest.conf'))
    user.push(path.join(home, '.config', 'luanti', 'minetest.conf'))
  }
  return source === 'system' ? [...user, ...portable] : [...portable, ...user]
}

function setConfigFullscreen(configPath: string): void {
  const existing = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf8') : ''
  const next = /^[ \t]*fullscreen[ \t]*=[^\r\n]*/m.test(existing)
    ? existing.replace(/^[ \t]*fullscreen[ \t]*=[^\r\n]*/m, 'fullscreen = true')
    : `${existing.replace(/\s*$/, '')}\nfullscreen = true\n`
  if (next === existing) return
  fs.mkdirSync(path.dirname(configPath), { recursive: true })
  fs.writeFileSync(configPath, next, 'utf8')
}

/** Luanti only exposes fullscreen as a config setting, not a CLI flag. */
export function ensureLuantiFullscreen(executable: string, source: LuantiStatus['source']): void {
  const candidates = luantiConfigCandidates(executable, source)
  const existing = candidates.find((candidate) => fs.existsSync(candidate))
  if (existing) {
    setConfigFullscreen(existing)
    return
  }
  for (const candidate of candidates) {
    try {
      setConfigFullscreen(candidate)
      return
    } catch {
      // Try the next writable config location.
    }
  }
  throw new Error('Luanti’s configuration file could not be updated for fullscreen.')
}

export async function installLuanti(
  onProgress?: (progress: LuantiInstallProgress) => void,
): Promise<LuantiStatus> {
  const release = await fetchJson<GithubRelease>(LATEST_RELEASE_URL, {
    headers: { Accept: 'application/vnd.github+json' },
  })
  if (!release?.tag_name || !Array.isArray(release.assets)) {
    throw new Error('Luanti’s release information could not be read.')
  }

  const asset = releaseAsset(release)
  const dir = luantiDir()
  const appDir = path.join(dir, 'app')
  const archive = path.join(dir, `${release.tag_name.replace(/[^0-9A-Za-z._-]/g, '-')}.zip`)
  fs.mkdirSync(dir, { recursive: true })

  onProgress?.({ percent: 2, detail: `Downloading Luanti ${release.tag_name.replace(/^v/, '')}…` })
  let received = 0
  let lastPercent = 2
  await downloadFile(asset.url, archive, {
    skipExisting: false,
    onBytes: (bytes) => {
      received += bytes
      if (!asset.size) return
      const percent = Math.min(70, 2 + Math.round((received / asset.size) * 68))
      if (percent === lastPercent) return
      lastPercent = percent
      onProgress?.({ percent, detail: `Downloading Luanti ${release.tag_name.replace(/^v/, '')}…` })
    },
  })

  onProgress?.({ percent: 74, detail: 'Extracting Luanti…' })
  try {
    fs.rmSync(appDir, { recursive: true, force: true })
    fs.mkdirSync(appDir, { recursive: true })
    new AdmZip(archive).extractAllTo(appDir, true)
  } finally {
    fs.rmSync(archive, { force: true })
  }

  onProgress?.({ percent: 92, detail: 'Checking Luanti…' })
  const executable = findLuantiIn(appDir)
  if (!executable) throw new Error('Luanti was extracted, but no luanti executable was found.')
  const version = await readLuantiVersion(executable)
  if (!version) throw new Error('Luanti was installed, but it could not be started.')

  setSettings({ luantiPath: '' })
  onProgress?.({ percent: 100, detail: 'Luanti is ready' })
  return { installed: true, path: executable, version, source: 'managed' }
}

export type LuantiLaunchOptions = {
  address: string
  port: number
  name: string
  password?: string
}

export async function launchLuanti(input: LuantiLaunchOptions): Promise<{ ok: boolean; pid?: number }> {
  const status = await luantiStatus()
  if (!status.installed || !status.path) {
    throw new Error('Install Luanti before joining a server.')
  }

  const address = String(input?.address ?? '').trim()
  const port = Number(input?.port)
  const name = String(input?.name ?? '').trim()
  if (!address || /\s/.test(address) || address.length > 255) throw new Error('This server has an invalid address.')
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('This server has an invalid port.')
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(name)) {
    throw new Error('Use 1–20 letters, numbers, underscores or hyphens for your Luanti name.')
  }

  ensureLuantiFullscreen(status.path, status.source)

  let passwordFile: string | null = null
  const cleanupPasswordFile = () => {
    if (!passwordFile) return
    try {
      fs.rmSync(passwordFile, { force: true })
    } catch {
      /* best effort */
    }
    passwordFile = null
  }

  const args = ['--go', '--address', address, '--port', String(port), '--name', name]
  if (input.password) {
    fs.mkdirSync(luantiDir(), { recursive: true })
    passwordFile = path.join(luantiDir(), `.server-password-${process.pid}-${Date.now()}`)
    fs.writeFileSync(passwordFile, input.password, { encoding: 'utf8', mode: 0o600 })
    args.push('--password-file', passwordFile)
  }

  let child
  try {
    child = spawn(status.path, args, {
      cwd: path.dirname(status.path),
      windowsHide: false,
      stdio: 'ignore',
      detached: false,
    })
  } catch (error) {
    cleanupPasswordFile()
    throw error
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const onSpawn = () => {
        clearTimeout(timer)
        child.off('error', onError)
        resolve()
      }
      const onError = (error: Error) => {
        clearTimeout(timer)
        child.off('spawn', onSpawn)
        reject(error)
      }
      const timer = setTimeout(() => {
        child.off('spawn', onSpawn)
        child.off('error', onError)
        reject(new Error('Luanti took too long to start.'))
      }, 10000)
      child.once('spawn', onSpawn)
      child.once('error', onError)
    })
  } catch (error) {
    cleanupPasswordFile()
    throw error
  }

  child.once('exit', cleanupPasswordFile)
  child.unref()
  const cleanupTimer = setTimeout(cleanupPasswordFile, 60_000)
  cleanupTimer.unref()
  return { ok: true, pid: child.pid }
}
