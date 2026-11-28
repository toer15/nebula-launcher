import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Download, Heart, Loader2, Search, Shirt, Sparkles, Upload, UserRound } from 'lucide-react'
import type { AppContext } from '../App'
import type { CurrentSkin, SkinEntry } from '../types'
import SkinHead from '../components/SkinHead'
import SkinViewer3D, { type ViewerAnimation } from '../components/SkinViewer3D'

type Mode = 'gallery' | 'favourites' | 'player'

export default function Skins({ ctx }: { ctx: AppContext }) {
  const [mode, setMode] = useState<Mode>('gallery')
  const [items, setItems] = useState<SkinEntry[]>([])
  const [favourites, setFavourites] = useState<SkinEntry[]>([])
  const [selected, setSelected] = useState<SkinEntry | null>(null)
  const [cursor, setCursor] = useState<string | undefined>()
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [playerName, setPlayerName] = useState('')
  const [modelFilter, setModelFilter] = useState<'all' | 'classic' | 'slim'>('all')
  const [animation, setAnimation] = useState<ViewerAnimation>('idle')
  const [spin, setSpin] = useState(true)
  const [current, setCurrent] = useState<CurrentSkin | null>(null)
  const [equipping, setEquipping] = useState(false)
  const [justEquipped, setJustEquipped] = useState<string | null>(null)
  const [busyDownload, setBusyDownload] = useState<string | null>(null)

  const refreshCurrent = useCallback(async () => {
    try {
      setCurrent(await window.nebula.skins.current())
    } catch {
      setCurrent(null)
    }
  }, [])

  const loadPage = useCallback(
    async (append: boolean, nextCursor?: string) => {
      if (append) setLoadingMore(true)
      else setLoading(true)
      setError(null)
      try {
        const page = await window.nebula.skins.browse({
          cursor: append ? nextCursor : undefined,
          size: 24,
          variant: modelFilter === 'all' ? undefined : modelFilter,
        })
        if (!append) setSelected(page.items[0] ?? null)
        setItems((prev) => (append ? [...prev, ...page.items] : page.items))
        setCursor(page.nextCursor)
      } catch (err: any) {
        setError(err?.message ?? 'Could not reach the skin gallery.')
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [modelFilter],
  )

  useEffect(() => {
    setItems([])
    setSelected(null)
    setCursor(undefined)
    if (mode === 'gallery') loadPage(false)
    if (mode === 'favourites') {
      setLoading(true)
      window.nebula.skins
        .favourites()
        .then((list) => {
          setFavourites(list)
          setItems(list)
          setSelected(list[0] ?? null)
        })
        .catch(() => setItems([]))
        .finally(() => setLoading(false))
    }
  }, [mode, loadPage])

  useEffect(() => {
    refreshCurrent()
    window.nebula.skins.favourites().then(setFavourites).catch(() => {})
  }, [refreshCurrent])

  const toggleFavourite = async (skin: SkinEntry) => {
    try {
      const next = await window.nebula.skins.favourite(skin)
      setFavourites(next)
      setItems((prev) =>
        prev.map((item) => (item.id === skin.id ? { ...item, favourite: next.some((f) => f.id === skin.id) } : item)),
      )
      if (mode === 'favourites') {
        setItems(next)
        if (selected?.id === skin.id) setSelected(next.find((f) => f.id === skin.id) ?? null)
      }
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not update favourites', 'error')
    }
  }

  const equip = async (skin: SkinEntry) => {
    setEquipping(true)
    setJustEquipped(null)
    try {
      const result = await window.nebula.skins.equip(skin)
      ctx.notify(`Skin equipped on ${result.username}`, 'success')
      setCurrent({ url: skin.textureUrl, model: result.variant, username: result.username })
      setJustEquipped(skin.id)
      await ctx.refreshAccounts()
      // Pull the newly equipped texture from Minecraft Services so the
      // top-right avatar and sidebar update immediately.
      await ctx.refreshProfile(true)
      setTimeout(() => setJustEquipped(null), 6000)
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Could not equip that skin', 'error')
    } finally {
      setEquipping(false)
    }
  }

  const importSkin = async () => {
    try {
      const skin = await window.nebula.skins.import()
      if (!skin) return
      setItems((prev) => [skin, ...prev])
      setSelected(skin)
      ctx.notify(`Imported ${skin.name}`, 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Import failed', 'error')
    }
  }

  const download = async (skin: SkinEntry) => {
    setBusyDownload(skin.id)
    try {
      const filePath = await window.nebula.skins.download(skin)
      if (filePath) ctx.notify(`Saved to ${filePath}`, 'success')
    } catch (err: any) {
      ctx.notify(err?.message ?? 'Download failed', 'error')
    } finally {
      setBusyDownload(null)
    }
  }

  const searchPlayer = async () => {
    if (!playerName.trim()) return
    setLoading(true)
    setError(null)
    try {
      const list = await window.nebula.skins.player(playerName.trim())
      setItems(list)
      setSelected(list[0] ?? null)
      setMode('player')
    } catch (err: any) {
      setError(err?.message ?? 'Player lookup failed')
    } finally {
      setLoading(false)
    }
  }

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return items
    return items.filter(
      (skin) => skin.name.toLowerCase().includes(term) || (skin.uploader ?? '').toLowerCase().includes(term),
    )
  }, [items, query])

  const isEquipped = (skin: SkinEntry) =>
    Boolean(current) && (current!.url === skin.textureUrl || justEquipped === skin.id)

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Skins</h1>
          <p>Browse thousands of community skins, preview them in 3D and wear them in-game.</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={importSkin}>
          <Upload size={14} /> Import PNG
        </button>
      </div>

      <div className="skins-layout">
        <div style={{ minWidth: 0 }}>
          <div className="skins-toolbar">
            <div className="chip-row">
              {(['gallery', 'favourites', 'player'] as Mode[]).map((tab) => (
                <button key={tab} className={`chip${mode === tab ? ' active' : ''}`} onClick={() => setMode(tab)}>
                  {tab === 'gallery' ? 'Gallery' : tab === 'favourites' ? `Favourites (${favourites.length})` : 'By player'}
                </button>
              ))}
            </div>
            {mode === 'gallery' && (
              <div className="chip-row">
                {(['all', 'classic', 'slim'] as const).map((value) => (
                  <button
                    key={value}
                    className={`chip${modelFilter === value ? ' active' : ''}`}
                    onClick={() => setModelFilter(value)}
                  >
                    {value === 'all' ? 'All models' : value === 'classic' ? 'Classic (Steve)' : 'Slim (Alex)'}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="row wrap" style={{ gap: 10, marginBottom: 16 }}>
            {mode === 'player' ? (
              <div className="search" style={{ width: 'min(360px, 100%)' }}>
                <Search size={15} />
                <input
                  placeholder="Minecraft username…"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && searchPlayer()}
                  spellCheck={false}
                />
              </div>
            ) : (
              <div className="search" style={{ width: 'min(360px, 100%)' }}>
                <Search size={15} />
                <input
                  placeholder="Filter loaded skins by name…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  spellCheck={false}
                />
              </div>
            )}
            {mode === 'player' && (
              <button className="btn primary sm" onClick={searchPlayer} disabled={loading}>
                {loading ? <Loader2 size={13} className="spin" /> : <UserRound size={13} />} Look up
              </button>
            )}
            <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>
              {loading ? 'Loading skins…' : `${visible.length} skins`}
            </span>
          </div>

          {error && (
            <div className="install-panel" style={{ borderColor: 'rgba(239,68,68,.4)', background: 'rgba(239,68,68,.08)' }}>
              {error}
            </div>
          )}

          {loading ? (
            <div className="skin-grid">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="skeleton" style={{ height: 214 }} />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="empty">
              <b>{mode === 'favourites' ? 'No favourites yet' : 'Nothing here'}</b>
              <span>
                {mode === 'favourites'
                  ? 'Tap the heart on any skin to keep it here.'
                  : 'Try another search, or import your own PNG.'}
              </span>
            </div>
          ) : (
            <div className="skin-grid">
              {visible.map((skin) => (
                <div
                  key={skin.id}
                  className={`skin-card${selected?.id === skin.id ? ' selected' : ''}`}
                  onClick={() => setSelected(skin)}
                >
                  <div className="skin-card-art">
                    <SkinHead url={skin.textureUrl} size={96} />
                    {isEquipped(skin) && (
                      <span className="skin-equipped">
                        <Check size={11} /> Equipped
                      </span>
                    )}
                    <button
                      className={`skin-fav${skin.favourite ? ' on' : ''}`}
                      title={skin.favourite ? 'Remove from favourites' : 'Add to favourites'}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleFavourite(skin)
                      }}
                    >
                      <Heart size={14} />
                    </button>
                  </div>
                  <div className="skin-card-body">
                    <b title={skin.name}>{skin.name}</b>
                    <span className={`skin-model ${skin.model}`}>{skin.model === 'slim' ? 'Slim · Alex' : 'Classic · Steve'}</span>
                  </div>
                  <div className="skin-card-actions">
                    <button
                      className="btn primary sm"
                      disabled={equipping}
                      onClick={(e) => {
                        e.stopPropagation()
                        equip(skin)
                      }}
                    >
                      {equipping && selected?.id === skin.id ? <Loader2 size={12} className="spin" /> : <Shirt size={12} />}
                      Select This Skin
                    </button>
                    <button
                      className="btn ghost sm icon-btn"
                      title="Download PNG"
                      disabled={busyDownload === skin.id}
                      onClick={(e) => {
                        e.stopPropagation()
                        download(skin)
                      }}
                    >
                      {busyDownload === skin.id ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {mode === 'gallery' && !loading && cursor && (
            <div className="row" style={{ justifyContent: 'center', marginTop: 20 }}>
              <button className="btn sm" onClick={() => loadPage(true, cursor)} disabled={loadingMore}>
                {loadingMore ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                {loadingMore ? 'Loading…' : 'Load more skins'}
              </button>
            </div>
          )}
        </div>

        <aside className="skin-preview">
          <div className="card">
            <div className="skin-preview-head">
              <div>
                <h3 style={{ margin: 0, fontSize: 14 }}>{selected?.name ?? 'Skin preview'}</h3>
                <span className="muted" style={{ fontSize: 11.5 }}>
                  {selected ? (selected.model === 'slim' ? 'Slim model · Alex' : 'Classic model · Steve') : 'Pick a skin'}
                </span>
              </div>
              {selected && (
                <button
                  className={`icon-btn fav${selected.favourite ? ' on' : ''}`}
                  onClick={() => toggleFavourite(selected)}
                  title="Favourite"
                >
                  <Heart size={15} />
                </button>
              )}
            </div>

            <SkinViewer3D
              skinUrl={selected?.textureUrl}
              model={selected?.model}
              animation={animation}
              autoRotate={spin}
              width={292}
              height={352}
            />

            <div className="row" style={{ gap: 6, justifyContent: 'center', marginBottom: 12 }}>
              {(['idle', 'walk'] as ViewerAnimation[]).map((value) => (
                <button
                  key={value}
                  className={`chip sm${animation === value ? ' active' : ''}`}
                  onClick={() => setAnimation(value)}
                >
                  {value === 'idle' ? 'Idle' : 'Walking'}
                </button>
              ))}
              <button className={`chip sm${spin ? ' active' : ''}`} onClick={() => setSpin((v) => !v)}>
                Auto-spin
              </button>
            </div>

            <button
              className="btn primary lg"
              style={{ width: '100%', justifyContent: 'center' }}
              disabled={!selected || equipping}
              onClick={() => selected && equip(selected)}
            >
              {equipping ? <Loader2 size={15} className="spin" /> : <Shirt size={15} />}
              {equipping ? 'Applying to your profile…' : 'Select This Skin'}
            </button>

            {justEquipped && (
              <div className="skin-confirm">
                <Check size={13} /> Skin equipped — restart Minecraft to see it in-game.
              </div>
            )}

            {current ? (
              <div className="skin-current">
                <SkinHead url={current.url} size={34} />
                <div>
                  <b>Currently equipped</b>
                  <span>
                    {current.username} · {current.model === 'slim' ? 'Slim' : 'Classic'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="skin-current off">
                <div className="icon-fallback">
                  <UserRound size={16} />
                </div>
                <div>
                  <b>No Microsoft account</b>
                  <span>Sign in from Accounts to wear these skins.</span>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
