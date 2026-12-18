import { app, BrowserWindow, ipcMain, net, protocol, session, shell } from 'electron'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { release } from 'node:os'
import { pathToFileURL } from 'node:url'
import type { AppInfo } from '../preload/api.ts'
import { MEDIA_FOLDERS, registerIpc } from './ipc.ts'
import { modelsRoot, registerModels } from './models.ts'
import { registerOllama } from './ollama.ts'
import { registerPodcasts } from './podcasts.ts'
import { registerSeries, serveSeries } from './series.ts'
import { registerReminders, startedHidden } from './reminders.ts'
import { registerVoice } from './voice.ts'
import { appendLog, formatLogLine, protocolHeaders, resolveInside, type LogLevel } from './shared.ts'

// Tests run the app with their own data folder, so they never touch the learner's progress.
if (process.env.TEHNA_USER_DATA) app.setPath('userData', process.env.TEHNA_USER_DATA)

// Tests can feed a WAV file to Chromium as if it were the microphone.
if (process.env.TEHNA_FAKE_MIC) {
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', process.env.TEHNA_FAKE_MIC)
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, codeCache: true },
  },
  { scheme: 'models', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
])

const APP_ORIGIN = 'app://bundle'
const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const isOwnUrl = (url: string) =>
  url.startsWith(`${APP_ORIGIN}/`) || (devUrl !== undefined && url.startsWith(devUrl))

let logDir: string | null = null
export function log(level: LogLevel, scope: string, ...parts: unknown[]): void {
  const line = formatLogLine(level, scope, parts)
  if (level === 'error') console.error(line.trimEnd())
  else console.log(line.trimEnd())
  if (!logDir) return
  try {
    appendLog(logDir, line)
  } catch {
    // The log folder is unwritable (disk full?): the console line above is all we can do.
  }
}

process.on('uncaughtException', (error) => log('error', 'main', error))
process.on('unhandledRejection', (reason) => log('error', 'main', reason))

async function serveFile(root: string, request: Request, kind: 'app' | 'data'): Promise<Response> {
  const { pathname } = new URL(request.url)
  const file = resolveInside(root, pathname === '/' ? '/index.html' : pathname)
  if (!file || !existsSync(file)) return new Response('Introuvable', { status: 404 })
  const response = await net.fetch(pathToFileURL(file).toString())
  // Without Content-Length, transformers.js grows its buffer chunk by chunk: minutes for a model.
  const headers = { ...protocolHeaders(kind, file), 'Content-Length': String(statSync(file).size) }
  return new Response(response.body, { status: response.status, headers })
}

let mainWindow: BrowserWindow | null = null
let reminders: ReturnType<typeof registerReminders> | null = null

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    title: 'Tehna English',
    icon: app.isPackaged ? undefined : join(app.getAppPath(), 'build', 'icon.png'),
    show: false,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })
  mainWindow = win
  win.once('ready-to-show', () => {
    if (!startedHidden) win.show()
  })
  reminders?.attach(win)
  win.on('closed', () => {
    mainWindow = null
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!isOwnUrl(url)) event.preventDefault()
  })
  win.webContents.on('render-process-gone', (_event, details) => log('error', 'renderer', details))
  void win.loadURL(devUrl ?? `${APP_ORIGIN}/index.html`)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    logDir = join(app.getPath('userData'), 'logs')
    mkdirSync(logDir, { recursive: true })
    log('info', 'main', `Tehna English ${app.getVersion()} (Electron ${process.versions.electron})`)

    const rendererRoot = join(import.meta.dirname, '../renderer')
    protocol.handle('app', (request) => serveFile(rendererRoot, request, 'app'))
    // media://local/<folder>/<file>: recordings, voice cache... only from the allowed folders.
    protocol.handle('media', (request) => {
      const folder = new URL(request.url).pathname.split('/')[1]
      if (folder === 'series') return serveSeries(request)
      if (!MEDIA_FOLDERS.includes(folder)) return new Response('Introuvable', { status: 404 })
      return serveFile(app.getPath('userData'), request, 'data')
    })
    // models://local/<repo>/<file>: the downloaded models, read by transformers.js in the workers.
    protocol.handle('models', (request) => serveFile(modelsRoot(), request, 'data'))
    registerIpc()
    registerModels(log)
    registerVoice(log)
    registerOllama(log)
    registerPodcasts(log)
    registerSeries()
    app.setAppUserModelId('com.tehna.english')
    reminders = registerReminders(() => mainWindow, log)

    // Only the app itself may use the microphone, and nothing else.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
      callback(permission === 'media' && isOwnUrl(details.requestingUrl))
    })
    session.defaultSession.setPermissionCheckHandler(
      (_wc, permission, origin) => permission === 'media' && isOwnUrl(`${origin}/`),
    )

    ipcMain.handle(
      'app:info',
      (): AppInfo => ({
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        platform: process.platform,
        arch: process.arch,
        os: release(),
        userData: app.getPath('userData'),
        packaged: app.isPackaged,
        testMode: process.env.TEHNA_FAKE_ENGINES === '1',
        fakeGpuNoise: process.env.TEHNA_FAKE_GPU_NOISE === '1',
      }),
    )
    ipcMain.on('log', (_event, level: LogLevel, scope: string, message: string) => {
      log(level, `renderer:${scope}`, message)
    })

    createWindow()
  })

  app.on('window-all-closed', () => app.quit())
}
