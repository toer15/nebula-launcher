import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Download, Loader2, Search, Trash2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { InstalledContent, Instance, ModrinthSearchHit } from '../types'
import ContentCard, { formatCount } from '../components/ContentCard'
import Modal from '../components/Modal'
import { installedPack } from '../lib/installed'
import { installProjectToInstance } from '../lib/modrinth'
import { checkCompatibility, modrinthRequirement } from '../lib/compat'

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
  targetWorld,
}: {
  ctx: AppContext
  kind: 'mod' | 'modpack' | 'resourcepack' | 'shader' | 'datapack'
  query: string
  targetInstanceId?: string
  targetWorld?: string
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
  const [installed, setInstalled] = useState<Record<string, InstalledContent>>({})
  const [removingPack, setRemovingPack] = useState<Instance | null>(null)

  const installedInstances = ctx.instances.filter((i) => i.installed)
  const [targetId, setTargetId] = useState(targetInstanceId ?? installedInstances[0]?.id ?? '')
  const target = ctx.instances.find((i) => i.id === targetId)

  const downloadState = (projectId: string) => {
    if (busyId !== projectId || !target) return undefined
    const live = ctx.states[target.id]?.progress
    if (!live || !/download/i.test(live.stage)) return undefined
    const percent = live.total > 1 ? Math.min(100, Math.round((live.current / live.total) * 100)) : null
    return { percent, target: target.name, stage: live.stage }
  }

  useEffect(() => {
    if (targetInstanceId) setTargetId(targetInstanceId)
  }, [targetInstanceId])

  useEffect(() => {
    if (!target && installedInstances[0]) setTargetId(installedInstances[0].id)
  }, [target, installedInstances])

  const loadInstalled = useCallback(async () => {
    if (!targetId) {
      setInstalled({})
      return
    }
    try {
      const list = await window.nebula.content.list(targetId)
      const map: Record<string, InstalledContent> = {}
      for (const entry of list) if (entry.projectId) map[entry.projectId] = entry
      setInstalled(map)
    } catch {
      setInstalled({})
    }
  }, [targetId])

  useEffect(() => {
    void loadInstalled()
  }, [loadInstalled])

  const search = useCallback(
    async (nextPage = 0) => {
      setLoading(true)
      setError(null)
      try {
        const data = await window.nebula.modrinth.search({
          type: kind,
          query: (localQuery || query).trim(),
          mcVersion: gameVersion || undefined,
          loader: kind === 'mod' ? loader || undefined : undefined,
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
    if (kind === 'modpack') {
      setBusyId(hit.project_id)
      try {
        const versions = await window.nebula.modrinth.versions(hit.project_id, {})
        const version = versions.find((v) => v.files.some((f) => f.filename.endsWith('.mrpack'))) ?? versions[0]
        if (!version) throw new Error('This modpack has no downloadable version.')
        const instance = await window.nebula.modpack.install(
          hit.project_id,
          version.id,
          hit.title,
          hit.icon_url ?? undefined,
        )
        await ctx.refresh()
        ctx.notify(`Created ${hit.title} — installing files…`, 'success')
        ctx.install(instance.id)
      } catch (err: any) {
        ctx.notify(err?.message ?? 'Modpack install failed', 'error')
      } finally {
        setBusyId(null)
      }
      return
    }
    if (!target) {
      ctx.notify('Install a version first, then add content to it.', 'error')
      return
    }
    const compatibility = checkCompatibility(target, kind, modrinthRequirement(hit, kind), ctx.instances)
    if (!compatibility.compatible) {
      ctx.notify(compatibility.notice ?? 'Not compatible with this version.', 'error')
      return
    }
    setBusyId(hit.project_id)
    try {
      await installProjectToInstance(target, hit.project_id, {
        kind,
        world: kind === 'datapack' ? targetWorld : undefined,
      })
      await loadInstalled()
      ctx.notify(`Installed ${hit.title} into ${target.name}`, 'success')
      ctx.refresh()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Install failed', 'error')
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (hit: ModrinthSearchHit) => {
    const entry = installed[hit.project_id]
    if (!target || !entry) return
    setBusyId(hit.project_id)
    try {
      await window.nebula.content.remove(target.id, entry.file, entry.world)
      await loadInstalled()
      ctx.refresh()
      ctx.notify(`Removed ${hit.title} from ${target.name}`, 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Remove failed', 'error')
    } finally {
      setBusyId(null)
    }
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

  const kindLabel = useMemo(() => TABS.find((t) => t.kind === kind)?.label ?? 'Mods', [kind])

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ color: '#1bd96a', fontWeight: 800, letterSpacing: '-0.02em' }}>modrinth</span>
            <span style={{ color: 'var(--muted)', fontWeight: 400, fontSize: 20 }}>/ {kindLabel}</span>
          </h1>
          <p>Discover amazing Minecraft content — install straight into a version.</p>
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
        {kind === 'mod' && (
          <select className="select" style={{ width: 150 }} value={loader} onChange={(e) => setLoader(e.target.value)}>
            <option value="">Any loader</option>
            <option value="fabric">Fabric</option>
            <option value="quilt">Quilt</option>
            <option value="forge">Forge</option>
            <option value="neoforge">NeoForge</option>
          </select>
        )}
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
          {hits.map((hit) => {
            const pack = kind === 'modpack' ? installedPack(ctx.instances, hit.project_id) : null
            const added = kind === 'modpack' ? Boolean(pack) : Boolean(installed[hit.project_id])
            const compat = checkCompatibility(target, kind, modrinthRequirement(hit, kind), ctx.instances)
            const download = downloadState(hit.project_id)
            return (
              <ContentCard
                key={hit.project_id}
                hit={hit}
                busy={busyId === hit.project_id}
                download={download}
                dimmed={added}
                incompatible={!compat.compatible}
                notice={added ? undefined : compat.notice}
                onOpen={() => ctx.openProject(hit.project_id, kind)}
                action={
                  kind === 'modpack' ? (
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
                        className="btn sm"
                        onClick={() => install(hit)}
                        disabled={busyId === hit.project_id}
                        title="Install as its own version"
                      >
                        {busyId === hit.project_id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                        {busyId === hit.project_id ? 'Installing pack…' : 'Install pack'}
                      </button>
                    )
                  ) : added ? (
                    <>
                      <button className="btn sm added" disabled title={`Already added to ${target?.name ?? 'this version'}`}>
                        <Check size={12} /> Added
                      </button>
                      <button
                        className="btn danger sm"
                        onClick={() => remove(hit)}
                        disabled={busyId === hit.project_id || !target}
                        title={`Remove from ${target?.name ?? 'this version'}`}
                      >
                        {busyId === hit.project_id ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                        Remove
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn sm"
                      onClick={() => install(hit)}
                      disabled={busyId === hit.project_id || !target || !compat.compatible}
                      title={
                        !compat.compatible
                          ? compat.notice
                          : target
                            ? `Install into ${target.name}`
                            : 'Install a version first'
                      }
                    >
                      {busyId === hit.project_id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                      {busyId === hit.project_id ? (download ? 'Downloading…' : 'Preparing…') : 'Add'}
                    </button>
                  )
                }
              />
            )
          })}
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
