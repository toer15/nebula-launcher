import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Coffee, Download, Loader2, Settings2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { JavaRuntime } from '../types'

/**
 * Shown automatically whenever the required Java 21 runtime is not installed.
 * Minecraft cannot start without Java, so the launcher explains the
 * requirement and installs the official Temurin runtime in one click.
 */
export default function JavaNotice({ ctx }: { ctx: AppContext }) {
  const [runtimes, setRuntimes] = useState<JavaRuntime[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ percent: number; detail: string } | null>(null)

  const refresh = useCallback(async () => {
    try {
      setRuntimes(await window.nebula.java.list())
    } catch {
      setRuntimes([])
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    return window.nebula.java.onProgress((payload) => {
      setProgress({ percent: payload.percent, detail: payload.detail })
      if (payload.error) {
        setError(payload.error)
        return
      }
      // A download started from Settings or a version page also makes this
      // notice obsolete; rescan without waiting for the next full refresh.
      if (payload.percent >= 100) {
        void refresh()
        void ctx.refreshInfo()
      }
    })
  }, [refresh, ctx.refreshInfo])

  const known = useMemo(() => {
    if (runtimes === null && !ctx.info) return null
    const byPath = new Map<string, JavaRuntime>()
    for (const runtime of [...(ctx.info?.javaRuntimes ?? []), ...(runtimes ?? [])]) {
      byPath.set(runtime.path, runtime)
    }
    return [...byPath.values()]
  }, [runtimes, ctx.info?.javaRuntimes])
  const ready = (known ?? []).some((runtime) => runtime.major === 21)

  // Wait for the first real scan so installed-Java users never see a flash.
  if (known === null || ready || done) return null

  const install = async () => {
    setBusy(true)
    setError(null)
    setProgress({ percent: 1, detail: 'Starting Java 21 download…' })
    try {
      await window.nebula.java.download(21)
      await refresh()
      await ctx.refreshInfo()
      await ctx.refreshDownloads()
      setDone(true)
      ctx.notify('Java 21 installed — Minecraft is ready to launch', 'success')
    } catch (err: any) {
      setError(err?.message ?? 'Java could not be installed.')
      ctx.notify(err?.message ?? 'Java download failed', 'error')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  return (
    <div className="java-notice">
      <div className="java-notice-icon">
        <Coffee size={22} />
      </div>
      <div className="java-notice-copy">
        <div className="java-notice-title">
          <b>Java is required — Minecraft can’t launch without it</b>
          <span className="badge java">Java 21</span>
        </div>
        <p>
          Nebula installs the official Eclipse Temurin Java 21 runtime for you, inside the launcher. It takes one
          click, needs no browser and stays in Nebula’s data folder.
        </p>

        {progress && (
          <div className="java-progress">
            <div className="row" style={{ marginBottom: 6 }}>
              <span>{progress.detail || 'Installing Java…'}</span>
              <span style={{ marginLeft: 'auto' }}>{Math.round(progress.percent)}%</span>
            </div>
            <div className="progress">
              <i style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }} />
            </div>
          </div>
        )}

        {error && <div className="java-error">{error}</div>}

        <div className="java-notice-actions">
          <button className="btn primary" onClick={install} disabled={busy}>
            {busy ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
            {busy ? 'Installing Java 21…' : 'Download Java 21'}
          </button>
          <button
            className="btn ghost sm"
            onClick={() => ctx.navigate({ name: 'settings', section: 'java' })}
            disabled={busy}
          >
            <Settings2 size={13} /> Java settings
          </button>
          <span className="java-notice-hint">~50 MB · Installed by Nebula · No Java account needed</span>
        </div>
      </div>
      {known && known.length > 0 && (
        <div className="java-notice-detected">
          <span>Detected</span>
          <b>
            Java {known[0].major}
            <Check size={11} />
          </b>
          <small>Needs Java 21</small>
        </div>
      )}
    </div>
  )
}
