import type { VersionDetails } from '../../shared/types'
import { getManifest, resolveVersion } from './mojang'

const cache = new Map<string, { at: number; data: VersionDetails }>()
const TTL = 30 * 60 * 1000

export function formatBytes(n?: number): string {
  if (!n || n <= 0) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export async function getVersionDetails(id: string): Promise<VersionDetails> {
  const hit = cache.get(id)
  if (hit && Date.now() - hit.at < TTL) return hit.data

  const manifest = await getManifest()
  const entry = manifest.versions.find((v) => v.id === id)
  const json = await resolveVersion(id)

  const libraries = json.libraries?.length ?? 0
  const clientSize = json.downloads?.client?.size
  const serverSize = json.downloads?.server?.size
  const java = json.javaVersion
  const minimumLauncherVersion = (json as { minimumLauncherVersion?: number }).minimumLauncherVersion

  const facts: { label: string; value: string }[] = []
  if (java) facts.push({ label: 'Java runtime', value: `${java.component} ${java.majorVersion}` })
  facts.push({ label: 'Libraries', value: String(libraries) })
  if (clientSize) facts.push({ label: 'Client jar', value: formatBytes(clientSize) })
  if (json.assetIndex?.id) facts.push({ label: 'Asset index', value: json.assetIndex.id })
  if (json.assetIndex?.totalSize) facts.push({ label: 'Assets', value: formatBytes(json.assetIndex.totalSize) })
  if (json.mainClass) facts.push({ label: 'Main class', value: json.mainClass })
  if (minimumLauncherVersion) facts.push({ label: 'Launcher', value: `v${minimumLauncherVersion}` })

  const summaryParts = [java ? `Requires Java ${java.majorVersion}` : 'Java runtime from the manifest', `${libraries} libraries`]
  if (clientSize) summaryParts.push(`${formatBytes(clientSize)} client`)

  const data: VersionDetails = {
    id,
    type: entry?.type ?? json.type ?? 'release',
    releaseTime: entry?.releaseTime ?? json.releaseTime ?? '',
    javaVersion: java,
    mainClass: json.mainClass,
    assetIndex: json.assetIndex ? { id: json.assetIndex.id, totalSize: json.assetIndex.totalSize } : undefined,
    libraries,
    clientSize,
    serverSize,
    totalSize: (clientSize ?? 0) + (json.assetIndex?.totalSize ?? 0),
    minimumLauncherVersion,
    summary: summaryParts.join(' · '),
    facts,
  }

  cache.set(id, { at: Date.now(), data })
  return data
}
