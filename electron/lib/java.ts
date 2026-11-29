import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import AdmZip from 'adm-zip'
import type { JavaRuntime } from '../../shared/types'
import { downloadFile, fetchJson } from './http'
import { javaDir } from './paths'

const execFileAsync = promisify(execFile)

const JAVA_EXE = process.platform === 'win32' ? 'java.exe' : 'java'

// Listing runtimes starts every candidate JVM. Several screens ask for the
// same list while navigating, so keep the answer briefly instead of spawning
// a fresh `java -version` for each request.
let javaCache: { at: number; customPath: string; data: JavaRuntime[] } | null = null
const JAVA_CACHE_MS = 30_000

export async function readJavaVersion(javaPath: string): Promise<JavaRuntime | null> {
  try {
    const { stderr, stdout } = await execFileAsync(javaPath, ['-version'], { timeout: 15000 })
    const output = `${stderr}\n${stdout}`
    const match = output.match(/version "([^"]+)"/)
    if (!match) return null
    const version = match[1]
    const major = version.startsWith('1.') ? Number(version.split('.')[1]) : Number(version.split('.')[0])
    return { path: javaPath, major, version, source: 'system' }
  } catch {
    return null
  }
}

export function findManagedJava(): JavaRuntime[] {
  const found: JavaRuntime[] = []
  const base = javaDir()
  if (!fs.existsSync(base)) return found
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    // Adoptium archives contain a versioned folder such as
    // jdk-21.0.13+2-jre/bin/java.exe, so look through the extracted tree.
    const javaPath = findJavaIn(path.join(base, entry.name))
    if (javaPath) {
      const major = Number(entry.name.replace(/[^0-9]/g, '').slice(0, 2)) || 0
      found.push({ path: javaPath, major, version: entry.name, source: 'managed' })
    }
  }
  return found
}

export function systemJavaCandidates(): string[] {
  const candidates: string[] = []
  if (process.env.JAVA_HOME) candidates.push(path.join(process.env.JAVA_HOME, 'bin', JAVA_EXE))
  if (process.platform === 'win32') {
    const roots = [
      'C:\\Program Files\\Java',
      'C:\\Program Files\\Eclipse Adoptium',
      'C:\\Program Files\\Microsoft',
      'C:\\Program Files\\Zulu',
      'C:\\Program Files\\Amazon Corretto',
    ]
    for (const root of roots) {
      if (!fs.existsSync(root)) continue
      for (const dir of fs.readdirSync(root)) {
        candidates.push(path.join(root, dir, 'bin', JAVA_EXE))
      }
    }
  } else {
    candidates.push('/usr/bin/java', '/usr/local/bin/java', '/opt/homebrew/bin/java')
  }
  return candidates
}

export async function listJava(customPath?: string): Promise<JavaRuntime[]> {
  const cachePath = customPath ?? ''
  if (javaCache && javaCache.customPath === cachePath && Date.now() - javaCache.at < JAVA_CACHE_MS) {
    return javaCache.data
  }

  const runtimes: JavaRuntime[] = []
  const seen = new Set<string>()

  const add = async (p: string, source: JavaRuntime['source']) => {
    if (!p || seen.has(p) || !fs.existsSync(p)) return
    seen.add(p)
    const info = await readJavaVersion(p)
    if (info) runtimes.push({ ...info, source })
  }

  if (customPath) await add(customPath, 'custom')
  for (const managed of findManagedJava()) {
    if (!seen.has(managed.path)) {
      seen.add(managed.path)
      const info = await readJavaVersion(managed.path)
      if (info) runtimes.push({ ...info, source: 'managed' })
    }
  }
  for (const candidate of systemJavaCandidates()) await add(candidate, 'system')

  const sorted = runtimes.sort((a, b) => b.major - a.major)
  javaCache = { at: Date.now(), customPath: cachePath, data: sorted }
  return sorted
}

type AdoptiumAsset = {
  binary: { package: { link: string; name: string; size: number } }
  version: { major: number; semver: string }
}

