import { app, BrowserWindow, protocol, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { registerIpc } from './ipc'
import { initUpdates } from './lib/updates'

const isDev = !app.isPackaged
let mainWindow: BrowserWindow | null = null

app.setName('Nebula Launcher')

// The packaged renderer is an ES module bundle. Chromium refuses to load module
// scripts over file:// (they are CORS-checked), so serve dist/ over a real
// origin instead of using loadFile().
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
  {
    scheme: 'nebula-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
])

const RENDERER_ROOT = path.normalize(path.join(__dirname, '..', 'dist'))

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    let host = ''
    let pathname = ''
    try {
      const url = new URL(request.url)
      host = url.host
      pathname = decodeURIComponent(url.pathname)
    } catch {
      return new Response('Bad request', { status: 400 })
    }
    if (host !== 'nebula') return new Response('Not found', { status: 404 })

    const relative = pathname.replace(/^\/+/, '') || 'index.html'
    const filePath = path.normalize(path.join(RENDERER_ROOT, relative))
    if (!filePath.startsWith(RENDERER_ROOT)) return new Response('Forbidden', { status: 403 })

    try {
      const data = await fs.promises.readFile(filePath)
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'content-type': MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
          'cache-control': 'no-cache',
        },
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })

  // Local files inside the launcher data folder (screenshots, world icons).
  protocol.handle('nebula-media', async (request) => {
    try {
      const url = new URL(request.url)
      const target = url.searchParams.get('p')
      if (!target) return new Response('Bad request', { status: 400 })

      const root = path.normalize(app.getPath('userData'))
      const filePath = path.normalize(decodeURIComponent(target))
      if (!filePath.startsWith(root)) return new Response('Forbidden', { status: 403 })
      if (!fs.existsSync(filePath)) return new Response('Not found', { status: 404 })

      const data = await fs.promises.readFile(filePath)
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'content-type': MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
          'cache-control': 'no-cache',
        },
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#0b0a12',
    // Shown immediately: ready-to-show can stay unfired for offscreen/GPU
    // throttled windows, which left the app invisible for seconds.
    show: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0b0a12',
      symbolColor: '#a9a3c2',
      height: 40,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error(`[main] renderer failed to load ${url} — ${code} ${description}`)
  })
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[main] renderer process gone:', details.reason)
  })
  mainWindow.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) console.log(`[renderer] ${message}`)
  })


  // Optional smoke check: NEBULA_DIAG=1 prints what the renderer actually painted.
  mainWindow.webContents.once('did-finish-load', async () => {
    if (!process.env.NEBULA_DIAG) return
    try {
      const summary = await mainWindow?.webContents.executeJavaScript(
        `new Promise((resolve) => {
          const start = Date.now()
          const tick = () => {
            const nav = document.querySelectorAll('.nav-item').length
            if (nav > 0 || Date.now() - start > 5000) {
              resolve(JSON.stringify({
                title: document.title,
                nav,
                heading: document.querySelector('h1')?.textContent?.trim(),
                cards: document.querySelectorAll('.stat, .version-card, .instance-card').length,
                api: typeof window.nebula
              }))
            } else {
              setTimeout(tick, 150)
            }
          }
          tick()
        })`,
      )
      console.log('[diag] renderer DOM:', summary)
    } catch (err) {
      console.error('[diag] renderer check failed:', err)
    }
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDev) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173'
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadURL('app://nebula/index.html')
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  registerAppProtocol()
  registerIpc()
  createWindow()
  initUpdates()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

process.on('uncaughtException', (err) => {
  console.error('[main] uncaught exception:', err)
})
