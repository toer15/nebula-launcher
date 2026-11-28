import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Loader2, Search } from 'lucide-react'
import type { AppContext } from '../App'
import type { ModrinthSearchHit } from '../types'
import ContentCard, { formatCount } from '../components/ContentCard'
import { installProjectToInstance } from '../lib/modrinth'

const TABS = [
  { kind: 'mod', label: 'Mods' },
  { kind: 'modpack', label: 'Modpacks' },
  { kind: 'resourcepack', label: 'Resource Packs' },
  { kind: 'shader', label: 'Shaders' },
  { kind: 'datapack', label: 'Data Packs' },
] as const

export default function Modrinth({
  ctx,
  kind,
  query,
  targetInstanceId,
}: {
  ctx: AppContext
  kind: 'mod' | 'modpack' | 'resourcepack' | 'shader' | 'datapack'
  query: string
  targetInstanceId?: string
}) {
  const [hits, setHits] = useState<ModrinthSearchHit[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [localQuery, setLocalQuery] = useState('')
  const [gameVersion, setGameVersion] = useState('')
  const [loader, setLoader] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [page, setPage] = useState(0)

  const installed = ctx.instances.filter((i) => i.installed)
  const [targetId, setTargetId] = useState(targetInstanceId ?? installed[0]?.id ?? '')
  const target = ctx.instances.find((i) => i.id === targetId)

  useEffect(() => {
    if (targetInstanceId) setTargetId(targetInstanceId)
  }, [targetInstanceId])

  useEffect(() => {
    if (!target && installed[0]) setTargetId(installed[0].id)
  }, [target, installed])

  const search = useCallback(
    async (nextPage = 0) => {
      setLoading(true)
      setError(null)
      try {
        const data = await window.nebula.modrinth.search({
          type: kind,
          query: (localQuery || query).trim(),
          mcVersion: gameVersion || undefined,
          loader: loader || undefined,
          offset: nextPage * 20,
          limit: 20,
        })
        setHits(data.hits)
        setTotal(data.total_hits)
        setPage(nextPage)
      } catch (err: any) {
        setError(err?.message ?? 'Modrinth request failed')
        setHits([])
      } finally {
        setLoading(false)
      }
    },
    [kind, localQuery, query, gameVersion, loader],
  )

  useEffect(() => {
    setLocalQuery('')
    setGameVersion('')
    setLoader('')
  }, [kind])

  useEffect(() => {
    const timer = setTimeout(() => search(0), 280)
    return () => clearTimeout(timer)
  }, [search])

  const install = async (hit: ModrinthSearchHit) => {
    if (!target) {
      ctx.notify('Create an instance first, then install content into it.', 'error')
      return
    }
    setBusyId(hit.project_id)
    try {
      await installProjectToInstance(target, hit.project_id, {
        gameVersion: gameVersion || undefined,
        loader: loader || undefined,
      })
      ctx.notify(`Installed ${hit.title} into ${target.name}`, 'success')
      ctx.refresh()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Install failed', 'error')
    } finally {
      setBusyId(null)
    }
  }

  const kindLabel = useMemo(() => TABS.find((t) => t.kind === kind)?.label ?? 'Mods', [kind])

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ color: '#1bd96a', fontWeight: 800, letterSpacing: '-0.02em' }}>modrinth</span>
            <span style={{ color: 'var(--muted)', fontWeight: 400, fontSize: 20 }}>/ {kindLabel}</span>
          </h1>
          <p>Discover amazing Minecraft content — install straight into an instance.</p>
        </div>
        <div className="spacer" />
        {installed.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>Install to</span>
            <select className="select" style={{ width: 220 }} value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              {installed.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {i.mcVersion}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="chip-row" style={{ marginBottom: 14 }}>
        {TABS.map((tab) => (
          <button
            key={tab.kind}
            className={`chip${kind === tab.kind ? ' active' : ''}`}
            onClick={() => ctx.navigate({ name: 'modrinth', kind: tab.kind })}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="row wrap" style={{ marginBottom: 18, gap: 10 }}>
        <div className="search" style={{ width: 'min(420px, 100%)' }}>
          <Search size={15} />
          <input
            placeholder={`Search ${kindLabel.toLowerCase()}…`}
            value={localQuery}
            onChange={(e) => setLocalQuery(e.target.value)}
            spellCheck={false}
          />
        </div>
        <select className="select" style={{ width: 170 }} value={gameVersion} onChange={(e) => setGameVersion(e.target.value)}>
          <option value="">Any version</option>
          {['1.21.4', '1.21.3', '1.21.1', '1.21', '1.20.6', '1.20.4', '1.20.1', '1.19.2', '1.18.2', '1.16.5', '1.12.2'].map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <select className="select" style={{ width: 150 }} value={loader} onChange={(e) => setLoader(e.target.value)}>
          <option value="">Any loader</option>
          <option value="fabric">Fabric</option>
          <option value="quilt">Quilt</option>
          <option value="forge">Forge</option>
          <option value="neoforge">NeoForge</option>
        </select>
        <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>
          {loading ? 'Searching…' : `${formatCount(total)} results`}
        </span>
      </div>

      {error && (
        <div className="install-panel" style={{ borderColor: 'rgba(239,68,68,.4)', background: 'rgba(239,68,68,.08)' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="content-grid">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 92 }} />
          ))}
        </div>
      ) : hits.length === 0 ? (
        <div className="empty">
          <b>Nothing found</b>
          <span>Try a different search or clear the filters.</span>
        </div>
      ) : (
        <div className="content-grid">
          {hits.map((hit) => (
            <ContentCard
              key={hit.project_id}
              hit={hit}
              busy={busyId === hit.project_id}
              onOpen={() => ctx.openProject(hit.project_id, kind)}
              action={
                <button
                  className="btn sm"
                  onClick={() => install(hit)}
                  disabled={busyId === hit.project_id || !target}
                  title={target ? `Install into ${target.name}` : 'Create an instance first'}
                >
                  {busyId === hit.project_id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                  Add
                </button>
              }
            />
          ))}
        </div>
      )}

      {!loading && hits.length > 0 && (
        <div className="row" style={{ justifyContent: 'center', marginTop: 22, gap: 10 }}>
          <button className="btn sm" disabled={page === 0} onClick={() => search(page - 1)}>
            Previous
          </button>
          <span className="muted" style={{ fontSize: 12 }}>
            Page {page + 1}
          </span>
          <button className="btn sm" disabled={(page + 1) * 20 >= total} onClick={() => search(page + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  )
}
