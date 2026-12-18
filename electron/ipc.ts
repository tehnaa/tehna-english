import { app, BrowserWindow, clipboard, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { cpus, totalmem } from 'node:os'
import { join } from 'node:path'
import type { Hardware, MediaFolder } from '../preload/api.ts'
import { backupsToPrune, cacheToPrune, localDateKey, parseVramGB } from './shared.ts'

export const MEDIA_FOLDERS: readonly string[] = ['recordings', 'audio-cache', 'voice-notes', 'podcasts'] satisfies MediaFolder[]
const SAFE_NAME = /^[\w-]{1,100}\.(wav|mp3|m4a|ogg|webm|json)$/
const CACHE_KEY = /^[0-9a-f]{64}$/
const AUDIO_CACHE_LIMIT = 1024 ** 3
const MAX_IMPORT_BYTES = 500 * 1024 * 1024
const KEEP_BACKUPS = 8
const BACKUP_FILTERS = [{ name: 'Sauvegarde Tehna English', extensions: ['json'] }]

const windowOf = (event: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(event.sender)

let recordWrites = 0

/** The learner's recordings: the newest files are kept, the oldest go (a year of practice stays small). */
function keepNewest(dir: string, keep: number) {
  const files = readdirSync(dir)
    .map((name) => ({ name, at: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at)
  for (const file of files.slice(keep)) rmSync(join(dir, file.name), { force: true })
}

export function registerIpc(): void {
  const userData = app.getPath('userData')
  const backupDir = join(userData, 'backups')
  const cacheDir = join(userData, 'audio-cache')
  let cacheWrites = 0

  function pruneAudioCache() {
    const files = readdirSync(cacheDir).map((name) => {
      const stats = statSync(join(cacheDir, name))
      return { name, size: stats.size, mtimeMs: stats.mtimeMs }
    })
    for (const name of cacheToPrune(files, AUDIO_CACHE_LIMIT)) rmSync(join(cacheDir, name), { force: true })
  }

  ipcMain.handle('files:write', (_event, folder: MediaFolder, name: string, data: ArrayBuffer) => {
    if (!MEDIA_FOLDERS.includes(folder) || !SAFE_NAME.test(name)) throw new Error(`Fichier refusé : ${folder}/${name}`)
    const dir = join(userData, folder)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name), Buffer.from(data))
    if (folder === 'audio-cache' && ++cacheWrites % 50 === 0) pruneAudioCache()
    if ((folder === 'recordings' || folder === 'voice-notes') && ++recordWrites % 50 === 0) keepNewest(dir, 500)
    return `media://local/${folder}/${name}`
  })

  // Touching the file keeps the sentences heard often at the young end of the cache.
  ipcMain.handle('audio-cache:get', (_event, key: string) => {
    if (!CACHE_KEY.test(key)) return null
    const file = join(cacheDir, `${key}.wav`)
    if (!existsSync(file)) return null
    const now = new Date()
    utimesSync(file, now, now)
    return `media://local/audio-cache/${key}.wav`
  })

  ipcMain.handle('audio-cache:clear', () => rmSync(cacheDir, { recursive: true, force: true }))

  // Video memory: Windows keeps the exact size of each card in the registry (section 5).
  let vramGB: number | null | undefined
  const videoMemory = () => {
    if (vramGB !== undefined) return vramGB
    try {
      const key = String.raw`HKLM\SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}`
      vramGB = parseVramGB(execFileSync('reg', ['query', key, '/s', '/v', 'HardwareInformation.qwMemorySize'], { encoding: 'utf8', timeout: 3000, windowsHide: true }))
    } catch {
      vramGB = null
    }
    return vramGB
  }

  ipcMain.handle('system:hardware', (): Hardware => {
    const disk = statfsSync(userData)
    return {
      vramGB: videoMemory(),
      ramGB: totalmem() / 1024 ** 3,
      cpu: cpus()[0]?.model.trim() ?? '',
      threads: cpus().length,
      freeDiskBytes: disk.bavail * disk.bsize,
    }
  })

  ipcMain.handle('system:copy', (_event, text: string) => clipboard.writeText(text))

  ipcMain.handle('backup:last-auto', () => {
    if (!existsSync(backupDir)) return null
    const times = readdirSync(backupDir)
      .filter((name) => name.startsWith('backup-'))
      .map((name) => statSync(join(backupDir, name)).mtimeMs)
    return times.length ? Math.max(...times) : null
  })

  ipcMain.handle('backup:write-auto', (_event, json: string) => {
    mkdirSync(backupDir, { recursive: true })
    const file = join(backupDir, `backup-${localDateKey(new Date())}.json`)
    writeFileSync(file, json)
    for (const old of backupsToPrune(readdirSync(backupDir), KEEP_BACKUPS)) rmSync(join(backupDir, old), { force: true })
    return file
  })

  ipcMain.handle('backup:export', async (event, json: string) => {
    const win = windowOf(event)
    const options = {
      title: 'Exporter mes progrès',
      defaultPath: join(app.getPath('documents'), `tehna-english-${localDateKey(new Date())}.json`),
      filters: BACKUP_FILTERS,
    }
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return null
    writeFileSync(result.filePath, json)
    return result.filePath
  })

  ipcMain.handle('backup:import', async (event) => {
    const win = windowOf(event)
    const options = { title: 'Importer une sauvegarde', filters: BACKUP_FILTERS, properties: ['openFile' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const file = result.filePaths[0]
    if (result.canceled || !file) return null
    if (statSync(file).size > MAX_IMPORT_BYTES) throw new Error('Fichier trop gros pour être une sauvegarde')
    return readFileSync(file, 'utf8')
  })
}
