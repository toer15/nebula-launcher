import { dialog, nativeImage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { CurrentSkin, SkinEntry, SkinModel, SkinPage } from '../../shared/types'
import { activeMinecraftToken, activeProfile, activeStoredAccount, setSkin, syncActiveProfile } from './accounts'
import { rootDir } from './paths'

const UA = 'NebulaLauncher/1.1.0'
const MINESKIN = 'https://api.mineskin.org/v2'
const TEXTURES = 'https://textures.minecraft.net/texture/'

const favouritesFile = () => path.join(rootDir(), 'skins.json')
const importsDir = () => path.join(rootDir(), 'skins', 'imports')

type FavouriteFile = { favourites: SkinEntry[] }

function readFavourites(): SkinEntry[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(favouritesFile(), 'utf8')) as FavouriteFile
    return Array.isArray(parsed.favourites) ? parsed.favourites : []
  } catch {
    return []
  }
}

function writeFavourites(favourites: SkinEntry[]) {
  fs.mkdirSync(rootDir(), { recursive: true })
  fs.writeFileSync(favouritesFile(), JSON.stringify({ favourites }, null, 2), 'utf8')
}

export function listFavourites(): SkinEntry[] {
  const favourites = readFavourites()
  return favourites.map((skin) => ({ ...skin, favourite: true }))
}

export function toggleFavourite(skin: SkinEntry): SkinEntry[] {
  const favourites = readFavourites()
  const exists = favourites.some((f) => f.id === skin.id)
  const next = exists ? favourites.filter((f) => f.id !== skin.id) : [{ ...skin, provider: 'favourite' as const }, ...favourites]
  writeFavourites(next)
  return next.map((entry) => ({ ...entry, favourite: true }))
}

/** PNG dimensions straight from the IHDR chunk. */
export function pngSize(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24) return null
  const signature = buffer.subarray(0, 8).toString('hex')
  if (signature !== '89504e470d0a1a0a') return null
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  return { width, height }
}

/**
 * Classic skins use the full 4px arm; slim skins leave the outer arm column
 * transparent, which we can see directly in the decoded texture.
 */
export function detectSkinModel(buffer: Buffer): SkinModel {
  const size = pngSize(buffer)
  if (!size || size.width !== 64 || size.height < 64) return 'classic'
  try {
    const image = nativeImage.createFromBuffer(buffer)
    const dims = image.getSize()
    if (dims.width !== 64 || dims.height < 64) return 'classic'
    const bitmap = image.toBitmap() // BGRA
    const alpha = bitmap[(20 * dims.width + 54) * 4 + 3]
    return alpha === 0 ? 'slim' : 'classic'
  } catch {
    return 'classic'
  }
}

function mapMineSkin(raw: any): SkinEntry {
  const model: SkinModel = raw.variant === 'slim' || raw.model === 'slim' ? 'slim' : 'classic'
  return {
    id: raw.uuid,
    name: raw.name?.trim() || `Skin ${String(raw.shortId ?? raw.uuid).slice(0, 6)}`,
    model,
    textureUrl: `${TEXTURES}${raw.texture}`,
    provider: 'mineskin',
    uploader: raw.name ? 'MineSkin community' : undefined,
    createdAt: raw.timestamp,
    sourceUrl: `${TEXTURES}${raw.texture}`,
  }
}

const modelCache = new Map<string, SkinModel>()

async function withDetectedModel(skin: SkinEntry): Promise<SkinEntry> {
  const cached = modelCache.get(skin.textureUrl)
  if (cached) return { ...skin, model: cached }
  try {
    const model = detectSkinModel(await skinBytes(skin))
    modelCache.set(skin.textureUrl, model)
    return { ...skin, model }
  } catch {
    return skin
  }
}

async function mapLimit<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let cursor = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const index = cursor++
        out[index] = await run(items[index])
      }
    }),
  )
  return out
}

/**
 * The gallery API ignores its variant filter, so the real model is detected
 * from each texture (the outer arm column is transparent on slim skins).
 */
export async function browseSkins(opts: { cursor?: string; size?: number; variant?: SkinModel } = {}): Promise<SkinPage> {
  const wanted = opts.variant
  const pageSize = wanted ? Math.min(60, (opts.size ?? 24) * 3) : opts.size ?? 24

  const url = new URL(`${MINESKIN}/skins`)
  url.searchParams.set('size', String(pageSize))
  if (opts.cursor) url.searchParams.set('after', opts.cursor)

  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`Skin gallery is unavailable right now (${res.status}).`)
  const data = (await res.json()) as any
  const raw: SkinEntry[] = (data.skins ?? []).map(mapMineSkin)

  const detected = await mapLimit(raw, 8, withDetectedModel)
  const items = wanted ? detected.filter((skin) => skin.model === wanted).slice(0, opts.size ?? 24) : detected

  return { items, nextCursor: data.pagination?.next?.after, provider: 'mineskin' }
}

