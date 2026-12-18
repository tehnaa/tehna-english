import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchApp } from './launch.ts'
import { afterAll, expect, test } from 'vitest'
import { encodeWav } from '../../src/engines/audio/wav.ts'

const dir = join(process.cwd(), '.cache', `e2e-phase1-${Date.now()}`)
const userData = join(dir, 'userData')
const fakeMic = join(dir, 'fake-mic.wav')
mkdirSync(userData, { recursive: true })
// Chromium plays this file as if it were the microphone.
const rate = 48000
writeFileSync(
  fakeMic,
  Buffer.from(encodeWav(Float32Array.from({ length: rate * 3 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 220 * i) / rate)), rate)),
)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const { ELECTRON_RUN_AS_NODE: _runAsNode, ...baseEnv } = process.env
// Test mode: no models here, and « Suivant » on the engines screen only opens once they are all ready.
const launch = () =>
  launchApp({ ...baseEnv, TEHNA_USER_DATA: userData, TEHNA_FAKE_MIC: fakeMic, TEHNA_FAKE_ENGINES: '1' })

test('first launch: welcome, microphone test with replay, then the path opens', async () => {
  const app = await launch()
  try {
    const page = await app.firstWindow()
    await page.getByRole('heading', { name: 'Bienvenue !' }).waitFor()
    // No default: « Suivant » waits for a first name and a choice between masculine and feminine.
    const next = page.getByRole('button', { name: 'Suivant' })
    expect(await next.isDisabled()).toBe(true)
    expect(await page.getByRole('radio', { checked: true, name: /Au (masculin|féminin)/ }).count()).toBe(0)
    await page.getByLabel('Comment tu t’appelles ?').fill('Alex')
    await page.getByRole('heading', { name: 'Salut Alex !' }).waitFor()
    expect(await next.isDisabled()).toBe(true)
    await page.getByRole('radio', { name: 'Au féminin' }).click()
    await page.getByRole('radio', { name: '15 min' }).click()
    await next.click()
    await page.getByText('Hello, my name is Alex.').waitFor()

    await page.getByRole('button', { name: 'Appuie pour parler' }).click()
    await page.waitForTimeout(2500)
    await page.getByRole('button', { name: 'Appuie pour arrêter' }).click()
    const replay = page.getByTestId('mic-replay')
    await replay.waitFor()
    expect(Number(await replay.getAttribute('data-duration-ms'))).toBeGreaterThan(1500)
    expect(Number(await replay.getAttribute('data-peak'))).toBeGreaterThan(0.05)
    await page.getByText('Ton micro marche.').waitFor()

    await page.getByRole('button', { name: 'Suivant' }).click()
    await page.getByRole('button', { name: 'Suivant' }).click()
    await page.getByRole('button', { name: 'Commencer l’étape 1' }).click()
    await page.locator('[data-screen="intro"], [data-screen="dialogue"]').first().waitFor()
    expect(page.url()).toContain('#/etape')
  } finally {
    await app.close()
  }
})

test('the data survives a restart', async () => {
  const app = await launch()
  try {
    const page = await app.firstWindow()
    await page.getByText('Étape 1 sur 1 000').waitFor()
    await page.getByRole('button', { name: 'Réglages' }).click()
    await expect.poll(() => page.getByRole('radio', { name: '15 min' }).getAttribute('aria-checked')).toBe('true')
    expect(await page.getByRole('radio', { name: 'Au féminin' }).getAttribute('aria-checked')).toBe('true')
    expect(await page.getByLabel('Prénom').inputValue()).toBe('Alex')
  } finally {
    await app.close()
  }
})
