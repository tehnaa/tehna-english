import { Languages, Lightbulb, Turtle, Volume2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useApp } from '../../app/store.ts'
import { transcribe } from '../../engines/stt.ts'
import { asRecording, startHandsFree, type HandsFree } from '../../engines/vad.ts'
import { Avatar } from '../../app/Avatar.tsx'
import { Button, useHotkey } from '../../app/ui.tsx'
import type { Chapter } from '../../content/schema.ts'
import { db } from '../../data/db.ts'
import { addNotes } from '../../data/srs.ts'
import { saveRecording } from '../../data/recordings.ts'
import type { RecordedAudio } from '../../engines/audio/recorder.ts'
import { chatStream } from '../../engines/llm.ts'
import { currentProfile, useEngines } from '../../engines/engines.ts'
import { LLM_BY_TIER } from '../../engines/profile.ts'
import { speak, stopSpeaking } from '../../engines/tts.ts'
import { translate } from '../../engines/translate.ts'
import { PERSONAS } from '../../engines/voices.ts'
import { recordMistake } from '../path/coach.ts'
import type { ItemResult } from '../path/engine.ts'
import type { LevelId } from '../path/levels.ts'
import { SLOW_SPEED } from '../steps/Listen.tsx'
import { SpeakInput } from '../steps/SpeakInput.tsx'
import {
  analyzeTurn,
  cleanSpoken,
  conversationMessages,
  conversationPassed,
  endReport,
  isUnderstandable,
  markTutorDown,
  MIN_SENTENCES,
  patternId,
  suggest,
  takeSentences,
  type Report,
  type Suggestions,
  type Turn,
  type TurnAnalysis,
  type TutorContext,
} from './tutor.ts'

type Line = {
  id: number
  who: 'tutor' | 'learner'
  en: string
  fr?: string | null
  analysis?: TurnAnalysis | null
  waiting?: boolean
  disputed?: boolean
  suggestions?: Suggestions | null
}
type Phase = 'thinking' | 'speaking' | 'your-turn' | 'french' | 'ending' | 'report' | 'down'
type Outcome = { report: Report | null; passed: boolean; understood: number; minutes: number }

/** After this many sentences from the learner, the conversation ends by itself. */
const MAX_TURNS = 15

function Persona({ name, status }: { name: string; status: string }) {
  return (
    <div className="flex items-center gap-4">
      <Avatar name={name} size={64} />
      <div>
        <p className="font-display text-2xl font-bold">{name}</p>
        <p className="text-ink-2" role="status">
          {status}
        </p>
      </div>
    </div>
  )
}

function SayButtons({ text, voice }: { text: string; voice?: string }) {
  return (
    <>
      <button type="button" className="inline-flex items-center gap-1 text-ink-2 underline" onClick={() => void speak(text, { voice })}>
        <Volume2 className="size-4" aria-hidden /> Réécouter
      </button>
      <button type="button" className="inline-flex items-center gap-1 text-ink-2 underline" onClick={() => void speak(text, { voice, speed: SLOW_SPEED })}>
        <Turtle className="size-4" aria-hidden /> Plus lent
      </button>
    </>
  )
}

/**
 * Step 16 with the AI tutor (sections 8.6 and 9): the character's reply is streamed and read
 * sentence by sentence, each sentence of the learner gets an analysis with at most one correction, and
 * the end report decides the step. If Ollama stops, `onFallback` switches to the guided version.
 */
