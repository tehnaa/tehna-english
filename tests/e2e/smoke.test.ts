import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { afterAll, expect, test } from 'vitest'
import { fillWelcome } from './launch.ts'

// A throwaway data folder inside the project: the test never touches the learner's real progress.
const userData = join(process.cwd(), '.cache', `e2e-${Date.now()}`)
mkdirSync(userData, { recursive: true })
afterAll(() => rmSync(userData, { recursive: true, force: true }))

// VS Code exports ELECTRON_RUN_AS_NODE=1 to its terminals, which would start Electron as plain Node.
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...env } = process.env

async function expectIsolatedWindow(app: ElectronApplication) {
  try {
    const page = await app.firstWindow()
    await page.waitForSelector('[data-worker-isolated]')
    expect(await page.title()).toBe('Tehna English')
    expect(await page.getAttribute('[data-worker-isolated]', 'data-worker-isolated')).toBe('true')
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true)
  } finally {
    await app.close()
  }
}

test('the window opens as "Tehna English" and its workers are cross-origin isolated', async () => {
  await expectIsolatedWindow(
    await electron.launch({ args: ['.'], env: { ...env, TEHNA_USER_DATA: userData } }),
  )
})

const packagedExe = join(process.cwd(), 'release', 'win-unpacked', 'Tehna English.exe')
test.skipIf(!existsSync(packagedExe))('the packaged app (asar) behaves the same', async () => {
  await expectIsolatedWindow(
    await electron.launch({ executablePath: packagedExe, env: { ...env, TEHNA_USER_DATA: userData } }),
  )
})

test('a normal start (welcome already done) shows the home screen in under 3 s', async () => {
  const perfData = join(userData, 'perf')
  mkdirSync(perfData, { recursive: true })
  const first = await electron.launch({ args: ['.'], env: { ...env, TEHNA_USER_DATA: perfData, TEHNA_FAKE_ENGINES: '1' } })
  const welcome = await first.firstWindow()
  await fillWelcome(welcome)
  await welcome.getByRole('button', { name: 'Je règle ça plus tard' }).click()
  await welcome.getByRole('button', { name: 'Suivant' }).click()
  await welcome.getByRole('button', { name: /Commencer/ }).click()
  await welcome.locator('[data-screen="intro"], [data-screen="dialogue"]').first().waitFor()
  await first.close()

  const started = performance.now()
  const app = await electron.launch({ args: ['.'], env: { ...env, TEHNA_USER_DATA: perfData, TEHNA_FAKE_ENGINES: '1' } })
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Continuer' }).waitFor()
    const startMs = performance.now() - started
    const memoryMB = await app.evaluate(({ app: electronApp }) =>
      Math.round(electronApp.getAppMetrics().reduce((total, metric) => total + metric.memory.workingSetSize, 0) / 1024),
    )
    console.log(`Démarrage : ${Math.round(startMs)} ms, mémoire de tous les processus : ${memoryMB} Mo`)
    expect(startMs).toBeLessThan(3000)
    expect(memoryMB).toBeLessThan(600)
  } finally {
    await app.close()
  }
})
