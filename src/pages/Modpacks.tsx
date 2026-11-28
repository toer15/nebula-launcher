import { useEffect, useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { ModrinthSearchHit } from '../types'
import { formatCount } from '../components/ContentCard'
import { timeAgo } from '../lib/modrinth'

export default function Modpacks({ ctx, query }: { ctx: AppContext; query: string }) {
  const [packs, setPacks] = useState<ModrinthSearchHit[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const data = await window.nebula.modrinth.search({
          type: 'modpack',
          query: query.trim(),
          sort: query.trim() ? 'relevance' : 'downloads',
          limit: 24,
        })
        if (!cancelled) setPacks(data.hits)
      } catch (err: any) {
        if (!cancelled) setError(err?.message ?? 'Modrinth request failed')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [query])

  const install = async (pack: ModrinthSearchHit) => {
    setBusyId(pack.project_id)
    try {
      const versions = await window.nebula.modrinth.versions(pack.project_id, {})
      const version = versions.find((v) => v.files.some((f) => f.filename.endsWith('.mrpack'))) ?? versions[0]
      if (!version) throw new Error('This modpack has no downloadable version.')
      const instance = await window.nebula.modpack.install(pack.project_id, version.id, pack.title, pack.icon_url ?? undefined)
      ctx.notify(`Created ${pack.title} — installing files…`, 'success')
      await ctx.refresh()
      ctx.navigate({ name: 'instance', id: instance.id })
      ctx.install(instance.id)
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Modpack install failed', 'error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Modpacks</h1>
          <p>Complete, curated packs from Modrinth — one click and you're playing.</p>
        </div>
      </div>

      {error && (
        <div className="install-panel" style={{ borderColor: 'rgba(239,68,68,.4)', background: 'rgba(239,68,68,.08)' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="pack-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 250 }} />
          ))}
        </div>
      ) : (
        <div className="pack-grid">
          {packs.map((pack) => (
            <div key={pack.project_id} className="pack-card" onClick={() => ctx.openProject(pack.project_id, 'modpack')}>
              <div className="pack-banner">
                {pack.icon_url ? <img src={pack.icon_url} alt="" /> : <div className="pack-fallback" />}
              </div>
              <div className="pack-body">
                <b>{pack.title}</b>
                <span>{pack.description}</span>
                <div className="pack-foot">
                  <span>
                    <Download size={11} /> {formatCount(pack.downloads)}
                  </span>
                  <span>{pack.versions?.[0] ?? ''}</span>
                </div>
                <button
                  className="btn primary sm"
                  style={{ marginTop: 8 }}
                  disabled={busyId === pack.project_id}
                  onClick={(e) => {
                    e.stopPropagation()
                    install(pack)
                  }}
                >
                  {busyId === pack.project_id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                  Install pack
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
