export type LoaderType = 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge'

export type MinecraftVersion = {
  id: string
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha'
  url: string
  releaseTime: string
  time: string
}

export type Instance = {
  id: string
  name: string
  mcVersion: string
  loader: LoaderType
  loaderVersion?: string
  versionId?: string
  createdAt: number
  lastPlayed?: number
  playTimeMs: number
  iconUrl?: string
  memoryMb: number
  jvmArgs: string
  javaPath?: string
  installed: boolean
  description?: string
  icon?: string
  artSeed?: number
  modpack?: {
    projectId: string
    versionId: string
    title: string
    iconUrl?: string
    provider?: 'modrinth' | 'curseforge'
  }
}

export type ContentKind = 'mod' | 'resourcepack' | 'shader' | 'datapack' | 'world'

export type InstalledContent = {
  file: string
  projectId: string
  versionId: string
  title: string
  versionName: string
  iconUrl?: string
  author?: string
  kind: ContentKind
  enabled: boolean
  size?: number
  installedAt: number
  provider?: 'modrinth' | 'curseforge' | 'manual'
  fileId?: string
  sourceUrl?: string
  /** World folder for data packs. */
  world?: string
  /** Minecraft versions this exact file supports, when known. */
  gameVersions?: string[]
  /** Version expression for files that declare a range instead of a list. */
  gameVersionRange?: string
  /** Mod loaders this exact file supports (mods only). */
  loaders?: string[]
}

export type SkinModel = 'classic' | 'slim'

export type Account = {
  id: string
  username: string
  uuid: string
  type: 'microsoft' | 'offline'
  addedAt: number
  lastUsed?: number
  skinUrl?: string
  skinModel?: SkinModel
  /** Microsoft account email, when it could be read from the identity token. */
  email?: string
  /** Whether Microsoft has verified the email on this account. */
  emailVerified?: boolean
}

/** Live Minecraft profile for the selected account, used by the account menu. */
export type AccountProfile = {
  id: string
  username: string
  uuid: string
  type: 'microsoft' | 'offline'
  email?: string
  emailVerified: boolean
  ownsMinecraft: boolean
  skinUrl?: string
  /** The skin PNG as a data URL so the renderer can draw it without CORS. */
  skinDataUrl?: string
  skinModel?: SkinModel
  capeUrl?: string
  verified: boolean
  refreshedAt: number
  error?: string
}

export type Settings = {
  username: string
  memoryMb: number
  jvmArgs: string
  javaPath: string
  keepLauncherOpen: boolean
  downloadConcurrency: number
  showSnapshots: boolean
  gameWidth: number
  gameHeight: number
  fullscreen: boolean
  accent: 'violet' | 'magenta' | 'cyan'
  theme: 'nebula' | 'midnight' | 'aurora'
  reduceMotion: boolean
  curseforgeApiKey: string
  luantiPath: string
  luantiPlayerName: string
}

export type Progress = {
  stage: string
  detail?: string
  current: number
  total: number
}

export type JavaRuntime = {
  path: string
  major: number
  version: string
  source: 'system' | 'managed' | 'custom'
}

export type ModrinthSearchHit = {
  project_id: string
  slug: string
  title: string
  description: string
  icon_url: string | null
  downloads: number
  follows: number
  categories: string[]
  client_side: string
  server_side: string
  project_type: string
  author: string
  versions: string[]
  gallery?: string[]
  color?: number | null
}

export type ModrinthSearchResult = {
  hits: ModrinthSearchHit[]
  total_hits: number
  offset: number
  limit: number
}

export type ModrinthVersion = {
  id: string
  project_id: string
  name: string
  version_number: string
  version_type: 'release' | 'beta' | 'alpha'
  game_versions: string[]
  loaders: string[]
  date_published: string
  downloads: number
  files: {
    url: string
    filename: string
    size: number
    primary: boolean
    hashes: Record<string, string>
  }[]
  dependencies: { project_id?: string; version_id?: string; dependency_type: string }[]
}

export type ModrinthProject = {
  id: string
  slug: string
  title: string
  description: string
  body: string
  icon_url: string | null
  downloads: number
  followers: number
  categories: string[]
  client_side: string
  server_side: string
  project_type: string
  gallery: { url: string; title?: string; featured?: boolean }[]
  source_url?: string
  issues_url?: string
  wiki_url?: string
  discord_url?: string
  published: string
  updated: string
  license?: { id: string; name: string }
  color?: number | null
}

export type LoaderOption = {
  version: string
  stable: boolean
}

export type LauncherInfo = {
  appVersion: string
  platform: string
  userData: string
  totalInstances: number
  javaRuntimes: JavaRuntime[]
  hasJava: boolean
  activeAccount?: Account | null
}

/* ---------------------------------------------------------------- updates */

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'not-available'
  | 'error'
  | 'disabled'
  | 'unsupported'

export type UpdateState = {
  status: UpdateStatus
  currentVersion: string
  availableVersion?: string
  releaseName?: string
  releaseNotes?: string
  releaseDate?: string
  percent?: number
  transferred?: number
  total?: number
  error?: string
  checkedAt?: number
}

