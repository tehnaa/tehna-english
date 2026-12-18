// Starts the app for an e2e test: the code being developed, or the packaged app when
// TEHNA_E2E_EXE points to `release/win-unpacked/Tehna English.exe`. Playwright sometimes waits
// forever on a freshly built executable (Windows scans it on its first launches): each try
// gets 30 seconds, then the launch starts again, three times at most.
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'

/** The first screen: a first name, masculine or feminine, then « Suivant ». */
export async function fillWelcome(page: Page, { name = 'Alex', gender = 'Au féminin' } = {}): Promise<void> {
  await page.getByRole('heading', { name: 'Bienvenue !' }).waitFor()
  await page.getByLabel('Comment tu t’appelles ?').fill(name)
  await page.getByRole('radio', { name: gender }).click()
  await page.getByRole('button', { name: 'Suivant' }).click()
}

export async function launchApp(env: Record<string, string | undefined>): Promise<ElectronApplication> {
  const exe = process.env.TEHNA_E2E_EXE
  const target = exe ? { executablePath: exe } : { args: ['.'] }
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await electron.launch({ ...target, env: env as Record<string, string>, timeout: 30_000 })
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}
