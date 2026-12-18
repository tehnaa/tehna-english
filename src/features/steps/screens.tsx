import { Check, CircleAlert, Eye, Languages, Play } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Avatar } from '../../app/Avatar.tsx'
import { Button, useHotkey } from '../../app/ui.tsx'
import type { Chapter } from '../../content/schema.ts'
import { speak, stopSpeaking } from '../../engines/tts.ts'
import { bestMatch, toWords } from '../../lib/text.ts'
import type { ItemResult } from '../path/engine.ts'
import { Listen } from './Listen.tsx'
import { voiceOf, type Screen } from './plan.ts'
import { SpeakInput } from './SpeakInput.tsx'
import { db } from '../../data/db.ts'
import { saveRecording } from '../../data/recordings.ts'

type Done = (result: Omit<ItemResult, 'group' | 'part'>) => void

/** Green or orange box under an answer, with "Continuer" (Enter). */
export function Verdict({ ok, children, onNext }: { ok: boolean; children: ReactNode; onNext: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      onNext()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onNext])
  return (
    <div className={`space-y-3 rounded-3xl p-5 ${ok ? 'bg-ok text-ok-ink' : 'bg-almost text-almost-ink'}`} role="status" data-correct={ok}>
      <p className="flex items-center gap-2 text-xl font-semibold">
        {ok ? <Check aria-hidden /> : <CircleAlert aria-hidden />}
        {ok ? 'Bien joué !' : 'Presque ! On continue, tu progresses.'}
      </p>
      {children}
      <Button onClick={onNext} autoFocus>
        Continuer
      </Button>
    </div>
  )
}

