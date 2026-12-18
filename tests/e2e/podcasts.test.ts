// Phase 9 with the real models and internet (TEHNA_E2E_ENGINES=1, after tests/e2e/engines.test.ts):
// an episode of a podcast from the list is found, downloaded, transcribed by Whisper, and gives a
// playable dictation at step 12 of chapter 19 (the first A2 chapter).
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { describe, expect, test } from 'vitest'

const userData = join(process.cwd(), '.cache', 'e2e-engines', 'userData')
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...baseEnv } = process.env

/** Marks every step before `target` as passed (test data only, in the e2e folder). */
async function jumpTo(page: Page, target: number) {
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

describe.skipIf(!process.env.TEHNA_E2E_ENGINES)('real accents', () => {
  test('a podcast episode becomes a playable dictation', async () => {
    const app: ElectronApplication = await electron.launch({ args: ['.'], env: { ...baseEnv, TEHNA_USER_DATA: userData } })
    try {
      const page = await app.firstWindow()
      await page.getByRole('button', { name: 'Continuer' }).waitFor()
      await page.evaluate(() => (window.location.hash = '#/diagnostic'))
      const row = page.getByTestId('check-accents')
      await row.getByRole('button', { name: 'Tester' }).click()
      await expect.poll(() => row.getAttribute('data-ok'), { timeout: 600_000, interval: 2000 }).not.toBeNull()
      const detail = await row.textContent()
      console.log(detail)
      expect(await row.getAttribute('data-ok'), detail ?? '').toBe('true')

      // The kept sentence really plays: its file decodes and lasts past the sentence's end.
      const audio = await page.evaluate(async () => {
        const database: IDBDatabase = await new Promise((resolve) => {
          const request = indexedDB.open('tehna-english')
          request.onsuccess = () => resolve(request.result)
        })
        const clips: { text: string; file: string; start: number; end: number }[] = await new Promise((resolve) => {
          const request = database.transaction('podcastClips').objectStore('podcastClips').getAll()
          request.onsuccess = () => resolve(request.result)
        })
        database.close()
        const clip = clips.find((c) => c.text)!
        const decoded = await new AudioContext().decodeAudioData(await (await fetch(clip.file)).arrayBuffer())
        return { text: clip.text, start: clip.start, end: clip.end, duration: decoded.duration }
      })
      console.log('extrait', audio)
      expect(audio.duration).toBeGreaterThan(audio.end)

      expect(existsSync(join(process.cwd(), 'content', 'chapters', '19.json'))).toBe(true)
      await jumpTo(page, 372) // chapter 19, step 12: the dictation
      await page.evaluate(() => (window.location.hash = '#/etape/372'))
      const clip = page.locator('[data-screen="clip"]').first()
      for (let i = 0; i < 6 && !(await clip.count()); i++) {
        // The Kokoro sentences come first: skip them to reach the podcast ones.
        await page.locator('[data-exercise], [data-screen="clip"]').first().waitFor()
        if (await clip.count()) break
        await page.getByRole('button', { name: 'Je ne sais pas' }).click()
        await page.getByRole('button', { name: 'Continuer' }).click()
      }
      await clip.waitFor().catch(async (error) => {
        console.log('ÉCRAN', (await page.locator('main').innerText()).slice(0, 800))
        throw error
      })
      expect(await clip.innerText()).toContain('Vrai accent')
      await page.getByRole('textbox', { name: 'Ta réponse' }).or(page.getByRole('button', { name: 'Écrire plutôt' })).first().waitFor()
      if (await page.getByRole('button', { name: 'Écrire plutôt' }).count()) await page.getByRole('button', { name: 'Écrire plutôt' }).click()
      await page.getByRole('textbox', { name: 'Ta réponse' }).fill(audio.text)
      await page.getByRole('button', { name: 'Valider' }).click()
      await page.locator('[data-correct]').waitFor()
    } finally {
      await app.close()
    }
  }, 900_000)
})
