import { app, ipcMain, net, shell } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { ChatRequest, ChatResult, InstallProgress, JsonRequest, OllamaStatus } from '../preload/api.ts'
import { installOllama } from './ollama-install.ts'
import { ndjson, type LogLevel } from './shared.ts'

// Ollama runs locally on the learner's PC. The main process talks to it (no CORS, no internet).
const BASE = 'http://127.0.0.1:11434'
const KEEP_ALIVE = '15m'

// Tests: TEHNA_FAKE_LLM=1 answers like a tutor without any model; test mode alone acts as if
// Ollama were stopped, so the steps use their versions without the tutor.
const FAKE = process.env.TEHNA_FAKE_LLM === '1'
const OFF = process.env.TEHNA_FAKE_ENGINES === '1' && !FAKE
// TEHNA_FAKE_OLLAMA_INSTALL=1: Ollama starts missing, then « Installer Ollama » and the tutor's
// download pretend to work (null = not installed yet), so an e2e test can follow it all to 100 %.
const FAKE_INSTALL = process.env.TEHNA_FAKE_OLLAMA_INSTALL === '1'
let fakeModels: string[] | null = null
let fakeCalls = 0

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function fakeInstall(onProgress: (progress: InstallProgress) => void): Promise<void> {
  const total = 2e9
  for (const done of [0, total / 2, total]) {
    onProgress({ phase: 'download', done, total })
    await wait(200)
  }
  for (const phase of ['check', 'install', 'start'] as const) {
    onProgress({ phase, done: total, total })
    await wait(200)
  }
  fakeModels = []
}

/** A valid answer for each tutor schema; every fourth call is broken JSON, to test the retry. */
function fakeJson(format: unknown): string {
  fakeCalls++
  if (fakeCalls % 4 === 0) return '{"oops": '
  const keys = Object.keys((format as { properties?: object })?.properties ?? {})
  const pair = (en: string, fr: string) => ({ en, fr })
  if (keys.includes('understood'))
    return JSON.stringify({
      understood: true,
      on_topic: true,
      spoke_french: false,
      correction: fakeCalls % 2 ? { said: 'I want coffee', better: "I'd like a coffee, please.", explain_fr: '« I’d like » est plus poli.', category: 'word_choice' } : null,
      better: "I'd like a coffee, please.",
      error_pattern: 'polite_request',
      new_words: [],
    })
  if (keys.includes('easy')) return JSON.stringify({ easy: pair('Yes, please.', 'Oui, s’il te plaît.'), medium: pair('A coffee, please.', 'Un café, s’il te plaît.'), bonus: pair("I'd like a big coffee, please.", 'Je voudrais un grand café, s’il te plaît.') })
  if (keys.includes('summary_fr'))
    return JSON.stringify({
      summary_fr: 'Tu as bien parlé. Tu as atteint ton objectif.',
      strengths_fr: ['Tu réponds vite.', 'Tu poses des questions.'],
      to_work_fr: [{ point_fr: 'Dis « I’d like » pour demander poliment.', error_pattern: 'polite_request' }],
      words_to_learn: [{ en: "I'd like", fr: 'je voudrais', example_en: "I'd like a coffee, please." }],
      criteria_met: [true, true, true, true, true],
    })
  if (keys.includes('text_en')) return JSON.stringify({ text_en: "Hey! It's Jess. What did you eat today?", text_fr: 'Salut ! C’est Jess. Tu as mangé quoi aujourd’hui ?' })
  if (keys.includes('acceptable')) return JSON.stringify({ acceptable: true, better: '', explain_fr: '' })
  return '{}'
}

const installDir = () => join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama')

async function getJson<T>(path: string, timeoutMs = 2000): Promise<T> {
  const response = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`Ollama ${path} : HTTP ${response.status}`)
  return (await response.json()) as T
}

async function post(path: string, body: object, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body), signal })
  if (!response.ok) throw new Error(`Ollama ${path} : HTTP ${response.status} ${await response.text()}`)
  return response
}

const APP_EXE = 'ollama app.exe'

/**
 * Starts the Ollama tray app without its window, or its server alone; false when Ollama is not
 * installed. `--hide --fast-startup` is what Ollama's own CLI uses: no window, and no pending update
 * installed now (its installer would show up and keep the server down for a minute).
 */
function startOllama(): boolean {
  const trayApp = join(installDir(), APP_EXE)
  const cli = join(installDir(), 'ollama.exe')
  const [command, args] = existsSync(trayApp) ? [trayApp, ['--hide', '--fast-startup']] : existsSync(cli) ? [cli, ['serve']] : [null, []]
  if (!command) return false
  spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  return true
}

/** Closes the Ollama app, its server and runners (taskkill /t), then waits a little for the port. */
function closeOllamaApp(): Promise<void> {
  return new Promise((resolve) => {
    execFile('taskkill', ['/im', APP_EXE, '/t', '/f'], { windowsHide: true }, () => setTimeout(resolve, 1500))
  })
}

