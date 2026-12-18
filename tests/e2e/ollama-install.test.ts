// « Installer Ollama » on the engines screen, with a fake installer (TEHNA_FAKE_OLLAMA_INSTALL=1,
// see electron/ollama.ts): download, check, install, start, then the tutor's model, up to « Prêt ».
// The voice, listening and translation are not downloaded here: « Suivant » must stay locked.
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { fillWelcome, launchApp } from './launch.ts'

const userData = join(process.cwd(), '.cache', `e2e-ollama-install-${Date.now()}`)
mkdirSync(userData, { recursive: true })
afterAll(() => rmSync(userData, { recursive: true, force: true }))
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...baseEnv } = process.env

// Not in test mode (no TEHNA_FAKE_ENGINES): « Suivant » really waits for every engine.
test('one button installs Ollama, the tutor downloads by itself, and « Suivant » still waits for the voice', async () => {
  const app = await launchApp({ ...baseEnv, TEHNA_USER_DATA: userData, TEHNA_FAKE_OLLAMA_INSTALL: '1' })
  try {
    const page = await app.firstWindow()
    await fillWelcome(page)
    await page.getByRole('button', { name: 'Je règle ça plus tard' }).click()
    const box = page.getByRole('heading', { name: 'Le prof a besoin d’Ollama' })
    await box.waitFor()
    const next = page.getByRole('button', { name: 'Suivant' })
    expect(await next.isDisabled()).toBe(true)
    await page.getByText('« Suivant » s’active quand tout est « Prêt ». Garde l’appli ouverte.').waitFor()

    // The old way stays available.
    await page.getByRole('button', { name: 'Je préfère l’installer moi-même' }).click()
    await page.getByRole('button', { name: 'Ouvrir la page d’Ollama' }).waitFor()

    await page.getByRole('button', { name: 'Installer Ollama' }).click()
    await page.getByRole('button', { name: 'Installation en cours…' }).waitFor()
    await expect.poll(() => page.getByTestId('engine-Le prof').getAttribute('data-state'), { timeout: 20_000 }).toBe('ready')
    expect(await box.count()).toBe(0)
    // The tutor alone is not enough: the voice (not downloaded in this test) is still missing.
    expect(await page.getByTestId('engine-La voix').getAttribute('data-state')).not.toBe('ready')
    expect(await next.isDisabled()).toBe(true)
    await page.getByRole('button', { name: /Tout installer/ }).waitFor()
  } finally {
    await app.close()
  }
}, 90_000)
