import { X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useApp } from '../../app/store.ts'
import { Button, IconButton } from '../../app/ui.tsx'
import { loadChapter, loadExam, loadSounds, loadTips, loadTransparentWords, loadVocab } from '../../content/load.ts'
import type { Chapter, Exam, VocabEntry } from '../../content/schema.ts'
import { db, type StepStatus } from '../../data/db.ts'
import { formatInt } from '../../lib/format.ts'
import { patternOf, recordFix, recordMistake } from '../path/coach.ts'
import { helpFor, isLevelExam, linkedStep, type ItemResult } from '../path/engine.ts'
import { chapterOf, levelOfStep, slotOf, stepTitle, TOTAL_STEPS } from '../path/levels.ts'
import { failuresOf, recordAttempt, type AttemptReport } from '../path/progress.ts'
import { ExerciseView } from './ExerciseView.tsx'
import { buildPlan, type Screen, type StepPlan } from './plan.ts'
import { PronounceScreen } from './Pronounce.tsx'
import { ChunkScreen, DialogueScreen, IntroScreen, ReadingScreen, SameDifferentScreen, TurnScreen, VoiceNoteScreen } from './screens.tsx'
import { SessionEnd, StepResult } from './StepResult.tsx'
import { Conversation } from '../tutor/Conversation.tsx'
import { tutorAvailable, warmTutor } from '../tutor/tutor.ts'
import { prefetch, setStepSpeed } from '../../engines/tts.ts'
import { exerciseAudio } from '../review/cards.ts'
import { loadStt } from '../../engines/stt.ts'
import { todaySession } from '../../data/sessions.ts'
import { dayKey } from '../../lib/format.ts'
import { TutorVoiceNote } from '../tutor/TutorVoiceNote.tsx'
import { ClipScreen } from '../podcasts/ClipScreen.tsx'
import { CLIPS_FROM_CHAPTER, readyClips } from '../podcasts/clips.ts'

const EXAM_OF_CHAPTER: Record<number, Exam['id']> = { 6: 'a0', 18: 'a1', 31: 'a2', 43: 'b1', 50: 'final' }
const DRAFT_KEY = 'step-draft'

type Draft = { step: number; attempt: number; index: number; items: ItemResult[] }
type Loaded = { plan: StepPlan; chapter: Chapter; vocab: Map<string, VocabEntry>; status: StepStatus; attempt: number; failures: number }

function readDraft(): Draft | null {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Draft | null
  } catch {
    return null
  }
}

function writeDraft(draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    else localStorage.removeItem(DRAFT_KEY)
  } catch {
    // Without storage, a paused step simply starts again.
  }
}

/** Sentences a screen will say: generated ahead so the voice starts at once (section 6). */
function textsOf(screen: Screen): { text: string; voice?: string }[] {
  switch (screen.kind) {
    case 'dialogue':
      return screen.dialogue.lines.map((line) => ({ text: line.en, voice: screen.dialogue.speakers.find((s) => s.name === line.speaker)?.voice }))
    case 'chunk':
      return [{ text: screen.en }]
    case 'pronounce':
      return [{ text: screen.text }]
    case 'turn':
      return [{ text: screen.tutor_en, voice: screen.voice }]
    case 'voice-note':
      return [{ text: screen.text_en, voice: screen.voice }]
    case 'exercise': {
      const audio = exerciseAudio(screen.exercise)
      return audio ? [{ text: audio }] : []
    }
    default:
      return []
  }
}

const TIP_SHOWN = () => `tip-shown:${dayKey()}`

const groupOf = (screen: Screen): ItemResult['group'] =>
  screen.kind === 'exercise' || screen.kind === 'clip' ? screen.group : screen.kind === 'chunk' ? 'repeat' : screen.kind === 'pronounce' ? 'pronounce' : ['turn', 'voice-note', 'tutor-note', 'conversation'].includes(screen.kind) ? 'turn' : 'main'

