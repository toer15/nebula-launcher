import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Boxes, Clock, Compass, Flame, Layers, Play, Puzzle, Shirt, Sparkles } from 'lucide-react'
import type { AppContext } from '../App'
import type { InstalledContent, ModrinthSearchHit } from '../types'
import heroArt from '../assets/hero.jpg'
import { formatCount } from '../components/ContentCard'
import { hueFor } from '../components/VersionCard'

function formatPlaytime(ms: number) {
  if (!ms) return '0m'
  const minutes = Math.floor(ms / 60000)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}

function relative(at?: number) {
  if (!at) return 'never'
  const diff = Date.now() - at
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export default function Home({ ctx }: { ctx: AppContext }) {
  const { settings, instances, navigate, launch, openCreate, states } = ctx
  const [content, setContent] = useState<InstalledContent[]>([])
  const [featured, setFeatured] = useState<ModrinthSearchHit[]>([])
  const [fresh, setFresh] = useState<ModrinthSearchHit[]>([])
  const [latest, setLatest] = useState<{ release: string; snapshot: string } | null>(null)

  useEffect(() => {
    ;(async () => {
      const all: InstalledContent[] = []
      for (const instance of instances) {
        try {
          const list = await window.nebula.content.list(instance.id)
          all.push(...list)
        } catch {
          /* ignore */
        }
      }
      setContent(all)
    })()
  }, [instances])

  useEffect(() => {
    ;(async () => {
      try {
        const data = await window.nebula.modrinth.featured()
        setFeatured(data.modpacks ?? [])
      } catch {
        /* offline */
      }
      try {
        const newest = await window.nebula.modrinth.search({ type: 'mod', sort: 'newest', limit: 4 })
        setFresh(newest.hits ?? [])
      } catch {
        /* offline */
      }
      try {
        const versions = await window.nebula.versions.list()
        setLatest(versions.latest)
      } catch {
        /* offline */
      }
    })()
  }, [])

  const installed = instances.filter((i) => i.installed)
  const recent = useMemo(
    () => [...installed].sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0)),
    [installed],
  )
  const primary = recent[0]
  const totalPlaytime = instances.reduce((sum, i) => sum + (i.playTimeMs ?? 0), 0)
  const mods = content.filter((c) => c.kind === 'mod').length
  const packs = content.filter((c) => c.kind === 'resourcepack').length

  const busy = primary ? states[primary.id]?.running : false
  const installing = primary ? Boolean(states[primary.id]?.progress) && !primary.installed : false

  const play = () => {
    if (primary) launch(primary.id)
    else openCreate()
  }

  return (
    <div>
      <div className="hero">
        <img src={heroArt} alt="" />
        <div className="hero-body">
          <div className="hero-eyebrow">
            <Sparkles size={12} /> Nebula Launcher
          </div>
          <h1 style={{ margin: '0 0 8px', fontSize: 36, letterSpacing: '-0.03em', fontWeight: 750 }}>
            Welcome back, {settings.username}
          </h1>
          <p style={{ margin: '0 0 20px', color: '#cbc4e4', fontSize: 14, maxWidth: 520 }}>
            {primary
              ? `${primary.name} is ready — Minecraft ${primary.mcVersion}${
                  primary.loader !== 'vanilla' ? ` · ${primary.loader}` : ''
                }.`
              : 'Install a Minecraft version to start playing. Every release, snapshot and mod loader in one place.'}
          </p>

          <div className="hero-play">
            <button className="play-button" onClick={play} disabled={Boolean(busy) || installing}>
              {busy ? <span className="spinner" /> : <Play size={26} fill="currentColor" />}
              <span>
                <small>{busy ? 'Running' : primary ? 'Play' : 'Install'}</small>
                <b>{busy ? 'Minecraft is open' : primary ? primary.name : 'Minecraft'}</b>
              </span>
            </button>

            {installed.length > 1 && (
              <select
                className="select"
                style={{ width: 210 }}
                value={primary?.id ?? ''}
                onChange={(e) => launch(e.target.value)}
              >
                {recent.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {i.mcVersion}
                  </option>
                ))}
              </select>
            )}

            <button className="btn lg" onClick={() => navigate({ name: 'modrinth', kind: 'mod' })}>
              <Compass size={15} /> Browse mods
            </button>
          </div>
        </div>
      </div>

      <div className="stats" style={{ marginTop: 18 }}>
        <div className="stat">
          <div className="ico">
            <Layers size={17} />
          </div>
          <div>
            <b>{instances.length}</b>
            <span>Instances</span>
          </div>
        </div>
        <div className="stat">
          <div className="ico">
            <Boxes size={17} />
          </div>
          <div>
            <b>{mods}</b>
            <span>Mods installed</span>
          </div>
        </div>
        <div className="stat">
          <div className="ico">
            <Clock size={17} />
          </div>
          <div>
            <b>{formatPlaytime(totalPlaytime)}</b>
            <span>Total playtime</span>
          </div>
        </div>
        <div className="stat">
          <div className="ico">
            <Sparkles size={17} />
          </div>
          <div>
            <b>{packs}</b>
            <span>Resource packs</span>
          </div>
        </div>
      </div>

      {recent.length > 0 && (
        <>
          <div className="section-head">
            <h2 style={{ margin: 0, fontSize: 16 }}>Recently played</h2>
            <div className="spacer" />
            <button className="link" onClick={() => navigate({ name: 'instances' })}>
              All instances <ArrowRight size={12} style={{ verticalAlign: -1 }} />
            </button>
          </div>
          <div className="instance-grid">
            {recent.slice(0, 3).map((instance) => (
              <div key={instance.id} className="instance-card" onClick={() => navigate({ name: 'instance', id: instance.id })}>
                <div className="instance-art" style={{ filter: `hue-rotate(${hueFor(instance.mcVersion)}deg)` }}>
                  {instance.iconUrl ? <img src={instance.iconUrl} alt="" /> : <img src={heroArt} alt="" />}
                </div>
                <div className="instance-body">
                  <b>{instance.name}</b>
                  <span>
                    {instance.mcVersion}
                    {instance.loader !== 'vanilla' ? ` · ${instance.loader}` : ''} · played {relative(instance.lastPlayed)}
                  </span>
                  <div className="instance-actions">
                    <button
                      className="btn primary sm"
                      disabled={!instance.installed || states[instance.id]?.running}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (instance.installed) launch(instance.id)
                        else navigate({ name: 'instance', id: instance.id })
                      }}
                    >
                      <Play size={12} />
                      {instance.installed ? 'Play' : 'Install'}
                    </button>
                    <button
                      className="btn ghost sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        navigate({ name: 'mods', instanceId: instance.id })
                      }}
                    >
                      Mods
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="section-head">
        <h2 style={{ margin: 0, fontSize: 16 }}>Quick access</h2>
      </div>
      <div className="quick-grid">
        {[
          { icon: Compass, label: 'Modrinth', hint: 'Mods & packs', onClick: () => navigate({ name: 'modrinth', kind: 'mod' }) },
          { icon: Flame, label: 'CurseForge', hint: 'The big library', onClick: () => navigate({ name: 'curseforge', kind: 'mod' }) },
          { icon: Shirt, label: 'Skins', hint: 'Wear something new', onClick: () => navigate({ name: 'skins' }) },
          { icon: Boxes, label: 'Modpacks', hint: 'One-click packs', onClick: () => navigate({ name: 'modpacks' }) },
          { icon: Puzzle, label: 'Installed mods', hint: 'Manage everything', onClick: () => navigate({ name: 'mods' }) },
          { icon: Layers, label: 'Versions', hint: 'All releases', onClick: () => navigate({ name: 'versions' }) },
        ].map((item) => {
          const Icon = item.icon
          return (
            <button key={item.label} className="card hover quick-card" onClick={item.onClick}>
              <div className="ico">
                <Icon size={18} />
              </div>
              <div style={{ minWidth: 0, textAlign: 'left' }}>
                <b style={{ fontSize: 13 }}>{item.label}</b>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{item.hint}</div>
              </div>
            </button>
          )
        })}
      </div>

      <div className="section-head">
        <h2 style={{ margin: 0, fontSize: 16 }}>News & updates</h2>
        <div className="spacer" />
        <button className="link" onClick={() => navigate({ name: 'versions' })}>
          All versions <ArrowRight size={12} style={{ verticalAlign: -1 }} />
        </button>
      </div>
      <div className="news-grid">
        <div className="card news-card">
          <span className="news-tag">Minecraft Java</span>
          <b>{latest ? `Latest release: ${latest.release}` : 'Checking Mojang…'}</b>
          <span>
            {latest
              ? `Snapshots are at ${latest.snapshot}. Every version installs straight from Mojang's manifest.`
              : 'Reading the official version manifest.'}
          </span>
          <button className="btn sm" onClick={() => navigate({ name: 'versions' })}>
            Install a version
          </button>
        </div>

        <div className="card news-card fresh">
          <span className="news-tag">Fresh on Modrinth</span>
          {fresh.length === 0 ? (
            <span className="muted">Loading new projects…</span>
          ) : (
            <div className="fresh-list">
              {fresh.map((hit) => (
                <button
                  key={hit.project_id}
                  className="fresh-row"
                  onClick={() => ctx.openProject(hit.project_id, hit.project_type)}
                >
                  {hit.icon_url ? <img src={hit.icon_url} alt="" /> : <div className="icon-fallback" />}
                  <div>
                    <b>{hit.title}</b>
                    <span>{formatCount(hit.downloads)} downloads</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {featured.length > 0 && (
        <>
          <div className="section-head">
            <h2 style={{ margin: 0, fontSize: 16 }}>Featured modpacks</h2>
            <div className="spacer" />
            <button className="link" onClick={() => navigate({ name: 'modpacks' })}>
              Browse all <ArrowRight size={12} style={{ verticalAlign: -1 }} />
            </button>
          </div>
          <div className="pack-grid">
            {featured.slice(0, 4).map((pack) => (
              <div key={pack.project_id} className="pack-card" onClick={() => ctx.openProject(pack.project_id, 'modpack')}>
                <div className="pack-banner">
                  {pack.icon_url ? <img src={pack.icon_url} alt="" /> : <div className="pack-fallback" />}
                </div>
                <div className="pack-body">
                  <b>{pack.title}</b>
                  <span>{pack.description}</span>
                  <div className="pack-foot">
                    <span>{formatCount(pack.downloads)} downloads</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
