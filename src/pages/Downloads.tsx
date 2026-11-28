import { useMemo, useState } from 'react'
import { AlertTriangle, Check, Download, Loader2, Package, RefreshCw, Trash2, X } from 'lucide-react'
import type { AppContext } from '../App'
import type { DownloadItem } from '../types'

const KIND_LABEL: Record<DownloadItem['kind'], string> = {
  install: 'Game install',
  content: 'Content',
  modpack: 'Modpack',
  java: 'Java',
  skin: 'Skin',
  update: 'Update',
}

function sizeLabel(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function timeAgo(at: number) {
  const diff = Date.now() - at
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export default function Downloads({ ctx }: { ctx: AppContext }) {
  const [filter, setFilter] = useState<'all' | 'active' | 'done' | 'failed'>('all')
  const { downloads } = ctx

  const counts = useMemo(
    () => ({
      active: downloads.filter((d) => d.status === 'active').length,
      done: downloads.filter((d) => d.status === 'done').length,
      failed: downloads.filter((d) => d.status === 'failed' || d.status === 'cancelled').length,
    }),
    [downloads],
  )

  const visible = downloads.filter((item) => {
    if (filter === 'active') return item.status === 'active'
    if (filter === 'done') return item.status === 'done'
    if (filter === 'failed') return item.status === 'failed' || item.status === 'cancelled'
    return true
  })

  const cancel = async (item: DownloadItem) => {
    try {
      await window.nebula.downloads.cancel(item.id)
      ctx.refreshDownloads()
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not cancel', 'error')
    }
  }

  const clear = async () => {
    try {
      const next = await window.nebula.downloads.clear()
      ctx.refreshDownloads()
      if (next.length === 0) ctx.notify('Download history cleared', 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not clear history', 'error')
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Downloads</h1>
          <p>Every install, mod, modpack and runtime download in one place.</p>
        </div>
        <div className="spacer" />
        <button className="btn ghost" onClick={clear} disabled={downloads.length === 0}>
          <Trash2 size={14} /> Clear finished
        </button>
      </div>

      <div className="chip-row" style={{ marginBottom: 16 }}>
        {(
          [
            ['all', `All (${downloads.length})`],
            ['active', `Active (${counts.active})`],
            ['done', `Completed (${counts.done})`],
            ['failed', `Failed (${counts.failed})`],
          ] as const
        ).map(([key, label]) => (
          <button key={key} className={`chip${filter === key ? ' active' : ''}`} onClick={() => setFilter(key)}>
            {label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="empty">
          <b>Nothing here yet</b>
          <span>Installs, mod downloads and updates will show up as they run.</span>
          <button className="btn sm" onClick={() => ctx.navigate({ name: 'versions' })}>
            Browse versions
          </button>
        </div>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {visible.map((item) => {
            const percent = Math.round((item.progress || 0) * 100)
            const statusIcon =
              item.status === 'active' ? (
                <Loader2 size={16} className="spin" />
              ) : item.status === 'done' ? (
                <Check size={16} />
              ) : item.status === 'cancelled' ? (
                <X size={16} />
              ) : (
                <AlertTriangle size={16} />
              )
            return (
              <div key={item.id} className={`download-row ${item.status}`}>
                <div className={`download-icon${item.imageUrl ? ' has-art' : ''}`}>
                  {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" /> : statusIcon}
                  {item.imageUrl && <span className={`download-state ${item.status}`}>{statusIcon}</span>}
                </div>

                <div className="download-body">
                  <div className="download-top">
                    <b title={item.title}>{item.title}</b>
                    <span className="download-kind">{KIND_LABEL[item.kind]}</span>
                    {item.status === 'active' && item.total > 0 && (
                      <span className="muted" style={{ fontSize: 11.5 }}>
                        {sizeLabel(item.current)} / {sizeLabel(item.total)}
                      </span>
                    )}
                    <span className="muted" style={{ fontSize: 11.5, marginLeft: 'auto' }}>
                      {timeAgo(item.endedAt ?? item.startedAt)}
                    </span>
                  </div>
                  {item.status === 'active' && (
                    <div className="hint" style={{ fontSize: 11, marginTop: 2 }}>
                      Usable in-game once this download finishes.
                    </div>
                  )}
                  <div className="download-sub">
                    {item.status === 'failed' && item.error ? (
                      <span style={{ color: '#fda4af' }}>{item.error}</span>
                    ) : (
                      <span>
                        {item.stage}
                        {item.detail ? ` · ${item.detail}` : ''}
                      </span>
                    )}
                  </div>
                  {item.status === 'active' && (
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${percent}%` }} />
                    </div>
                  )}
                </div>

                <div className="download-actions">
                  {item.status === 'active' ? (
                    <button className="btn ghost sm" onClick={() => cancel(item)}>
                      Cancel
                    </button>
                  ) : item.instanceId ? (
                    <button className="btn ghost sm" onClick={() => ctx.navigate({ name: 'instance', id: item.instanceId! })}>
                      <Package size={12} /> Open
                    </button>
                  ) : item.kind === 'java' ? (
                    <button className="btn ghost sm" onClick={() => ctx.navigate({ name: 'settings' })}>
                      <RefreshCw size={12} /> Settings
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="card" style={{ marginTop: 20 }}>
        <div className="row" style={{ gap: 10 }}>
          <Download size={15} style={{ color: 'var(--accent-2)' }} />
          <div>
            <b style={{ fontSize: 13 }}>Download location</b>
            <div className="mono muted" style={{ fontSize: 11.5 }}>
              {ctx.info?.userData ?? 'Loading…'}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
