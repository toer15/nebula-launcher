import { AlertTriangle, Download, Package } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ModrinthSearchHit } from '../types'
import DownloadProgress from './DownloadProgress'

export function formatCount(n: number) {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

export default function ContentCard({
  hit,
  onOpen,
  action,
  busy,
  dimmed,
  incompatible,
  notice,
  download,
}: {
  hit: ModrinthSearchHit
  onOpen: () => void
  action?: ReactNode
  busy?: boolean
  /** Live download state while this item is being installed. */
  download?: { percent: number | null; target?: string; stage?: string }
  /** Greys the card out while keeping it clickable, e.g. when already added. */
  dimmed?: boolean
  /** Greys the card out because it cannot go into the chosen version. */
  incompatible?: boolean
  /** Explains why the item cannot be installed into the chosen version. */
  notice?: string
}) {
  return (
    <div className={`content-card${dimmed ? ' dimmed' : ''}${incompatible ? ' incompatible' : ''}`} onClick={onOpen}>
      {hit.icon_url ? (
        <img className="icon" src={hit.icon_url} alt="" loading="lazy" />
      ) : (
        <div className="icon icon-fallback">
          <Package size={22} />
        </div>
      )}
      <div className="info" style={{ minWidth: 0 }}>
        <div className="title-row" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <b style={{ fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{hit.title}</b>
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>by {hit.author}</div>
        <div className="desc" style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.45 }}>
          {hit.description}
        </div>
        {notice && (
          <div className="content-note">
            <AlertTriangle size={12} />
            <span>{notice}</span>
          </div>
        )}
        {download && (
          <DownloadProgress percent={download.percent} target={download.target} stage={download.stage} />
        )}
        <div className="foot" style={{ marginTop: 2 }}>
          <span>
            <Download size={12} /> {formatCount(hit.downloads)}
          </span>
        </div>
      </div>
      <div className="install" onClick={(e) => e.stopPropagation()}>
        {action ?? (
          <button className="btn sm" disabled={busy} onClick={onOpen}>
            View
          </button>
        )}
      </div>
    </div>
  )
}
