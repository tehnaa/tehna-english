import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Button, IconButton } from '../../app/ui.tsx'
import type { Exercise } from '../../content/schema.ts'
import { db, type Card, type Note } from '../../data/db.ts'
import { markReviewDone, todaySession, updateToday } from '../../data/sessions.ts'
import { dayKey } from '../../lib/format.ts'
import { dueCards, recordAnswer } from '../../data/srs.ts'
import { needsRemediation, REVIEW_LIMITS } from '../../engines/srs.ts'
import { prefetch } from '../../engines/tts.ts'
import { useApp } from '../../app/store.ts'
import { SeriesClip } from '../series/SeriesScreen.tsx'
import { ExerciseView, type ExerciseResult } from '../steps/ExerciseView.tsx'
import { exerciseAudio, exerciseForCard, isSpoken, shuffle } from './cards.ts'

type Item = { card: Card; note: Note; exercise: Exercise }

/** A catch-up started today stays due until it is finished, even after closing the app. */
const CATCHUP_KEY = 'catchup-due'
function pendingCatchUp(): number[] {
  try {
    const saved = JSON.parse(localStorage.getItem(CATCHUP_KEY) ?? 'null') as { date: string; ids: number[] } | null
    return saved?.date === dayKey() ? saved.ids : []
  } catch {
    return []
  }
}
function saveCatchUp(ids: number[] | null) {
  try {
    if (ids) localStorage.setItem(CATCHUP_KEY, JSON.stringify({ date: dayKey(), ids }))
    else localStorage.removeItem(CATCHUP_KEY)
  } catch {
    // Without storage, an interrupted catch-up is simply not offered again.
  }
}

/** The review's minutes count in the day's practice (daily goal, streak). */
async function addMinutes(ms: number) {
  const session = await todaySession()
  await updateToday({ minutes: session.minutes + ms / 60_000 })
}

/** Catch-up on forgotten notes: listen and repeat, then find the meaning again. Not saved to FSRS. */
function catchUpExercises(notes: Note[], others: Note[]): Exercise[] {
  return notes.flatMap((note) => {
    const distractors = shuffle(others.filter((o) => o.fr !== note.fr)).slice(0, 2).map((o) => o.fr)
    const choices = shuffle([note.fr, ...distractors])
    return [
      { type: 'repeat_sentence', text_en: note.en, text_fr: note.fr },
      { type: 'mcq_audio_meaning', audio_en: note.en, choices_fr: choices, answer: choices.indexOf(note.fr) },
    ] satisfies Exercise[]
  })
}

/**
 * The daily review (section 8.10): 20 cards and 3 minutes at most, before the step. Below 60 %
 * right, a catch-up on the forgotten notes follows (section 4). It never moves the percentage.
 */
