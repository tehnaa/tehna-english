import { Film, Route, Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import { loadChapter } from '../../content/load.ts'
import { db } from '../../data/db.ts'
import { reviewDoneToday } from '../../data/sessions.ts'
import { countDue } from '../../data/srs.ts'
import { useNavigate } from 'react-router'
import { useApp } from '../../app/store.ts'
import { Button, IconButton } from '../../app/ui.tsx'
import { dayKey, daysUntil, formatInt, percentValue } from '../../lib/format.ts'
import { prepareInBackground } from '../podcasts/clips.ts'
import { saveSnapshot } from '../progress/ProgressPanel.tsx'
import { SERIES_FROM_STEPS } from '../series/SeriesScreen.tsx'
import { Celebration } from '../steps/Celebration.tsx'
import { playSuccess } from '../../engines/audio/sfx.ts'
import { isActiveDay, streak, STREAK_MILESTONES } from '../progress/stats.ts'
import { chapterOf, levelOfStep, TOTAL_STEPS } from '../path/levels.ts'

export function HomeScreen() {
  const navigate = useNavigate()
  const profile = useApp((state) => state.profile)
  const passedSteps = useApp((state) => state.passedSteps)
  const step = profile.currentStep
  const finished = passedSteps >= TOTAL_STEPS

  const [due, setDue] = useState(0)
  useEffect(() => {
    void Promise.all([countDue(), reviewDoneToday()]).then(([count, done]) => setDue(done ? 0 : count))
  }, [])
  const next = due > 0 ? '/revision' : '/etape'

  const [title, setTitle] = useState<string | null>(null)
  const [party, setParty] = useState(false)
  const [day, setDay] = useState<{ streak: number; minutesToday: number; activeToday: boolean; away: boolean } | null>(null)
  const chapter = chapterOf(step)
  useEffect(() => {
    void loadChapter(chapter).then((content) => setTitle(content?.title_fr ?? null))
  }, [chapter])
  useEffect(() => {
    void saveSnapshot()
    if (!useApp.getState().testMode) void prepareInBackground(useApp.getState().profile.currentStep)
    void db.sessions.toArray().then((sessions) => {
      const today = dayKey()
      const todayRow = sessions.find((session) => session.date === today)
      const lastBefore = sessions.filter((session) => session.date < today && isActiveDay(session)).map((session) => session.date).sort().at(-1)
      const days = streak(sessions).days
      // A streak milestone (7, 30, 100, 365 days) is celebrated once, the day it is reached.
      if (todayRow && isActiveDay(todayRow) && STREAK_MILESTONES.includes(days)) {
        try {
          if (!localStorage.getItem(`streak-celebrated:${days}`)) {
            localStorage.setItem(`streak-celebrated:${days}`, '1')
            playSuccess(true)
            setParty(true)
          }
        } catch {
          // No storage: no party, the streak itself is kept.
        }
      }
      setDay({
        streak: days,
        minutesToday: todayRow?.minutes ?? 0,
        activeToday: todayRow ? isActiveDay(todayRow) : false,
        // Back after several days away: a gentle word, never a reproach (section 8.2).
        away: lastBefore !== undefined && daysUntil(today, new Date(`${lastBefore}T12:00:00`)) >= 3,
      })
    })
  }, [])
  const goalDone = day !== null && day.minutesToday >= profile.dailyGoalMin

  const milestone = day && day.activeToday && STREAK_MILESTONES.includes(day.streak) ? day.streak : null

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && event.target === document.body) navigate(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, next])

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between px-6 pt-5">
        <span className="font-display text-lg font-bold text-ink">Tehna English</span>
        <nav className="flex gap-1" aria-label="Menu">
          {passedSteps >= SERIES_FROM_STEPS ? (
            <IconButton label="Bonus séries" onClick={() => navigate('/series')}>
              <Film aria-hidden />
            </IconButton>
          ) : null}
          <IconButton label="Mon chemin" onClick={() => navigate('/chemin')}>
            <Route aria-hidden />
          </IconButton>
          <IconButton label="Réglages" onClick={() => navigate('/reglages')}>
            <Settings aria-hidden />
          </IconButton>
        </nav>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-6 pb-10 text-center">
        {party ? <Celebration big /> : null}
        {party ? (
          <p className="mb-6 rounded-3xl bg-ok px-6 py-4 font-display text-2xl font-bold text-ok-ink" data-testid="streak-party">
            {milestone} jours de suite. Chapeau !
          </p>
        ) : null}
        {day?.away ? <p className="mb-4 text-xl">Content de te revoir. On reprend en douceur.</p> : null}
        <p className="text-lg font-medium text-ink-2">{levelOfStep(step).name}</p>
        <p className="mt-2 font-display font-extrabold leading-none tracking-tight text-primary tabular-nums">
          <span className="text-[8.5rem]">{percentValue(passedSteps)}</span>
          <span className="ml-3 align-[0.9em] text-6xl">%</span>
        </p>
        <p className="mt-6 text-2xl font-semibold text-ink">
          {finished ? 'Chemin terminé, bravo !' : `Étape ${formatInt(step)} sur ${formatInt(TOTAL_STEPS)}`}
        </p>
        <p className="mt-1 text-lg text-ink-2">
          Chapitre {chapter}
          {title ? ` : ${title}` : ''}
        </p>

        <Button size="lg" className="mt-10 min-w-80" onClick={() => navigate(next)}>
          {due > 0 ? `Révision du jour (${Math.min(3, Math.max(1, Math.ceil((Math.min(due, 20) * 8) / 60)))} min), puis étape ${formatInt(step)}` : 'Continuer'}
        </Button>
        <p className="mt-4 text-ink-2" data-testid="today">
          {goalDone ? 'C’est fait pour aujourd’hui, bravo ! Tu peux continuer si tu veux.' : `Ta séance du jour : ${profile.dailyGoalMin} min`}
        </p>
      </main>

      <footer className="flex min-h-14 items-center justify-center gap-6 px-6 pb-6 text-ink-2">
        {day && day.streak > 0 ? (
          <span data-testid="streak">
            {day.activeToday && STREAK_MILESTONES.includes(day.streak) ? `${day.streak} jours de suite, bravo !` : `Série : ${formatInt(day.streak)} jour${day.streak > 1 ? 's' : ''}`}
          </span>
        ) : null}
      </footer>
    </div>
  )
}
