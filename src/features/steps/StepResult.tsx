import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'
import { useApp } from '../../app/store.ts'
import { Button } from '../../app/ui.tsx'
import type { Chapter } from '../../content/schema.ts'
import { todaySession } from '../../data/sessions.ts'
import { playSuccess } from '../../engines/audio/sfx.ts'
import { dayKey, formatPercent } from '../../lib/format.ts'
import { pickTip, setMissionDone, todayMission, type Mission, type Tip } from '../path/coach.ts'
import { isLevelExam, passRule } from '../path/engine.ts'
import { chapterOf, levelOfStep, slotOf, TOTAL_STEPS } from '../path/levels.ts'
import type { AttemptReport } from '../path/progress.ts'
import { Celebration } from './Celebration.tsx'
import { Listen } from './Listen.tsx'

const ENCOURAGE = ['Presque ! On la refait, tu vas l’avoir.', 'Pas loin ! Encore un essai, plus doucement.', 'T’inquiète, on la refait plus lentement.']

function readFlag(key: string) {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeFlag(key: string) {
  try {
    localStorage.setItem(key, '1')
  } catch {
    // Private storage unavailable: the goal message may simply show again.
  }
}

/** End of a session: the tip of the day and the real-life mission (sections 8.3, 8.11, 8.14). */
export function SessionEnd({ chapter, onHome }: { chapter: number; onHome: () => void }) {
  const profile = useApp((state) => state.profile)
  const [tip, setTip] = useState<Tip | null>(null)
  const [mission, setMission] = useState<{ mission: Mission; done: boolean } | null>(null)

  useEffect(() => {
    writeFlag(`tip-shown:${dayKey()}`)
    const level = levelOfStep(profile.currentStep).id
    void pickTip(level, chapter).then(setTip)
    void todayMission(level, chapter).then(setMission)
  }, [chapter, profile.currentStep])

  return (
    <div className="space-y-6" data-screen="session-end">
      <h1 className="font-display text-4xl font-bold">Bravo pour aujourd’hui !</h1>
      {tip ? (
        <section className="space-y-2 rounded-3xl bg-surface-2 p-6">
          <h2 className="font-display text-2xl font-bold">L’astuce du jour</h2>
          <p className="text-lg">{tip.text_fr}</p>
          {tip.wrong_en && tip.right_en ? (
            <div className="flex flex-wrap items-center gap-4">
              <p className="text-lg" lang="en">
                <span className="text-ink-2 line-through">{tip.wrong_en}</span> → <strong>{tip.right_en}</strong>
              </p>
              <Listen text={tip.right_en} hotkeys={false} label="Écouter la bonne version" />
            </div>
          ) : null}
        </section>
      ) : null}
      {mission ? (
        <section className="space-y-3 rounded-3xl bg-primary-soft p-6 text-primary-soft-ink">
          <h2 className="font-display text-2xl font-bold">Ta mission dans la vraie vie</h2>
          <p className="text-lg">{mission.mission.text_fr}</p>
          {mission.done ? (
            <p className="font-semibold">Mission faite, bien joué !</p>
          ) : (
            <Button variant="secondary" onClick={() => void setMissionDone().then(() => setMission({ ...mission, done: true }))}>
              C’est fait
            </Button>
          )}
        </section>
      ) : null}
      <Button size="lg" onClick={onHome}>
        À demain !
      </Button>
    </div>
  )
}

export function StepResult({
  step,
  report,
  chapter,
  replay,
  onRetry,
  onNext,
  onStop,
  backTo,
}: {
  step: number
  report: AttemptReport
  chapter: Chapter
  replay: boolean
  onRetry: () => void
  onNext: () => void
  onStop: () => void
  backTo: number | null
}) {
  const reduced = useReducedMotion()
  const dailyGoal = useApp((state) => state.profile.dailyGoalMin)
  const [goalReached, setGoalReached] = useState(false)
  const { outcome, firstPass, passedSteps, failures, mistakes } = report
  const newPercent = firstPass && passedSteps % 10 === 0
  const chapterDone = firstPass && slotOf(step) === 20
  const levelUp = chapterDone && isLevelExam(step) && step < TOTAL_STEPS
  const finished = firstPass && step === TOTAL_STEPS

  useEffect(() => {
    if (outcome.passed && firstPass) playSuccess(newPercent || chapterDone)
    // The daily goal counts every minute of practice, a failed try included (section 8.3).
    const key = `goal-celebrated:${dayKey()}`
    void todaySession().then((session) => {
      if (session.minutes >= dailyGoal && !readFlag(key)) {
        writeFlag(key)
        setGoalReached(true)
      }
    })
  }, [outcome.passed, firstPass, newPercent, chapterDone, dailyGoal])

  const pop = reduced ? {} : { initial: { scale: 0.6, opacity: 0 }, animate: { scale: 1, opacity: 1 }, transition: { type: 'spring' as const, stiffness: 260, damping: 18 } }

  if (!outcome.passed) {
    return (
      <div className="space-y-6" data-screen="result" data-passed="false">
        <h1 className="font-display text-4xl font-bold">{ENCOURAGE[failures % ENCOURAGE.length]}</h1>
        <p className="text-xl">
          Ta note : <strong>{Math.round(outcome.score * 100)} %</strong>. {passRule(step)}
        </p>
        {mistakes.length ? (
          <div className="space-y-2 rounded-2xl bg-surface-2 p-4" data-testid="mistakes">
            <p className="font-semibold">Ce qui a coincé :</p>
            <ul className="space-y-2">
              {mistakes.slice(0, 3).map((mistake, i) => (
                <li key={i}>
                  {mistake.prompt ? <span className="text-ink-2">{mistake.prompt}</span> : null}
                  {mistake.expected ? (
                    <span className="block">
                      Attendu : <strong lang="en">{mistake.expected}</strong>
                      {mistake.given ? (
                        <>
                          {' '}
                          (toi : <span lang="en">{mistake.given}</span>)
                        </>
                      ) : null}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {goalReached ? <p className="rounded-2xl bg-ok p-4 text-lg text-ok-ink">Objectif du jour atteint ! Tu peux continuer ou t’arrêter là.</p> : null}
        {Object.keys(outcome.parts).length ? (
          <ul className="text-lg text-ink-2">
            {Object.entries(outcome.parts).map(([part, value]) => (
              <li key={part}>
                {{ listening: 'Écoute', speaking: 'Parole', words: 'Mots', structures: 'Structures' }[part]} : {Math.round(value * 100)} %
              </li>
            ))}
          </ul>
        ) : null}
        {failures >= 2 ? <p className="rounded-2xl bg-surface-2 p-4 text-lg">Au prochain essai, un coup de pouce t’explique tout avant de commencer.</p> : null}
        <div className="flex flex-wrap gap-3">
          <Button size="lg" onClick={onRetry}>
            On la refait
          </Button>
          <Button variant="ghost" onClick={onStop}>
            Pause
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8 text-center" data-screen="result" data-passed="true">
      {!replay && (newPercent || chapterDone) ? <Celebration big={levelUp || finished} /> : null}
      {replay ? (
        <h1 className="font-display text-4xl font-bold">Bien joué ! Le pourcentage ne bouge pas : c’était pour t’entraîner.</h1>
      ) : (
        <motion.div {...pop} className="space-y-3">
          <p className="font-display text-7xl font-extrabold text-primary">+0,1 %</p>
          <p className="text-2xl font-semibold">{finished ? 'Tu as fini le chemin. 100 % !' : `Te voilà à ${formatPercent(passedSteps)}`}</p>
          {newPercent && !finished ? <p className="text-xl text-ink-2">Un pourcent de plus. Ça avance vraiment.</p> : null}
          {chapterDone ? <p className="font-display text-2xl font-bold text-primary">Nouveau ! {chapter.can_do_fr}.</p> : null}
          {levelUp ? (
            <div className="rounded-3xl bg-primary p-6 text-primary-ink" data-testid="level-up">
              <p className="text-xl">Tu passes au niveau suivant</p>
              <p className="font-display text-5xl font-extrabold">{levelOfStep(step + 1).name}</p>
            </div>
          ) : null}
        </motion.div>
      )}
      <p className="text-ink-2">Note : {Math.round(outcome.score * 100)} %</p>
      {goalReached ? (
        <div className="space-y-4 rounded-3xl bg-ok p-6 text-ok-ink">
          <p className="font-display text-3xl font-bold">Objectif du jour atteint !</p>
          <p className="text-lg">Tu peux continuer, ou t’arrêter là. Les deux sont très bien.</p>
        </div>
      ) : null}
      <div className="flex flex-wrap justify-center gap-3">
        {backTo !== null ? (
          <Button size="lg" onClick={onNext}>
            Revenir à l’étape {backTo}
          </Button>
        ) : step < TOTAL_STEPS ? (
          <Button size="lg" onClick={onNext}>
            {replay ? 'Retour au chemin' : 'Étape suivante'}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={onStop}>
          {goalReached ? 'On s’arrête là' : 'Pause'}
        </Button>
      </div>
      <p className="sr-only">Chapitre {chapterOf(step)}</p>
    </div>
  )
}