/** The text that identifies an exercise in the attempts log and the mistakes bank. */
function promptOf(screen: Extract<Screen, { kind: 'exercise' }>): string {
  const e = screen.exercise
  switch (e.type) {
    case 'fix_the_mistake':
      return e.wrong_en
    case 'mcq_audio_meaning':
    case 'type_what_you_hear':
    case 'cloze_audio':
      return e.audio_en
    case 'say_it':
    case 'mcq_fr_to_en':
    case 'order_words':
      return e.prompt_fr
    case 'situation_response':
      return e.situation_fr
    case 'true_false_audio':
      return e.statement_en
    case 'minimal_pair':
      return e.heard
    case 'false_friend':
      return e.word_en
    case 'repeat_sentence':
      return e.text_en
    case 'match_pairs':
      return e.pairs.map((pair) => pair.en).join(' / ')
    case 'retell':
      return e.prompt_fr
  }
}

/** Plays one step of the path: its screens one after the other, then the result (section 8.3). */
export function StepScreen() {
  const navigate = useNavigate()
  const params = useParams()
  const [search] = useSearchParams()
  const currentStep = useApp((state) => state.profile.currentStep)
  const frenchHelp = useApp((state) => state.profile.frenchHelp)
  const testMode = useApp((state) => state.testMode)
  // The step is fixed when the screen opens: passing it moves the profile on, not this screen.
  const [openedOn] = useState(currentStep)
  const step = params.step ? Number(params.step) : openedOn
  const backTo = search.get('retour') ? Number(search.get('retour')) : null

  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [missing, setMissing] = useState(false)
  const [goBack, setGoBack] = useState(false)
  const [index, setIndex] = useState(0)
  const [items, setItems] = useState<ItemResult[]>([])
  const [report, setReport] = useState<AttemptReport | null>(null)
  const [ending, setEnding] = useState(false)
  const [retries, setRetries] = useState(0)
  const startedAt = useRef(0)
  const handled = useRef(-1)
  const [scoring, setScoring] = useState(false)
  // The tutor stopped answering during this step: replay it in its version without the tutor.
  const [noTutor, setNoTutor] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const row = await db.stepProgress.get(step)
      if (!row || row.status === 'locked') {
        navigate('/', { replace: true })
        return
      }
      const chapterNumber = chapterOf(step)
      const chapter = await loadChapter(chapterNumber)
      if (!chapter) {
        if (!cancelled) setMissing(true)
        return
      }
      const failures = await failuresOf(step)
      const help = row.status === 'passed' ? 'none' : helpFor(failures)
      const slot = slotOf(step)
      const usesTutor = slot === 13 || slot === 15 || slot === 16
      const usesClips = (slot === 4 || slot === 12) && chapterNumber >= CLIPS_FROM_CHAPTER && !useApp.getState().testMode
      const [sounds, vocab, exam, previous, tutor, clips, transparent] = await Promise.all([
        loadSounds(),
        loadVocab(),
        isLevelExam(step) ? loadExam(EXAM_OF_CHAPTER[chapterNumber]) : Promise.resolve(null),
        Promise.all([chapterNumber - 1, chapterNumber - 2].filter((n) => n >= 1).map(loadChapter)),
        usesTutor && !noTutor ? tutorAvailable() : Promise.resolve(false),
        usesClips ? readyClips(2) : Promise.resolve([]),
        step === 1 ? loadTransparentWords() : Promise.resolve([]),
      ])
      if (tutor && slot === 15) warmTutor()
      const plan = buildPlan({
        step,
        chapter,
        attempt: row.attempts,
        help,
        frenchHelp,
        sounds,
        exam,
        previous: previous.filter((c): c is Chapter => c !== null),
        tutor,
        clips,
        transparent,
      })
      if (cancelled) return
      const draft = readDraft()
      const resume = draft !== null && draft.step === step && draft.attempt === row.attempts && draft.index < plan.screens.length
      setLoaded({ plan, chapter, vocab, status: row.status, attempt: row.attempts, failures })
      setIndex(resume ? draft.index : 0)
      setItems(resume ? draft.items : [])
      setGoBack(help === 'go-back' && !resume)
      setReport(null)
      setEnding(false)
      setScoring(false)
      handled.current = -1
      startedAt.current = Date.now()
    })()
    return () => {
      cancelled = true
    }
  }, [step, frenchHelp, retries, noTutor, navigate])

  // Pause: the step resumes where it stopped (section 8.3). The first pause of a day where a
  // step was tried shows the tip and the mission of the day first.
  const leave = useRef(async () => {})
  useLayoutEffect(() => {
    leave.current = async () => {
      let shown: boolean
      try {
        shown = localStorage.getItem(TIP_SHOWN()) === '1'
      } catch {
        shown = true
      }
      if (!shown && !ending && (await todaySession()).stepsTried.length > 0) {
        setEnding(true)
        return
      }
      navigate('/')
    }
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void leave.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // A retry speaks more slowly; the next sentences and the speech recognition load in advance.
  useEffect(() => {
    setStepSpeed(loaded?.plan.slow ? 0.85 : 1)
    return () => setStepSpeed(1)
  }, [loaded])
  useEffect(() => {
    if (!loaded || testMode) return
    const ahead = loaded.plan.screens.slice(index, index + 3).flatMap(textsOf)
    void prefetch(ahead)
    if (index === 0) void loadStt().catch(() => {})
  }, [loaded, index, testMode])

  const finish = useCallback(
    async (all: ItemResult[]) => {
      if (!loaded) return
      setScoring(true)
      writeDraft(null)
      const result = await recordAttempt({
        step,
        items: all,
        durationMs: Date.now() - startedAt.current,
        helpUsed: loaded.failures >= 2,
        chapter: loaded.chapter,
        vocab: loaded.vocab,
      })
      const tips = await loadTips()
      for (const item of all) {
        const pattern = item.prompt ? patternOf(tips, item.prompt) : null
        if (!pattern) continue
        if (item.correct) await recordFix(pattern)
        else await recordMistake(pattern, item.prompt!)
      }
      await useApp.getState().load()
      setReport(result)
    },
    [loaded, step],
  )

  const next = useCallback(
    (result?: Omit<ItemResult, 'group' | 'part'>) => {
      if (!loaded || handled.current === index) return
      handled.current = index
      const screen = loaded.plan.screens[index]
      const all = result ? [...items, { ...result, group: groupOf(screen), part: screen.kind === 'exercise' ? screen.part : undefined }] : items
      const nextIndex = index + 1
      setItems(all)
      if (nextIndex >= loaded.plan.screens.length) {
        void finish(all)
        return
      }
      writeDraft({ step, attempt: loaded.attempt, index: nextIndex, items: all })
      setIndex(nextIndex)
    },
    [loaded, index, items, finish, step],
  )

  let body = null
  if (missing) {
    body = (
      <div className="space-y-6">
        <h1 className="font-display text-4xl font-bold">{stepTitle(step)}</h1>
        <p className="text-xl">Ce chapitre se prépare encore. Il arrive dans la prochaine version de l’appli.</p>
        <Button onClick={() => navigate('/')}>Retour à l’accueil</Button>
      </div>
    )
  } else if (!loaded) {
    body = <p className="text-ink-2">Je prépare l’étape…</p>
  } else if (scoring && !report) {
    body = <p className="text-xl text-ink-2">Je compte tes points…</p>
  } else if (ending) {
    body = <SessionEnd chapter={chapterOf(step)} onHome={() => navigate('/')} />
  } else if (report) {
    body = (
      <StepResult
        step={step}
        report={report}
        chapter={loaded.chapter}
        replay={loaded.status === 'passed'}
        backTo={backTo}
        onRetry={() => setRetries((value) => value + 1)}
        onStop={() => setEnding(true)}
        onNext={() => navigate(backTo !== null ? `/etape/${backTo}` : loaded.status === 'passed' ? '/chemin' : `/etape/${Math.min(step + 1, TOTAL_STEPS)}`, { replace: true })}
      />
    )
  } else if (goBack) {
    const linked = linkedStep(step)
    body = (
      <div className="space-y-6">
        <h1 className="font-display text-4xl font-bold">Cette étape te résiste un peu</h1>
        <p className="text-xl">
          C’est normal. {linked ? `On refait l’étape ${linked}, qui la prépare, puis tu reviens ici. Tu ne perds rien.` : 'Prends une pause, puis réessaie.'}
        </p>
        <div className="flex flex-wrap gap-3">
          {linked ? (
            <Button size="lg" onClick={() => navigate(`/etape/${linked}?retour=${step}`)}>
              Refaire l’étape {linked}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={() => setGoBack(false)}>
            Réessayer quand même
          </Button>
        </div>
      </div>
    )
  } else {
    const screen = loaded.plan.screens[index]
    const key = `${step}-${loaded.attempt}-${index}`
    const { translations } = loaded.plan
    switch (screen.kind) {
      case 'intro':
        body = <IntroScreen key={key} screen={screen} onNext={() => next()} />
        break
      case 'dialogue':
        body = <DialogueScreen key={key} screen={screen} onNext={() => next()} />
        break
      case 'reading':
        body = <ReadingScreen key={key} screen={screen} onNext={() => next()} />
        break
      case 'chunk':
        body = <ChunkScreen key={key} screen={screen} onDone={next} testMode={testMode} />
        break
      case 'same-different':
        body = <SameDifferentScreen key={key} screen={screen} onDone={next} testMode={testMode} />
        break
      case 'pronounce':
        body = <PronounceScreen key={key} screen={screen} onDone={next} testMode={testMode} />
        break
      case 'turn':
        body = <TurnScreen key={key} screen={screen} onDone={next} testMode={testMode} translations={translations} />
        break
      case 'voice-note':
        body = <VoiceNoteScreen key={key} screen={screen} onDone={next} testMode={testMode} />
        break
      case 'tutor-note':
        body = (
          <TutorVoiceNote
            key={key}
            personaId={screen.personaId}
            topic={screen.topic}
            fallback={screen.fallback}
            level={levelOfStep(step).id}
            step={step}
            testMode={testMode}
            onDone={next}
          />
        )
        break
      case 'clip':
        body = <ClipScreen key={key} screen={screen} onDone={next} testMode={testMode} />
        break
      case 'conversation':
        body = (
          <Conversation
            key={key}
            chapter={loaded.chapter}
            step={step}
            level={levelOfStep(step).id}
            testMode={testMode}
            onDone={next}
            onFallback={() => {
              writeDraft(null)
              setNoTutor(true)
            }}
          />
        )
        break
      case 'exercise':
        body = (
          <ExerciseView
            key={key}
            exercise={screen.exercise}
            translations={translations}
            slow={false}
            mode={screen.mode}
            onDone={(result) => next({ correct: result.correct, score: result.score, prompt: promptOf(screen), expected: result.expected, given: result.given })}
          />
        )
        break
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center gap-4 px-6 pt-5">
        <IconButton label="Pause (Échap)" onClick={() => void leave.current()}>
          <X aria-hidden />
        </IconButton>
        <span className="text-ink-2">
          Étape {formatInt(step)} sur {formatInt(TOTAL_STEPS)}
        </span>
        {loaded && !report && !ending ? (
          <div className="ml-4 h-2 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Avancement dans l’étape" aria-valuenow={index}>
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(index / loaded.plan.screens.length) * 100}%` }} />
          </div>
        ) : null}
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 py-8" data-step={step}>
        {loaded && !report && !ending && !goBack && index === 0 ? (
          <p className="mb-2 text-lg text-ink-2">
            Chapitre {chapterOf(step)}, « {loaded.chapter.title_en} » : {loaded.plan.title}
          </p>
        ) : null}
        {body}
      </main>
    </div>
  )
}
