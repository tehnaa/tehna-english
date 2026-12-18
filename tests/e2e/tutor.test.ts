// Phase 6 with a fake Ollama (TEHNA_FAKE_LLM=1, see electron/ollama.ts): a 10-turn A0 conversation
// at step 16 runs without blocking, never shows more than one correction per sentence, survives
// broken JSON (every fourth answer), and validates the step; step 13 plays the tutor's voice notes.
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright'
import { fillWelcome, launchApp } from './launch.ts'
import { afterAll, beforeAll, expect, test } from 'vitest'

const userData = join(process.cwd(), '.cache', `e2e-tutor-${Date.now()}`)
mkdirSync(userData, { recursive: true })
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...baseEnv } = process.env
let app: ElectronApplication
let page: Page

/** Marks every step before `target` as passed, as if the learner had played them. */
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
      if (row.step < step) cursor.update({ ...row, status: 'passed', passedAt: Date.now() })
      else if (row.step === step) cursor.update({ ...row, status: 'current' })
      cursor.continue()
    }
    const profiles = tx.objectStore('profile')
    profiles.get('me').onsuccess = (event) => profiles.put({ ...(event.target as IDBRequest).result, currentStep: step })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    database.close()
  }, target)
  await page.reload()
}

const go = async (hash: string) => {
  await page.evaluate((h) => (window.location.hash = h), hash)
}

async function say(text: string) {
  await page.getByRole('textbox', { name: 'Ta réponse' }).fill(text)
  await page.getByRole('button', { name: 'Valider' }).click()
}

beforeAll(async () => {
  app = await launchApp({ ...baseEnv, TEHNA_USER_DATA: userData, TEHNA_FAKE_ENGINES: '1', TEHNA_FAKE_LLM: '1' })
  page = await app.firstWindow()
  await fillWelcome(page)
  await page.getByRole('button', { name: 'Je règle ça plus tard' }).click()
  await page.getByRole('button', { name: 'Suivant' }).click()
  await page.getByRole('button', { name: /Commencer/ }).click()
  await page.locator('[data-screen="intro"], [data-screen="dialogue"]').first().waitFor()
})

afterAll(async () => {
  await app?.close()
  rmSync(userData, { recursive: true, force: true })
})

test('step 16: a 10-turn A0 conversation with the tutor, then the report validates the step', async () => {
  await jumpTo(16)
  await go('#/etape/16')
  await page.getByRole('button', { name: 'J’ai compris' }).click()
  const conversation = page.locator('[data-screen="conversation"]')

  // "Je sais pas dire": French in, a simple English sentence out (here from the analysis).
  await conversation.and(page.locator('[data-phase="your-turn"]')).waitFor()
  await page.getByRole('button', { name: 'Je sais pas dire' }).click()
  await page.getByRole('textbox', { name: 'Ta réponse' }).fill('Je voudrais un café')
  await page.getByRole('button', { name: 'Valider' }).click()
  await expect.poll(() => page.getByTestId('help').innerText()).toContain('coffee')

  for (let turn = 0; turn < 10; turn++) {
    await conversation.and(page.locator('[data-phase="your-turn"]')).waitFor({ timeout: 15_000 })
    // Guided mode in A0: the tutor always offers answers to repeat.
    await page.getByTestId('suggestions').last().waitFor()
    await say(turn % 2 ? 'I want coffee' : 'Coffee, please.')
  }
  await conversation.and(page.locator('[data-phase="your-turn"]')).waitFor()
  const bubbles = conversation.locator('li.ml-auto')
  expect(await bubbles.count()).toBe(10)
  for (let i = 0; i < 10; i++) expect(await bubbles.nth(i).getByTestId('correction').count()).toBeLessThanOrEqual(1)

  // "Pas d'accord" removes the correction.
  const corrections = conversation.getByTestId('correction')
  const before = await corrections.count()
  expect(before).toBeGreaterThan(0)
  await corrections.first().getByRole('button', { name: 'Pas d’accord' }).click()
  await expect.poll(() => corrections.count()).toBe(before - 1)

  await page.getByRole('button', { name: 'Terminer la conversation' }).click()
  const report = page.locator('[data-screen="conversation-report"]')
  await report.waitFor({ timeout: 30_000 })
  expect(await report.getAttribute('data-passed')).toBe('true')
  await report.getByRole('button', { name: 'Continuer' }).click()
  const result = page.locator('[data-screen="result"]')
  await result.waitFor()
  expect(await result.getAttribute('data-passed')).toBe('true')

  const saved = await page.evaluate(async () => {
    const database: IDBDatabase = await new Promise((resolve) => {
      const request = indexedDB.open('tehna-english')
      request.onsuccess = () => resolve(request.result)
    })
    const count = (store: string) =>
      new Promise<number>((resolve) => {
        const request = database.transaction(store).objectStore(store).count()
        request.onsuccess = () => resolve(request.result)
      })
    const result = { conversations: await count('conversations'), errors: await count('errorBank') }
    database.close()
    return result
  })
  expect(saved.conversations).toBe(1)
  expect(saved.errors).toBeGreaterThanOrEqual(1)
}, 180_000)

test('step 13: two voice notes written by the tutor, answered, corrected and answered back', async () => {
  await go('#/etape/13')
  for (let note = 0; note < 2; note++) {
    const screen = page.locator('[data-screen="tutor-note"]')
    await screen.waitFor({ timeout: 15_000 })
    await say('I ate a sandwich and a salad.')
    const verdict = page.locator('[data-correct]')
    await verdict.waitFor({ timeout: 15_000 })
    expect(await verdict.getAttribute('data-correct')).toBe('true')
    await verdict.getByRole('button', { name: 'Continuer' }).click()
  }
  const result = page.locator('[data-screen="result"]')
  await result.waitFor()
  expect(await result.getAttribute('data-passed')).toBe('true')
}, 120_000)
