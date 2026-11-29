/**
 * Browser preview bridge.
 *
 * The real launcher runs inside Electron and talks to the Node backend
 * (Mojang downloads, Modrinth installs, Java launch). When the renderer is
 * opened in a normal browser, `window.nebula` does not exist, so this module
 * installs a demo implementation backed by the public Mojang, Modrinth and
 * CurseForge catalog APIs plus in-memory state. It exists purely so the
 * interface can be previewed.
 */
import type {
  Account,
  BackupSummary,
  ConfigSummary,
  CurseForgeCategory,
  CurseForgeFile,
  CurseForgeMod,
  CurseForgeSearchResult,
  DownloadItem,
  InstalledContent,
  Instance,
  JavaRuntime,
  LogSummary,
  LuantiInstallProgress,
  LuantiServer,
  LuantiServerList,
  LuantiStatus,
  MinecraftVersion,
  ScreenshotSummary,
  Settings,
  UpdateState,
  WorldSummary,
} from './types'

const listeners = {
  progress: new Set<(p: any) => void>(),
  log: new Set<(p: any) => void>(),
  exit: new Set<(p: any) => void>(),
  downloads: new Set<(p: any) => void>(),
  updates: new Set<(p: any) => void>(),
}

const emit = {
  progress: (p: any) => listeners.progress.forEach((fn) => fn(p)),
  log: (p: any) => listeners.log.forEach((fn) => fn(p)),
  exit: (p: any) => listeners.exit.forEach((fn) => fn(p)),
}

const SAMPLE_RELEASES = [
  '1.21.4',
  '1.21.3',
  '1.21.2',
  '1.21.1',
  '1.21',
  '1.20.6',
  '1.20.5',
  '1.20.4',
  '1.20.3',
  '1.20.2',
  '1.20.1',
  '1.20',
  '1.19.4',
  '1.19.3',
  '1.19.2',
  '1.19.1',
  '1.19',
  '1.18.2',
  '1.18.1',
  '1.18',
  '1.17.1',
  '1.17',
  '1.16.5',
  '1.16.4',
  '1.15.2',
  '1.14.4',
  '1.13.2',
  '1.12.2',
  '1.11.2',
  '1.10.2',
  '1.9.4',
  '1.8.9',
  '1.7.10',
  '1.6.4',
]

const SAMPLE_SNAPSHOTS = ['25w02a', '25w01a', '24w51a', '24w50a', '24w49a', '24w46a']

function sampleVersions(): MinecraftVersion[] {
  const base = Date.UTC(2024, 11, 3)
  return [
    ...SAMPLE_RELEASES.map((id, i) => ({
      id,
      type: 'release' as const,
      url: '',
      releaseTime: new Date(base - i * 47 * 86400000).toISOString(),
      time: new Date(base - i * 47 * 86400000).toISOString(),
    })),
    ...SAMPLE_SNAPSHOTS.map((id, i) => ({
      id,
      type: 'snapshot' as const,
      url: '',
      releaseTime: new Date(base - i * 7 * 86400000).toISOString(),
      time: new Date(base - i * 7 * 86400000).toISOString(),
    })),
  ]
}

const now = Date.now()
const demoInstances: Instance[] = [
  {
    id: 'demo-vanilla',
    name: 'Vanilla 1.21.4',
    mcVersion: '1.21.4',
    loader: 'vanilla',
    versionId: '1.21.4',
    createdAt: now - 86400000 * 12,
    lastPlayed: now - 3600000 * 3,
    playTimeMs: 1000 * 60 * 60 * 9 + 1000 * 60 * 24,
    installed: true,
    memoryMb: 4096,
    jvmArgs: '',
  },
  {
    id: 'demo-fabric',
    name: 'Sodium Performance',
    mcVersion: '1.21.1',
    loader: 'fabric',
    loaderVersion: '0.16.9',
    versionId: 'fabric-loader-0.16.9-1.21.1',
    createdAt: now - 86400000 * 9,
    lastPlayed: now - 86400000,
    playTimeMs: 1000 * 60 * 60 * 26,
    installed: true,
    memoryMb: 6144,
    jvmArgs: '-XX:+UseG1GC',
  },
  {
    id: 'demo-atm10',
    name: 'All The Mods 10',
    mcVersion: '1.21.1',
    loader: 'neoforge',
    loaderVersion: '21.1.80',
    versionId: 'neoforge-21.1.80',
    createdAt: now - 86400000 * 6,
    lastPlayed: now - 86400000 * 2,
    playTimeMs: 1000 * 60 * 60 * 41,
    installed: true,
    memoryMb: 8192,
    jvmArgs: '',
    modpack: { projectId: 'demo', versionId: 'demo', title: 'All The Mods 10' },
  },
  {
    id: 'demo-skyblock',
    name: 'Skyblock Adventure',
    mcVersion: '1.20.1',
    loader: 'forge',
    loaderVersion: '47.3.0',
    versionId: '1.20.1-forge-47.3.0',
    createdAt: now - 86400000 * 4,
    lastPlayed: now - 86400000 * 3,
    playTimeMs: 1000 * 60 * 60 * 12,
    installed: false,
    memoryMb: 4096,
    jvmArgs: '',
  },
]

const demoDownloaded = new Set(demoInstances.filter((instance) => instance.installed).map((instance) => instance.mcVersion))
// A leftover download with no instance, so the preview also covers orphan cleanup.
demoDownloaded.add('1.19.4')

