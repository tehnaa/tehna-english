import { ipcMain, utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'node:path'
import { modelsRoot } from './models.ts'
import type { LogLevel } from './shared.ts'

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }

/** The native voice (electron/voice-host.ts), started on first use and again after a crash. */
export function registerVoice(log: (level: LogLevel, scope: string, ...parts: unknown[]) => void): void {
  let host: UtilityProcess | null = null
  const pending = new Map<number, Pending>()
  let nextId = 1

  const failAll = (error: Error) => {
    for (const request of pending.values()) request.reject(error)
    pending.clear()
  }

  const start = (): UtilityProcess => {
    if (host) return host
    const voices = join(import.meta.dirname, '../renderer/voices')
    const child = utilityProcess.fork(join(import.meta.dirname, 'voice-host.js'), [modelsRoot(), voices], { serviceName: 'Tehna English voice' })
    child.on('message', ({ id, result, error }: { id: number; result?: unknown; error?: string }) => {
      const request = pending.get(id)
      if (!request) return
      pending.delete(id)
      if (error === undefined) request.resolve(result)
      else request.reject(new Error(error))
    })
    child.on('exit', (code) => {
      if (host === child) host = null
      if (code !== 0) log('warn', 'voice', `voix native arrêtée (code ${code})`)
      failAll(new Error('Voix native arrêtée'))
    })
    host = child
    return child
  }

  const call = (message: Record<string, unknown>) =>
    new Promise((resolve, reject) => {
      const id = nextId++
      pending.set(id, { resolve, reject })
      start().postMessage({ id, ...message })
    })

  ipcMain.handle('voice:load', () => call({ type: 'load' }))
  ipcMain.handle('voice:speak', (_event, request: { text: string; voice: string; speed: number }) => call({ type: 'speak', ...request }))
  ipcMain.handle('voice:stop', () => {
    host?.kill()
    host = null
  })
}
