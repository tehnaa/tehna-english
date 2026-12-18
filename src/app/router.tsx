import { createHashRouter, Navigate, Outlet, useLocation, useRouteError } from 'react-router'
import { Button } from './ui.tsx'
import { DiagnosticsScreen } from '../features/diagnostics/DiagnosticsScreen.tsx'
import { HomeScreen } from '../features/home/HomeScreen.tsx'
import { EnginesGate } from '../features/onboarding/EnginesSetup.tsx'
import { OnboardingScreen } from '../features/onboarding/OnboardingScreen.tsx'
import { PathScreen } from '../features/path/PathScreen.tsx'
import { ReviewScreen } from '../features/review/ReviewScreen.tsx'
import { SeriesScreen } from '../features/series/SeriesScreen.tsx'
import { SettingsScreen } from '../features/settings/SettingsScreen.tsx'
import { StepScreen } from '../features/steps/StepScreen.tsx'
import { useApp } from './store.ts'

/** Until the first launch is finished, every route leads to the welcome screens. */
function Root() {
  const onboarded = useApp((state) => state.profile.onboardedAt !== null)
  const { pathname } = useLocation()
  if (!onboarded && pathname !== '/bienvenue') return <Navigate to="/bienvenue" replace />
  return <Outlet />
}

/** A screen that crashes never shows an English error page: a French note and a way home. */
function ScreenError() {
  const error = useRouteError()
  window.tehna?.log('error', 'screen', String(error instanceof Error ? (error.stack ?? error.message) : error))
  return (
    <main className="grid min-h-screen place-items-center px-8 text-center">
      <div className="max-w-lg space-y-5">
        <h1 className="font-display text-3xl font-bold">Oups, cet écran a eu un souci</h1>
        <p className="text-lg text-ink-2">Tes progrès ne sont pas touchés. On repart de l’accueil.</p>
        <Button
          size="lg"
          onClick={() => {
            window.location.hash = '#/'
            window.location.reload()
          }}
        >
          Retour à l’accueil
        </Button>
      </div>
    </main>
  )
}

export const router = createHashRouter([
  {
    element: <Root />,
    errorElement: <ScreenError />,
    children: [
      { path: '/', element: <HomeScreen /> },
      { path: '/etape', element: <EnginesGate><StepScreen /></EnginesGate> },
      { path: '/etape/:step', element: <EnginesGate><StepScreen /></EnginesGate> },
      { path: '/chemin', element: <PathScreen /> },
      { path: '/reglages', element: <SettingsScreen /> },
      { path: '/diagnostic', element: <DiagnosticsScreen /> },
      { path: '/revision', element: <EnginesGate><ReviewScreen /></EnginesGate> },
      { path: '/series', element: <SeriesScreen /> },
      { path: '/bienvenue', element: <OnboardingScreen /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])