const demoContent: Record<string, InstalledContent[]> = {
  'demo-fabric': [
    { file: 'sodium-fabric-0.6.13.jar', projectId: 'AANobbMI', versionId: 'v1', title: 'Sodium', versionName: '0.6.13', iconUrl: 'https://cdn.modrinth.com/data/AANobbMI/295862f4724dc3f78df3447ad6072b2dcd3ef0c9_96.webp', kind: 'mod', enabled: true, installedAt: now },
    { file: 'iris-fabric-1.8.8.jar', projectId: 'YL57xq9U', versionId: 'v1', title: 'Iris Shaders', versionName: '1.8.8', iconUrl: 'https://cdn.modrinth.com/data/YL57xq9U/18d0e7f076d3d6ed5bedd472b853909aac5da202_96.webp', kind: 'mod', enabled: true, installedAt: now },
    { file: 'lithium-fabric-0.14.3.jar', projectId: 'gvQqBUqZ', versionId: 'v1', title: 'Lithium', versionName: '0.14.3', iconUrl: 'https://cdn.modrinth.com/data/gvQqBUqZ/bcc8686c13af0143adf4285d741256af824f70b7_96.webp', kind: 'mod', enabled: true, installedAt: now },
    { file: 'indium-1.0.36.jar', projectId: 'Orvt0mRa', versionId: 'v1', title: 'Indium', versionName: '1.0.36', iconUrl: 'https://cdn.modrinth.com/data/Orvt0mRa/13f4ab01fac350702ba20871c9f964064073a5e2_96.webp', kind: 'mod', enabled: false, installedAt: now },
    { file: 'BareBones.zip', projectId: 'rox3U8B6', versionId: 'v1', title: 'Bare Bones', versionName: '1.21', iconUrl: 'https://cdn.modrinth.com/data/rox3U8B6/b502bd8b2a6048f635230da8e8a66eeb4383874b_96.webp', kind: 'resourcepack', enabled: true, installedAt: now },
    { file: 'ComplementaryReimagined.zip', projectId: 'HVnmMxH1', versionId: 'v1', title: 'Complementary Shaders - Reimagined', versionName: 'r5.3', iconUrl: 'https://cdn.modrinth.com/data/HVnmMxH1/79cb7c8123bbc54945305b2ebad6b8881efdf5f8_96.webp', kind: 'shader', enabled: true, installedAt: now },
  ],
  'demo-atm10': [
    { file: 'jei-1.21.1.jar', projectId: 'u6dRKJwZ', versionId: 'v1', title: 'Just Enough Items (JEI)', versionName: '19.21.0', iconUrl: 'https://cdn.modrinth.com/data/u6dRKJwZ/4a3f18ac0d096c9f8e9176984c44be4e58f94c89_96.webp', kind: 'mod', enabled: true, installedAt: now },
    { file: 'create-1.21.1.jar', projectId: 'LNytGWDc', versionId: 'v1', title: 'Create', versionName: '6.0.4', iconUrl: 'https://cdn.modrinth.com/data/LNytGWDc/61d716699bcf1ec42ed4926a9e1c7311be6087e2_96.webp', kind: 'mod', enabled: true, installedAt: now },
    { file: 'appleskin-1.21.1.jar', projectId: 'EsAfCjCV', versionId: 'v1', title: 'AppleSkin', versionName: '3.0.6', iconUrl: 'https://cdn.modrinth.com/data/EsAfCjCV/icon.png', kind: 'mod', enabled: true, installedAt: now },
    { file: 'xaeros-minimap.jar', projectId: '1bokaNcj', versionId: 'v1', title: "Xaero's Minimap", versionName: '24.6.1', iconUrl: 'https://cdn.modrinth.com/data/1bokaNcj/354080f65407e49f486fcf9c4580e82c45ae63b8_96.webp', kind: 'mod', enabled: true, installedAt: now },
    { file: 'journeymap.jar', projectId: 'lfHFW1mp', versionId: 'v1', title: 'JourneyMap', versionName: '6.0.0', iconUrl: 'https://cdn.modrinth.com/data/lfHFW1mp/a1c571a21a88f6fa59eab67829f216f65ab393ee_96.webp', kind: 'mod', enabled: false, installedAt: now },
  ],
  'demo-vanilla': [],
  'demo-skyblock': [],
}

let demoWorlds: WorldSummary[] = [
  {
    folder: 'New World',
    name: 'New World',
    gamemode: 'Survival',
    difficulty: 'Normal',
    lastPlayed: now - 1000 * 60 * 60 * 20,
    sizeBytes: 148_000_000,
    version: '1.21.4',
    datapacks: [],
  },
  {
    folder: 'Skyblock',
    name: 'Skyblock Island',
    gamemode: 'Survival',
    difficulty: 'Hard',
    hardcore: true,
    lastPlayed: now - 1000 * 60 * 60 * 24 * 6,
    sizeBytes: 62_000_000,
    version: '1.20.1',
    datapacks: ['vanilla-tweaks.zip'],
  },
]

let demoBackups: BackupSummary[] = [
  {
    id: 'backup-demo-1',
    name: 'Before Sodium update',
    createdAt: now - 1000 * 60 * 60 * 30,
    sizeBytes: 182_000_000,
    kind: 'manual',
    includes: ['Worlds', 'Configs', 'Mods'],
  },
  {
    id: 'backup-demo-2',
    name: 'World · New World',
    createdAt: now - 1000 * 60 * 60 * 24 * 3,
    sizeBytes: 141_000_000,
    kind: 'world',
    includes: ['New World'],
  },
]

let demoShots: ScreenshotSummary[] = [
  {
    name: '2026-11-24_18.42.11.png',
    path: 'screenshots/2026-11-24_18.42.11.png',
    url: 'https://picsum.photos/seed/nebula-launcher/640/360',
    sizeBytes: 1_240_000,
    modified: now - 1000 * 60 * 60 * 8,
  },
  {
    name: '2026-11-20_21.05.44.png',
    path: 'screenshots/2026-11-20_21.05.44.png',
    url: 'https://picsum.photos/seed/nebula-sunset/640/360',
    sizeBytes: 980_000,
    modified: now - 1000 * 60 * 60 * 24 * 5,
  },
]

let demoConfigFiles: Record<string, string> = {
  'options.txt': 'version:3955\nrenderDistance:12\ngraphicsMode:1\nguiScale:3\nlanguage:en_us\nfullscreen:false\nmaxFps:120\n',
  'config/sodium-options.json': '{\n  "quality": {\n    "graphics_quality": "HIGH",\n    "weather_quality": "FANCY",\n    "enable_vignette": true\n  },\n  "performance": {\n    "use_compact_vertex_format": true,\n    "chunk_builder_threads": 4\n  }\n}\n',
}

let demoLogs: LogSummary[] = [
  { name: 'latest.log', path: 'logs/latest.log', kind: 'log', sizeBytes: 184_000, modified: now - 1000 * 60 * 30 },
  { name: 'crash-2026-11-22.txt', path: 'crash-reports/crash-2026-11-22.txt', kind: 'crash', sizeBytes: 42_000, modified: now - 1000 * 60 * 60 * 24 * 2 },
]

const demoLogBodies: Record<string, string> = {
  'latest.log':
    '[18:42:10] [main/INFO]: Loading Minecraft 1.21.4 with Fabric Loader 0.16.9\n[18:42:10] [main/INFO]: Loading 34 mods:\n[18:42:10] [main/INFO]: - sodium 0.6.13\n[18:42:11] [main/INFO]: - iris 1.8.8\n[18:42:14] [Render thread/INFO]: OpenGL 4.6.0 NVIDIA 566.14\n[18:42:15] [Render thread/INFO]: Backend library: LWJGL 3.3.3+5\n[18:42:18] [Render thread/INFO]: Sound engine started\n[18:43:02] [Render thread/INFO]: Loaded 1421 advancements\n',
  'crash-2026-11-22.txt':
    '---- Minecraft Crash Report ----\nTime: 2026-11-22 21:14:03\nDescription: Rendering overlay\n\njava.lang.OutOfMemoryError: Java heap space\n\tat net.minecraft.client.renderer.chunk.RenderChunk.rebuild(RenderChunk.java:211)\n\n-- JVM --\nJava 21.0.5, 4096 MB allocated. Raise the instance memory in Instance Settings.\n',
}

let demoJavaRuntimes: JavaRuntime[] = []
const demoJavaListeners = new Set<(payload: any) => void>()
const demoLuantiListeners = new Set<(payload: LuantiInstallProgress) => void>()

