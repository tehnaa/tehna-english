import { Eye, Languages } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Avatar } from '../../app/Avatar.tsx'
import { Button, useHotkey } from '../../app/ui.tsx'
import { db } from '../../data/db.ts'
import { saveRecording } from '../../data/recordings.ts'
import type { RecordedAudio } from '../../engines/audio/recorder.ts'
import { speak, stopSpeaking } from '../../engines/tts.ts'
import { PERSONAS, type PersonaId } from '../../engines/voices.ts'
import { recordMistake } from '../path/coach.ts'
import type { ItemResult } from '../path/engine.ts'
import type { LevelId } from '../path/levels.ts'
import { Listen } from '../steps/Listen.tsx'
import { keywordsFound, Verdict } from '../steps/screens.tsx'
import { SpeakInput } from '../steps/SpeakInput.tsx'
import { analyzeTurn, isUnderstandable, patternId, replyToNote, voiceNote, type TurnAnalysis } from './tutor.ts'
import { learner } from '../../content/learner.ts'

type Note = { text_en: string; text_fr: string; keywords: string[] | null }

/**
 * Step 13 with the AI tutor (section 8.7): the character sends a voice note written for the learner,
 * he answers by voice, gets one correction and the natural version, then a short voice reply.
 * The note written in the chapter is used when the tutor cannot write one.
 */
export function TutorVoiceNote({
  personaId,
  topic,
  fallback,
  level,
  step,
  testMode,
  onDone,
}: {
  personaId: PersonaId
  topic: string
  fallback: { text_en: string; text_fr: string; keywords: string[] }
  level: LevelId
  step: number
  testMode: boolean
  onDone: (result: Omit<ItemResult, 'group' | 'part'>) => void
}) {
  const persona = PERSONAS[personaId]
  const [note, setNote] = useState<Note | null>(null)
  const [showText, setShowText] = useState(false)
  const [showFrench, setShowFrench] = useState(false)
  useHotkey('t', () => setShowFrench((shown) => !shown))
  const [reply, setReply] = useState<string | null>(null)
  const [analysis, setAnalysis] = useState<TurnAnalysis | null | undefined>(undefined)
  const [answer, setAnswer] = useState<string | null>(null)
  const started = useRef(false)
  const actions = useRef({ load: async () => {}, answerWith: async (_text: string, _audio?: RecordedAudio) => {} })

  useLayoutEffect(() => {
    actions.current.load = async () => {
      const history = (await db.voiceNotes.orderBy('at').reverse().limit(4).toArray()).reverse().map((row) => `${row.from === 'learner' ? learner().name : persona.name}: ${row.textEn}`)
      const written = await voiceNote({ personaId, name: persona.name, level, topic, history })
      const chosen: Note = written?.text_en.trim() ? { text_en: written.text_en.trim(), text_fr: written.text_fr.trim(), keywords: null } : { ...fallback }
      setNote(chosen)
      await db.voiceNotes.add({ step, persona: personaId, from: 'persona', textEn: chosen.text_en, textFr: chosen.text_fr, file: null, at: Date.now() })
    }
    actions.current.answerWith = async (text: string, audio?: RecordedAudio) => {
      if (!note) return
      setReply(text)
      const file = await saveRecording(audio, note.text_en, text, null, 'voice-notes')
      await db.voiceNotes.add({ step, persona: personaId, from: 'learner', textEn: text, textFr: null, file, at: Date.now() })
      const result = await analyzeTurn(note.text_en, text, level)
      setAnalysis(result)
      const id = patternId(result?.error_pattern)
      if (id && result?.correction) await recordMistake(id, result.correction.said)
      const back = await replyToNote({ personaId, name: persona.name, level }, note.text_en, text)
      if (back) {
        setAnswer(back)
        void speak(back, { voice: persona.voice })
      }
    }
  })

  useEffect(() => {
    if (!started.current) {
      started.current = true
      void actions.current.load()
    }
    return () => stopSpeaking()
  }, [])

  if (!note) return <p className="text-xl text-ink-2">{persona.name} t’enregistre un vocal…</p>

  // With an analysis: understood, on topic, in English. Without one: the chapter's keywords, or
  // (for a note the tutor wrote) a real English answer of three words or more.
  const ok =
    reply !== null &&
    (analysis
      ? isUnderstandable(analysis, reply) && analysis.on_topic
      : note.keywords
        ? keywordsFound(reply, note.keywords)
        : reply.trim().split(/\s+/).length >= 3)

  return (
    <div className="space-y-6" data-screen="tutor-note" data-answer={testMode ? `${fallback.keywords.join(' ')} thanks` : undefined}>
      <h2 className="flex items-center gap-3 font-display text-2xl font-bold">
        <Avatar name={persona.name} size={48} /> Un vocal de {persona.name}
      </h2>
      <div className="flex items-center gap-4 rounded-3xl bg-surface-2 p-5">
        <Listen text={note.text_en} voice={persona.voice} autoPlay label="Écouter le vocal" />
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setShowText(!showText)}>
            <Eye className="size-5" aria-hidden /> {showText ? 'Cacher le texte' : 'Voir le texte'}
          </Button>
          <Button variant="ghost" onClick={() => setShowFrench(!showFrench)}>
            <Languages className="size-5" aria-hidden /> Traduire (T)
          </Button>
        </div>
      </div>
      {showText ? (
        <p className="font-display text-xl" lang="en">
          {note.text_en}
        </p>
      ) : null}
      {showFrench ? <p className="text-lg text-ink-2">{note.text_fr}</p> : null}
      {reply === null ? (
        <>
          <p className="text-xl">Réponds-lui par un vocal.</p>
          <SpeakInput onAnswer={(text, audio) => void actions.current.answerWith(text, audio)} />
        </>
      ) : analysis === undefined ? (
        <p className="text-ink-2">Je lis ta réponse…</p>
      ) : (
        <Verdict ok={ok} onNext={() => onDone({ correct: ok, score: ok ? 1 : 0, prompt: note.text_en, expected: analysis?.better ?? fallback.keywords.join(', '), given: reply })}>
          <p>
            J’ai compris : « <span lang="en">{reply}</span> »
          </p>
          {analysis?.correction ? (
            <p>
              Plus naturel : « <span lang="en">{analysis.correction.better}</span> ». {analysis.correction.explain_fr}
            </p>
          ) : analysis?.better ? (
            <p>
              Un natif dirait : « <span lang="en">{analysis.better}</span> »
            </p>
          ) : null}
          {analysis ? <p className="text-sm">Correction proposée par l’IA, elle peut se tromper.</p> : null}
          {!ok && analysis && !analysis.on_topic ? <p>Réponds bien à sa question.</p> : null}
          {answer ? (
            <p>
              {persona.name} te répond : « <span lang="en">{answer}</span> »
            </p>
          ) : null}
        </Verdict>
      )}
    </div>
  )
}
