import { useEffect, useState } from 'react'
import { ArrowLeft, Download, ExternalLink, Loader2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { ModrinthProject, ModrinthVersion } from '../types'
import { formatCount } from '../components/ContentCard'
import { installProjectToInstance, timeAgo } from '../lib/modrinth'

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

  const target = ctx.instances.find((i) => i.id === targetId)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const [p, v] = await Promise.all([window.nebula.modrinth.project(id), window.nebula.modrinth.versions(id, {})])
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
  }, [id])

  const install = async (version: ModrinthVersion) => {
    if (!target) {
      ctx.notify('Create an instance first', 'error')
      return
    }
    setBusy(version.id)
    try {
      await window.nebula.content.install(target.id, id, version.id)
      ctx.notify(`Installed ${project?.title} into ${target.name}`, 'success')
      ctx.refresh()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Install failed', 'error')
    } finally {
      setBusy(null)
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
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: 14 }}>Versions</h3>
            <div className="list">
              {versions.slice(0, 12).map((version) => (
                <div key={version.id} className="list-row">
                  <div className="info">
                    <b>{version.name}</b>
                    <span>
                      {version.game_versions.slice(0, 3).join(', ')} · {version.loaders.join(', ')} · {timeAgo(version.date_published)}
                    </span>
                  </div>
                  <button className="btn sm" disabled={busy === version.id} onClick={() => install(version)}>
                    {busy === version.id ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                    Install
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
