import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  Boxes,
  Clock,
  Flame,
  Layers,
  Loader2,
  Package,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import type { AppContext } from '../App'
import type { MinecraftVersion } from '../types'
import VersionCard, { hueFor, isPreRelease, typeLabel } from '../components/VersionCard'
import Modal from '../components/Modal'
import heroArt from '../assets/hero.jpg'

const PAGE = 60

type Kind = 'all' | 'release' | 'snapshot' | 'prerelease' | 'historical'
type Collection = 'all' | 'recent' | 'popular' | 'installed'
type Sort = 'newest' | 'oldest'

const KINDS: { key: Kind; label: string }[] = [
  { key: 'all', label: 'All versions' },
  { key: 'release', label: 'Releases' },
  { key: 'snapshot', label: 'Snapshots' },
  { key: 'prerelease', label: 'Pre-releases & RCs' },
  { key: 'historical', label: 'Historical' },
]

const COLLECTIONS: { key: Collection; label: string; icon: typeof Flame }[] = [
  { key: 'all', label: 'Everything', icon: Layers },
  { key: 'recent', label: 'Recently released', icon: Clock },
  { key: 'popular', label: 'Popular', icon: Flame },
  { key: 'installed', label: 'Installed', icon: Package },
]

/** Historically popular Java versions, used for the "Popular" collection. */
const POPULAR = new Set([
  '1.21.4',
  '1.21.1',
  '1.20.6',
  '1.20.1',
  '1.20',
  '1.19.2',
  '1.18.2',
  '1.17.1',
  '1.16.5',
  '1.15.2',
  '1.14.4',
  '1.12.2',
  '1.11.2',
  '1.10.2',
  '1.8.9',
  '1.7.10',
  '1.6.4',
  '1.5.2',
])

