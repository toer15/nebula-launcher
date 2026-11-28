import { Check, Download, Loader2, Play, Sparkles, Trash2 } from 'lucide-react'
import type { MinecraftVersion } from '../types'
import heroArt from '../assets/hero.jpg'

export function hueFor(id: string) {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) % 360
  return hash
}

export function formatDate(iso: string) {
  if (!iso) return 'Unknown date'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Unknown date'
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function typeLabel(type: string) {
  switch (type) {
    case 'release':
      return 'Release'
    case 'snapshot':
      return 'Snapshot'
    case 'old_beta':
      return 'Beta'
    case 'old_alpha':
      return 'Alpha'
    default:
      return type
  }
}

export function typeClass(type: string) {
  switch (type) {
    case 'release':
      return 'release'
    case 'snapshot':
      return 'snapshot'
    case 'old_beta':
      return 'beta'
    case 'old_alpha':
      return 'alpha'
    default:
      return 'snapshot'
  }
}

export function isPreRelease(id: string) {
  return /-(pre|rc)\d*$/i.test(id)
}

export function versionBlurb(version: MinecraftVersion) {
  if (version.type === 'release') return 'Stable Java Edition release'
  if (version.type === 'snapshot') {
    return isPreRelease(version.id) ? 'Pre-release / release candidate' : 'Development snapshot'
  }
  if (version.type === 'old_beta') return 'Classic Beta build'
  if (version.type === 'old_alpha') return 'Classic Alpha build'
  return 'Minecraft build'
}

export default function VersionCard({
  version,
  installed,
  downloaded = false,
  busy = false,
  onOpen,
  onInstall,
  onPlay,
  onUninstall,
  compact = false,
}: {
  version: MinecraftVersion
  installed: boolean
  downloaded?: boolean
  busy?: boolean
  onOpen: (version: MinecraftVersion) => void
  onInstall: (version: MinecraftVersion) => void
  onPlay?: (version: MinecraftVersion) => void
  onUninstall?: (version: MinecraftVersion) => void
  compact?: boolean
}) {
  const hue = hueFor(version.id)

  return (
    <article
      className={`version-card${compact ? ' compact' : ''}`}
      onClick={() => onOpen(version)}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') onOpen(version)
      }}
    >
      <div className="version-art" style={{ filter: `hue-rotate(${hue}deg)` }}>
        <img src={heroArt} alt="" loading="lazy" />
        <div className="version-art-shade" />
        <span className={`version-type ${typeClass(version.type)}`}>{typeLabel(version.type)}</span>
        <span className="version-num">{version.id}</span>
      </div>

      <div className="version-body">
        <div className="version-title-row">
          <h3>{version.id}</h3>
          {installed ? (
            <span className="badge installed">
              <Check size={11} /> Installed
            </span>
          ) : downloaded ? (
            <span className="badge downloaded">Downloaded</span>
          ) : null}
        </div>
        <p className="version-meta">
          {formatDate(version.releaseTime)} · {versionBlurb(version)}
        </p>

        <div className="version-actions">
          {installed && onPlay ? (
            <button
              className="btn primary sm"
              onClick={(event) => {
                event.stopPropagation()
                onPlay(version)
              }}
            >
              <Play size={13} /> Play
            </button>
          ) : (
            <button
              className="btn primary sm"
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation()
                onInstall(version)
              }}
            >
              {busy ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
              {busy ? 'Preparing' : 'Install'}
            </button>
          )}
          <button
            className="btn ghost sm"
            onClick={(event) => {
              event.stopPropagation()
              onOpen(version)
            }}
          >
            <Sparkles size={13} /> Details
          </button>
          {(installed || downloaded) && onUninstall && (
            <button
              className="btn ghost icon sm danger"
              title={`Uninstall Minecraft ${version.id} files`}
              aria-label={`Uninstall Minecraft ${version.id} files`}
              onClick={(event) => {
                event.stopPropagation()
                onUninstall(version)
              }}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
