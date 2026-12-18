import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { installOllama, readSignature, signedByOllama, startHidden } from '../../electron/ollama-install.ts'

const windows = process.platform === 'win32'
const installed = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama.exe')
const dir = mkdtempSync(join(process.cwd(), 'node_modules', '.tmp-ollama-install-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the Ollama installer', () => {
  it('is trusted only with a valid signature by Ollama Inc.', () => {
    expect(signedByOllama('{"status":"Valid","signer":"Ollama Inc."}')).toBe(true)
    expect(signedByOllama('{"status":"HashMismatch","signer":"Ollama Inc."}')).toBe(false)
    expect(signedByOllama('{"status":"Valid","signer":"Someone Else Inc."}')).toBe(false)
    expect(signedByOllama('{"status":"NotSigned","signer":""}')).toBe(false)
    expect(signedByOllama('')).toBe(false)
  })

  it.skipIf(!windows || !existsSync(installed))('reads the real signature of an installed Ollama', async () => {
    expect(signedByOllama(await readSignature(installed))).toBe(true)
  })

  it.skipIf(!windows)('deletes an unsigned download without running it', async () => {
    const fake = Buffer.from('MZ not really an installer')
    const fetchFn = async (_url: string, init?: { method?: string }) =>
      new Response(init?.method === 'HEAD' ? null : fake, { headers: { 'content-length': String(fake.length) } })
    const phases: string[] = []
    let started = false
    await expect(
      installOllama({
        fetchFn,
        dir,
        onProgress: ({ phase }) => phases.push(phase),
        start: () => (started = true),
        isRunning: async () => true,
        closeApp: async () => {},
      }),
    ).rejects.toThrow(/pas signé par Ollama/)
    expect(phases).not.toContain('install')
    expect(started).toBe(false)
    expect(readdirSync(dir)).toEqual([])
  })

  it('closes the window the installer opened and starts Ollama again hidden', async () => {
    // The installer's Ollama answers from the second second; after closeApp, the hidden one a second later.
    let tick = 0
    let up: number | null = 1
    const calls: string[] = []
    await startHidden({
      isRunning: async () => up !== null && tick >= up,
      closeApp: async () => {
        calls.push('close')
        up = null
      },
      start: () => {
        calls.push('start')
        up = tick + 1
        return true
      },
      pause: async () => tick++,
    })
    expect(calls).toEqual(['close', 'start'])
  })

  it('starts Ollama hidden when the installer did not, and never closes it', async () => {
    let tick = 0
    let up: number | null = null
    const calls: string[] = []
    await startHidden({
      isRunning: async () => up !== null && tick >= up,
      closeApp: async () => {
        calls.push('close')
      },
      start: () => {
        calls.push('start')
        up = tick + 2
        return true
      },
      pause: async () => tick++,
    })
    expect(calls).toEqual(['start'])
  })
})
