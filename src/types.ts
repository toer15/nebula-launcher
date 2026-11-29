export type * from '../shared/types'

import type {
  Account,
  AccountProfile,
  BackupSummary,
  ConfigSummary,
  CurrentSkin,
  CurseForgeCategory,
  CurseForgeFile,
  CurseForgeMod,
  CurseForgeSearchResult,
  CurseForgeStatus,
  DownloadItem,
  InstalledContent,
  Instance,
  InstanceStats,
  JavaRuntime,
  LauncherInfo,
  LoaderOption,
  LogContent,
  LogSummary,
  LuantiInstallProgress,
  LuantiServerList,
  LuantiStatus,
  MinecraftVersion,
  ModrinthProject,
  ModrinthSearchHit,
  ModrinthSearchResult,
  ModrinthVersion,
  ScreenshotSummary,
  Settings,
  SkinEntry,
  SkinModel,
  SkinPage,
  UpdateState,
  VersionDetails,
  WorldSummary,
} from '../shared/types'

export type CurseForgeKind = 'mod' | 'modpack' | 'resourcepack' | 'shader' | 'datapack' | 'world'

export type DeviceCodePayload = {
  user_code: string
  verification_uri: string
  device_code: string
  expires_in: number
  interval: number
  message: string
}

export type NebulaApi = {
  info: () => Promise<LauncherInfo>
  settings: {
    get: () => Promise<Settings>
    set: (patch: Partial<Settings>) => Promise<Settings>
  }
  versions: {
    list: (force?: boolean) => Promise<{
      latest: { release: string; snapshot: string }
      versions: MinecraftVersion[]
      installed: string[]
      downloaded: string[]
    }>
    loaders: (loader: string, mcVersion: string) => Promise<LoaderOption[]>
    resolveVersion: (mcVersion: string, loader: string, loaderVersion?: string) => Promise<{ versionId: string; loaderVersion?: string }>
    details: (id: string) => Promise<VersionDetails>
    uninstall: (id: string) => Promise<{ removed: boolean; freedBytes: number; affectedInstances: string[] }>
  }
  instances: {
    list: () => Promise<Instance[]>
    get: (id: string) => Promise<Instance | null>
    create: (input: Record<string, unknown>) => Promise<Instance>
    update: (id: string, patch: Partial<Instance>) => Promise<Instance | null>
    remove: (id: string) => Promise<boolean>
    openFolder: (id: string, kind?: string) => Promise<boolean>
    duplicate: (id: string) => Promise<Instance | null>
    copyContent: (fromId: string, toId: string) => Promise<number>
    export: (id: string) => Promise<string | null>
    stats: (id: string) => Promise<InstanceStats>
    changeLoader: (id: string, patch: Record<string, unknown>) => Promise<Instance | null>
  }
  install: {
    start: (instanceId: string) => Promise<Instance | null>
    cancel: (instanceId: string) => Promise<boolean>
  }
  launch: {
    start: (instanceId: string) => Promise<{ ok: boolean }>
    stop: (instanceId: string) => Promise<boolean>
  }
  java: {
    list: () => Promise<JavaRuntime[]>
    download: (major: number) => Promise<JavaRuntime>
    onProgress: (cb: (payload: { major: number; percent: number; detail: string; error?: string }) => void) => () => void
  }
  luanti: {
    status: () => Promise<LuantiStatus>
    servers: () => Promise<LuantiServerList>
    install: () => Promise<LuantiStatus>
    choose: () => Promise<LuantiStatus>
    openFolder: () => Promise<boolean>
    launch: (opts: { address: string; port: number; name: string; password?: string }) => Promise<{ ok: boolean; pid?: number }>
    onProgress: (cb: (payload: LuantiInstallProgress) => void) => () => void
  }
  modrinth: {
    search: (params: Record<string, unknown>) => Promise<ModrinthSearchResult>
    project: (id: string) => Promise<ModrinthProject>
    versions: (id: string, opts: Record<string, unknown>) => Promise<ModrinthVersion[]>
    tags: () => Promise<{
      categories: { name: string; project_type: string; icon: string }[]
      game_versions: string[]
      loaders: { name: string; supported_project_types: string[] }[]
    }>
    featured: () => Promise<{
      modpacks: ModrinthSearchHit[]
      mods: ModrinthSearchHit[]
      resourcepacks: ModrinthSearchHit[]
      shaders: ModrinthSearchHit[]
    }>
  }
  curseforge: {
    status: () => Promise<CurseForgeStatus>
    search: (params: {
      kind: 'mod' | 'modpack' | 'resourcepack' | 'shader' | 'datapack' | 'world'
      query?: string
      gameVersion?: string
      loader?: string
      categoryId?: number
      sort?: 'featured' | 'popularity' | 'updated' | 'name' | 'downloads'
      index?: number
      pageSize?: number
    }) => Promise<CurseForgeSearchResult>
    mod: (id: number) => Promise<CurseForgeMod>
    description: (id: number) => Promise<string>
    files: (id: number, opts: { gameVersion?: string; loader?: string }) => Promise<CurseForgeFile[]>
    categories: (kind: string) => Promise<CurseForgeCategory[]>
    versions: () => Promise<string[]>
    install: (instanceId: string, modId: number, fileId: number) => Promise<InstalledContent>
    installPack: (modId: number, fileId: number) => Promise<Instance>
  }
  skins: {
    browse: (opts: { cursor?: string; size?: number; variant?: SkinModel }) => Promise<SkinPage>
    player: (name: string) => Promise<SkinEntry[]>
    favourites: () => Promise<SkinEntry[]>
    favourite: (skin: SkinEntry) => Promise<SkinEntry[]>
    import: () => Promise<SkinEntry | null>
    download: (skin: SkinEntry) => Promise<string>
    current: () => Promise<CurrentSkin | null>
    equip: (skin: SkinEntry) => Promise<{ ok: boolean; username: string; variant: SkinModel }>
  }
  accounts: {
    list: () => Promise<{ accounts: Account[]; activeId: string | null }>
    setActive: (id: string) => Promise<Account | null>
    remove: (id: string) => Promise<boolean>
    offline: (username: string) => Promise<Account>
    microsoftStart: () => Promise<DeviceCodePayload>
    microsoftComplete: (deviceCode: DeviceCodePayload) => Promise<Account>
    refresh: () => Promise<{ accounts: Account[]; activeId: string | null }>
    profile: (force?: boolean) => Promise<AccountProfile>
    signOut: () => Promise<boolean>
  }
  content: {
    list: (instanceId: string) => Promise<InstalledContent[]>
    enrich: (instanceId: string) => Promise<InstalledContent[]>
    install: (instanceId: string, projectId: string, versionId: string, world?: string) => Promise<InstalledContent>
    toggle: (instanceId: string, file: string, world?: string) => Promise<boolean>
    remove: (instanceId: string, file: string, world?: string) => Promise<boolean>
    update: (instanceId: string, file: string) => Promise<InstalledContent>
    checkUpdates: (instanceId: string) => Promise<{ file: string; latest: string; current: string }[]>
    openFolder: (instanceId: string, kind: string) => Promise<boolean>
    importFile: (instanceId: string, kind: string, world?: string) => Promise<InstalledContent[]>
  }
  worlds: {
    list: (instanceId: string) => Promise<WorldSummary[]>
    import: (instanceId: string) => Promise<WorldSummary | null>
    export: (instanceId: string, folder: string) => Promise<string | null>
    remove: (instanceId: string, folder: string) => Promise<boolean>
    open: (instanceId: string, folder: string) => Promise<boolean>
  }
  backups: {
    list: (instanceId: string) => Promise<BackupSummary[]>
    create: (instanceId: string, options: Record<string, unknown>) => Promise<BackupSummary>
    restore: (instanceId: string, backupId: string) => Promise<boolean>
    remove: (instanceId: string, backupId: string) => Promise<boolean>
    open: (instanceId: string) => Promise<boolean>
  }
  screenshots: {
    list: (instanceId: string) => Promise<ScreenshotSummary[]>
    remove: (instanceId: string, name: string) => Promise<boolean>
    open: (instanceId: string) => Promise<boolean>
  }
  configs: {
    list: (instanceId: string) => Promise<ConfigSummary[]>
    read: (instanceId: string, relative: string) => Promise<string>
    write: (instanceId: string, relative: string, content: string) => Promise<boolean>
    open: (instanceId: string) => Promise<boolean>
  }
  logs: {
    list: (instanceId: string) => Promise<LogSummary[]>
    read: (instanceId: string, name: string) => Promise<LogContent>
    open: (instanceId: string) => Promise<boolean>
  }
  resourcepacks: {
    list: (instanceId: string) => Promise<string[]>
    order: (instanceId: string, order: string[]) => Promise<boolean>
  }
  modpack: {
    install: (projectId: string, versionId: string, name: string, iconUrl?: string) => Promise<Instance>
  }
  downloads: {
    list: () => Promise<DownloadItem[]>
    cancel: (id: string) => Promise<boolean>
    clear: () => Promise<DownloadItem[]>
    on: (cb: (items: DownloadItem[]) => void) => () => void
  }
  updates: {
    get: () => Promise<UpdateState>
    check: () => Promise<UpdateState>
    download: () => Promise<UpdateState>
    install: () => Promise<boolean>
    onStatus: (cb: (state: UpdateState) => void) => () => void
  }
  shell: {
    openExternal: (url: string) => Promise<boolean>
  }
  on: {
    installProgress: (cb: (payload: { instanceId: string; stage: string; detail?: string; current: number; total: number }) => void) => () => void
    launchLog: (cb: (payload: { instanceId: string; line: string }) => void) => () => void
    launchExit: (cb: (payload: { instanceId: string; code: number | null; sessionMs: number }) => void) => () => void
  }
}

declare global {
  interface Window {
    nebula: NebulaApi
  }
}
