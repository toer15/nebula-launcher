import fs from 'node:fs'
import path from 'node:path'
import type { Settings } from '../../shared/types'
import { settingsFile } from './paths'

const DEFAULTS: Settings = {
  username: 'Player',
  memoryMb: 4096,
  jvmArgs: '',
  javaPath: '',
  keepLauncherOpen: true,
  downloadConcurrency: 12,
  showSnapshots: false,
  gameWidth: 1280,
  gameHeight: 720,
  fullscreen: false,
  microsoftClientId: '',
  accent: 'violet',
  theme: 'nebula',
  reduceMotion: false,
  curseforgeApiKey: '',
  luantiPath: '',
  luantiPlayerName: 'Player',
}

let cache: Settings | null = null

export function getSettings(): Settings {
  if (cache) return cache
  try {
    const raw = fs.readFileSync(settingsFile(), 'utf8')
    cache = { ...DEFAULTS, ...JSON.parse(raw) }
  } catch {
    cache = { ...DEFAULTS }
  }
  return cache as Settings
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  cache = next
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
  fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2), 'utf8')
  return next
}

export function defaultSettings(): Settings {
  return { ...DEFAULTS }
}
