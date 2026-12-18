import { Turtle, Volume2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { speak, stopSpeaking } from '../../engines/tts.ts'

/** Slower voice for the "plus lent" button: Kokoro's own speed sounds better than a slowed clip. */
export const SLOW_SPEED = 0.75

/**
 * The listen buttons of every exercise. `autoPlay` reads the sentence once when it appears.
 * Keyboard: R replays, L replays slowly (section 11).
 */
export function Listen({
  text,
  voice,
  autoPlay = false,
  speed = 1,
  hotkeys = true,
  label = 'Écouter',
}: {
  text: string
  voice?: string
  autoPlay?: boolean
  speed?: number
  hotkeys?: boolean
  label?: string
}) {
  const [playing, setPlaying] = useState(false)
  const playRef = useRef(async (_speed: number) => {})

  useLayoutEffect(() => {
    playRef.current = async (playbackSpeed: number) => {
      setPlaying(true)
      try {
        await speak(text, { voice, speed: playbackSpeed })
      } finally {
        setPlaying(false)
      }
    }
  })

  useEffect(() => {
    if (autoPlay) void playRef.current(speed)
    return () => stopSpeaking()
  }, [text, autoPlay, speed])

  useEffect(() => {
    if (!hotkeys) return
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
      if (event.key === 'r' || event.key === 'R') void playRef.current(speed)
      if (event.key === 'l' || event.key === 'L') void playRef.current(SLOW_SPEED)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hotkeys, speed])

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => void playRef.current(speed)}
        aria-label={`${label} (R)`}
        title={`${label} (R)`}
        className={`grid size-16 place-items-center rounded-full bg-primary text-primary-ink shadow-soft transition-transform hover:scale-105 ${playing ? 'animate-ring' : ''}`}
      >
        <Volume2 className="size-8" aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => void playRef.current(SLOW_SPEED)}
        aria-label="Plus lent (L)"
        title="Plus lent (L)"
        className="grid size-12 place-items-center rounded-full bg-primary-soft text-primary-soft-ink transition-colors hover:bg-line"
      >
        <Turtle className="size-6" aria-hidden />
      </button>
    </div>
  )
}
