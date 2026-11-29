import { contextBridge, ipcRenderer } from 'electron'

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)

const subscribe = (channel: string, cb: (payload: any) => void) => {
  const listener = (_event: unknown, payload: any) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  info: () => invoke('app:info'),
  settings: {
    get: () => invoke('settings:get'),
    set: (patch: Record<string, unknown>) => invoke('settings:set', patch),
  },
  versions: {
    list: (force?: boolean) => invoke('versions:list', force),
    loaders: (loader: string, mcVersion: string) => invoke('versions:loaders', loader, mcVersion),
    resolveVersion: (mcVersion: string, loader: string, loaderVersion?: string) =>
      invoke('versions:resolve', mcVersion, loader, loaderVersion),
    details: (id: string) => invoke('versions:details', id),
    uninstall: (id: string) => invoke('versions:uninstall', id),
  },
  instances: {
    list: () => invoke('instances:list'),
    get: (id: string) => invoke('instances:get', id),
    create: (input: Record<string, unknown>) => invoke('instances:create', input),
    update: (id: string, patch: Record<string, unknown>) => invoke('instances:update', id, patch),
    remove: (id: string) => invoke('instances:remove', id),
    openFolder: (id: string, kind?: string) => invoke('instances:openFolder', id, kind),
    duplicate: (id: string) => invoke('instance:duplicate', id),
    copyContent: (fromId: string, toId: string) => invoke('instances:copyContent', fromId, toId),
    export: (id: string) => invoke('instance:export', id),
    stats: (id: string) => invoke('instance:stats', id),
    changeLoader: (id: string, patch: Record<string, unknown>) => invoke('instance:changeLoader', id, patch),
  },
  install: {
    start: (instanceId: string) => invoke('install:start', instanceId),
    cancel: (instanceId: string) => invoke('install:cancel', instanceId),
  },
  launch: {
    start: (instanceId: string) => invoke('launch:start', instanceId),
    stop: (instanceId: string) => invoke('launch:stop', instanceId),
  },
  java: {
    list: () => invoke('java:list'),
    download: (major: number) => invoke('java:download', major),
    onProgress: (cb: (payload: any) => void) => subscribe('java:progress', cb),
  },
  luanti: {
    status: () => invoke('luanti:status'),
    servers: () => invoke('luanti:servers'),
    install: () => invoke('luanti:install'),
    choose: () => invoke('luanti:choose'),
    openFolder: () => invoke('luanti:openFolder'),
    launch: (opts: Record<string, unknown>) => invoke('luanti:launch', opts),
    onProgress: (cb: (payload: any) => void) => subscribe('luanti:progress', cb),
  },
  modrinth: {
    search: (params: Record<string, unknown>) => invoke('modrinth:search', params),
    project: (id: string) => invoke('modrinth:project', id),
    versions: (id: string, opts: Record<string, unknown>) => invoke('modrinth:versions', id, opts),
    tags: () => invoke('modrinth:tags'),
    featured: () => invoke('modrinth:featured'),
  },
  curseforge: {
    status: () => invoke('curseforge:status'),
    search: (params: Record<string, unknown>) => invoke('curseforge:search', params),
    mod: (id: number) => invoke('curseforge:mod', id),
    description: (id: number) => invoke('curseforge:description', id),
    files: (id: number, opts: Record<string, unknown>) => invoke('curseforge:files', id, opts),
    categories: (kind: string) => invoke('curseforge:categories', kind),
    versions: () => invoke('curseforge:versions'),
    install: (instanceId: string, modId: number, fileId: number) =>
      invoke('curseforge:install', instanceId, modId, fileId),
    installPack: (modId: number, fileId: number) => invoke('curseforge:installPack', modId, fileId),
  },
  skins: {
    browse: (opts: Record<string, unknown>) => invoke('skins:browse', opts),
    player: (name: string) => invoke('skins:player', name),
    favourites: () => invoke('skins:favourites'),
    favourite: (skin: unknown) => invoke('skins:favourite', skin),
    import: () => invoke('skins:import'),
    download: (skin: unknown) => invoke('skins:download', skin),
    current: () => invoke('skins:current'),
    equip: (skin: unknown) => invoke('skins:equip', skin),
  },
  accounts: {
    list: () => invoke('accounts:list'),
    setActive: (id: string) => invoke('accounts:setActive', id),
    remove: (id: string) => invoke('accounts:remove', id),
    offline: (username: string) => invoke('accounts:offline', username),
    microsoftStart: () => invoke('accounts:microsoftStart'),
    microsoftComplete: (deviceCode: unknown) => invoke('accounts:microsoftComplete', deviceCode),
    refresh: () => invoke('accounts:refresh'),
    profile: (force?: boolean) => invoke('accounts:profile', force),
    signOut: () => invoke('accounts:signOut'),
  },
  content: {
    list: (instanceId: string) => invoke('content:list', instanceId),
    enrich: (instanceId: string) => invoke('content:enrich', instanceId),
    install: (instanceId: string, projectId: string, versionId: string, world?: string) =>
      invoke('content:install', instanceId, projectId, versionId, world),
    toggle: (instanceId: string, file: string, world?: string) => invoke('content:toggle', instanceId, file, world),
    remove: (instanceId: string, file: string, world?: string) => invoke('content:remove', instanceId, file, world),
    update: (instanceId: string, file: string) => invoke('content:update', instanceId, file),
    checkUpdates: (instanceId: string) => invoke('content:checkUpdates', instanceId),
    openFolder: (instanceId: string, kind: string) => invoke('content:openFolder', instanceId, kind),
    importFile: (instanceId: string, kind: string, world?: string) => invoke('content:import', instanceId, kind, world),
  },
  worlds: {
    list: (instanceId: string) => invoke('worlds:list', instanceId),
    import: (instanceId: string) => invoke('worlds:import', instanceId),
    export: (instanceId: string, folder: string) => invoke('worlds:export', instanceId, folder),
    remove: (instanceId: string, folder: string) => invoke('worlds:delete', instanceId, folder),
    open: (instanceId: string, folder: string) => invoke('worlds:open', instanceId, folder),
  },
  backups: {
    list: (instanceId: string) => invoke('backups:list', instanceId),
    create: (instanceId: string, options: Record<string, unknown>) => invoke('backups:create', instanceId, options),
    restore: (instanceId: string, backupId: string) => invoke('backups:restore', instanceId, backupId),
    remove: (instanceId: string, backupId: string) => invoke('backups:delete', instanceId, backupId),
    open: (instanceId: string) => invoke('backups:open', instanceId),
  },
  screenshots: {
    list: (instanceId: string) => invoke('screenshots:list', instanceId),
    remove: (instanceId: string, name: string) => invoke('screenshots:delete', instanceId, name),
    open: (instanceId: string) => invoke('screenshots:open', instanceId),
  },
  configs: {
    list: (instanceId: string) => invoke('configs:list', instanceId),
    read: (instanceId: string, relative: string) => invoke('configs:read', instanceId, relative),
    write: (instanceId: string, relative: string, content: string) => invoke('configs:write', instanceId, relative, content),
    open: (instanceId: string) => invoke('configs:open', instanceId),
  },
  logs: {
    list: (instanceId: string) => invoke('logs:list', instanceId),
    read: (instanceId: string, name: string) => invoke('logs:read', instanceId, name),
    open: (instanceId: string) => invoke('logs:open', instanceId),
  },
  resourcepacks: {
    list: (instanceId: string) => invoke('resourcepacks:list', instanceId),
    order: (instanceId: string, order: string[]) => invoke('resourcepacks:order', instanceId, order),
  },
  modpack: {
    install: (projectId: string, versionId: string, name: string, iconUrl?: string) =>
      invoke('modpack:install', projectId, versionId, name, iconUrl),
  },
  downloads: {
    list: () => invoke('downloads:list'),
    cancel: (id: string) => invoke('downloads:cancel', id),
    clear: () => invoke('downloads:clear'),
    on: (cb: (items: any) => void) => subscribe('downloads:changed', cb),
  },
  updates: {
    get: () => invoke('updates:get'),
    check: () => invoke('updates:check'),
    download: () => invoke('updates:download'),
    install: () => invoke('updates:install'),
    onStatus: (cb: (payload: any) => void) => subscribe('updates:status', cb),
  },
  shell: {
    openExternal: (url: string) => invoke('shell:openExternal', url),
  },
  on: {
    installProgress: (cb: (payload: any) => void) => subscribe('install:progress', cb),
    launchLog: (cb: (payload: any) => void) => subscribe('launch:log', cb),
    launchExit: (cb: (payload: any) => void) => subscribe('launch:exit', cb),
  },
}

contextBridge.exposeInMainWorld('nebula', api)

export type NebulaApi = typeof api
