import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Account, AccountProfile, SkinModel } from '../../shared/types'
import {
  MICROSOFT_CLIENT_ID,
  emailFromIdentityToken,
  emailVerifiedFromIdentityToken,
  exchangeMicrosoftToken,
  refreshMicrosoftToken,
} from './auth'
import type { AuthProfile } from './launch'
import { rootDir } from './paths'
import { getSettings } from './store'

export type StoredAccount = Account & {
  refreshToken?: string
  clientId?: string
  accessToken?: string
  accessTokenAt?: number
  ownsMinecraft?: boolean
  skinDataUrl?: string
  skinDataAt?: number
  profileCheckedAt?: number
  /** accessTokenAt value for which the identity-token email backfill was attempted. */
  emailCheckedTokenAt?: number
}

type AccountFile = {
  activeId: string | null
  accounts: StoredAccount[]
}

type LiveMinecraftProfile = {
  id: string
  name: string
  skins?: { id?: string; state?: string; url: string; variant?: string }[]
  capes?: { id?: string; state?: string; url: string; alias?: string }[]
}

const TOKEN_TTL = 1000 * 60 * 60 * 12
const PROFILE_TTL = 1000 * 45
const UA = 'NebulaLauncher/1.4.0'

const file = () => path.join(rootDir(), 'accounts.json')

let cache: AccountFile | null = null
let profileCache: { key: string; at: number; profile: AccountProfile } | null = null

function load(): AccountFile {
  if (cache) return cache
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8'))
    cache = {
      activeId: typeof parsed.activeId === 'string' ? parsed.activeId : null,
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
    }
  } catch {
    cache = { activeId: null, accounts: [] }
  }
  return cache
}

function save(next: AccountFile) {
  cache = next
  try {
    fs.mkdirSync(rootDir(), { recursive: true })
    fs.writeFileSync(file(), JSON.stringify(next, null, 2), 'utf8')
  } catch {
    /* account persistence is best effort */
  }
}

function publicAccount(account: StoredAccount): Account {
  return {
    id: account.id,
    username: account.username,
    uuid: account.uuid,
    type: account.type,
    addedAt: account.addedAt,
    lastUsed: account.lastUsed,
    skinUrl: account.skinUrl,
    skinModel: account.skinModel,
    email: account.email,
    emailVerified: account.emailVerified,
  }
}

export function listAccounts(): Account[] {
  return load().accounts.map(publicAccount)
}

export function activeId(): string | null {
  return load().activeId
}

export function activeStoredAccount(): StoredAccount | null {
  const state = load()
  if (!state.activeId) return null
  return state.accounts.find((a) => a.id === state.activeId) ?? null
}

export function setActiveAccount(id: string): Account | null {
  const state = load()
  const account = state.accounts.find((a) => a.id === id)
  if (!account) return null
  account.lastUsed = Date.now()
  state.activeId = id
  save(state)
  profileCache = null
  return publicAccount(account)
}

export function removeAccount(id: string): boolean {
  const state = load()
  const next = state.accounts.filter((a) => a.id !== id)
  if (next.length === state.accounts.length) return false
  state.accounts = next
  if (state.activeId === id) state.activeId = next[0]?.id ?? null
  save(state)
  profileCache = null
  return true
}

export function upsertMicrosoft(
  profile: { username: string; uuid: string; email?: string },
  refreshToken: string | null,
  clientId: string,
): StoredAccount {
  const state = load()
  const existing = state.accounts.find((a) => a.uuid.toLowerCase() === profile.uuid.toLowerCase())
  const email = profile.email ?? existing?.email
  const account: StoredAccount = {
    id: profile.uuid,
    username: profile.username,
    uuid: profile.uuid,
    type: 'microsoft',
    addedAt: existing?.addedAt ?? Date.now(),
    lastUsed: Date.now(),
    skinUrl: existing?.skinUrl,
    skinModel: existing?.skinModel,
    email,
    emailVerified: Boolean(email) || existing?.emailVerified === true,
    refreshToken: refreshToken ?? existing?.refreshToken,
    clientId,
    accessToken: existing?.accessToken,
    accessTokenAt: existing?.accessTokenAt,
    ownsMinecraft: existing?.ownsMinecraft,
    skinDataUrl: existing?.skinDataUrl,
    skinDataAt: existing?.skinDataAt,
    profileCheckedAt: existing?.profileCheckedAt,
    emailCheckedTokenAt: existing?.emailCheckedTokenAt,
  }
  state.accounts = existing
    ? state.accounts.map((a) => (a.id === existing.id ? account : a))
    : [...state.accounts, account]
  state.activeId = account.id
  save(state)
  profileCache = null
  return account
}

