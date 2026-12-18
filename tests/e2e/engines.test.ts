// Heavy test with the real models (about 1 GB the first time). Run with TEHNA_E2E_ENGINES=1.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { KokoroTTS } from 'kokoro-js'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { describe, expect, test } from 'vitest'
import { encodeWav, resample } from '../../src/engines/audio/wav.ts'
import { fillWelcome } from './launch.ts'

const dir = join(process.cwd(), '.cache', 'e2e-engines')
const userData = join(dir, 'userData')
const fakeMic = join(dir, 'hello-alex.wav')
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...baseEnv } = process.env

/** "Hello, my name is Alex." spoken by Kokoro, padded with silence: Chromium plays it as the microphone. */
async function makeFakeMic() {
  if (existsSync(fakeMic)) return
  mkdirSync(dir, { recursive: true })
  const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' })
  const audio = await tts.generate('Hello, my name is Alex.', { voice: 'am_michael' })
  const speech = resample(audio.audio as Float32Array, audio.sampling_rate, 48_000)
  const padded = new Float32Array(speech.length + 96_000)
  padded.set(speech, 48_000)
  writeFileSync(fakeMic, Buffer.from(encodeWav(padded, 48_000)))
}

/**
 * Starts Ollama from here when it sleeps. Started by the app, it would inherit the pipes Playwright
 * reads the app's output from, and app.close() would wait for Ollama to stop (forever).
 */
async function ensureOllama() {
  const up = () => fetch('http://127.0.0.1:11434/api/version').then(() => true, () => false)
  if (await up()) return
  spawn(join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama app.exe'), ['--hide', '--fast-startup'], { detached: true, stdio: 'ignore' }).unref()
  for (let second = 0; second < 60 && !(await up()); second++) await new Promise((resolve) => setTimeout(resolve, 1000))
}

async function launch(extraEnv: Record<string, string> = {}): Promise<{ app: ElectronApplication; page: Page }> {
  await ensureOllama()
  // TEHNA_E2E_EXE: the packaged app (release/win-unpacked/Tehna English.exe) instead of the code.
  const exe = process.env.TEHNA_E2E_EXE
  const env = { ...baseEnv, TEHNA_USER_DATA: userData, TEHNA_FAKE_MIC: fakeMic, ...extraEnv } as Record<string, string>
  const app = await electron.launch(exe ? { executablePath: exe, env } : { args: ['.'], env })
  return { app, page: await app.firstWindow() }
}

/** Réglages → « Tester la voix »: the message the graphics test leaves. */
async function testVoice(page: Page): Promise<string> {
  await page.evaluate(() => {
    window.location.hash = '#/reglages'
  })
  await page.getByRole('button', { name: 'Tester la voix' }).click()
  const message = page.getByTestId('voice-test')
  await message.waitFor({ timeout: 300_000 })
  return (await message.textContent()) ?? ''
}

/** Clicks a copy button and waits for its text in the clipboard (the text is built asynchronously). */
async function copied(app: ElectronApplication, page: Page, button: string): Promise<string> {
  await app.evaluate(({ clipboard }) => clipboard.writeText(''))
  await page.getByRole('button', { name: button }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText()), { timeout: 30_000 }).not.toBe('')
  return app.evaluate(({ clipboard }) => clipboard.readText())
}

const packStates = (page: Page) =>
  page.evaluate(async () => Object.fromEntries((await window.tehna!.models.status()).map((pack) => [pack.id, pack.state])))

async function runCheck(page: Page, id: string, timeout = 120_000) {
  const row = page.getByTestId(`check-${id}`)
  await row.getByRole('button', { name: 'Tester' }).click()
  await expect.poll(() => row.getAttribute('data-ok'), { timeout }).not.toBeNull()
  const detail = await row.textContent()
  return { ok: (await row.getAttribute('data-ok')) === 'true', detail }
}

