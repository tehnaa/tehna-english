import { Mic, Play, Square, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../../app/store.ts'
import { Button } from '../../app/ui.tsx'
import { transcribe } from '../../engines/stt.ts'
import {
  MicError,
  startRecording,
  type MicErrorKind,
  type RecordedAudio,
  type RecordingSession,
} from '../../engines/audio/recorder.ts'

const MAX_TEST_MS = 10_000

const HELP: Record<MicErrorKind, { title: string; steps: string[] }> = {
  denied: {
    title: 'Windows bloque le micro',
    steps: [
      'Ouvre les Paramètres de Windows.',
      'Va dans Confidentialité et sécurité, puis Microphone.',
      'Active « Autoriser les applications de bureau à accéder au microphone ».',
      'Reviens ici et appuie de nouveau sur le micro.',
    ],
  },
  'no-device': {
    title: 'Aucun micro trouvé',
    steps: ['Branche un micro ou un casque avec micro.', 'Attends quelques secondes.', 'Appuie de nouveau sur le micro.'],
  },
  busy: {
    title: 'Le micro est déjà pris',
    steps: ['Ferme les applis qui l’utilisent (Discord, Teams, Zoom…).', 'Appuie de nouveau sur le micro.'],
  },
  unknown: {
    title: 'Le micro ne répond pas',
    steps: [
      'Débranche puis rebranche ton micro.',
      'Appuie de nouveau sur le micro.',
      'Si ça bloque encore, continue : tu pourras régler ça plus tard dans les réglages.',
    ],
  },
}

/** A short two-note chime, to check the speakers without any model. */
export function playChime() {
  const context = new AudioContext()
  const gain = context.createGain()
  gain.connect(context.destination)
  ;[660, 880].forEach((frequency, i) => {
    const osc = context.createOscillator()
    osc.frequency.value = frequency
    osc.connect(gain)
    const start = context.currentTime + i * 0.18
    gain.gain.setValueAtTime(0.25, start)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35)
    osc.start(start)
    osc.stop(start + 0.36)
  })
  window.setTimeout(() => void context.close(), 1000)
}

export function MicTest({
  onRecorded,
  withTranscript = false,
}: {
  onRecorded?: (audio: RecordedAudio) => void
  withTranscript?: boolean
}) {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'done'>('idle')
  const [heard, setHeard] = useState<string | null>(null)
  const [levels, setLevels] = useState<number[]>([])
  const [error, setError] = useState<MicErrorKind | null>(null)
  const [result, setResult] = useState<{ url: string; audio: RecordedAudio } | null>(null)
  const session = useRef<RecordingSession | null>(null)
  const starting = useRef(false)
  const onRecordedRef = useRef(onRecorded)

  useEffect(() => {
    onRecordedRef.current = onRecorded
  }, [onRecorded])

  useEffect(() => () => session.current?.cancel(), [])
  useEffect(() => () => (result ? URL.revokeObjectURL(result.url) : undefined), [result])

  async function start() {
    if (starting.current || session.current) return
    starting.current = true
    setError(null)
    try {
      session.current = await startRecording((level) => setLevels((prev) => [...prev.slice(-23), level]))
      setPhase('recording')
    } catch (caught) {
      setError(caught instanceof MicError ? caught.kind : 'unknown')
    } finally {
      starting.current = false
    }
  }

  async function stop() {
    const current = session.current
    if (!current) return
    session.current = null
    const audio = await current.stop()
    const url = URL.createObjectURL(audio.wav)
    setResult({ url, audio })
    setLevels([])
    setPhase('done')
    setHeard(null)
    void new Audio(url).play()
    onRecordedRef.current?.(audio)
    if (withTranscript) {
      transcribe(audio.samples)
        .then((text) => setHeard(text || '(rien entendu)'))
        .catch(() => setHeard('je te le dirai dès que les moteurs seront installés (écran suivant).'))
    }
  }

  const stopRef = useRef(stop)
  useEffect(() => {
    stopRef.current = stop
  })

  useEffect(() => {
    if (phase !== 'recording') return
    const timer = window.setTimeout(() => void stopRef.current(), MAX_TEST_MS)
    return () => window.clearTimeout(timer)
  }, [phase])

  // Hold Space to talk, release to stop.
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return
      event.preventDefault()
      void start()
    }
    const up = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return
      event.preventDefault()
      void stopRef.current()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  })

  const recording = phase === 'recording'
  const name = useApp((state) => state.profile.firstName)

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-surface-2 p-6">
        <p className="text-ink-2">Dis à voix haute :</p>
        <p className="mt-1 font-display text-3xl font-bold" lang="en">
          Hello, my name is {name}.
        </p>
        <p className="mt-1 text-ink-2">Bonjour, je m’appelle {name}.</p>
      </div>

      <div className="flex items-center gap-6">
        <button
          type="button"
          onClick={() => void (recording ? stop() : start())}
          aria-pressed={recording}
          aria-label={recording ? 'Appuie pour arrêter' : 'Appuie pour parler'}
          className={`grid size-24 shrink-0 place-items-center rounded-full bg-primary text-primary-ink shadow-soft transition-transform hover:scale-105 ${
            recording ? 'animate-ring' : ''
          }`}
        >
          {recording ? <Square className="size-9" aria-hidden /> : <Mic className="size-10" aria-hidden />}
        </button>
        <div className="flex h-16 flex-1 items-center gap-1" aria-hidden>
          {recording
            ? levels.map((level, i) => (
                <span
                  key={i}
                  className="w-2 rounded-full bg-primary"
                  style={{ height: `${Math.max(8, Math.min(100, level * 400))}%` }}
                />
              ))
            : null}
        </div>
      </div>
      <p className="text-ink-2">{recording ? 'Je t’écoute… Appuie encore pour arrêter.' : 'Ou maintiens la touche Espace pendant que tu parles.'}</p>

      {result && phase === 'done' ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            onClick={() => void new Audio(result.url).play()}
            data-testid="mic-replay"
            data-duration-ms={Math.round(result.audio.durationMs)}
            data-peak={result.audio.peak.toFixed(3)}
          >
            <Play className="size-5" aria-hidden /> Écoute-toi
          </Button>
          {result.audio.peak < 0.02 ? (
            <p className="rounded-2xl bg-almost px-4 py-2 text-almost-ink">
              On t’entend à peine. Rapproche-toi du micro et recommence.
            </p>
          ) : (
            <p className="rounded-2xl bg-ok px-4 py-2 text-ok-ink">Ton micro marche.</p>
          )}
        </div>
      ) : null}
      {withTranscript && phase === 'done' ? (
        <p className="text-lg" data-testid="mic-heard">
          J’ai compris : <span lang="en">{heard ?? '…'}</span>
        </p>
      ) : null}

      {error ? (
        <div className="rounded-3xl bg-almost p-5 text-almost-ink" role="alert">
          <p className="font-semibold">{HELP[error].title}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-6">
            {HELP[error].steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      ) : null}

      <Button variant="ghost" onClick={playChime}>
        <Volume2 className="size-5" aria-hidden /> Tester le son
      </Button>
    </div>
  )
}
