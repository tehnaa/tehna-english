import { Keyboard, Mic, Square } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useApp } from '../../app/store.ts'
import { Button, inputClass } from '../../app/ui.tsx'
import { MicError, startRecording, type RecordedAudio, type RecordingSession } from '../../engines/audio/recorder.ts'
import { transcribe } from '../../engines/stt.ts'

type Phase = 'idle' | 'listening' | 'transcribing'

const MAX_MS = 60_000

/**
 * Answer by voice (hold Space, or click the mic twice) or by typing. Typing is also the fallback
 * when the microphone or the speech recognition is not available (section 5).
 */
export function SpeakInput({
  onAnswer,
  language = 'en',
  disabled = false,
  maxMs = MAX_MS,
}: {
  onAnswer: (text: string, audio?: RecordedAudio) => void
  language?: 'en' | 'fr'
  disabled?: boolean
  /** Longest recording: 60 s, or the time of a retell round. */
  maxMs?: number
}) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [typing, setTyping] = useState(() => useApp.getState().testMode)
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const session = useRef<RecordingSession | null>(null)
  const busy = useRef(false)
  const pressedAt = useRef(0)
  // A small wave of the voice while recording (section 11): the last levels of the microphone.
  const [levels, setLevels] = useState<number[]>([])
  const actions = useRef({ start: async () => {}, stop: async () => {} })

  useLayoutEffect(() => {
  actions.current.start = async () => {
    if (disabled || busy.current || session.current) return
    busy.current = true
    setProblem(null)
    try {
      setLevels([])
      session.current = await startRecording((level) => setLevels((all) => [...all.slice(-23), level]))
      setPhase('listening')
    } catch (error) {
      setProblem(
        error instanceof MicError && error.kind === 'denied'
          ? 'Windows bloque le micro (Paramètres, Confidentialité et sécurité, Microphone). Écris ta réponse en attendant.'
          : 'Le micro ne répond pas. Écris ta réponse en attendant.',
      )
      setTyping(true)
    } finally {
      busy.current = false
    }
  }

  actions.current.stop = async () => {
    const current = session.current
    if (!current) return
    session.current = null
    const audio = await current.stop()
    if (audio.durationMs < 400) {
      setPhase('idle')
      return
    }
    setPhase('transcribing')
    try {
      const text = await transcribe(audio.samples, language)
      setPhase('idle')
      onAnswer(text, audio)
    } catch {
      setPhase('idle')
      setProblem('La reconnaissance vocale n’est pas encore prête. Écris ta réponse.')
      setTyping(true)
    }
  }
  })

  useEffect(() => () => session.current?.cancel(), [])

  useEffect(() => {
    if (phase !== 'listening') return
    const timer = window.setTimeout(() => void actions.current.stop(), maxMs)
    return () => window.clearTimeout(timer)
  }, [phase, maxMs])

  // Hold Space to talk (section 11).
  useEffect(() => {
    if (typing) return
    const down = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || event.target instanceof HTMLInputElement) return
      event.preventDefault()
      void actions.current.start()
    }
    const up = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.target instanceof HTMLInputElement) return
      event.preventDefault()
      void actions.current.stop()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [typing])

  const listening = phase === 'listening'

  return (
    <div className="space-y-3">
      {typing ? (
        <form
          className="flex flex-wrap gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed.trim()) onAnswer(typed.trim())
          }}
        >
          <input
            className={inputClass}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={language === 'fr' ? 'Écris en français' : 'Écris en anglais'}
            aria-label="Ta réponse"
            lang={language}
            disabled={disabled}
            autoFocus
          />
          <Button type="submit" disabled={disabled || !typed.trim()}>
            Valider
          </Button>
        </form>
      ) : (
        <div className="flex items-center gap-5">
          <button
            type="button"
            // Hold to talk, or click once to start and once to stop (section 8.7).
            onPointerDown={() => {
              if (listening) return void actions.current.stop()
              pressedAt.current = Date.now()
              void actions.current.start()
            }}
            onPointerUp={() => {
              if (session.current && Date.now() - pressedAt.current > 400) void actions.current.stop()
            }}
            onClick={(event) => {
              // Keyboard (Enter) only: a mouse click is already handled by the pointer events.
              if (event.detail === 0) void (listening ? actions.current.stop() : actions.current.start())
            }}
            disabled={disabled || phase === 'transcribing'}
            aria-pressed={listening}
            aria-label={listening ? 'Appuie pour arrêter' : 'Appuie pour parler'}
            className={`grid size-20 shrink-0 place-items-center rounded-full bg-primary text-primary-ink shadow-soft transition-transform hover:scale-105 disabled:opacity-50 ${listening ? 'animate-ring' : ''}`}
          >
            {listening ? <Square className="size-8" aria-hidden /> : <Mic className="size-9" aria-hidden />}
          </button>
          {listening ? (
            <span className="flex h-10 items-end gap-0.5" aria-hidden data-testid="wave">
              {levels.map((level, i) => (
                <span key={i} className="w-1 rounded-full bg-primary" style={{ height: `${Math.max(8, Math.min(100, level * 300))}%` }} />
              ))}
            </span>
          ) : null}
          <p className="text-ink-2" role="status">
            {listening ? 'Je t’écoute…' : phase === 'transcribing' ? 'Je transcris…' : 'Maintiens Espace (ou clique) et parle.'}
          </p>
        </div>
      )}
      <button type="button" onClick={() => setTyping(!typing)} className="inline-flex items-center gap-2 text-ink-2 underline">
        {typing ? <Mic className="size-4" aria-hidden /> : <Keyboard className="size-4" aria-hidden />}
        {typing ? 'Parler plutôt' : 'Écrire plutôt'}
      </button>
      {problem ? <p className="rounded-2xl bg-almost px-4 py-2 text-almost-ink">{problem}</p> : null}
    </div>
  )
}
