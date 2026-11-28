import crypto from 'node:crypto'
import type { AuthProfile } from './launch'

export function offlineProfile(username: string): AuthProfile {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest('hex')
  const uuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20)}`
  return { username, uuid, accessToken: '0', userType: 'legacy' }
}

export type DeviceCode = {
  user_code: string
  device_code: string
  verification_uri: string
  expires_in: number
  interval: number
  message: string
}

// The official Minecraft launcher's public client ID keeps sign-in working
// without asking every user to register their own Azure application. It is
// public and widely used by community launchers, but Microsoft could revoke it.
export const DEFAULT_MICROSOFT_CLIENT_ID = '00000000402b5328'
const LIVE_DEVICE_CODE_URL = 'https://login.live.com/oauth20_connect.srf'
const LIVE_TOKEN_URL = 'https://login.live.com/oauth20_token.srf'
const LIVE_SCOPE = 'service::user.auth.xboxlive.com::MBI_SSL'
const V2_DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode'
const V2_TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
// openid/profile/email let us read the Microsoft account email from the id_token
// so the account menu can show it without a second consent screen.
const V2_SCOPE = 'XboxLive.signin offline_access openid profile email'
const UA = 'NebulaLauncher/1.3.0'

/** Legacy Live tokens use t=, while Azure AD v2 tokens use d=. */
export function isLegacyMicrosoftClient(clientId?: string): boolean {
  return clientId === DEFAULT_MICROSOFT_CLIENT_ID
}

function decodeJwtPayload(token?: string): Record<string, any> | null {
  if (!token) return null
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    return JSON.parse(json) as Record<string, any>
  } catch {
    return null
  }
}

/** Microsoft account email from an OIDC id_token, if one was returned. */
export function emailFromIdentityToken(idToken?: string): string | undefined {
  const claims = decodeJwtPayload(idToken)
  const candidate =
    typeof claims?.email === 'string'
      ? claims.email
      : typeof claims?.preferred_username === 'string'
        ? claims.preferred_username
        : undefined
  return candidate && candidate.includes('@') ? candidate : undefined
}

export function emailVerifiedFromIdentityToken(idToken?: string): boolean {
  const claims = decodeJwtPayload(idToken)
  if (!claims) return false
  return Boolean(claims.email || claims.preferred_username) && claims.email_verified !== false
}

export async function startDeviceFlow(clientId: string): Promise<DeviceCode> {
  const legacy = isLegacyMicrosoftClient(clientId)
  const body = new URLSearchParams({ client_id: clientId, scope: legacy ? LIVE_SCOPE : V2_SCOPE })
  if (legacy) body.set('response_type', 'device_code')
  const res = await fetch(legacy ? LIVE_DEVICE_CODE_URL : V2_DEVICE_CODE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: body.toString(),
  })
  if (!res.ok) throw new Error(`Java account sign-in could not start with Microsoft (${res.status}). Try again.`)
  return (await res.json()) as DeviceCode
}

type TokenResponse = {
  access_token?: string
  refresh_token?: string
  id_token?: string
  error?: string
  error_description?: string
}

async function pollToken(clientId: string, deviceCode: string): Promise<TokenResponse> {
  const res = await fetch(isLegacyMicrosoftClient(clientId) ? LIVE_TOKEN_URL : V2_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: deviceCode,
    }).toString(),
  })
  return (await res.json()) as TokenResponse
}

export async function refreshMicrosoftToken(
  clientId: string,
  refreshToken: string,
): Promise<{ access_token: string; refresh_token?: string; id_token?: string }> {
  const legacy = isLegacyMicrosoftClient(clientId)
  const res = await fetch(legacy ? LIVE_TOKEN_URL : V2_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      scope: legacy ? LIVE_SCOPE : V2_SCOPE,
    }).toString(),
  })
  if (!res.ok) throw new Error('Your Java account session expired. Log in again.')
  const data = (await res.json()) as TokenResponse
  if (!data.access_token) throw new Error('Java account sign-in returned no token. Log in again.')
  return { access_token: data.access_token, refresh_token: data.refresh_token, id_token: data.id_token }
}

async function xboxLive(msAccessToken: string, legacy = false) {
  const res = await fetch('https://user.auth.xboxlive.com/user/authenticate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-xbl-contract-version': '1', Accept: 'application/json' },
    body: JSON.stringify({
      Properties: {
        AuthMethod: 'RPS',
        SiteName: 'user.auth.xboxlive.com',
        RpsTicket: `${legacy ? 't' : 'd'}=${msAccessToken}`,
      },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT',
    }),
  })
  if (!res.ok) throw new Error(`Xbox Live authentication failed (${res.status}).`)
  const data = (await res.json()) as { Token: string; DisplayClaims: { xui: { uhs: string }[] } }
  return { token: data.Token, uhs: data.DisplayClaims.xui[0].uhs }
}

async function xsts(xblToken: string) {
  const res = await fetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-xbl-contract-version': '1', Accept: 'application/json' },
    body: JSON.stringify({
      Properties: { SandboxId: 'RETAIL', UserTokens: [xblToken] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    }),
  })
  if (!res.ok) {
    const body = await res.text()
    if (body.includes('2148916233')) throw new Error('This Java account has no Xbox profile. Create one at xbox.com first.')
    if (body.includes('2148916238')) throw new Error('This account is a child account and needs an adult in a Microsoft family.')
    throw new Error(`XSTS authorization failed (${res.status}).`)
  }
  const data = (await res.json()) as { Token: string; DisplayClaims: { xui: { uhs: string }[] } }
  return { token: data.Token, uhs: data.DisplayClaims.xui[0].uhs }
}

async function minecraftLogin(uhs: string, xstsToken: string) {
  const res = await fetch('https://api.minecraftservices.com/authentication/login_with_xbox', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ identityToken: `XBL3.0 x=${uhs};${xstsToken}` }),
  })
  if (!res.ok) throw new Error(`Minecraft services login failed (${res.status}).`)
  const data = (await res.json()) as { access_token: string }
  return data.access_token
}

async function minecraftProfile(accessToken: string) {
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile', {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  })
  if (res.status === 404) throw new Error('This account does not own Minecraft: Java Edition.')
  if (!res.ok) throw new Error(`Could not read Minecraft profile (${res.status}).`)
  const data = (await res.json()) as { id: string; name: string }
  return data
}

/** Turn a Microsoft access token into a Minecraft profile + services token. */
export async function exchangeMicrosoftToken(msAccessToken: string, legacy = false): Promise<AuthProfile> {
  const xbl = await xboxLive(msAccessToken, legacy)
  const x = await xsts(xbl.token)
  const mcToken = await minecraftLogin(x.uhs, x.token)
  const profile = await minecraftProfile(mcToken)
  return {
    username: profile.name,
    uuid: profile.id,
    accessToken: mcToken,
    userType: 'msa',
  }
}

export async function loginWithMicrosoft(
  clientId: string,
  deviceCode: DeviceCode,
  onStatus: (status: string) => void,
): Promise<{ profile: AuthProfile; refreshToken: string | null; email?: string }> {
  const deadline = Date.now() + deviceCode.expires_in * 1000
  let interval = Math.max(deviceCode.interval, 2) * 1000

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval))
    const token = await pollToken(clientId, deviceCode.device_code)
    if (token.error === 'authorization_pending') {
      onStatus('Waiting for you to approve the sign-in…')
      continue
    }
    if (token.error === 'slow_down') {
      interval += 2000
      continue
    }
    if (token.error === 'expired_token') throw new Error('The sign-in code expired. Please start again.')
    if (token.error === 'authorization_declined') throw new Error('Sign-in was declined.')
    if (token.error) throw new Error(token.error_description ?? token.error)
    if (!token.access_token) throw new Error('Java account sign-in did not return an access token.')

    onStatus('Authenticating with Xbox Live…')
    const profile = await exchangeMicrosoftToken(token.access_token, isLegacyMicrosoftClient(clientId))
    const email = emailFromIdentityToken(token.id_token)

    return {
      profile: email ? { ...profile, email } : profile,
      refreshToken: token.refresh_token ?? null,
      email,
    }
  }

  throw new Error('The sign-in code expired before it was approved.')
}