/* ------------------------------------------------------------------ skins */

export type SkinEntry = {
  id: string
  name: string
  model: SkinModel
  /** PNG URL (https, data: or file:). */
  textureUrl: string
  provider: 'mineskin' | 'player' | 'local' | 'favourite'
  uploader?: string
  createdAt?: number
  favourite?: boolean
  sourceUrl?: string
}

export type SkinPage = {
  items: SkinEntry[]
  nextCursor?: string
  provider: 'mineskin' | 'local'
}

export type CurrentSkin = {
  url: string
  model: SkinModel
  username: string
}

/* -------------------------------------------------------------- curseforge */

export type CurseForgeStatus = {
  configured: boolean
  source?: 'settings' | 'environment' | 'proxy'
  message?: string
}

export type CurseForgeFile = {
  id: number
  modId: number
  displayName: string
  fileName: string
  fileLength: number
  releaseType: 'release' | 'beta' | 'alpha'
  gameVersions: string[]
  fileDate: string
  downloadUrl?: string | null
}

export type CurseForgeMod = {
  id: number
  name: string
  slug: string
  summary: string
  downloadCount: number
  dateModified: string
  dateCreated: string
  logo?: string
  screenshots: string[]
  categories: string[]
  authors: { name: string; url?: string }[]
  latestFiles: CurseForgeFile[]
  allowModDistribution?: boolean
  classId?: number
  links?: { websiteUrl?: string; sourceUrl?: string; wikiUrl?: string }
}

export type CurseForgeCategory = {
  id: number
  name: string
  slug: string
  iconUrl?: string
}

export type CurseForgeSearchResult = {
  items: CurseForgeMod[]
  total: number
  index: number
  pageSize: number
}

/* ----------------------------------------------------------------- luanti */

export type LuantiServer = {
  id: string
  name: string
  address: string
  port: number
  gameid: string
  version: string
  clients: number
  clientsMax: number
  description: string
  password: boolean
  creative: boolean
  damage: boolean
  pvp: boolean
  ping: number
  uptime: number
  url?: string
  continent?: string
  mapgen?: string
}

export type LuantiServerList = {
  servers: LuantiServer[]
  onlineServers: number
  onlinePlayers: number
  maxServers: number
  maxPlayers: number
  fetchedAt: number
}

export type LuantiStatus = {
  installed: boolean
  path?: string
  version?: string
  source: 'managed' | 'custom' | 'system' | 'missing'
}

export type LuantiInstallProgress = {
  percent: number
  detail: string
}

/* --------------------------------------------------------------- downloads */

export type DownloadKind = 'install' | 'content' | 'modpack' | 'java' | 'skin' | 'update'

export type DownloadItem = {
  id: string
  kind: DownloadKind
  title: string
  detail?: string
  instanceId?: string
  imageUrl?: string
  stage: string
  current: number
  total: number
  progress: number
  status: 'active' | 'done' | 'failed' | 'cancelled'
  startedAt: number
  endedAt?: number
  error?: string
}

/* --------------------------------------------------------- version details */

export type VersionDetails = {
  id: string
  type: string
  releaseTime: string
  javaVersion?: { component: string; majorVersion: number }
  mainClass?: string
  assetIndex?: { id: string; totalSize?: number }
  libraries: number
  clientSize?: number
  serverSize?: number
  totalSize?: number
  minimumLauncherVersion?: number
  complianceLevel?: number
  /** Real facts read from the version metadata. */
  summary: string
  facts: { label: string; value: string }[]
}

/* ---------------------------------------------------------------- worlds */

export type WorldSummary = {
  folder: string
  name: string
  gamemode?: string
  difficulty?: string
  hardcore?: boolean
  lastPlayed?: number
  sizeBytes: number
  version?: string
  datapacks: string[]
  iconUrl?: string
}

/* --------------------------------------------------------------- backups */

export type BackupSummary = {
  id: string
  name: string
  createdAt: number
  sizeBytes: number
  kind: 'manual' | 'automatic' | 'world'
  includes: string[]
}

/* ----------------------------------------------------------- screenshots */

export type ScreenshotSummary = {
  name: string
  path: string
  url: string
  sizeBytes: number
  modified: number
}

/* ------------------------------------------------------------------ logs */

export type LogSummary = {
  name: string
  path: string
  kind: 'log' | 'crash'
  sizeBytes: number
  modified: number
}

export type LogContent = {
  name: string
  text: string
  truncated: boolean
}

/* -------------------------------------------------------------- configs */

export type ConfigSummary = {
  name: string
  relative: string
  sizeBytes: number
  modified: number
  editable: boolean
}

/* ---------------------------------------------------------------- stats */

export type InstanceStats = {
  mods: number
  resourcePacks: number
  shaders: number
  datapacks: number
  worlds: number
  screenshots: number
  backups: number
  diskBytes: number
  lastPlayed?: number
  playTimeMs: number
}

export type InstanceFolder =
  | 'root'
  | 'mods'
  | 'resourcepacks'
  | 'shaderpacks'
  | 'saves'
  | 'screenshots'
  | 'logs'
  | 'config'
  | 'backups'
