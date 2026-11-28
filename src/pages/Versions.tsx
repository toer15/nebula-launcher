import { useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { AppContext } from '../App'
import type { MinecraftVersion } from '../types'
import VersionCard from '../components/VersionCard'
import VersionUninstallModal from '../components/VersionUninstallModal'

type Filter = 'release' | 'snapshot' | 'old' | 'all'

const PAGE = 120

export default function Versions({ ctx, query }: { ctx: AppContext; query: string }) {
  const [versions, setVersions] = useState<MinecraftVersion[]>([])
  const [filter, setFilter] = useState<Filter>('release')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [visible, setVisible] = useState(PAGE)
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set())
  const [uninstallId, setUninstallId] = useState<string | null>(null)

  const load = async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      const data = await window.nebula.versions.list(force)
      setVersions(data.versions)
      setDownloaded(new Set(data.downloaded ?? []))
    } catch (err: any) {
      setError(err?.message ?? 'Could not load the version list')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    setVisible(PAGE)
  }, [filter, query])

  const refreshDownloaded = async () => {
    try {
      const data = await window.nebula.versions.list()
      setDownloaded(new Set(data.downloaded ?? []))
    } catch {
      /* local files will refresh on the next full load */
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return versions.filter((v) => {
      if (filter === 'release' && v.type !== 'release') return false
      if (filter === 'snapshot' && v.type !== 'snapshot') return false
      if (filter === 'old' && v.type !== 'old_alpha' && v.type !== 'old_beta') return false
      if (q && !v.id.toLowerCase().includes(q)) return false
      return true
    })
  }, [versions, filter, query])

  const instanceFor = (version: string) =>
    ctx.instances.find((i) => i.mcVersion === version && i.installed) ??
    ctx.instances.find((i) => i.mcVersion === version)

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Minecraft Versions</h1>
          <p>Every release, snapshot, alpha and beta Mojang publishes — download and play.</p>
        </div>
        <div className="spacer" />
        <button className="btn ghost" onClick={() => load(true)} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      <div className="chip-row" style={{ marginBottom: 18 }}>
        {(['release', 'snapshot', 'old', 'all'] as Filter[]).map((f) => (
          <button key={f} className={`chip${filter === f ? ' active' : ''}`} onClick={() => setFilter(f)}>
            {f === 'release' ? 'Releases' : f === 'snapshot' ? 'Snapshots' : f === 'old' ? 'Alpha & Beta' : 'All versions'}
          </button>
        ))}
        <span className="muted" style={{ marginLeft: 12 }}>
          {filtered.length} of {versions.length} versions
        </span>
      </div>

      {error && (
        <div className="install-panel" style={{ borderColor: 'rgba(239,68,68,.4)', background: 'rgba(239,68,68,.08)' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="versions-grid">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 190 }} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <b>No versions match</b>
          <span>Try a different search or switch the filter.</span>
        </div>
      ) : (
        <>
          <div className="versions-grid">
            {filtered.slice(0, visible).map((version) => {
              const instance = instanceFor(version.id)
              return (
                <VersionCard
                  key={version.id}
                  version={version}
                  installed={Boolean(instance?.installed)}
                  downloaded={downloaded.has(version.id)}
                  onOpen={() => ctx.navigate({ name: 'version', id: version.id })}
                  onInstall={() => (instance ? void ctx.install(instance.id) : ctx.openCreate(version.id))}
                  onPlay={() => instance?.installed && ctx.navigate({ name: 'instance', id: instance.id })}
                  onUninstall={() => setUninstallId(version.id)}
                />
              )
            })}
          </div>
          {visible < filtered.length && (
            <div className="load-more">
              <button className="btn" onClick={() => setVisible((v) => v + PAGE)}>
                Show more versions ({filtered.length - visible} left)
              </button>
            </div>
          )}
        </>
      )}

      {uninstallId && (
        <VersionUninstallModal
          ctx={ctx}
          versionId={uninstallId}
          onClose={() => setUninstallId(null)}
          onUninstalled={() => void refreshDownloaded()}
        />
      )}
    </div>
  )
}
