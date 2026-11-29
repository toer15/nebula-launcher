import type { ModrinthProject, ModrinthSearchResult, ModrinthVersion } from '../../shared/types'
import { fetchJson } from './http'

const BASE = 'https://api.modrinth.com/v2'

export type SearchParams = {
  query?: string
  type?: 'mod' | 'modpack' | 'resourcepack' | 'shader' | 'datapack' | 'plugin'
  mcVersion?: string
  loader?: string
  category?: string
  sort?: 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated'
  limit?: number
  offset?: number
}

export async function search(params: SearchParams): Promise<ModrinthSearchResult> {
  const facets: string[][] = []
  if (params.type) facets.push([`project_type:${params.type}`])
  if (params.mcVersion) facets.push([`versions:${params.mcVersion}`])
  if (params.loader) facets.push([`categories:${params.loader}`])
  if (params.category) facets.push([`categories:${params.category}`])

  const url = new URL(`${BASE}/search`)
  url.searchParams.set('query', params.query ?? '')
  url.searchParams.set('limit', String(params.limit ?? 24))
  url.searchParams.set('offset', String(params.offset ?? 0))
  url.searchParams.set('index', params.sort ?? 'relevance')
  if (facets.length) url.searchParams.set('facets', JSON.stringify(facets))

  return (await fetchJson(url.toString())) as ModrinthSearchResult
}

export async function getProject(idOrSlug: string): Promise<ModrinthProject> {
  return (await fetchJson(`${BASE}/project/${encodeURIComponent(idOrSlug)}`)) as ModrinthProject
}

export async function getProjects(ids: string[]): Promise<ModrinthProject[]> {
  if (ids.length === 0) return []
  const url = `${BASE}/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`
  return (await fetchJson(url)) as ModrinthProject[]
}

export async function getVersions(
  idOrSlug: string,
  opts: { mcVersion?: string; loader?: string | string[] } = {},
): Promise<ModrinthVersion[]> {
  const url = new URL(`${BASE}/project/${encodeURIComponent(idOrSlug)}/version`)
  if (opts.mcVersion) url.searchParams.set('game_versions', JSON.stringify([opts.mcVersion]))
  const loaders = Array.isArray(opts.loader) ? opts.loader : opts.loader ? [opts.loader] : []
  if (loaders.length) url.searchParams.set('loaders', JSON.stringify(loaders))
  return (await fetchJson(url.toString())) as ModrinthVersion[]
}

export async function getVersion(versionId: string): Promise<ModrinthVersion> {
  return (await fetchJson(`${BASE}/version/${encodeURIComponent(versionId)}`)) as ModrinthVersion
}

export type TagInfo = {
  categories: { name: string; icon: string; project_type: string; header: string }[]
  loaders: { name: string; supported_project_types: string[] }[]
  game_versions: { version: string; version_type: string; major: boolean; release_date: string }[]
}

let tagCache: { at: number; data: TagInfo } | null = null

export async function getTags(): Promise<TagInfo> {
  if (tagCache && Date.now() - tagCache.at < 30 * 60 * 1000) return tagCache.data
  const [categories, loaders, game_versions] = await Promise.all([
    fetchJson(`${BASE}/tag/category`),
    fetchJson(`${BASE}/tag/loader`),
    fetchJson(`${BASE}/tag/game_version`),
  ])
  const data = { categories, loaders, game_versions } as TagInfo
  tagCache = { at: Date.now(), data }
  return data
}

export function pickPrimaryFile(version: ModrinthVersion) {
  return version.files.find((f) => f.primary) ?? version.files[0]
}

export function projectTypeToKind(type: string): 'mod' | 'resourcepack' | 'shader' | 'datapack' | 'world' {
  switch (type) {
    case 'resourcepack':
      return 'resourcepack'
    case 'shader':
      return 'shader'
    case 'datapack':
      return 'datapack'
    default:
      return 'mod'
  }
}
