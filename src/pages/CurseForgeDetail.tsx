import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, Check, Download, ExternalLink, Flame, Loader2, Trash2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { CurseForgeFile, CurseForgeKind, CurseForgeMod, Instance } from '../types'
import { formatCount } from '../components/ContentCard'
import DownloadProgress from '../components/DownloadProgress'
import Modal from '../components/Modal'
import { installedPack, useInstalledContent } from '../lib/installed'
import { checkCompatibility, curseforgeFilesRequirement } from '../lib/compat'

function sanitize(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
}

export default function CurseForgeDetail({
  ctx,
  id,
  kind,
}: {
  ctx: AppContext
  id: number
  kind: CurseForgeKind
}) {
  const [mod, setMod] = useState<CurseForgeMod | null>(null)
  const [description, setDescription] = useState('')
  const [files, setFiles] = useState<CurseForgeFile[]>([])
  const [allFiles, setAllFiles] = useState<CurseForgeFile[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [installingPack, setInstallingPack] = useState(false)
  const [removingPack, setRemovingPack] = useState<Instance | null>(null)

  const installedInstances = ctx.instances.filter((i) => i.installed)
  const [targetId, setTargetId] = useState(installedInstances[0]?.id ?? ctx.instances[0]?.id ?? '')
  const target = ctx.instances.find((i) => i.id === targetId)
  const { installed, reload } = useInstalledContent(targetId)
  const entry = installed[String(id)]
  const pack = kind === 'modpack' ? installedPack(ctx.instances, id, 'curseforge') : null

  const downloadState = (fileId: number) => {
    if (busy !== fileId || !target) return undefined
    const live = ctx.states[target.id]?.progress
    if (!live || !/download/i.test(live.stage)) return undefined
    const percent = live.total > 1 ? Math.min(100, Math.round((live.current / live.total) * 100)) : null
    return { percent, target: target.name, stage: live.stage }
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const [project, body] = await Promise.all([
          window.nebula.curseforge.mod(id),
          window.nebula.curseforge.description(id).catch(() => ''),
        ])
        if (cancelled) return
        setMod(project)
        setDescription(body)
      } catch (err: any) {
        if (!cancelled) setError(err?.message ?? 'Could not load this project.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id])

  // Recommendations use the project's real file list, not the sparse
  // latestFiles shortcut, so the version they name is always accurate.
  useEffect(() => {
    let cancelled = false
    setAllFiles(null)
    window.nebula.curseforge
      .files(id, {})
      .then((list) => {
        if (!cancelled) setAllFiles(list)
      })
      .catch(() => {
        if (!cancelled) setAllFiles(null)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const loadFiles = useCallback(async () => {
    try {
      // Modpacks become their own version, so the currently selected instance
      // must not filter their files. Packs, shaders and data packs also have
      // no mod loader, so only mods use the loader filter.
      const opts =
        kind === 'modpack'
          ? {}
          : {
              gameVersion: target?.mcVersion,
              loader: kind === 'mod' && target && target.loader !== 'vanilla' ? target.loader : undefined,
            }
      setFiles(await window.nebula.curseforge.files(id, opts))
    } catch {
      setFiles([])
    }
  }, [id, kind, target?.mcVersion, target?.loader])

  useEffect(() => {
    loadFiles()
  }, [loadFiles])

  const installFile = async (file: CurseForgeFile) => {
    if (!target) {
      ctx.notify('Select a version first.', 'error')
      return
    }
    setBusy(file.id)
    try {
      await window.nebula.curseforge.install(target.id, id, file.id)
      await reload()
      ctx.notify(`Installed ${mod?.name ?? 'project'} into ${target.name}`, 'success')
      ctx.refresh()
      ctx.refreshDownloads()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Install failed', 'error')
    } finally {
      setBusy(null)
    }
  }

  const removeFile = async (file: CurseForgeFile) => {
    if (!target || !entry) return
    setBusy(file.id)
    try {
      await window.nebula.content.remove(target.id, entry.file, entry.world)
      await reload()
      ctx.refresh()
      ctx.notify(`Removed ${mod?.name ?? 'project'} from ${target.name}`, 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Remove failed', 'error')
    } finally {
      setBusy(null)
    }
  }

  const installPack = async (file: CurseForgeFile) => {
    setInstallingPack(true)
    try {
      const instance = await window.nebula.curseforge.installPack(id, file.id)
      await ctx.refresh()
      ctx.refreshDownloads()
      ctx.notify(`${instance.name} created — finish the install from its page`, 'success')
      ctx.navigate({ name: 'instance', id: instance.id })
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Modpack install failed', 'error')
    } finally {
      setInstallingPack(false)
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

  if (error || !mod) {
    return (
      <div className="empty">
        <b>Could not load this project</b>
        <span>{error}</span>
        <button className="btn sm" onClick={() => ctx.navigate({ name: 'curseforge', kind })}>
          Back to CurseForge
        </button>
      </div>
    )
  }

  const compatible = files.slice(0, 20)
  const requirementFiles = allFiles && allFiles.length > 0 ? allFiles : mod.latestFiles ?? []
  const compat = checkCompatibility(target, kind, curseforgeFilesRequirement(requirementFiles, kind), ctx.instances)

  return (
    <div>
      <button
        className="btn ghost sm"
        onClick={() => ctx.navigate({ name: 'curseforge', kind })}
        style={{ marginBottom: 14 }}
      >
        <ArrowLeft size={13} /> Back
      </button>

      <div className="project-head">
        {mod.logo ? <img src={mod.logo} alt="" /> : <div className="icon-fallback"><Flame size={24} /></div>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{mod.name}</h1>
          <p>{mod.summary}</p>
          <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
            <span className="badge cf-badge">CurseForge</span>
            <span className="badge">
              <Download size={11} /> {formatCount(mod.downloadCount)}
            </span>
            {mod.authors[0] && <span className="badge">by {mod.authors[0].name}</span>}
            {mod.categories.slice(0, 3).map((c) => (
              <span key={c} className="badge">
                {c}
              </span>
            ))}
            {pack && (
              <span className="badge installed">
                <Check size={11} /> Added as {pack.name}
              </span>
            )}
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {pack && (
            <button className="btn danger" onClick={() => setRemovingPack(pack)}>
              <Trash2 size={14} /> Remove modpack
            </button>
          )}
          <button
            className="btn ghost"
            onClick={() => window.nebula.shell.openExternal(`https://www.curseforge.com/projects/${mod.id}`)}
          >
            <ExternalLink size={14} /> CurseForge
          </button>
        </div>
      </div>

      <div className="project-grid">
        <div className="stack">
          {mod.screenshots.length > 0 && (
            <div className="card">
              <h3 style={{ margin: '0 0 12px', fontSize: 14 }}>Screenshots</h3>
              <div className="gallery">
                {mod.screenshots.slice(0, 6).map((shot) => (
                  <img key={shot} src={shot} alt="" loading="lazy" />
                ))}
              </div>
            </div>
          )}

          <div className="card">
            <div className="prose" dangerouslySetInnerHTML={{ __html: sanitize(description || mod.summary) }} />
          </div>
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
                    {i.loader !== 'vanilla' ? ` · ${i.loader}` : ''}
                  </option>
                ))}
              </select>
            )}
            <div className="hint" style={{ marginTop: 10 }}>
              {kind === 'modpack'
                ? 'Modpacks install as their own version, with all their files included.'
                : `Files are filtered to ${target ? `${target.mcVersion}${kind === 'mod' && target.loader !== 'vanilla' ? ` · ${target.loader}` : ''}` : 'this version'} and are usable in-game once the download finishes.`}
            </div>
            {compatible.length === 0 && compat.notice && (
              <div className="content-note" style={{ marginTop: 8 }}>
                <AlertTriangle size={12} />
                <span>{compat.notice}</span>
              </div>
            )}
          </div>

          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: 14 }}>Files</h3>
            {compatible.length === 0 ? (
              <div className="empty" style={{ padding: 18 }}>
                <b>No matching files</b>
                <span>{compat.notice ?? 'This project has no build for that version and loader.'}</span>
              </div>
            ) : (
              <div className="list">
                {compatible.map((file) => {
                  const fileAdded = kind === 'modpack' ? Boolean(pack) : entry ? String(entry.fileId) === String(file.id) : false
                  const download = downloadState(file.id)
                  return (
                    <div key={file.id} className={`list-row${fileAdded ? ' dimmed' : ''}`}>
                      <div className="info">
                        <b>{file.displayName}</b>
                        <span>
                          {file.gameVersions.filter((g) => /^\d/.test(g)).slice(0, 3).join(', ')} · {file.releaseType} ·{' '}
                          {(file.fileLength / 1024 / 1024).toFixed(1)} MB
                        </span>
                        {download && (
                          <DownloadProgress percent={download.percent} target={download.target} stage={download.stage} />
                        )}
                      </div>
                      {kind === 'modpack' ? (
                        pack ? (
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn sm added" disabled>
                              <Check size={12} /> Added
                            </button>
                            <button className="btn danger sm" onClick={() => setRemovingPack(pack)}>
                              <Trash2 size={12} /> Remove
                            </button>
                          </div>
                        ) : (
                          <button className="btn sm" disabled={installingPack} onClick={() => installPack(file)}>
                            {installingPack ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                            Install pack
                          </button>
                        )
                      ) : fileAdded ? (
                        <div className="row" style={{ gap: 6 }}>
                          <button className="btn sm added" disabled>
                            <Check size={12} /> Added
                          </button>
                          <button className="btn danger sm" disabled={busy === file.id} onClick={() => removeFile(file)}>
                            {busy === file.id ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                            Remove
                          </button>
                        </div>
                      ) : (
                        <button className="btn sm" disabled={busy === file.id || !target} onClick={() => installFile(file)}>
                          {busy === file.id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                          {busy === file.id ? (download ? 'Downloading…' : 'Preparing…') : 'Install'}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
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