export function IntroScreen({ screen, onNext }: { screen: Extract<Screen, { kind: 'intro' }>; onNext: () => void }) {
  return (
    <div className="space-y-6" data-screen="intro">
      <h2 className="font-display text-3xl font-bold">{screen.title}</h2>
      {screen.body.map((paragraph) => (
        <p key={paragraph} className="text-xl leading-relaxed">
          {paragraph}
        </p>
      ))}
      {screen.examples?.length ? (
        <ul className="space-y-3">
          {screen.examples.map((example) => (
            <li key={example.en} className="flex items-center gap-4 rounded-2xl bg-surface-2 p-4">
              <Listen text={example.en} hotkeys={false} />
              <div>
                <p className="font-display text-xl font-semibold" lang="en">
                  {example.en}
                </p>
                {example.fr ? <p className="text-ink-2">{example.fr}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <Button size="lg" onClick={onNext}>
        J’ai compris
      </Button>
    </div>
  )
}

/** Plays the dialogue line by line with each character's voice. */
export function DialogueScreen({ screen, onNext }: { screen: Extract<Screen, { kind: 'dialogue' }>; onNext: () => void }) {
  const [current, setCurrent] = useState(-1)
  const [played, setPlayed] = useState(false)
  const cancelled = useRef(false)

  async function playAll() {
    cancelled.current = false
    for (let i = 0; i < screen.dialogue.lines.length && !cancelled.current; i++) {
      setCurrent(i)
      const line = screen.dialogue.lines[i]
      await speak(line.en, { voice: voiceOf(screen.dialogue, line.speaker) })
    }
    setCurrent(-1)
    setPlayed(true)
  }

  useEffect(() => {
    let stop = false
    const timer = window.setTimeout(async () => {
      for (let i = 0; i < screen.dialogue.lines.length && !stop; i++) {
        setCurrent(i)
        const line = screen.dialogue.lines[i]
        await speak(line.en, { voice: voiceOf(screen.dialogue, line.speaker) })
      }
      if (stop) return
      setCurrent(-1)
      setPlayed(true)
    }, 300)
    return () => {
      stop = true
      window.clearTimeout(timer)
      stopSpeaking()
    }
  }, [screen])

  return (
    <div className="space-y-6" data-screen="dialogue">
      <h2 className="font-display text-2xl font-bold">{screen.title}</h2>
      <ol className="space-y-3">
        {screen.dialogue.lines.map((line, i) => (
          <li key={i} className={`rounded-2xl p-4 transition-colors ${i === current ? 'bg-primary-soft' : 'bg-surface-2'}`}>
            <p className="flex items-center gap-2 font-semibold text-ink-2">
              <Avatar name={line.speaker} size={28} /> {line.speaker}
            </p>
            {screen.show === 'none' ? (
              <p className="text-ink-2">{i === current ? 'Écoute…' : '· · ·'}</p>
            ) : (
              <p className="font-display text-xl" lang="en">
                {line.en}
              </p>
            )}
            {screen.show === 'both' ? <p className="text-ink-2">{line.fr}</p> : null}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => void playAll()}>
          <Play className="size-5" aria-hidden /> Réécouter
        </Button>
        <Button size="lg" onClick={onNext} disabled={!played && current >= 0}>
          Suivant
        </Button>
      </div>
    </div>
  )
}

/** A useful sentence: listen, read it with its translation, then say it (understandable = 60 %). */
export function ChunkScreen({ screen, onDone, testMode }: { screen: Extract<Screen, { kind: 'chunk' }>; onDone: Done; testMode: boolean }) {
  const [heard, setHeard] = useState<{ text: string; score: number } | null>(null)
  const ok = heard !== null && heard.score >= 0.6
  return (
    <div className="space-y-6" data-screen="chunk" data-answer={testMode ? screen.en : undefined}>
      <Listen text={screen.en} autoPlay />
      <p className="font-display text-3xl font-bold" lang="en">
        {screen.en}
      </p>
      <p className="text-xl text-ink-2">{screen.fr}</p>
      {screen.note ? <p className="rounded-2xl bg-surface-2 p-4">{screen.note}</p> : null}
      {!heard ? (
        <>
          <p className="text-xl">À toi : répète la phrase.</p>
          <SpeakInput
            onAnswer={(text, audio) => {
              const score = bestMatch(text, [screen.en]).score
              void saveRecording(audio, screen.en, text, score)
              setHeard({ text, score })
            }}
          />
        </>
      ) : (
        <Verdict ok={ok} onNext={() => onDone({ correct: ok, score: heard.score, prompt: screen.fr, expected: screen.en, given: heard.text })}>
          <p>
            J’ai compris : « <span lang="en">{heard.text}</span> »
          </p>
          {!ok ? <Button variant="secondary" onClick={() => setHeard(null)}>Réessayer</Button> : null}
        </Verdict>
      )}
    </div>
  )
}

export function ReadingScreen({ screen, onNext }: { screen: Extract<Screen, { kind: 'reading' }>; onNext: () => void }) {
  const [french, setFrench] = useState(false)
  useHotkey('t', () => setFrench((shown) => !shown))
  const kind: Record<Chapter['reading']['kind'], string> = {
    message: 'Un message',
    menu: 'Un menu',
    sign: 'Un panneau',
    announcement: 'Une annonce',
    story: 'Une petite histoire',
    email: 'Un e-mail',
    article: 'Un article',
  }
  return (
    <div className="space-y-6" data-screen="reading">
      <h2 className="font-display text-2xl font-bold">{kind[screen.reading.kind]} à lire</h2>
      <article className="space-y-3 whitespace-pre-line rounded-3xl bg-surface-2 p-6 font-display text-xl leading-relaxed" lang="en">
        {screen.reading.text_en}
      </article>
      {french ? <p className="whitespace-pre-line text-lg text-ink-2">{screen.reading.text_fr}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Listen text={screen.reading.text_en} hotkeys={false} label="Écouter le texte" />
        <Button variant="secondary" onClick={() => setFrench(!french)}>
          <Languages className="size-5" aria-hidden /> {french ? 'Cacher la traduction' : 'Traduire (T)'}
        </Button>
        <Button size="lg" onClick={onNext}>
          Aux questions
        </Button>
      </div>
    </div>
  )
}

export function SameDifferentScreen({ screen, onDone, testMode }: { screen: Extract<Screen, { kind: 'same-different' }>; onDone: Done; testMode: boolean }) {
  const [answer, setAnswer] = useState<boolean | null>(null)
  const same = screen.a === screen.b
  const play = async () => {
    await speak(screen.a, { voice: screen.voices[0] })
    await new Promise((resolve) => setTimeout(resolve, 350))
    await speak(screen.b, { voice: screen.voices[1] })
  }
  const playRef = useRef(play)
  useEffect(() => {
    playRef.current = play
  })
  useEffect(() => {
    void playRef.current()
    return () => stopSpeaking()
  }, [screen])
  const ok = answer === same
  return (
    <div className="space-y-6" data-screen="same-different" data-answer={testMode ? (same ? 'Pareil' : 'Différent') : undefined}>
      <Button variant="secondary" onClick={() => void play()}>
        <Play className="size-5" aria-hidden /> Réécouter les deux mots
      </Button>
      <p className="text-xl">Les deux mots sont pareils, ou différents ?</p>
      {answer === null ? (
        <div className="flex gap-3">
          <Button size="lg" onClick={() => setAnswer(true)}>
            Pareil
          </Button>
          <Button size="lg" variant="secondary" onClick={() => setAnswer(false)}>
            Différent
          </Button>
        </div>
      ) : (
        <Verdict ok={ok} onNext={() => onDone({ correct: ok, score: ok ? 1 : 0, prompt: 'Pareil ou différent ?', expected: same ? 'Pareil' : 'Différent', given: answer ? 'Pareil' : 'Différent' })}>
          <p lang="en">
            {screen.a} / {screen.b}
          </p>
        </Verdict>
      )}
    </div>
  )
}

/** A turn of the role play: the character speaks, the learner answers (scripted line or free with a hint). */
export function TurnScreen({ screen, onDone, testMode, translations }: { screen: Extract<Screen, { kind: 'turn' }>; onDone: Done; testMode: boolean; translations: boolean }) {
  const [heard, setHeard] = useState<{ text: string; score: number } | null>(null)
  const ok = heard !== null && heard.score >= (screen.learner_en ? 0.6 : 0.5)
  return (
    <div className="space-y-6" data-screen="turn" data-answer={testMode ? screen.accepted[0] : undefined}>
      <div className="flex items-center gap-4">
        <Avatar name={screen.persona} />
        <div>
          <p className="font-semibold">{screen.persona}</p>
          <p className="font-display text-2xl" lang="en">
            {screen.tutor_en}
          </p>
          {translations ? <p className="text-ink-2">{screen.tutor_fr}</p> : null}
        </div>
      </div>
      <Listen text={screen.tutor_en} voice={screen.voice} autoPlay />
      {screen.learner_en ? (
        <div className="rounded-2xl bg-surface-2 p-4">
          <p className="text-ink-2">Ta réplique :</p>
          <p className="font-display text-2xl font-semibold" lang="en">
            {screen.learner_en}
          </p>
          {screen.learner_fr ? <p className="text-ink-2">{screen.learner_fr}</p> : null}
        </div>
      ) : (
        <p className="rounded-2xl bg-surface-2 p-4 text-lg">Indice : {screen.hint_fr}</p>
      )}
      {!heard ? (
        <SpeakInput onAnswer={(text) => setHeard({ text, score: bestMatch(text, screen.accepted).score })} />
      ) : (
        <Verdict ok={ok} onNext={() => onDone({ correct: ok, score: heard.score, prompt: screen.tutor_en, expected: screen.accepted[0], given: heard.text })}>
          <p>
            J’ai compris : « <span lang="en">{heard.text}</span> »
          </p>
          {!ok ? (
            <p>
              Tu pouvais dire : « <span lang="en">{screen.accepted[0]}</span> »
            </p>
          ) : null}
        </Verdict>
      )}
    </div>
  )
}

/** Version without the tutor: a reply of two words or more that contains one expected keyword. */
export function keywordsFound(reply: string, keywords: string[]): boolean {
  const words = toWords(reply)
  // A keyword that the normalisation empties ("dollars") would accept any answer: it is ignored.
  const parts = keywords.map(toWords).filter((keyword) => keyword.length > 0)
  return words.length >= 2 && (parts.length === 0 || parts.some((keyword) => keyword.every((part) => words.includes(part))))
}

/** Voice note from a character (step 13, version without the tutor): listen, then answer by voice. */
export function VoiceNoteScreen({ screen, onDone, testMode }: { screen: Extract<Screen, { kind: 'voice-note' }>; onDone: Done; testMode: boolean }) {
  const [showText, setShowText] = useState(false)
  const [showFrench, setShowFrench] = useState(false)
  useHotkey('t', () => setShowFrench((shown) => !shown))
  const [reply, setReply] = useState<string | null>(null)
  const ok = reply !== null && keywordsFound(reply, screen.keywords)
  return (
    <div className="space-y-6" data-screen="voice-note" data-answer={testMode ? `${screen.keywords.join(' ')} thanks` : undefined}>
      <h2 className="flex items-center gap-3 font-display text-2xl font-bold">
        <Avatar name={screen.persona} size={48} /> Un vocal de {screen.persona}
      </h2>
      <div className="flex items-center gap-4 rounded-3xl bg-surface-2 p-5">
        <Listen text={screen.text_en} voice={screen.voice} autoPlay label="Écouter le vocal" />
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setShowText(!showText)}>
            <Eye className="size-5" aria-hidden /> {showText ? 'Cacher le texte' : 'Voir le texte'}
          </Button>
          <Button variant="ghost" onClick={() => setShowFrench(!showFrench)}>
            <Languages className="size-5" aria-hidden /> Traduire (T)
          </Button>
        </div>
      </div>
      {showText ? <p className="font-display text-xl" lang="en">{screen.text_en}</p> : null}
      {showFrench ? <p className="text-lg text-ink-2">{screen.text_fr}</p> : null}
      {reply === null ? (
        <>
          <p className="text-xl">Réponds-lui par un vocal.</p>
          <SpeakInput
            onAnswer={(text, audio) => {
              setReply(text)
              // The exchange is kept like the tutor's voice notes (section 7), with the learner's audio.
              void (async () => {
                const file = await saveRecording(audio, screen.text_en, text, null, 'voice-notes')
                const at = Date.now()
                await db.voiceNotes.bulkAdd([
                  { step: 0, persona: screen.persona, from: 'persona', textEn: screen.text_en, textFr: screen.text_fr, file: null, at },
                  { step: 0, persona: screen.persona, from: 'learner', textEn: text, textFr: null, file, at: at + 1 },
                ])
              })()
            }}
          />
        </>
      ) : (
        <Verdict ok={ok} onNext={() => onDone({ correct: ok, score: ok ? 1 : 0, prompt: screen.text_en, expected: screen.keywords.join(', '), given: reply })}>
          <p>
            J’ai compris : « <span lang="en">{reply}</span> »
          </p>
          {!ok ? <p>Réponds à sa question, par exemple avec : {screen.keywords.join(', ')}.</p> : null}
        </Verdict>
      )}
    </div>
  )
}
