import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Download, ExternalLink, Flame, Loader2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { CurseForgeFile, CurseForgeKind, CurseForgeMod } from '../types'
import { formatCount } from '../components/ContentCard'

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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [installingPack, setInstallingPack] = useState(false)

  const installedInstances = ctx.instances.filter((i) => i.installed)
  const [targetId, setTargetId] = useState(installedInstances[0]?.id ?? ctx.instances[0]?.id ?? '')
  const target = ctx.instances.find((i) => i.id === targetId)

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

  const loadFiles = useCallback(async () => {
    try {
      const list = await window.nebula.curseforge.files(id, {
        gameVersion: target?.mcVersion,
        loader: target && target.loader !== 'vanilla' ? target.loader : undefined,
      })
      setFiles(list)
    } catch {
      setFiles([])
    }
  }, [id, target?.mcVersion, target?.loader])

  useEffect(() => {
    loadFiles()
  }, [loadFiles])

  const installFile = async (file: CurseForgeFile) => {
    if (!target) {
      ctx.notify('Select an instance first.', 'error')
      return
    }
    setBusy(file.id)
    try {
      await window.nebula.curseforge.install(target.id, id, file.id)
      ctx.notify(`Installed ${mod?.name ?? 'project'} into ${target.name}`, 'success')
      ctx.refresh()
      ctx.refreshDownloads()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Install failed', 'error')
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
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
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
                <b>No instances</b>
                <span>Create an instance to install this.</span>
                <button className="btn sm" onClick={() => ctx.openCreate()}>
                  Create instance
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
              Files are filtered to {target ? `${target.mcVersion}${target.loader !== 'vanilla' ? ` · ${target.loader}` : ''}` : 'this instance'}.
            </div>
          </div>

          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: 14 }}>Files</h3>
            {compatible.length === 0 ? (
              <div className="empty" style={{ padding: 18 }}>
                <b>No matching files</b>
                <span>This project has no build for that version and loader.</span>
              </div>
            ) : (
              <div className="list">
                {compatible.map((file) => (
                  <div key={file.id} className="list-row">
                    <div className="info">
                      <b>{file.displayName}</b>
                      <span>
                        {file.gameVersions.filter((g) => /^\d/.test(g)).slice(0, 3).join(', ')} · {file.releaseType} ·{' '}
                        {(file.fileLength / 1024 / 1024).toFixed(1)} MB
                      </span>
                    </div>
                    {kind === 'modpack' ? (
                      <button className="btn sm" disabled={installingPack} onClick={() => installPack(file)}>
                        {installingPack ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                        Install pack
                      </button>
                    ) : (
                      <button className="btn sm" disabled={busy === file.id || !target} onClick={() => installFile(file)}>
                        {busy === file.id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                        Install
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
