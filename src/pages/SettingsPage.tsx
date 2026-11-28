import { useEffect, useState } from 'react'
import {
  Check,
  Coffee,
  Download,
  ExternalLink,
  Loader2,
  Monitor,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react'
import type { AppContext } from '../App'
import { formatBytes, updateStatusLabel, useUpdateState } from '../lib/updates'
import type { JavaRuntime, UpdateState } from '../types'

const SECTIONS = [
  { key: 'appearance', label: 'Appearance', icon: Palette },
  { key: 'minecraft', label: 'Minecraft', icon: Monitor },
  { key: 'java', label: 'Java', icon: Coffee },
  { key: 'downloads', label: 'Downloads', icon: Download },
  { key: 'updates', label: 'Updates', icon: RefreshCw },
  { key: 'launcher', label: 'Launcher', icon: Sparkles },
  { key: 'accounts', label: 'Accounts', icon: Users },
]

const THEMES = [
  { key: 'nebula', label: 'Nebula', hint: 'Violet night' },
  { key: 'midnight', label: 'Midnight', hint: 'Deep blue' },
  { key: 'aurora', label: 'Aurora', hint: 'Teal glow' },
] as const

const ACCENTS = [
  { key: 'violet', label: 'Violet', color: '#8b5cf6' },
  { key: 'magenta', label: 'Magenta', color: '#e052c8' },
  { key: 'cyan', label: 'Cyan', color: '#22d3ee' },
] as const

export default function SettingsPage({ ctx, initialSection }: { ctx: AppContext; initialSection?: string }) {
  const [section, setSection] = useState(initialSection ?? 'appearance')
  const [draft, setDraft] = useState(ctx.settings)
  const [java, setJava] = useState<JavaRuntime[]>([])
  const [javaProgress, setJavaProgress] = useState<{ percent: number; detail: string } | null>(null)
  const [javaError, setJavaError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const update = useUpdateState()
  const [checkingUpdate, setCheckingUpdate] = useState(false)

  useEffect(() => {
    setDraft(ctx.settings)
  }, [ctx.settings])

  useEffect(() => {
    if (initialSection) setSection(initialSection)
  }, [initialSection])

  useEffect(() => {
    window.nebula.java.list().then(setJava).catch(() => setJava([]))
  }, [])

  useEffect(() => {
    return window.nebula.java.onProgress((payload) => {
      if (payload?.error) {
        setJavaError(payload.error)
        setJavaProgress(null)
        return
      }
      const percent = Number(payload?.percent) || 0
      if (percent >= 100) {
        setJavaError(null)
        setJavaProgress(null)
        window.nebula.java.list().then(setJava).catch(() => {})
        return
      }
      setJavaProgress({
        percent,
        detail: payload?.detail || 'Installing Java…',
      })
    })
  }, [])

  const save = async (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    const saved = await window.nebula.settings.set(next)
    await ctx.refreshSettings()
    return saved
  }

  const downloadJava = async () => {
    setBusy(true)
    setJavaError(null)
    setJavaProgress({ percent: 1, detail: 'Starting Java 21 download…' })
    try {
      await window.nebula.java.download(21)
      const runtimes = await window.nebula.java.list()
      setJava(runtimes)
      await ctx.refreshInfo()
      await ctx.refreshDownloads()
      if (!runtimes.some((runtime) => runtime.major === 21)) {
        setJavaError('Java downloaded, but the runtime scan did not find it. Try Re-scan.')
        ctx.notify('Java downloaded but could not be detected', 'error')
        return
      }
      ctx.notify('Java 21 installed', 'success')
    } catch (err: any) {
      const message = err?.message ?? 'Java download failed'
      setJavaError(message)
      ctx.notify(message, 'error')
    } finally {
      setBusy(false)
      setJavaProgress(null)
    }
  }

  const rescanJava = async () => {
    setJavaError(null)
    const runtimes = await window.nebula.java.list()
    setJava(runtimes)
    await ctx.refreshInfo()
  }

  const checkForUpdates = async () => {
    setCheckingUpdate(true)
    try {
      const next = await window.nebula.updates.check()
      if (next.status === 'not-available') ctx.notify('Nebula is up to date', 'success')
      if (next.status === 'error') ctx.notify(next.error ?? 'Could not check for updates', 'error')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not check for updates', 'error')
    } finally {
      setCheckingUpdate(false)
    }
  }

  const installUpdate = async () => {
    try {
      const ok = await window.nebula.updates.install()
      if (!ok) ctx.notify('The update is not ready to install yet', 'error')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not install the update', 'error')
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Appearance, Minecraft, Java, downloads and launcher behaviour.</p>
        </div>
      </div>

      <div className="settings-grid">
        <div className="settings-nav">
          {SECTIONS.map((s) => {
            const Icon = s.icon
            return (
              <button key={s.key} className={section === s.key ? 'active' : ''} onClick={() => setSection(s.key)}>
                <Icon size={14} /> {s.label}
              </button>
            )
          })}
        </div>

        <div className="settings-panel">
          {section === 'appearance' && (
            <div className="card">
              <h2>Appearance</h2>
              <p className="sub">Pick a palette. Changes apply immediately across the whole launcher.</p>

              <div className="field">
                <label>Theme</label>
                <div className="theme-grid">
                  {THEMES.map((theme) => (
                    <button
                      key={theme.key}
                      className={`theme-card${draft.theme === theme.key ? ' active' : ''}`}
                      onClick={() => save({ theme: theme.key })}
                    >
                      <span className={`theme-swatch ${theme.key}`} />
                      <b>{theme.label}</b>
                      <span>{theme.hint}</span>
                      {draft.theme === theme.key && <Check size={13} className="theme-check" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field" style={{ marginTop: 18 }}>
                <label>Accent</label>
                <div className="row" style={{ gap: 8 }}>
                  {ACCENTS.map((accent) => (
                    <button
                      key={accent.key}
                      className={`accent-dot${draft.accent === accent.key ? ' active' : ''}`}
                      style={{ ['--dot' as string]: accent.color }}
                      onClick={() => save({ accent: accent.key })}
                      title={accent.label}
                    >
                      <span />
                      {accent.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row" style={{ marginTop: 18 }}>
                <div className="info">
                  <b>Reduce motion</b>
                  <span>Turn off hover lifts, page fades and the spinning preview.</span>
                </div>
                <div className="control">
                  <button
                    className={`toggle${draft.reduceMotion ? ' on' : ''}`}
                    onClick={() => save({ reduceMotion: !draft.reduceMotion })}
                  />
                </div>
              </div>
            </div>
          )}

          {section === 'minecraft' && (
            <div className="card">
              <h2>Minecraft</h2>
              <div className="field">
                <label>Resolution</label>
                <div className="row">
                  <input
                    className="input"
                    type="number"
                    value={draft.gameWidth}
                    onChange={(e) => save({ gameWidth: Number(e.target.value) })}
                  />
                  <span className="muted">×</span>
                  <input
                    className="input"
                    type="number"
                    value={draft.gameHeight}
                    onChange={(e) => save({ gameHeight: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div className="setting-row">
                <div className="info">
                  <b>Start fullscreen</b>
                  <span>Launch the game without a window border.</span>
                </div>
                <div className="control">
                  <button className={`toggle${draft.fullscreen ? ' on' : ''}`} onClick={() => save({ fullscreen: !draft.fullscreen })} />
                </div>
              </div>

              <div className="field" style={{ marginTop: 18 }}>
                <label>Default memory (MB)</label>
                <input
                  className="input"
                  type="number"
                  min={1024}
                  step={512}
                  value={draft.memoryMb}
                  onChange={(e) => save({ memoryMb: Number(e.target.value) })}
                />
                <div className="hint">Applied to new versions. Existing versions keep their own value.</div>
              </div>

              <div className="field" style={{ marginTop: 18 }}>
                <label>Extra JVM arguments</label>
                <input
                  className="input mono"
                  placeholder="-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions"
                  value={draft.jvmArgs}
                  onChange={(e) => save({ jvmArgs: e.target.value })}
                />
                <div className="hint">Passed to every launch after the memory flags.</div>
              </div>
            </div>
          )}

          {section === 'java' && (
            <div className="card">
              <h2>Java runtime</h2>
              <p className="sub">Minecraft needs a matching Java version. The launcher downloads one automatically.</p>
              {javaProgress && (
                <div className="java-progress">
                  <div className="row" style={{ marginBottom: 6 }}>
                    <span>{javaProgress.detail}</span>
                    <span style={{ marginLeft: 'auto' }}>{Math.round(javaProgress.percent)}%</span>
                  </div>
                  <div className="progress">
                    <i style={{ width: `${Math.max(2, Math.min(100, javaProgress.percent))}%` }} />
                  </div>
                </div>
              )}
              {javaError && <div className="java-error">{javaError}</div>}
              <div className="list">
                {java.length === 0 ? (
                  <div className="empty" style={{ padding: 24 }}>
                    <b>No Java found</b>
                    <span>Download a managed runtime to start playing.</span>
                  </div>
                ) : (
                  java.map((runtime) => (
                    <div key={runtime.path} className="list-row">
                      <div className="icon-fallback">
                        <Coffee size={18} />
                      </div>
                      <div className="info">
                        <b>Java {runtime.version}</b>
                        <span className="mono">{runtime.path}</span>
                      </div>
                      <span className={`badge${runtime.source === 'managed' ? ' installed' : ''}`}>
                        {runtime.source === 'managed' ? 'Downloaded' : runtime.source}
                      </span>
                    </div>
                  ))
                )}
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                {!java.some((runtime) => runtime.major === 21) && (
                  <button className="btn primary" onClick={downloadJava} disabled={busy}>
                    {busy ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                    {busy ? 'Downloading Java 21…' : 'Download Java 21'}
                  </button>
                )}
                <button className="btn ghost" onClick={rescanJava} disabled={busy}>
                  Re-scan
                </button>
              </div>
              {java.some((runtime) => runtime.major === 21) && (
                <div className="hint" style={{ marginTop: 10 }}>
                  Java 21 is installed and ready to use.
                </div>
              )}
            </div>
          )}

          {section === 'downloads' && (
            <div className="card">
              <h2>Downloads</h2>
              <div className="field">
                <label>Parallel downloads</label>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={32}
                  value={draft.downloadConcurrency}
                  onChange={(e) => save({ downloadConcurrency: Number(e.target.value) })}
                />
                <div className="hint">Higher is faster on good connections. 8–16 is a sensible range.</div>
              </div>

              <div className="divider" />

              <h3>CurseForge</h3>
              <div className="hint">
                CurseForge browsing works without an account or API key through a public catalog mirror. Installs
                download into the selected version.
              </div>
            </div>
          )}

          {section === 'updates' && (
            <div className="card">
              <h2>Launcher updates</h2>
              <p className="sub">
                Nebula checks GitHub Releases when it starts, downloads new versions automatically and installs them
                when you restart. No browser or website needed.
              </p>

              <div className="update-meta">
                <div>
                  <span>Current version</span>
                  <b>v{ctx.info?.appVersion ?? '1.3.0'}</b>
                </div>
                <div>
                  <span>Latest version</span>
                  <b>
                    {update?.availableVersion
                      ? `v${update.availableVersion}`
                      : update?.status === 'not-available'
                        ? 'Up to date'
                        : '—'}
                  </b>
                </div>
                <div>
                  <span>Status</span>
                  <b className={update?.status === 'error' ? 'update-status-error' : undefined}>
                    {updateStatusLabel(update)}
                  </b>
                </div>
              </div>

              {(update?.status === 'downloading' || update?.status === 'downloaded') && (
                <div className="update-download">
                  <div className="row" style={{ marginBottom: 6 }}>
                    <span>
                      {update.status === 'downloaded'
                        ? 'Download complete'
                        : `${Math.round(update.percent ?? 0)}% · ${formatBytes(update.transferred)} of ${formatBytes(update.total)}`}
                    </span>
                    <span style={{ marginLeft: 'auto' }}>{Math.round(update.percent ?? 0)}%</span>
                  </div>
                  <div className="progress">
                    <i style={{ width: `${Math.max(2, Math.min(100, update.percent ?? 0))}%` }} />
                  </div>
                </div>
              )}

              {update?.status === 'downloaded' && (
                <div className="row" style={{ gap: 8, marginTop: 14 }}>
                  <button className="btn primary" onClick={installUpdate}>
                    <RefreshCw size={14} /> Restart & install v{update.availableVersion}
                  </button>
                </div>
              )}

              <div className="row" style={{ gap: 8, marginTop: 16 }}>
                <button
                  className="btn primary"
                  onClick={checkForUpdates}
                  disabled={checkingUpdate || update?.status === 'checking' || update?.status === 'downloading'}
                >
                  {checkingUpdate || update?.status === 'checking' ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <RefreshCw size={14} />
                  )}
                  {checkingUpdate || update?.status === 'checking' ? 'Checking…' : 'Check for updates'}
                </button>
                {(update?.status === 'available' ||
                  (update?.status === 'error' && Boolean(update.availableVersion))) && (
                  <button className="btn ghost" onClick={() => window.nebula.updates.download()}>
                    <Download size={14} /> Download now
                  </button>
                )}
                <button
                  className="btn ghost"
                  onClick={() =>
                    window.nebula.shell.openExternal('https://github.com/toer15/nebula-launcher/releases/latest')
                  }
                >
                  <ExternalLink size={14} /> GitHub Releases
                </button>
              </div>

              {update?.error &&
                (update.status === 'error' || update.status === 'disabled' || update.status === 'unsupported') && (
                  <div className="hint" style={{ marginTop: 12 }}>
                    {update.error}
                  </div>
                )}

              {update?.releaseNotes && (
                <div className="update-notes-wrap">
                  <b>What's new{update.availableVersion ? ` in v${update.availableVersion}` : ''}</b>
                  <pre className="update-notes">{update.releaseNotes}</pre>
                </div>
              )}

              <div className="about-box" style={{ marginTop: 18 }}>
                <b>Automatic updates</b>
                <span>Checks GitHub on launch and every 4 hours.</span>
                <span>Downloads run in the background; install on your next restart.</span>
              </div>
            </div>
          )}

          {section === 'launcher' && (
            <div className="card">
              <h2>Launcher</h2>
              <div className="setting-row">
                <div className="info">
                  <b>Keep launcher open</b>
                  <span>Leave the launcher running while Minecraft plays.</span>
                </div>
                <div className="control">
                  <button className={`toggle${draft.keepLauncherOpen ? ' on' : ''}`} onClick={() => save({ keepLauncherOpen: !draft.keepLauncherOpen })} />
                </div>
              </div>
              <div className="setting-row">
                <div className="info">
                  <b>Show snapshots</b>
                  <span>Include experimental snapshot versions in the version list.</span>
                </div>
                <div className="control">
                  <button className={`toggle${draft.showSnapshots ? ' on' : ''}`} onClick={() => save({ showSnapshots: !draft.showSnapshots })} />
                </div>
              </div>
              <div className="about-box">
                <b>Nebula Launcher</b>
                <span>v{ctx.info?.appVersion ?? '1.3.0'} · Electron</span>
                <span className="mono">{ctx.info?.userData}</span>
              </div>
            </div>
          )}

          {section === 'accounts' && (
            <div className="card">
              <h2>Accounts</h2>
              <p className="sub">Java account sign-in, offline profiles and the active profile live on their own page.</p>
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                <button className="btn primary" onClick={() => ctx.navigate({ name: 'accounts' })}>
                  <Users size={14} /> Manage accounts
                </button>
                <button className="btn ghost" onClick={() => ctx.navigate({ name: 'skins' })}>
                  <ShieldCheck size={14} /> Change skin
                </button>
              </div>
              <div className="hint" style={{ marginTop: 12 }}>
                The launcher never sees your password — Java account sign-in uses Microsoft’s device-code flow and
                stores only a refresh token on this computer.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
