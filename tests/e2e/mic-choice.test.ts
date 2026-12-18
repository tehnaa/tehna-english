// Choice of the microphone (Chromium's fake microphones play a test sound): the list, the level
// meter that moves, the choice kept after a restart, and an unplugged microphone that gives way
// to Windows' default one, so a recording still works.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright'
import { afterAll, expect, test } from 'vitest'
import { encodeWav } from '../../src/engines/audio/wav.ts'
import { fillWelcome, launchApp } from './launch.ts'

const dir = join(process.cwd(), '.cache', `e2e-mic-${Date.now()}`)
const userData = join(dir, 'userData')
const fakeMic = join(dir, 'fake-mic.wav')
mkdirSync(userData, { recursive: true })
const rate = 48000
writeFileSync(fakeMic, Buffer.from(encodeWav(Float32Array.from({ length: rate * 3 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 220 * i) / rate)), rate)))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const { ELECTRON_RUN_AS_NODE: _runAsNode, ...baseEnv } = process.env
// Test mode: no models here, and « Suivant » on the engines screen only opens once they are all ready.
const launch = () => launchApp({ ...baseEnv, TEHNA_USER_DATA: userData, TEHNA_FAKE_MIC: fakeMic, TEHNA_FAKE_ENGINES: '1' })

const savedMic = (page: Page) =>
  page.evaluate(async () => {
    const database: IDBDatabase = await new Promise((resolve) => {
      const request = indexedDB.open('tehna-english')
      request.onsuccess = () => resolve(request.result)
    })
    const row: { value: string | null } | undefined = await new Promise((resolve) => {
      const request = database.transaction('settings').objectStore('settings').get('micDeviceId')
      request.onsuccess = () => resolve(request.result)
    })
    database.close()
    return row?.value ?? null
  })

async function record(page: Page) {
  await page.getByRole('button', { name: 'Appuie pour parler' }).click()
  await page.waitForTimeout(1800)
  await page.getByRole('button', { name: 'Appuie pour arrêter' }).click()
  const replay = page.getByTestId('mic-replay')
  await replay.waitFor()
  return Number(await replay.getAttribute('data-duration-ms'))
}

test('the list, the meter, the choice kept after a restart', async () => {
  let app: ElectronApplication = await launch()
  try {
    let page = await app.firstWindow()
    await fillWelcome(page)
    await page.getByRole('heading', { name: 'On teste ton micro' }).waitFor()

    const select = page.getByRole('combobox', { name: 'Ton micro' })
    await expect.poll(() => select.locator('option').count()).toBeGreaterThanOrEqual(3) // Windows default + 2 fake mics
    expect(await select.locator('option').first().innerText()).toBe('Micro par défaut de Windows')
    // The meter moves with the sound of the microphone.
    await expect.poll(async () => Number(await page.getByTestId('mic-meter').getAttribute('data-level')), { timeout: 10_000 }).toBeGreaterThan(5)

    const second = await select.locator('option').nth(2).getAttribute('value')
    await select.selectOption(second!)
    await expect.poll(() => savedMic(page)).toBe(second)
    await expect.poll(async () => Number(await page.getByTestId('mic-meter').getAttribute('data-level')), { timeout: 10_000 }).toBeGreaterThan(5)
    expect(await record(page)).toBeGreaterThan(1000)
    // Finish the first launch: the other screens open only after it.
    await page.getByRole('button', { name: 'Suivant' }).click()
    await page.getByRole('button', { name: 'Suivant' }).click()
    await page.getByRole('button', { name: /Commencer/ }).click()
    await page.locator('[data-screen="intro"], [data-screen="dialogue"]').first().waitFor()
    await app.close()

    // The choice is still there after a restart, in Réglages.
    app = await launch()
    page = await app.firstWindow()
    await page.getByRole('button', { name: 'Réglages' }).waitFor()
    await page.evaluate(() => (window.location.hash = '#/reglages'))
    await page.getByRole('heading', { name: 'Réglages' }).waitFor()
    await expect.poll(() => page.getByRole('combobox', { name: 'Ton micro' }).inputValue()).toBe(second)
  } finally {
    await app.close()
  }
}, 180_000)

test('an unplugged microphone gives way to the default one, and recording still works', async () => {
  const app = await launch()
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Réglages' }).waitFor()
    await page.evaluate(async () => {
      const database: IDBDatabase = await new Promise((resolve) => {
        const request = indexedDB.open('tehna-english')
        request.onsuccess = () => resolve(request.result)
      })
      const tx = database.transaction('settings', 'readwrite')
      tx.objectStore('settings').put({ key: 'micDeviceId', value: 'casque-debranche' })
      await new Promise((resolve) => (tx.oncomplete = resolve))
      database.close()
    })
    await page.evaluate(() => (window.location.hash = '#/reglages'))
    await page.reload()
    await page.getByRole('heading', { name: 'Réglages' }).waitFor()
    await page.getByText('Le micro choisi est débranché').waitFor()
    expect(await page.getByRole('combobox', { name: 'Ton micro' }).inputValue()).toBe('')
    await expect.poll(async () => Number(await page.getByTestId('mic-meter').getAttribute('data-level')), { timeout: 10_000 }).toBeGreaterThan(5)
    // The diagnostic's microphone test records with Windows' default microphone.
    await page.evaluate(() => (window.location.hash = '#/diagnostic'))
    await page.getByRole('heading', { name: 'Tout marche ?' }).waitFor()
    expect(await record(page)).toBeGreaterThan(1000)
  } finally {
    await app.close()
  }
}, 120_000)