const demoLuantiServers: LuantiServer[] = [
  {
    id: 'play.minetest.land:30000',
    name: 'Minetest Land',
    address: 'play.minetest.land',
    port: 30000,
    gameid: 'mineclone2',
    version: '5.8.0',
    clients: 42,
    clientsMax: 100,
    description: 'A long-running survival and building world with friendly players.',
    password: false,
    creative: false,
    damage: true,
    pvp: true,
    ping: 0.042,
    uptime: 86400,
    continent: 'EU',
    url: 'https://minetest.land',
    mapgen: 'v7',
  },
  {
    id: 'server.minetest.one:30000',
    name: 'Minetest One',
    address: 'server.minetest.one',
    port: 30000,
    gameid: 'minetest_game',
    version: '5.8.0',
    clients: 18,
    clientsMax: 50,
    description: 'Classic Minetest Game survival, creative plots and community events.',
    password: true,
    creative: true,
    damage: true,
    pvp: false,
    ping: 0.088,
    uptime: 36000,
    continent: 'NA',
    mapgen: 'v7',
  },
  {
    id: 'voxelibre.example:30000',
    name: 'VoxeLibre Adventure',
    address: 'voxelibre.example',
    port: 30000,
    gameid: 'voxelibre',
    version: '5.8.0',
    clients: 7,
    clientsMax: 30,
    description: 'Explore, mine and build in a Minecraft-inspired libre game. No account needed.',
    password: false,
    creative: false,
    damage: true,
    pvp: true,
    ping: 0.11,
    uptime: 12000,
    continent: 'EU',
    mapgen: 'v7',
  },
]

function mapDemoServer(raw: any): LuantiServer | null {
  const address = String(raw?.address ?? '').trim()
  const port = Number(raw?.port)
  if (!address || !Number.isInteger(port) || port <= 0) return null
  return {
    id: `${address}:${port}`,
    name: String(raw.name || 'Unnamed server'),
    address,
    port,
    gameid: String(raw.gameid || 'unknown'),
    version: String(raw.version || ''),
    clients: Number(raw.clients) || 0,
    clientsMax: Number(raw.clients_max) || 0,
    description: String(raw.description || ''),
    password: Boolean(raw.password),
    creative: Boolean(raw.creative),
    damage: Boolean(raw.damage),
    pvp: Boolean(raw.pvp),
    ping: Number(raw.ping) || 0,
    uptime: Number(raw.uptime) || 0,
    url: typeof raw.url === 'string' && /^https?:\/\//i.test(raw.url) ? raw.url : undefined,
    continent: typeof raw.geo_continent === 'string' ? raw.geo_continent : undefined,
    mapgen: typeof raw.mapgen === 'string' ? raw.mapgen : undefined,
  }
}

let demoUpdateState: UpdateState = { status: 'idle', currentVersion: '1.4.0-demo' }
const emitDemoUpdate = (patch: Partial<UpdateState>) => {
  demoUpdateState = { ...demoUpdateState, ...patch }
  listeners.updates.forEach((fn) => fn(demoUpdateState))
}

let demoSettings: Settings = {
  username: 'Tommy',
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

let demoFavourites: any[] = []

let demoAccounts: (Account & { active?: boolean })[] = [
  {
    id: 'demo-offline',
    username: 'Tommy',
    uuid: '00000000-0000-0000-0000-000000000001',
    type: 'offline',
    addedAt: now - 86400000 * 20,
    active: true,
  },
  {
    id: 'demo-microsoft',
    username: 'Notch',
    uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5',
    type: 'microsoft',
    addedAt: now - 86400000 * 34,
    lastUsed: now - 86400000 * 4,
    email: 'notch@example.com',
    emailVerified: true,
    skinUrl: 'https://crafatar.com/skins/069a79f444e94726a5befca90e38aaf5',
    skinModel: 'classic',
    active: false,
  },
]

// Preview the first-launch account chooser with ?fresh=1.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('fresh')) {
  demoAccounts = []
}

let demoDownloads: DownloadItem[] = [
  {
    id: 'demo-dl-1',
    kind: 'install',
    title: 'Installing Vanilla 1.21.4',
    detail: '1.21.4',
    stage: 'Downloading assets',
    current: 412,
    total: 640,
    progress: 0.64,
    status: 'active',
    startedAt: Date.now() - 42000,
  },
  {
    id: 'demo-dl-2',
    kind: 'content',
    title: 'Installing Sodium',
    detail: 'Sodium Performance · sodium-fabric-0.6.13.jar',
    imageUrl: 'https://cdn.modrinth.com/data/AANobbMI/295862f4724dc3f78df3447ad6072b2dcd3ef0c9_96.webp',
    stage: 'Complete',
    current: 1,
    total: 1,
    progress: 1,
    status: 'done',
    startedAt: Date.now() - 900000,
    endedAt: Date.now() - 880000,
  },
  {
    id: 'demo-dl-3',
    kind: 'java',
    title: 'Java 21 runtime',
    detail: 'Managed runtime',
    stage: 'Complete',
    current: 1,
    total: 1,
    progress: 1,
    status: 'done',
    startedAt: Date.now() - 3600000,
    endedAt: Date.now() - 3500000,
  },
]

const DEMO_SKIN_UUIDS = [
  ['Notch', '069a79f444e94726a5befca90e38aaf5'],
  ['jeb_', '853c80ef3c3749fdaa49938b674adae6'],
  ['Dinnerbone', '61699b2ed3274a019f1e0ea8c3f06bc6'],
  ['Grumm', 'a92724b0c1b8a4cfb3d9d6bd4e1b0d1b'],
]

const demoSkins = DEMO_SKIN_UUIDS.map(([name, uuid]) => ({
  id: uuid,
  name,
  model: 'classic' as const,
  textureUrl: `https://crafatar.com/skins/${uuid}`,
  provider: 'player' as const,
  uploader: name,
}))

function searchSample(query: string, type: string) {
  const catalog = [
    { project_id: 'AANobbMI', slug: 'sodium', title: 'Sodium', description: 'A modern rendering engine for Minecraft which greatly improves frame rates and micro-stutter, while fixing many graphical issues.', author: 'jellysquid3', downloads: 57800000, categories: ['optimization'], project_type: 'mod', versions: ['1.21.4', '1.21.1'] },
    { project_id: 'YL57xq9U', slug: 'iris', title: 'Iris Shaders', description: 'A modern shaders mod compatible with OptiFine shaderpacks.', author: 'coderbot', downloads: 48200000, categories: ['shaders'], project_type: 'mod', versions: ['1.21.4', '1.21.1'] },
    { project_id: 'gvQqBUqZ', slug: 'lithium', title: 'Lithium', description: 'No-compromises game logic optimization mod. Improves tick times, chunk loading and more.', author: 'jellysquid3', downloads: 37100000, categories: ['optimization'], project_type: 'mod', versions: ['1.21.4'] },
    { project_id: 'nRr6r5z2', slug: 'indium', title: 'Indium', description: 'Sodium addon providing support for the Fabric Rendering API.', author: 'comp500', downloads: 18300000, categories: ['optimization'], project_type: 'mod', versions: ['1.21.1'] },
    { project_id: 'demo-atm10', slug: 'all-the-mods-10', title: 'All The Mods 10', description: 'The ultimate kitchen sink modpack with 400+ mods, featuring tech, magic and exploration.', author: 'ATMTeam', downloads: 3240000, categories: ['adventure', 'technology'], project_type: 'modpack', versions: ['1.21.1'] },
    { project_id: 'demo-atm9', slug: 'all-the-mods-9', title: 'All The Mods 9', description: 'The biggest and best All The Mods yet, bringing together the most popular mods in one incredible pack.', author: 'ATMTeam', downloads: 12400000, categories: ['adventure', 'technology'], project_type: 'modpack', versions: ['1.20.1'] },
    { project_id: 'demo-skyfactory', slug: 'skyfactory-4', title: 'SkyFactory 4', description: 'Build, automate, thrive. A skyblock pack with a progression tree and hundreds of mods.', author: 'Darkosto', downloads: 19800000, categories: ['skyblock'], project_type: 'modpack', versions: ['1.12.2'] },
    { project_id: 'demo-barebones', slug: 'bare-bones', title: 'Bare Bones', description: 'A clean, cartoony resource pack inspired by Minecraft promotional art.', author: 'RobotPants', downloads: 8600000, categories: ['16x'], project_type: 'resourcepack', versions: ['1.21'] },
    { project_id: 'demo-complementary', slug: 'complementary-reimagined', title: 'Complementary Reimagined', description: 'A vibrant, performance-friendly shaderpack with beautiful lighting.', author: 'EminGT', downloads: 22100000, categories: ['shaders'], project_type: 'shader', versions: ['1.21'] },
  ]
  const q = query.toLowerCase()
  const filtered = catalog.filter(
    (item) =>
      item.project_type === type &&
      (!q ||
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q)),
  )
  return {
    hits: filtered.map((item) => ({ ...item, icon_url: null, follows: 1200, client_side: 'required', server_side: 'optional', color: null })),
    total_hits: filtered.length,
    offset: 0,
    limit: 20,
  }
}

