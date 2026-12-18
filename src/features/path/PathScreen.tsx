import { ArrowLeft, Check, Lock } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useApp } from '../../app/store.ts'
import { Button, IconButton } from '../../app/ui.tsx'
import { db, type StepProgress } from '../../data/db.ts'
import { reviewDoneToday } from '../../data/sessions.ts'
import { countDue } from '../../data/srs.ts'
import { loadChapter } from '../../content/load.ts'
import { formatPercent } from '../../lib/format.ts'
import { ProgressPanel } from '../progress/ProgressPanel.tsx'
import {
  chapterOf,
  firstStepOf,
  levelOfStep,
  STEPS_PER_CHAPTER,
  stepTitle,
  TOTAL_CHAPTERS,
} from './levels.ts'

const ROW = 92
const SWAY = 96

/** Horizontal offset of a stone: the trail winds left and right as it climbs. */
const swayOf = (indexInChapter: number) => Math.round(Math.sin(indexInChapter * 0.9) * SWAY)

export function PathScreen() {
  const navigate = useNavigate()
  const currentStep = useApp((state) => state.profile.currentStep)
  const passedSteps = useApp((state) => state.passedSteps)
  const [rows, setRows] = useState<Map<number, StepProgress>>(new Map())
  const [titles, setTitles] = useState<Map<number, string>>(new Map())
  const currentRef = useRef<HTMLButtonElement>(null)
  const currentChapter = chapterOf(currentStep)
  const [reviewDue, setReviewDue] = useState(false)
  useEffect(() => {
    void Promise.all([countDue(), reviewDoneToday()]).then(([due, done]) =>
      setReviewDue(due > 0 && !done),
    )
  }, [])
  // The step in progress goes through the day's review first, as from the home screen (section 2).
  const open = (step: number) =>
    navigate(step === currentStep && reviewDue ? '/revision' : `/etape/${step}`)

  useEffect(() => {
    void db.stepProgress
      .where('step')
      .belowOrEqual(currentChapter * STEPS_PER_CHAPTER)
      .toArray()
      .then((list) => setRows(new Map(list.map((row) => [row.step, row]))))
  }, [currentChapter])

  useEffect(() => {
    void Promise.all(Array.from({ length: currentChapter }, (_, i) => loadChapter(i + 1))).then(
      (chapters) =>
        setTitles(
          new Map(
            chapters.flatMap((chapter) =>
              chapter ? [[chapter.number, chapter.title_fr] as const] : [],
            ),
          ),
        ),
    )
  }, [currentChapter])

  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'center' })
  }, [rows])

  const chapters = Array.from({ length: TOTAL_CHAPTERS }, (_, i) => TOTAL_CHAPTERS - i)

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 flex items-center gap-4 border-b border-line bg-bg px-6 py-4">
        <IconButton label="Retour à l’accueil" onClick={() => navigate('/')}>
          <ArrowLeft aria-hidden />
        </IconButton>
        <h1 className="font-display text-3xl font-bold">Mon chemin</h1>
        <p className="ml-auto text-lg text-ink-2">
          <span className="font-display text-2xl font-bold text-primary">
            {formatPercent(passedSteps)}
          </span>
          <span className="ml-3">{levelOfStep(currentStep).name}</span>
        </p>
      </header>

      <main className="mx-auto max-w-xl px-6 pt-8 pb-24">
        <ProgressPanel />
        <p className="mb-8 text-center text-ink-2">
          Le sommet, c’est 100 %. Tu montes une étape à la fois.
        </p>
        {chapters.map((chapter) =>
          chapter > currentChapter ? (
            <LockedChapter key={chapter} chapter={chapter} />
          ) : (
            <ChapterTrail
              key={chapter}
              chapter={chapter}
              title={titles.get(chapter)}
              rows={rows}
              currentRef={currentRef}
              onOpen={open}
            />
          ),
        )}
      </main>
    </div>
  )
}

function LockedChapter({ chapter }: { chapter: number }) {
  return (
    <div className="flex items-center justify-center gap-3 py-3 text-lock-ink">
      <Lock className="size-5" aria-hidden />
      <span>Chapitre {chapter} : ???</span>
    </div>
  )
}

function ChapterTrail({
  chapter,
  title,
  rows,
  currentRef,
  onOpen,
}: {
  chapter: number
  title?: string
  rows: Map<number, StepProgress>
  currentRef: React.RefObject<HTMLButtonElement | null>
  onOpen: (step: number) => void
}) {
  // Steps climb upwards: the first step of the chapter sits at the bottom.
  const steps = Array.from(
    { length: STEPS_PER_CHAPTER },
    (_, i) => firstStepOf(chapter) + STEPS_PER_CHAPTER - 1 - i,
  )
  const height = steps.length * ROW
  const points = steps.map(
    (step, i) => `${180 + swayOf(step - firstStepOf(chapter))},${i * ROW + ROW / 2}`,
  )

  return (
    <section className="py-6" aria-label={`Chapitre ${chapter}`}>
      <div className="relative mx-auto w-[360px]" style={{ height }}>
        <svg className="absolute inset-0 text-line" width="360" height={height} aria-hidden>
          <polyline
            points={points.join(' ')}
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="2 14"
          />
        </svg>
        {steps.map((step, i) => {
          const status = rows.get(step)?.status ?? 'locked'
          const best = rows.get(step)?.bestScore
          const style = {
            top: i * ROW + ROW / 2 - 32,
            left: 180 + swayOf(step - firstStepOf(chapter)) - 32,
          }
          if (status === 'locked') {
            return (
              <div
                key={step}
                className="absolute grid size-16 place-items-center rounded-full bg-lock text-lock-ink"
                style={style}
                aria-label="Étape verrouillée"
                role="img"
              >
                <Lock className="size-6" aria-hidden />
              </div>
            )
          }
          const current = status === 'current'
          return (
            <Fragment key={step}>
              <button
                ref={current ? currentRef : undefined}
                type="button"
                onClick={() => onOpen(step)}
                style={style}
                aria-label={`Étape ${step}, ${stepTitle(step)}${current ? ', en cours' : `, réussie${best != null ? `, meilleure note ${best} %` : ''}`}`}
                className={`absolute grid size-16 place-items-center rounded-full font-display text-xl font-bold transition-transform hover:scale-105 ${
                  current
                    ? 'animate-glow border-4 border-primary bg-surface text-primary'
                    : 'bg-primary text-primary-ink shadow-soft'
                }`}
              >
                {current ? step : <Check className="size-7" strokeWidth={3} aria-hidden />}
              </button>
              {!current && best != null ? (
                <span
                  className="absolute w-16 text-center text-sm font-semibold text-ink-2"
                  style={{ top: style.top + 66, left: style.left }}
                >
                  {best} %
                </span>
              ) : null}
              {current ? (
                <Button
                  className="absolute"
                  style={{ top: style.top + 8, left: style.left + 80 }}
                  onClick={() => onOpen(step)}
                >
                  Continuer
                </Button>
              ) : null}
            </Fragment>
          )
        })}
      </div>
      <h2 className="mt-4 text-center font-display text-xl font-semibold text-ink">
        Chapitre {chapter}
        {title ? ` : ${title}` : ''}
      </h2>
    </section>
  )
}
