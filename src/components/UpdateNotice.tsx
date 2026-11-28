import { useEffect, useState } from 'react'
import { Download, Loader2, RefreshCw, Settings2 } from 'lucide-react'
import type { AppContext } from '../App'
import { formatBytes, useUpdateState } from '../lib/updates'

/**
 * Global, non-blocking update banner. The main process checks GitHub Releases
 * on launch and downloads automatically; this only surfaces progress and the
 * final restart action.
 */
export default function UpdateNotice({ ctx }: { ctx: AppContext }) {
  const state = useUpdateState()
  const [hidden, setHidden] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (state?.status === 'downloaded') setHidden(false)
  }, [state?.status, state?.availableVersion])

  if (!state) return null
  const visible =
    state.status === 'available' || state.status === 'downloading' || state.status === 'downloaded'
  if (!visible || hidden) return null

  const version = state.availableVersion ? `v${state.availableVersion}` : 'a new version'
  const percent = Math.max(0, Math.min(100, state.percent ?? 0))

  const install = async () => {
    setBusy(true)
    try {
      const ok = await window.nebula.updates.install()
      if (!ok) ctx.notify('The update is not ready to install yet', 'error')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not install the update', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="update-notice">
      <div className="update-notice-icon">
        {state.status === 'downloading' ? <Loader2 size={21} className="spin" /> : <Download size={21} />}
      </div>
      <div className="update-notice-copy">
        <div className="update-notice-title">
          <b>
            {state.status === 'downloaded'
              ? `Nebula ${version} is ready`
              : state.status === 'available'
                ? `Nebula ${version} is available`
                : `Nebula ${version} is downloading`}
          </b>
          <span className="badge update">GitHub release</span>
        </div>
        {state.status === 'downloading' && (
          <>
            <p>
              {percent}% · {formatBytes(state.transferred)} of {formatBytes(state.total)} — downloading in the
              background.
            </p>
            <div className="update-progress">
              <div className="progress">
                <i style={{ width: `${Math.max(2, percent)}%` }} />
              </div>
            </div>
          </>
        )}
        {state.status === 'downloaded' && (
          <p>Restart Nebula to install the update. Your instances, accounts and settings stay exactly as they are.</p>
        )}
        {state.status === 'available' && <p>Preparing the automatic download from GitHub…</p>}
      </div>
      <div className="update-notice-actions">
        {state.status === 'downloaded' ? (
          <>
            <button className="btn primary sm" onClick={install} disabled={busy}>
              {busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
              {busy ? 'Restarting…' : 'Restart & install'}
            </button>
            <button className="btn ghost sm" onClick={() => setHidden(true)} disabled={busy}>
              Later
            </button>
          </>
        ) : (
          <button
            className="btn ghost sm"
            onClick={() => ctx.navigate({ name: 'settings', section: 'updates' })}
          >
            <Settings2 size={13} /> Details
          </button>
        )}
      </div>
    </div>
  )
}