/** Look a player up on Mojang's public APIs and return their current skin. */
export async function playerSkin(username: string): Promise<SkinEntry[]> {
  const clean = username.trim()
  if (!clean) throw new Error('Type a Minecraft username first.')

  const lookup = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(clean)}`, {
    headers: { 'User-Agent': UA },
  })
  if (lookup.status === 404) throw new Error(`No Minecraft account called “${clean}”.`)
  if (!lookup.ok) throw new Error(`Player lookup failed (${lookup.status}).`)
  const profile = (await lookup.json()) as { id: string; name: string }

  const session = await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${profile.id}`, {
    headers: { 'User-Agent': UA },
  })
  if (!session.ok) throw new Error(`Could not read ${profile.name}'s profile (${session.status}).`)
  const data = (await session.json()) as { properties?: { name: string; value: string }[] }
  const property = data.properties?.find((p) => p.name === 'textures')
  if (!property) throw new Error(`${profile.name} has no skin data.`)

  const decoded = JSON.parse(Buffer.from(property.value, 'base64').toString('utf8')) as {
    profileId?: string
    textures?: { SKIN?: { url?: string; metadata?: { model?: string } } }
  }
  const skin = decoded.textures?.SKIN
  if (!skin?.url) throw new Error(`${profile.name} has no skin applied.`)

  return [
    {
      id: decoded.profileId ?? profile.id,
      name: profile.name,
      model: skin.metadata?.model === 'slim' ? 'slim' : 'classic',
      textureUrl: skin.url,
      provider: 'player',
      uploader: profile.name,
      sourceUrl: skin.url,
    },
  ]
}

export async function currentSkin(): Promise<CurrentSkin | null> {
  const account = activeStoredAccount()
  if (!account || account.type === 'offline') return null
  try {
    const token = await activeMinecraftToken()
    const res = await fetch('https://api.minecraftservices.com/minecraft/profile', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    if (!res.ok) return null
    const data = (await res.json()) as {
      name: string
      skins?: { url: string; variant?: string; state?: string }[]
    }
    const skin = data.skins?.find((s) => s.state !== 'INACTIVE') ?? data.skins?.[0]
    if (!skin?.url) return null
    const model: SkinModel =
      skin.variant === 'SLIM' ? 'slim' : skin.variant === 'CLASSIC' ? 'classic' : account.skinModel ?? 'classic'
    return { url: skin.url, model, username: data.name }
  } catch {
    return null
  }
}

async function skinBytes(skin: SkinEntry): Promise<Buffer> {
  if (skin.textureUrl.startsWith('data:')) {
    const base64 = skin.textureUrl.split(',')[1] ?? ''
    return Buffer.from(base64, 'base64')
  }
  if (skin.textureUrl.startsWith('file:')) {
    return fs.readFileSync(new URL(skin.textureUrl))
  }
  const res = await fetch(skin.textureUrl, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`Could not download that skin (${res.status}).`)
  return Buffer.from(await res.arrayBuffer())
}

export async function equipSkin(skin: SkinEntry): Promise<{ ok: boolean; username: string; variant: SkinModel }> {
  const account = activeStoredAccount()
  if (!account) throw new Error('Add an account first — skins are applied to a Minecraft profile.')
  if (account.type !== 'microsoft') {
    throw new Error('Offline accounts cannot change skins. Add a Microsoft account in Accounts.')
  }

  const token = await activeMinecraftToken()
  const png = await skinBytes(skin)
  const size = pngSize(png)
  if (!size || size.width !== 64 || (size.height !== 64 && size.height !== 32)) {
    throw new Error('That file is not a valid Minecraft skin (expected a 64×64 PNG).')
  }

  const form = new FormData()
  form.append('variant', skin.model === 'slim' ? 'slim' : 'classic')
  form.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'skin.png')

  const res = await fetch('https://api.minecraftservices.com/minecraft/profile/skins', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })

  if (res.status === 401) throw new Error('Minecraft rejected the session. Sign in again from Accounts.')
  if (res.status === 400) throw new Error('Minecraft rejected that skin. Try a different PNG.')
  if (!res.ok) throw new Error(`Equipping the skin failed (${res.status}).`)

  await syncActiveProfile()
  const updated = activeStoredAccount()
  if (updated?.id) {
    try {
      setSkin(updated.id, skin.textureUrl, skin.model)
    } catch {
      /* best effort */
    }
  }
  // Warm the profile cache with the freshly equipped texture so the account
  // menu and sidebar avatars update immediately after an equip.
  try {
    await activeProfile(true)
  } catch {
    /* best effort */
  }
  return { ok: true, username: updated?.username ?? account.username, variant: skin.model }
}

export async function importSkin(): Promise<SkinEntry | null> {
  const result = await dialog.showOpenDialog({
    title: 'Import a Minecraft skin',
    buttonLabel: 'Import skin',
    filters: [{ name: 'Minecraft skin', extensions: ['png'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null

  const source = result.filePaths[0]
  const buffer = fs.readFileSync(source)
  const size = pngSize(buffer)
  if (!size || size.width !== 64 || (size.height !== 64 && size.height !== 32)) {
    throw new Error('Skins must be a 64×64 PNG (legacy 64×32 also works).')
  }

  fs.mkdirSync(importsDir(), { recursive: true })
  const id = `local_${Date.now()}`
  fs.writeFileSync(path.join(importsDir(), `${id}.png`), buffer)

  return {
    id,
    name: path.basename(source, path.extname(source)),
    model: detectSkinModel(buffer),
    textureUrl: `data:image/png;base64,${buffer.toString('base64')}`,
    provider: 'local',
    uploader: 'Imported',
    createdAt: Date.now(),
    sourceUrl: source,
  }
}

export async function downloadSkin(skin: SkinEntry): Promise<string> {
  const png = await skinBytes(skin)
  const safe = skin.name.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'nebula-skin'
  const result = await dialog.showSaveDialog({
    title: 'Save skin',
    defaultPath: `${safe}.png`,
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  })
  if (result.canceled || !result.filePath) return ''
  fs.writeFileSync(result.filePath, png)
  return result.filePath
}