export function Conversation({
  chapter,
  step,
  level,
  testMode,
  onDone,
  onFallback,
}: {
  chapter: Chapter
  step: number
  level: LevelId
  testMode: boolean
  onDone: (result: Omit<ItemResult, 'group' | 'part'>) => void
  onFallback: () => void
}) {
  const persona = PERSONAS[chapter.roleplay.persona_id]
  const { roleplay } = chapter
  const guided = level === 'A0' || level === 'A1'
  const [lines, setLines] = useState<Line[]>([])
  const [phase, setPhase] = useState<Phase>('thinking')
  const [help, setHelp] = useState<{ fr: string; en: string } | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  // Section 5: when the first words take more than 8 s twice in a row, offer a lighter model.
  const slowReplies = useRef(0)
  const [lighter, setLighter] = useState<{ model: string; state: 'offer' | 'pulling' | 'done' | 'error' } | null>(null)
  const turns = useRef<Turn[]>([])
  // Per turn of the learner: their audio and the correction, kept with the conversation (section 7).
  const kept = useRef(new Map<number, { file: string | null; analysis: TurnAnalysis | null }>())
  const checks = useRef<Promise<boolean>[]>([])
  const nextId = useRef(0)
  const startedAt = useRef(0)
  const started = useRef(false)
  const alive = useRef(true)
  const flow = useRef({
    reply: async () => {},
    answer: async (_said: string, _audio?: RecordedAudio) => {},
    french: async (_said: string) => {},
    finish: async () => {},
    suggestFor: async (_line: Line) => {},
    translateLine: async (_line: Line) => {},
  })

  useLayoutEffect(() => {
    const context: TutorContext = { personaId: persona.id, name: persona.name, level, roleplay }
    const patch = (id: number, change: Partial<Line>) => setLines((all) => all.map((line) => (line.id === id ? { ...line, ...change } : line)))
    const learnerTurns = () => turns.current.filter((turn) => turn.who === 'learner').length
    const tutorLast = () => turns.current.findLast((turn) => turn.who === 'tutor')?.en ?? ''

    flow.current.reply = async () => {
      setPhase('thinking')
      setHelp(null)
      const id = nextId.current++
      setLines((all) => [...all, { id, who: 'tutor', en: '' }])
      let full = ''
      let pending = ''
      let voice: Promise<void> = Promise.resolve()
      const say = (sentence: string) => {
        const clean = cleanSpoken(sentence)
        if (!clean) return
        voice = voice
          .then(() => {
            if (!alive.current) return
            setPhase('speaking')
            return speak(clean, { voice: persona.voice })
          })
          .catch(() => {})
      }
      try {
        const { firstTokenMs } = await chatStream(conversationMessages(context, turns.current), {
          onDelta: (delta) => {
            full += delta
            pending += delta
            const { sentences, rest } = takeSentences(pending)
            pending = rest
            sentences.forEach(say)
            patch(id, { en: cleanSpoken(full) })
          },
        })
        slowReplies.current = (firstTokenMs ?? 0) > 8000 ? slowReplies.current + 1 : 0
        if (slowReplies.current === 2) {
          const { llm } = await currentProfile()
          const ladder = [LLM_BY_TIER.high, LLM_BY_TIER.mid, LLM_BY_TIER.low]
          const next = ladder[ladder.indexOf(llm) + 1]
          if (next) setLighter({ model: next, state: 'offer' })
        }
      } catch (error) {
        window.tehna?.log('warn', 'tutor', `Réplique impossible : ${String(error)}`)
        full = ''
      }
      const said = cleanSpoken(full)
      if (!said) {
        markTutorDown()
        setPhase('down')
        return
      }
      say(pending)
      patch(id, { en: said })
      turns.current.push({ who: 'tutor', en: said })
      if (guided) void flow.current.suggestFor({ id, who: 'tutor', en: said })
      await voice
      if (alive.current) setPhase('your-turn')
    }

    flow.current.answer = async (said: string, audio?: RecordedAudio) => {
      const turnIndex = turns.current.length
      const file = saveRecording(audio, tutorLast(), said, null)
      const last = tutorLast()
      const id = nextId.current++
      setLines((all) => [...all, { id, who: 'learner', en: said, waiting: true }])
      turns.current.push({ who: 'learner', en: said })
      checks.current.push(
        analyzeTurn(last, said, level).then(async (analysis) => {
          patch(id, { analysis, waiting: false })
          kept.current.set(turnIndex, { file: await file, analysis })
          return isUnderstandable(analysis, said)
        }),
      )
      if (learnerTurns() >= MAX_TURNS) await flow.current.finish()
      else await flow.current.reply()
    }

    // "Je sais pas dire": the learner says it in French, gets a simple English sentence, then repeats it.
    flow.current.french = async (said: string) => {
      setPhase('thinking')
      let en: string
      try {
        en = await translate(said, 'fr-en')
      } catch {
        en = (await analyzeTurn(tutorLast(), said, level))?.better ?? ''
      }
      setHelp({ fr: said, en: en.trim() })
      setPhase('your-turn')
      if (en.trim()) void speak(en.trim(), { voice: persona.voice, speed: SLOW_SPEED })
    }

    flow.current.finish = async () => {
      setPhase('ending')
      stopSpeaking()
      const understood = (await Promise.all(checks.current)).filter(Boolean).length
      const report = await endReport(context, turns.current)
      const passed = conversationPassed(report?.criteria_met ?? null, roleplay.success_criteria.length, understood, level)
      try {
        const messages = turns.current.map((turn, i) => ({ ...turn, ...kept.current.get(i) }))
        await db.conversations.add({ step, scenario: roleplay.scenario_en, persona: persona.id, level, messages, report, at: Date.now() })
        for (const point of (report?.to_work_fr ?? []).slice(0, 2)) {
          const id = patternId(point.error_pattern)
          if (id) await recordMistake(id, point.point_fr)
        }
        await addNotes(
          (report?.words_to_learn ?? [])
            .slice(0, 6)
            .map((word) => ({ en: word.en.trim(), fr: word.fr.trim(), example_en: word.example_en.trim() }))
            .filter((word) => word.en && word.fr)
            .map((word) => ({ ...word, type: word.en.includes(' ') ? ('chunk' as const) : ('word' as const), source: `conversation-${step}`, tags: ['prof'] })),
        )
      } catch (error) {
        window.tehna?.log('warn', 'tutor', `Rapport non enregistré : ${String(error)}`)
      }
      setOutcome({ report, passed, understood, minutes: Math.max(1, Math.round((Date.now() - startedAt.current) / 60_000)) })
      setPhase('report')
    }

    flow.current.suggestFor = async (line: Line) => {
      patch(line.id, { suggestions: null })
      const suggestions = await suggest(line.en, level)
      if (suggestions) patch(line.id, { suggestions })
    }

    flow.current.translateLine = async (line: Line) => {
      let fr: string
      try {
        fr = await translate(line.en, 'en-fr')
      } catch {
        fr = 'Traduction indisponible pour l’instant.'
      }
      patch(line.id, { fr })
    }
  })

  // Hands-free mode (settings): on the learner's turn the app listens by itself, sentence by sentence.
  // It stops while the character speaks, so the character's voice is never taken for the learner's.
  const handsFree = useApp((state) => state.settings.handsFree)
  const [hearing, setHearing] = useState(false)
  useEffect(() => {
    if (!handsFree || testMode || phase !== 'your-turn') return
    let session: HandsFree | null = null
    let cancelled = false
    void startHandsFree({
      onSpeechStart: () => setHearing(true),
      onSpeech: async (samples) => {
        setHearing(false)
        if (samples.length < 16_000 * 0.4) return
        session?.stop()
        session = null
        try {
          const said = (await transcribe(samples)).trim()
          if (said) void flow.current.answer(said, asRecording(samples))
        } catch (error) {
          window.tehna?.log('warn', 'vad', String(error))
        }
      },
    })
      .then((started) => {
        if (cancelled) started.stop()
        else session = started
      })
      .catch((error) => window.tehna?.log('warn', 'vad', `Mains libres indisponible : ${String(error)}`))
    return () => {
      cancelled = true
      session?.stop()
    }
  }, [handsFree, testMode, phase])

  useEffect(() => {
    alive.current = true
    if (!started.current) {
      started.current = true
      startedAt.current = Date.now()
      void flow.current.reply()
    }
    return () => {
      alive.current = false
      stopSpeaking()
    }
  }, [])

  const learnerCount = lines.filter((line) => line.who === 'learner').length
  const lastTutor = lines.findLast((line) => line.who === 'tutor')
  useHotkey('t', () => {
    if (lastTutor?.en && !lastTutor.fr) void flow.current.translateLine(lastTutor)
  })
  const status = {
    thinking: `${persona.name} réfléchit…`,
    speaking: `${persona.name} parle…`,
    'your-turn': handsFree && !testMode ? (hearing ? 'Je t’écoute…' : 'À toi ! Parle quand tu veux, je t’écoute.') : 'À toi !',
    french: 'Dis-le en français, je te donne la phrase en anglais.',
    ending: 'Je prépare ton bilan…',
    report: 'Conversation terminée',
    down: 'Le prof IA ne répond plus',
  }[phase]
  const expected = roleplay.guided_script[learnerCount % roleplay.guided_script.length].learner_en

  if (phase === 'report' && outcome) {
    const { report, passed, understood, minutes } = outcome
    return (
      <div className="space-y-5" data-screen="conversation-report" data-passed={passed}>
        <h2 className="font-display text-3xl font-bold">Ton bilan avec {persona.name}</h2>
        <p className="text-lg">
          {minutes} min, {understood} phrase{understood > 1 ? 's' : ''} comprise{understood > 1 ? 's' : ''} (il en fallait {MIN_SENTENCES[level]}).
        </p>
        {report ? (
          <>
            <p className="text-lg">{report.summary_fr}</p>
            <div className="rounded-2xl bg-ok p-4 text-ok-ink">
              <p className="font-semibold">Tes points forts</p>
              <ul className="list-disc pl-6">
                {report.strengths_fr.slice(0, 2).map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-2xl bg-almost p-4 text-almost-ink">
              <p className="font-semibold">À travailler</p>
              <ul className="list-disc pl-6">
                {report.to_work_fr.slice(0, 2).map((point) => (
                  <li key={point.point_fr}>{point.point_fr}</li>
                ))}
              </ul>
            </div>
            {report.words_to_learn.length ? (
              <div className="rounded-2xl bg-surface-2 p-4">
                <p className="font-semibold">Ajouté à tes cartes</p>
                <ul>
                  {report.words_to_learn.slice(0, 6).map((word) => (
                    <li key={word.en}>
                      <span lang="en">{word.en}</span> : {word.fr}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : (
          <p className="text-ink-2">Le prof n’a pas pu écrire le bilan, je compte seulement tes phrases.</p>
        )}
        <p className="text-xl font-semibold">{passed ? 'Objectif atteint, bravo !' : 'Pas encore l’objectif. Tu retenteras, avec ce que tu viens d’apprendre.'}</p>
        <Button
          size="lg"
          autoFocus
          onClick={() =>
            onDone({
              correct: passed,
              score: passed ? 1 : Math.min(0.99, understood / MIN_SENTENCES[level]),
              prompt: roleplay.scenario_en,
              expected: roleplay.success_criteria.join(' / '),
              given: `${understood} phrases comprises`,
            })
          }
        >
          Continuer
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-5" data-screen="conversation" data-phase={phase} data-answer={testMode ? expected : undefined}>
      <Persona name={persona.name} status={status} />
      <ol className="space-y-4" aria-label="La conversation">
        {lines.map((line) =>
          line.who === 'tutor' ? (
            <li key={line.id} className="max-w-[90%] space-y-2 rounded-3xl rounded-tl-md bg-surface-2 p-4">
              <p className="font-display text-xl" lang="en">
                {line.en || '…'}
              </p>
              {line.fr ? <p className="text-ink-2">{line.fr}</p> : null}
              {line.en && (phase !== 'thinking' || line !== lastTutor) ? (
                <div className="flex flex-wrap gap-4 text-sm">
                  <SayButtons text={line.en} voice={persona.voice} />
                  {!line.fr ? (
                    <button type="button" className="inline-flex items-center gap-1 text-ink-2 underline" onClick={() => void flow.current.translateLine(line)}>
                      <Languages className="size-4" aria-hidden /> Traduire (T)
                    </button>
                  ) : null}
                  {line === lastTutor && !guided && line.suggestions === undefined ? (
                    <button type="button" className="inline-flex items-center gap-1 text-ink-2 underline" onClick={() => void flow.current.suggestFor(line)}>
                      <Lightbulb className="size-4" aria-hidden /> {level === 'A2' ? 'Qu’est-ce que je peux répondre ?' : 'Un indice'}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {line === lastTutor && line.suggestions === null ? <p className="text-sm text-ink-2">Je cherche des idées…</p> : null}
              {line === lastTutor && line.suggestions ? (
                <div className="space-y-2 rounded-2xl bg-surface p-3" data-testid="suggestions">
                  <p className="text-sm font-semibold">Tu peux répondre :</p>
                  {(level === 'B1' || level === 'B2' ? [line.suggestions.easy] : [line.suggestions.easy, line.suggestions.medium, line.suggestions.bonus]).map((idea) =>
                    level === 'B1' || level === 'B2' ? (
                      <p key={idea.fr}>Indice : {idea.fr}</p>
                    ) : (
                      <button key={idea.en} type="button" className="block text-left" onClick={() => void speak(idea.en)}>
                        <span className="font-semibold" lang="en">
                          {idea.en}
                        </span>{' '}
                        <span className="text-ink-2">({idea.fr})</span>
                      </button>
                    ),
                  )}
                </div>
              ) : null}
            </li>
          ) : (
            <li key={line.id} className="ml-auto max-w-[90%] space-y-2 rounded-3xl rounded-tr-md bg-primary-soft p-4 text-primary-soft-ink">
              <p>
                J’ai compris : « <span lang="en">{line.en}</span> »
              </p>
              {line.analysis?.correction && !line.disputed ? (
                <div className="space-y-1 rounded-2xl bg-surface p-3 text-ink" data-testid="correction">
                  <p>
                    Tu as dit : <span lang="en">{line.analysis.correction.said}</span>
                  </p>
                  <p className="font-semibold">
                    Plus naturel : <span lang="en">{line.analysis.correction.better}</span>
                  </p>
                  <p>Pourquoi : {line.analysis.correction.explain_fr}</p>
                  <div className="flex flex-wrap items-center gap-4 text-sm">
                    <SayButtons text={line.analysis.correction.better} />
                    <span className="text-ink-2">Correction proposée par l’IA, elle peut se tromper.</span>
                    <button type="button" className="underline" onClick={() => setLines((all) => all.map((l) => (l.id === line.id ? { ...l, disputed: true } : l)))}>
                      Pas d’accord
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          ),
        )}
      </ol>

      {lighter ? (
        <div className="space-y-2 rounded-2xl bg-surface-2 p-4" data-testid="lighter-model">
          {lighter.state === 'offer' ? (
            <>
              <p>Le prof met du temps à répondre sur ce PC. Un modèle plus léger répondra plus vite.</p>
              <Button
                variant="secondary"
                onClick={async () => {
                  setLighter({ ...lighter, state: 'pulling' })
                  try {
                    await window.tehna!.ollama.pull(lighter.model)
                    await useApp.getState().updateSettings({ llmModel: lighter.model })
                    await useEngines.getState().init()
                    setLighter({ ...lighter, state: 'done' })
                  } catch {
                    setLighter({ ...lighter, state: 'error' })
                  }
                }}
              >
                Passer au modèle léger
              </Button>
            </>
          ) : null}
          {lighter.state === 'pulling' ? <p>Je télécharge le modèle léger… Tu peux continuer à parler.</p> : null}
          {lighter.state === 'done' ? <p>C’est fait : la prochaine conversation sera plus rapide.</p> : null}
          {lighter.state === 'error' ? <p>Le téléchargement n’a pas marché. Réessaie plus tard dans Réglages, Les moteurs.</p> : null}
        </div>
      ) : null}

      {phase === 'down' ? (
        <div className="space-y-3 rounded-3xl bg-almost p-5 text-almost-ink">
          <p className="text-lg">Le prof IA ne répond plus. On continue avec le jeu de rôle guidé, tu ne perds rien.</p>
          <Button onClick={onFallback}>Continuer sans le prof</Button>
        </div>
      ) : null}

      {phase === 'your-turn' ? (
        <div className="space-y-3">
          {help ? (
            <div className="rounded-2xl bg-surface-2 p-4" data-testid="help">
              {help.en ? (
                <>
                  <p>Dis :</p>
                  <p className="font-display text-2xl font-semibold" lang="en">
                    {help.en}
                  </p>
                  <div className="flex gap-4 text-sm">
                    <SayButtons text={help.en} voice={persona.voice} />
                  </div>
                </>
              ) : (
                <p>Je n’ai pas réussi à traduire. Essaie avec des mots simples.</p>
              )}
            </div>
          ) : null}
          <SpeakInput key={learnerCount} onAnswer={(said, audio) => void flow.current.answer(said, audio)} />
          <div className="flex flex-wrap gap-3">
            <Button variant="ghost" onClick={() => setPhase('french')}>
              Je sais pas dire
            </Button>
            {learnerCount >= MIN_SENTENCES[level] ? (
              <Button variant="secondary" onClick={() => void flow.current.finish()}>
                Terminer la conversation
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {phase === 'french' ? (
        <div className="space-y-3">
          <SpeakInput language="fr" onAnswer={(said) => void flow.current.french(said)} />
          <Button variant="ghost" onClick={() => setPhase('your-turn')}>
            Retour
          </Button>
        </div>
      ) : null}
    </div>
  )
}
