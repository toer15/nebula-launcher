import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

export const rootDir = () => app.getPath('userData')
export const metaDir = () => path.join(rootDir(), 'meta')
export const versionsDir = () => path.join(metaDir(), 'versions')
export const librariesDir = () => path.join(metaDir(), 'libraries')
export const assetsDir = () => path.join(metaDir(), 'assets')
export const instancesDir = () => path.join(rootDir(), 'instances')
export const javaDir = () => path.join(rootDir(), 'java')
export const luantiDir = () => path.join(rootDir(), 'luanti')
export const settingsFile = () => path.join(rootDir(), 'settings.json')
export const indexFile = () => path.join(instancesDir(), 'index.json')

export function instanceDir(id: string) {
  return path.join(instancesDir(), id)
}

export function gameDir(id: string) {
  return path.join(instanceDir(id), 'game')
}

export function metaFile(id: string) {
  return path.join(instanceDir(id), 'meta.json')
}

export function ensureDirs() {
  for (const dir of [metaDir(), versionsDir(), librariesDir(), assetsDir(), instancesDir(), javaDir(), luantiDir()]) {
    fs.mkdirSync(dir, { recursive: true })
  }
}
