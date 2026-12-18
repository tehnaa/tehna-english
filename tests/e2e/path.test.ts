// Plays the path through the real interface in test mode (TEHNA_FAKE_ENGINES=1): no voice, answers
// typed, and each screen tells the test its right answer. Proves phase 5: chapters 1 and 2 play end
// to end without AI, a failed step keeps the next one locked, each success adds exactly 0.1 %.
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright'
import { fillWelcome, launchApp } from './launch.ts'
import { afterAll, beforeAll, expect, test } from 'vitest'

const userData = join(process.cwd(), '.cache', `e2e-path-${Date.now()}`)
mkdirSync(userData, { recursive: true })
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...baseEnv } = process.env
let app: ElectronApplication
let page: Page

beforeAll(async () => {
  app = await launchApp({ ...baseEnv, TEHNA_USER_DATA: userData, TEHNA_FAKE_ENGINES: '1' })
  page = await app.firstWindow()
  await fillWelcome(page)
  await page.getByRole('button', { name: 'Je règle ça plus tard' }).click()
  await page.getByRole('button', { name: 'Suivant' }).click()
  await page.getByRole('button', { name: /Commencer/ }).click()
})

afterAll(async () => {
  await app?.close()
  rmSync(userData, { recursive: true, force: true })
})

async function typeAnswer(text: string) {
  const input = page.getByRole('textbox', { name: 'Ta réponse' })
  await input.fill(text)
  await page.getByRole('button', { name: 'Valider' }).click()
}

