import { Mic, RotateCcw, Users, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../app/ui.tsx'
import { loadSounds } from '../../content/load.ts'
import type { RecordedAudio } from '../../engines/audio/recorder.ts'
import { decodeWav, resample } from '../../engines/audio/wav.ts'
import { speak, stopSpeaking, voiceUrl } from '../../engines/tts.ts'
import { EAR_VOICES } from '../../engines/voices.ts'
import { normalizeContour, pitchContour } from '../../lib/pitch.ts'
import { loadPhones, scorePronunciation, type PronunciationResult } from '../../lib/pronounce.ts'
import type { ItemResult } from '../path/engine.ts'
import { saveRecording } from '../../data/recordings.ts'
import { Listen } from './Listen.tsx'
import type { Screen } from './plan.ts'
import { Verdict } from './screens.tsx'
import { SpeakInput } from './SpeakInput.tsx'

type Try = { heard: string; result: PronunciationResult; audio?: RecordedAudio }
type Sound = Awaited<ReturnType<typeof loadSounds>>[number]
type Curve = (number | null)[]

const MAX_TRIES = 3
const PASS = 70
const STATUS_CLASS = { ok: 'bg-ok text-ok-ink', close: 'bg-almost text-almost-ink', missed: 'bg-miss text-miss-ink' }

/** Pitch curve of the model sentence, from the same Kokoro audio the learner hears. */
async function modelCurve(text: string): Promise<Curve> {
  const response = await fetch(await voiceUrl(text))
  const { samples, sampleRate } = decodeWav(await response.arrayBuffer())
  return normalizeContour(pitchContour(resample(samples, sampleRate, 16_000), 16_000))
}

function path(curve: Curve, width: number, height: number): string {
  const step = width / Math.max(1, curve.length - 1)
  let d = ''
  let pen = false
  curve.forEach((value, i) => {
    if (value === null) {
      pen = false
      return
    }
    const y = height / 2 - Math.max(-12, Math.min(12, value)) * (height / 26)
    d += `${pen ? 'L' : 'M'}${(i * step).toFixed(1)},${y.toFixed(1)} `
    pen = true
  })
  return d
}

/** Two intonation curves on top of each other: the model (violet) and the learner (orange, dashed). */
function Curves({ model, mine }: { model: Curve; mine: Curve }) {
  return (
    <figure className="rounded-2xl bg-surface-2 p-4" data-testid="curves">
      <svg viewBox="0 0 300 100" className="h-28 w-full" role="img" aria-label="Courbes de la mélodie : le modèle et ta voix">
        <path d={path(model, 300, 100)} fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />
        <path d={path(mine, 300, 100)} fill="none" stroke="var(--almost-ink)" strokeWidth="3" strokeLinecap="round" strokeDasharray="6 4" />
      </svg>
      <figcaption className="flex gap-6 text-sm text-ink-2">
        <span>━ Le modèle</span>
        <span>┅ Ta voix</span>
      </figcaption>
    </figure>
  )
}

/**
 * Steps 8 and 19 (section 8.8): say the sentence, each word turns green, orange or red, the
 * CMU dictionary names the sound to work on, then the learner replays their voice against the model, sees
 * both intonation curves, and can try again (the best of three tries counts).
 */
export function PronounceScreen({
  screen,
  onDone,
  testMode,
}: {
  screen: Extract<Screen, { kind: 'pronounce' }>
  onDone: (result: Omit<ItemResult, 'group' | 'part'>) => void
  testMode: boolean
}) {
  const [tries, setTries] = useState<Try[]>([])
  const [again, setAgain] = useState(false)
  const [sounds, setSounds] = useState<Sound[]>([])
  const [curves, setCurves] = useState<{ model: Curve; mine: Curve } | null>(null)
  const [scoring, setScoring] = useState(false)
  // Several voices for the model (section 8.8): the narrator first, then the ear-training voices.
  const [voiceIndex, setVoiceIndex] = useState(-1)
  const voice = voiceIndex < 0 ? undefined : EAR_VOICES[voiceIndex % EAR_VOICES.length]
  const myUrl = useRef<string | null>(null)
  const current = again ? null : (tries.at(-1) ?? null)
  const best = tries.reduce<Try | null>((top, t) => (!top || t.result.score > top.result.score ? t : top), null)

  useEffect(() => {
    void loadSounds().then(setSounds)
    void loadPhones() // the dictionary is ready before the first answer
    return () => {
      stopSpeaking()
      if (myUrl.current) URL.revokeObjectURL(myUrl.current)
    }
  }, [])

  const answer = async (heard: string, audio?: RecordedAudio) => {
    setScoring(true)
    const result = scorePronunciation(screen.text, heard, await loadPhones())
    setScoring(false)
    setTries((all) => [...all, { heard, result, audio }])
    void saveRecording(audio, screen.text, heard, result.score / 100)
    setAgain(false)
    setCurves(null)
    if (myUrl.current) URL.revokeObjectURL(myUrl.current)
    myUrl.current = audio ? URL.createObjectURL(audio.wav) : null
    if (audio) {
      const mine = normalizeContour(pitchContour(audio.samples, 16_000))
      modelCurve(screen.text)
        .then((model) => setCurves({ model, mine }))
        .catch(() => setCurves(null))
    }
  }

  const playMine = () =>
    new Promise<void>((resolve) => {
      if (!myUrl.current) return resolve()
      stopSpeaking()
      const audio = new Audio(myUrl.current)
      audio.onended = () => resolve()
      audio.onerror = () => resolve()
      void audio.play().catch(() => resolve())
    })

  const hints = current ? current.result.sounds.flatMap((id) => sounds.filter((s) => s.id === id)) : []
  const ok = (best?.result.score ?? 0) >= PASS

  return (
    <div className="space-y-6" data-screen="pronounce" data-answer={testMode ? screen.text : undefined}>
      <div className="flex flex-wrap items-center gap-3">
        <Listen key={voiceIndex} text={screen.text} voice={voice} autoPlay />
        <Button variant="ghost" onClick={() => setVoiceIndex(voiceIndex + 1)}>
          <Users className="size-5" aria-hidden /> Une autre voix
        </Button>
      </div>
      <p className="font-display text-3xl font-bold" lang="en">
        {screen.text}
      </p>
      {screen.fr ? <p className="text-ink-2">{screen.fr}</p> : null}
      {scoring ? (
        <p className="text-xl text-ink-2">Je calcule ton score…</p>
      ) : !current ? (
        <>
          <p className="text-xl">{tries.length ? 'Nouvel essai : écoute encore, puis redis-le.' : 'Dis-le, en t’appliquant sur le son du jour.'}</p>
          <SpeakInput key={tries.length} onAnswer={(heard, audio) => void answer(heard, audio)} />
        </>
      ) : (
        <>
          <p className="flex flex-wrap gap-2 text-2xl" lang="en" data-testid="word-scores">
            {current.result.words.map((word, i) => (
              <span key={i} className={`rounded-lg px-2 py-0.5 ${STATUS_CLASS[word.status]}`} title={word.heard ? `Entendu : ${word.heard}` : undefined} data-status={word.status}>
                {word.word}
              </span>
            ))}
          </p>
          <p className="text-xl font-semibold" data-testid="pronounce-score">
            Score : {current.result.score} / 100
          </p>
          {current.audio ? (
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" onClick={() => void playMine()}>
                <Mic className="size-5" aria-hidden /> Ma voix
              </Button>
              <Button variant="secondary" onClick={() => void speak(screen.text, { voice })}>
                <Volume2 className="size-5" aria-hidden /> Le modèle
              </Button>
              <Button
                variant="ghost"
                onClick={async () => {
                  await playMine()
                  await speak(screen.text, { voice })
                }}
              >
                Comparer
              </Button>
            </div>
          ) : null}
          {curves ? <Curves model={curves.model} mine={curves.mine} /> : null}
          {hints.map((sound) => (
            <div key={sound.id} className="rounded-2xl bg-surface-2 p-4">
              <p className="font-semibold">{sound.title_fr}</p>
              <p>{sound.mouth_fr}</p>
            </div>
          ))}
          <Verdict
            ok={ok}
            onNext={() => onDone({ correct: ok, score: (best?.result.score ?? 0) / 100, prompt: screen.text, expected: screen.text, given: best?.heard ?? '' })}
          >
            {tries.length > 1 ? <p>On garde ton meilleur essai : {best?.result.score} / 100.</p> : null}
            {tries.length < MAX_TRIES ? (
              <Button variant="secondary" onClick={() => setAgain(true)}>
                <RotateCcw className="size-5" aria-hidden /> Réessayer
              </Button>
            ) : null}
          </Verdict>
        </>
      )}
    </div>
  )
}
