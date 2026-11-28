import { Loader2 } from 'lucide-react'

export default function DownloadProgress({
  percent,
  target,
  stage = 'Downloading',
}: {
  percent: number | null
  target?: string
  stage?: string
}) {
  return (
    <div className="content-download" role="status" aria-live="polite">
      <div className="content-download-label">
        <Loader2 size={12} className="spin" />
        <span>
          {stage}
          {percent != null ? ` · ${percent}%` : '…'}
          {target ? ` into ${target}` : ''} — usable in-game once the download finishes.
        </span>
      </div>
      <div className={`progress${percent == null ? ' indeterminate' : ''}`} style={{ marginTop: 6 }}>
        <i style={percent != null ? { width: `${percent}%` } : undefined} />
      </div>
    </div>
  )
}
