// Installs Ollama for the learner: downloads the official installer, checks that Ollama Inc. signed
// it, runs it without questions (Ollama installs in the user's account, no admin rights), then
// waits for its server. Windows only. No Electron import, so the unit tests can load it.
import { execFile, spawn } from 'node:child_process'
import { existsSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { InstallProgress } from '../preload/api.ts'
import { downloadFile, type FetchLike } from './download.ts'

// Redirects to the latest release on GitHub (about 2 GB, resumable).
export const SETUP_URL = 'https://ollama.com/download/OllamaSetup.exe'
const PUBLISHER = 'Ollama Inc.'
// Inno Setup: no "Do you want to install" prompt, a progress window only, no message box, no reboot.
export const SETUP_ARGS = ['/SP-', '/SILENT', '/SUPPRESSMSGBOXES', '/NOCANCEL', '/NORESTART']

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const execFileAsync = promisify(execFile)

/** Is this output of readSignature a valid signature by Ollama Inc.? */
export function signedByOllama(output: string): boolean {
  try {
    const { status, signer } = JSON.parse(output) as { status?: unknown; signer?: unknown }
    return status === 'Valid' && signer === PUBLISHER
  } catch {
    return false
  }
}

/** Windows' own Authenticode check, as JSON: {"status":"Valid","signer":"<certificate CN>"}. */
export async function readSignature(file: string): Promise<string> {
  // The path travels in an environment variable, never inside the command text.
  const script =
    '$s = Get-AuthenticodeSignature -LiteralPath $env:TEHNA_SIGNED_FILE; $c = $s.SignerCertificate; ' +
    "ConvertTo-Json -Compress @{ status = [string]$s.Status; signer = $(if ($c) { $c.GetNameInfo('SimpleName', $false) } else { '' }) }"
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, TEHNA_SIGNED_FILE: file },
    windowsHide: true,
  })
  return stdout
}

type Options = {
  fetchFn: FetchLike
  /** Where the installer is downloaded (it is deleted once Ollama is installed). */
  dir: string
  onProgress: (progress: InstallProgress) => void
  /** Starts the Ollama app hidden; false when it cannot be found. */
  start: () => boolean
  isRunning: () => Promise<boolean>
  /** Closes the Ollama app and its server (the window its installer opened). */
  closeApp: () => Promise<void>
}

/**
 * After the installer: Ollama's installer always opens Ollama's window at the end (its [Run] entry,
 * even when silent). Once that server answers, its app is closed and started again hidden. If the
 * installer did not start Ollama within 3 seconds, it is started hidden from here.
 */
export async function startHidden({
  start,
  isRunning,
  closeApp,
  pause = wait,
}: Pick<Options, 'start' | 'isRunning' | 'closeApp'> & { pause?: (ms: number) => Promise<unknown> }): Promise<void> {
  let ours = false
  for (let second = 0; second < 60; second++) {
    if (await isRunning()) {
      if (ours) return
      await closeApp()
      ours = start()
      if (!ours) return
    } else if (second === 3 && !ours) {
      ours = start()
    }
    await pause(1000)
  }
  throw new Error('Ollama est installé mais ne répond pas encore. Redémarre ton PC, puis reviens ici.')
}

export async function installOllama({ fetchFn, dir, onProgress, start, isRunning, closeApp }: Options): Promise<void> {
  if (process.platform !== 'win32') throw new Error('L’installation automatique d’Ollama ne marche que sous Windows.')

  // The size names the file: a newer version never resumes the bytes of an older one.
  const head = await fetchFn(SETUP_URL, { method: 'HEAD' })
  const size = Number(head.headers.get('content-length'))
  if (!head.ok || !size) throw new Error(`Le site d’Ollama ne répond pas (HTTP ${head.status}).`)
  const file = join(dir, `OllamaSetup-${size}.exe`)
  const part = `${file}.part`
  let done = existsSync(file) ? size : existsSync(part) ? statSync(part).size : 0
  onProgress({ phase: 'download', done, total: size })
  await downloadFile(fetchFn, SETUP_URL, file, size, (bytes) => {
    done = Math.min(done + bytes, size)
    onProgress({ phase: 'download', done, total: size })
  })

  onProgress({ phase: 'check', done: size, total: size })
  if (!signedByOllama(await readSignature(file))) {
    rmSync(file, { force: true })
    throw new Error('Le fichier téléchargé n’est pas signé par Ollama : je l’ai supprimé sans l’ouvrir.')
  }

  onProgress({ phase: 'install', done: size, total: size })
  const code = await new Promise<number | null>((resolve, reject) => {
    spawn(file, SETUP_ARGS).on('error', reject).on('exit', resolve)
  })
  if (code !== 0) throw new Error(`L’installateur d’Ollama s’est arrêté avant la fin (code ${code}).`)
  rmSync(file, { force: true })

  onProgress({ phase: 'start', done: size, total: size })
  await startHidden({ start, isRunning, closeApp })
}
