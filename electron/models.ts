import { app, ipcMain, net, type WebContents } from 'electron'
import { existsSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { PackStatus } from '../preload/api.ts'
import { fileUrl, PACK_IDS, PACKS, type PackId } from '../src/engines/models/manifest.ts'
import { downloadFile, sha256File } from './download.ts'
import type { LogLevel } from './shared.ts'

export const modelsRoot = () => join(app.getPath('userData'), 'models')

const sizeOf = (path: string) => (existsSync(path) ? statSync(path).size : 0)

/** Registers the download queue of model packs: one pack at a time, progress pushed to the windows. */
export function registerModels(log: (level: LogLevel, scope: string, ...parts: unknown[]) => void): void {
  const root = modelsRoot()
  const errors = new Map<PackId, string>()
  const queue: PackId[] = []
  const listeners = new Set<WebContents>()
  let running = false
  let lastPush = 0

  function status(id: PackId): PackStatus {
    const pack = PACKS[id]
    let done = 0
    let complete = true
    for (const file of pack.files) {
      const target = join(root, pack.repo, file.path)
      const finished = sizeOf(target) === file.size
      complete &&= finished
      done += finished ? file.size : Math.min(sizeOf(`${target}.part`), file.size)
    }
    const total = pack.files.reduce((sum, file) => sum + file.size, 0)
    const state = complete ? 'ready' : queue[0] === id && running ? 'downloading' : queue.includes(id) ? 'queued' : errors.has(id) ? 'error' : 'missing'
    return { id, label: pack.label, total, done, state, error: errors.get(id) ?? null }
  }

  function push(id: PackId, force = false) {
    const now = Date.now()
    if (!force && now - lastPush < 300) return
    lastPush = now
    const value = status(id)
    for (const contents of listeners) if (!contents.isDestroyed()) contents.send('models:progress', value)
  }

  async function run() {
    if (running) return
    running = true
    while (queue.length) {
      const id = queue[0]
      const pack = PACKS[id]
      errors.delete(id)
      push(id, true)
      try {
        for (const file of pack.files) {
          await downloadFile(
            (url, init) => net.fetch(url, init),
            fileUrl(pack, file),
            join(root, pack.repo, file.path),
            file.size,
            () => push(id),
            { sha256: file.sha256 },
          )
        }
        log('info', 'models', `${id} prêt`)
      } catch (error) {
        errors.set(id, String(error))
        log('warn', 'models', `${id} : ${String(error)}`)
      }
      queue.shift()
      push(id, true)
    }
    running = false
  }

  ipcMain.handle('models:status', (event) => {
    listeners.add(event.sender)
    return PACK_IDS.map(status)
  })

  ipcMain.handle('models:download', (event, ids: PackId[]) => {
    listeners.add(event.sender)
    for (const id of ids) {
      if (PACKS[id] && !queue.includes(id) && status(id).state !== 'ready') queue.push(id)
    }
    void run()
    return ids.map(status)
  })

  // A damaged model with the right size passes the size check: its files are deleted and fetched again.
  ipcMain.handle('models:redownload', (event, ids: PackId[]) => {
    listeners.add(event.sender)
    for (const id of ids) {
      const pack = PACKS[id]
      if (!pack || queue.includes(id)) continue
      for (const file of pack.files) {
        const target = join(root, pack.repo, file.path)
        rmSync(target, { force: true })
        rmSync(`${target}.part`, { force: true })
      }
      queue.push(id)
    }
    void run()
    return ids.map(status)
  })

  // A model that does not load: its hashes are checked, a damaged file is deleted and fetched again.
  // True when something was damaged.
  ipcMain.handle('models:verify', async (event, ids: PackId[]) => {
    listeners.add(event.sender)
    let damaged = false
    for (const id of ids) {
      const pack = PACKS[id]
      if (!pack || queue.includes(id)) continue
      let bad = false
      for (const file of pack.files) {
        const target = join(root, pack.repo, file.path)
        if (!file.sha256 || !existsSync(target) || (await sha256File(target)) === file.sha256) continue
        log('warn', 'models', `${id} : ${file.path} abîmé, nouveau téléchargement`)
        rmSync(target, { force: true })
        bad = true
      }
      // Only a damaged pack downloads again here; a missing one waits for the learner (or the app).
      if (bad) queue.push(id)
      damaged ||= bad
    }
    void run()
    return damaged
  })
}