export default function Versions({ ctx, query }: { ctx: AppContext; query: string }) {
  const [versions, setVersions] = useState<MinecraftVersion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState<Kind>('all')
  const [collection, setCollection] = useState<Collection>('all')
  const [sort, setSort] = useState<Sort>('newest')
  const [visible, setVisible] = useState(PAGE)
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set())
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [renameId, setRenameId] = useState<string | null>(null)
  const [renameName, setRenameName] = useState('')
  const [renaming, setRenaming] = useState(false)

  const load = async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      const list = await window.nebula.versions.list(force)
      setVersions(list.versions)
      setDownloaded(new Set(list.downloaded ?? []))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the Mojang version manifest.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  useEffect(() => {
    setVisible(PAGE)
  }, [search, kind, collection, sort, query])

  const installedVersions = useMemo(() => {
    const set = new Set<string>()
    for (const instance of ctx.instances) if (instance.installed) set.add(instance.mcVersion)
    return set
  }, [ctx.instances])

  const installingVersions = useMemo(() => {
    const set = new Set<string>()
    for (const instance of ctx.instances) {
      const progress = ctx.states[instance.id]?.progress
      if (progress && progress.stage !== 'Done' && progress.stage !== 'Error') set.add(instance.mcVersion)
    }
    return set
  }, [ctx.instances, ctx.states])

  const instanceFor = (version: string) =>
    ctx.instances.find((entry) => entry.mcVersion === version && entry.installed)

  const filtered = useMemo(() => {
    const term = (search || query).trim().toLowerCase()
    const now = Date.now()
    const recentCutoff = now - 1000 * 60 * 60 * 24 * 365

    let list = versions.filter((version) => {
      if (term && !version.id.toLowerCase().includes(term)) return false
      if (kind === 'release' && version.type !== 'release') return false
      if (kind === 'snapshot' && version.type !== 'snapshot') return false
      if (kind === 'prerelease' && !(version.type === 'snapshot' && isPreRelease(version.id))) return false
      if (kind === 'historical' && !(version.type === 'old_beta' || version.type === 'old_alpha')) return false
      if (collection === 'recent' && new Date(version.releaseTime).getTime() < recentCutoff) return false
      if (collection === 'popular' && !POPULAR.has(version.id)) return false
      if (collection === 'installed' && !installedVersions.has(version.id)) return false
      return true
    })

    list = list.sort((a, b) => {
      const at = new Date(a.releaseTime).getTime()
      const bt = new Date(b.releaseTime).getTime()
      return sort === 'newest' ? bt - at : at - bt
    })

    return list
  }, [versions, search, query, kind, collection, sort, installedVersions])

  const counts = useMemo(() => {
    let releases = 0
    let snapshots = 0
    let historical = 0
    for (const version of versions) {
      if (version.type === 'release') releases++
      else if (version.type === 'snapshot') snapshots++
      else historical++
    }
    return { releases, snapshots, historical }
  }, [versions])

  const openVersion = useCallback(
    (version: MinecraftVersion) => {
      ctx.navigate({ name: 'version', id: version.id })
    },
    [ctx.navigate],
  )

  const installVersion = useCallback(
    (version: MinecraftVersion) => {
      // Always let the player choose the loader (Vanilla, Fabric, Quilt,
      // Forge or NeoForge) before anything is downloaded for a new version.
      ctx.openCreate(version.id)
    },
    [ctx.openCreate],
  )

  const playVersion = useCallback(
    (version: MinecraftVersion) => {
      const instance = ctx.instances.find((entry) => entry.mcVersion === version.id && entry.installed)
      if (instance) ctx.navigate({ name: 'instance', id: instance.id })
    },
    [ctx.instances, ctx.navigate],
  )

  const saveRename = async () => {
    if (!renameId) return
    const name = renameName.trim()
    if (!name) return
    setRenaming(true)
    try {
      await window.nebula.instances.update(renameId, { name })
      await ctx.refresh()
      setRenameId(null)
      ctx.notify('Version renamed', 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not rename that version', 'error')
    } finally {
      setRenaming(false)
    }
  }

  const deleteInstance = async (id: string) => {
    setDeleting(true)
    try {
      await window.nebula.instances.remove(id)
      await ctx.refresh()
      setDeleteId(null)
      ctx.notify('Version deleted from your PC', 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not delete that version', 'error')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="library">
      <div className="library-hero">
        <div className="library-hero-copy">
          <span className="eyebrow">
            <Boxes size={13} /> Minecraft Version Library
          </span>
          <h1>Every Minecraft version, in one place.</h1>
          <p>
            Browse the complete Java Edition manifest — releases, snapshots, pre-releases and the classic Alpha and
            Beta builds. Each version keeps its own mods, worlds and settings.
          </p>
          <div className="library-hero-actions">
            <button className="btn primary" onClick={() => ctx.openCreate()}>
              <Plus size={15} /> New version
            </button>
            <button className="btn ghost" onClick={() => void load(true)} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh manifest
            </button>
          </div>
        </div>

        <div className="library-stats">
          <div className="library-stat">
            <span>Total versions</span>
            <strong>{versions.length.toLocaleString()}</strong>
          </div>
          <div className="library-stat">
            <span>Releases</span>
            <strong>{counts.releases}</strong>
          </div>
          <div className="library-stat">
            <span>Snapshots</span>
            <strong>{counts.snapshots}</strong>
          </div>
          <div className="library-stat">
            <span>Historical</span>
            <strong>{counts.historical}</strong>
          </div>
        </div>
      </div>

      <div className="section-head">
        <h2>Your versions</h2>
        <span className="muted">
          {ctx.instances.length} version{ctx.instances.length === 1 ? '' : 's'}
        </span>
      </div>

      {ctx.instances.length === 0 ? (
        <div className="empty" style={{ marginBottom: 30 }}>
          <Boxes size={22} />
          <strong>No versions yet</strong>
          <span>Download a version below and it will appear here, ready to play.</span>
        </div>
      ) : (
        <div className="instance-grid" style={{ marginBottom: 30 }}>
          {ctx.instances.map((instance) => {
            const progress = ctx.states[instance.id]?.progress
            const installing = progress && progress.stage !== 'Done' && progress.stage !== 'Error'
            return (
              <div
                key={instance.id}
                className="instance-card"
                onClick={() => ctx.navigate({ name: 'instance', id: instance.id })}
              >
                <div className="instance-art" style={{ filter: `hue-rotate(${hueFor(instance.mcVersion)}deg)` }}>
                  <img src={instance.iconUrl ?? heroArt} alt="" />
                  <span className="instance-art-tag">{instance.loader !== 'vanilla' ? instance.loader : 'Vanilla'}</span>
                </div>
                <div className="instance-body">
                  <div className="instance-title-row">
                    <strong>{instance.name}</strong>
                    {instance.installed ? (
                      <span className="badge installed">Ready</span>
                    ) : (
                      <span className="badge">Not installed</span>
                    )}
                  </div>
                  <span className="instance-sub">
                    {instance.mcVersion}
                    {instance.loader !== 'vanilla' ? ` · ${instance.loader}` : ''}
                  </span>
                  {instance.description && <p className="instance-desc">{instance.description}</p>}
                  {installing && (
                    <div className="progress" style={{ marginTop: 8 }}>
                      <i style={{ width: `${Math.round((progress.current / Math.max(progress.total, 1)) * 100)}%` }} />
                    </div>
                  )}
                  <div className="instance-actions">
                    {instance.installed ? (
                      <button
                        className="btn primary sm"
                        onClick={(event) => {
                          event.stopPropagation()
                          ctx.launch(instance.id)
                        }}
                      >
                        <Play size={13} /> Play
                      </button>
                    ) : (
                      <button
                        className="btn sm"
                        onClick={(event) => {
                          event.stopPropagation()
                          ctx.install(instance.id)
                        }}
                      >
                        Install
                      </button>
                    )}
                    <button
                      className="btn ghost sm"
                      onClick={(event) => {
                        event.stopPropagation()
                        ctx.navigate({ name: 'instance', id: instance.id })
                      }}
                    >
                      Manage
                    </button>
                    <button
                      className="btn ghost icon sm"
                      title={`Rename ${instance.name}`}
                      aria-label={`Rename ${instance.name}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        setRenameId(instance.id)
                        setRenameName(instance.name)
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      className="btn danger icon sm"
                      title={`Delete ${instance.name} from your PC`}
                      aria-label={`Delete ${instance.name} from your PC`}
                      onClick={(event) => {
                        event.stopPropagation()
                        setDeleteId(instance.id)
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="section-head">
        <h2>Browse versions</h2>
        <span className="muted">
          {filtered.length.toLocaleString()} shown
          {filtered.length !== versions.length ? ` of ${versions.length.toLocaleString()}` : ''}
        </span>
      </div>

      <div className="library-toolbar">
        <label className="library-search">
          <Search size={15} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search versions — try 1.20.1, 1.8.9 or 23w"
            spellCheck={false}
          />
        </label>

        <div className="library-sort">
          <button
            className={`chip${sort === 'newest' ? ' active' : ''}`}
            onClick={() => setSort('newest')}
          >
            <ArrowDownWideNarrow size={13} /> Newest
          </button>
          <button className={`chip${sort === 'oldest' ? ' active' : ''}`} onClick={() => setSort('oldest')}>
            <ArrowUpWideNarrow size={13} /> Oldest
          </button>
        </div>
      </div>

      <div className="chip-row" style={{ marginBottom: 10 }}>
        {COLLECTIONS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            className={`chip${collection === key ? ' active' : ''}`}
            onClick={() => setCollection(key)}
          >
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>

      <div className="chip-row" style={{ marginBottom: 22 }}>
        {KINDS.map(({ key, label }) => (
          <button key={key} className={`chip${kind === key ? ' active' : ''}`} onClick={() => setKind(key)}>
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="install-panel" style={{ borderColor: 'rgba(248,113,113,.4)', marginBottom: 20 }}>
          <strong>Could not load the version manifest</strong>
          <span>{error}</span>
          <button className="btn sm" onClick={() => void load(true)}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="versions-grid">
          {Array.from({ length: 12 }).map((_, index) => (
            <div key={index} className="skeleton version-skeleton" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <Sparkles size={22} />
          <strong>No versions match those filters</strong>
          <span>Try clearing the search or switching to “All versions”.</span>
          <button
            className="btn sm"
            onClick={() => {
              setSearch('')
              setKind('all')
              setCollection('all')
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <>
          <div className="versions-grid">
            {filtered.slice(0, visible).map((version) => (
              <VersionCard
                key={version.id}
                version={version}
                installed={installedVersions.has(version.id)}
                downloaded={downloaded.has(version.id)}
                busy={installingVersions.has(version.id)}
                onOpen={openVersion}
                onInstall={installVersion}
                onPlay={playVersion}
              />
            ))}
          </div>

          {visible < filtered.length && (
            <div className="load-more">
              <button className="btn" onClick={() => setVisible((value) => value + PAGE)}>
                Show more versions
                <span className="muted">
                  {Math.min(PAGE, filtered.length - visible)} of {filtered.length - visible}
                </span>
              </button>
            </div>
          )}
        </>
      )}

      <p className="library-footnote">
        Version data comes from the official Mojang version manifest. {typeLabel('release')} builds are stable;
        snapshots and pre-releases may be unstable.
      </p>

      {renameId && (
        <Modal
          title="Rename version"
          subtitle="This name only appears in the launcher — the game files and version stay the same."
          onClose={() => {
            if (!renaming) setRenameId(null)
          }}
          width={460}
          footer={
            <>
              <button className="btn ghost" onClick={() => setRenameId(null)} disabled={renaming}>
                Cancel
              </button>
              <button className="btn primary" onClick={() => void saveRename()} disabled={renaming || !renameName.trim()}>
                {renaming ? <Loader2 size={14} className="spin" /> : <Pencil size={13} />}
                Save name
              </button>
            </>
          }
        >
          <div className="field">
            <label>Name</label>
            <input
              className="input"
              autoFocus
              value={renameName}
              onChange={(event) => setRenameName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void saveRename()
              }}
              placeholder="Minecraft 1.21.4"
            />
          </div>
        </Modal>
      )}

      {deleteId && (
        <Modal
          title={`Delete ${ctx.instances.find((entry) => entry.id === deleteId)?.name ?? 'this version'}?`}
          subtitle="The whole version folder — worlds, mods, resource packs, configs and backups — is permanently removed from your PC and from this launcher."
          onClose={() => {
            if (!deleting) setDeleteId(null)
          }}
          width={480}
          footer={
            <>
              <button className="btn ghost" onClick={() => setDeleteId(null)} disabled={deleting}>
                Cancel
              </button>
              <button className="btn danger" onClick={() => void deleteInstance(deleteId)} disabled={deleting}>
                {deleting ? <Loader2 size={14} className="spin" /> : <Trash2 size={13} />}
                Delete version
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
