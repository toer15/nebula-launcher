import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Boxes,
  Camera,
  Check,
  Coffee,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCog,
  FileText,
  FolderOpen,
  Gauge,
  Globe,
  HardDrive,
  Info,
  Layers,
  Loader2,
  Package,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react'
import type { AppContext } from '../App'
import type {
  BackupSummary,
  ConfigSummary,
  ContentKind,
  InstalledContent,
  Instance,
  InstanceStats,
  JavaRuntime,
  LogSummary,
  ScreenshotSummary,
  WorldSummary,
} from '../types'
import heroArt from '../assets/hero.jpg'
import Modal from '../components/Modal'
import { hueFor } from '../components/VersionCard'
import { installedContentCompatibility } from '../lib/compat'

const TABS = [
  { key: 'overview', label: 'Overview', icon: Gauge },
  { key: 'mods', label: 'Mods', icon: Puzzle },
  { key: 'resourcepacks', label: 'Resource Packs', icon: Package },
  { key: 'shaders', label: 'Shader Packs', icon: Sparkles },
  { key: 'datapacks', label: 'Data Packs', icon: Database },
  { key: 'modpacks', label: 'Modpacks', icon: Boxes },
  { key: 'worlds', label: 'Worlds', icon: Globe },
  { key: 'configs', label: 'Configurations', icon: FileCog },
  { key: 'backups', label: 'Backups', icon: Archive },
  { key: 'screenshots', label: 'Screenshots', icon: Camera },
  { key: 'performance', label: 'Performance', icon: Zap },
  { key: 'version', label: 'Version & Loader', icon: Layers },
  { key: 'logs', label: 'Logs & Diagnostics', icon: ScrollText },
  { key: 'java', label: 'Java', icon: Coffee },
  { key: 'settings', label: 'Version Settings', icon: Settings },
] as const

type TabKey = (typeof TABS)[number]['key']
type InstallableKind = 'mod' | 'resourcepack' | 'shader' | 'datapack'

const CONTENT_COPY: Record<string, { title: string; blurb: string; empty: string }> = {
  mods: {
    title: 'Mods',
    blurb: 'Gameplay mods loaded by this version only. Toggle a mod off to keep it installed but disabled.',
    empty: 'No mods yet. Browse Modrinth or drop a .jar into this version’s mods folder.',
  },
  resourcepacks: {
    title: 'Resource Packs',
    blurb: 'Textures, sounds and language packs. Enabled packs are applied in the order shown below.',
    empty: 'No resource packs yet. Import a .zip or install one from Modrinth.',
  },
  shaders: {
    title: 'Shader Packs',
    blurb: 'Shader bundles for Iris or OptiFine. Each version keeps its own shaderpacks folder.',
    empty: 'No shader packs yet. Install Iris and a shader pack to get started.',
  },
  datapacks: {
    title: 'Data Packs',
    blurb: 'Data packs live inside a world. Pick a world below to install or import into it.',
    empty: 'No data packs yet. Choose a world, then import a .zip data pack.',
  },
}

function bytes(n?: number) {
  if (!n) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = n
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`
}

function dateAt(ms?: number) {
  if (!ms) return '—'
  return new Date(ms).toLocaleString()
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`
}