export async function downloadJava(major: number, onProgress?: (percent: number, detail: string) => void): Promise<JavaRuntime> {
  const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux'
  const arch = process.arch === 'ia32' ? 'x86' : process.arch === 'arm64' ? 'aarch64' : 'x64'
  const url = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=${arch}&image_type=jre&os=${os}&vendor=eclipse`
  const assets = (await fetchJson(url)) as AdoptiumAsset[]
  if (!Array.isArray(assets) || assets.length === 0) throw new Error(`No Java ${major} runtime available for ${os}/${arch}.`)
  const asset = assets[0]
  const target = path.join(javaDir(), `jre-${major}`)
  const archive = path.join(javaDir(), `jre-${major}-download.zip`)

  onProgress?.(2, `Downloading Java ${major} runtime…`)
  const archiveSize = asset.binary.package.size
  let received = 0
  let lastPercent = 2
  await downloadFile(asset.binary.package.link, archive, {
    skipExisting: false,
    onBytes: (bytes) => {
      received += bytes
      if (!archiveSize) return
      const percent = Math.min(60, 2 + Math.round((received / archiveSize) * 58))
      if (percent === lastPercent) return
      lastPercent = percent
      onProgress?.(percent, `Downloading Java ${major} runtime…`)
    },
  })

  onProgress?.(60, 'Extracting Java runtime…')
  fs.rmSync(target, { recursive: true, force: true })
  fs.mkdirSync(target, { recursive: true })
  const zip = new AdmZip(archive)
  zip.extractAllTo(target, true)
  fs.rmSync(archive, { force: true })

  onProgress?.(90, 'Verifying Java runtime…')
  const exe = findJavaIn(target)
  if (!exe) throw new Error('Java runtime was extracted but no java executable was found.')
  const info = await readJavaVersion(exe)
  if (!info) throw new Error('Downloaded Java runtime could not be started.')
  javaCache = null
  onProgress?.(100, 'Java ready')
  return { ...info, source: 'managed' }
}

function findJavaIn(root: string, depth = 4): string | null {
  if (!fs.existsSync(root)) return null
  const direct = path.join(root, 'bin', JAVA_EXE)
  if (fs.existsSync(direct)) return direct
  if (depth <= 0) return null
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const candidate = findJavaIn(path.join(root, entry.name), depth - 1)
    if (candidate) return candidate
  }
  return null
}

/**
 * Java major a Minecraft version needs. Very old version JSONs (for example
 * 1.6.4) do not include `javaVersion`, and launching them on Java 21 fails.
 */
export function javaMajorFor(mcVersion: string, requested?: number): number {
  if (requested) return requested
  const match = /^1\.(\d+)(?:\.(\d+))?/.exec(mcVersion)
  if (!match) {
    // Weekly snapshot ids start with the year (13w24a = 2013). Old snapshots
    // predate javaVersion metadata, but they still need the Java runtime from
    // their era: Java 8 until 2020, 16 for 2021, 17 for 2022-2023, then 21.
    // Never assume the newest Java just because the id is a snapshot.
    const snapshot = /^(\d{2})w\d{2}/i.exec(mcVersion)
    if (snapshot) {
      const year = 2000 + Number(snapshot[1])
      if (year >= 2024) return 21
      if (year >= 2022) return 17
      if (year >= 2021) return 16
      return 8
    }
    // Old alpha/beta ids (a1.2.6, b1.7.3, rd-...) predate Java metadata too.
    return 8
  }
  const minor = Number(match[1])
  const patch = Number(match[2] ?? 0)
  if (minor > 20 || (minor === 20 && patch >= 5)) return 21
  if (minor >= 18) return 17
  if (minor === 17) return 16
  return 8
}

export async function resolveJava(major: number, customPath?: string): Promise<JavaRuntime> {
  const runtimes = await listJava(customPath)
  const exact = runtimes.find((r) => r.major === major)
  if (exact) return exact
  // Old Minecraft/Forge versions require Java 8 (or 16/17) specifically. Using a
  // newer installed runtime here makes those versions fail at launch, so fetch
  // the exact major the version asks for when it is not installed.
  return downloadJava(major)
}
