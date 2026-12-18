import { Check, CircleAlert, Volume2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../../app/store.ts'
import { Button } from '../../app/ui.tsx'
import type { Exercise } from '../../content/schema.ts'
import { speak, whileTutorThinks } from '../../engines/tts.ts'
import { EAR_VOICES } from '../../engines/voices.ts'
import { alignWords, bestMatch, normalize, similarity, toWords } from '../../lib/text.ts'
import { levelOfStep, type LevelId } from '../path/levels.ts'
import { hashIndex, shuffle } from '../review/cards.ts'
import { judgeAnswer, tutorAvailable } from '../tutor/tutor.ts'
import { saveRecording } from '../../data/recordings.ts'
import type { RecordedAudio } from '../../engines/audio/recorder.ts'
import { Listen } from './Listen.tsx'
import { SpeakInput } from './SpeakInput.tsx'

export type ExerciseResult = { correct: boolean; score: number; given: string; expected: string; durationMs: number }

/** How close an answer must be. Repeating only needs to be understandable (section 4: 60/100). */
export const THRESHOLDS = { say: 0.7, repeat: 0.6, dictation: 0.8 }

/** Small words that a French speaker hears badly and drops in a dictation (section 8.9). */
const SMALL_WORDS = new Set(['to', 'for', 'and', 'can', 'a', 'an', 'the', 'of', 'at', 'in', 'on', 'is', 'are', 'it', 'do', 'does', 'have', 'has', 'will', 'would'])

/** Words to say per retell round, by level: the story must really be told (section 8.4). */
const RETELL_WORDS: Record<LevelId, number> = { A0: 4, A1: 6, A2: 12, B1: 20, B2: 30 }

const PRAISE = ['Bien joué !', 'Parfait !', 'Yes, c’est ça !', 'Exactement !', 'Top !']

export function expectedOf(exercise: Exercise): string {
  switch (exercise.type) {
    case 'mcq_audio_meaning':
    case 'false_friend':
      return exercise.choices_fr[exercise.answer]
    case 'mcq_fr_to_en':
    case 'fix_the_mistake':
      return exercise.choices_en[exercise.answer]
    case 'type_what_you_hear':
    case 'cloze_audio':
      return exercise.audio_en
    case 'say_it':
    case 'situation_response':
      return exercise.accepted_en[0]
    case 'order_words':
      return exercise.answer_en
    case 'true_false_audio':
      return exercise.answer ? 'Vrai' : 'Faux'
    case 'match_pairs':
      return exercise.pairs.map((pair) => `${pair.en} = ${pair.fr}`).join(' · ')
    case 'minimal_pair':
      return exercise.heard
    case 'repeat_sentence':
      return exercise.text_en
    case 'retell':
      return ''
  }
}

/** What the e2e tests must click or type (test mode only). */
function answerForTests(exercise: Exercise, pairOptions: string[]): string {
  switch (exercise.type) {
    case 'cloze_audio':
      return exercise.choices_en.find((choice) => choice.toLowerCase() === exercise.gap.toLowerCase()) ?? exercise.gap
    case 'minimal_pair':
      return pairOptions.find((option) => option === exercise.heard) ?? exercise.heard
    case 'match_pairs':
      return JSON.stringify(exercise.pairs)
    case 'retell':
      return 'I like it a lot.'
    default:
      return expectedOf(exercise)
  }
}

/** Is the expected answer English (so the feedback can offer to listen to it)? */
const expectedIsEnglish = (exercise: Exercise) =>
  !['mcq_audio_meaning', 'false_friend', 'true_false_audio', 'match_pairs', 'retell'].includes(exercise.type)

function Choices({
  options,
  onPick,
  picked,
  correct,
  lang,
}: {
  options: string[]
  onPick: (index: number) => void
  picked: number | null
  correct: number | null
  lang?: string
}) {
  useEffect(() => {
    if (picked !== null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return
      const index = Number(event.key) - 1
      if (index >= 0 && index < options.length) onPick(index)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [options.length, onPick, picked])

  return (
    <div className="grid gap-3">
      {options.map((option, i) => {
        const state = picked === null ? 'idle' : i === correct ? 'right' : i === picked ? 'wrong' : 'idle'
        return (
          <button
            key={option}
            type="button"
            onClick={() => onPick(i)}
            disabled={picked !== null}
            lang={lang}
            className={`flex min-h-14 items-center gap-4 rounded-2xl border-2 px-5 text-left text-lg transition-colors ${
              state === 'right'
                ? 'border-ok-ink bg-ok text-ok-ink'
                : state === 'wrong'
                  ? 'border-almost-ink bg-almost text-almost-ink'
                  : 'border-line bg-surface hover:border-primary'
            }`}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-semibold text-ink-2">{i + 1}</span>
            {option}
          </button>
        )
      })}
    </div>
  )
}

function OrderWords({ answer, onSubmit }: { answer: string; onSubmit: (given: string) => void }) {
  const tiles = useMemo(() => {
    const words = answer.split(/\s+/).map((word, id) => ({ id, word }))
    let mixed = shuffle(words)
    for (let tries = 0; tries < 5 && mixed.every((tile, i) => tile.id === i) && words.length > 1; tries++) mixed = shuffle(words)
    return mixed
  }, [answer])
  const [chosen, setChosen] = useState<number[]>([])
  const word = (id: number) => tiles.find((tile) => tile.id === id)?.word ?? ''

  return (
    <div className="space-y-4">
      <div className="flex min-h-16 flex-wrap gap-2 rounded-2xl border-2 border-dashed border-line p-3" aria-label="Ta phrase">
        {chosen.map((id) => (
          <button key={id} type="button" lang="en" onClick={() => setChosen(chosen.filter((c) => c !== id))} className="rounded-xl bg-primary px-4 py-2 text-lg text-primary-ink">
            {word(id)}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {tiles
          .filter((tile) => !chosen.includes(tile.id))
          .map((tile) => (
            <button key={tile.id} type="button" lang="en" data-tile={tile.word} onClick={() => setChosen([...chosen, tile.id])} className="rounded-xl border-2 border-line bg-surface px-4 py-2 text-lg hover:border-primary">
              {tile.word}
            </button>
          ))}
      </div>
      <Button onClick={() => onSubmit(chosen.map(word).join(' '))} disabled={chosen.length !== tiles.length}>
        Valider
      </Button>
    </div>
  )
}

function MatchPairs({ pairs, onComplete }: { pairs: { en: string; fr: string }[]; onComplete: (mistakes: number) => void }) {
  const left = useMemo(() => shuffle(pairs.map((pair, i) => ({ i, text: pair.en }))), [pairs])
  const right = useMemo(() => shuffle(pairs.map((pair, i) => ({ i, text: pair.fr }))), [pairs])
  const [selected, setSelected] = useState<number | null>(null)
  const [matched, setMatched] = useState<number[]>([])
  const [mistakes, setMistakes] = useState(0)
  const [wrong, setWrong] = useState<number | null>(null)

  function pickRight(i: number) {
    if (selected === null || matched.includes(i)) return
    if (selected === i) {
      const next = [...matched, i]
      setMatched(next)
      setSelected(null)
      if (next.length === pairs.length) onComplete(mistakes)
    } else {
      setMistakes(mistakes + 1)
      setWrong(i)
      window.setTimeout(() => setWrong(null), 600)
    }
  }

  const tile = (active: boolean, done: boolean, bad: boolean) =>
    `min-h-14 rounded-2xl border-2 px-4 text-left text-lg transition-colors ${
      done ? 'border-ok-ink bg-ok text-ok-ink' : bad ? 'border-almost-ink bg-almost text-almost-ink' : active ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:border-primary'
    }`

  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="grid gap-3">
        {left.map((item) => (
          <button key={item.i} type="button" lang="en" disabled={matched.includes(item.i)} onClick={() => setSelected(item.i)} className={tile(selected === item.i, matched.includes(item.i), false)}>
            {item.text}
          </button>
        ))}
      </div>
      <div className="grid gap-3">
        {right.map((item) => (
          <button key={item.i} type="button" disabled={matched.includes(item.i)} onClick={() => pickRight(item.i)} className={tile(false, matched.includes(item.i), wrong === item.i)}>
            {item.text}
          </button>
        ))}
      </div>
    </div>
  )
}

function Countdown({ seconds }: { seconds: number }) {
  const [left, setLeft] = useState(seconds)
  useEffect(() => {
    const timer = window.setInterval(() => setLeft((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return <>{left}</>
}

function Retell({ prompt, durations, minWords, onComplete }: { prompt: string; durations: number[]; minWords: number; onComplete: (texts: string[]) => void }) {
  const [round, setRound] = useState(0)
  const [texts, setTexts] = useState<string[]>([])

  return (
    <div className="space-y-4">
      <p className="text-xl">{prompt}</p>
      <p className="text-ink-2">
        Tour {round + 1} sur 3 : tu as {durations[round]} secondes{round > 0 ? ', un peu plus vite que la dernière fois' : ''}. Il reste <Countdown key={round} seconds={durations[round]} /> s.
      </p>
      <p className="text-ink-2">Dis au moins {minWords} mots : le micro s’arrête tout seul à la fin du temps.</p>
      <SpeakInput
        key={round}
        maxMs={durations[round] * 1000}
        onAnswer={(text) => {
          const next = [...texts, text]
          setTexts(next)
          if (next.length === 3) onComplete(next)
          else setRound(round + 1)
        }}
      />
    </div>
  )
}

/** Runs one exercise of any of the 14 types (section 8.11) and reports how it went. */
export function ExerciseView({
  exercise,
  onDone,
  translations = true,
  mode = 'audio',
  slow = false,
}: {
  exercise: Exercise
  onDone: (result: ExerciseResult) => void
  translations?: boolean
  /** 'reading': the English is shown to read instead of played (step 14). */
  mode?: 'audio' | 'reading'
  /** Retries play the audio more slowly (section 4). */
  slow?: boolean
}) {
  const startedAt = useRef(0)
  const [result, setResult] = useState<ExerciseResult | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [praise, setPraise] = useState(PRAISE[0])
  const [judging, setJudging] = useState(false)
  const [missedSmall, setMissedSmall] = useState<string[]>([])
  const retellWords = RETELL_WORDS[levelOfStep(useApp.getState().profile.currentStep).id]
  const speed = slow ? 0.85 : 1
  const pairKey = exercise.type === 'minimal_pair' ? `${exercise.heard}|${exercise.other}` : ''
  const pairVoice = EAR_VOICES[hashIndex(pairKey, EAR_VOICES.length)]
  // Ear training (HVPT): many voices and several speeds, chosen by a hash so they stay stable.
  const pairSpeed = speed * [0.85, 1, 1.15][hashIndex(`${pairKey}#speed`, 3)]
  const pairOptions =
    exercise.type === 'minimal_pair'
      ? hashIndex(pairKey, 2)
        ? [exercise.heard, exercise.other]
        : [exercise.other, exercise.heard]
      : []

  useEffect(() => {
    startedAt.current = Date.now()
  }, [])
  const expected = expectedOf(exercise)
  const testMode = useApp((state) => state.testMode)

  const finish = (correct: boolean, score: number, given: string) => {
    setPraise(PRAISE[hashIndex(given + expected, PRAISE.length)])
    setResult((current) => current ?? { correct, score, given, expected, durationMs: Date.now() - startedAt.current })
  }

  useEffect(() => {
    if (!result) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      onDone(result)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [result, onDone])

  const choose = (options: string[], correct: number) => (index: number) => {
    setPicked(index)
    finish(index === correct, index === correct ? 1 : 0, options[index])
  }

  const spoken = (accepted: string[], threshold: number) => (text: string, audio?: RecordedAudio) => {
    const { score } = bestMatch(text, accepted)
    void saveRecording(audio, accepted[0], text, score)
    finish(score >= threshold, score, text)
  }

  // A free answer far from the accepted ones gets a second chance with the tutor (section 9).
  const judged = (prompt: string, accepted: string[]) => async (text: string) => {
    const { score } = bestMatch(text, accepted)
    if (score >= THRESHOLDS.say) return finish(true, score, text)
    setJudging(true)
    const level = levelOfStep(useApp.getState().profile.currentStep).id
    const verdict = (await tutorAvailable()) ? await whileTutorThinks(judgeAnswer(prompt, accepted, text, level)) : null
    setJudging(false)
    finish(verdict?.acceptable === true, verdict?.acceptable ? Math.max(score, THRESHOLDS.say) : score, text)
  }
  const freeAnswer = (prompt: string, accepted: string[]) =>
    result ? null : judging ? <p className="text-ink-2">Je vérifie ta phrase…</p> : <SpeakInput onAnswer={(text) => void judged(prompt, accepted)(text)} />

  const listen = (text: string, voice?: string) =>
    mode === 'reading' ? (
      <p className="font-display text-2xl font-semibold" lang="en">
        {text}
      </p>
    ) : (
      <Listen text={text} voice={voice} autoPlay speed={speed} />
    )

  let body: ReactNode
  switch (exercise.type) {
    case 'mcq_audio_meaning': {
      body = (
        <>
          {listen(exercise.audio_en)}
          <p className="text-xl">{exercise.question_fr ?? 'Ça veut dire quoi ?'}</p>
          <Choices options={exercise.choices_fr} onPick={choose(exercise.choices_fr, exercise.answer)} picked={picked} correct={result ? exercise.answer : null} />
        </>
      )
      break
    }
    case 'mcq_fr_to_en':
      body = (
        <>
          {exercise.audio_en ? (
            <>
              {listen(exercise.audio_en)}
              <p className="text-xl">{exercise.prompt_fr}</p>
            </>
          ) : (
            <p className="text-xl">
              Comment on dit : <strong>« {exercise.prompt_fr} »</strong> ?
            </p>
          )}
          <Choices options={exercise.choices_en} onPick={choose(exercise.choices_en, exercise.answer)} picked={picked} correct={result ? exercise.answer : null} lang="en" />
        </>
      )
      break
    case 'type_what_you_hear':
      body = (
        <>
          <Listen text={exercise.audio_en} autoPlay speed={speed} />
          <p className="text-xl">Écris (ou dis) ce que tu entends.</p>
          {!result ? (
            <SpeakInput
              onAnswer={(text) => {
                const score = similarity(exercise.audio_en, text)
                // The little words French speakers drop (section 8.9) are pointed out.
                const heard = new Set(toWords(text))
                setMissedSmall([...new Set(toWords(exercise.audio_en).filter((word) => SMALL_WORDS.has(word) && !heard.has(word)))])
                finish(score >= THRESHOLDS.dictation, score, text)
              }}
            />
          ) : null}
        </>
      )
      break
    case 'say_it':
      body = (
        <>
          <p className="text-xl">
            Dis en anglais : <strong>{exercise.prompt_fr}</strong>
          </p>
          {freeAnswer(exercise.prompt_fr, exercise.accepted_en)}
        </>
      )
      break
    case 'situation_response':
      body = (
        <>
          <p className="text-xl">{exercise.situation_fr}</p>
          {freeAnswer(exercise.situation_fr, exercise.accepted_en)}
        </>
      )
      break
    case 'order_words':
      body = (
        <>
          <p className="text-xl">
            Remets dans l’ordre : <strong>« {exercise.prompt_fr} »</strong>
          </p>
          {!result ? <OrderWords answer={exercise.answer_en} onSubmit={(given) => finish(normalize(given) === normalize(exercise.answer_en), normalize(given) === normalize(exercise.answer_en) ? 1 : 0, given)} /> : null}
        </>
      )
      break
    case 'cloze_audio': {
      const gapped = exercise.audio_en.replace(new RegExp(exercise.gap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '___')
      const correct = exercise.choices_en.findIndex((choice) => choice.toLowerCase() === exercise.gap.toLowerCase())
      body = (
        <>
          <Listen text={exercise.audio_en} autoPlay speed={speed} />
          <p className="font-display text-2xl font-semibold" lang="en">
            {gapped}
          </p>
          <Choices options={exercise.choices_en} onPick={choose(exercise.choices_en, correct)} picked={picked} correct={result ? correct : null} lang="en" />
        </>
      )
      break
    }
    case 'true_false_audio': {
      const options = ['Vrai', 'Faux']
      body = (
        <>
          {listen(exercise.statement_en)}
          {translations ? <p className="text-xl">« {exercise.statement_fr} »</p> : null}
          <p className="text-ink-2">Vrai ou faux ?</p>
          <Choices options={options} onPick={choose(options, exercise.answer ? 0 : 1)} picked={picked} correct={result ? (exercise.answer ? 0 : 1) : null} />
        </>
      )
      break
    }
    case 'match_pairs':
      body = (
        <>
          <p className="text-xl">Relie chaque phrase à sa traduction.</p>
          {!result ? (
            <MatchPairs
              pairs={exercise.pairs}
              onComplete={(mistakes) => finish(mistakes <= 1, Math.max(0, 1 - mistakes / exercise.pairs.length), `${mistakes} erreur(s)`)}
            />
          ) : null}
        </>
      )
      break
    case 'minimal_pair': {
      const correct = pairOptions.indexOf(exercise.heard)
      body = (
        <>
          <Listen text={exercise.heard} voice={pairVoice} autoPlay speed={pairSpeed} />
          <p className="text-xl">Quel mot as-tu entendu ?</p>
          <Choices options={pairOptions} onPick={choose(pairOptions, correct)} picked={picked} correct={result ? correct : null} lang="en" />
          {result ? (
            <div className="flex flex-wrap gap-3">
              {pairOptions.map((word) => (
                <Button key={word} variant="secondary" onClick={() => void speak(word, { voice: pairVoice })}>
                  <Volume2 className="size-5" aria-hidden /> <span lang="en">{word}</span>
                </Button>
              ))}
            </div>
          ) : null}
        </>
      )
      break
    }
    case 'false_friend':
      body = (
        <>
          <div className="flex items-center gap-4">
            <Listen text={exercise.word_en} autoPlay speed={speed} />
            <p className="font-display text-3xl font-bold" lang="en">
              {exercise.word_en}
            </p>
          </div>
          <p className="text-xl">Ça veut vraiment dire quoi ?</p>
          <Choices options={exercise.choices_fr} onPick={choose(exercise.choices_fr, exercise.answer)} picked={picked} correct={result ? exercise.answer : null} />
        </>
      )
      break
    case 'fix_the_mistake':
      body = (
        <>
          <p className="text-xl">Cette phrase a une erreur :</p>
          <p className="font-display text-2xl text-ink-2 line-through" lang="en">
            {exercise.wrong_en}
          </p>
          <p className="text-xl">Laquelle est juste ?</p>
          <Choices options={exercise.choices_en} onPick={choose(exercise.choices_en, exercise.answer)} picked={picked} correct={result ? exercise.answer : null} lang="en" />
        </>
      )
      break
    case 'repeat_sentence':
      body = (
        <>
          <Listen text={exercise.text_en} autoPlay speed={speed} />
          <p className="font-display text-2xl font-semibold" lang="en">
            {exercise.text_en}
          </p>
          {translations ? <p className="text-ink-2">{exercise.text_fr}</p> : null}
          <p className="text-xl">Répète.</p>
          {!result ? <SpeakInput onAnswer={spoken([exercise.text_en], THRESHOLDS.repeat)} /> : null}
        </>
      )
      break
    case 'retell':
      body = !result ? (
        <Retell
          prompt={exercise.prompt_fr}
          durations={exercise.durations_s}
          minWords={retellWords}
          onComplete={(texts) => {
            const rounds = texts.filter((text) => toWords(text).length >= retellWords).length
            finish(rounds === 3, rounds / 3, texts.join(' / '))
          }}
        />
      ) : null
      break
  }

  const explain = exercise.type === 'false_friend' || exercise.type === 'fix_the_mistake' ? exercise.explain_fr : null
  const isText = ['type_what_you_hear', 'say_it', 'situation_response', 'repeat_sentence'].includes(exercise.type)
  const ops = exercise.type === 'type_what_you_hear' && result ? alignWords(toWords(exercise.audio_en), toWords(result.given)) : null

  return (
    <div className="space-y-6" data-exercise={exercise.type} data-answer={testMode ? answerForTests(exercise, pairOptions) : undefined}>
      {body}
      {result ? (
        <div className={`space-y-3 rounded-3xl p-5 ${result.correct ? 'bg-ok text-ok-ink' : 'bg-almost text-almost-ink'}`} role="status" data-correct={result.correct}>
          <p className="flex items-center gap-2 text-xl font-semibold">
            {result.correct ? <Check aria-hidden /> : <CircleAlert aria-hidden />}
            {result.correct ? praise : result.score >= 0.5 ? 'Presque !' : 'Pas grave, voilà la réponse :'}
          </p>
          {isText && result.given ? (
            <p>
              J’ai compris : « <span lang="en">{result.given}</span> »
            </p>
          ) : null}
          {ops ? (
            <p className="text-lg" lang="en">
              {ops
                .filter((op) => op.expected)
                .map((op, i) => (
                  <span key={i} className={op.kind === 'ok' ? 'font-semibold' : 'underline decoration-2'}>
                    {op.expected}{' '}
                  </span>
                ))}
            </p>
          ) : null}
          {!result.correct && expected ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-lg font-semibold" lang={expectedIsEnglish(exercise) ? 'en' : 'fr'}>
                {expected}
              </p>
              {expectedIsEnglish(exercise) ? <Listen text={expected} hotkeys={false} label="Écouter la bonne réponse" /> : null}
            </div>
          ) : null}
          {explain ? <p>{explain}</p> : null}
          {missedSmall.length ? (
            <p data-testid="missed-small">
              Attention aux petits mots : tu as raté <strong lang="en">{missedSmall.join(', ')}</strong>.
            </p>
          ) : null}
          <Button onClick={() => onDone(result)} autoFocus>
            Continuer
          </Button>
        </div>
      ) : (
        <Button variant="ghost" onClick={() => finish(false, 0, '')}>
          Je ne sais pas
        </Button>
      )}
    </div>
  )
}
