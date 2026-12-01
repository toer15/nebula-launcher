import { app, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { ChildProcess } from 'node:child_process'
import type { ContentKind, DownloadItem, Instance, InstalledContent, Progress } from '../shared/types'
import {
  MICROSOFT_CLIENT_ID,
  loginWithMicrosoft,
  startDeviceFlow,
  type DeviceCode,
} from './lib/auth'
import {
  activeAuthProfile,
  activeStoredAccount,
  listAccounts,
  removeAccount,
  setActiveAccount,
  setSkin,
  syncActiveProfile,
  activeProfile,
  invalidateProfile,
  upsertMicrosoft,
  upsertOffline,
} from './lib/accounts'
import { getManifest } from './lib/mojang'
import { installVersion, clientJarPath, isVersionComplete } from './lib/install'
import { uninstallVersion } from './lib/uninstall'
import { defaultLoaderVersion, ensureModLoader, installLoader, listLoaderVersions } from './lib/loaders'
import { launch } from './lib/launch'
import { listJava, downloadJava } from './lib/java'
import {
  getProject,
  getTags,
  getVersion,
  getVersions,
  pickPrimaryFile,
  projectTypeToKind,
  search,
} from './lib/modrinth'
import { installMrpack } from './lib/mrpack'
import { createInstance, deleteInstance, duplicateInstance, getInstance, listInstances, readMeta, removeContentEntry, updateInstance } from './lib/instances'
import { contentDir, copyContent, listContent, recordContent, removeContent, toggleContent } from './lib/mods'
import { enrichContent, readLocalCompatibility } from './lib/content-compat'
import { curseforgeFields, modrinthFields, type ContentCompatibilityFields } from './lib/content-fields'
import { ensureDirs, gameDir, instanceDir, instancesDir, luantiDir, metaDir, rootDir, versionsDir } from './lib/paths'
import { getSettings, setSettings } from './lib/store'
import {
  curseforgeStatus,
  fileDownloadUrl,
  getCategories,
  getFile,
  getGameVersions,
  getMod,
  getModDescription,
  getModFiles,
  installCurseForgeContent,
  installCurseForgePack,
  kindForClass,
  searchMods,
  type CfKind,
} from './lib/curseforge'
import { browseSkins, currentSkin, downloadSkin, equipSkin, importSkin, listFavourites, playerSkin, toggleFavourite } from './lib/skins'
import { installLuanti, launchLuanti, listLuantiServers, luantiStatus } from './lib/luanti'
import {
  cancelDownload,
  clearFinished,
  finishDownload,
  listDownloads,
  startDownload,
  updateDownload,
} from './lib/downloads'
import { getVersionDetails } from './lib/versionmeta'
import { downloadFile, formatBytes, USER_AGENT } from './lib/http'
import { backupsDir, createBackup, deleteBackup, listBackups, restoreBackup, type CreateBackupOptions } from './lib/backups'
import { deleteWorld, exportWorld, importWorld, listWorlds, savesDir } from './lib/worlds'
import { deleteScreenshot, listScreenshots } from './lib/screenshots'
import { configDir, listConfigs, readConfig, writeConfig } from './lib/configs'
import { listLogs, logsDir, readLog } from './lib/logs'
import { addResourcePack, resourcePackList, setResourcePackOrder } from './lib/options'
import { getInstanceStats } from './lib/stats'
import { checkForUpdates, downloadUpdate, getUpdateState, installUpdate } from './lib/updates'

type ActiveInstall = { controller: AbortController; versionKey: string }

const installs = new Map<string, ActiveInstall>()
const processes = new Map<string, { child: ChildProcess; startedAt: number }>()
const UA = USER_AGENT

function progressToDownload(id: string, progress: Progress) {
  updateDownload(id, {
    stage: progress.stage,
    detail: progress.detail,
    current: progress.current,
    total: progress.total,
  })
}

export function registerIpc() {
  ensureDirs()
  syncActiveProfile().catch(() => {})

  ipcMain.handle('app:info', async () => {
    const runtimes = await listJava(getSettings().javaPath)
    return {
      appVersion: app.getVersion(),
      platform: process.platform,
      userData: rootDir(),
      totalInstances: listInstances().length,
      javaRuntimes: runtimes,
      hasJava: runtimes.length > 0,
      activeAccount: activeStoredAccount(),
    }
  })

  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:set', (_e, patch: Record<string, unknown>) => setSettings(patch as any))

  ipcMain.handle('versions:list', async (_e, force?: boolean) => {
    const manifest = await getManifest(Boolean(force))
    const installed = new Set<string>()
    for (const instance of listInstances()) {
      if (instance.installed && instance.versionId) installed.add(instance.mcVersion)
    }

    const downloaded = new Set<string>()
    const known = new Set(manifest.versions.map((version) => version.id))
    const localVersions = versionsDir()
    try {
      for (const entry of fs.readdirSync(localVersions, { withFileTypes: true })) {
        if (!entry.isDirectory() || !known.has(entry.name)) continue
        const dir = path.join(localVersions, entry.name)
        const hasJson = fs.existsSync(path.join(dir, `${entry.name}.json`))
        const hasJar = fs.existsSync(path.join(dir, `${entry.name}.jar`))
        if (!hasJson || !hasJar) continue
        // Opening a version's details saves its metadata without downloading
        // anything, so a JSON file alone must never count as downloaded.
        // Require the client jar and every library the version needs.
        if (await isVersionComplete(entry.name)) downloaded.add(entry.name)
      }
    } catch {
      /* no local versions yet */
    }

    return { latest: manifest.latest, versions: manifest.versions, installed: [...installed], downloaded: [...downloaded] }
  })

  ipcMain.handle('versions:loaders', async (_e, loader: string, mcVersion: string) => {
    try {
      return await listLoaderVersions(loader, mcVersion)
    } catch {
      return []
    }
  })

  ipcMain.handle('versions:resolve', async (_e, mcVersion: string, loader: string, loaderVersion?: string) => {
    if (loader === 'vanilla') return { versionId: mcVersion, loaderVersion: undefined }
    const resolved = loaderVersion ?? (await defaultLoaderVersion(loader, mcVersion))
    if (!resolved) throw new Error(`${loader} has no builds for Minecraft ${mcVersion}.`)
    return { versionId: mcVersion, loaderVersion: resolved }
  })

  ipcMain.handle('versions:uninstall', (_e, id: string) => {
    const affected = listInstances().filter((instance) => instance.mcVersion === id)
    if (affected.some((instance) => processes.has(instance.id))) {
      throw new Error('Close Minecraft before uninstalling this version.')
    }
    if (affected.some((instance) => installs.has(instance.id))) {
      throw new Error('Wait for the current install to finish before uninstalling this version.')
    }
    return uninstallVersion(id)
  })

  ipcMain.handle('instances:list', () => listInstances())
  ipcMain.handle('instances:get', (_e, id: string) => getInstance(id))
  ipcMain.handle('instances:create', (_e, input: any) => createInstance(input))
  ipcMain.handle('instances:update', (_e, id: string, patch: any) => updateInstance(id, patch))
  ipcMain.handle('instances:remove', (_e, id: string) => {
    if (processes.has(id)) throw new Error('Close Minecraft before deleting this version.')
    if (installs.has(id)) throw new Error('Wait for the current install to finish before deleting this version.')
    return deleteInstance(id)
  })
  ipcMain.handle('instances:copyContent', (_e, fromId: string, toId: string) => copyContent(fromId, toId))
  ipcMain.handle('instances:openFolder', async (_e, id: string) => {
    const dir = gameDir(id)
    fs.mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
    return true
  })

  ipcMain.handle('install:start', async (event, instanceId: string) => {
    const instance = getInstance(instanceId)
    if (!instance) throw new Error('Instance not found.')
    if (installs.has(instanceId)) throw new Error('This version is already being installed.')

    // All loaders for a Minecraft version share its libraries and assets.
    // Serialize installs per Minecraft version so two of them cannot race on
    // the same files (downloads also use unique .part names).
    const versionKey = instance.mcVersion
    if ([...installs.values()].some((entry) => entry.versionKey === versionKey)) {
      throw new Error('This Minecraft version is already being installed.')
    }
    // Installing shared libraries while a game for this version is running
    // can replace files the JVM is using.
    if (listInstances().some((entry) => entry.mcVersion === versionKey && processes.has(entry.id))) {
      throw new Error('Close Minecraft before installing this version.')
    }

    const controller = new AbortController()
    const active: ActiveInstall = { controller, versionKey }
    installs.set(instanceId, active)
    const settings = getSettings()
    const download = startDownload({
      kind: 'install',
      title: `Installing ${instance.name}`,
      detail: `${instance.mcVersion}${instance.loader !== 'vanilla' ? ` · ${instance.loader}` : ''}`,
      instanceId,
      imageUrl: instance.iconUrl,
    })
    const send = (progress: Progress) => {
      event.sender.send('install:progress', { instanceId, ...progress, at: Date.now() })
      progressToDownload(download.id, progress)
    }

    try {
      let loaderVersion = instance.loaderVersion
      if (instance.loader !== 'vanilla' && !loaderVersion) {
        send({ stage: 'Finding loader build', detail: instance.loader, current: 0, total: 1 })
        loaderVersion = await defaultLoaderVersion(instance.loader, instance.mcVersion)
        if (!loaderVersion) throw new Error(`No ${instance.loader} build exists for Minecraft ${instance.mcVersion}.`)
      }

      await installVersion(instance.mcVersion, {
        onProgress: send,
        signal: controller.signal,
        concurrency: settings.downloadConcurrency,
      })

      let versionId = instance.mcVersion
      if (instance.loader !== 'vanilla' && loaderVersion) {
        send({ stage: 'Installing loader', detail: `${instance.loader} ${loaderVersion}`, current: 0, total: 1 })
        versionId = await installLoader(
          instance.loader,
          instance.mcVersion,
          loaderVersion,
          (detail) => send({ stage: 'Installing loader', detail, current: 0, total: 1 }),
          controller.signal,
        )
        await installVersion(versionId, {
          onProgress: send,
          signal: controller.signal,
          concurrency: settings.downloadConcurrency,
          clientJarSource: clientJarPath(instance.mcVersion),
        })
      }

      updateInstance(instanceId, { installed: true, versionId, loaderVersion })
      send({ stage: 'Done', detail: 'Ready to play', current: 1, total: 1 })
      finishDownload(download.id, 'done')
      return getInstance(instanceId)
    } catch (err: any) {
      const message = err?.message ?? 'Install failed'
      send({ stage: 'Error', detail: message, current: 0, total: 1 })
      finishDownload(download.id, controller.signal.aborted ? 'cancelled' : 'failed', message)
      throw err
    } finally {
      // Cancel keeps the entry until the aborted handler has actually unwound,
      // so a replacement install cannot share its .part files or controller.
      if (installs.get(instanceId) === active) installs.delete(instanceId)
    }
  })

  ipcMain.handle('install:cancel', (_e, instanceId: string) => {
    installs.get(instanceId)?.controller.abort()
    return true
  })

  ipcMain.handle('launch:start', async (event, instanceId: string) => {
    const instance = getInstance(instanceId)
    if (!instance) throw new Error('Instance not found.')
    if (!instance.installed) throw new Error('This instance is not installed yet.')
    if (processes.has(instanceId)) throw new Error('This instance is already running.')
    if (installs.has(instanceId)) throw new Error('Wait for the current install to finish before playing.')

    const versionKey = instance.mcVersion
    const versionBusy = () => [...installs.values()].some((entry) => entry.versionKey === versionKey)
    if (versionBusy()) throw new Error('Wait for the current install of this Minecraft version to finish before playing.')

    const settings = getSettings()
    const startedAt = Date.now()
    const auth = await activeAuthProfile()

    // Hold the same per-version slot used by install:start while checking and
    // repairing files and spawning Java. Launch repairs then show up to
    // cancellation, uninstall and instance removal, and a concurrent install
    // cannot replace shared libraries underneath a launch.
    if (installs.has(instanceId) || versionBusy()) {
      throw new Error('Wait for the current install of this Minecraft version to finish before playing.')
    }
    const active: ActiveInstall = { controller: new AbortController(), versionKey }
    installs.set(instanceId, active)

    try {
      // An instance can be marked installed while a library, native or the
      // legacy asset tree is missing (for example after an older launcher build
      // failed silently). Repair it once before spawning Java so Play never
      // opens a version that would immediately crash.
      const launchVersionId = instance.versionId ?? instance.mcVersion
      if (!(await isVersionComplete(launchVersionId))) {
        const download = startDownload({
          kind: 'install',
          title: `Repairing ${instance.name}`,
          detail: `${instance.mcVersion}${instance.loader !== 'vanilla' ? ` · ${instance.loader}` : ''}`,
          instanceId,
          imageUrl: instance.iconUrl,
        })
        const send = (progress: Progress) => {
          event.sender.send('install:progress', { instanceId, ...progress, at: Date.now() })
          progressToDownload(download.id, progress)
        }
        try {
          let repairedVersionId = launchVersionId
          if (instance.loader !== 'vanilla' && instance.loaderVersion) {
            send({ stage: 'Checking loader files', detail: `${instance.loader} ${instance.loaderVersion}`, current: 0, total: 1 })
            // A cancelled Forge/NeoForge installer can corrupt the shared
            // generated jars. Rerun the installer only when its output is not
            // intact; installLoader skips an already-usable version.
            repairedVersionId = await installLoader(
              instance.loader,
              instance.mcVersion,
              instance.loaderVersion,
              (detail) => send({ stage: 'Checking loader files', detail, current: 0, total: 1 }),
              active.controller.signal,
            )
          }
          await installVersion(repairedVersionId, {
            onProgress: send,
            signal: active.controller.signal,
            concurrency: settings.downloadConcurrency,
            clientJarSource: instance.loader !== 'vanilla' ? clientJarPath(instance.mcVersion) : undefined,
          })
          if (repairedVersionId !== instance.versionId) updateInstance(instanceId, { versionId: repairedVersionId })
          send({ stage: 'Done', detail: 'Ready to play', current: 1, total: 1 })
          finishDownload(download.id, 'done')
        } catch (err: any) {
          const message = err?.message ?? 'Repair failed'
          send({ stage: 'Error', detail: message, current: 0, total: 1 })
          finishDownload(download.id, active.controller.signal.aborted ? 'cancelled' : 'failed', message)
          throw new Error(`This version is missing files and could not be repaired: ${message}`)
        }
      }

      // A loader repair can change the version id (for example the legacy
      // NeoForge 1.20.1 id); launch the freshly updated record, not the stale
      // object read before the repair.
      const launchInstance = getInstance(instanceId) ?? instance
      const child = await launch(
        launchInstance,
        settings,
        auth,
        (line) => event.sender.send('launch:log', { instanceId, line, at: Date.now() }),
        (code) => {
          const session = Date.now() - startedAt
          processes.delete(instanceId)
          const current = getInstance(instanceId)
          if (current) {
            updateInstance(instanceId, {
              lastPlayed: Date.now(),
              playTimeMs: (current.playTimeMs ?? 0) + session,
            })
          }
          event.sender.send('launch:exit', { instanceId, code, sessionMs: session })
        },
      )

      processes.set(instanceId, { child, startedAt })
      updateInstance(instanceId, { lastPlayed: Date.now() })
      return { ok: true }
    } finally {
      // Keep the slot until the process has spawned; install:start refuses to
      // touch a version while its game is running.
      if (installs.get(instanceId) === active) installs.delete(instanceId)
    }
  })

  ipcMain.handle('launch:stop', (_e, instanceId: string) => {
    const proc = processes.get(instanceId)
    if (!proc) return false
    proc.child.kill()
    processes.delete(instanceId)
    return true
  })

  ipcMain.handle('java:list', () => listJava(getSettings().javaPath))
  ipcMain.handle('java:download', async (event, major: number) => {
    const download = startDownload({ kind: 'java', title: `Java ${major} runtime`, detail: 'Managed runtime' })
    updateDownload(download.id, { stage: 'Downloading runtime', current: 0, total: 100 })
    try {
      const runtime = await downloadJava(major, (percent, detail) => {
        event.sender.send('java:progress', { major, percent, detail })
        updateDownload(download.id, {
          stage: detail,
          current: Math.round(percent),
          total: 100,
          progress: Math.min(1, Math.max(0, percent / 100)),
        })
      })
      event.sender.send('java:progress', { major, percent: 100, detail: 'Java ready' })
      finishDownload(download.id, 'done')
      return runtime
    } catch (err: any) {
      event.sender.send('java:progress', {
        major,
        percent: 0,
        detail: 'Download failed',
        error: err?.message ?? 'Java download failed',
      })
      finishDownload(download.id, 'failed', err?.message ?? 'Java download failed')
      throw err
    }
  })

  ipcMain.handle('luanti:status', () => luantiStatus())
  ipcMain.handle('luanti:servers', () => listLuantiServers())
  ipcMain.handle('luanti:install', (event) =>
    installLuanti((progress) => event.sender.send('luanti:progress', progress)),
  )
  ipcMain.handle('luanti:choose', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Choose your Luanti installation',
      properties: ['openFile'],
      filters: [
        { name: 'Luanti client', extensions: process.platform === 'win32' ? ['exe'] : ['*'] },
        { name: 'All files', extensions: ['*'] },
      ],
    })
    const chosen = result.filePaths[0]
    if (result.canceled || !chosen) return luantiStatus()

    setSettings({ luantiPath: chosen })
    const status = await luantiStatus()
    if (!status.installed || !status.version) {
      setSettings({ luantiPath: '' })
      throw new Error('That file is not a working Luanti client. Choose the luanti executable itself.')
    }
    return status
  })
  ipcMain.handle('luanti:openFolder', async () => {
    const status = await luantiStatus()
    await shell.openPath(status.path ? path.dirname(status.path) : luantiDir())
    return true
  })
  ipcMain.handle('luanti:launch', (_e, opts: any) => launchLuanti(opts))

  ipcMain.handle('modrinth:search', (_e, params: any) => search(params))
  ipcMain.handle('modrinth:project', (_e, id: string) => getProject(id))
  ipcMain.handle('modrinth:versions', (_e, id: string, opts: any) => getVersions(id, opts ?? {}))
  ipcMain.handle('modrinth:tags', () => getTags())

  ipcMain.handle('modrinth:featured', async () => {
    const [modpacks, mods, resourcepacks, shaders] = await Promise.all([
      search({ type: 'modpack', sort: 'downloads', limit: 12 }).catch(() => ({ hits: [] })),
      search({ type: 'mod', sort: 'downloads', limit: 12 }).catch(() => ({ hits: [] })),
      search({ type: 'resourcepack', sort: 'downloads', limit: 12 }).catch(() => ({ hits: [] })),
      search({ type: 'shader', sort: 'downloads', limit: 12 }).catch(() => ({ hits: [] })),
    ])
    return {
      modpacks: (modpacks as any).hits ?? [],
      mods: (mods as any).hits ?? [],
      resourcepacks: (resourcepacks as any).hits ?? [],
      shaders: (shaders as any).hits ?? [],
    }
  })

  ipcMain.handle('content:list', (_e, instanceId: string) => listContent(instanceId))
  ipcMain.handle('content:enrich', (_e, instanceId: string) => enrichContent(instanceId))

  const resolveDatapackWorld = async (instanceId: string, requested?: string): Promise<string> => {
    const worlds = await listWorlds(instanceId)
    if (requested) {
      if (!worlds.some((item) => item.folder === requested)) {
        throw new Error('That world no longer exists. Pick another world for this data pack.')
      }
      return requested
    }
    if (worlds.length === 0) {
      throw new Error('Create a world in this version first — Minecraft only loads data packs inside a world.')
    }
    return worlds[0].folder
  }

  const enableBundledResourcePacks = (instanceId: string) => {
    const dir = path.join(gameDir(instanceId), 'resourcepacks')
    if (!fs.existsSync(dir)) return
    for (const file of fs.readdirSync(dir)) {
      if (/\.zip$/i.test(file)) addResourcePack(instanceId, file)
    }
  }

  ipcMain.handle('content:install', async (event, instanceId: string, projectId: string, versionId: string, world?: string) => {
    let instance = getInstance(instanceId)
    if (!instance) throw new Error('Instance not found.')

    const [project, version] = await Promise.all([getProject(projectId), getVersion(versionId)])
    const file = pickPrimaryFile(version)
    if (!file) throw new Error('That version has no downloadable file.')

    const kind = projectTypeToKind(project.project_type)
    const send = (progress: Progress) => {
      event.sender.send('install:progress', { instanceId, ...progress, at: Date.now() })
    }

    // Never download a mod built for another Minecraft version or loader:
    // such a file makes Fabric/Forge abort during startup, so the version
    // would install successfully and then refuse to open.
    if (kind === 'mod') {
      const buildVersions = version.game_versions ?? []
      if (buildVersions.length > 0 && !buildVersions.includes(instance.mcVersion)) {
        throw new Error(
          `That build is for Minecraft ${buildVersions.slice(-3).join(', ')}, not ${instance.mcVersion}. Pick a build for ${instance.mcVersion}.`,
        )
      }
      const buildLoaders = (version.loaders ?? []).map((value) => value.toLowerCase())
      if (instance.loader !== 'vanilla' && buildLoaders.length > 0) {
        const accepted = instance.loader === 'quilt' ? ['quilt', 'fabric'] : [instance.loader]
        if (!buildLoaders.some((loader) => accepted.includes(loader))) {
          throw new Error(`That build is for ${buildLoaders.join(' / ')}, not ${instance.loader}.`)
        }
      }
    }

    if (kind === 'mod') {
      const projectLoaders = (project as { loaders?: string[] }).loaders ?? []
      instance = await ensureModLoader(instance, [...projectLoaders, ...(version.loaders ?? [])], send)
    }

    const targetWorld = kind === 'datapack' ? await resolveDatapackWorld(instanceId, world) : undefined
    const dir = contentDir(instanceId, kind, targetWorld)
    fs.mkdirSync(dir, { recursive: true })
    const dest = path.join(dir, file.filename)

    const download = startDownload({
      kind: 'content',
      title: `Installing ${project.title}`,
      detail: `${instance.name} · ${file.filename}`,
      instanceId,
      imageUrl: project.icon_url ?? undefined,
    })
    const total = file.size || 0
    let received = 0
    let lastReport = 0
    const report = (force = false) => {
      const now = Date.now()
      if (!force && now - lastReport < 150) return
      lastReport = now
      const bytesTotal = total || 1
      const current = total ? Math.min(received, total) : 0
      const detail = total ? `${formatBytes(current)} / ${formatBytes(total)}` : file.filename
      updateDownload(download.id, { stage: `Downloading ${project.title}`, detail, current, total: bytesTotal })
      event.sender.send('install:progress', {
        instanceId,
        stage: `Downloading ${project.title}`,
        detail,
        current,
        total: bytesTotal,
        at: Date.now(),
      })
    }

    report(true)

    try {
      await downloadFile(file.url, dest, {
        skipExisting: false,
        onBytes: (bytes) => {
          received += bytes
          report()
        },
      })
      report(true)
      const size = fs.existsSync(dest) ? fs.statSync(dest).size : file.size

      const entry: InstalledContent = {
        file: file.filename,
        projectId: project.id,
        versionId: version.id,
        iconUrl: project.icon_url ?? undefined,
        kind,
        enabled: true,
        installedAt: Date.now(),
        size,
        title: project.title,
        versionName: version.version_number || version.name,
        author: undefined,
        provider: 'modrinth',
        world: targetWorld,
        ...modrinthFields(version, kind),
      }
      recordContent(instanceId, entry)
      if (kind === 'resourcepack') addResourcePack(instanceId, file.filename)
      finishDownload(download.id, 'done')
      send({ stage: 'Done', detail: file.filename, current: 1, total: 1 })
      return entry
    } catch (err: any) {
      send({ stage: 'Error', detail: err?.message ?? 'Install failed', current: 0, total: 1 })
      finishDownload(download.id, 'failed', err?.message ?? 'Install failed')
      throw err
    }
  })

  ipcMain.handle('content:toggle', (_e, instanceId: string, file: string, world?: string) =>
    toggleContent(instanceId, file, world),
  )
  ipcMain.handle('content:remove', (_e, instanceId: string, file: string, world?: string) =>
    removeContent(instanceId, file, world),
  )

  ipcMain.handle('content:update', async (_e, instanceId: string, file: string) => {
    const instance = getInstance(instanceId)
    if (!instance) throw new Error('Instance not found.')
    const entry = readMeta(instanceId).content.find((c) => c.file === file)
    if (!entry) throw new Error('That file is no longer tracked.')

    const download = startDownload({
      kind: 'update',
      title: `Updating ${entry.title}`,
      detail: instance.name,
      instanceId,
      imageUrl: entry.iconUrl,
    })

    try {
      let fileName = entry.file
      let versionName = entry.versionName
      let versionId = entry.versionId
      let fileId = entry.fileId
      let fields: ContentCompatibilityFields = {}

      if (entry.provider === 'curseforge' && entry.projectId) {
        const files = await getModFiles(Number(entry.projectId), {
          gameVersion: instance.mcVersion,
          loader: entry.kind === 'mod' && instance.loader !== 'vanilla' ? instance.loader : undefined,
        })
        const next = files.find((f) => String(f.id) !== String(entry.fileId))
        if (!next) throw new Error('Already up to date.')
        fileName = next.fileName
        versionName = next.displayName
        versionId = String(next.id)
        fileId = String(next.id)
        fields = curseforgeFields(next, entry.kind)
        const url = await fileDownloadUrl(Number(entry.projectId), next)
        const dir = contentDir(instanceId, entry.kind, entry.world)
        fs.mkdirSync(dir, { recursive: true })
        await fetch(url, { headers: { 'User-Agent': UA } })
          .then(async (res) => {
            if (!res.ok) throw new Error(`Download failed (${res.status}).`)
            fs.writeFileSync(path.join(dir, fileName), Buffer.from(await res.arrayBuffer()))
          })
      } else {
        const versions = await getVersions(entry.projectId, {
          mcVersion: instance.mcVersion,
          loader: entry.kind === 'mod' && instance.loader !== 'vanilla' ? instance.loader : undefined,
        })
        const next = versions[0]
        if (!next) throw new Error('No compatible build for this instance.')
        if (next.id === entry.versionId) throw new Error('Already up to date.')
        const primary = pickPrimaryFile(next)
        if (!primary) throw new Error('That version has no downloadable file.')
        fileName = primary.filename
        versionName = next.version_number || next.name
        versionId = next.id
        fields = modrinthFields(next, entry.kind)
        const dir = contentDir(instanceId, entry.kind, entry.world)
        fs.mkdirSync(dir, { recursive: true })
        const res = await fetch(primary.url, { headers: { 'User-Agent': UA } })
        if (!res.ok) throw new Error(`Download failed (${res.status}).`)
        fs.writeFileSync(path.join(dir, fileName), Buffer.from(await res.arrayBuffer()))
      }

      if (fileName !== entry.file) {
        const dir = contentDir(instanceId, entry.kind, entry.world)
        fs.rmSync(path.join(dir, entry.file), { force: true })
        fs.rmSync(path.join(dir, `${entry.file}.disabled`), { force: true })
        removeContentEntry(instanceId, entry.file, entry.world)
      }

      const updated: InstalledContent = {
        ...entry,
        ...fields,
        file: fileName,
        versionId,
        fileId,
        versionName,
        installedAt: Date.now(),
      }
      recordContent(instanceId, updated)
      finishDownload(download.id, 'done')
      return updated
    } catch (err: any) {
      finishDownload(download.id, 'failed', err?.message ?? 'Update failed')
      throw err
    }
  })

  ipcMain.handle('content:checkUpdates', async (_e, instanceId: string) => {
    const instance = getInstance(instanceId)
    if (!instance) return []
    const list = listContent(instanceId)
    const updates: { file: string; latest: string; current: string }[] = []

    for (const entry of list) {
      try {
        if (entry.provider === 'curseforge' && entry.projectId) {
          const files = await getModFiles(Number(entry.projectId), {
            gameVersion: instance.mcVersion,
            loader: entry.kind === 'mod' && instance.loader !== 'vanilla' ? instance.loader : undefined,
          })
          const next = files.find((f) => String(f.id) !== String(entry.fileId))
          if (next) updates.push({ file: entry.file, latest: next.displayName, current: entry.versionName })
        } else if (entry.provider === 'modrinth' && entry.projectId) {
          const versions = await getVersions(entry.projectId, {
            mcVersion: instance.mcVersion,
            loader: entry.kind === 'mod' && instance.loader !== 'vanilla' ? instance.loader : undefined,
          })
          const next = versions[0]
          if (next && next.id !== entry.versionId) {
            updates.push({ file: entry.file, latest: next.version_number || next.name, current: entry.versionName })
          }
        }
      } catch {
        /* skip projects that fail to resolve */
      }
    }
    return updates
  })

  ipcMain.handle('content:openFolder', async (_e, instanceId: string, kind: string) => {
    const dir = contentDir(instanceId, kind as ContentKind)
    fs.mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
    return true
  })

  ipcMain.handle('modpack:install', async (event, projectId: string, versionId: string, name: string, iconUrl?: string) => {
    const project = await getProject(projectId)
    const version = await getVersion(versionId)
    const fileName = version.files.find((f) => f.filename.endsWith('.mrpack'))?.filename ?? version.files[0]?.filename

    const instance = createInstance({
      name: name || project.title,
      mcVersion: version.game_versions[0] ?? '1.20.1',
      loader: 'vanilla',
      iconUrl: iconUrl ?? project.icon_url ?? undefined,
      installed: false,
      modpack: { projectId: project.id, versionId: version.id, title: project.title, provider: 'modrinth' },
    })

    const download = startDownload({
      kind: 'modpack',
      title: `Installing ${project.title}`,
      detail: fileName ?? 'Modrinth modpack',
      instanceId: instance.id,
      imageUrl: project.icon_url ?? undefined,
    })
    const send = (progress: Progress) => {
      event.sender.send('install:progress', { instanceId: instance.id, ...progress, at: Date.now() })
      progressToDownload(download.id, progress)
    }

    try {
      const result = await installMrpack(instance.id, projectId, versionId, send)
      updateInstance(instance.id, {
        mcVersion: result.mcVersion,
        loader: result.loader as any,
        loaderVersion: result.loaderVersion,
        installed: false,
      })
      enableBundledResourcePacks(instance.id)
      send({ stage: 'Done', detail: fileName ?? 'Modpack ready', current: 1, total: 1 })
      finishDownload(download.id, 'done')
      return getInstance(instance.id)
    } catch (err: any) {
      send({ stage: 'Error', detail: err?.message ?? 'Modpack install failed', current: 0, total: 1 })
      finishDownload(download.id, 'failed', err?.message ?? 'Modpack install failed')
      throw err
    }
  })

  /* ------------------------------------------------------------ curseforge */

  ipcMain.handle('curseforge:status', () => curseforgeStatus())
  ipcMain.handle('curseforge:search', (_e, params: any) => searchMods(params))
  ipcMain.handle('curseforge:mod', (_e, id: number) => getMod(Number(id)))
  ipcMain.handle('curseforge:description', (_e, id: number) => getModDescription(Number(id)))
  ipcMain.handle('curseforge:files', (_e, id: number, opts: any) => getModFiles(Number(id), opts ?? {}))
  ipcMain.handle('curseforge:categories', (_e, kind: CfKind) => getCategories(kind))
  ipcMain.handle('curseforge:versions', () => getGameVersions())

  ipcMain.handle('curseforge:install', async (event, instanceId: string, modId: number, fileId: number) => {
    let instance = getInstance(instanceId)
    if (!instance) throw new Error('Instance not found.')
    const [mod, file] = await Promise.all([getMod(Number(modId)), getFile(Number(modId), Number(fileId))])

    const kind = kindForClass(mod.classId)
    if (kind === 'mod') {
      instance = await ensureModLoader(instance, file.gameVersions, (progress) => {
        event.sender.send('install:progress', { instanceId, ...progress, at: Date.now() })
      })
    }
    const targetWorld = kind === 'datapack' ? await resolveDatapackWorld(instanceId) : undefined

    const download = startDownload({
      kind: 'content',
      title: `Installing ${mod.name}`,
      detail: `${instance.name} · ${file.fileName}`,
      instanceId,
      imageUrl: mod.logo,
    })
    try {
      const result = await installCurseForgeContent(
        instanceId,
        mod,
        file,
        (progress) => {
          progressToDownload(download.id, progress)
          event.sender.send('install:progress', { instanceId, ...progress, at: Date.now() })
        },
        targetWorld,
      )
      finishDownload(download.id, 'done')
      const entry = listContent(instanceId).find((c) => c.file === result.file)
      if (!entry) throw new Error('The file was downloaded but could not be registered.')
      event.sender.send('install:progress', {
        instanceId,
        stage: 'Done',
        detail: result.file,
        current: 1,
        total: 1,
        at: Date.now(),
      })
      return entry
    } catch (err: any) {
      event.sender.send('install:progress', {
        instanceId,
        stage: 'Error',
        detail: err?.message ?? 'Install failed',
        current: 0,
        total: 1,
        at: Date.now(),
      })
      finishDownload(download.id, 'failed', err?.message ?? 'Install failed')
      throw err
    }
  })

  ipcMain.handle('curseforge:installPack', async (event, modId: number, fileId: number) => {
    const [mod, file] = await Promise.all([getMod(Number(modId)), getFile(Number(modId), Number(fileId))])
    const instance = createInstance({
      name: mod.name,
      mcVersion: '1.20.1',
      loader: 'vanilla',
      iconUrl: mod.logo,
      installed: false,
      modpack: {
        projectId: String(mod.id),
        versionId: String(file.id),
        title: mod.name,
        iconUrl: mod.logo,
        provider: 'curseforge',
      },
    })
    const download = startDownload({
      kind: 'modpack',
      title: `Installing ${mod.name}`,
      detail: file.fileName,
      instanceId: instance.id,
      imageUrl: mod.logo,
    })
    const send = (progress: Progress) => {
      event.sender.send('install:progress', { instanceId: instance.id, ...progress, at: Date.now() })
      progressToDownload(download.id, progress)
    }
    try {
      const result = await installCurseForgePack(instance.id, mod, file, send)
      updateInstance(instance.id, {
        mcVersion: result.mcVersion,
        loader: result.loader as any,
        loaderVersion: result.loaderVersion,
        installed: false,
      })
      enableBundledResourcePacks(instance.id)
      send({ stage: 'Done', detail: 'Modpack ready', current: 1, total: 1 })
      finishDownload(download.id, 'done')
      return getInstance(instance.id)
    } catch (err: any) {
      send({ stage: 'Error', detail: err?.message ?? 'Modpack install failed', current: 0, total: 1 })
      finishDownload(download.id, 'failed', err?.message ?? 'Modpack install failed')
      throw err
    }
  })

  /* ----------------------------------------------------------------- skins */

  ipcMain.handle('skins:browse', (_e, opts: any) => browseSkins(opts ?? {}))
  ipcMain.handle('skins:player', (_e, name: string) => playerSkin(name))
  ipcMain.handle('skins:favourites', () => listFavourites())
  ipcMain.handle('skins:favourite', (_e, skin: any) => toggleFavourite(skin))
  ipcMain.handle('skins:import', () => importSkin())
  ipcMain.handle('skins:download', (_e, skin: any) => downloadSkin(skin))
  ipcMain.handle('skins:current', () => currentSkin())
  ipcMain.handle('skins:equip', async (_e, skin: any) => {
    const result = await equipSkin(skin)
    return result
  })

  /* -------------------------------------------------------------- accounts */

  ipcMain.handle('accounts:list', () => ({
    accounts: listAccounts(),
    activeId: activeStoredAccount()?.id ?? null,
  }))

  ipcMain.handle('accounts:setActive', async (_e, id: string) => {
    const account = setActiveAccount(id)
    invalidateProfile()
    if (account) {
      setSettings({ username: account.username })
      await syncActiveProfile()
    }
    return account
  })

  ipcMain.handle('accounts:remove', (_e, id: string) => {
    const ok = removeAccount(id)
    const active = activeStoredAccount()
    setSettings({ username: active?.username ?? 'Player' })
    return ok
  })

  ipcMain.handle('accounts:offline', (_e, username: string) => {
    const account = upsertOffline(username.trim() || 'Player')
    setSettings({ username: account.username })
    return account
  })

  ipcMain.handle('accounts:microsoftStart', () => startDeviceFlow())

  ipcMain.handle('accounts:microsoftComplete', async (_e, deviceCode: DeviceCode) => {
    const { profile, refreshToken } = await loginWithMicrosoft(deviceCode, () => {})
    const account = upsertMicrosoft(profile, refreshToken, MICROSOFT_CLIENT_ID)
    setSettings({ username: profile.username })
    await syncActiveProfile()
    invalidateProfile()
    return account
  })

  ipcMain.handle('accounts:refresh', async () => {
    await syncActiveProfile()
    invalidateProfile()
    return { accounts: listAccounts(), activeId: activeStoredAccount()?.id ?? null }
  })

  ipcMain.handle('accounts:profile', (_e, force?: boolean) => activeProfile(Boolean(force)))

  ipcMain.handle('accounts:signOut', () => {
    const active = activeStoredAccount()
    if (active) {
      removeAccount(active.id)
    }
    invalidateProfile()
    const next = activeStoredAccount()
    setSettings({ username: next?.username ?? 'Player' })
    return true
  })

  /* ------------------------------------------------------------- downloads */

  ipcMain.handle('downloads:list', () => listDownloads())
  ipcMain.handle('downloads:cancel', (_e, id: string) => {
    const item: DownloadItem | undefined = listDownloads().find((d) => d.id === id)
    if (item?.instanceId) {
      installs.get(item.instanceId)?.controller.abort()
    }
    return cancelDownload(id)
  })
  ipcMain.handle('downloads:clear', () => clearFinished())

  ipcMain.handle('shell:openExternal', async (_e, url: string) => {
    if (!/^https?:\/\//i.test(url)) return false
    await shell.openExternal(url)
    return true
  })

  /* ---------------------------------------------------------- version meta */

  ipcMain.handle('versions:details', (_e, id: string) => getVersionDetails(id))

  /* --------------------------------------------------------- instance info */

  ipcMain.handle('instance:stats', (_e, id: string) => getInstanceStats(id))

  ipcMain.handle('instance:duplicate', (_e, id: string) => duplicateInstance(id))

  ipcMain.handle('instance:export', async (_e, id: string) => {
    const instance = getInstance(id)
    if (!instance) return null
    const result = await dialog.showSaveDialog({
      title: 'Export instance',
      defaultPath: `${instance.name.replace(/[\\/:*?"<>|]/g, '-')}.zip`,
      filters: [{ name: 'ZIP archive', extensions: ['zip'] }],
    })
    if (result.canceled || !result.filePath) return null
    const AdmZip = (await import('adm-zip')).default
    const zip = new AdmZip()
    zip.addLocalFolder(instanceDir(id))
    zip.writeZip(result.filePath)
    return result.filePath
  })

  ipcMain.handle('instance:openFolder', async (_e, id: string, kind = 'root') => {
    const base = gameDir(id)
    const dirs: Record<string, string> = {
      root: base,
      mods: path.join(base, 'mods'),
      resourcepacks: path.join(base, 'resourcepacks'),
      shaderpacks: path.join(base, 'shaderpacks'),
      saves: path.join(base, 'saves'),
      screenshots: path.join(base, 'screenshots'),
      logs: path.join(base, 'logs'),
      config: path.join(base, 'config'),
      backups: backupsDir(id),
    }
    const target = dirs[kind] ?? base
    fs.mkdirSync(target, { recursive: true })
    await shell.openPath(target)
    return true
  })

  ipcMain.handle('instance:changeLoader', (_e, id: string, patch: { mcVersion?: string; loader?: string; loaderVersion?: string }) => {
    const instance = getInstance(id)
    if (!instance) return null
    return updateInstance(id, {
      mcVersion: patch.mcVersion ?? instance.mcVersion,
      loader: (patch.loader as Instance['loader']) ?? instance.loader,
      loaderVersion: patch.loaderVersion ?? instance.loaderVersion,
      installed: false,
    })
  })

  /* ---------------------------------------------------------------- worlds */

  ipcMain.handle('worlds:list', (_e, id: string) => listWorlds(id))
  ipcMain.handle('worlds:import', (_e, id: string) => importWorld(id))
  ipcMain.handle('worlds:export', (_e, id: string, folder: string) => exportWorld(id, folder))
  ipcMain.handle('worlds:delete', (_e, id: string, folder: string) => deleteWorld(id, folder))
  ipcMain.handle('worlds:open', async (_e, id: string, folder: string) => {
    const dir = path.join(savesDir(id), folder)
    fs.mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
    return true
  })

  /* --------------------------------------------------------------- backups */

  ipcMain.handle('backups:list', (_e, id: string) => listBackups(id))
  ipcMain.handle('backups:create', (_e, id: string, options: CreateBackupOptions) => createBackup(id, options ?? {}))
  ipcMain.handle('backups:restore', (_e, id: string, backupId: string) => restoreBackup(id, backupId))
  ipcMain.handle('backups:delete', (_e, id: string, backupId: string) => deleteBackup(id, backupId))
  ipcMain.handle('backups:open', async (_e, id: string) => {
    const dir = backupsDir(id)
    fs.mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
    return true
  })

  /* ----------------------------------------------------------- screenshots */

  ipcMain.handle('screenshots:list', (_e, id: string) => listScreenshots(id))
  ipcMain.handle('screenshots:delete', (_e, id: string, name: string) => deleteScreenshot(id, name))
  ipcMain.handle('screenshots:open', async (_e, id: string) => {
    const dir = path.join(gameDir(id), 'screenshots')
    fs.mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
    return true
  })

  /* --------------------------------------------------------------- configs */

  ipcMain.handle('configs:list', (_e, id: string) => listConfigs(id))
  ipcMain.handle('configs:read', (_e, id: string, relative: string) => readConfig(id, relative))
  ipcMain.handle('configs:write', (_e, id: string, relative: string, content: string) => writeConfig(id, relative, content))
  ipcMain.handle('configs:open', async (_e, id: string) => {
    const dir = configDir(id)
    fs.mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
    return true
  })

  /* ------------------------------------------------------------------ logs */

  ipcMain.handle('logs:list', (_e, id: string) => listLogs(id))
  ipcMain.handle('logs:read', (_e, id: string, name: string) => readLog(id, name))
  ipcMain.handle('logs:open', async (_e, id: string) => {
    const dir = logsDir(id)
    fs.mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
    return true
  })

  /* --------------------------------------------------- resource pack order */

  ipcMain.handle('resourcepacks:list', (_e, id: string) => resourcePackList(id))
  ipcMain.handle('resourcepacks:order', (_e, id: string, order: string[]) => setResourcePackOrder(id, order))

  /* -------------------------------------------------------- content import */

  ipcMain.handle('content:import', async (_e, id: string, kind: ContentKind, world?: string) => {
    const targetWorld = kind === 'datapack' ? await resolveDatapackWorld(id, world) : undefined
    const dir = contentDir(id, kind, targetWorld)
    fs.mkdirSync(dir, { recursive: true })
    const filters: Record<string, string[]> = {
      mod: ['jar'],
      resourcepack: ['zip'],
      shader: ['zip'],
      datapack: ['zip'],
      world: ['zip'],
    }
    const result = await dialog.showOpenDialog({
      title: 'Import content',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Content', extensions: filters[kind] ?? ['jar', 'zip'] }],
    })
    if (result.canceled) return []

    const imported: InstalledContent[] = []
    for (const source of result.filePaths) {
      const file = path.basename(source)
      const destination = path.join(dir, file)
      fs.copyFileSync(source, destination)
      const entry: InstalledContent = {
        file,
        projectId: '',
        versionId: '',
        title: path.basename(file, path.extname(file)),
        versionName: 'Imported',
        kind,
        enabled: true,
        installedAt: Date.now(),
        size: fs.statSync(source).size,
        provider: 'manual',
        world: targetWorld,
        ...((await readLocalCompatibility(destination, kind)) ?? {}),
      }
      recordContent(id, entry)
      imported.push(entry)
    }

    if (kind === 'resourcepack') {
      for (const entry of imported) addResourcePack(id, entry.file)
    }
    return imported
  })

  ipcMain.handle('debug:paths', () => ({ root: rootDir(), meta: metaDir(), instances: instancesDir() }))

  /* ---------------------------------------------------------------- updates */

  ipcMain.handle('updates:get', () => getUpdateState())
  ipcMain.handle('updates:check', () => checkForUpdates())
  ipcMain.handle('updates:download', () => downloadUpdate())
  ipcMain.handle('updates:install', () => installUpdate())
}

export function activeProcesses() {
  return processes
}