describe.skipIf(!process.env.TEHNA_E2E_ENGINES)('engines with the real models', () => {
  test('install, voice ×3, listening, microphone, translation, tutor, report', async () => {
    await makeFakeMic()
    const { app, page } = await launch()
    try {
      const welcome = page.getByRole('heading', { name: 'Bienvenue !' })
      await welcome.or(page.getByRole('button', { name: 'Continuer' })).waitFor()
      if (await welcome.isVisible()) {
        await fillWelcome(page)
        await page.getByRole('button', { name: 'Je règle ça plus tard' }).click()
        // « Tout installer » shows only while something is missing (models kept from an earlier run).
        const installAll = page.getByRole('button', { name: /Tout installer/ })
        const ready = page.getByTestId('engine-Le prof').and(page.locator('[data-state="ready"]'))
        await installAll.or(ready).first().waitFor()
        if (await installAll.isVisible()) await installAll.click()
        // Every pack of this PC's profile must end up ready.
        await expect
          .poll(
            () =>
              page.evaluate(async () => {
                const packs = await window.tehna!.models.status()
                return packs.filter((pack) => pack.state === 'downloading' || pack.state === 'queued').length
              }),
            { timeout: 900_000, interval: 3000 },
          )
          .toBe(0)
        // The tutor is required: « Suivant » waits for its model.
        const next = page.getByRole('button', { name: 'Suivant' })
        await expect.poll(() => next.isEnabled(), { timeout: 900_000, interval: 3000 }).toBe(true)
        await next.click()
        await page.getByRole('button', { name: /Commencer/ }).click()
        await page.locator('[data-screen="intro"], [data-screen="dialogue"]').first().waitFor()
      }
      await page.evaluate(() => {
        window.location.hash = '#/diagnostic'
      })
      await page.getByRole('heading', { name: 'Tout marche ?' }).waitFor()

      const results: Record<string, { ok: boolean; detail: string | null }> = {}
      for (const id of ['voix', 'ecoute', 'traduction', 'prof']) results[id] = await runCheck(page, id)
      console.log(results)
      for (const [id, result] of Object.entries(results)) expect(result.ok, `${id}: ${result.detail}`).toBe(true)

      // The microphone hears the fake "Hello, my name is Alex." and Whisper writes it down.
      await page.getByRole('button', { name: 'Appuie pour parler' }).click()
      await page.waitForTimeout(4500)
      await page.getByRole('button', { name: 'Appuie pour arrêter' }).click()
      const heard = page.getByTestId('mic-heard')
      await expect.poll(async () => (await heard.textContent())?.toLowerCase() ?? '', { timeout: 60_000 }).toMatch(/hello.*my name is/)

      const report = await copied(app, page, 'Copier le rapport')
      expect(report).toContain('voix : OK')
      expect(report).toContain('prof : OK')

      // This PC's card renders the voice cleanly: the graphics test must not raise a false alarm.
      expect(await testVoice(page)).toContain('fait bien parler la voix')
      const info = await copied(app, page, 'Copier les infos de mon PC')
      writeFileSync(join(dir, 'pc-info.txt'), info)
      expect(info).toContain('Test de la carte : voix OK, écoute OK')
      expect(info).not.toMatch(/Users|AppData|@/)
    } finally {
      await app.close()
    }
  }, 1_200_000)

  test('everything still works with the network cut', async () => {
    const { app, page } = await launch()
    const blocked: string[] = []
    try {
      await app.evaluate(({ session }) => {
        session.defaultSession.enableNetworkEmulation({ offline: true })
        session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
          const local = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(details.url)
          callback({ cancel: !local })
        })
      })
      page.on('requestfailed', (request) => blocked.push(request.url()))
      await page.evaluate(() => {
        window.location.hash = '#/diagnostic'
      })
      await page.getByRole('heading', { name: 'Tout marche ?' }).waitFor()
      for (const id of ['voix', 'ecoute', 'traduction', 'prof']) {
        const result = await runCheck(page, id)
        expect(result.ok, `${id} hors ligne : ${result.detail}`).toBe(true)
      }
      expect(blocked.filter((url) => url.startsWith('http'))).toEqual([])
    } finally {
      await app.close()
    }
  }, 600_000)

  test('a card that garbles the voice moves voice and listening to the processor, lessons wait for it', async () => {
    const { app, page } = await launch({ TEHNA_FAKE_GPU_NOISE: '1' })
    try {
      expect(await testVoice(page)).toContain('déforme la voix et l’écoute')
      // The lesson waits for the processor's models, then opens by itself.
      await page.evaluate(() => {
        window.location.hash = '#/etape'
      })
      const lesson = page.locator('[data-screen]').first()
      await page.getByTestId('engines-gate').or(lesson).first().waitFor()
      await lesson.waitFor({ timeout: 900_000 })
      const states = await packStates(page)
      expect([states['kokoro-fp32'], states['whisper-base-q8']]).toEqual(['ready', 'ready'])

      await page.evaluate(() => {
        window.location.hash = '#/diagnostic'
      })
      for (const id of ['voix', 'ecoute']) {
        const result = await runCheck(page, id)
        expect(result.ok, `${id} sur le processeur : ${result.detail}`).toBe(true)
      }
      const report = await copied(app, page, 'Copier le rapport')
      expect(report).toContain('Voix : kokoro-fp32 sur processeur (moteur natif)')
      // The voice really ran on the native engine (not the WASM fallback), faster than speech.
      const speed = /Vitesse de la voix : ([\d,]+) × la durée de la phrase, moteur natif/.exec(report)
      expect(speed, report).not.toBeNull()
      expect(Number(speed![1].replace(',', '.'))).toBeLessThan(1)
      expect(report).toContain('Écoute : whisper-base-q8 sur processeur')
    } finally {
      await app.close()
    }

    // Back to the real card: the next test finds it on the graphics card again.
    const again = await launch()
    try {
      expect(await testVoice(again.page)).toContain('fait bien parler la voix')
    } finally {
      await again.app.close()
    }
  }, 1_800_000)
})