export function registerOllama(log: (level: LogLevel, scope: string, ...parts: unknown[]) => void): void {
  const running = new Map<string, AbortController>()
  let installing: Promise<void> | null = null

  ipcMain.handle('ollama:status', async (): Promise<OllamaStatus> => {
    if (FAKE) return { installed: true, running: true, version: 'fake', models: ['fake'] }
    if (FAKE_INSTALL)
      return fakeModels
        ? { installed: true, running: true, version: 'fake', models: fakeModels }
        : { installed: false, running: false, version: null, models: [] }
    if (OFF) return { installed: false, running: false, version: null, models: [] }
    const installed = existsSync(join(installDir(), 'ollama.exe'))
    try {
      const { version } = await getJson<{ version: string }>('/api/version')
      const { models } = await getJson<{ models: { name: string }[] }>('/api/tags')
      return { installed: true, running: true, version, models: models.map((model) => model.name) }
    } catch {
      return { installed, running: false, version: null, models: [] }
    }
  })

  ipcMain.handle('ollama:start', () => startOllama())

  // One installation at a time: a second click waits for the first one.
  ipcMain.handle('ollama:install', (event) => {
    let lastPush = 0
    const onProgress = (progress: InstallProgress) => {
      const now = Date.now()
      if (progress.phase === 'download' && progress.done < progress.total && now - lastPush < 300) return
      lastPush = now
      if (!event.sender.isDestroyed()) event.sender.send('ollama:install-progress', progress)
    }
    installing ??= (
      FAKE_INSTALL
        ? fakeInstall(onProgress)
        : installOllama({
            fetchFn: (url, init) => net.fetch(url, init),
            dir: join(app.getPath('userData'), 'downloads'),
            onProgress,
            start: startOllama,
            isRunning: () => getJson('/api/version').then(() => true, () => false),
            closeApp: closeOllamaApp,
          })
    )
      .then(
        () => log('info', 'ollama', 'installé'),
        (error: unknown) => {
          log('warn', 'ollama', `installation : ${String(error)}`)
          throw error
        },
      )
      .finally(() => {
        installing = null
      })
    return installing
  })

  ipcMain.handle('ollama:pull', async (event, model: string) => {
    if (FAKE_INSTALL && fakeModels) {
      for (const completed of [0, 1e9, 2e9]) {
        event.sender.send('ollama:pull-progress', { model, status: 'pulling', completed, total: 2e9 })
        await wait(200)
      }
      fakeModels.push(model)
      return true
    }
    const response = await post('/api/pull', { model, stream: true })
    for await (const line of ndjson<{ status?: string; completed?: number; total?: number; error?: string }>(response.body!)) {
      if (line.error) throw new Error(line.error)
      if (!event.sender.isDestroyed()) {
        event.sender.send('ollama:pull-progress', {
          model,
          status: line.status ?? '',
          completed: line.completed ?? 0,
          total: line.total ?? 0,
        })
      }
    }
    log('info', 'ollama', `${model} téléchargé`)
    return true
  })

  ipcMain.handle('ollama:chat', async (event, request: ChatRequest): Promise<ChatResult> => {
    if (FAKE) {
      const text = 'Nice! Do you want coffee or tea? '
      for (const word of text.split(/(?<= )/)) {
        await new Promise((resolve) => setTimeout(resolve, 10))
        if (!event.sender.isDestroyed()) event.sender.send('ollama:chunk', { id: request.id, delta: word })
      }
      return { text, firstTokenMs: 10, totalMs: 100 }
    }
    const controller = new AbortController()
    running.set(request.id, controller)
    const started = Date.now()
    let firstTokenMs: number | null = null
    let text = ''
    try {
      const response = await post(
        '/api/chat',
        {
          model: request.model,
          messages: request.messages,
          stream: true,
          think: false,
          keep_alive: KEEP_ALIVE,
          options: { temperature: request.temperature },
        },
        controller.signal,
      )
      for await (const line of ndjson<{ message?: { content?: string }; error?: string }>(response.body!)) {
        if (line.error) throw new Error(line.error)
        const delta = line.message?.content ?? ''
        if (!delta) continue
        firstTokenMs ??= Date.now() - started
        text += delta
        if (!event.sender.isDestroyed()) event.sender.send('ollama:chunk', { id: request.id, delta })
      }
      return { text, firstTokenMs, totalMs: Date.now() - started }
    } finally {
      running.delete(request.id)
    }
  })

  ipcMain.handle('ollama:abort', (_event, id: string) => running.get(id)?.abort())

  ipcMain.handle('ollama:json', async (_event, request: JsonRequest): Promise<string> => {
    if (FAKE) return fakeJson(request.format)
    const response = await post(
      '/api/chat',
      {
        model: request.model,
        messages: request.messages,
        stream: false,
        think: false,
        format: request.format,
        keep_alive: KEEP_ALIVE,
        options: { temperature: request.temperature },
      },
      AbortSignal.timeout(120_000),
    )
    const data = (await response.json()) as { message?: { content?: string } }
    return data.message?.content ?? ''
  })

  ipcMain.handle('ollama:open-download', () => shell.openExternal('https://ollama.com/download'))
}
