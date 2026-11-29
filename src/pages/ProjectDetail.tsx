import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, Check, Download, ExternalLink, Loader2, Trash2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { Instance, ModrinthProject, ModrinthVersion } from '../types'
import { formatCount } from '../components/ContentCard'
import DownloadProgress from '../components/DownloadProgress'
import Modal from '../components/Modal'
import { installedPack, useInstalledContent } from '../lib/installed'
import { timeAgo } from '../lib/modrinth'
import { checkCompatibility, type LoadableKind } from '../lib/compat'

function sanitize(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
}

export default function ProjectDetail({ ctx, id, kind }: { ctx: AppContext; id: string; kind: string }) {
  const [project, setProject] = useState<ModrinthProject | null>(null)
  const [versions, setVersions] = useState<ModrinthVersion[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [targetId, setTargetId] = useState(ctx.instances.filter((i) => i.installed)[0]?.id ?? '')
  const [removingPack, setRemovingPack] = useState<Instance | null>(null)

  const target = ctx.instances.find((i) => i.id === targetId)
  const { installed, reload } = useInstalledContent(targetId)
  const entry = installed[id]

  const downloadState = (versionId: string) => {
    if (busy !== versionId || !target) return undefined
    const live = ctx.states[target.id]?.progress
    if (!live || !/download/i.test(live.stage)) return undefined
    const percent = live.total > 1 ? Math.min(100, Math.round((live.current / live.total) * 100)) : null
    return { percent, target: target.name, stage: live.stage }
  }
  const pack = kind === 'modpack' ? installedPack(ctx.instances, id, 'modrinth') : null

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        // Filter by the version the user is installing into. Without this the
        // list starts with builds for other Minecraft versions (for example a
        // 26.4 alpha of Mod Menu ahead of every 1.21.4 build).
        const opts =
          kind === 'modpack' || !target
            ? {}
            : {
                mcVersion: target.mcVersion,
                loader:
                  kind === 'mod' && target.loader !== 'vanilla'
                    ? target.loader === 'quilt'
                      ? ['quilt', 'fabric']
                      : target.loader
                    : undefined,
              }
        const [p, v] = await Promise.all([
          window.nebula.modrinth.project(id),
          window.nebula.modrinth.versions(id, opts),
        ])
        if (cancelled) return
        setProject(p)
        setVersions(v)
      } catch (err: any) {
        if (!cancelled) setError(err?.message ?? 'Could not load project')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, kind, targetId, target?.mcVersion, target?.loader])

  const install = async (version: ModrinthVersion) => {
    if (kind === 'modpack') {
      setBusy(version.id)
      try {
        const instance = await window.nebula.modpack.install(
          id,
          version.id,
          project?.title ?? version.name,
          project?.icon_url ?? undefined,
        )
        await ctx.refresh()
        ctx.notify(`${instance.name} created — installing files…`, 'success')
        ctx.navigate({ name: 'instance', id: instance.id })
        ctx.install(instance.id)
      } catch (err: any) {
        ctx.notify(err?.message ?? 'Modpack install failed', 'error')
      } finally {
        setBusy(null)
      }
      return
    }
    if (!target) {
      ctx.notify('Install a version first', 'error')
      return
    }
    const compatibility = checkCompatibility(
      target,
      kind as LoadableKind,
      { mcVersions: version.game_versions, loaders: kind === 'mod' ? version.loaders : [] },
      ctx.instances,
    )
    if (!compatibility.compatible) {
      ctx.notify(compatibility.notice ?? 'Not compatible with this version.', 'error')
      return
    }
    setBusy(version.id)
    try {
      await window.nebula.content.install(target.id, id, version.id)
      await reload()
      ctx.notify(`Installed ${project?.title} into ${target.name}`, 'success')
      ctx.refresh()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Install failed', 'error')
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    if (!target || !entry) return
    setBusy(entry.versionId || 'remove')
    try {
      await window.nebula.content.remove(target.id, entry.file, entry.world)
      await reload()
      ctx.refresh()
      ctx.notify(`Removed ${project?.title} from ${target.name}`, 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Remove failed', 'error')
    } finally {
      setBusy(null)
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

  if (loading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', padding: 60 }}>
        <Loader2 className="spin" />
      </div>
    )
  }

  if (error || !project) {
    return (
      <div className="empty">
        <b>Could not load project</b>
        <span>{error}</span>
        <button className="btn sm" onClick={() => ctx.navigate({ name: 'modrinth', kind: kind as any })}>
          Back
        </button>
      </div>
    )
  }

  return (
    <div>
      <button className="btn ghost sm" onClick={() => ctx.navigate({ name: 'modrinth', kind: kind as any })} style={{ marginBottom: 14 }}>
        <ArrowLeft size={13} /> Back
      </button>

      <div className="project-head">
        {project.icon_url ? <img src={project.icon_url} alt="" /> : <div className="icon-fallback" />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{project.title}</h1>
          <p>{project.description}</p>
          <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
            <span className="badge installed">{project.project_type}</span>
            <span className="badge">
              <Download size={11} /> {formatCount(project.downloads)}
            </span>
            <span className="badge">{project.license?.name ?? 'License'}</span>
            {project.categories.slice(0, 4).map((c) => (
              <span key={c} className="badge">
                {c}
              </span>
            ))}
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {project.source_url && (
            <button className="btn ghost" onClick={() => window.nebula.shell.openExternal(project.source_url!)}>
              <ExternalLink size={14} /> Source
            </button>
          )}
        </div>
      </div>

      <div className="project-grid">
        <div className="stack">
          <div className="card">
            <div className="prose" dangerouslySetInnerHTML={{ __html: sanitize(project.body || '') }} />
          </div>

          {(project.gallery?.length ?? 0) > 0 && (
            <div className="card">
              <h3 style={{ margin: '0 0 12px', fontSize: 14 }}>Gallery</h3>
              <div className="gallery">
                {project.gallery.map((g) => (
                  <img key={g.url} src={g.url} alt={g.title ?? ''} loading="lazy" />
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="stack">
          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: 14 }}>Install</h3>
            {ctx.instances.length === 0 ? (
              <div className="empty" style={{ padding: 20 }}>
                <b>No versions</b>
                <span>Install a version to add this.</span>
                <button className="btn sm" onClick={() => ctx.openCreate()}>
                  Install version
                </button>
              </div>
            ) : (
              <select className="select" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                {ctx.instances.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {i.mcVersion}
                  </option>
                ))}
              </select>
            )}
            <div className="hint" style={{ marginTop: 10 }}>
              {kind === 'modpack'
                ? 'Modpacks install as their own version, with all their mods included.'
                : `Files download to ${target?.name ?? 'this version'} only — they can be used in-game after the download finishes.`}
            </div>
          </div>

          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: 14 }}>Versions</h3>
            {pack && (
              <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                <span className="badge installed">
                  <Check size={11} /> Added as {pack.name}
                </span>
                <button className="btn danger sm" onClick={() => setRemovingPack(pack)}>
                  <Trash2 size={12} /> Remove
                </button>
              </div>
            )}
            <div className="list">
              {kind !== 'modpack' && versions.length === 0 && (
                <div className="hint">
                  No builds for {target ? `${target.mcVersion}${kind === 'mod' && target.loader !== 'vanilla' ? ` · ${target.loader}` : ''}` : 'this version'}.
                </div>
              )}
              {versions.slice(0, 12).map((version) => {
                const added = kind === 'modpack' ? Boolean(pack) : Boolean(entry)
                const matchesEntry = entry?.versionId === version.id
                const download = downloadState(version.id)
                const compat = checkCompatibility(
                  target,
                  kind as LoadableKind,
                  { mcVersions: version.game_versions, loaders: kind === 'mod' ? version.loaders : [] },
                  ctx.instances,
                )
                return (
                  <div
                    key={version.id}
                    className={`list-row${added ? ' dimmed' : ''}${!compat.compatible ? ' incompatible' : ''}`}
                  >
                    <div className="info">
                      <b>{version.name}</b>
                      <span>
                        {version.game_versions.slice(0, 3).join(', ')} · {version.loaders.join(', ')} · {timeAgo(version.date_published)}
                      </span>
                      {!compat.compatible && compat.notice && (
                        <div className="content-note">
                          <AlertTriangle size={12} />
                          <span>{compat.notice}</span>
                        </div>
                      )}
                      {download && (
                        <DownloadProgress percent={download.percent} target={download.target} stage={download.stage} />
                      )}
                    </div>
                    {kind === 'modpack' ? (
                      added ? (
                        <button className="btn sm added" disabled>
                          <Check size={12} /> Added
                        </button>
                      ) : (
                        <button className="btn sm" disabled={busy === version.id} onClick={() => install(version)}>
                          {busy === version.id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                          {busy === version.id ? 'Installing pack…' : 'Install pack'}
                        </button>
                      )
                    ) : matchesEntry ? (
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn sm added" disabled>
                          <Check size={12} /> Added
                        </button>
                        <button className="btn danger sm" disabled={busy === version.id} onClick={remove}>
                          {busy === version.id ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                          Remove
                        </button>
                      </div>
                    ) : (
                      <button
                        className="btn sm"
                        disabled={busy === version.id || !compat.compatible}
                        title={compat.notice}
                        onClick={() => install(version)}
                      >
                        {busy === version.id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                        {busy === version.id ? (download ? 'Downloading…' : 'Preparing…') : added ? 'Switch' : 'Install'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>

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