export function ReviewScreen() {
  const navigate = useNavigate()
  const [items, setItems] = useState<Item[] | null>(null)
  const [others, setOthers] = useState<Note[]>([])
  const [index, setIndex] = useState(0)
  const [stage, setStage] = useState<'review' | 'catchup-intro' | 'catchup' | 'end'>('review')
  const [catchUp, setCatchUp] = useState<Exercise[]>([])
  const testMode = useApp((state) => state.testMode)

  // The next sentences are prepared while the learner answers this one.
  useEffect(() => {
    const exercises = stage === 'catchup' ? catchUp : stage === 'review' ? items?.map((item) => item.exercise) : null
    if (!exercises || testMode) return
    const texts = exercises.slice(index, index + 3).map(exerciseAudio)
    void prefetch(texts.filter((text) => text !== null).map((text) => ({ text })))
  }, [stage, items, catchUp, index, testMode])
  const results = useRef<boolean[]>([])
  const forgotten = useRef<Note[]>([])
  const [score, setScore] = useState({ right: 0, total: 0 })
  const startedAt = useRef(0)

  useEffect(() => {
    void (async () => {
      const pool = await db.notes.limit(300).toArray()
      const pending = pendingCatchUp()
      if (pending.length) {
        const notes = (await db.notes.bulkGet(pending)).filter((note): note is Note => note !== undefined)
        setOthers(pool)
        setCatchUp(catchUpExercises(notes, pool))
        setItems([])
        setStage('catchup-intro')
        startedAt.current = Date.now()
        return
      }
      const due = await dueCards(new Date(), REVIEW_LIMITS.cards)
      setOthers(pool)
      setItems(due.map(({ card, note }) => ({ card, note, exercise: exerciseForCard(card, note, pool) })))
      startedAt.current = Date.now()
    })()
  }, [])

  async function answered(result: ExerciseResult) {
    if (!items) return
    const item = items[index]
    await recordAnswer(item.card, result.correct, result.durationMs, isSpoken(item.card))
    results.current.push(result.correct)
    setScore({ right: results.current.filter(Boolean).length, total: results.current.length })
    if (!result.correct && !forgotten.current.some((note) => note.id === item.note.id)) forgotten.current.push(item.note)
    const timeUp = Date.now() - startedAt.current >= REVIEW_LIMITS.ms
    if (index + 1 < items.length && !timeUp) {
      setIndex(index + 1)
      return
    }
    await addMinutes(Date.now() - startedAt.current)
    if (needsRemediation(results.current)) {
      saveCatchUp(forgotten.current.map((note) => note.id!))
      setCatchUp(catchUpExercises(forgotten.current, others))
      setIndex(0)
      startedAt.current = Date.now()
      setStage('catchup-intro')
    } else {
      await markReviewDone()
      setStage('end')
    }
  }

  async function catchUpDone() {
    await addMinutes(Date.now() - startedAt.current)
    saveCatchUp(null)
    await markReviewDone()
    setStage('end')
  }

  // Escape pauses, as everywhere (section 11).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') navigate('/')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center gap-4 px-6 pt-5">
        <IconButton label="Pause (Échap)" onClick={() => navigate('/')}>
          <X aria-hidden />
        </IconButton>
        <span className="text-ink-2">
          {stage === 'review' ? 'Révision du jour' : stage.startsWith('catchup') ? 'Rattrapage' : 'Révision finie'}
          {items && stage === 'review' ? ` : ${index + 1} sur ${items.length}` : ''}
        </span>
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 py-8">
        {items === null ? <p className="text-ink-2">Je prépare tes cartes…</p> : null}
        {items?.length === 0 && stage === 'review' ? (
          <div className="space-y-6">
            <h1 className="font-display text-4xl font-bold">Rien à revoir aujourd’hui</h1>
            <Button size="lg" onClick={() => navigate('/etape', { replace: true })}>
              Passer à l’étape
            </Button>
          </div>
        ) : null}
        {items && items.length > 0 && stage === 'review' ? (
          <div>
            {items[index].note.source.startsWith('series:') ? <SeriesClip key={`s${index}`} source={items[index].note.source} /> : null}
            <ExerciseView key={`r${index}`} exercise={items[index].exercise} onDone={(result) => void answered(result)} />
          </div>
        ) : null}
        {stage === 'catchup-intro' ? (
          <div className="space-y-6">
            <h1 className="font-display text-4xl font-bold">On revoit les mots qui t’ont échappé</h1>
            <p className="text-xl text-ink-2">
              {score.right} sur {score.total} aujourd’hui. C’est normal d’oublier : un petit rattrapage, et ils reviennent.
            </p>
            <Button size="lg" onClick={() => setStage('catchup')}>
              C’est parti
            </Button>
          </div>
        ) : null}
        {stage === 'catchup' && catchUp[index] ? (
          <ExerciseView
            key={`c${index}`}
            exercise={catchUp[index]}
            onDone={() => (index + 1 < catchUp.length ? setIndex(index + 1) : void catchUpDone())}
          />
        ) : null}
        {stage === 'end' ? (
          <div className="space-y-6">
            <h1 className="font-display text-4xl font-bold">Révision faite</h1>
            <p className="text-xl text-ink-2">
              {score.right} sur {score.total} du premier coup. Maintenant, l’étape du jour.
            </p>
            <Button size="lg" onClick={() => navigate('/etape', { replace: true })}>
              Continuer
            </Button>
          </div>
        ) : null}
      </main>
    </div>
  )
}
