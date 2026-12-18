// Daily reminder (section 8.13): set to the current minute, with today's session not done yet,
// the main process shows the Windows notification within 30 seconds (logged as "Rappel").
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { launchApp } from './launch.ts'
import { afterAll, expect, test } from 'vitest'

const userData = join(process.cwd(), '.cache', `e2e-reminders-${Date.now()}`)
mkdirSync(userData, { recursive: true })
afterAll(() => rmSync(userData, { recursive: true, force: true }))
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...baseEnv } = process.env

const logs = () => {
  const dir = join(userData, 'logs')
  return existsSync(dir) ? readdirSync(dir).map((name) => readFileSync(join(dir, name), 'utf8')).join('\n') : ''
}

test('a reminder set to now is shown when the session is not done', async () => {
  const app = await launchApp({ ...baseEnv, TEHNA_USER_DATA: userData, TEHNA_FAKE_ENGINES: '1' })
  try {
    const page = await app.firstWindow()
    await page.getByRole('heading', { name: 'Bienvenue !' }).waitFor()
    const now = new Date()
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    await page.evaluate(async (minute) => {
      const database: IDBDatabase = await new Promise((resolve) => {
        const request = indexedDB.open('tehna-english')
        request.onsuccess = () => resolve(request.result)
      })
      const tx = database.transaction('settings', 'readwrite')
      tx.objectStore('settings').put({ key: 'reminderFirst', value: minute })
      tx.objectStore('settings').put({ key: 'remindersEnabled', value: true })
      await new Promise((resolve) => (tx.oncomplete = resolve))
      database.close()
    }, time)
    await page.reload() // the store sends the settings to the main process when it loads
    await expect.poll(() => logs(), { timeout: 45_000, interval: 1000 }).toContain(`Rappel`)
    expect(logs()).toContain(time)
  } finally {
    await app.close()
  }
}, 90_000)
