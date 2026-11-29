import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Sidebar from './components/Sidebar'
import TopBar from './components/TopBar'
import Toasts, { type ToastItem } from './components/Toast'
import JavaNotice from './components/JavaNotice'
import UpdateNotice from './components/UpdateNotice'
import AccountSetupModal from './components/AccountSetupModal'
import CreateInstanceModal from './components/CreateInstanceModal'
import Home from './pages/Home'
import Luanti from './pages/Luanti'
import Versions from './pages/Versions'
import Modrinth from './pages/Modrinth'
import CurseForge from './pages/CurseForge'
import CurseForgeDetail from './pages/CurseForgeDetail'
import Skins from './pages/Skins'
import Modpacks from './pages/Modpacks'
import InstanceDetail from './pages/InstanceDetail'
import Mods from './pages/Mods'
import Downloads from './pages/Downloads'
import Accounts from './pages/Accounts'
import SettingsPage from './pages/SettingsPage'
import ProjectDetail from './pages/ProjectDetail'
import VersionDetail from './pages/VersionDetail'
import type {
  Account,
  AccountProfile,
  CurseForgeKind,
  DownloadItem,
  Instance,
  LauncherInfo,
  Progress,
  Settings,
} from './types'

export type Route =
  | { name: 'home' }
  | { name: 'luanti' }
  | { name: 'versions' }
  | {
      name: 'modrinth'
      kind: 'mod' | 'modpack' | 'resourcepack' | 'shader' | 'datapack'
      targetInstanceId?: string
      targetWorld?: string
    }
  | { name: 'curseforge'; kind: CurseForgeKind }
  | { name: 'curseforgeProject'; id: number; kind: CurseForgeKind }
  | { name: 'skins' }
  | { name: 'modpacks' }
  | { name: 'instance'; id: string }
  | { name: 'version'; id: string }
  | { name: 'mods'; instanceId?: string }
  | { name: 'downloads' }
  | { name: 'accounts'; add?: boolean }
  | { name: 'settings'; section?: string }
  | { name: 'project'; id: string; kind: string }

export type LaunchState = {
  running: boolean
  logs: string[]
  progress: Progress | null
}

export type AppContext = {
  settings: Settings
  info: LauncherInfo | null
  instances: Instance[]
  accounts: Account[]
  activeAccount: Account | null
  accountProfile: AccountProfile | null
  downloads: DownloadItem[]
  route: Route
  navigate: (route: Route) => void
  refresh: () => Promise<void>
  refreshSettings: () => Promise<void>
  refreshAccounts: () => Promise<void>
  refreshProfile: (force?: boolean) => Promise<AccountProfile | null>
  refreshInfo: () => Promise<void>
  refreshDownloads: () => Promise<void>
  openAccountSetup: () => void
  notify: (message: string, kind?: 'info' | 'success' | 'error') => void
  install: (instanceId: string) => Promise<void>
  downloadVersion: (mcVersion: string) => Promise<void>
  launch: (instanceId: string) => Promise<void>
  stop: (instanceId: string) => Promise<void>
  states: Record<string, LaunchState>
  openCreate: (mcVersion?: string) => void
  openProject: (id: string, kind: string) => void
  createInstance: (input: {
    name: string
    mcVersion: string
    loader: string
    loaderVersion?: string
    iconUrl?: string
    install: boolean
  }) => Promise<Instance | null>
}

const EMPTY_STATE: LaunchState = { running: false, logs: [], progress: null }

const FALLBACK_SETTINGS: Settings = {
  username: 'Player',
  memoryMb: 4096,
  jvmArgs: '',
  javaPath: '',
  keepLauncherOpen: true,
  downloadConcurrency: 12,
  showSnapshots: false,
  gameWidth: 1280,
  gameHeight: 720,
  fullscreen: false,
  accent: 'violet',
  theme: 'nebula',
  reduceMotion: false,
  curseforgeApiKey: '',
  luantiPath: '',
  luantiPlayerName: 'Player',
}

