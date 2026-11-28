import { useCallback, useEffect, useState } from 'react'
import { Download, Flame, Loader2, Search } from 'lucide-react'
import type { AppContext } from '../App'
import type { CurseForgeCategory, CurseForgeKind, CurseForgeMod } from '../types'
import { formatCount } from '../components/ContentCard'

const TABS: { kind: CurseForgeKind; label: string }[] = [
  { kind: 'mod', label: 'Mods' },
  { kind: 'modpack', label: 'Modpacks' },
  { kind: 'resourcepack', label: 'Resource Packs' },
  { kind: 'shader', label: 'Shaders' },
  { kind: 'datapack', label: 'Data Packs' },
]

const SORTS = [
  { value: 'featured', label: 'Featured' },
  { value: 'popularity', label: 'Popularity' },
  { value: 'downloads', label: 'Downloads' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'name', label: 'Name' },
] as const

export default function CurseForge({
  ctx,
  kind,
  query,
}: {
  ctx: AppContext
  kind: CurseForgeKind
  query: string
}) {
  const [items, setItems] = useState<CurseForgeMod[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [localQuery, setLocalQuery] = useState('')
  const [gameVersion, setGameVersion] = useState('')
  const [loader, setLoader] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [sort, setSort] = useState<(typeof SORTS)[number]['value']>('featured')
  const [page, setPage] = useState(0)
  const [versions, setVersions] = useState<string[]>([])
  const [categories, setCategories] = useState<CurseForgeCategory[]>([])
  const [busyId, setBusyId] = useState<number | null>(null)

  const installed = ctx.instances.filter((i) => i.installed)
  const [targetId, setTargetId] = useState(installed[0]?.id ?? '')
  const target = ctx.instances.find((i) => i.id === targetId)

  useEffect(() => {
    window.nebula.curseforge.versions().then(setVersions).catch(() => setVersions([]))
  }, [])

  useEffect(() => {
    setItems([])
    setLocalQuery('')
    setGameVersion('')
    setLoader('')
    setCategoryId('')
    setPage(0)
    setCategories([])
    window.nebula.curseforge.categories(kind).then(setCategories).catch(() => setCategories([]))
  }, [kind])

  useEffect(() => {
    if (!target && installed[0]) setTargetId(installed[0].id)
  }, [target, installed])

  const search = useCallback(
    async (nextPage = 0) => {
      setLoading(true)
      setError(null)
      try {
        const data = await window.nebula.curseforge.search({
          kind,
          query: (localQuery || query).trim() || undefined,
          gameVersion: gameVersion || undefined,
          loader: loader || undefined,
          categoryId: categoryId ? Number(categoryId) : undefined,
          sort,
          index: nextPage * 20,
          pageSize: 20,
        })
        setItems(data.items)
        setTotal(data.total)
        setPage(nextPage)
      } catch (err: any) {
        setError(err?.message ?? 'CurseForge request failed')
        setItems([])
      } finally {
        setLoading(false)
      }
    },
    [kind, localQuery, query, gameVersion, loader, categoryId, sort],
  )

  useEffect(() => {
    const timer = setTimeout(() => search(0), 300)
    return () => clearTimeout(timer)
  }, [search])

  const install = async (mod: CurseForgeMod) => {
    if (!target) {
      ctx.notify('Install or select a version first.', 'error')
      return
    }
    setBusyId(mod.id)
    try {
      const files = await window.nebula.curseforge.files(mod.id, {
        gameVersion: target.mcVersion,
        loader: target.loader === 'vanilla' ? undefined : target.loader,
      })
      const file = files[0]
      if (!file) {
        throw new Error(`No CurseForge build for ${target.mcVersion}${target.loader !== 'vanilla' ? ` · ${target.loader}` : ''}.`)
      }
      await window.nebula.curseforge.install(target.id, mod.id, file.id)
      ctx.notify(`Installed ${mod.name} into ${target.name}`, 'success')
      ctx.refresh()
      ctx.refreshDownloads()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Install failed', 'error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Flame size={24} style={{ color: '#f16436' }} /> CurseForge
          </h1>
          <p>Search {TABS.find((t) => t.kind === kind)?.label.toLowerCase() ?? 'content'} and install straight into a version.</p>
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
            onClick={() => ctx.navigate({ name: 'curseforge', kind: tab.kind })}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="row wrap" style={{ marginBottom: 18, gap: 10 }}>
        <div className="search" style={{ width: 'min(360px, 100%)' }}>
          <Search size={15} />
          <input
            placeholder="Search CurseForge…"
            value={localQuery}
            onChange={(e) => setLocalQuery(e.target.value)}
            spellCheck={false}
          />
        </div>
        <select className="select" style={{ width: 140 }} value={gameVersion} onChange={(e) => setGameVersion(e.target.value)}>
          <option value="">Any version</option>
          {versions.slice(0, 60).map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <select className="select" style={{ width: 140 }} value={loader} onChange={(e) => setLoader(e.target.value)}>
          <option value="">Any loader</option>
          <option value="forge">Forge</option>
          <option value="fabric">Fabric</option>
          <option value="quilt">Quilt</option>
          <option value="neoforge">NeoForge</option>
        </select>
        <select className="select" style={{ width: 170 }} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select className="select" style={{ width: 170 }} value={sort} onChange={(e) => setSort(e.target.value as any)}>
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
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
      ) : items.length === 0 ? (
        <div className="empty">
          <b>Nothing found</b>
          <span>Try another search or clear your filters.</span>
        </div>
      ) : (
        <div className="content-grid">
          {items.map((mod) => (
            <div key={mod.id} className="content-card" onClick={() => ctx.navigate({ name: 'curseforgeProject', id: mod.id, kind })}>
              {mod.logo ? (
                <img className="icon" src={mod.logo} alt="" loading="lazy" />
              ) : (
                <div className="icon icon-fallback">
                  <Flame size={22} />
                </div>
              )}
              <div className="info" style={{ minWidth: 0 }}>
                <div className="title-row">
                  <b style={{ fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {mod.name}
                  </b>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  by {mod.authors[0]?.name ?? 'Unknown'}
                </div>
                <div className="desc" style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.45 }}>
                  {mod.summary}
                </div>
                <div className="foot" style={{ marginTop: 2 }}>
                  <span>
                    <Download size={12} /> {formatCount(mod.downloadCount)}
                  </span>
                  {mod.categories.slice(0, 1).map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                </div>
              </div>
              <div className="install" onClick={(e) => e.stopPropagation()}>
                {kind === 'modpack' ? (
                  <button className="btn sm" onClick={() => ctx.navigate({ name: 'curseforgeProject', id: mod.id, kind })}>
                    View
                  </button>
                ) : (
                  <button
                    className="btn sm"
                    disabled={busyId === mod.id || !target}
                    title={target ? `Install into ${target.name}` : 'Install a version first'}
                    onClick={() => install(mod)}
                  >
                    {busyId === mod.id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                    Add
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && items.length > 0 && (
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