export function upsertOffline(username: string): StoredAccount {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest('hex')
  const uuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20)}`
  const state = load()
  const existing = state.accounts.find((a) => a.id === uuid)
  const account: StoredAccount = {
    id: uuid,
    username,
    uuid,
    type: 'offline',
    addedAt: existing?.addedAt ?? Date.now(),
    lastUsed: Date.now(),
  }
  state.accounts = existing ? state.accounts.map((a) => (a.id === uuid ? account : a)) : [...state.accounts, account]
  state.activeId = uuid
  save(state)
  profileCache = null
  return account
}

export function setSkin(uuid: string, url: string, model: SkinModel) {
  const state = load()
  state.accounts = state.accounts.map((a) =>
    a.id === uuid ? { ...a, skinUrl: url, skinModel: model, skinDataUrl: undefined, skinDataAt: undefined } : a,
  )
  save(state)
  profileCache = null
}

/** Offline profile used when no account is selected. */
export function fallbackProfile(): AuthProfile {
  const username = getSettings().username || 'Player'
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest('hex')
  const uuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20)}`
  return { username, uuid, accessToken: '0', userType: 'legacy' }
}

const tokenRefreshes = new Map<string, Promise<string>>()

/** Remember that the email backfill ran for a given access token. */
function markEmailBackfillAttempted(accountId: string, tokenAt?: number) {
  const state = load()
  let changed = false
  state.accounts = state.accounts.map((a) => {
    if (a.id !== accountId || a.emailCheckedTokenAt === tokenAt) return a
    changed = true
    return { ...a, emailCheckedTokenAt: tokenAt }
  })
  if (changed) save(state)
}

async function freshMicrosoftToken(account: StoredAccount): Promise<string> {
  const now = Date.now()
  const cachedValid = Boolean(account.accessToken && account.accessTokenAt && now - account.accessTokenAt < TOKEN_TTL)

  // Backfill the email from the identity token at most once per access token.
  // Some Microsoft accounts have no email claim, and retrying on every profile
  // read would rotate the refresh token until the session eventually expired.
  const backfillPending = !account.email && account.emailCheckedTokenAt !== account.accessTokenAt

  if (cachedValid && !backfillPending) return account.accessToken as string

  if (account.clientId !== MICROSOFT_CLIENT_ID) {
    if (cachedValid) return account.accessToken as string
    throw new Error('Your Java account sign-in changed. Log in again from the Accounts tab.')
  }

  if (!account.refreshToken) {
    if (cachedValid) return account.accessToken as string
    throw new Error('Your Java account session expired. Log in again from the Accounts tab.')
  }

  // Concurrent profile reads share one refresh instead of each rotating the token.
  const inFlight = tokenRefreshes.get(account.id)
  if (inFlight) return inFlight

  const task = (async () => {
    let refreshed: { access_token: string; refresh_token?: string; id_token?: string }
    try {
      refreshed = await refreshMicrosoftToken(account.refreshToken as string)
    } catch {
      if (cachedValid) {
        // Record the attempt so a claim-less account is not retried until this
        // access token is replaced.
        markEmailBackfillAttempted(account.id, account.accessTokenAt)
        return account.accessToken as string
      }
      throw new Error('Your Java account session expired. Log in again from the Accounts tab.')
    }

    const profile = await exchangeMicrosoftToken(refreshed.access_token)
    const email = emailFromIdentityToken(refreshed.id_token) ?? account.email
    const emailVerified = emailVerifiedFromIdentityToken(refreshed.id_token) || account.emailVerified === true
    const accessTokenAt = Date.now()
    const state = load()
    state.accounts = state.accounts.map((a) =>
      a.id === account.id
        ? {
            ...a,
            accessToken: profile.accessToken,
            accessTokenAt,
            emailCheckedTokenAt: accessTokenAt,
            refreshToken: refreshed.refresh_token ?? a.refreshToken,
            clientId: MICROSOFT_CLIENT_ID,
            username: profile.username,
            uuid: profile.uuid,
            email,
            emailVerified: email ? emailVerified : a.emailVerified,
          }
        : a,
    )
    save(state)
    return profile.accessToken
  })()

  tokenRefreshes.set(account.id, task)
  try {
    return await task
  } finally {
    if (tokenRefreshes.get(account.id) === task) tokenRefreshes.delete(account.id)
  }
}

async function fetchLiveProfile(token: string): Promise<LiveMinecraftProfile> {
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': UA },
  })
  if (res.status === 401 || res.status === 403) {
    throw new Error('Minecraft rejected the session. Sign in again from the Accounts tab.')
  }
  if (res.status === 404) throw new Error('This account does not own Minecraft: Java Edition.')
  if (!res.ok) throw new Error(`Could not read the Minecraft profile (${res.status}).`)
  return (await res.json()) as LiveMinecraftProfile
}

async function downloadSkinBytes(url: string): Promise<string | undefined> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) return undefined
    const buffer = Buffer.from(await res.arrayBuffer())
    if (buffer.length === 0 || buffer.length > 3_000_000) return undefined
    return `data:image/png;base64,${buffer.toString('base64')}`
  } catch {
    return undefined
  }
}

/** A Minecraft access token for the active account (offline accounts get "0"). */
export async function activeMinecraftToken(): Promise<string> {
  const account = activeStoredAccount()
  if (!account) return '0'
  if (account.type === 'offline') return '0'
  return freshMicrosoftToken(account)
}