export default function App() {
  const [route, setRoute] = useState<Route>({ name: 'luanti' })
  const [settings, setSettings] = useState<Settings | null>(null)
  const [info, setInfo] = useState<LauncherInfo | null>(null)
  const [instances, setInstances] = useState<Instance[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [activeAccount, setActiveAccount] = useState<Account | null>(null)
  const [accountProfile, setAccountProfile] = useState<AccountProfile | null>(null)
  const [downloads, setDownloads] = useState<DownloadItem[]>([])
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [states, setStates] = useState<Record<string, LaunchState>>({})
  const [createOpen, setCreateOpen] = useState<{ mcVersion?: string } | null>(null)
  const [query, setQuery] = useState('')
  const [accountsLoaded, setAccountsLoaded] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const authChecked = useRef(false)
  const pendingDownloads = useRef(new Set<string>())
  const logQueue = useRef<Record<string, string[]>>({})
  const logTimer = useRef<number | null>(null)
  const progressQueue = useRef<Record<string, Progress>>({})
  const progressTimer = useRef<number | null>(null)
  const downloadQueue = useRef<DownloadItem[] | null>(null)
  const downloadTimer = useRef<number | null>(null)
  const routeRef = useRef(route)
  routeRef.current = route

  const notify = useCallback((message: string, kind: 'info' | 'success' | 'error' = 'info') => {
    const id = Math.random().toString(36).slice(2)
    setToasts((prev) => [...prev, { id, message, kind }])
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 5200)
  }, [])

  const refresh = useCallback(async () => {
    const list = await window.nebula.instances.list()
    setInstances(list)
  }, [])

  const refreshSettings = useCallback(async () => {
    const next = await window.nebula.settings.get()
    setSettings(next)
  }, [])

  const refreshAccounts = useCallback(async () => {
    try {
      const data = await window.nebula.accounts.list()
      setAccounts(data.accounts)
      setActiveAccount(data.accounts.find((a) => a.id === data.activeId) ?? null)
    } catch {
      /* ignore */
    } finally {
      setAccountsLoaded(true)
    }
  }, [])

  const refreshProfile = useCallback(async (force = false) => {
    try {
      const next = await window.nebula.accounts.profile(force)
      setAccountProfile(next)
      return next
    } catch {
      return null
    }
  }, [])

  const refreshInfo = useCallback(async () => {
    try {
      setInfo(await window.nebula.info())
    } catch {
      /* ignore */
    }
  }, [])

  const refreshDownloads = useCallback(async () => {
    try {
      setDownloads(await window.nebula.downloads.list())
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    ;(async () => {
      await refreshSettings()
      await refresh()
      await refreshAccounts()
      await refreshDownloads()
      await refreshInfo()
      await refreshProfile(false)
    })()
  }, [refresh, refreshSettings, refreshAccounts, refreshDownloads, refreshInfo, refreshProfile])

  // First launch with no saved accounts opens the account chooser. This runs
  // once, after both settings and the account list have loaded.
  useEffect(() => {
    if (!settings || !accountsLoaded || authChecked.current) return
    authChecked.current = true
    if (accounts.length === 0) setAuthOpen(true)
  }, [settings, accountsLoaded, accounts.length])

  // Re-read the Minecraft profile when the selected account changes so the
  // top-right avatar can never show the previous player's skin.
  useEffect(() => {
    if (!activeAccount?.id) return
    void refreshProfile(true)
  }, [activeAccount?.id, refreshProfile])

  // Catch skins changed outside the launcher, and keep long sessions fresh.
  useEffect(() => {
    const onFocus = () => {
      void refreshProfile(false)
      void refreshAccounts()
    }
    window.addEventListener('focus', onFocus)
    const timer = window.setInterval(() => void refreshProfile(false), 4 * 60 * 1000)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.clearInterval(timer)
    }
  }, [refreshProfile, refreshAccounts])

  useEffect(() => {
    // Downloads send an event for every chunk. Coalescing them keeps the whole
    // app from re-rendering dozens of times a second during a big install.
    const offDownloads = window.nebula.downloads.on((items) => {
      downloadQueue.current = items
      if (downloadTimer.current != null) return
      downloadTimer.current = window.setTimeout(() => {
        downloadTimer.current = null
        if (downloadQueue.current) setDownloads(downloadQueue.current)
      }, 100)
    })
    return () => {
      offDownloads()
      if (downloadTimer.current != null) window.clearTimeout(downloadTimer.current)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = settings?.theme ?? 'nebula'
    document.documentElement.dataset.accent = settings?.accent ?? 'violet'
  }, [settings?.theme, settings?.accent])

  useEffect(() => {
    const flushProgress = () => {
      progressTimer.current = null
      const queued = progressQueue.current
      progressQueue.current = {}
      const ids = Object.keys(queued)
      if (ids.length === 0) return
      setStates((prev) => {
        const next = { ...prev }
        for (const instanceId of ids) {
          next[instanceId] = { ...(next[instanceId] ?? EMPTY_STATE), progress: queued[instanceId] }
        }
        return next
      })
    }

    const flushLogs = () => {
      logTimer.current = null
      const queued = logQueue.current
      logQueue.current = {}
      const ids = Object.keys(queued)
      if (ids.length === 0) return
      setStates((prev) => {
        const next = { ...prev }
        for (const instanceId of ids) {
          const current = next[instanceId] ?? EMPTY_STATE
          next[instanceId] = { ...current, logs: [...current.logs, ...queued[instanceId]].slice(-400) }
        }
        return next
      })
    }

    const offProgress = window.nebula.on.installProgress((payload) => {
      progressQueue.current[payload.instanceId] = {
        stage: payload.stage,
        detail: payload.detail,
        current: payload.current,
        total: payload.total,
      }
      if (progressTimer.current == null) {
        progressTimer.current = window.setTimeout(flushProgress, 80)
      }
    })

    const offLog = window.nebula.on.launchLog((payload) => {
      const queue = logQueue.current[payload.instanceId] ?? (logQueue.current[payload.instanceId] = [])
      queue.push(payload.line)
      if (logTimer.current == null) {
        logTimer.current = window.setTimeout(flushLogs, 100)
      }
    })

    const offExit = window.nebula.on.launchExit((payload) => {
      flushProgress()
      flushLogs()
      setStates((prev) => ({
        ...prev,
        [payload.instanceId]: { ...(prev[payload.instanceId] ?? EMPTY_STATE), running: false },
      }))
      notify(`Minecraft closed${payload.code === 0 ? '' : ` (exit ${payload.code})`}`, payload.code === 0 ? 'success' : 'info')
      refresh()
    })

    return () => {
      offProgress()
      offLog()
      offExit()
      if (progressTimer.current != null) window.clearTimeout(progressTimer.current)
      if (logTimer.current != null) window.clearTimeout(logTimer.current)
    }
  }, [notify, refresh])

  const navigate = useCallback((next: Route) => {
    // Route changes are interruptible, so a heavy page never blocks the click
    // feedback or the previous screen's paint.
    startTransition(() => {
      setRoute(next)
      if (next.name === 'luanti') setQuery('')
    })
    const scroller = document.querySelector('.content')
    if (scroller) scroller.scrollTop = 0
  }, [])

  const install = useCallback(
    async (instanceId: string) => {
      setStates((prev) => ({
        ...prev,
        [instanceId]: { ...(prev[instanceId] ?? EMPTY_STATE), progress: { stage: 'Starting', current: 0, total: 1 } },
      }))
      try {
        await window.nebula.install.start(instanceId)
        notify('Installation complete', 'success')
        await refresh()
        await refreshDownloads()
      } catch (err: any) {
        notify(err?.message ?? 'Installation failed', 'error')
        setStates((prev) => ({
          ...prev,
          [instanceId]: { ...(prev[instanceId] ?? EMPTY_STATE), progress: null },
        }))
        await refreshDownloads()
      }
    },
    [notify, refresh, refreshDownloads],
  )

  /**
   * One-click version download: reuses an existing version when there is one,
   * otherwise creates a default-named instance and starts installing it right
   * away, so the version is never picked twice.
   */
  const downloadVersion = useCallback(
    async (mcVersion: string) => {
      // A double click should not create two copies of the same version.
      if (pendingDownloads.current.has(mcVersion)) return
      pendingDownloads.current.add(mcVersion)
      try {
        const existing = instances.find((entry) => entry.mcVersion === mcVersion)
        if (existing) {
          navigate({ name: 'instance', id: existing.id })
          if (!existing.installed) void install(existing.id)
          return
        }

        const taken = new Set(instances.map((entry) => entry.name))
        let name = `Minecraft ${mcVersion}`
        for (let suffix = 2; taken.has(name); suffix++) name = `Minecraft ${mcVersion} ${suffix}`

        const instance = await window.nebula.instances.create({
          name,
          mcVersion,
          loader: 'vanilla',
        })
        await refresh()
        navigate({ name: 'instance', id: instance.id })
        void install(instance.id)
      } catch (err: any) {
        notify(err?.message ?? 'Could not create this version', 'error')
      } finally {
        pendingDownloads.current.delete(mcVersion)
      }
    },
    [instances, install, navigate, notify, refresh],
  )

  const launch = useCallback(
    async (instanceId: string) => {
      try {
        setStates((prev) => ({
          ...prev,
          [instanceId]: { ...(prev[instanceId] ?? EMPTY_STATE), running: true, logs: [] },
        }))
        await window.nebula.launch.start(instanceId)
        notify('Launching Minecraft…', 'success')
      } catch (err: any) {
        notify(err?.message ?? 'Could not launch', 'error')
        setStates((prev) => ({
          ...prev,
          [instanceId]: { ...(prev[instanceId] ?? EMPTY_STATE), running: false },
        }))
      }
    },
    [notify],
  )

  const stop = useCallback(async (instanceId: string) => {
    await window.nebula.launch.stop(instanceId)
    setStates((prev) => ({
      ...prev,
      [instanceId]: { ...(prev[instanceId] ?? EMPTY_STATE), running: false },
    }))
  }, [])

  const createInstance = useCallback(
    async (input: { name: string; mcVersion: string; loader: string; loaderVersion?: string; iconUrl?: string; install: boolean }) => {
      try {
        const instance = await window.nebula.instances.create({
          name: input.name,
          mcVersion: input.mcVersion,
          loader: input.loader,
          loaderVersion: input.loaderVersion,
          iconUrl: input.iconUrl,
        })
        await refresh()
        if (input.install) {
          await install(instance.id)
        }
        notify(`Installed ${instance.name}`, 'success')
        return instance
      } catch (err: any) {
        notify(err?.message ?? 'Could not install this version', 'error')
        return null
      }
    },
    [install, notify, refresh],
  )

  const openCreate = useCallback((mcVersion?: string) => setCreateOpen({ mcVersion }), [])
  const openProject = useCallback((id: string, kind: string) => navigate({ name: 'project', id, kind }), [navigate])
  const openAccountSetup = useCallback(() => setAuthOpen(true), [])

  const ctx: AppContext = useMemo(
    () => ({
      settings: settings ?? FALLBACK_SETTINGS,
      info,
      instances,
      accounts,
      activeAccount,
      accountProfile,
      downloads,
      route,
      navigate,
      refresh,
      refreshSettings,
      refreshAccounts,
      refreshProfile,
      refreshInfo,
      refreshDownloads,
      openAccountSetup,
      notify,
      install,
      downloadVersion,
      launch,
      stop,
      states,
      openCreate,
      openProject,
      createInstance,
    }),
    [
      settings,
      info,
      instances,
      accounts,
      activeAccount,
      accountProfile,
      downloads,
      route,
      navigate,
      refresh,
      refreshSettings,
      refreshAccounts,
      refreshProfile,
      refreshInfo,
      refreshDownloads,
      openAccountSetup,
      notify,
      install,
      downloadVersion,
      launch,
      stop,
      states,
      openCreate,
      openProject,
      createInstance,
    ],
  )

  if (!settings) {
    return (
      <div className="app">
        <div className="titlebar">
          <div className="brandmark">
            <span className="dot" />
            Nebula Launcher
          </div>
        </div>
        <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
          <div className="spinner" />
        </div>
      </div>
    )
  }

  return (
    <div className={`app${settings.reduceMotion ? ' reduce-motion' : ''}`}>
      <div className="titlebar">
        <div className="brandmark">
          <span className="dot" />
          Nebula Launcher
        </div>
        <div className="spacer" />
      </div>

      <div className="shell" style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <Sidebar ctx={ctx} />
        <main className="main" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <TopBar ctx={ctx} query={query} setQuery={setQuery} />
          <div className="content">
            {route.name !== 'luanti' && <JavaNotice ctx={ctx} />}
            <UpdateNotice ctx={ctx} />
            {route.name === 'home' && <Home ctx={ctx} />}
            {route.name === 'luanti' && <Luanti ctx={ctx} query={query} />}
            {route.name === 'versions' && <Versions ctx={ctx} query={query} />}
            {route.name === 'modrinth' && (
              <Modrinth
                ctx={ctx}
                kind={route.kind}
                query={query}
                targetInstanceId={route.targetInstanceId}
                targetWorld={route.targetWorld}
              />
            )}
            {route.name === 'curseforge' && <CurseForge ctx={ctx} kind={route.kind} query={query} />}
            {route.name === 'curseforgeProject' && <CurseForgeDetail ctx={ctx} id={route.id} kind={route.kind} />}
            {route.name === 'skins' && <Skins ctx={ctx} />}
            {route.name === 'modpacks' && <Modpacks ctx={ctx} query={query} />}
            {route.name === 'instance' && <InstanceDetail ctx={ctx} id={route.id} />}
            {route.name === 'version' && <VersionDetail ctx={ctx} id={route.id} />}
            {route.name === 'mods' && <Mods ctx={ctx} instanceId={route.instanceId} />}
            {route.name === 'downloads' && <Downloads ctx={ctx} />}
            {route.name === 'accounts' && <Accounts ctx={ctx} autoAdd={route.add} />}
            {route.name === 'settings' && <SettingsPage ctx={ctx} initialSection={route.section} />}
            {route.name === 'project' && <ProjectDetail ctx={ctx} id={route.id} kind={route.kind} />}
          </div>
        </main>
      </div>

      {createOpen && (
        <CreateInstanceModal ctx={ctx} initialVersion={createOpen.mcVersion} onClose={() => setCreateOpen(null)} />
      )}

      {authOpen && <AccountSetupModal ctx={ctx} onClose={() => setAuthOpen(false)} />}

      <Toasts items={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </div>
  )
}
