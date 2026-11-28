import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react'
import type { AppContext } from '../App'
import MinecraftAvatar from './MinecraftAvatar'

function shortUuid(uuid: string) {
  if (!uuid) return '—'
  return `${uuid.slice(0, 8)}…${uuid.slice(-4)}`
}

function relative(at?: number) {
  if (!at) return 'just now'
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000))
  if (seconds < 45) return 'just now'
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`
  return `${Math.round(seconds / 3600)}h ago`
}

function MenuAction({
  icon: Icon,
  label,
  hint,
  onClick,
  disabled,
  danger,
  busy,
  expanded,
}: {
  icon: typeof Users
  label: string
  hint?: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
  busy?: boolean
  expanded?: boolean
}) {
  return (
    <button
      className={`account-action${danger ? ' danger' : ''}${expanded ? ' expanded' : ''}`}
      onClick={onClick}
      disabled={disabled}
      role="menuitem"
    >
      <span className="account-action-icon">
        {busy ? <Loader2 size={15} className="spin" /> : <Icon size={15} />}
      </span>
      <span className="account-action-copy">
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      {expanded && <ChevronDown size={13} className="chevron-up" />}
    </button>
  )
}

export default function AccountMenu({ ctx }: { ctx: AppContext }) {
  const [open, setOpen] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [confirmOut, setConfirmOut] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  const account = ctx.activeAccount
  const profile = ctx.accountProfile
  const name = profile?.username || account?.username || 'Player'
  const email = profile?.email ?? account?.email
  const isMicrosoft = (profile?.type ?? account?.type) === 'microsoft'
  const hasAccount = Boolean(account)
  const verified = Boolean(profile?.verified)
  const avatarData = profile?.skinDataUrl
  const avatarUrl = profile?.skinUrl ?? account?.skinUrl

  const close = () => {
    setOpen(false)
    setSwitching(false)
    setConfirmOut(false)
  }

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = () => {
    if (open) {
      close()
      return
    }
    setOpen(true)
    setCopied(false)
    void ctx.refreshProfile(false)
  }

  const copyUuid = async () => {
    if (!profile?.uuid) return
    try {
      await navigator.clipboard.writeText(profile.uuid)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      ctx.notify('Could not copy the UUID', 'error')
    }
  }

  const refreshProfile = async () => {
    setBusy('refresh')
    const next = await ctx.refreshProfile(true)
    await ctx.refreshAccounts()
    setBusy(null)
    if (next?.error) ctx.notify(next.error, 'error')
    else ctx.notify('Minecraft profile refreshed — skin and username are up to date', 'success')
  }

  const switchAccount = async (id: string) => {
    if (id === account?.id) {
      setSwitching(false)
      return
    }
    setBusy(`switch:${id}`)
    try {
      const next = await window.nebula.accounts.setActive(id)
      await ctx.refreshAccounts()
      await ctx.refreshSettings()
      await ctx.refreshProfile(true)
      ctx.notify(`Switched to ${next?.username ?? 'account'}`, 'success')
      setSwitching(false)
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not switch account', 'error')
    } finally {
      setBusy(null)
    }
  }

  const signOut = async () => {
    setBusy('logout')
    try {
      await window.nebula.accounts.signOut()
      await ctx.refreshAccounts()
      await ctx.refreshSettings()
      await ctx.refreshProfile(true)
      ctx.notify('Signed out', 'success')
      close()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not sign out', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="account-menu" ref={root}>
      <button
        className={`account-trigger${open ? ' open' : ''}`}
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${name}`}
        title={`${name} — Minecraft account`}
      >
        <span className="account-trigger-avatar">
          <MinecraftAvatar dataUrl={avatarData} url={avatarUrl} size={32} rounded={10} />
          {hasAccount && <span className={`presence${verified ? ' online' : ''}`} />}
        </span>
        <span className="account-trigger-copy">
          <b>{name}</b>
          <small>{isMicrosoft ? (email ?? 'Microsoft account') : hasAccount ? 'Offline profile' : 'Not signed in'}</small>
        </span>
        <ChevronDown size={14} className={`account-trigger-chev${open ? ' open' : ''}`} />
      </button>

      {open && (
        <div className="account-pop" role="menu">
          <div className="account-pop-head">
            <div className="account-pop-avatar">
              <MinecraftAvatar dataUrl={avatarData} url={avatarUrl} size={58} rounded={16} />
              {hasAccount && <span className={`presence large${verified ? ' online' : ''}`} />}
            </div>
            <div className="account-pop-id">
              <b>{name}</b>
              <span className="account-pop-email">{isMicrosoft ? (email ?? 'Microsoft account') : hasAccount ? 'Offline profile' : 'Sign in to play online'}</span>
              <div className="account-badges">
                {isMicrosoft ? (
                  <span className="badge microsoft">
                    <ShieldCheck size={10} /> Microsoft
                  </span>
                ) : hasAccount ? (
                  <span className="badge">Offline</span>
                ) : null}
                {hasAccount && isMicrosoft ? (
                  verified ? (
                    <span className="badge verified">
                      <Check size={10} /> Verified
                    </span>
                  ) : (
                    <span className="badge warn">
                      <ShieldAlert size={10} /> Unverified
                    </span>
                  )
                ) : null}
              </div>
            </div>
          </div>

          {profile?.error && (
            <div className="account-error">
              <ShieldAlert size={14} />
              <span>{profile.error}</span>
              <button
                className="link"
                onClick={() => {
                  close()
                  ctx.navigate({ name: 'accounts', add: true })
                }}
              >
                Sign in again
              </button>
            </div>
          )}

          {hasAccount && (
            <div className="account-facts">
              <div>
                <span>
                  <Mail size={12} /> Microsoft email
                </span>
                <b>{email ?? (isMicrosoft ? 'Not available yet' : '—')}</b>
              </div>
              <div>
                <span>Minecraft UUID</span>
                <span className="account-uuid">
                  <code title={profile?.uuid ?? account?.uuid}>{shortUuid(profile?.uuid ?? account?.uuid ?? '')}</code>
                  <button className="icon-btn" title="Copy UUID" onClick={copyUuid}>
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                </span>
              </div>
              <div>
                <span>Verification</span>
                <b className={verified ? 'ok' : 'warn'}>
                  {verified
                    ? 'Verified · owns Minecraft'
                    : isMicrosoft
                      ? 'Not confirmed — refresh profile'
                      : 'Offline profile'}
                </b>
              </div>
              <div>
                <span>Skin model</span>
                <b>{profile?.skinModel === 'slim' ? 'Slim (Alex)' : profile?.skinModel === 'classic' ? 'Classic (Steve)' : '—'}</b>
              </div>
            </div>
          )}

          {!hasAccount && (
            <div className="account-signed-out">
              <ShieldCheck size={18} />
              <div>
                <b>No Minecraft account selected</b>
                <span>Sign in with Microsoft to play online, wear skins and launch with your real profile.</span>
              </div>
              <button
                className="btn primary sm"
                onClick={() => {
                  close()
                  ctx.navigate({ name: 'accounts', add: true })
                }}
              >
                Sign in
              </button>
            </div>
          )}

          <div className="account-actions">
            <MenuAction
              icon={Users}
              label="Manage Accounts"
              hint={`${ctx.accounts.length} connected profile${ctx.accounts.length === 1 ? '' : 's'}`}
              onClick={() => {
                close()
                ctx.navigate({ name: 'accounts' })
              }}
            />
            <MenuAction
              icon={Plus}
              label="Add Another Account"
              hint="Sign in to another Microsoft account"
              onClick={() => {
                close()
                ctx.navigate({ name: 'accounts', add: true })
              }}
            />
            <MenuAction
              icon={ArrowLeftRight}
              label="Switch Account"
              hint={ctx.accounts.length < 2 ? 'Add another account to switch' : `${ctx.accounts.length} accounts ready`}
              disabled={ctx.accounts.length < 2}
              expanded={switching}
              onClick={() => setSwitching((value) => !value)}
            />

            {switching && (
              <div className="account-switch">
                {ctx.accounts.map((entry) => {
                  const active = entry.id === account?.id
                  return (
                    <button
                      key={entry.id}
                      className={`account-switch-row${active ? ' active' : ''}`}
                      onClick={() => switchAccount(entry.id)}
                      disabled={busy !== null}
                    >
                      <MinecraftAvatar
                        dataUrl={entry.id === profile?.id ? profile?.skinDataUrl : undefined}
                        url={entry.skinUrl}
                        size={30}
                        rounded={9}
                      />
                      <span className="account-switch-meta">
                        <b>{entry.username}</b>
                        <small>{entry.type === 'microsoft' ? (entry.email ?? 'Microsoft account') : 'Offline profile'}</small>
                      </span>
                      {active ? (
                        <span className="account-current">
                          <Check size={11} /> Current
                        </span>
                      ) : busy === `switch:${entry.id}` ? (
                        <Loader2 size={14} className="spin" />
                      ) : null}
                    </button>
                  )
                })}
              </div>
            )}

            <MenuAction
              icon={RefreshCw}
              label="Refresh Minecraft Profile"
              hint="Re-read username, skin and ownership"
              onClick={refreshProfile}
              busy={busy === 'refresh'}
              disabled={!hasAccount || busy !== null}
            />
            <MenuAction
              icon={Settings2}
              label="Account Settings"
              hint="Sign-in, Java and launcher preferences"
              onClick={() => {
                close()
                ctx.navigate({ name: 'settings', section: 'accounts' })
              }}
            />
            <MenuAction
              icon={LogOut}
              label="Log Out"
              hint={hasAccount ? `Sign out of ${name}` : 'No active account'}
              danger
              disabled={!hasAccount || busy !== null}
              onClick={() => setConfirmOut(true)}
            />
          </div>

          {confirmOut && (
            <div className="account-confirm">
              <b>Sign out of {name}?</b>
              <span>
                This removes the Microsoft session from Nebula. Your instances, worlds and settings are kept — you can
                sign back in at any time.
              </span>
              <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn ghost sm" onClick={() => setConfirmOut(false)} disabled={busy === 'logout'}>
                  Cancel
                </button>
                <button className="btn danger sm" onClick={signOut} disabled={busy === 'logout'}>
                  {busy === 'logout' ? <Loader2 size={13} className="spin" /> : <LogOut size={13} />}
                  Sign out
                </button>
              </div>
            </div>
          )}

          <div className="account-pop-foot">
            <span>
              {isMicrosoft ? 'Signed in with Microsoft' : 'Nebula Launcher'} · profile refreshed{' '}
              {relative(profile?.refreshedAt)}
            </span>
            {verified && (
              <span className="account-pop-foot-badge">
                <ShieldCheck size={11} /> Secure session
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