/** Profile handed to the game process. */
export async function activeAuthProfile(): Promise<AuthProfile> {
  const account = activeStoredAccount()
  if (!account) return fallbackProfile()
  if (account.type === 'offline') {
    return { username: account.username, uuid: account.uuid, accessToken: '0', userType: 'legacy' }
  }
  const token = await freshMicrosoftToken(account)
  return { username: account.username, uuid: account.uuid, accessToken: token, userType: 'msa', email: account.email }
}

/** Refresh the stored Minecraft profile (name, skin, cape) after a sign-in. */
export async function syncActiveProfile(): Promise<void> {
  const account = activeStoredAccount()
  if (!account || account.type === 'offline') return
  try {
    const token = await freshMicrosoftToken(account)
    const data = await fetchLiveProfile(token)
    const skin = data.skins?.find((entry) => entry.state !== 'INACTIVE') ?? data.skins?.[0]
    const state = load()
    state.accounts = state.accounts.map((a) =>
      a.id === account.id
        ? {
            ...a,
            username: data.name,
            uuid: data.id,
            skinUrl: skin?.url ?? a.skinUrl,
            skinModel:
              skin?.variant === 'SLIM' ? 'slim' : skin?.variant === 'CLASSIC' ? 'classic' : a.skinModel ?? 'classic',
            // Only drop the cached PNG when the texture actually changed.
            skinDataUrl: skin?.url && skin.url === a.skinUrl ? a.skinDataUrl : undefined,
            skinDataAt: skin?.url && skin.url === a.skinUrl ? a.skinDataAt : undefined,
            ownsMinecraft: true,
            profileCheckedAt: Date.now(),
          }
        : a,
    )
    save(state)
    profileCache = null
  } catch {
    /* profile sync is best effort */
  }
}

/**
 * Everything the account menu needs: identity, email, ownership, verification
 * and the equipped skin as a CORS-safe data URL. Falls back to the last stored
 * values (with an `error`) when Minecraft Services is unreachable.
 */
export async function activeProfile(force = false): Promise<AccountProfile> {
  const account = activeStoredAccount()
  if (!account) {
    return {
      id: '',
      username: getSettings().username || 'Player',
      uuid: '',
      type: 'offline',
      emailVerified: false,
      ownsMinecraft: false,
      verified: false,
      refreshedAt: Date.now(),
    }
  }

  const cacheKey = `${account.id}:${account.accessTokenAt ?? 0}`
  if (!force && profileCache && profileCache.key === cacheKey && Date.now() - profileCache.at < PROFILE_TTL) {
    return profileCache.profile
  }

  let latest: StoredAccount = account
  let ownsMinecraft = account.ownsMinecraft ?? false
  let error: string | undefined
  let capeUrl: string | undefined

  if (account.type === 'microsoft') {
    try {
      const token = await freshMicrosoftToken(account)
      const live = await fetchLiveProfile(token)
      const skin = live.skins?.find((entry) => entry.state !== 'INACTIVE') ?? live.skins?.[0]
      const cape = live.capes?.find((entry) => entry.state !== 'INACTIVE')
      capeUrl = cape?.url
      const model: SkinModel | undefined =
        skin?.variant === 'SLIM' ? 'slim' : skin?.variant === 'CLASSIC' ? 'classic' : account.skinModel

      let dataUrl = account.skinDataUrl
      let dataAt = account.skinDataAt
      if (skin?.url && (skin.url !== account.skinUrl || !dataUrl)) {
        const downloaded = await downloadSkinBytes(skin.url)
        if (downloaded) {
          dataUrl = downloaded
          dataAt = Date.now()
        }
      }
      if (!skin?.url) {
        dataUrl = undefined
        dataAt = undefined
      }

      const state = load()
      state.accounts = state.accounts.map((a) =>
        a.id === account.id
          ? {
              ...a,
              username: live.name,
              uuid: live.id,
              skinUrl: skin?.url ?? a.skinUrl,
              skinModel: model,
              skinDataUrl: dataUrl,
              skinDataAt: dataAt,
              ownsMinecraft: true,
              profileCheckedAt: Date.now(),
              emailVerified: a.email ? true : a.emailVerified,
            }
          : a,
      )
      save(state)
      latest = state.accounts.find((a) => a.id === account.id) ?? account
      ownsMinecraft = true
    } catch (err: any) {
      error = err?.message ?? 'Could not reach Minecraft Services.'
      latest = activeStoredAccount() ?? account
      ownsMinecraft = latest.ownsMinecraft ?? false
    }
  }

  const profile: AccountProfile = {
    id: latest.id,
    username: latest.username,
    uuid: latest.uuid,
    type: latest.type,
    email: latest.email,
    emailVerified: latest.type === 'microsoft' && latest.emailVerified === true,
    ownsMinecraft,
    skinUrl: latest.skinUrl,
    skinDataUrl: latest.skinDataUrl,
    skinModel: latest.skinModel,
    capeUrl,
    verified: latest.type === 'microsoft' && ownsMinecraft && !error,
    refreshedAt: Date.now(),
    error,
  }

  profileCache = { key: `${latest.id}:${latest.accessTokenAt ?? 0}`, at: Date.now(), profile }
  return profile
}

export function invalidateProfile() {
  profileCache = null
}
