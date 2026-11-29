import { useEffect, useState } from 'react'
import { ArrowLeft, Boxes, Download, Layers, Loader2, Play, Plus, Sparkles, Trash2 } from 'lucide-react'
import type { AppContext } from '../App'
import type { VersionDetails } from '../types'
import heroArt from '../assets/hero.jpg'
import { formatDate, hueFor, typeClass, typeLabel } from '../components/VersionCard'
import VersionUninstallModal from '../components/VersionUninstallModal'

function formatBytes(n?: number) {
  if (!n) return '—'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = n
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`
}

export default function VersionDetail({ ctx, id }: { ctx: AppContext; id: string }) {
  const [details, setDetails] = useState<VersionDetails | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [uninstallOpen, setUninstallOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    window.nebula.versions
      .details(id)
      .then((data) => {
        if (!cancelled) setDetails(data)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load version metadata.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const instance =
    ctx.instances.find((entry) => entry.mcVersion === id && entry.installed) ??
    ctx.instances.find((entry) => entry.mcVersion === id)
  const type = details?.type ?? 'release'

  return (
    <div className="version-detail">
      <button className="btn ghost sm" onClick={() => ctx.navigate({ name: 'versions' })} style={{ marginBottom: 16 }}>
        <ArrowLeft size={14} /> Back
      </button>

      <div className="version-detail-hero" style={{ filter: `hue-rotate(${hueFor(id)}deg)` }}>
        <img src={heroArt} alt="" />
        <div className="version-detail-overlay">
          <span className={`version-type ${typeClass(type)}`}>{typeLabel(type)}</span>
          <h1>Minecraft {id}</h1>
          <p>{formatDate(details?.releaseTime ?? '')}</p>
        </div>
      </div>

      {loading ? (
        <div className="empty">
          <Loader2 size={22} className="spin" />
          <strong>Loading version metadata…</strong>
        </div>
      ) : error ? (
        <div className="empty">
          <strong>Could not load this version</strong>
          <span>{error}</span>
        </div>
      ) : details ? (
        <>
          <div className="version-facts">
            {details.facts.map((fact) => (
              <div key={fact.label} className="version-fact">
                <span>{fact.label}</span>
                <strong>{fact.value}</strong>
              </div>
            ))}
          </div>

          <div className="version-detail-body">
            <div className="version-detail-main">
              <h2>About this version</h2>
              <p>{details.summary}</p>

              <div className="version-detail-grid">
                <div>
                  <span>Java runtime</span>
                  <strong>
                    {details.javaVersion
                      ? `Java ${details.javaVersion.majorVersion} (${details.javaVersion.component})`
                      : 'Not specified'}
                  </strong>
                </div>
                <div>
                  <span>Libraries</span>
                  <strong>{details.libraries.toLocaleString()}</strong>
                </div>
                <div>
                  <span>Client download</span>
                  <strong>{formatBytes(details.clientSize)}</strong>
                </div>
                <div>
                  <span>Server download</span>
                  <strong>{formatBytes(details.serverSize)}</strong>
                </div>
                <div>
                  <span>Minimum launcher</span>
                  <strong>{details.minimumLauncherVersion ?? '—'}</strong>
                </div>
                <div>
                  <span>Compliance level</span>
                  <strong>{details.complianceLevel ?? '—'}</strong>
                </div>
              </div>
            </div>

            <aside className="version-detail-side">
              <div className="version-detail-card">
                                  <h3>
                    <Boxes size={15} /> Install this version
                  </h3>
                <p>
                  Each version gets its own isolated game folder, so mods, worlds and settings never mix between
                  versions.
                </p>
                {instance ? (
                  <div className="version-detail-actions">
                    <button
                      className="btn primary"
                      onClick={() => ctx.navigate({ name: 'instance', id: instance.id })}
                    >
                      <Play size={14} /> Open version
                    </button>
                    <span className="muted">
                      {instance.installed
                        ? `Already installed as “${instance.name}”.`
                        : `Open “${instance.name}” to download the game files again.`}
                    </span>
                  </div>
                ) : (
                  <button className="btn primary" onClick={() => ctx.openCreate(id)}>
                    <Plus size={14} /> Choose loader &amp; install
                  </button>
                )}
              </div>

              {instance?.installed && (
                <div className="version-detail-card danger-zone">
                  <h3>
                    <Trash2 size={15} /> Downloaded files
                  </h3>
                  <p>Remove this version’s game and loader files. Versions, worlds, mods and settings are kept.</p>
                  <button className="btn danger sm" onClick={() => setUninstallOpen(true)}>
                    <Trash2 size={13} /> Uninstall files
                  </button>
                </div>
              )}

              <div className="version-detail-card">
                <h3>
                  <Layers size={15} /> Mod loaders
                </h3>
                <p>Fabric, Quilt, Forge and NeoForge are available for this version where supported.</p>
                <button className="btn ghost sm" onClick={() => ctx.openCreate(id)}>
                  <Download size={13} /> Choose a loader
                </button>
              </div>

              <div className="version-detail-card">
                <h3>
                  <Sparkles size={15} /> Manifest source
                </h3>
                <p>Metadata is read from the official Mojang version manifest.</p>
                <span className="muted">Version ID: {details.id}</span>
              </div>
            </aside>
          </div>
        </>
      ) : null}

      {uninstallOpen && <VersionUninstallModal ctx={ctx} versionId={id} onClose={() => setUninstallOpen(false)} />}
    </div>
  )
}