const modrinthVersionsSample = (projectId: string) => [
  {
    id: `${projectId}-latest`,
    project_id: projectId,
    name: 'Release build',
    version_number: '1.0.0',
    version_type: 'release' as const,
    game_versions: ['1.21.4', '1.21.1', '1.20.1'],
    loaders: ['fabric', 'neoforge', 'forge'],
    date_published: new Date(Date.now() - 86400000 * 9).toISOString(),
    downloads: 120000,
    files: [
      {
        url: '',
        filename: `${projectId}-1.0.0.jar`,
        size: 1200000,
        primary: true,
        hashes: {},
      },
    ],
    dependencies: [],
  },
]

function simulateInstall(instanceId: string, label: string) {
  const stages = [
    'Resolving version',
    'Downloading client',
    'Downloading libraries',
    'Downloading assets',
    'Installing loader',
    'Done',
  ]
  let i = 0
  const tick = () => {
    if (i >= stages.length) return
    const stage = stages[i]
    emit.progress({
      instanceId,
      stage,
      detail: label,
      current: i + 1,
      total: stages.length,
      at: Date.now(),
    })
    i++
    setTimeout(tick, 900)
  }
  tick()
}

const CF_PROXY = 'https://api.curse.tools/v1'
const CF_GAME_ID = 432
const CF_CLASS_IDS: Record<string, number> = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  shader: 6552,
  datapack: 6945,
  world: 17,
}
const CF_LOADER_IDS: Record<string, number> = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 }
const CF_SORTS: Record<string, number> = { featured: 1, popularity: 2, updated: 3, name: 4, downloads: 6 }

function mapCurseForgeFile(raw: any): CurseForgeFile {
  return {
    id: raw.id,
    modId: raw.modId,
    displayName: raw.displayName,
    fileName: raw.fileName,
    fileLength: raw.fileLength,
    releaseType: raw.releaseType === 2 ? 'beta' : raw.releaseType === 3 ? 'alpha' : 'release',
    gameVersions: raw.gameVersions ?? [],
    fileDate: raw.fileDate,
    downloadUrl: raw.downloadUrl ?? null,
  }
}

function mapCurseForgeMod(raw: any): CurseForgeMod {
  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug,
    summary: raw.summary ?? '',
    downloadCount: raw.downloadCount ?? 0,
    dateModified: raw.dateModified,
    dateCreated: raw.dateCreated,
    logo: raw.logo?.thumbnailUrl ?? raw.logo?.url,
    screenshots: (raw.screenshots ?? []).map((shot: any) => shot.url).filter(Boolean),
    categories: (raw.categories ?? []).map((category: any) => category.name),
    authors: (raw.authors ?? []).map((author: any) => ({ name: author.name, url: author.url })),
    latestFiles: (raw.latestFiles ?? []).map(mapCurseForgeFile),
    allowModDistribution: raw.allowModDistribution,
    classId: raw.classId,
    links: raw.links
      ? { websiteUrl: raw.links.websiteUrl, sourceUrl: raw.links.sourceUrl, wikiUrl: raw.links.wikiUrl }
      : undefined,
  }
}

async function curseForgeJson<T>(endpoint: string): Promise<T> {
  const res = await fetch(`${CF_PROXY}${endpoint}`, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`The public CurseForge catalog is unavailable right now (${res.status}). Try again shortly.`)
  return (await res.json()) as T
}

