import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Boxes, Check, Database, Download, ExternalLink, FolderOpen, Info, Loader2, Package, Puzzle, RefreshCw, Search, Sparkles, Trash2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { ContentKind, InstalledContent, Instance } from '../types'
import { installedContentCompatibility } from '../lib/compat'

type Row = { instance: Instance; entry: InstalledContent }

const KINDS: { key: 'all' | ContentKind; label: string }[] = [
  { key: 'all', label: 'Everything' },
  { key: 'mod', label: 'Mods' },
  { key: 'resourcepack', label: 'Resource packs' },
  { key: 'shader', label: 'Shaders' },
  { key: 'datapack', label: 'Data packs' },
  { key: 'world', label: 'Worlds' },
]

const keyOf = (instanceId: string, file: string) => `${instanceId}::${file}`

export default function Mods({ ctx, instanceId }: { ctx: AppContext; instanceId?: string }) {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [filterInstance, setFilterInstance] = useState(instanceId ?? 'all')
  const [kind, setKind] = useState<'all' | ContentKind>('all')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [updates, setUpdates] = useState<Record<string, { latest: string; current: string }>>({})

  const loadSeq = useRef(0)
  const enrichTimer = useRef<number | null>(null)
  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setLoading(true)
    try {
      const lists = await Promise.all(
        ctx.instances.map(async (instance) => ({
          instance,
          entries: await window.nebula.content.list(instance.id).catch(() => [] as InstalledContent[]),
        })),
      )
      if (seq !== loadSeq.current) return
      setRows(lists.flatMap((item) => item.entries.map((entry) => ({ instance: item.instance, entry }))))
      setLoading(false)

      // Installs made before compatibility metadata existed get filled in from
      // the provider (or the jar/zip itself) and then persisted. Existing rows
      // stay visible while that runs, so slow networks never block the page.
      // Deferring it keeps the initial render and first click responsive.
      const instances = ctx.instances
      if (enrichTimer.current != null) window.clearTimeout(enrichTimer.current)
      enrichTimer.current = window.setTimeout(async () => {
        enrichTimer.current = null
        const enriched = await Promise.all(
          instances.map((instance) =>
            window.nebula.content.enrich(instance.id).catch(() => null as InstalledContent[] | null),
          ),
        )
        if (seq !== loadSeq.current) return
        const byInstance = new Map<string, InstalledContent[]>()
        instances.forEach((instance, index) => {
          const list = enriched[index]
          if (list) byInstance.set(instance.id, list)
        })
        if (byInstance.size === 0) return
        setRows((current) =>
          current.map((row) => {
            const entry = byInstance
              .get(row.instance.id)
              ?.find(
                (item) =>
                  item.file === row.entry.file && item.kind === row.entry.kind && item.world === row.entry.world,
              )
            return entry ? { ...row, entry } : row
          }),
        )
      }, 140)
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [ctx.instances])

  useEffect(() => {
    load()
    return () => {
      if (enrichTimer.current != null) {
        window.clearTimeout(enrichTimer.current)
        enrichTimer.current = null
      }
    }
  }, [load])

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    return rows.filter(({ instance, entry }) => {
      if (filterInstance !== 'all' && instance.id !== filterInstance) return false
      if (kind !== 'all' && entry.kind !== kind) return false
      if (term && !entry.title.toLowerCase().includes(term)) return false
      return true
    })
  }, [rows, filterInstance, kind, query])

  const toggle = async (row: Row) => {
    const id = keyOf(row.instance.id, row.entry.file)
    setBusy(id)
    try {
      await window.nebula.content.toggle(row.instance.id, row.entry.file, row.entry.world)
      await load()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not toggle that file', 'error')
    } finally {
      setBusy(null)
    }
  }

  const remove = async (row: Row) => {
    const id = keyOf(row.instance.id, row.entry.file)
    setBusy(id)
    try {
      await window.nebula.content.remove(row.instance.id, row.entry.file, row.entry.world)
      ctx.notify(`Removed ${row.entry.title}`, 'success')
      await load()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not remove that file', 'error')
    } finally {
      setBusy(null)
    }
  }

  const update = async (row: Row) => {
    const id = keyOf(row.instance.id, row.entry.file)
    setBusy(id)
    try {
      const entry = await window.nebula.content.update(row.instance.id, row.entry.file)
      ctx.notify(`Updated ${entry.title} to ${entry.versionName}`, 'success')
      setUpdates((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      await load()
      ctx.refreshDownloads()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Update failed', 'error')
    } finally {
      setBusy(null)
    }
  }

  const checkUpdates = async () => {
    setChecking(true)
    const found: Record<string, { latest: string; current: string }> = {}
    try {
      for (const instance of ctx.instances) {
        if (filterInstance !== 'all' && instance.id !== filterInstance) continue
        try {
          const list = await window.nebula.content.checkUpdates(instance.id)
          for (const item of list) found[keyOf(instance.id, item.file)] = { latest: item.latest, current: item.current }
        } catch {
          /* skip instances that fail */
        }
      }
      setUpdates(found)
      ctx.notify(
        Object.keys(found).length === 0 ? 'Everything is up to date' : `${Object.keys(found).length} updates available`,
        'success',
      )
    } finally {
      setChecking(false)
    }
  }

  const openProject = (entry: InstalledContent) => {
    if (!entry.projectId) return
    if (entry.provider === 'curseforge') {
      window.nebula.shell.openExternal(`https://www.curseforge.com/projects/${entry.projectId}`)
    } else {
      window.nebula.shell.openExternal(`https://modrinth.com/project/${entry.projectId}`)
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Mods</h1>
          <p>Everything installed across your versions. Builds that cannot run on their version are greyed out and list the versions they do support.</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={checkUpdates} disabled={checking || ctx.instances.length === 0}>
          {checking ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
          Check for updates
        </button>
      </div>

      <div className="row wrap" style={{ gap: 10, marginBottom: 16 }}>
        <select className="select" style={{ width: 220 }} value={filterInstance} onChange={(e) => setFilterInstance(e.target.value)}>
          <option value="all">All versions</option>
          {ctx.instances.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · {i.mcVersion}
            </option>
          ))}
        </select>
        <div className="search" style={{ width: 'min(320px, 100%)' }}>
          <Search size={15} />
          <input placeholder="Search installed content…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>
          {loading ? 'Loading…' : `${visible.length} files`}
        </span>
      </div>

      <div className="chip-row" style={{ marginBottom: 16 }}>
        {KINDS.map((item) => (
          <button key={item.key} className={`chip${kind === item.key ? ' active' : ''}`} onClick={() => setKind(item.key)}>
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="stack" style={{ gap: 8 }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 62 }} />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="empty">
          <b>No content here</b>
          <span>Install mods from Modrinth or CurseForge and they will show up in this list.</span>
          <button className="btn sm" onClick={() => ctx.navigate({ name: 'modrinth', kind: 'mod' })}>
            Browse Modrinth
          </button>
        </div>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {visible.map((row) => {
            const id = keyOf(row.instance.id, row.entry.file)
            const pending = updates[id]
            const compat = installedContentCompatibility(row.instance, row.entry)
            const incompatible = compat.status === 'incompatible'
            return (
              <div
                key={id}
                className={`mod-row${row.entry.enabled ? '' : ' disabled'}${incompatible ? ' incompatible' : ''}`}
              >
                {row.entry.iconUrl ? (
                  <img className="mod-icon" src={row.entry.iconUrl} alt="" loading="lazy" />
                ) : (
                  <div className="mod-icon icon-fallback">
                    {row.entry.kind === 'mod' ? (
                      <Puzzle size={18} />
                    ) : row.entry.kind === 'resourcepack' ? (
                      <Package size={18} />
                    ) : row.entry.kind === 'shader' ? (
                      <Sparkles size={18} />
                    ) : row.entry.kind === 'datapack' ? (
                      <Database size={18} />
                    ) : (
                      <Boxes size={18} />
                    )}
                  </div>
                )}

                <div className="mod-info">
                  <div className="mod-title">
                    <b title={row.entry.title}>{row.entry.title}</b>
                    {row.entry.provider && <span className={`badge provider ${row.entry.provider}`}>{row.entry.provider}</span>}
                    {pending && <span className="badge update">update {pending.latest}</span>}
                    {incompatible && (
                      <span className="badge incompat" title={compat.notice}>
                        Incompatible
                      </span>
                    )}
                    {!row.entry.enabled && <span className="badge">disabled</span>}
                  </div>
                  <div className="mod-sub">
                    {row.entry.versionName || 'unknown version'} · {row.entry.kind} · {row.instance.name} ·{' '}
                    {row.instance.mcVersion}
                    {row.instance.loader !== 'vanilla' ? ` · ${row.instance.loader}` : ''}
                  </div>
                  <div className={`mod-compat ${compat.status}`} title={compat.title}>
                    {incompatible ? (
                      <AlertTriangle size={11} />
                    ) : compat.status === 'compatible' ? (
                      <Check size={11} />
                    ) : (
                      <Info size={11} />
                    )}
                    <span>{compat.detail}</span>
                  </div>
                </div>

                <div className="mod-actions">
                  <button
                    className={`toggle${row.entry.enabled ? ' on' : ''}`}
                    disabled={busy === id || (incompatible && !row.entry.enabled)}
                    onClick={() => toggle(row)}
                    title={
                      incompatible
                        ? compat.notice ?? 'This build does not support this Minecraft version'
                        : 'Enable or disable'
                    }
                  />
                  {pending && (
                    <button className="btn sm" disabled={busy === id} onClick={() => update(row)}>
                      {busy === id ? <Loader2 size={12} className="spin" /> : <Download size={12} />} Update
                    </button>
                  )}
                  <button className="btn ghost sm icon-btn" title="Open project page" onClick={() => openProject(row.entry)}>
                    <ExternalLink size={13} />
                  </button>
                  <button
                    className="btn ghost sm icon-btn"
                    title="Open folder"
                    onClick={() => window.nebula.content.openFolder(row.instance.id, row.entry.kind)}
                  >
                    <FolderOpen size={13} />
                  </button>
                  <button className="btn danger sm" title="Delete from this version and your PC" disabled={busy === id} onClick={() => remove(row)}>
                    {busy === id ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />}
                    Delete
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
