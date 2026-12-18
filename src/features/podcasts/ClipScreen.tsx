import { Radio, Turtle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../app/ui.tsx'
import { alignWords, similarity, toWords } from '../../lib/text.ts'
import type { ItemResult } from '../path/engine.ts'
import type { Screen } from '../steps/plan.ts'
import { Verdict } from '../steps/screens.tsx'
import { SpeakInput } from '../steps/SpeakInput.tsx'
import { markClipUsed } from './clips.ts'

/**
 * A sentence from a real podcast (steps 4 and 12 from A2): the learner plays it as often as they want,
 * slower if needed, then writes or says it. Each word turns green (heard) or orange (missed).
 */
export function ClipScreen({ screen, onDone, testMode }: { screen: Extract<Screen, { kind: 'clip' }>; onDone: (result: Omit<ItemResult, 'group' | 'part'>) => void; testMode: boolean }) {
  const [given, setGiven] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)

  const play = (rate = 1) => {
    const element = audio.current ?? new Audio(screen.file)
    audio.current = element
    element.preservesPitch = true
    element.playbackRate = rate
    element.currentTime = screen.start
    element.ontimeupdate = () => {
      if (element.currentTime >= screen.end) element.pause()
    }
    void element.play().catch(() => {})
  }
  const playRef = useRef(play)
  useEffect(() => {
    playRef.current = play
  })
  useEffect(() => {
    if (!testMode) playRef.current()
    return () => audio.current?.pause()
  }, [testMode])

  const score = given === null ? 0 : similarity(screen.text, given)
  const ok = score >= (screen.group === 'dictation' ? 0.8 : 0.7)
  const ops = given === null ? [] : alignWords(toWords(screen.text), toWords(given)).filter((op) => op.expected)

  return (
    <div className="space-y-6" data-screen="clip" data-answer={testMode ? screen.text : undefined}>
      <p className="inline-flex items-center gap-2 rounded-full bg-primary-soft px-4 py-1 text-primary-soft-ink">
        <Radio className="size-4" aria-hidden /> Vrai accent : {screen.source}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button size="lg" onClick={() => play()}>
          Réécouter
        </Button>
        <Button variant="secondary" onClick={() => play(0.75)}>
          <Turtle className="size-5" aria-hidden /> Plus lent
        </Button>
      </div>
      {given === null ? (
        <>
          <p className="text-xl">Écris (ou dis) ce que tu entends. C’est un vrai podcast : prends ton temps.</p>
          <SpeakInput onAnswer={setGiven} />
        </>
      ) : (
        <Verdict
          ok={ok}
          onNext={() => {
            if (screen.id) void markClipUsed(screen.id)
            onDone({ correct: ok, score, prompt: screen.text, expected: screen.text, given })
          }}
        >
          <p className="text-xl" lang="en">
            {ops.map((op, i) => (
              <span key={i} className={op.kind === 'ok' ? 'font-semibold' : 'underline decoration-wavy decoration-2'}>
                {op.expected}{' '}
              </span>
            ))}
          </p>
        </Verdict>
      )}
    </div>
  )
}
