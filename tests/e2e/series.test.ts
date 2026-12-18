// Phase 10: the series bonus stays hidden under 62 %, then a test video generated here (canvas
// recorded by Chromium, no copyright) and its .srt play line by line: automatic pause at the end
// of each line, next line, a kept line becomes a review card.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright'
import { fillWelcome, launchApp } from './launch.ts'
import { afterAll, beforeAll, expect, test } from 'vitest'

const dir = join(process.cwd(), '.cache', `e2e-series-${Date.now()}`)
const userData = join(dir, 'userData')
const videoFile = join(dir, 'test-episode.webm')
const srtFile = join(dir, 'test-episode.srt')
mkdirSync(userData, { recursive: true })
writeFileSync(
  srtFile,
  `1
00:00:00,500 --> 00:00:02,000
Hey, what's up?

2
00:00:02,000 --> 00:00:03,500
I'm gonna grab a coffee.

3
00:00:03,500 --> 00:00:05,000
Do you want one?
`,
)
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...baseEnv } = process.env
let app: ElectronApplication
let page: Page

async function jumpTo(target: number) {
  await page.evaluate(async (step) => {
    const database: IDBDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open('tehna-english')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = database.transaction(['stepProgress', 'profile'], 'readwrite')
    tx.objectStore('stepProgress').openCursor().onsuccess = (event) => {
      const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result
      if (!cursor) return
      const row = cursor.value as { step: number; status: string }
      cursor.update({ ...row, status: row.step < step ? 'passed' : row.step === step ? 'current' : 'locked' })
      cursor.continue()
    }
    const profiles = tx.objectStore('profile')
    profiles.get('me').onsuccess = (event) => profiles.put({ ...(event.target as IDBRequest).result, currentStep: step })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    database.close()
  }, target)
  await page.reload()
}

beforeAll(async () => {
  app = await launchApp({ ...baseEnv, TEHNA_USER_DATA: userData, TEHNA_FAKE_ENGINES: '1' })
  page = await app.firstWindow()
  await fillWelcome(page)
  await page.getByRole('button', { name: 'Je règle ça plus tard' }).click()
  await page.getByRole('button', { name: 'Suivant' }).click()
  await page.getByRole('button', { name: /Commencer/ }).click()
  await page.locator('[data-screen="intro"], [data-screen="dialogue"]').first().waitFor()

  // A 6-second video drawn on a canvas and recorded by Chromium.
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const context = canvas.getContext('2d')!
    const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: 'video/webm' })
    const chunks: Blob[] = []
    recorder.ondataavailable = (event) => chunks.push(event.data)
    const done = new Promise((resolve) => (recorder.onstop = resolve))
    recorder.start(250)
    const started = performance.now()
    await new Promise<void>((resolve) => {
      const draw = () => {
        const t = (performance.now() - started) / 1000
        context.fillStyle = `hsl(${Math.round(t * 60)}, 70%, 50%)`
        context.fillRect(0, 0, 320, 180)
        context.fillStyle = '#fff'
        context.font = '40px sans-serif'
        context.fillText(t.toFixed(1), 120, 100)
        if (t < 6) requestAnimationFrame(draw)
        else resolve()
      }
      draw()
    })
    recorder.stop()
    await done
    const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary)
  })
  writeFileSync(videoFile, Buffer.from(base64, 'base64'))
}, 120_000)

afterAll(async () => {
  await app?.close()
  rmSync(dir, { recursive: true, force: true })
})

test('under 62 % the bonus is invisible, and its page leads back home', async () => {
  await page.evaluate(() => (window.location.hash = '#/'))
  await page.getByRole('button', { name: 'Mon chemin' }).waitFor()
  expect(await page.getByRole('button', { name: 'Bonus séries' }).count()).toBe(0)
  await jumpTo(620) // 619 steps passed: 61,9 %
  await page.getByRole('button', { name: 'Mon chemin' }).waitFor()
  expect(await page.getByRole('button', { name: 'Bonus séries' }).count()).toBe(0)
  await page.evaluate(() => (window.location.hash = '#/series'))
  await page.getByRole('button', { name: 'Mon chemin' }).waitFor()
  expect(page.url()).not.toContain('series')
})

test('from 62 %, the test video and its .srt play line by line', async () => {
  await jumpTo(621) // 620 steps passed: 62,0 %
  await page.getByRole('button', { name: 'Bonus séries' }).click()
  await page.getByLabel('La vidéo').setInputFiles(videoFile)
  await page.getByLabel('Sous-titres anglais').setInputFiles(srtFile)
  await page.getByRole('button', { name: 'Ajouter et regarder' }).click()
  const player = page.getByTestId('player')
  await player.waitFor()
  const state = () => page.evaluate(() => ({ time: document.querySelector('video')!.currentTime, paused: document.querySelector('video')!.paused }))

  // First line: plays, then stops by itself at the end of the line (2.0 s).
  await page.getByRole('button', { name: 'Réécouter (R)' }).click()
  await expect.poll(async () => (await state()).time, { timeout: 10_000 }).toBeGreaterThan(1)
  await expect.poll(async () => (await state()).paused, { timeout: 10_000 }).toBe(true)
  const first = await state()
  expect(first.time).toBeGreaterThanOrEqual(1.95)
  expect(first.time).toBeLessThan(2.6)
  expect(await page.getByTestId('subtitles').innerText()).toContain("Hey, what's up?")

  // Next line: plays on to 3.5 s, then stops again, with its subtitle.
  await page.getByRole('button', { name: 'Réplique suivante' }).click()
  await expect.poll(async () => (await state()).time, { timeout: 10_000 }).toBeGreaterThan(2.3)
  await expect.poll(async () => (await state()).paused, { timeout: 10_000 }).toBe(true)
  const second = await state()
  expect(second.time).toBeGreaterThanOrEqual(3.45)
  expect(second.time).toBeLessThan(4.1)
  expect(await player.getAttribute('data-cue')).toBe('1')
  expect(await page.getByTestId('subtitles').innerText()).toContain("I'm gonna grab a coffee.")

  // Subtitles modes and "Garder cette réplique".
  await page.getByLabel('Aucun').check()
  expect((await page.getByTestId('subtitles').innerText()).trim()).toBe('')
  await page.getByLabel('Anglais').check()
  await page.getByRole('button', { name: 'Garder cette réplique' }).click()
  await page.getByRole('button', { name: 'Gardée' }).waitFor()
  const kept = await page.evaluate(async () => {
    const database: IDBDatabase = await new Promise((resolve) => {
      const request = indexedDB.open('tehna-english')
      request.onsuccess = () => resolve(request.result)
    })
    const notes: { en: string; source: string }[] = await new Promise((resolve) => {
      const request = database.transaction('notes').objectStore('notes').getAll()
      request.onsuccess = () => resolve(request.result)
    })
    database.close()
    return notes.filter((note) => note.source.startsWith('series:')).map((note) => note.en)
  })
  expect(kept).toEqual(["I'm gonna grab a coffee."])
}, 120_000)