export function installDemoBridge() {
  if (typeof window === 'undefined' || window.nebula) return

  const api = {
    info: async () => ({
      appVersion: '1.4.0-demo',
      platform: 'browser',
      userData: 'Preview mode — run `npm run dev` for the real launcher',
      totalInstances: demoInstances.length,
      javaRuntimes: demoJavaRuntimes,
      hasJava: demoJavaRuntimes.length > 0,
    }),
    settings: {
      get: async () => demoSettings,
      set: async (patch: Partial<Settings>) => {
        demoSettings = { ...demoSettings, ...patch }
        return demoSettings
      },
    },
    versions: {
      list: async (): Promise<{ latest: { release: string; snapshot: string }; versions: MinecraftVersion[]; installed: string[]; downloaded: string[] }> => {
        try {
          const res = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')
          if (res.ok) {
            const data = await res.json()
            return {
              latest: data.latest,
              versions: data.versions,
              installed: demoInstances.filter((i) => i.installed).map((i) => i.mcVersion),
              downloaded: [...demoDownloaded],
            }
          }
        } catch {
          /* offline: use samples */
        }
        return {
          latest: { release: SAMPLE_RELEASES[0], snapshot: SAMPLE_SNAPSHOTS[0] },
          versions: sampleVersions(),
          installed: demoInstances.filter((i) => i.installed).map((i) => i.mcVersion),
          downloaded: [...demoDownloaded],
        }
      },
      loaders: async (loader: string) => {
        try {
          if (loader === 'fabric') {
            const res = await fetch('https://meta.fabricmc.net/v2/versions/loader')
            if (res.ok) {
              const data = await res.json()
              return data.slice(0, 12).map((row: any) => ({ version: row.version, stable: Boolean(row.stable) }))
            }
          }
        } catch {
          /* ignore */
        }
        return loader === 'vanilla' ? [] : [{ version: 'loader-latest', stable: true }]
      },
      resolveVersion: async (mcVersion: string, loader: string, loaderVersion?: string) => ({
        versionId: mcVersion,
        loaderVersion,
      }),
      uninstall: async (id: string) => {
        const affected = demoInstances.filter((instance) => instance.mcVersion === id)
        for (const instance of affected) instance.installed = false
        const removed = demoDownloaded.delete(id)
        return {
          removed,
          freedBytes: removed ? 184_000_000 : 0,
          affectedInstances: affected.map((instance) => instance.id),
        }
      },
      details: async (id: string) => ({
        id,
        type: /^\d+w\d+[a-z]$/.test(id) ? 'snapshot' : 'release',
        releaseTime: new Date(now - 1000 * 60 * 60 * 24 * 120).toISOString(),
        javaVersion: { component: 'java-runtime-gamma', majorVersion: 21 },
        mainClass: 'net.minecraft.client.main.Main',
        assetIndex: { id: '17', totalSize: 640_000_000 },
        libraries: 88,
        clientSize: 26_000_000,
        serverSize: 51_000_000,
        totalSize: 740_000_000,
        minimumLauncherVersion: 21,
        complianceLevel: 1,
        summary: `Minecraft ${id} ships in the official Mojang manifest. Nebula reads its libraries, assets and Java requirement directly from the version metadata and installs it into an isolated game folder.`,
        facts: [
          { label: 'Release', value: 'Preview data' },
          { label: 'Java', value: 'Java 21' },
          { label: 'Type', value: 'Release' },
        ],
      }),
    },
    instances: {
      // Return fresh objects so React sees a new snapshot after install/uninstall.
      list: async () => demoInstances.map((instance) => ({ ...instance })),
      get: async (id: string) => demoInstances.find((i) => i.id === id) ?? null,
      create: async (input: any) => {
        const instance: Instance = {
          id: `demo-${Math.random().toString(36).slice(2, 8)}`,
          name: input.name,
          mcVersion: input.mcVersion,
          loader: input.loader ?? 'vanilla',
          loaderVersion: input.loaderVersion,
          versionId: input.mcVersion,
          createdAt: Date.now(),
          playTimeMs: 0,
          installed: false,
          memoryMb: demoSettings.memoryMb,
          jvmArgs: '',
        }
        demoInstances.unshift(instance)
        demoContent[instance.id] = []
        return instance
      },
      update: async (id: string, patch: Partial<Instance>) => {
        const index = demoInstances.findIndex((i) => i.id === id)
        if (index === -1) return null
        demoInstances[index] = { ...demoInstances[index], ...patch }
        return demoInstances[index]
      },
      remove: async (id: string) => {
        const index = demoInstances.findIndex((i) => i.id === id)
        if (index !== -1) demoInstances.splice(index, 1)
        return index !== -1
      },
      openFolder: async () => true,
      duplicate: async (id: string) => {
        const source = demoInstances.find((i) => i.id === id)
        if (!source) return null
        const copy: Instance = { ...source, id: `demo-${Math.random().toString(36).slice(2, 8)}`, name: `${source.name} copy`, createdAt: Date.now(), installed: false, lastPlayed: undefined, playTimeMs: 0 }
        demoInstances.unshift(copy)
        demoContent[copy.id] = (demoContent[id] ?? []).map((entry) => ({ ...entry }))
        return copy
      },
      export: async () => 'C:/Users/demo/nebula-instance.zip',
      stats: async (id: string) => {
        const instance = demoInstances.find((i) => i.id === id)
        const list = demoContent[id] ?? []
        return {
          mods: list.filter((entry) => entry.kind === 'mod').length,
          resourcePacks: list.filter((entry) => entry.kind === 'resourcepack').length,
          shaders: list.filter((entry) => entry.kind === 'shader').length,
          datapacks: list.filter((entry) => entry.kind === 'datapack').length,
          worlds: demoWorlds.length,
          screenshots: demoShots.length,
          backups: demoBackups.length,
          diskBytes: 1_420_000_000,
          lastPlayed: instance?.lastPlayed,
          playTimeMs: instance?.playTimeMs ?? 0,
        }
      },
      changeLoader: async (id: string, patch: Partial<Instance>) => {
        const index = demoInstances.findIndex((i) => i.id === id)
        if (index === -1) return null
        demoInstances[index] = { ...demoInstances[index], ...patch, installed: false }
        return demoInstances[index]
      },
    },
    install: {
      start: async (instanceId: string) => {
        const instance = demoInstances.find((i) => i.id === instanceId)
        simulateInstall(instanceId, instance ? `${instance.mcVersion}${instance.loader !== 'vanilla' ? ` · ${instance.loader}` : ''}` : '')
        setTimeout(() => {
          const target = demoInstances.find((i) => i.id === instanceId)
          if (target) {
            target.installed = true
            demoDownloaded.add(target.mcVersion)
          }
        }, 5400)
        return instance ?? null
      },
      cancel: async () => true,
    },
    launch: {
      start: async (instanceId: string) => {
        const instance = demoInstances.find((i) => i.id === instanceId)
        const lines = [
          `[launcher] Using Java 21.0.5 (managed)`,
          `[launcher] Launching ${instance?.versionId ?? instanceId}`,
          '[Init] Setting user: ' + demoSettings.username,
          '[LWJGL] Version: 3.3.3+5',
          '[Render thread] OpenGL 4.6.0',
          '[Minecraft] Loading terrain…',
          '[Minecraft] Sound engine started',
        ]
        lines.forEach((line, i) =>
          setTimeout(() => emit.log({ instanceId, line, at: Date.now() }), 260 * i),
        )
        return { ok: true }
      },
      stop: async (instanceId: string) => {
        emit.exit({ instanceId, code: 0, sessionMs: 120000 })
        return true
      },
    },
    java: {
      list: async () => demoJavaRuntimes,
      download: async (major: number) => {
        const steps = [12, 34, 58, 82, 96, 100]
        for (const percent of steps) {
          const detail = percent < 58 ? `Downloading Java ${major} runtime…` : percent < 90 ? 'Extracting Java runtime…' : 'Verifying Java runtime…'
          demoJavaListeners.forEach((listener) => listener({ major, percent, detail }))
          await new Promise((resolve) => setTimeout(resolve, 320))
        }
        const runtime: JavaRuntime = {
          path: `C:/Users/demo/AppData/Nebula Launcher/java/jre-${major}/bin/java.exe`,
          major,
          version: `${major}.0.5`,
          source: 'managed',
        }
        demoJavaRuntimes = [runtime]
        demoJavaListeners.forEach((listener) => listener({ major, percent: 100, detail: 'Java ready' }))
        return runtime
      },
      onProgress: (cb: (payload: any) => void) => {
        demoJavaListeners.add(cb)
        return () => demoJavaListeners.delete(cb)
      },
    },
    luanti: {
      status: async (): Promise<LuantiStatus> => ({
        installed: true,
        path: 'C:/Users/demo/AppData/Nebula Launcher/luanti/app/bin/luanti.exe',
        version: '5.18.0',
        source: 'managed',
      }),
      servers: async (): Promise<LuantiServerList> => {
        try {
          const res = await fetch('https://servers.luanti.org/list')
          if (res.ok) {
            const data = await res.json()
            const rows = Array.isArray(data?.list) ? data.list : []
            const servers = rows.map(mapDemoServer).filter((server: LuantiServer | null): server is LuantiServer => Boolean(server))
            if (servers.length) {
              return {
                servers,
                onlineServers: Number(data?.total?.servers) || servers.length,
                onlinePlayers: Number(data?.total?.clients) || servers.reduce((sum: number, server: LuantiServer) => sum + server.clients, 0),
                maxServers: Number(data?.total_max?.servers) || servers.length,
                maxPlayers: Number(data?.total_max?.clients) || servers.reduce((sum: number, server: LuantiServer) => sum + server.clientsMax, 0),
                fetchedAt: Date.now(),
              }
            }
          }
        } catch {
          /* preview data below */
        }
        return {
          servers: demoLuantiServers,
          onlineServers: demoLuantiServers.length,
          onlinePlayers: demoLuantiServers.reduce((sum, server) => sum + server.clients, 0),
          maxServers: 459,
          maxPlayers: 5000,
          fetchedAt: Date.now(),
        }
      },
      install: async () => {
        for (const percent of [12, 38, 64, 86, 100]) {
          demoLuantiListeners.forEach((listener) =>
            listener({
              percent,
              detail: percent < 70 ? 'Downloading Luanti 5.18.0…' : percent < 100 ? 'Extracting Luanti…' : 'Luanti is ready',
            }),
          )
          await new Promise((resolve) => setTimeout(resolve, 320))
        }
        return {
          installed: true,
          path: 'C:/Users/demo/AppData/Nebula Launcher/luanti/app/bin/luanti.exe',
          version: '5.18.0',
          source: 'managed' as const,
        }
      },
      choose: async (): Promise<LuantiStatus> => ({
        installed: true,
        path: 'C:/Users/demo/AppData/Nebula Launcher/luanti/app/bin/luanti.exe',
        version: '5.18.0',
        source: 'custom',
      }),
      openFolder: async () => true,
      launch: async () => {
        await new Promise((resolve) => setTimeout(resolve, 260))
        return { ok: true, pid: 4212 }
      },
      onProgress: (cb: (payload: LuantiInstallProgress) => void) => {
        demoLuantiListeners.add(cb)
        return () => demoLuantiListeners.delete(cb)
      },
    },
    modrinth: {
      search: async (params: any) => {
        const facets: string[][] = []
        if (params.type) facets.push([`project_type:${params.type}`])
        if (params.mcVersion) facets.push([`versions:${params.mcVersion}`])
        if (params.loader) facets.push([`categories:${params.loader}`])
        try {
          const url = new URL('https://api.modrinth.com/v2/search')
          url.searchParams.set('query', params.query ?? '')
          url.searchParams.set('limit', String(params.limit ?? 20))
          url.searchParams.set('offset', String(params.offset ?? 0))
          url.searchParams.set('index', params.sort ?? 'relevance')
          if (facets.length) url.searchParams.set('facets', JSON.stringify(facets))
          const res = await fetch(url.toString())
          if (res.ok) return await res.json()
        } catch {
          /* offline */
        }
        return searchSample(params.query ?? '', params.type ?? 'mod')
      },
      project: async (id: string) => {
        try {
          const res = await fetch(`https://api.modrinth.com/v2/project/${id}`)
          if (res.ok) return await res.json()
        } catch {
          /* offline */
        }
        const hit = searchSample('', 'modpack').hits[0]
        return {
          id,
          slug: id,
          title: hit?.title ?? 'Demo project',
          description: hit?.description ?? 'Preview data',
          body: 'This is preview mode. Run the desktop launcher to browse real Modrinth projects.',
          icon_url: null,
          downloads: hit?.downloads ?? 0,
          followers: 0,
          categories: ['adventure'],
          client_side: 'required',
          server_side: 'optional',
          project_type: 'modpack',
          gallery: [],
          published: new Date().toISOString(),
          updated: new Date().toISOString(),
          license: { id: 'MIT', name: 'MIT' },
        }
      },
      versions: async (id: string) => {
        try {
          const res = await fetch(`https://api.modrinth.com/v2/project/${id}/version`)
          if (res.ok) return await res.json()
        } catch {
          /* offline */
        }
        return modrinthVersionsSample(id)
      },
      tags: async () => ({ categories: [], loaders: [], game_versions: [] }),
      featured: async () => {
        try {
          const fetchType = async (type: string) => {
            const res = await fetch(
              `https://api.modrinth.com/v2/search?limit=8&index=downloads&facets=${encodeURIComponent(
                JSON.stringify([[`project_type:${type}`]]),
              )}`,
            )
            if (!res.ok) throw new Error('offline')
            return (await res.json()).hits
          }
          const [modpacks, mods, resourcepacks, shaders] = await Promise.all([
            fetchType('modpack'),
            fetchType('mod'),
            fetchType('resourcepack'),
            fetchType('shader'),
          ])
          return { modpacks, mods, resourcepacks, shaders }
        } catch {
          return {
            modpacks: searchSample('', 'modpack').hits,
            mods: searchSample('', 'mod').hits,
            resourcepacks: searchSample('', 'resourcepack').hits,
            shaders: searchSample('', 'shader').hits,
          }
        }
      },
    },
    content: {
      list: async (instanceId: string) => demoContent[instanceId] ?? [],
      enrich: async (instanceId: string) => demoContent[instanceId] ?? [],
      install: async (instanceId: string, projectId: string, versionId: string) => {
        let project: any = null
        let version: any = null
        try {
          const [projectResponse, versionResponse] = await Promise.all([
            fetch(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}`),
            fetch(`https://api.modrinth.com/v2/version/${encodeURIComponent(versionId)}`),
          ])
          if (projectResponse.ok) project = await projectResponse.json()
          if (versionResponse.ok) version = await versionResponse.json()
        } catch {
          /* keep the local fallback when the preview is offline */
        }
        const kind: InstalledContent['kind'] =
          project?.project_type === 'resourcepack'
            ? 'resourcepack'
            : project?.project_type === 'shader'
              ? 'shader'
              : project?.project_type === 'datapack'
                ? 'datapack'
                : 'mod'
        const primary = version?.files?.find((file: any) => file.primary) ?? version?.files?.[0]
        const title = project?.title ?? 'Installed project'
        const entry: InstalledContent = {
          file: primary?.filename ?? `${projectId}-${Date.now()}.jar`,
          projectId,
          versionId,
          title,
          versionName: version?.version_number ?? '1.0.0',
          iconUrl: project?.icon_url ?? undefined,
          kind,
          enabled: true,
          installedAt: Date.now(),
          size: primary?.size,
          provider: 'modrinth',
        }
        demoContent[instanceId] = [...(demoContent[instanceId] ?? []), entry]
        return entry
      },
      toggle: async (instanceId: string, file: string) => {
        const list = demoContent[instanceId] ?? []
        const entry = list.find((c) => c.file === file)
        if (!entry) return false
        entry.enabled = !entry.enabled
        return entry.enabled
      },
      remove: async (instanceId: string, file: string) => {
        demoContent[instanceId] = (demoContent[instanceId] ?? []).filter((c) => c.file !== file)
        return true
      },
      update: async () => {
        throw new Error('Updates run in the desktop app.')
      },
      checkUpdates: async () => [],
      openFolder: async () => true,
      importFile: async () => [],
    },
    curseforge: {
      status: async () => ({
        configured: true,
        source: 'proxy' as const,
        message: 'CurseForge browsing uses a public catalog mirror — no account or API key needed.',
      }),
      search: async (params: any): Promise<CurseForgeSearchResult> => {
        const query = new URLSearchParams({
          gameId: String(CF_GAME_ID),
          classId: String(CF_CLASS_IDS[params.kind] ?? CF_CLASS_IDS.mod),
          pageSize: String(params.pageSize ?? 20),
          index: String(params.index ?? 0),
          sortField: String(CF_SORTS[params.sort] ?? CF_SORTS.featured),
          sortOrder: 'desc',
        })
        if (params.query) query.set('searchFilter', params.query)
        if (params.gameVersion) query.set('gameVersion', params.gameVersion)
        if (params.loader && CF_LOADER_IDS[params.loader]) query.set('modLoaderType', String(CF_LOADER_IDS[params.loader]))
        if (params.categoryId) query.set('categoryId', String(params.categoryId))

        const envelope = await curseForgeJson<{
          data?: any[]
          pagination?: { totalCount: number; index: number; pageSize: number }
        }>(`/mods/search?${query.toString()}`)
        const items = (envelope.data ?? []).map(mapCurseForgeMod)
        return {
          items,
          total: envelope.pagination?.totalCount ?? items.length,
          index: envelope.pagination?.index ?? params.index ?? 0,
          pageSize: envelope.pagination?.pageSize ?? params.pageSize ?? 20,
        }
      },
      mod: async (id: number): Promise<CurseForgeMod> =>
        mapCurseForgeMod((await curseForgeJson<{ data: any }>(`/mods/${id}`)).data),
      description: async (id: number): Promise<string> =>
        (await curseForgeJson<{ data: string }>(`/mods/${id}/description`)).data ?? '',
      files: async (id: number, opts: any): Promise<CurseForgeFile[]> => {
        const query = new URLSearchParams({ pageSize: '50' })
        if (opts?.gameVersion) query.set('gameVersion', opts.gameVersion)
        if (opts?.loader && CF_LOADER_IDS[opts.loader]) query.set('modLoaderType', String(CF_LOADER_IDS[opts.loader]))
        const json = await curseForgeJson<{ data?: any[] }>(`/mods/${id}/files?${query.toString()}`)
        return (json.data ?? []).map(mapCurseForgeFile)
      },
      categories: async (kind: string): Promise<CurseForgeCategory[]> => {
        const json = await curseForgeJson<{ data?: any[] }>(
          `/categories?gameId=${CF_GAME_ID}&classId=${CF_CLASS_IDS[kind] ?? CF_CLASS_IDS.mod}`,
        )
        return (json.data ?? []).map((raw: any) => ({
          id: raw.id,
          name: raw.name,
          slug: raw.slug,
          iconUrl: raw.iconUrl,
        }))
      },
      versions: async (): Promise<string[]> => {
        const json = await curseForgeJson<{ data?: any[] }>('/minecraft/version')
        return (json.data ?? [])
          .map((raw: any) => raw.versionString as string)
          .filter((version: string) => /^\d+\.\d+(\.\d+)?$/.test(version))
          .sort((a: string, b: string) => {
            const pa = a.split('.').map(Number)
            const pb = b.split('.').map(Number)
            for (let i = 0; i < 3; i++) {
              if ((pb[i] ?? 0) !== (pa[i] ?? 0)) return (pb[i] ?? 0) - (pa[i] ?? 0)
            }
            return 0
          })
      },
      install: async (instanceId: string, modId: number, fileId: number): Promise<InstalledContent> => {
        const [mod, file] = await Promise.all([
          curseForgeJson<{ data: any }>(`/mods/${modId}`).then((json) => mapCurseForgeMod(json.data)),
          curseForgeJson<{ data: any }>(`/mods/${modId}/files/${fileId}`).then((json) => mapCurseForgeFile(json.data)),
        ])
        const entry: InstalledContent = {
          file: file.fileName,
          projectId: String(mod.id),
          versionId: String(file.id),
          fileId: String(file.id),
          title: mod.name,
          versionName: file.displayName,
          iconUrl: mod.logo,
          author: mod.authors[0]?.name,
          kind: 'mod',
          enabled: true,
          installedAt: Date.now(),
          size: file.fileLength,
          provider: 'curseforge',
        }
        demoContent[instanceId] = [...(demoContent[instanceId] ?? []), entry]
        return entry
      },
      installPack: async () => {
        throw new Error('CurseForge modpack installs run in the desktop app.')
      },
    },
    skins: {
      browse: async (opts: any) => {
        try {
          const url = new URL('https://api.mineskin.org/v2/skins')
          url.searchParams.set('size', String(opts?.size ?? 24))
          if (opts?.cursor) url.searchParams.set('after', opts.cursor)
          const res = await fetch(url.toString())
          if (res.ok) {
            const data = await res.json()
            const items = (data.skins ?? []).map((raw: any) => ({
              id: raw.uuid,
              name: raw.name?.trim() || `Skin ${String(raw.shortId ?? raw.uuid).slice(0, 6)}`,
              model: 'classic' as const,
              textureUrl: `https://textures.minecraft.net/texture/${raw.texture}`,
              provider: 'mineskin' as const,
              createdAt: raw.timestamp,
            }))
            if (items.length > 0) {
              return { items, nextCursor: data.pagination?.next?.after, provider: 'mineskin' as const }
            }
          }
        } catch {
          /* fall back to known skins */
        }
        return { items: demoSkins, provider: 'mineskin' as const }
      },
      player: async (name: string) => {
        const known = demoSkins.find((skin) => skin.name.toLowerCase() === name.trim().toLowerCase())
        if (known) return [known]
        throw new Error(`Preview mode only knows a few players — try ${DEMO_SKIN_UUIDS.map(([n]) => n).join(', ')}.`)
      },
      favourites: async () => demoFavourites,
      favourite: async (skin: any) => {
        const exists = demoFavourites.some((f) => f.id === skin.id)
        demoFavourites = exists ? demoFavourites.filter((f) => f.id !== skin.id) : [{ ...skin, favourite: true }, ...demoFavourites]
        return demoFavourites
      },
      import: async () => {
        throw new Error('Importing a PNG uses the desktop file picker.')
      },
      download: async () => '',
      current: async () => null,
      equip: async (skin: any) => ({
        ok: true,
        username: demoSettings.username,
        variant: skin.model === 'slim' ? 'slim' : 'classic',
      }),
    },
    accounts: {
      list: async () => ({
        accounts: demoAccounts,
        activeId: demoAccounts.find((a) => a.active)?.id ?? demoAccounts[0]?.id ?? null,
      }),
      setActive: async (id: string) => {
        demoAccounts = demoAccounts.map((a) => ({ ...a, active: a.id === id }))
        const account = demoAccounts.find((a) => a.id === id) ?? null
        if (account) demoSettings = { ...demoSettings, username: account.username }
        return account
      },
      remove: async (id: string) => {
        demoAccounts = demoAccounts.filter((a) => a.id !== id)
        return true
      },
      offline: async (username: string) => {
        const account: Account = {
          id: `demo-${Date.now()}`,
          username,
          uuid: '00000000-0000-0000-0000-000000000002',
          type: 'offline',
          addedAt: Date.now(),
        }
        demoAccounts = [...demoAccounts.map((a) => ({ ...a, active: false })), { ...account, active: true }]
        demoSettings = { ...demoSettings, username }
        return account
      },
      microsoftStart: async () => {
        throw new Error('Java account sign-in is only available in the desktop app.')
      },
      microsoftComplete: async () => {
        throw new Error('Java account sign-in is only available in the desktop app.')
      },
      refresh: async () => ({
        accounts: demoAccounts,
        activeId: demoAccounts.find((a) => a.active)?.id ?? null,
      }),
      profile: async () => {
        const active = demoAccounts.find((a) => a.active) ?? demoAccounts[0]
        if (!active) {
          return {
            id: '',
            username: demoSettings.username,
            uuid: '',
            type: 'offline' as const,
            emailVerified: false,
            ownsMinecraft: false,
            verified: false,
            refreshedAt: Date.now(),
          }
        }
        const offline = active.type === 'offline'
        return {
          id: active.id,
          username: active.username,
          uuid: active.uuid,
          type: active.type,
          email: active.email,
          emailVerified: !offline && Boolean(active.email),
          ownsMinecraft: !offline,
          skinUrl: active.skinUrl,
          skinModel: active.skinModel ?? ('classic' as const),
          verified: !offline,
          refreshedAt: Date.now(),
        }
      },
      signOut: async () => {
        demoAccounts = demoAccounts.filter((a) => !a.active)
        if (demoAccounts[0]) demoAccounts = demoAccounts.map((a) => ({ ...a, active: a.id === demoAccounts[0].id }))
        return true
      },
    },
    worlds: {
      list: async () => demoWorlds,
      import: async () => {
        const world: WorldSummary = {
          folder: `Imported World ${demoWorlds.length + 1}`,
          name: `Imported World ${demoWorlds.length + 1}`,
          gamemode: 'Survival',
          difficulty: 'Normal',
          lastPlayed: Date.now(),
          sizeBytes: 24_000_000,
          version: '1.21.4',
          datapacks: [],
        }
        demoWorlds = [world, ...demoWorlds]
        return world
      },
      export: async () => 'C:/Users/demo/New-World.zip',
      remove: async (instanceId: string, folder: string) => {
        demoWorlds = demoWorlds.filter((world) => world.folder !== folder)
        return true
      },
      open: async () => true,
    },
    backups: {
      list: async () => demoBackups,
      create: async (instanceId: string, options: any) => {
        const backup: BackupSummary = {
          id: `backup-demo-${Date.now()}`,
          name: options?.name || new Date().toLocaleString(),
          createdAt: Date.now(),
          sizeBytes: 96_000_000,
          kind: 'manual',
          includes: ['Worlds', 'Configs', ...(options?.includeMods ? ['Mods'] : []), ...(options?.includeResourcePacks ? ['Resource packs'] : [])],
        }
        demoBackups = [backup, ...demoBackups]
        return backup
      },
      restore: async () => true,
      remove: async (instanceId: string, backupId: string) => {
        demoBackups = demoBackups.filter((backup) => backup.id !== backupId)
        return true
      },
      open: async () => true,
    },
    screenshots: {
      list: async () => demoShots,
      remove: async (instanceId: string, name: string) => {
        demoShots = demoShots.filter((shot) => shot.name !== name)
        return true
      },
      open: async () => true,
    },
    configs: {
      list: async (): Promise<ConfigSummary[]> =>
        Object.keys(demoConfigFiles).map((relative) => ({
          name: relative.split('/').pop() ?? relative,
          relative,
          sizeBytes: demoConfigFiles[relative].length,
          modified: now - 1000 * 60 * 60 * 6,
          editable: true,
        })),
      read: async (instanceId: string, relative: string) => demoConfigFiles[relative] ?? '',
      write: async (instanceId: string, relative: string, content: string) => {
        demoConfigFiles[relative] = content
        return true
      },
      open: async () => true,
    },
    logs: {
      list: async () => demoLogs,
      read: async (instanceId: string, name: string) => ({
        name,
        text: demoLogBodies[name] ?? 'Preview log not available.',
        truncated: false,
      }),
      open: async () => true,
    },
    resourcepacks: {
      list: async () => ['BareBones.zip'],
      order: async () => true,
    },
    downloads: {
      list: async () => demoDownloads,
      cancel: async (id: string) => {
        demoDownloads = demoDownloads.map((d) => (d.id === id ? { ...d, status: 'cancelled' as const } : d))
        return true
      },
      clear: async () => {
        demoDownloads = demoDownloads.filter((d) => d.status === 'active')
        return demoDownloads
      },
      on: (cb: (items: any) => void) => {
        listeners.downloads.add(cb)
        return () => listeners.downloads.delete(cb)
      },
    },
    modpack: {
      install: async (projectId: string, versionId: string, name: string) => {
        const instance: Instance = {
          id: `demo-${Math.random().toString(36).slice(2, 8)}`,
          name,
          mcVersion: '1.21.1',
          loader: 'neoforge',
          loaderVersion: '21.1.80',
          versionId: 'neoforge-21.1.80',
          createdAt: Date.now(),
          playTimeMs: 0,
          installed: false,
          memoryMb: 8192,
          jvmArgs: '',
          modpack: { projectId, versionId, title: name },
        }
        demoInstances.unshift(instance)
        demoContent[instance.id] = []
        return instance
      },
    },
    auth: {
      offline: async (username: string) => {
        demoSettings = { ...demoSettings, username }
        return { username, uuid: '00000000-0000-0000-0000-000000000000', accessToken: '0', userType: 'legacy' }
      },
      microsoftStart: async () => {
        throw new Error('Java account sign-in is only available in the desktop app.')
      },
      microsoftPoll: async () => {
        throw new Error('Java account sign-in is only available in the desktop app.')
      },
    },
    updates: {
      get: async () => demoUpdateState,
      check: async () => {
        if (
          demoUpdateState.status === 'checking' ||
          demoUpdateState.status === 'downloading' ||
          demoUpdateState.status === 'downloaded'
        ) {
          return demoUpdateState
        }
        emitDemoUpdate({ status: 'checking', error: undefined })
        await new Promise((resolve) => window.setTimeout(resolve, 600))

        // Use ?demoUpdate=1 in the browser preview to exercise the whole flow.
        if (!new URLSearchParams(window.location.search).has('demoUpdate')) {
          emitDemoUpdate({ status: 'not-available', checkedAt: Date.now() })
          return demoUpdateState
        }

        const total = 82_472_756
        emitDemoUpdate({
          status: 'available',
          availableVersion: '1.4.0',
          releaseName: 'Nebula Launcher 1.4.0',
          releaseNotes: '• Automatic GitHub updates in the launcher\n• Faster instance loading\n• Bug fixes',
          checkedAt: Date.now(),
          percent: 0,
          transferred: 0,
          total,
        })
        window.setTimeout(() => {
          let percent = 0
          emitDemoUpdate({ status: 'downloading', percent: 0, transferred: 0, total })
          const timer = window.setInterval(() => {
            percent = Math.min(100, percent + 7 + Math.random() * 5)
            emitDemoUpdate({
              status: percent >= 100 ? 'downloaded' : 'downloading',
              percent,
              transferred: Math.round((total * percent) / 100),
              total,
            })
            if (percent >= 100) window.clearInterval(timer)
          }, 450)
        }, 650)
        return demoUpdateState
      },
      download: async () => demoUpdateState,
      install: async () => {
        emitDemoUpdate({ status: 'idle', availableVersion: undefined, releaseName: undefined, releaseNotes: undefined })
        return true
      },
      onStatus: (cb: (state: UpdateState) => void) => {
        listeners.updates.add(cb)
        return () => listeners.updates.delete(cb)
      },
    },
    shell: {
      openExternal: async (url: string) => {
        window.open(url, '_blank', 'noopener')
        return true
      },
    },
    on: {
      installProgress: (cb: (p: any) => void) => {
        listeners.progress.add(cb)
        return () => listeners.progress.delete(cb)
      },
      launchLog: (cb: (p: any) => void) => {
        listeners.log.add(cb)
        return () => listeners.log.delete(cb)
      },
      launchExit: (cb: (p: any) => void) => {
        listeners.exit.add(cb)
        return () => listeners.exit.delete(cb)
      },
    },
  }

  ;(window as any).nebula = api
}
