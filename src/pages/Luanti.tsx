import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  Globe2,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Users,
  Wifi,
} from 'lucide-react'
import type { AppContext } from '../App'
import Modal from '../components/Modal'
import type { LuantiInstallProgress, LuantiServer, LuantiServerList, LuantiStatus } from '../types'

type Filter = 'all' | 'online' | 'open'
type Sort = 'players' | 'ping' | 'name'

function cleanPlayerName(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20)
}

function pingLabel(ping: number): string {
  if (!ping) return '—'
  return `${Math.max(1, Math.round(ping * 1000))} ms`
}

function exitDetail(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default function Luanti({
  ctx,
  query,
}: {
  ctx: AppContext
  query: string
}) {
  const notify = ctx.notify
  const [status, setStatus] = useState<LuantiStatus | null>(null)
  const [data, setData] = useState<LuantiServerList | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState<string | null>(null)
  const [progress, setProgress] = useState<LuantiInstallProgress | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('players')
  const [playerName, setPlayerName] = useState(
    cleanPlayerName(ctx.settings.luantiPlayerName || ctx.settings.username) || 'Player',
  )
  const [joinTarget, setJoinTarget] = useState<LuantiServer | null>(null)
  const [serverPassword, setServerPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [joinBusy, setJoinBusy] = useState<string | null>(null)

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await window.nebula.luanti.status())
    } catch (err) {
      setInstallError(exitDetail(err))
      setStatus({ installed: false, source: 'missing' })
    }
  }, [])

  const refreshServers = useCallback(async (announce = false) => {
    setError(null)
    if (announce) setRefreshing(true)
    else setLoading(true)
    try {
      setData(await window.nebula.luanti.servers())
      if (announce) notify('Luanti server list refreshed', 'success')
    } catch (err) {
      setError(exitDetail(err))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [notify])

  useEffect(() => {
    void refreshStatus()
    void refreshServers()
  }, [refreshStatus, refreshServers])

  useEffect(() => {
    return window.nebula.luanti.onProgress((payload) => setProgress(payload))
  }, [])

  const installed = Boolean(status?.installed)
  const searchTerm = (search.trim() || query.trim()).toLowerCase()

  const servers = useMemo(() => {
    const rows = (data?.servers ?? []).filter((server) => {
      if (filter === 'online' && server.clients <= 0) return false
      if (filter === 'open' && server.password) return false
      if (!searchTerm) return true
      return `${server.name} ${server.description} ${server.gameid} ${server.address} ${server.continent ?? ''}`
        .toLowerCase()
        .includes(searchTerm)
    })

    return rows.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'ping') {
        const aPing = a.ping || Number.POSITIVE_INFINITY
        const bPing = b.ping || Number.POSITIVE_INFINITY
        return aPing - bPing
      }
      return b.clients - a.clients || a.name.localeCompare(b.name)
    })
  }, [data, filter, searchTerm, sort])

  const savePlayerName = useCallback(async () => {
    const name = cleanPlayerName(playerName) || 'Player'
    if (name !== playerName) setPlayerName(name)
    try {
      await window.nebula.settings.set({ luantiPlayerName: name })
      await ctx.refreshSettings()
    } catch {
      /* the name still works for this join */
    }
    return name
  }, [ctx, playerName])

  const install = async () => {
    setInstalling(true)
    setInstallError(null)
    setProgress({ percent: 1, detail: 'Starting Luanti download…' })
    try {
      const next = await window.nebula.luanti.install()
      setStatus(next)
      ctx.notify('Luanti is installed — pick a server and join', 'success')
    } catch (err) {
      setInstallError(exitDetail(err))
      ctx.notify(exitDetail(err), 'error')
    } finally {
      setInstalling(false)
      setProgress(null)
      await refreshStatus()
    }
  }

  const chooseInstall = async () => {
    try {
      const next = await window.nebula.luanti.choose()
      setStatus(next)
      if (next.installed) ctx.notify(`Using Luanti ${next.version ?? ''} from this PC`, 'success')
    } catch (err) {
      ctx.notify(exitDetail(err), 'error')
    }
  }

  const openFolder = async () => {
    try {
      await window.nebula.luanti.openFolder()
    } catch (err) {
      ctx.notify(exitDetail(err), 'error')
    }
  }

  const join = async (server: LuantiServer, password?: string) => {
    if (joinBusy) return
    if (server.password && !password) {
      ctx.notify('Enter a password for this server first.', 'error')
      return
    }
    const name = await savePlayerName()
    setJoinBusy(server.id)
    try {
      await window.nebula.luanti.launch({
        address: server.address,
        port: server.port,
        name,
        password: password || undefined,
      })
      setJoinTarget(null)
      setServerPassword('')
      setShowPassword(false)
      ctx.notify(`Launching Luanti — joining ${server.name}…`, 'success')
    } catch (err) {
      ctx.notify(exitDetail(err), 'error')
    } finally {
      setJoinBusy(null)
    }
  }

  const openJoin = (server: LuantiServer) => {
    if (!installed) {
      ctx.notify('Install Luanti first — it’s free and needs no account.', 'error')
      return
    }
    if (!server.password) {
      void join(server)
      return
    }
    setServerPassword('')
    setShowPassword(false)
    setJoinTarget(server)
  }

  const closeJoin = () => {
    if (joinBusy) return
    setJoinTarget(null)
    setServerPassword('')
    setShowPassword(false)
  }

  return (
    <div className="luanti-page">
      <div className="page-head luanti-head">
        <div>
          <div className="luanti-eyebrow">
            <span className="badge luanti-free">
              <ShieldCheck size={11} /> Free multiplayer · no Microsoft account
            </span>
          </div>
          <h1>
            <Gamepad2 size={24} /> Luanti
          </h1>
          <p>
            The free, open-source voxel game formerly known as Minetest. Browse public worlds, pick a name and
            join friends without a Microsoft login.
          </p>
        </div>
        <div className="spacer" />
        <button
          className="btn ghost"
          onClick={() => void window.nebula.shell.openExternal('https://www.luanti.org')}
        >
          Luanti.org <ExternalLink size={13} />
        </button>
      </div>

      {status === null ? (
        <div className="card luanti-install">
          <div className="luanti-install-icon">
            <Loader2 size={22} className="spin" />
          </div>
          <div className="luanti-install-copy">
            <h2>Finding Luanti…</h2>
            <p>Checking for an existing install. You can also point Nebula at a copy you already have.</p>
          </div>
        </div>
      ) : !status.installed ? (
        <div className="card luanti-install">
          <div className="luanti-install-icon">
            <Gamepad2 size={24} />
          </div>
          <div className="luanti-install-copy">
            <h2>Install Luanti once — then join any server</h2>
            <p>
              Nebula downloads the official Luanti Windows build. It does not need Java or a Microsoft account.
              Servers are free to join and each one keeps its own username and password.
            </p>
            {progress && (
              <div className="luanti-progress">
                <div className="row">
                  <span>{progress.detail}</span>
                  <span>{Math.round(progress.percent)}%</span>
                </div>
                <div className="progress">
                  <i style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }} />
                </div>
              </div>
            )}
            {installError && <div className="luanti-error">{installError}</div>}
            <div className="luanti-install-actions">
              <button className="btn primary" onClick={() => void install()} disabled={installing}>
                {installing ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                {installing ? 'Installing Luanti…' : 'Download Luanti'}
              </button>
              <button className="btn ghost" onClick={() => void chooseInstall()} disabled={installing}>
                <FolderOpen size={14} /> Use an existing install
              </button>
              <span className="luanti-install-hint">~17 MB · Official build · No account needed</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="card luanti-install ready">
          <div className="luanti-install-icon ready">
            <CheckCircle2 size={23} />
          </div>
          <div className="luanti-install-copy">
            <h2>
              Luanti {status.version ?? ''} ready <span className="badge luanti-ready">No account required</span>
            </h2>
            <p>
              {status.source === 'managed'
                ? 'Installed and managed by Nebula. Choose a public server below to launch straight into the world.'
                : `Found ${status.source === 'custom' ? 'at the location you chose' : 'on this PC'}. Choose a public server below to launch straight into the world.`}
            </p>
            <div className="luanti-install-actions">
              <button className="btn ghost sm" onClick={() => void openFolder()}>
                <FolderOpen size={13} /> Open Luanti folder
              </button>
              <button className="btn ghost sm" onClick={() => void chooseInstall()}>
                Use another install
              </button>
              {status.path && (
                <span className="luanti-path" title={status.path}>
                  {status.path}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="luanti-browser-head">
        <div>
          <h2>Public servers</h2>
          <p>
            {data ? (
              <>
                <Server size={13} /> {data.onlineServers.toLocaleString()} servers ·{' '}
                <Users size={13} /> {data.onlinePlayers.toLocaleString()} players online
                {searchTerm || filter !== 'all' ? ` · ${servers.length} shown` : ''}
              </>
            ) : (
              'Loading the official Luanti server list…'
            )}
          </p>
        </div>
        <label className="luanti-name">
          <span>Player name</span>
          <input
            className="input"
            value={playerName}
            maxLength={20}
            spellCheck={false}
            onChange={(event) => setPlayerName(event.target.value)}
            onBlur={() => void savePlayerName()}
            placeholder="Player"
          />
        </label>
      </div>

      <div className="luanti-toolbar">
        <div className="luanti-search">
          <Search size={14} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search servers, games or regions…"
            spellCheck={false}
            aria-label="Search Luanti servers"
          />
        </div>
        <div className="chip-row luanti-filters">
          {([
            ['all', 'All servers'],
            ['online', 'Players online'],
            ['open', 'Open registration'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              className={`chip${filter === value ? ' active' : ''}`}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="spacer" />
        <select
          className="input luanti-sort"
          value={sort}
          onChange={(event) => setSort(event.target.value as Sort)}
          aria-label="Sort servers"
        >
          <option value="players">Most players</option>
          <option value="ping">Lowest ping</option>
          <option value="name">Name A–Z</option>
        </select>
        <button
          className="btn ghost icon"
          onClick={() => void refreshServers(true)}
          disabled={refreshing}
          title="Refresh server list"
          aria-label="Refresh server list"
        >
          <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
        </button>
      </div>

      {error && (
        <div className="card luanti-error-card">
          <b>Could not load the public server list.</b>
          <p>{error} Check your connection and try again.</p>
          <button className="btn ghost sm" onClick={() => void refreshServers(true)}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="luanti-loading">
          <Loader2 size={20} className="spin" />
          Reading the official server list…
        </div>
      ) : servers.length === 0 && !error ? (
        <div className="card luanti-empty">
          <Globe2 size={26} />
          <b>No servers match that search</b>
          <p>Try another game, region or clear the filters. New servers appear all the time.</p>
          <button
            className="btn ghost sm"
            onClick={() => {
              setSearch('')
              setFilter('all')
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="luanti-server-list">
          {servers.map((server, index) => (
            <article className="luanti-server" key={`${server.id}:${index}`}>
              <div className="luanti-server-mark">
                <Globe2 size={20} />
              </div>
              <div className="luanti-server-main">
                <div className="luanti-server-title">
                  <b>{server.name}</b>
                  <span className="badge luanti-game">{server.gameid}</span>
                  {server.password && (
                    <span className="luanti-lock" title="This server requires a password">
                      <Lock size={11} /> Password
                    </span>
                  )}
                  {server.creative && <span className="luanti-flag">Creative</span>}
                  {server.pvp && <span className="luanti-flag">PvP</span>}
                </div>
                <p className="luanti-server-desc">{server.description || 'No description provided.'}</p>
                <div className="luanti-server-meta">
                  <span>
                    <Users size={12} /> <b>{server.clients.toLocaleString()}</b>
                    {server.clientsMax ? ` / ${server.clientsMax.toLocaleString()}` : ''} online
                  </span>
                  <span>
                    <Wifi size={12} /> {pingLabel(server.ping)}
                  </span>
                  {server.version && <span>Luanti {server.version}</span>}
                  {server.continent && <span>{server.continent}</span>}
                  {server.mapgen && <span>Mapgen {server.mapgen}</span>}
                </div>
              </div>
              <div className="luanti-server-actions">
                {server.url && (
                  <button
                    className="btn ghost icon sm"
                    title="Open server website"
                    aria-label={`Open ${server.name} website`}
                    onClick={() => void window.nebula.shell.openExternal(server.url!)}
                  >
                    <ExternalLink size={14} />
                  </button>
                )}
                <button
                  className="btn primary sm"
                  onClick={() => openJoin(server)}
                  disabled={!installed || joinBusy !== null}
                  title={installed ? `Join ${server.name}` : 'Install Luanti first'}
                >
                  {joinBusy === server.id ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
                  Join
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="luanti-footnote">
        <ShieldCheck size={14} />
        Luanti is a separate free game from Minecraft. Nebula never asks for a Microsoft account here, and your
        Luanti password stays with the server you join.
      </div>

      {joinTarget && (
        <Modal
          title={`Join ${joinTarget.name}`}
          subtitle="This server requires a password. First visit? Choose one to register, or use a shared password the server gave you. Returning players enter the password they set here."
          onClose={closeJoin}
          footer={
            <>
              <button className="btn ghost" onClick={closeJoin} disabled={joinBusy !== null}>
                Cancel
              </button>
              <button
                className="btn primary"
                onClick={() => void join(joinTarget, serverPassword)}
                disabled={!serverPassword || joinBusy !== null}
              >
                {joinBusy === joinTarget.id ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
                Join server
              </button>
            </>
          }
        >
          <div className="field">
            <label>Your Luanti password</label>
            <div className="password-field">
              <input
                className="input"
                type={showPassword ? 'text' : 'password'}
                value={serverPassword}
                autoFocus
                onChange={(event) => setServerPassword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && serverPassword && !joinBusy) {
                    void join(joinTarget, serverPassword)
                  }
                }}
                placeholder={joinTarget.password ? 'Required by this server' : 'Use a memorable password'}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <span className="hint">
              You are joining as <b>{cleanPlayerName(playerName) || 'Player'}</b>. Luanti accounts belong to
              individual servers, not Microsoft. Enter your existing password, or choose a strong one to register.
              If the server gave you a shared password, use that.
            </span>
          </div>
        </Modal>
      )}
    </div>
  )
}