function relative(ms?: number) {
  if (!ms) return 'never'
  const diff = Date.now() - ms
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`
  return `${Math.round(diff / 86_400_000)}d ago`
}

/** Java major version the game itself expects for this Minecraft release. */
function requiredJava(mcVersion: string) {
  const match = mcVersion.match(/^1\.(\d+)(?:\.(\d+))?/)
  if (!match) return 21
  const minor = Number(match[1])
  const patch = Number(match[2] ?? 0)
  if (minor > 20) return 21
  if (minor === 20) return patch >= 5 ? 21 : 17
  if (minor >= 18) return 17
  if (minor === 17) return 16
  return 8
}

export default function InstanceDetail({ ctx, id }: { ctx: AppContext; id: string }) {
  const instance = ctx.instances.find((entry) => entry.id === id)
  const state = ctx.states[id]

  const [tab, setTab] = useState<TabKey>('overview')
  const [draft, setDraft] = useState<Instance | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [copyOpen, setCopyOpen] = useState(false)
  const [copyFrom, setCopyFrom] = useState('')

  const [content, setContent] = useState<InstalledContent[]>([])
  const [stats, setStats] = useState<InstanceStats | null>(null)
  const [worlds, setWorlds] = useState<WorldSummary[]>([])
  const [backups, setBackups] = useState<BackupSummary[]>([])
  const [shots, setShots] = useState<ScreenshotSummary[]>([])
  const [configs, setConfigs] = useState<ConfigSummary[]>([])
  const [logs, setLogs] = useState<LogSummary[]>([])
  const [runtimes, setRuntimes] = useState<JavaRuntime[]>([])
  const [packOrder, setPackOrder] = useState<string[]>([])
  const enrichSeq = useRef(0)
  const enrichTimer = useRef<number | null>(null)

  const [selectedConfig, setSelectedConfig] = useState<ConfigSummary | null>(null)
  const [configText, setConfigText] = useState('')
  const [selectedLog, setSelectedLog] = useState<LogSummary | null>(null)
  const [logText, setLogText] = useState('')
  const [shotPreview, setShotPreview] = useState<ScreenshotSummary | null>(null)
  const [backupName, setBackupName] = useState('')
  const [backupMods, setBackupMods] = useState(false)
  const [backupPacks, setBackupPacks] = useState(false)
  const [datapackWorld, setDatapackWorld] = useState('')
  const [javaBusy, setJavaBusy] = useState(false)
  const [javaProgress, setJavaProgress] = useState<{ percent: number; detail: string } | null>(null)
  const [confirm, setConfirm] = useState<{
    title: string
    body: string
    label: string
    action: () => Promise<void>
  } | null>(null)

  const loadContent = async () => {
    const seq = ++enrichSeq.current
    try {
      const list = await window.nebula.content.list(id)
      if (seq !== enrichSeq.current) return
      setContent(list)
      // Existing installs may predate stored compatibility metadata. Fill it
      // in after the page has painted and the click has been handled.
      if (enrichTimer.current != null) window.clearTimeout(enrichTimer.current)
      enrichTimer.current = window.setTimeout(async () => {
        enrichTimer.current = null
        if (seq !== enrichSeq.current) return
        const enriched = await window.nebula.content.enrich(id).catch(() => null)
        if (enriched && seq === enrichSeq.current) setContent(enriched)
      }, 160)
    } catch {
      if (seq === enrichSeq.current) setContent([])
    }
  }
  const loadStats = async () => {
    try {
      setStats(await window.nebula.instances.stats(id))
    } catch {
      setStats(null)
    }
  }
  const loadWorlds = async () => {
    try {
      const list = await window.nebula.worlds.list(id)
      setWorlds(list)
      setDatapackWorld((current) =>
        current && list.some((world) => world.folder === current) ? current : list[0]?.folder ?? '',
      )
    } catch {
      setWorlds([])
    }
  }
  const loadBackups = async () => {
    try {
      setBackups(await window.nebula.backups.list(id))
    } catch {
      setBackups([])
    }
  }
  const loadShots = async () => {
    try {
      setShots(await window.nebula.screenshots.list(id))
    } catch {
      setShots([])
    }
  }
  const loadConfigs = async () => {
    try {
      const list = await window.nebula.configs.list(id)
      setConfigs(list)
      setSelectedConfig((current) => current ?? list[0] ?? null)
    } catch {
      setConfigs([])
    }
  }
  const loadLogs = async () => {
    try {
      const list = await window.nebula.logs.list(id)
      setLogs(list)
      setSelectedLog((current) => current ?? list[0] ?? null)
    } catch {
      setLogs([])
    }
  }
  const loadPacks = async () => {
    try {
      setPackOrder(await window.nebula.resourcepacks.list(id))
    } catch {
      setPackOrder([])
    }
  }

  useEffect(() => {
    if (instance) setDraft(instance)
  }, [instance?.id, instance?.name, instance?.memoryMb, instance?.jvmArgs, instance?.javaPath, instance?.description])

  useEffect(() => {
    void loadContent()
    // Let the page paint before kicking off the disk-size walk. Worlds are
    // loaded by the tab that shows them, not during instance navigation.
    const statsTimer = window.setTimeout(() => void loadStats(), 80)
    return () => {
      window.clearTimeout(statsTimer)
      enrichSeq.current += 1
      if (enrichTimer.current != null) {
        window.clearTimeout(enrichTimer.current)
        enrichTimer.current = null
      }
    }
  }, [id, instance?.installed])

  // A Java runtime installed from the global banner must unlock Play here too.
  useEffect(() => {
    if (ctx.info?.javaRuntimes?.length) {
      setRuntimes(ctx.info.javaRuntimes)
      return
    }
    let cancelled = false
    window.nebula.java
      .list()
      .then((list) => {
        if (!cancelled) setRuntimes(list)
      })
      .catch(() => {
        if (!cancelled) setRuntimes([])
      })
    return () => {
      cancelled = true
    }
  }, [ctx.info?.javaRuntimes])

  useEffect(() => {
    if (!instance) return
    if (tab === 'backups') void loadBackups()
    if (tab === 'screenshots') void loadShots()
    if (tab === 'configs') void loadConfigs()
    if (tab === 'logs') void loadLogs()
    if (tab === 'resourcepacks') void loadPacks()
    if (tab === 'datapacks') void loadWorlds()
    if (tab === 'worlds') void loadWorlds()
  }, [tab, id])

  useEffect(() => {
    if (tab === 'configs' && selectedConfig && !configText) {
      window.nebula.configs
        .read(id, selectedConfig.relative)
        .then(setConfigText)
        .catch(() => setConfigText(''))
    }
  }, [tab, selectedConfig?.relative])

  useEffect(() => {
    if (tab === 'logs' && selectedLog && !logText) {
      window.nebula.logs
        .read(id, selectedLog.name)
        .then((data) => setLogText(data.text))
        .catch((err) => setLogText(err?.message ?? 'Could not read this log.'))
    }
  }, [tab, selectedLog?.name])

  useEffect(() => {
    return window.nebula.java.onProgress((payload) => {
      if (payload.error) {
        setJavaProgress(null)
        setJavaBusy(false)
        return
      }
      setJavaProgress({ percent: payload.percent, detail: payload.detail })
    })
  }, [])

  const counts = useMemo(
    () => ({
      mod: content.filter((entry) => entry.kind === 'mod').length,
      resourcepack: content.filter((entry) => entry.kind === 'resourcepack').length,
      shader: content.filter((entry) => entry.kind === 'shader').length,
      datapack: content.filter((entry) => entry.kind === 'datapack').length,
    }),
    [content],
  )

  if (!instance) {
    return (
      <div className="empty">
        <b>Version not found</b>
        <span>It may have been deleted.</span>
        <button className="btn sm" onClick={() => ctx.navigate({ name: 'versions' })}>
          Back to versions
        </button>
      </div>
    )
  }

  const progress = state?.progress
  const installing = Boolean(progress && progress.stage !== 'Done' && progress.stage !== 'Error')
  const percent = progress ? Math.min(100, Math.round((progress.current / Math.max(progress.total, 1)) * 100)) : 0
  const required = requiredJava(instance.mcVersion)
  const activeJava = runtimes.find((runtime) => runtime.major === required) ?? runtimes[0]
  const javaReady = Boolean(activeJava && activeJava.major === required)
  const tabCounts: Partial<Record<TabKey, number | undefined>> = {
    mods: stats?.mods ?? counts.mod,
    resourcepacks: stats?.resourcePacks ?? counts.resourcepack,
    shaders: stats?.shaders ?? counts.shader,
    datapacks: stats?.datapacks ?? counts.datapack,
    worlds: stats?.worlds ?? worlds.length,
    backups: stats?.backups ?? backups.length,
    screenshots: stats?.screenshots ?? shots.length,
  }

  const act = async (label: string, run: () => Promise<void>) => {
    setBusy(label)
    try {
      await run()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Something went wrong', 'error')
    } finally {
      setBusy(null)
    }
  }

  const addContent = (kind: InstallableKind) => {
    ctx.navigate({
      name: 'modrinth',
      kind,
      targetInstanceId: id,
      targetWorld: kind === 'datapack' ? datapackWorld || undefined : undefined,
    })
  }

  const copyEverything = () =>
    act('copy-all', async () => {
      if (!copyFrom) {
        ctx.notify('Pick a version to copy from', 'error')
        return
      }
      const count = await window.nebula.instances.copyContent(copyFrom, id)
      await loadContent()
      await loadStats()
      setCopyOpen(false)
      ctx.notify(
        count > 0
          ? `Added ${count} item${count === 1 ? '' : 's'} from ${ctx.instances.find((entry) => entry.id === copyFrom)?.name ?? 'that version'}`
          : 'That version had nothing new to add',
        count > 0 ? 'success' : 'info',
      )
    })

  const importContent = (kind: InstallableKind) =>
    act(`import-${kind}`, async () => {
      const imported = await window.nebula.content.importFile(
        id,
        kind,
        kind === 'datapack' ? datapackWorld || undefined : undefined,
      )
      if (imported.length === 0) return
      await loadContent()
      await loadStats()
      ctx.notify(`Imported ${imported.length} file${imported.length === 1 ? '' : 's'}`, 'success')
    })

  const removeContent = (item: InstalledContent) =>
    setConfirm({
      title: `Remove ${item.title}?`,
      body: `This deletes ${item.file} from the version’s ${item.kind === 'mod' ? 'mods' : item.kind === 'shader' ? 'shaderpacks' : item.kind === 'resourcepack' ? 'resourcepacks' : 'data pack'} folder. It can be installed again at any time.`,
      label: 'Remove',
      action: async () => {
        await window.nebula.content.remove(id, item.file, item.world)
        await loadContent()
        await loadStats()
        ctx.notify(`${item.title} removed`, 'success')
      },
    })

  const saveSettings = () =>
    act('save', async () => {
      if (!draft) return
      await window.nebula.instances.update(id, {
        name: draft.name,
        description: draft.description,
        memoryMb: draft.memoryMb,
        jvmArgs: draft.jvmArgs,
        javaPath: draft.javaPath,
      })
      await ctx.refresh()
      ctx.notify('Version settings saved', 'success')
    })

  const installVersion = () =>
    act('reinstall', async () => {
      await ctx.install(id)
    })

  const createBackup = () =>
    act('backup', async () => {
      const created = await window.nebula.backups.create(id, {
        name: backupName.trim() || undefined,
        includeMods: backupMods,
        includeResourcePacks: backupPacks,
      })
      await loadBackups()
      await loadStats()
      setBackupName('')
      ctx.notify(`Backup “${created.name}” created`, 'success')
    })

  const installJava = async () => {
    setJavaBusy(true)
    setJavaProgress({ percent: 1, detail: `Downloading Java ${required}…` })
    try {
      await window.nebula.java.download(required)
      setRuntimes(await window.nebula.java.list())
      await ctx.refreshInfo()
      await ctx.refreshDownloads()
      ctx.notify(`Java ${required} is ready`, 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Java download failed', 'error')
    } finally {
      setJavaBusy(false)
      setJavaProgress(null)
    }
  }

  const filteredContent = (kind: ContentKind) => {
    const term = search.trim().toLowerCase()
    return content.filter(
      (item) => item.kind === kind && (!term || item.title.toLowerCase().includes(term) || item.file.toLowerCase().includes(term)),
    )
  }

  const renderContentTab = (kind: InstallableKind) => {
    const copy = CONTENT_COPY[kind === 'mod' ? 'mods' : kind === 'resourcepack' ? 'resourcepacks' : kind === 'shader' ? 'shaders' : 'datapacks']
    const items = filteredContent(kind)
    const incompatible = items.filter(
      (item) => installedContentCompatibility(instance, item).status === 'incompatible',
    )
    return (
      <div className="tab-panel">
        <div className="panel-head">
          <div>
            <h2>{copy.title}</h2>
            <p>{copy.blurb}</p>
          </div>
          <div className="panel-actions">
            {kind === 'datapack' && (
              <select className="select" value={datapackWorld} onChange={(event) => setDatapackWorld(event.target.value)}>
                <option value="">Most recent world</option>
                {worlds.map((world) => (
                  <option key={world.folder} value={world.folder}>
                    World · {world.name}
                  </option>
                ))}
              </select>
            )}
            <button className="btn ghost sm" onClick={() => importContent(kind)} disabled={busy !== null}>
              {busy === `import-${kind}` ? <Loader2 size={13} className="spin" /> : <Upload size={13} />} Import file
            </button>
            <button className="btn ghost sm" onClick={() => window.nebula.content.openFolder(id, kind)}>
              <FolderOpen size={13} /> Open folder
            </button>
            <button
              className="btn ghost sm"
              onClick={() => setCopyOpen(true)}
              disabled={ctx.instances.length <= 1}
              title="Copy every mod, resource pack, shader and data pack from another version into this one"
            >
              <Copy size={13} /> Add everything you had
            </button>
            <button className="btn primary sm" onClick={() => addContent(kind)}>
              <Plus size={13} /> Add from Modrinth
            </button>
          </div>
        </div>

        {incompatible.length > 0 && (
          <div className="card compat-warning">
            <ShieldAlert size={17} />
            <div>
              <b>
                {plural(incompatible.length, 'item is', 'items are')} not compatible with{' '}
                {instance.mcVersion}
                {instance.loader !== 'vanilla' ? ` ${instance.loader}` : ''}
              </b>
              <span>
                They are greyed out below. Each row lists the Minecraft versions that build supports — disable or
                remove it, or switch this version to one of those releases.
              </span>
            </div>
          </div>
        )}

        {kind === 'resourcepack' && packOrder.length > 0 && (
          <div className="card order-card">
            <div className="order-head">
              <div>
                <b>Load order</b>
                <span>Applied top to bottom in-game — the first pack wins conflicts.</span>
              </div>
              <button className="btn ghost sm" onClick={() => void loadPacks()}>
                <RefreshCw size={12} /> Refresh
              </button>
            </div>
            {packOrder.map((pack, index) => (
              <div key={pack} className="order-row">
                <span className="order-index">{index + 1}</span>
                <span className="order-name">{pack}</span>
                <button
                  className="icon-btn"
                  title="Move up"
                  disabled={index === 0}
                  onClick={async () => {
                    const next = [...packOrder]
                    ;[next[index - 1], next[index]] = [next[index], next[index - 1]]
                    setPackOrder(next)
                    await window.nebula.resourcepacks.order(id, next)
                  }}
                >
                  ↑
                </button>
                <button
                  className="icon-btn"
                  title="Move down"
                  disabled={index === packOrder.length - 1}
                  onClick={async () => {
                    const next = [...packOrder]
                    ;[next[index + 1], next[index]] = [next[index], next[index + 1]]
                    setPackOrder(next)
                    await window.nebula.resourcepacks.order(id, next)
                  }}
                >
                  ↓
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="tab-toolbar">
          <label className="library-search">
            <Search size={14} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Filter ${copy.title.toLowerCase()}…`}
              spellCheck={false}
            />
          </label>
          <span className="muted">{items.length} installed</span>
        </div>

        {items.length === 0 ? (
          <div className="empty">
            <Boxes size={22} />
            <b>Nothing here yet</b>
            <span>{copy.empty}</span>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn sm" onClick={() => importContent(kind)}>
                <Upload size={12} /> Import file
              </button>
              <button className="btn primary sm" onClick={() => addContent(kind)}>
                Browse {copy.title}
              </button>
            </div>
          </div>
        ) : (
          <div className="list">
            {items.map((item) => {
              const compat = installedContentCompatibility(instance, item)
              const notCompatible = compat.status === 'incompatible'
              return (
                <div
                  key={`${item.world ?? ''}-${item.file}`}
                  className={`list-row content-row${notCompatible ? ' incompatible' : ''}`}
                >
                  {item.iconUrl ? (
                    <img src={item.iconUrl} alt="" loading="lazy" />
                  ) : (
                    <div className="icon-fallback">
                      {item.kind === 'mod' ? (
                        <Puzzle size={15} />
                      ) : item.kind === 'resourcepack' ? (
                        <Package size={15} />
                      ) : item.kind === 'shader' ? (
                        <Sparkles size={15} />
                      ) : (
                        <Database size={15} />
                      )}
                    </div>
                  )}
                  <div className="info">
                    <b title={item.title}>{item.title}</b>
                    <span>
                      {item.versionName} · {item.file}
                      {item.world ? ` · world ${item.world}` : ''}
                    </span>
                    <span className={`compat-line ${compat.status}`} title={compat.title}>
                      {notCompatible ? (
                        <AlertTriangle size={11} />
                      ) : compat.status === 'compatible' ? (
                        <Check size={11} />
                      ) : (
                        <Info size={11} />
                      )}
                      {compat.detail}
                    </span>
                  </div>
                  {notCompatible && (
                    <span className="badge incompat" title={compat.notice}>
                      Incompatible
                    </span>
                  )}
                  <span className={`badge${item.enabled ? ' installed' : ''}`}>
                    {item.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                  <button
                    className={`toggle${item.enabled ? ' on' : ''}`}
                    disabled={notCompatible && !item.enabled}
                    title={
                      notCompatible
                        ? compat.notice ?? 'This build does not support this Minecraft version'
                        : item.enabled
                          ? 'Disable'
                          : 'Enable'
                    }
                    onClick={() =>
                      act(`toggle-${item.file}`, async () => {
                        await window.nebula.content.toggle(id, item.file, item.world)
                        await loadContent()
                      })
                    }
                  />
                  <button className="btn danger sm" title="Remove from this version" onClick={() => removeContent(item)}>
                    <Trash2 size={13} /> Remove
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="instance-workspace">
      <button className="btn ghost sm" onClick={() => ctx.navigate({ name: 'versions' })} style={{ marginBottom: 14 }}>
        <ArrowLeft size={13} /> Version library
      </button>

      <div className="detail-hero">
        <img
          src={instance.iconUrl ?? heroArt}
          alt=""
          style={{ filter: `hue-rotate(${hueFor(instance.mcVersion)}deg)` }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
            <span className="badge loader">{instance.mcVersion}</span>
            {instance.loader !== 'vanilla' && <span className="badge installed">{instance.loader}</span>}
            {instance.loaderVersion && <span className="badge">{instance.loaderVersion}</span>}
            {instance.modpack && <span className="badge release">Modpack</span>}
            {instance.installed ? <span className="badge installed">Ready</span> : <span className="badge">Not installed</span>}
          </div>
          <h1 style={{ margin: '0 0 6px', fontSize: 26, letterSpacing: '-0.02em' }}>{instance.name}</h1>
          <p className="instance-hero-sub">
            {instance.description ||
              `${plural(counts.mod, 'mod')} · ${plural(counts.resourcepack, 'resource pack')} · ${plural(counts.shader, 'shader')}`}
          </p>
          <div className="instance-hero-stats">
            <span>
              <HardDrive size={12} /> {bytes(stats?.diskBytes)}
            </span>
            <span>
              <Play size={12} /> {Math.round((instance.playTimeMs ?? 0) / 60000)} min played
            </span>
            <span>
              <Globe size={12} /> {stats?.worlds ?? worlds.length} worlds
            </span>
            <span>
              <Coffee size={12} /> Java {activeJava?.major ?? required}
            </span>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn ghost" onClick={() => window.nebula.instances.openFolder(id)}>
            <FolderOpen size={14} /> Open folder
          </button>
          {instance.installed ? (
            state?.running ? (
              <button className="btn danger" onClick={() => ctx.stop(id)}>
                <Square size={13} /> Stop
              </button>
            ) : (
              <button className="btn primary lg" onClick={() => ctx.launch(id)} disabled={!activeJava}>
                <Play size={15} /> Play
              </button>
            )
          ) : (
            <button className="btn primary lg" onClick={() => ctx.install(id)} disabled={installing}>
              {installing ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
              {installing ? 'Installing…' : 'Install'}
            </button>
          )}
        </div>
      </div>

      {progress && installing && (
        <div className="install-panel">
          <div className="row" style={{ marginBottom: 8 }}>
            <b style={{ fontSize: 13 }}>{progress.stage}</b>
            <span style={{ marginLeft: 'auto', fontSize: 11.5, color: 'var(--muted)' }}>
              {progress.detail ? `${progress.detail} · ` : ''}
              {percent}%
            </span>
          </div>
          <div className={`progress${progress.current === 0 ? ' indeterminate' : ''}`}>
            <i style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}

      <div className="tabs tab-scroll" role="tablist">
        {TABS.map((entry) => {
          const Icon = entry.icon
          const count = tabCounts[entry.key]
          return (
            <button
              key={entry.key}
              role="tab"
              aria-selected={tab === entry.key}
              className={`tab${tab === entry.key ? ' active' : ''}`}
              onClick={() => setTab(entry.key)}
            >
              <Icon size={13} />
              {entry.label}
              {count ? <span className="count">{count}</span> : null}
            </button>
          )
        })}
      </div>

      {tab === 'overview' && (
        <div className="tab-panel">
          <div className="stat-tiles">
            <button className="stat-tile" onClick={() => setTab('mods')}>
              <Puzzle size={16} />
              <b>{counts.mod}</b>
              <span>Mods</span>
            </button>
            <button className="stat-tile" onClick={() => setTab('resourcepacks')}>
              <Package size={16} />
              <b>{counts.resourcepack}</b>
              <span>Resource packs</span>
            </button>
            <button className="stat-tile" onClick={() => setTab('worlds')}>
              <Globe size={16} />
              <b>{stats?.worlds ?? worlds.length}</b>
              <span>Worlds</span>
            </button>
            <button className="stat-tile" onClick={() => setTab('backups')}>
              <Archive size={16} />
              <b>{stats?.backups ?? backups.length}</b>
              <span>Backups</span>
            </button>
            <button className="stat-tile" onClick={() => setTab('screenshots')}>
              <Camera size={16} />
              <b>{stats?.screenshots ?? shots.length}</b>
              <span>Screenshots</span>
            </button>
            <button className="stat-tile" onClick={() => setTab('performance')}>
              <HardDrive size={16} />
              <b>{bytes(stats?.diskBytes)}</b>
              <span>On disk</span>
            </button>
          </div>

          {instance.modpack && (
            <div className="card modpack-banner">
              <div className="modpack-banner-icon">
                {instance.modpack.iconUrl ? <img src={instance.modpack.iconUrl} alt="" /> : <Boxes size={20} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{instance.modpack.title}</b>
                <span>
                  Installed as a {instance.modpack.provider ?? 'modrinth'} modpack · {instance.mcVersion}
                  {instance.loader !== 'vanilla' ? ` · ${instance.loader}` : ''}
                </span>
              </div>
              <button
                className="btn sm"
                onClick={() => {
                  if (instance.modpack?.provider === 'curseforge') {
                    ctx.navigate({ name: 'curseforgeProject', id: Number(instance.modpack.projectId), kind: 'modpack' })
                  } else {
                    ctx.openProject(instance.modpack!.projectId, 'modpack')
                  }
                }}
              >
                <ExternalLink size={12} /> View pack
              </button>
              <button className="btn ghost sm" onClick={() => setTab('modpacks')}>
                Manage
              </button>
            </div>
          )}

          <div className="grid-2">
            <div className="card">
              <div className="card-head">
                <h3>Version</h3>
                <span className="badge">{instance.installed ? 'Installed' : 'Setup pending'}</span>
              </div>
              <div className="kv">
                <span>Minecraft</span>
                <b>{instance.mcVersion}</b>
              </div>
              <div className="kv">
                <span>Loader</span>
                <b>{instance.loader === 'vanilla' ? 'Vanilla' : `${instance.loader} ${instance.loaderVersion ?? ''}`}</b>
              </div>
              <div className="kv">
                <span>Memory</span>
                <b>{instance.memoryMb} MB</b>
              </div>
              <div className="kv">
                <span>Java</span>
                <b>
                  {activeJava ? `${activeJava.major} · ${activeJava.source}` : `Java ${required} required`}
                </b>
              </div>
              <div className="kv">
                <span>Created</span>
                <b>{dateAt(instance.createdAt)}</b>
              </div>
              <div className="kv">
                <span>Last played</span>
                <b>{relative(instance.lastPlayed)}</b>
              </div>
              <div className="row" style={{ gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
                <button className="btn ghost sm" onClick={() => setTab('version')}>
                  <Layers size={12} /> Version & loader
                </button>
                {!javaReady && (
                  <button className="btn sm" onClick={() => setTab('java')}>
                    <Coffee size={12} /> Get Java
                  </button>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <h3>Quick actions</h3>
              </div>
              <div className="quick-actions">
                <button
                  className="btn"
                  onClick={() =>
                    act('dup', async () => {
                      const copy = await window.nebula.instances.duplicate(id)
                      await ctx.refresh()
                      if (copy) ctx.navigate({ name: 'instance', id: copy.id })
                      ctx.notify('Version duplicated', 'success')
                    })
                  }
                  disabled={busy !== null}
                >
                  {busy === 'dup' ? <Loader2 size={13} className="spin" /> : <Copy size={13} />} Duplicate version
                </button>
                <button className="btn" onClick={() => setTab('backups')}>
                  <Archive size={13} /> Create a backup
                </button>
                <button
                  className="btn"
                  onClick={() =>
                    act('export', async () => {
                      const file = await window.nebula.instances.export(id)
                      if (file) ctx.notify(`Exported to ${file}`, 'success')
                    })
                  }
                  disabled={busy !== null}
                >
                  {busy === 'export' ? <Loader2 size={13} className="spin" /> : <Download size={13} />} Export version
                </button>
                <button className="btn" onClick={() => setTab('configs')}>
                  <FileCog size={13} /> Edit configurations
                </button>
                <button className="btn" onClick={() => setTab('logs')}>
                  <ScrollText size={13} /> Open logs
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Launch log</h3>
              <span className="muted">Live output from this version’s game process</span>
            </div>
            <div className="log">
              {state?.logs?.length ? state.logs.slice(-80).join('\n') : 'No output yet — press Play to launch.'}
            </div>
          </div>
        </div>
      )}

      {(tab === 'mods' || tab === 'resourcepacks' || tab === 'shaders' || tab === 'datapacks') &&
        renderContentTab(tab === 'mods' ? 'mod' : tab === 'resourcepacks' ? 'resourcepack' : tab === 'shaders' ? 'shader' : 'datapack')}

      {tab === 'modpacks' && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Modpacks</h2>
              <p>Modpacks bundle a curated set of mods, configs and worlds into one installable version.</p>
            </div>
            <button className="btn primary sm" onClick={() => ctx.navigate({ name: 'modpacks' })}>
              <Plus size={13} /> Browse modpacks
            </button>
          </div>

          {instance.modpack ? (
            <div className="card modpack-detail">
              <div className="modpack-banner-icon large">
                {instance.modpack.iconUrl ? <img src={instance.modpack.iconUrl} alt="" /> : <Boxes size={26} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h3 style={{ margin: '0 0 4px' }}>{instance.modpack.title}</h3>
                <span className="muted">
                  {instance.modpack.provider ?? 'modrinth'} · project {instance.modpack.projectId} · version{' '}
                  {instance.modpack.versionId}
                </span>
                <div className="modpack-facts">
                  <div>
                    <span>Minecraft</span>
                    <b>{instance.mcVersion}</b>
                  </div>
                  <div>
                    <span>Loader</span>
                    <b>{instance.loader}</b>
                  </div>
                  <div>
                    <span>Mods</span>
                    <b>{counts.mod}</b>
                  </div>
                  <div>
                    <span>Installed</span>
                    <b>{instance.installed ? 'Yes' : 'No'}</b>
                  </div>
                </div>
              </div>
              <div className="stack" style={{ gap: 8, minWidth: 190 }}>
                <button
                  className="btn sm"
                  onClick={() => {
                    if (instance.modpack?.provider === 'curseforge') {
                      ctx.navigate({ name: 'curseforgeProject', id: Number(instance.modpack.projectId), kind: 'modpack' })
                    } else {
                      ctx.openProject(instance.modpack!.projectId, 'modpack')
                    }
                  }}
                >
                  <ExternalLink size={12} /> Open pack page
                </button>
                <button className="btn ghost sm" onClick={() => setTab('mods')}>
                  <Puzzle size={12} /> Manage {counts.mod} mods
                </button>
                <button className="btn ghost sm" onClick={() => setTab('backups')}>
                  <Archive size={12} /> Back up this pack
                </button>
              </div>
            </div>
          ) : (
            <div className="empty">
              <Boxes size={22} />
              <b>This is a manually built version</b>
              <span>
                It was created from a Minecraft version rather than a modpack, so there is no pack manifest to manage.
                Browse modpacks to create a one-click instance.
              </span>
              <button className="btn sm" onClick={() => ctx.navigate({ name: 'modpacks' })}>
                Browse modpacks
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'worlds' && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Worlds</h2>
              <p>Every save lives inside this version, so different versions and modpacks never share worlds.</p>
            </div>
            <div className="panel-actions">
              <button className="btn ghost sm" onClick={() => window.nebula.instances.openFolder(id, 'saves')}>
                <FolderOpen size={13} /> Open saves
              </button>
              <button className="btn ghost sm" onClick={() => void loadWorlds()}>
                <RefreshCw size={13} /> Refresh
              </button>
              <button
                className="btn primary sm"
                onClick={() =>
                  act('import-world', async () => {
                    const imported = await window.nebula.worlds.import(id)
                    await loadWorlds()
                    await loadStats()
                    if (imported) ctx.notify(`Imported ${imported.name}`, 'success')
                  })
                }
                disabled={busy !== null}
              >
                {busy === 'import-world' ? <Loader2 size={13} className="spin" /> : <Upload size={13} />} Import world
              </button>
            </div>
          </div>

          {worlds.length === 0 ? (
            <div className="empty">
              <Globe size={22} />
              <b>No worlds yet</b>
              <span>Launch the game and create a world, or import an existing world as a .zip.</span>
              <button className="btn sm" onClick={() => void loadWorlds()}>
                Refresh
              </button>
            </div>
          ) : (
            <div className="world-grid">
              {worlds.map((world) => (
                <div key={world.folder} className="world-card">
                  <div className="world-art">
                    {world.iconUrl ? <img src={world.iconUrl} alt="" /> : <Globe size={24} />}
                    {world.hardcore && <span className="badge danger">Hardcore</span>}
                  </div>
                  <div className="world-body">
                    <b>{world.name}</b>
                    <span className="world-folder">{world.folder}</span>
                    <div className="world-tags">
                      {world.gamemode && <span className="badge">{world.gamemode}</span>}
                      {world.difficulty && <span className="badge">{world.difficulty}</span>}
                      {world.version && <span className="badge">{world.version}</span>}
                      {world.datapacks.length > 0 && (
                        <span className="badge">{plural(world.datapacks.length, 'data pack')}</span>
                      )}
                    </div>
                    <div className="world-meta">
                      <span>{bytes(world.sizeBytes)}</span>
                      <span>Played {relative(world.lastPlayed)}</span>
                    </div>
                    <div className="world-actions">
                      <button className="btn ghost sm" onClick={() => window.nebula.worlds.open(id, world.folder)}>
                        <FolderOpen size={12} /> Open
                      </button>
                      <button
                        className="btn ghost sm"
                        onClick={() =>
                          act(`world-export-${world.folder}`, async () => {
                            const file = await window.nebula.worlds.export(id, world.folder)
                            if (file) ctx.notify(`Exported to ${file}`, 'success')
                          })
                        }
                      >
                        <Download size={12} /> Export
                      </button>
                      <button
                        className="btn ghost sm"
                        onClick={() =>
                          act(`world-backup-${world.folder}`, async () => {
                            await window.nebula.backups.create(id, {
                              name: `World · ${world.name}`,
                              includeSaves: true,
                              includeConfigs: false,
                            })
                            await loadBackups()
                            await loadStats()
                            ctx.notify(`Backed up ${world.name}`, 'success')
                          })
                        }
                      >
                        <Archive size={12} /> Back up
                      </button>
                      <button
                        className="btn ghost icon sm"
                        title="Delete world"
                        onClick={() =>
                          setConfirm({
                            title: `Delete ${world.name}?`,
                            body: 'The save folder is removed from disk. This cannot be undone — export or back it up first.',
                            label: 'Delete world',
                            action: async () => {
                              await window.nebula.worlds.remove(id, world.folder)
                              await loadWorlds()
                              await loadStats()
                              ctx.notify(`${world.name} deleted`, 'success')
                            },
                          })
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'backups' && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Backups</h2>
              <p>ZIP snapshots of worlds, configs and optionally mods. Restore any backup with one click.</p>
            </div>
            <div className="panel-actions">
              <button className="btn ghost sm" onClick={() => window.nebula.backups.open(id)}>
                <FolderOpen size={13} /> Open folder
              </button>
              <button className="btn ghost sm" onClick={() => void loadBackups()}>
                <RefreshCw size={13} /> Refresh
              </button>
            </div>
          </div>

          <div className="card backup-create">
            <div className="backup-create-copy">
              <h3>Create a backup</h3>
              <span>Worlds and configs are always included. Add mods and resource packs for a full snapshot.</span>
            </div>
            <div className="backup-create-form">
              <input
                className="input"
                placeholder={`Backup ${new Date().toLocaleDateString()}`}
                value={backupName}
                onChange={(event) => setBackupName(event.target.value)}
              />
              <label className="check">
                <input type="checkbox" checked={backupMods} onChange={(event) => setBackupMods(event.target.checked)} />
                Include mods
              </label>
              <label className="check">
                <input type="checkbox" checked={backupPacks} onChange={(event) => setBackupPacks(event.target.checked)} />
                Include resource packs
              </label>
              <button className="btn primary sm" onClick={createBackup} disabled={busy !== null}>
                {busy === 'backup' ? <Loader2 size={13} className="spin" /> : <Archive size={13} />} Create backup
              </button>
            </div>
          </div>

          {backups.length === 0 ? (
            <div className="empty">
              <Archive size={22} />
              <b>No backups yet</b>
              <span>Create one before updating a modpack or editing configs — restoring takes seconds.</span>
            </div>
          ) : (
            <div className="list">
              {backups.map((backup) => (
                <div key={backup.id} className="list-row backup-row">
                  <div className="icon-fallback">
                    <Archive size={15} />
                  </div>
                  <div className="info">
                    <b>{backup.name}</b>
                    <span>
                      {dateAt(backup.createdAt)} · {bytes(backup.sizeBytes)} · {backup.includes.join(' · ') || 'empty'}
                    </span>
                  </div>
                  <span className={`badge ${backup.kind === 'manual' ? 'installed' : ''}`}>{backup.kind}</span>
                  <button
                    className="btn ghost sm"
                    onClick={() =>
                      setConfirm({
                        title: `Restore ${backup.name}?`,
                        body: 'Files in this backup overwrite the matching files in the version. Anything newer that is not in the backup is kept.',
                        label: 'Restore',
                        action: async () => {
                          await window.nebula.backups.restore(id, backup.id)
                          await loadWorlds()
                          await loadContent()
                          await loadStats()
                          ctx.notify('Backup restored', 'success')
                        },
                      })
                    }
                  >
                    <RotateCcw size={12} /> Restore
                  </button>
                  <button
                    className="btn ghost icon sm"
                    title="Delete backup"
                    onClick={() =>
                      setConfirm({
                        title: `Delete ${backup.name}?`,
                        body: 'The backup archive and its metadata are removed from disk.',
                        label: 'Delete',
                        action: async () => {
                          await window.nebula.backups.remove(id, backup.id)
                          await loadBackups()
                          await loadStats()
                          ctx.notify('Backup deleted', 'success')
                        },
                      })
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'screenshots' && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Screenshots</h2>
              <p>Press F2 in-game to capture — screenshots stay inside this version’s folder.</p>
            </div>
            <div className="panel-actions">
              <button className="btn ghost sm" onClick={() => window.nebula.screenshots.open(id)}>
                <FolderOpen size={13} /> Open folder
              </button>
              <button className="btn ghost sm" onClick={() => void loadShots()}>
                <RefreshCw size={13} /> Refresh
              </button>
            </div>
          </div>

          {shots.length === 0 ? (
            <div className="empty">
              <Camera size={22} />
              <b>No screenshots yet</b>
              <span>They will appear here automatically as soon as Minecraft saves one.</span>
            </div>
          ) : (
            <div className="shot-grid">
              {shots.map((shot) => (
                <div key={shot.name} className="shot-card">
                  <button className="shot-image" onClick={() => setShotPreview(shot)}>
                    <img src={shot.url} alt={shot.name} loading="lazy" />
                  </button>
                  <div className="shot-meta">
                    <div>
                      <b title={shot.name}>{shot.name}</b>
                      <span>
                        {dateAt(shot.modified)} · {bytes(shot.sizeBytes)}
                      </span>
                    </div>
                    <button
                      className="btn ghost icon sm"
                      title="Delete screenshot"
                      onClick={() =>
                        setConfirm({
                          title: 'Delete this screenshot?',
                          body: shot.name,
                          label: 'Delete',
                          action: async () => {
                            await window.nebula.screenshots.remove(id, shot.name)
                            await loadShots()
                            await loadStats()
                            ctx.notify('Screenshot deleted', 'success')
                          },
                        })
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'configs' && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Configurations</h2>
              <p>Edit options.txt and mod config files directly. Changes apply the next time the game starts.</p>
            </div>
            <div className="panel-actions">
              <button className="btn ghost sm" onClick={() => window.nebula.configs.open(id)}>
                <FolderOpen size={13} /> Open config folder
              </button>
              <button className="btn ghost sm" onClick={() => void loadConfigs()}>
                <RefreshCw size={13} /> Refresh
              </button>
            </div>
          </div>

          {configs.length === 0 ? (
            <div className="empty">
              <FileCog size={22} />
              <b>No editable configs yet</b>
              <span>Run the game once (or install a mod) and its config files will show up here.</span>
            </div>
          ) : (
            <div className="config-layout">
              <div className="config-list">
                {configs.map((config) => (
                  <button
                    key={config.relative}
                    className={`config-item${selectedConfig?.relative === config.relative ? ' active' : ''}`}
                    onClick={() => {
                      setSelectedConfig(config)
                      setConfigText('')
                      window.nebula.configs
                        .read(id, config.relative)
                        .then(setConfigText)
                        .catch((err) => setConfigText(err?.message ?? 'Could not read this file.'))
                    }}
                  >
                    <FileText size={13} />
                    <span>
                      <b>{config.name}</b>
                      <small>{config.relative}</small>
                    </span>
                    <em>{bytes(config.sizeBytes)}</em>
                  </button>
                ))}
              </div>

              <div className="config-editor">
                <div className="config-editor-head">
                  <div>
                    <b>{selectedConfig?.name ?? 'Select a file'}</b>
                    <span>{selectedConfig ? `Modified ${relative(selectedConfig.modified)}` : ''}</span>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <button
                      className="btn ghost sm"
                      disabled={!selectedConfig}
                      onClick={() => {
                        if (!selectedConfig) return
                        setConfigText('')
                        window.nebula.configs
                          .read(id, selectedConfig.relative)
                          .then(setConfigText)
                          .catch(() => setConfigText(''))
                      }}
                    >
                      <RefreshCw size={12} /> Reload
                    </button>
                    <button
                      className="btn primary sm"
                      disabled={!selectedConfig || busy === 'config-save'}
                      onClick={() =>
                        act('config-save', async () => {
                          if (!selectedConfig) return
                          await window.nebula.configs.write(id, selectedConfig.relative, configText)
                          ctx.notify(`${selectedConfig.name} saved`, 'success')
                          await loadConfigs()
                        })
                      }
                    >
                      {busy === 'config-save' ? <Loader2 size={12} className="spin" /> : <Save size={12} />} Save
                    </button>
                  </div>
                </div>
                <textarea
                  className="config-text mono"
                  value={configText}
                  spellCheck={false}
                  onChange={(event) => setConfigText(event.target.value)}
                  placeholder="Select a configuration file to edit it."
                />
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'performance' && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Performance</h2>
              <p>Real measurements from this version: disk usage, installed content and the JVM it launches with.</p>
            </div>
          </div>

          <div className="stat-tiles">
            <div className="stat-tile">
              <HardDrive size={16} />
              <b>{bytes(stats?.diskBytes)}</b>
              <span>Version size</span>
            </div>
            <div className="stat-tile">
              <Puzzle size={16} />
              <b>{counts.mod}</b>
              <span>Mods</span>
            </div>
            <div className="stat-tile">
              <Globe size={16} />
              <b>{stats?.worlds ?? 0}</b>
              <span>Worlds</span>
            </div>
            <div className="stat-tile">
              <Play size={16} />
              <b>{Math.round((instance.playTimeMs ?? 0) / 60000)}m</b>
              <span>Total playtime</span>
            </div>
            <div className="stat-tile">
              <Coffee size={16} />
              <b>{activeJava?.major ?? '—'}</b>
              <span>Java version</span>
            </div>
            <div className="stat-tile">
              <Zap size={16} />
              <b>{instance.memoryMb} MB</b>
              <span>Allocated heap</span>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head">
                <h3>Memory</h3>
                <span className="muted">Restart the game after changing this</span>
              </div>
              <div className="memory-presets">
                {[2048, 4096, 6144, 8192, 12288].map((value) => (
                  <button
                    key={value}
                    className={`chip${draft?.memoryMb === value ? ' active' : ''}`}
                    onClick={() => {
                      if (!draft) return
                      setDraft({ ...draft, memoryMb: value })
                      window.nebula.instances.update(id, { memoryMb: value }).then(() => ctx.refresh())
                    }}
                  >
                    {value / 1024} GB
                  </button>
                ))}
              </div>
              <div className="field">
                <label>Custom memory (MB)</label>
                <input
                  className="input"
                  type="number"
                  min={1024}
                  step={512}
                  value={draft?.memoryMb ?? instance.memoryMb}
                  onChange={(event) => draft && setDraft({ ...draft, memoryMb: Number(event.target.value) })}
                />
              </div>
              <div className="field">
                <label>Extra JVM arguments</label>
                <input
                  className="input"
                  placeholder="-XX:+UseG1GC"
                  value={draft?.jvmArgs ?? ''}
                  onChange={(event) => draft && setDraft({ ...draft, jvmArgs: event.target.value })}
                />
              </div>
              <button className="btn primary sm" onClick={saveSettings} disabled={busy !== null}>
                {busy === 'save' ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Save performance settings
              </button>
            </div>

            <div className="card">
              <div className="card-head">
                <h3>Java runtime</h3>
                <span className={`badge${activeJava?.major === required ? ' installed' : ''}`}>
                  {activeJava?.major === required ? 'Installed' : activeJava ? 'Mismatch' : 'Missing'}
                </span>
              </div>
              <div className="kv">
                <span>Required</span>
                <b>Java {required}</b>
              </div>
              <div className="kv">
                <span>Selected runtime</span>
                <b>{activeJava ? `Java ${activeJava.major} (${activeJava.source})` : 'None found'}</b>
              </div>
              <div className="kv">
                <span>Version</span>
                <b>{activeJava?.version ?? '—'}</b>
              </div>
              <div className="kv">
                <span>Path</span>
                <b className="mono ellipsis" title={activeJava?.path}>
                  {instance.javaPath || activeJava?.path || 'Managed runtime'}
                </b>
              </div>
              {activeJava?.major !== required && (
                <div className="inline-alert">
                  <ShieldAlert size={14} />
                  <span>
                    {activeJava
                      ? `Java ${activeJava.major} is installed, but Java ${required} is required for this version. Download Java ${required} to match exactly.`
                      : `Java ${required} is required to launch this version. Install it from the Java tab.`}
                  </span>
                </div>
              )}
              <button className="btn sm" style={{ marginTop: 12 }} onClick={() => setTab('java')}>
                <Coffee size={13} /> Manage Java
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'version' && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Version & Loader</h2>
              <p>What this version runs. Changing the version or loader marks the files for a reinstall.</p>
            </div>
            <button className="btn primary sm" onClick={installVersion} disabled={busy !== null}>
              {busy === 'reinstall' ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />} Reinstall files
            </button>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head">
                <h3>Minecraft {instance.mcVersion}</h3>
                <span className="badge loader">{instance.loader === 'vanilla' ? 'Vanilla' : instance.loader}</span>
              </div>
              <div className="kv">
                <span>Version ID</span>
                <b className="mono">{instance.versionId ?? instance.mcVersion}</b>
              </div>
              <div className="kv">
                <span>Loader version</span>
                <b>{instance.loaderVersion ?? '—'}</b>
              </div>
              <div className="kv">
                <span>Java requirement</span>
                <b>Java {required}</b>
              </div>
              <div className="kv">
                <span>Installed</span>
                <b>{instance.installed ? 'Ready to play' : 'Not installed'}</b>
              </div>
              <p className="hint">
                Vanilla installs straight from Mojang. Fabric, Quilt, Forge and NeoForge are resolved from their official
                loaders. Every version has its own isolated game folder.
              </p>
            </div>

            <div className="card">
              <div className="card-head">
                <h3>Change version or loader</h3>
              </div>
              <div className="field">
                <label>Minecraft version</label>
                <input
                  className="input"
                  value={draft?.mcVersion ?? instance.mcVersion}
                  onChange={(event) => draft && setDraft({ ...draft, mcVersion: event.target.value })}
                />
              </div>
              <div className="field">
                <label>Loader</label>
                <select
                  className="select"
                  value={draft?.loader ?? instance.loader}
                  onChange={(event) =>
                    draft && setDraft({ ...draft, loader: event.target.value as Instance['loader'], loaderVersion: '' })
                  }
                >
                  {['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'].map((loader) => (
                    <option key={loader} value={loader}>
                      {loader}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Loader version (optional)</label>
                <input
                  className="input"
                  placeholder="Latest stable"
                  value={draft?.loaderVersion ?? ''}
                  onChange={(event) => draft && setDraft({ ...draft, loaderVersion: event.target.value })}
                />
              </div>
              <div className="inline-alert warn">
                <ShieldAlert size={14} />
                <span>Saving marks this version as not installed. Run “Reinstall files” afterwards to download the new runtime.</span>
              </div>
              <button
                className="btn primary sm"
                disabled={busy !== null}
                onClick={() =>
                  act('change-version', async () => {
                    if (!draft) return
                    await window.nebula.instances.changeLoader(id, {
                      mcVersion: draft.mcVersion,
                      loader: draft.loader,
                      loaderVersion: draft.loaderVersion || undefined,
                    })
                    await ctx.refresh()
                    ctx.notify('Version updated — reinstall the files to apply it', 'success')
                    setTab('overview')
                  })
                }
              >
                {busy === 'change-version' ? <Loader2 size={13} className="spin" /> : <Layers size={13} />} Save version
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Logs & Diagnostics</h2>
              <p>Latest session logs, crash reports and the live launcher output for this version.</p>
            </div>
            <div className="panel-actions">
              <button className="btn ghost sm" onClick={() => window.nebula.logs.open(id)}>
                <FolderOpen size={13} /> Open logs folder
              </button>
              <button className="btn ghost sm" onClick={() => void loadLogs()}>
                <RefreshCw size={13} /> Refresh
              </button>
            </div>
          </div>

          <div className="log-layout">
            <div className="log-list">
              {logs.length === 0 ? (
                <div className="hint">No logs yet. Launch the game once.</div>
              ) : (
                logs.map((entry) => (
                  <button
                    key={`${entry.kind}-${entry.name}`}
                    className={`config-item${selectedLog?.name === entry.name ? ' active' : ''}`}
                    onClick={() => {
                      setSelectedLog(entry)
                      setLogText('')
                      window.nebula.logs
                        .read(id, entry.name)
                        .then((data) => setLogText(data.text))
                        .catch((err) => setLogText(err?.message ?? 'Could not read this log.'))
                    }}
                  >
                    <FileText size={13} />
                    <span>
                      <b>{entry.name}</b>
                      <small>
                        {entry.kind === 'crash' ? 'Crash report' : 'Game log'} · {relative(entry.modified)}
                      </small>
                    </span>
                    <em>{bytes(entry.sizeBytes)}</em>
                  </button>
                ))
              )}
            </div>

            <div className="log-viewer">
              <div className="config-editor-head">
                <div>
                  <b>{selectedLog?.name ?? 'Select a log'}</b>
                  <span>{selectedLog ? dateAt(selectedLog.modified) : ''}</span>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button
                    className="btn ghost sm"
                    disabled={!selectedLog}
                    onClick={async () => {
                      if (!selectedLog) return
                      try {
                        await navigator.clipboard.writeText(logText)
                        ctx.notify('Log copied', 'success')
                      } catch {
                        ctx.notify('Could not copy the log', 'error')
                      }
                    }}
                  >
                    <Copy size={12} /> Copy
                  </button>
                </div>
              </div>
              <pre className="log viewer mono">{logText || 'Select a log file on the left.'}</pre>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Launcher session</h3>
              <span className="muted">Last {state?.logs?.length ?? 0} lines from the current launcher session</span>
            </div>
            <pre className="log viewer mono">
              {state?.logs?.length ? state.logs.slice(-120).join('\n') : 'No launcher output in this session.'}
            </pre>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Diagnostics</h3>
            </div>
            <div className="kv">
              <span>Version folder</span>
              <b className="mono ellipsis">{ctx.info?.userData}/instances/{id}</b>
            </div>
            <div className="kv">
              <span>Minecraft</span>
              <b>{instance.mcVersion}</b>
            </div>
            <div className="kv">
              <span>Loader</span>
              <b>{instance.loader === 'vanilla' ? 'Vanilla' : `${instance.loader} ${instance.loaderVersion ?? ''}`}</b>
            </div>
            <div className="kv">
              <span>Java</span>
              <b>{activeJava ? `${activeJava.path} (${activeJava.version})` : `Java ${required} missing`}</b>
            </div>
          </div>
        </div>
      )}

      {tab === 'java' && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Java</h2>
              <p>
                Minecraft {instance.mcVersion} needs Java {required}. Nebula manages runtimes itself — install one here
                and it will be used automatically.
              </p>
            </div>
            {!javaReady && (
              <button className="btn primary sm" onClick={installJava} disabled={javaBusy}>
                {javaBusy ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
                {javaBusy ? 'Installing…' : `Download Java ${required}`}
              </button>
            )}
          </div>

          <div className="card java-status-card">
            <div className={`java-status-icon${activeJava?.major === required ? ' ok' : ''}`}>
              <Coffee size={22} />
            </div>
            <div style={{ flex: 1 }}>
              <b>
                {activeJava?.major === required
                  ? `Java ${required} is installed`
                  : activeJava
                    ? `Java ${activeJava.major} detected — Java ${required} required`
                    : `Java ${required} is not installed`}
              </b>
              <span>
                {activeJava
                  ? `${activeJava.version} · ${activeJava.source} runtime · ${activeJava.path}`
                  : 'Minecraft cannot start without a Java runtime. Download it here — no browser or Oracle account needed.'}
              </span>
            </div>
            <span className={`badge${activeJava?.major === required ? ' installed' : ''}`}>
              {activeJava ? `Java ${activeJava.major}` : 'Missing'}
            </span>
          </div>

          {javaProgress && (
            <div className="card">
              <div className="row" style={{ marginBottom: 8 }}>
                <span>{javaProgress.detail}</span>
                <span style={{ marginLeft: 'auto' }}>{Math.round(javaProgress.percent)}%</span>
              </div>
              <div className="progress">
                <i style={{ width: `${Math.max(2, javaProgress.percent)}%` }} />
              </div>
            </div>
          )}

          <div className="split-cards">
            <div className="card">
              <div className="card-head">
                <h3>Detected runtimes</h3>
                <button className="btn ghost sm" onClick={() => window.nebula.java.list().then(setRuntimes)}>
                  <RefreshCw size={12} /> Scan
                </button>
              </div>
              {runtimes.length === 0 ? (
                <div className="hint">No Java runtime found on this computer.</div>
              ) : (
                <div className="runtime-list">
                  {runtimes.map((runtime) => (
                    <div key={runtime.path} className="runtime-row">
                      <span className={`runtime-badge${runtime.major === required ? ' ok' : ''}`}>
                        {runtime.major}
                      </span>
                      <div className="info">
                        <b>Java {runtime.major}</b>
                        <span className="mono">{runtime.path}</span>
                      </div>
                      <span className="badge">{runtime.source}</span>
                      {runtime.major === activeJava?.major && <span className="badge installed">In use</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-head">
                <h3>Version Java override</h3>
              </div>
              <p className="hint">
                Leave empty to use the managed runtime Nebula selects automatically. Point this at a java.exe only if you
                need a specific build.
              </p>
              <div className="field">
                <label>Java path</label>
                <input
                  className="input"
                  placeholder="Automatic"
                  value={draft?.javaPath ?? ''}
                  onChange={(event) => draft && setDraft({ ...draft, javaPath: event.target.value })}
                />
              </div>
              <button className="btn sm" onClick={saveSettings} disabled={busy !== null}>
                {busy === 'save' ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Save override
              </button>
              <p className="hint" style={{ marginTop: 12 }}>
                Global Java settings live in <button className="link" onClick={() => ctx.navigate({ name: 'settings', section: 'java' })}>Settings → Java</button>.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && draft && (
        <div className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Version Settings</h2>
              <p>Only this version is affected. Every version has its own folder, memory and launch arguments.</p>
            </div>
          </div>

          <div className="split-cards">
            <div className="card" style={{ maxWidth: 640 }}>
              <div className="field">
                <label>Version name</label>
                <input className="input" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
              </div>
              <div className="field">
                <label>Description</label>
                <textarea
                  className="input"
                  rows={2}
                  placeholder="What is this version for?"
                  value={draft.description ?? ''}
                  onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                />
              </div>
              <div className="field">
                <label>Allocated memory (MB)</label>
                <input
                  className="input"
                  type="number"
                  min={1024}
                  step={512}
                  value={draft.memoryMb}
                  onChange={(event) => setDraft({ ...draft, memoryMb: Number(event.target.value) })}
                />
              </div>
              <div className="field">
                <label>Extra JVM arguments</label>
                <input
                  className="input"
                  placeholder="-XX:+UseG1GC"
                  value={draft.jvmArgs}
                  onChange={(event) => setDraft({ ...draft, jvmArgs: event.target.value })}
                />
              </div>
              <div className="field">
                <label>Java path (optional)</label>
                <input
                  className="input"
                  placeholder="Leave empty to use the managed runtime"
                  value={draft.javaPath ?? ''}
                  onChange={(event) => setDraft({ ...draft, javaPath: event.target.value })}
                />
              </div>
              <button className="btn primary" onClick={saveSettings} disabled={busy !== null}>
                {busy === 'save' ? <Loader2 size={14} className="spin" /> : <Save size={14} />} Save changes
              </button>
            </div>

            <div className="stack">
              <div className="card">
                <div className="card-head">
                  <h3>Maintenance</h3>
                </div>
                <div className="quick-actions">
                  <button
                    className="btn"
                    onClick={() => window.nebula.instances.openFolder(id)}
                  >
                    <FolderOpen size={13} /> Open version folder
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      act('dup', async () => {
                        const copy = await window.nebula.instances.duplicate(id)
                        await ctx.refresh()
                        if (copy) ctx.navigate({ name: 'instance', id: copy.id })
                        ctx.notify('Version duplicated', 'success')
                      })
                    }
                  >
                    <Copy size={13} /> Duplicate
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      act('export', async () => {
                        const file = await window.nebula.instances.export(id)
                        if (file) ctx.notify(`Exported to ${file}`, 'success')
                      })
                    }
                  >
                    <Download size={13} /> Export
                  </button>
                </div>
              </div>

              <div className="card danger-zone">
                <div className="card-head">
                  <h3>Danger zone</h3>
                  <ShieldAlert size={15} />
                </div>
                <p className="hint">
                  Deleting removes this version’s game folder, worlds, mods and backups from disk. This cannot be undone.
                </p>
                <button
                  className="btn danger sm"
                  onClick={() =>
                    setConfirm({
                      title: `Delete ${instance.name}?`,
                      body: 'The whole version folder — worlds, mods, configs and backups — is permanently removed.',
                      label: 'Delete version',
                      action: async () => {
                        await window.nebula.instances.remove(id)
                        await ctx.refresh()
                        ctx.navigate({ name: 'versions' })
                        ctx.notify('Version deleted', 'success')
                      },
                    })
                  }
                >
                  <Trash2 size={13} /> Delete version
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {copyOpen && (
        <Modal
          title="Add everything you had"
          subtitle={`Copy every mod, resource pack, shader pack and data pack from another version into ${instance.name}.`}
          onClose={() => setCopyOpen(false)}
          width={480}
          footer={
            <>
              <button className="btn ghost" onClick={() => setCopyOpen(false)} disabled={busy === 'copy-all'}>
                Cancel
              </button>
              <button className="btn primary" onClick={copyEverything} disabled={!copyFrom || busy === 'copy-all'}>
                {busy === 'copy-all' ? <Loader2 size={14} className="spin" /> : <Copy size={14} />}
                Add everything
              </button>
            </>
          }
        >
          <div className="field">
            <label>Copy from</label>
            <select className="select" value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}>
              <option value="">Choose a version…</option>
              {ctx.instances
                .filter((entry) => entry.id !== id)
                .map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name} · {entry.mcVersion}
                    {entry.installed ? '' : ' · not installed'}
                  </option>
                ))}
            </select>
          </div>
          <p className="hint">
            This version keeps its own separate copies — the other version is not changed. Files that already exist here are left alone.
          </p>
        </Modal>
      )}

      {confirm && (
        <Modal
          title={confirm.title}
          subtitle={confirm.body}
          onClose={() => setConfirm(null)}
          width={480}
          footer={
            <>
              <button className="btn ghost" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                className="btn danger"
                onClick={async () => {
                  const action = confirm.action
                  setConfirm(null)
                  await act('confirm', action)
                }}
              >
                {busy === 'confirm' ? <Loader2 size={14} className="spin" /> : null}
                {confirm.label}
              </button>
            </>
          }
        >
          <div className="hint">Nothing is deleted until you confirm.</div>
        </Modal>
      )}

      {shotPreview && (
        <Modal title={shotPreview.name} onClose={() => setShotPreview(null)} width={920}>
          <img className="shot-full" src={shotPreview.url} alt={shotPreview.name} />
          <div className="row" style={{ marginTop: 12, gap: 8 }}>
            <span className="muted">
              {dateAt(shotPreview.modified)} · {bytes(shotPreview.sizeBytes)}
            </span>
            <div className="spacer" style={{ flex: 1 }} />
            <button className="btn ghost sm" onClick={() => setShotPreview(null)}>
              Close
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
