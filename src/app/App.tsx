import { useEffect, useState } from 'react'
import { RouterProvider } from 'react-router'
import { maybeAutoBackup } from '../data/backup.ts'
import { TEXT_SIZES } from '../data/settings.ts'
import { currentProfile } from '../engines/engines.ts'
import { probeWorker } from '../engines/isolation.ts'
import { packsOf } from '../engines/profile.ts'
import { useVoiceWaiting } from '../engines/tts.ts'
import { router } from './router.tsx'
import { useApp } from './store.ts'

export function App() {
  const ready = useApp((state) => state.ready)
  const loadError = useApp((state) => state.loadError)
  const theme = useApp((state) => state.settings.theme)
  const textSize = useApp((state) => state.settings.textSize)
  const onboarded = useApp((state) => state.profile.onboardedAt !== null)
  const testMode = useApp((state) => state.testMode)
  const [isolated, setIsolated] = useState<boolean | null>(null)

  useEffect(() => {
    void useApp.getState().load()
    void probeWorker().then((probe) => setIsolated(probe.isolated))
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.setProperty('--text-root', TEXT_SIZES[textSize])
  }, [theme, textSize])

  useEffect(() => {
    if (!ready || !onboarded) return
    // Checked at start and every 6 hours: the app can stay in the tray for weeks.
    const backup = () => void maybeAutoBackup().catch((error) => window.tehna?.log('warn', 'backup', String(error)))
    backup()
    const timer = window.setInterval(backup, 6 * 3_600_000)
    return () => window.clearInterval(timer)
  }, [ready, onboarded])

  // A model missing or cut short (PC switched off during the download) comes back on its own.
  useEffect(() => {
    if (!ready || !onboarded || testMode) return
    void currentProfile().then((profile) => window.tehna?.models.download(packsOf(profile)))
  }, [ready, onboarded, testMode])

  return (
    <div data-worker-isolated={isolated ?? undefined}>
      {loadError ? (
        <main className="grid min-h-screen place-items-center px-8 text-center">
          <div className="max-w-lg">
            <h1 className="font-display text-3xl font-bold">Tes données ne s’ouvrent pas</h1>
            <p className="mt-4 text-lg text-ink-2">
              Ferme l’appli et relance-la. Si ça recommence, tes sauvegardes de la semaine sont dans le
              dossier de l’appli, rien n’est perdu.
            </p>
          </div>
        </main>
      ) : ready ? (
        <RouterProvider router={router} />
      ) : null}
      <VoiceWaiting />
    </div>
  )
}

/** Shown when a clicked sentence takes more than half a second to be ready (src/engines/tts.ts). */
function VoiceWaiting() {
  const waiting = useVoiceWaiting((state) => state.waiting)
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-6 flex justify-center px-4">
      {waiting ? (
        <p data-testid="voice-waiting" className="rounded-full border border-line bg-surface px-5 py-2 text-base text-ink-2 shadow-sm">
          La voix se prépare…
        </p>
      ) : null}
    </div>
  )
}
