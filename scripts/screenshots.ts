// Walks through the main screens with Playwright and saves screenshots in .cache/screens/.
// Usage: npm run build && node scripts/screenshots.ts
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const out = join(process.cwd(), '.cache', 'screens')
const userData = join(process.cwd(), '.cache', 'screens-userdata')
rmSync(userData, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const { ELECTRON_RUN_AS_NODE: _runAsNode, ...env } = process.env
// Test mode: no voice and no models, so the captures are the same on every PC.
const app = await electron.launch({ args: ['.'], env: { ...env, TEHNA_USER_DATA: userData, TEHNA_FAKE_ENGINES: '1' } })
const page = await app.firstWindow()
const shot = (name: string) => page.screenshot({ path: join(out, `${name}.png`) })

await page.getByRole('heading', { name: 'Bienvenue !' }).waitFor()
await shot('01-bienvenue')
await page.getByLabel('Comment tu t’appelles ?').fill('Alex')
await page.getByRole('radio', { name: 'Au féminin' }).click()
await page.waitForTimeout(400) // the chosen button finishes its colour transition
await shot('01b-bienvenue-rempli')
await page.getByRole('button', { name: 'Suivant' }).click()
await page.getByRole('heading', { name: 'On teste ton micro' }).waitFor()
await shot('02-micro')
await page.getByRole('button', { name: 'Je règle ça plus tard' }).click()
await page.getByRole('button', { name: 'Suivant' }).click()
await shot('03-cest-parti')
await page.getByRole('button', { name: /Commencer/ }).click()
await page.waitForTimeout(300)
await shot('04-etape')
await page.keyboard.press('Escape')
await page.getByRole('button', { name: 'Continuer' }).waitFor()
await shot('05-accueil')
await page.getByRole('button', { name: 'Mon chemin' }).click()
await page.waitForTimeout(300)
await shot('06-chemin')
await page.getByRole('button', { name: 'Retour à l’accueil' }).click()
await page.getByRole('button', { name: 'Réglages' }).click()
await shot('07-reglages')
await page.getByRole('radio', { name: 'Sombre' }).click()
await page.getByRole('button', { name: 'Retour à l’accueil' }).click()
await page.waitForTimeout(200)
await shot('08-accueil-sombre')
await page.getByRole('button', { name: 'Mon chemin' }).click()
await page.waitForTimeout(300)
await shot('09-chemin-sombre')

/** Marks every step before `target` as passed (captures only, in the captures' own folder). */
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
      cursor.update({ ...row, status: row.step < step ? 'passed' : row.step === step ? 'current' : 'locked', passedAt: row.step < step ? Date.now() : null })
      cursor.continue()
    }
    const profiles = tx.objectStore('profile')
    profiles.get('me').onsuccess = (event) => profiles.put({ ...(event.target as IDBRequest).result, currentStep: step })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    database.close()
  }, target)
  await page.evaluate(() => (window.location.hash = '#/'))
  await page.reload()
  await page.getByRole('button', { name: 'Mon chemin' }).waitFor()
}

await page.getByRole('button', { name: 'Retour à l’accueil' }).click()
await page.getByRole('button', { name: 'Réglages' }).click()
await page.getByRole('radio', { name: 'Clair' }).click()
await jumpTo(15)
await page.evaluate(() => (window.location.hash = '#/etape/15'))
await page.getByRole('button', { name: 'J’ai compris' }).click()
await page.locator('[data-screen="turn"]').waitFor()
await shot('10-jeu-de-role')
await jumpTo(621)
await page.getByRole('button', { name: 'Mon chemin' }).click()
await page.getByTestId('progress-panel').waitFor()
await page.waitForTimeout(300)
await shot('11-chemin-progression')
await page.evaluate(() => (window.location.hash = '#/series'))
await page.getByRole('heading', { name: 'Bonus séries' }).waitFor()
await shot('12-bonus-series')
await app.close()
console.log(`Captures dans ${out}`)
