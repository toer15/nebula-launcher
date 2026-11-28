import { useEffect, useState } from 'react'
import { Check, ExternalLink, Loader2, LogOut, Plus, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import type { AppContext } from '../App'
import type { DeviceCodePayload } from '../types'
import SkinHead from '../components/SkinHead'

export default function Accounts({ ctx, autoAdd = false }: { ctx: AppContext; autoAdd?: boolean }) {
  const [clientId, setClientId] = useState(ctx.settings.microsoftClientId)
  const [device, setDevice] = useState<DeviceCodePayload | null>(null)
  const [busy, setBusy] = useState(false)
  const [offlineName, setOfflineName] = useState('')
  const [adding, setAdding] = useState<'microsoft' | 'offline' | null>(null)

  useEffect(() => {
    setClientId(ctx.settings.microsoftClientId)
  }, [ctx.settings.microsoftClientId])

  useEffect(() => {
    if (autoAdd) setAdding('microsoft')
  }, [autoAdd])

  const saveClientId = async (value: string) => {
    setClientId(value)
    await window.nebula.settings.set({ microsoftClientId: value })
    await ctx.refreshSettings()
  }

  const startMicrosoft = async () => {
    if (!clientId.trim()) {
      ctx.notify('Add your Azure client ID first', 'error')
      return
    }
    setBusy(true)
    try {
      await saveClientId(clientId.trim())
      const code = await window.nebula.accounts.microsoftStart(clientId.trim())
      setDevice(code)
      window.nebula.shell.openExternal(code.verification_uri)
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Sign-in failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  const completeMicrosoft = async () => {
    if (!device) return
    setBusy(true)
    try {
      const account = await window.nebula.accounts.microsoftComplete(clientId.trim(), device)
      ctx.notify(`Signed in as ${account.username}`, 'success')
      setDevice(null)
      setAdding(null)
      await ctx.refreshAccounts()
      await ctx.refreshSettings()
      await ctx.refreshProfile(true)
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Sign-in failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  const addOffline = async () => {
    if (!offlineName.trim()) return
    setBusy(true)
    try {
      const account = await window.nebula.accounts.offline(offlineName.trim())
      ctx.notify(`Added offline profile ${account.username}`, 'success')
      setOfflineName('')
      setAdding(null)
      await ctx.refreshAccounts()
      await ctx.refreshSettings()
      await ctx.refreshProfile(true)
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not add that profile', 'error')
    } finally {
      setBusy(false)
    }
  }

  const useAccount = async (id: string) => {
    try {
      await window.nebula.accounts.setActive(id)
      await ctx.refreshAccounts()
      await ctx.refreshSettings()
      await ctx.refreshProfile(true)
      ctx.notify('Account switched', 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not switch account', 'error')
    }
  }

  const removeAccount = async (id: string, name: string) => {
    try {
      await window.nebula.accounts.remove(id)
      await ctx.refreshAccounts()
      await ctx.refreshSettings()
      await ctx.refreshProfile(true)
      ctx.notify(`Removed ${name}`, 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not remove account', 'error')
    }
  }

  const signOut = async () => {
    try {
      await window.nebula.accounts.signOut()
      await ctx.refreshAccounts()
      await ctx.refreshSettings()
      await ctx.refreshProfile(true)
      ctx.notify('Signed out', 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not sign out', 'error')
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Accounts</h1>
          <p>Sign in with a Java account for online play and skins, or use an offline username for single-player.</p>
        </div>
      </div>

      <div className="accounts-grid">
        <div className="stack">
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Profiles</h2>
            {ctx.accounts.length === 0 ? (
              <div className="empty" style={{ padding: 26 }}>
                <b>No accounts yet</b>
                <span>Log in with a Java account to play online and change your skin.</span>
              </div>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {ctx.accounts.map((account) => {
                  const active = ctx.activeAccount?.id === account.id
                  return (
                    <div key={account.id} className={`account-row${active ? ' active' : ''}`}>
                      <div className="account-avatar">
                        {account.skinUrl ? <SkinHead url={account.skinUrl} size={42} /> : <UserRound size={18} />}
                      </div>
                      <div className="account-info">
                        <div className="account-name">
                          <b>{account.username}</b>
                          {account.type === 'microsoft' ? (
                            <span className="badge microsoft">
                              <ShieldCheck size={11} /> Java account
                            </span>
                          ) : (
                            <span className="badge">Offline</span>
                          )}
                          {active && <span className="badge active">Current</span>}
                        </div>
                        <span className="mono">{account.uuid}</span>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        {!active && (
                          <button className="btn sm" onClick={() => useAccount(account.id)}>
                            Use
                          </button>
                        )}
                        <button
                          className="btn ghost sm icon-btn danger"
                          title="Remove account"
                          onClick={() => removeAccount(account.id, account.username)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {ctx.activeAccount && (
              <button className="btn ghost" style={{ marginTop: 14 }} onClick={signOut}>
                <LogOut size={14} /> Sign out of {ctx.activeAccount.username}
              </button>
            )}
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Add an account</h2>
            <div className="row" style={{ gap: 8, marginBottom: 14 }}>
              <button className={`btn${adding === 'microsoft' ? ' primary' : ''}`} onClick={() => setAdding('microsoft')}>
                <ShieldCheck size={14} /> Java account
              </button>
              <button className={`btn${adding === 'offline' ? ' primary' : ''}`} onClick={() => setAdding('offline')}>
                <Plus size={14} /> Offline username
              </button>
            </div>

            {adding === 'microsoft' && (
              <div className="account-add">
                <div className="field">
                  <label>Microsoft app client ID</label>
                  <input
                    className="input"
                    placeholder="00000000-0000-0000-0000-000000000000"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    onBlur={() => clientId !== ctx.settings.microsoftClientId && saveClientId(clientId)}
                  />
                  <div className="hint">
                    Java account sign-in uses Microsoft. Register a free app in the Azure portal (personal Microsoft
                    accounts, allow public client flows) and paste its client ID. It is only used for sign-in.
                  </div>
                </div>

                {device ? (
                  <div className="device-code">
                    <div>
                      <span>Go to</span>
                      <b>{device.verification_uri}</b>
                      <span>and enter</span>
                    </div>
                    <div className="code-row">
                      <div className="code">{device.user_code}</div>
                      <button className="btn primary" onClick={completeMicrosoft} disabled={busy}>
                        {busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
                        I've approved it
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="row" style={{ gap: 8 }}>
                    <button className="btn primary" onClick={startMicrosoft} disabled={busy}>
                      {busy ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />}
                      Log in with Java account
                    </button>
                    <button
                      className="btn ghost sm"
                      onClick={() => window.nebula.shell.openExternal('https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade')}
                    >
                      <ExternalLink size={12} /> Azure portal
                    </button>
                  </div>
                )}
              </div>
            )}

            {adding === 'offline' && (
              <div className="account-add">
                <div className="field">
                  <label>Username</label>
                  <div className="row" style={{ gap: 8 }}>
                    <input
                      className="input"
                      placeholder="Steve"
                      value={offlineName}
                      onChange={(e) => setOfflineName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && addOffline()}
                    />
                    <button className="btn primary" onClick={addOffline} disabled={busy || !offlineName.trim()}>
                      {busy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
                      Add
                    </button>
                  </div>
                  <div className="hint">Offline profiles can play single-player and LAN, but cannot join online servers or wear gallery skins.</div>
                </div>
              </div>
            )}

            {!adding && (
              <div className="hint">
                Java account sign-in requests the Xbox Live and Minecraft Services scopes, so skins and online play work
                without a separate login.
              </div>
            )}
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Active profile</h3>
            {ctx.activeAccount ? (
              <>
                <div className="active-profile">
                  <div className="account-avatar big">
                    {ctx.activeAccount.skinUrl ? (
                      <SkinHead url={ctx.activeAccount.skinUrl} size={64} />
                    ) : (
                      <UserRound size={26} />
                    )}
                  </div>
                  <div>
                    <b style={{ fontSize: 16 }}>{ctx.activeAccount.username}</b>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {ctx.activeAccount.type === 'microsoft'
                        ? (ctx.activeAccount.email ?? 'Java account')
                        : 'Offline profile'}
                    </div>
                  </div>
                </div>
                <div className="hint" style={{ marginTop: 12 }}>
                  Minecraft launches with this profile. Skins you equip in the Skins tab apply to it.
                </div>
                <button className="btn sm" style={{ marginTop: 12 }} onClick={() => ctx.navigate({ name: 'skins' })}>
                  Change skin
                </button>
              </>
            ) : (
              <div className="hint">No active profile. Add one to start playing.</div>
            )}
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>How it works</h3>
            <ul className="tiny-list">
              <li>Java account sign-in uses Microsoft’s device-code flow — no password ever touches the launcher.</li>
              <li>Refresh tokens are stored locally so you stay signed in between sessions.</li>
              <li>Skins are applied through the official Minecraft Services skin endpoint.</li>
              <li>Each account keeps its own skin, so switching profiles switches what the game shows.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
