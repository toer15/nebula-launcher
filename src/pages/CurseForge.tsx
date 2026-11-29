import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Check, Download, Flame, Loader2, Search, Trash2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { CurseForgeCategory, CurseForgeKind, CurseForgeMod, Instance } from '../types'
import { formatCount } from '../components/ContentCard'
import DownloadProgress from '../components/DownloadProgress'
import Modal from '../components/Modal'
import { installedPack, useInstalledContent } from '../lib/installed'
import { checkCompatibility, curseforgeFilesRequirement, curseforgeRequirement } from '../lib/compat'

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
  const [removingPack, setRemovingPack] = useState<Instance | null>(null)
  const [actualCompat, setActualCompat] = useState<Record<number, { compatible: boolean; notice?: string }>>({})

  const installedInstances = ctx.instances.filter((i) => i.installed)
  const [targetId, setTargetId] = useState(installedInstances[0]?.id ?? '')
  const target = ctx.instances.find((i) => i.id === targetId)
  const { installed, reload } = useInstalledContent(targetId)

  const downloadState = (projectId: number) => {
    if (busyId !== projectId || !target) return undefined
    const live = ctx.states[target.id]?.progress
    if (!live || !/download/i.test(live.stage)) return undefined
    const percent = live.total > 1 ? Math.min(100, Math.round((live.current / live.total) * 100)) : null
    return { percent, target: target.name, stage: live.stage }
  }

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
    if (!target && installedInstances[0]) setTargetId(installedInstances[0].id)
  }, [target, installedInstances])

  // latestFiles only proves compatibility when it contains the selected version.
  // For everything it leaves out, ask CurseForge for the project's real files so
  // older builds that do support the chosen version and loader aren't blocked.
  useEffect(() => {
    setActualCompat({})
    if (kind === 'modpack' || !target || items.length === 0) return

    let cancelled = false
    const loaderFilter = kind === 'mod' && target.loader !== 'vanilla' ? target.loader : undefined
    const queue = items.filter(
      (mod) => !checkCompatibility(target, kind, curseforgeRequirement(mod, kind), ctx.instances).compatible,
    )
    if (queue.length === 0) return

    const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (;;) {
        const mod = queue.shift()
        if (!mod || cancelled) return
        let verdict: { compatible: boolean; notice?: string }
        try {
          const files = await window.nebula.curseforge.files(mod.id, {
            gameVersion: target.mcVersion,
            loader: loaderFilter,
          })
          verdict =
            files.length > 0
              ? { compatible: true }
              : checkCompatibility(
                  target,
                  kind,
                  curseforgeFilesRequirement(await window.nebula.curseforge.files(mod.id, {}), kind),
                  ctx.instances,
                )
        } catch {
          // A failed compatibility check must never block an install.
          verdict = { compatible: true }
        }
        if (cancelled) return
        setActualCompat((prev) => ({ ...prev, [mod.id]: verdict }))
      }
    })
    void Promise.all(workers)

    return () => {
      cancelled = true
    }
  }, [items, targetId, kind])

  const search = useCallback(
    async (nextPage = 0) => {
      setLoading(true)
      setError(null)
      try {
        const data = await window.nebula.curseforge.search({
          kind,
          query: (localQuery || query).trim() || undefined,
          gameVersion: gameVersion || undefined,
          loader: kind === 'mod' ? loader || undefined : undefined,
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
    const verified = actualCompat[mod.id]
    if (verified && !verified.compatible) {
      ctx.notify(verified.notice ?? 'Not compatible with this version.', 'error')
      return
    }
    setBusyId(mod.id)
    try {
      // Resource packs, shaders and data packs have no mod loader. Filtering
      // them by Fabric/Forge hides every build even when the file supports
      // the selected Minecraft version.
      const loader = kind === 'mod' && target.loader !== 'vanilla' ? target.loader : undefined
      const files = await window.nebula.curseforge.files(mod.id, {
        gameVersion: target.mcVersion,
        loader,
      })
      const file = files[0]
      if (!file) {
        throw new Error(`No CurseForge build for ${target.mcVersion}${loader ? ` · ${loader}` : ''}.`)
      }
      await window.nebula.curseforge.install(target.id, mod.id, file.id)
      await reload()
      ctx.notify(`Installed ${mod.name} into ${target.name}`, 'success')
      ctx.refresh()
      ctx.refreshDownloads()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Install failed', 'error')
    } finally {
      setBusyId(null)
    }
  }

  const installPack = async (mod: CurseForgeMod) => {
    setBusyId(mod.id)
    try {
      const files = mod.latestFiles?.length
        ? [...mod.latestFiles].sort((a, b) => (Date.parse(b.fileDate) || 0) - (Date.parse(a.fileDate) || 0))
        : await window.nebula.curseforge.files(mod.id, {})
      const file = files[0]
      if (!file) throw new Error('This modpack has no downloadable file.')
      const instance = await window.nebula.curseforge.installPack(mod.id, file.id)
      await ctx.refresh()
      ctx.refreshDownloads()
      ctx.notify(`${instance.name} created — finish the install from its page`, 'success')
      ctx.navigate({ name: 'instance', id: instance.id })
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Modpack install failed', 'error')
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (mod: CurseForgeMod) => {
    const entry = installed[String(mod.id)]
    if (!target || !entry) return
    setBusyId(mod.id)
    try {
      await window.nebula.content.remove(target.id, entry.file, entry.world)
      await reload()
      ctx.refresh()
      ctx.notify(`Removed ${mod.name} from ${target.name}`, 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Remove failed', 'error')
    } finally {
      setBusyId(null)
    }
  }

  /** latestFiles is a fast positive hint; older builds are confirmed against the real files. */
  const compatibilityFor = (mod: CurseForgeMod) => {
    const quick = checkCompatibility(target, kind, curseforgeRequirement(mod, kind), ctx.instances)
    if (quick.compatible) return quick
    const verified = actualCompat[mod.id]
    if (verified) return verified
    // Still checking: don't block content that may have compatible older files.
    return { compatible: true }
  }

  const removePack = async (instance: Instance) => {
    try {
      await window.nebula.instances.remove(instance.id)
      await ctx.refresh()
      setRemovingPack(null)
      ctx.notify(`${instance.name} deleted from your PC`, 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not delete that modpack', 'error')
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
        {installedInstances.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>Install to</span>
            <select className="select" style={{ width: 220 }} value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              {installedInstances.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {i.mcVersion}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {kind !== 'modpack' && target && (
        <p className="hint" style={{ margin: '-4px 0 14px' }}>
          Adding content downloads it to {target.name} first — it can't be used in-game until that download finishes.
        </p>
      )}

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
        {kind === 'mod' && (
          <select className="select" style={{ width: 140 }} value={loader} onChange={(e) => setLoader(e.target.value)}>
            <option value="">Any loader</option>
            <option value="forge">Forge</option>
            <option value="fabric">Fabric</option>
            <option value="quilt">Quilt</option>
            <option value="neoforge">NeoForge</option>
          </select>
        )}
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
          {items.map((mod) => {
            const contentEntry = installed[String(mod.id)]
            const pack = kind === 'modpack' ? installedPack(ctx.instances, mod.id, 'curseforge') : null
            const added = kind === 'modpack' ? Boolean(pack) : Boolean(contentEntry)
            const compat = compatibilityFor(mod)
            const download = downloadState(mod.id)
            return (
              <div
                key={mod.id}
                className={`content-card${added ? ' dimmed' : ''}${!compat.compatible ? ' incompatible' : ''}`}
                onClick={() => ctx.navigate({ name: 'curseforgeProject', id: mod.id, kind })}
              >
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
                  {!added && compat.notice && (
                    <div className="content-note">
                      <AlertTriangle size={12} />
                      <span>{compat.notice}</span>
                    </div>
                  )}
                  {download && (
                    <DownloadProgress percent={download.percent} target={download.target} stage={download.stage} />
                  )}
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
                    pack ? (
                      <>
                        <button className="btn sm added" disabled title={`Already added as ${pack.name}`}>
                          <Check size={12} /> Added
                        </button>
                        <button
                          className="btn danger sm"
                          title="Delete this modpack from your PC"
                          onClick={() => setRemovingPack(pack)}
                        >
                          <Trash2 size={12} /> Remove
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn primary sm"
                        disabled={busyId === mod.id}
                        title={`Install ${mod.name}`}
                        onClick={() => installPack(mod)}
                      >
                        {busyId === mod.id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                        {busyId === mod.id ? 'Installing pack…' : 'Install pack'}
                      </button>
                    )
                  ) : contentEntry ? (
                    <>
                      <button className="btn sm added" disabled title={`Already added to ${target?.name ?? 'this version'}`}>
                        <Check size={12} /> Added
                      </button>
                      <button
                        className="btn danger sm"
                        disabled={busyId === mod.id}
                        title={`Remove from ${target?.name ?? 'this version'}`}
                        onClick={() => remove(mod)}
                      >
                        {busyId === mod.id ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                        Remove
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn sm"
                      disabled={busyId === mod.id || !target || !compat.compatible}
                      title={
                        !compat.compatible
                          ? compat.notice
                          : target
                            ? `Install into ${target.name}`
                            : 'Install a version first'
                      }
                      onClick={() => install(mod)}
                    >
                      {busyId === mod.id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                      {busyId === mod.id ? (download ? 'Downloading…' : 'Preparing…') : 'Add'}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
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

      {removingPack && (
        <Modal
          title={`Delete ${removingPack.name}?`}
          subtitle="The whole modpack version — its mods, worlds, configs and backups — is permanently removed from your PC and from this launcher."
          onClose={() => setRemovingPack(null)}
          width={480}
          footer={
            <>
              <button className="btn ghost" onClick={() => setRemovingPack(null)}>
                Cancel
              </button>
              <button className="btn danger" onClick={() => void removePack(removingPack)}>
                <Trash2 size={13} /> Delete modpack
              </button>
            </>
          }
        >
          <div className="hint">Nothing is deleted until you confirm.</div>
        </Modal>
      )}
    </div>
  )
}