/** Does one action on the current screen. Returns the result screen when the step is over. */
async function act(wrong: boolean): Promise<'passed' | 'failed' | null> {
  const main = page.locator('main')
  await main.locator('[data-screen], [data-exercise], [data-correct]').first().waitFor({ timeout: 15_000 })
  const result = main.locator('[data-screen="result"]')
  if (await result.count()) return (await result.getAttribute('data-passed')) === 'true' ? 'passed' : 'failed'

  const verdict = main.locator('[data-correct]')
  if (await verdict.count()) {
    await verdict.getByRole('button', { name: 'Continuer' }).click()
    return null
  }
  const screenNode = main.locator('[data-screen]').first()
  const screen = (await screenNode.count()) ? await screenNode.getAttribute('data-screen') : null
  if (screen === 'intro') return void (await page.getByRole('button', { name: 'J’ai compris' }).click()), null
  if (screen === 'dialogue') {
    await page.getByRole('button', { name: 'Suivant' }).click()
    return null
  }
  if (screen === 'reading') return void (await page.getByRole('button', { name: 'Aux questions' }).click()), null
  if (await page.getByRole('button', { name: 'Réessayer quand même' }).count()) {
    await page.getByRole('button', { name: 'Réessayer quand même' }).click()
    return null
  }

  if (wrong) {
    const skip = page.getByRole('button', { name: 'Je ne sais pas' })
    if (await skip.count()) return void (await skip.click()), null
  }
  const holder = main.locator('[data-answer]').first()
  if (!(await holder.count())) return null
  const answer = (await holder.getAttribute('data-answer')) ?? ''
  if (wrong) {
    if (screen === 'same-different') return void (await page.getByRole('button', { name: answer === 'Pareil' ? 'Différent' : 'Pareil' }).click()), null
    await typeAnswer('banana banana')
    return null
  }
  if (screen === 'same-different') return void (await page.getByRole('button', { name: answer, exact: true }).click()), null
  if (!(await page.getByRole('textbox', { name: 'Ta réponse' }).count()) && ['chunk', 'pronounce', 'turn', 'voice-note'].includes(screen ?? '')) {
    await page.waitForTimeout(100) // the answer is being scored
    return null
  }
  if (screen === 'chunk' || screen === 'pronounce' || screen === 'turn' || screen === 'voice-note') {
    await typeAnswer(answer)
    return null
  }
  const type = await holder.getAttribute('data-exercise')
  if (type === 'order_words') {
    for (const word of answer.split(/\s+/)) await holder.locator(`[data-tile="${word.replace(/"/g, '\\"')}"]`).first().click()
    await page.getByRole('button', { name: 'Valider' }).click()
  } else if (type === 'match_pairs') {
    for (const pair of JSON.parse(answer) as { en: string; fr: string }[]) {
      await holder.getByRole('button', { name: pair.en, exact: true }).click()
      await holder.getByRole('button', { name: pair.fr, exact: true }).click()
    }
  } else if (type === 'retell') {
    for (let round = 0; round < 3; round++) await typeAnswer(answer)
  } else if (['type_what_you_hear', 'say_it', 'situation_response', 'repeat_sentence'].includes(type ?? '')) {
    await typeAnswer(answer)
  } else {
    await holder.locator('button', { hasText: answer }).filter({ hasText: new RegExp(`^\\d?${answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }).first().click()
  }
  return null
}

async function playStep(wrong = false) {
  for (let actions = 0; actions < 200; actions++) {
    const outcome = await act(wrong)
    if (outcome) return outcome
  }
  throw new Error('Étape sans fin')
}

const percent = async () => (await page.evaluate(async () => {
  const request = indexedDB.open('tehna-english')
  const database: IDBDatabase = await new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const rows: { status: string }[] = await new Promise((resolve) => {
    const all = database.transaction('stepProgress').objectStore('stepProgress').getAll()
    all.onsuccess = () => resolve(all.result as { status: string }[])
  })
  database.close()
  return { passed: rows.filter((row) => row.status === 'passed').length, current: rows.filter((row) => row.status === 'current').map((row) => (row as unknown as { step: number }).step) }
}))

test('a failed step keeps the next one locked and the percentage at 0', async () => {
  expect(await playStep(true)).toBe('failed')
  expect(await percent()).toEqual({ passed: 0, current: [1] })
  await page.evaluate(() => {
    window.location.hash = '#/chemin'
  })
  await page.getByRole('heading', { name: 'Mon chemin' }).waitFor()
  expect(await page.getByRole('button', { name: /^Étape 2,/ }).count()).toBe(0)
  await page.evaluate(() => {
    window.location.hash = '#/etape'
  })
})

test('chapters 1 and 2 (40 steps) play end to end, +0.1 % for each step', async () => {
  for (let step = 1; step <= 40; step++) {
    let outcome = await playStep().catch(async (error) => {
      await page.screenshot({ path: join(process.cwd(), '.cache', `path-fail-${step}.png`) })
      console.log('ÉCHEC étape', step, (await page.locator('main').innerText()).slice(0, 600))
      throw error
    })
    for (let retry = 0; outcome === 'failed' && retry < 3; retry++) {
      await page.getByRole('button', { name: 'On la refait' }).click()
      outcome = await playStep()
    }
    expect(outcome, `étape ${step}`).toBe('passed')
    expect((await percent()).passed).toBe(step)
    await page.getByRole('button', { name: 'Étape suivante' }).click().catch(async (error) => {
      console.log('PAS DE BOUTON après étape', step, (await page.locator('main').innerText()).slice(0, 600))
      throw error
    })
    if (step < 40) {
      await page.locator(`main[data-step="${step + 1}"]`).waitFor()
      await page.locator('[data-screen="result"]').waitFor({ state: 'detached' })
    }
  }
  expect(await percent()).toEqual({ passed: 40, current: [41] })
}, 1_500_000)

test('progress: what the learner can do, radar, coverage, streak and session of the day', async () => {
  await page.evaluate(() => (window.location.hash = '#/chemin'))
  const panel = page.getByTestId('progress-panel')
  await panel.waitFor()
  expect(await panel.locator('li').count()).toBe(2) // chapters 1 and 2 passed
  await panel.getByTestId('radar').locator('svg').waitFor()
  expect(await panel.getByTestId('coverage').innerText()).toMatch(/Tu connais \d+ %/)
  await page.evaluate(() => (window.location.hash = '#/'))
  await expect.poll(() => page.getByTestId('streak').innerText()).toContain('1 jour')
  expect(await page.getByText('Étape 41 sur 1 000').count()).toBe(1)
})
