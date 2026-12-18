// Builds the screens of a step from the chapter content (section 8.4). Pure: same input, same plan.
import type { Chapter, Exam, Exercise, Part } from '../../content/schema.ts'
import { fill, learner } from '../../content/learner.ts'
import type { FrenchHelp } from '../../data/db.ts'
import { LEARNER_VOICES, EAR_VOICES, PERSONAS, type PersonaId } from '../../engines/voices.ts'
import { isLevelExam, pick, seededShuffle } from '../path/engine.ts'
import { chapterOf, levelOfStep, slotOf, stepTitle } from '../path/levels.ts'

type Sound = { id: string; title_fr: string; explain_fr: string; mouth_fr: string; examples_en: string[]; pairs: { a: string; b: string; a_fr?: string; b_fr?: string }[] }
type Line = { en: string; fr: string }
type Dialogue = Chapter['dialogue']

export type Screen =
  | { kind: 'intro'; title: string; body: string[]; examples?: Line[] }
  | { kind: 'dialogue'; dialogue: Dialogue; show: 'none' | 'en' | 'both'; title: string }
  | { kind: 'chunk'; en: string; fr: string; note?: string }
  | { kind: 'exercise'; exercise: Exercise; group: 'main' | 'repeat' | 'dictation'; part?: Part; mode?: 'audio' | 'reading' }
  | { kind: 'reading'; reading: Chapter['reading'] }
  | { kind: 'same-different'; a: string; b: string; voices: [string, string] }
  | { kind: 'pronounce'; text: string; fr?: string }
  | { kind: 'turn'; persona: string; voice: string; tutor_en: string; tutor_fr: string; learner_en?: string; learner_fr?: string; hint_fr?: string; accepted: string[] }
  | { kind: 'voice-note'; persona: string; voice: string; text_en: string; text_fr: string; keywords: string[] }
  | { kind: 'tutor-note'; personaId: PersonaId; topic: string; fallback: { text_en: string; text_fr: string; keywords: string[] } }
  | { kind: 'conversation' }
  | { kind: 'clip'; id?: number; file: string; start: number; end: number; text: string; source: string; group: 'main' | 'dictation' }

export type StepPlan = { step: number; title: string; screens: Screen[]; translations: boolean; slow: boolean }

export const isScored = (screen: Screen) => !['intro', 'dialogue', 'reading'].includes(screen.kind)

export type PlanInput = {
  step: number
  chapter: Chapter
  attempt: number
  help: 'none' | 'boost' | 'go-back'
  frenchHelp: FrenchHelp
  sounds: Sound[]
  previous: Chapter[]
  exam: Exam | null
  /** Ollama is ready: steps 13 and 16 use the AI tutor instead of their written versions. */
  tutor?: boolean
  /** Chapter 1, step 1: words the learner already knows (banks/transparent-words.json). */
  transparent?: Line[]
  /** Sentences from real podcasts, ready for steps 4 and 12 (from A2). */
  clips?: Clip[]
}

export type Clip = { id?: number; file: string; start: number; end: number; text: string; source: string }

const clipScreens = (clips: Clip[], group: 'main' | 'dictation'): Screen[] => clips.slice(0, 2).map((clip) => ({ kind: 'clip', ...clip, group }))

const ex = (exercise: Exercise, extra: Partial<Extract<Screen, { kind: 'exercise' }>> = {}): Screen => ({
  kind: 'exercise',
  exercise,
  group: 'main',
  ...extra,
})

/** "Find the meaning" built from the chapter's own lines: the right French and two others. */
function meaningOf(line: Line, pool: Line[], seed: number): Exercise {
  const others = seededShuffle(pool.filter((other) => other.fr !== line.fr), seed).slice(0, 2).map((other) => other.fr)
  const choices = seededShuffle([line.fr, ...others], seed + 1)
  return { type: 'mcq_audio_meaning', audio_en: line.en, choices_fr: choices, answer: choices.indexOf(line.fr) }
}

function boostScreen(slot: number, chapter: Chapter, sound: Sound | undefined): Screen {
  const pattern = chapter.pattern
  if (slot === 7 || slot === 8) {
    return { kind: 'intro', title: 'Coup de pouce', body: [sound?.explain_fr ?? chapter.sound.tip_fr, sound?.mouth_fr ?? '', chapter.sound.tip_fr].filter(Boolean), examples: (sound?.examples_en ?? chapter.sound.words).slice(0, 4).map((en) => ({ en, fr: '' })) }
  }
  if (slot === 2 || slot === 3) {
    return { kind: 'intro', title: 'Coup de pouce', body: [fill('Écoute chaque phrase, puis dis-la en même temps que la voix. Pas besoin d’être {parfait|parfaite} : il faut juste qu’on te comprenne.')], examples: chapter.chunks.map((chunk) => ({ en: chunk.en, fr: chunk.note_fr ? `${chunk.fr} (${chunk.note_fr})` : chunk.fr })) }
  }
  if (slot === 17) {
    return { kind: 'intro', title: 'Coup de pouce', body: chapter.pitfalls.map((pitfall) => `On ne dit pas « ${pitfall.wrong} », on dit « ${pitfall.right} ». ${pitfall.explain_fr}`) }
  }
  if (slot === 1 || slot === 4 || slot === 12 || slot === 13) {
    return { kind: 'intro', title: 'Coup de pouce', body: ['On réécoute le dialogue avec le texte et la traduction. Repère les petits mots : to, for, and, can.'], examples: chapter.dialogue.lines.map((line) => ({ en: line.en, fr: line.fr })) }
  }
  return { kind: 'intro', title: 'Coup de pouce', body: [pattern.title_fr, pattern.explain_fr], examples: pattern.examples }
}

export function buildPlan({ step, chapter, attempt, help, frenchHelp, sounds, previous, exam, tutor = false, clips = [], transparent = [] }: PlanInput): StepPlan {
  const slot = slotOf(step)
  const seed = step * 101
  const level = levelOfStep(step).id
  const early = level === 'A0' || level === 'A1'
  const translations = frenchHelp === 'plus' || attempt > 0 || (frenchHelp === 'auto' ? early || level === 'A2' : early)
  const sound = sounds.find((s) => s.id === chapter.sound.contrast_id)
  const lines: Line[] = [...chapter.chunks, ...chapter.dialogue.lines.map((l) => ({ en: l.en, fr: l.fr }))]
  const screens: Screen[] = []
  // After 4 failures the learner may try again anyway: the boost stays (section 4).
  if (help === 'boost' || help === 'go-back') screens.push(boostScreen(slot, chapter, sound))

  switch (slot) {
    case 1:
      if (chapter.number === 1 && transparent.length) {
        screens.push({
          kind: 'intro',
          title: 'Tu connais déjà 300 mots anglais, si si',
          body: ['Des centaines de mots anglais ressemblent au français. Écoute-en quelques-uns : tu les comprends déjà.'],
          examples: seededShuffle(transparent, seed).slice(0, 12),
        })
      }
      screens.push(
        { kind: 'dialogue', dialogue: chapter.dialogue, show: 'none', title: 'Écoute d’abord, sans le texte.' },
        { kind: 'dialogue', dialogue: chapter.dialogue, show: 'en', title: 'Maintenant, avec le texte anglais.' },
        { kind: 'dialogue', dialogue: chapter.dialogue, show: 'both', title: 'Et avec le français.' },
        ...pick(chapter.discovery_questions, 3, seed, attempt).map((e) => ex(e)),
      )
      break
    case 2:
    case 3: {
      const chunks = slot === 2 ? chapter.chunks.slice(0, 5) : chapter.chunks.slice(5)
      const pool = slot === 2 ? chapter.chunk_exercises.slice(0, 10) : chapter.chunk_exercises.slice(10)
      chunks.forEach((chunk, i) => {
        screens.push({ kind: 'chunk', en: chunk.en, fr: chunk.fr, note: chunk.note_fr })
        screens.push(ex(meaningOf(chunk, lines, seed + i * 13 + attempt)))
      })
      screens.push(...pick(pool, 5, seed, attempt).map((e) => ex(e)))
      break
    }
    case 4:
      screens.push(
        { kind: 'dialogue', dialogue: chapter.dialogue, show: attempt > 0 ? 'en' : 'none', title: 'Le dialogue, à vitesse normale.' },
        ...pick(chapter.listening_questions, clips.length ? 3 : 5, seed, attempt).map((e) => ex(e)),
        ...clipScreens(clips, 'main'),
      )
      break
    case 5:
      screens.push(
        { kind: 'intro', title: chapter.pattern.title_fr, body: [chapter.pattern.explain_fr], examples: chapter.pattern.examples },
        ...pick(chapter.pattern_exercises.slice(0, 12), 4, seed, attempt).map((e) => ex(e)),
      )
      break
    case 6:
      screens.push(...pick(chapter.pattern_exercises.slice(12), 8, seed, attempt).map((e) => ex(e)))
      break
    case 7: {
      const pairs = sound ? pick(sound.pairs, 10, seed, attempt) : []
      // The mini-lesson of the sound (section 8.8): explanation, mouth, examples to hear.
      screens.push({
        kind: 'intro',
        title: sound?.title_fr ?? 'L’oreille',
        body: [sound?.explain_fr ?? '', sound?.mouth_fr ?? '', chapter.sound.tip_fr].filter(Boolean),
        examples: (sound?.examples_en ?? chapter.sound.words).slice(0, 4).map((en) => ({ en, fr: '' })),
      })
      pairs.slice(0, 7).forEach((pair, i) => {
        const [heard, other] = (seed + i + attempt) % 2 ? [pair.a, pair.b] : [pair.b, pair.a]
        screens.push(ex({ type: 'minimal_pair', contrast_id: chapter.sound.contrast_id, heard, other }))
      })
      pairs.slice(7).forEach((pair, i) => {
        const same = (seed + i + attempt) % 3 === 0
        const voices: [string, string] = [EAR_VOICES[(i + attempt) % EAR_VOICES.length], EAR_VOICES[(i + attempt + 3) % EAR_VOICES.length]]
        screens.push({ kind: 'same-different', a: pair.a, b: same ? pair.a : pair.b, voices })
      })
      break
    }
    case 8:
      screens.push({
        kind: 'intro',
        title: sound?.title_fr ?? 'La bouche',
        body: [sound?.explain_fr ?? '', sound?.mouth_fr ?? '', chapter.sound.tip_fr].filter(Boolean),
        examples: (sound?.examples_en ?? chapter.sound.words).slice(0, 4).map((en) => ({ en, fr: '' })),
      })
      for (const text of [...pick(chapter.sound.words, 4, seed, attempt), ...pick(chapter.sound.sentences, 3, seed + 1, attempt)]) {
        screens.push({ kind: 'pronounce', text })
      }
      break
    case 9: {
      chapter.real_speech.forEach((item, i) => {
        const others = seededShuffle(chapter.real_speech.filter((o) => o.careful !== item.careful), seed + i).slice(0, 2).map((o) => o.careful)
        const choices = seededShuffle([item.careful, ...others], seed + i + attempt)
        screens.push({ kind: 'intro', title: 'Comme on le dit vraiment', body: [item.tip_fr], examples: [{ en: item.careful, fr: '' }, { en: item.natural, fr: '' }] })
        // Heard, not read: the learner finds the careful sentence behind the natural one (section 8.9).
        screens.push(ex({ type: 'mcq_fr_to_en', prompt_fr: 'Écoute bien. C’est quelle phrase, dite lentement ?', audio_en: item.natural, choices_en: choices, answer: choices.indexOf(item.careful) }))
      })
      break
    }
    case 10: {
      // Questions on steps 1 to 9: the dialogue, phrases, the pattern, the ear and real speech.
      const pool = [...chapter.discovery_questions, ...chapter.listening_questions, ...chapter.chunk_exercises, ...chapter.pattern_exercises]
      screens.push(...pick(pool, 7, seed, attempt + 3).map((e) => ex(e)))
      for (const [i, pair] of (sound ? pick(sound.pairs, 2, seed + 7, attempt) : []).entries()) {
        const [heard, other] = (seed + i + attempt) % 2 ? [pair.a, pair.b] : [pair.b, pair.a]
        screens.push(ex({ type: 'minimal_pair', contrast_id: chapter.sound.contrast_id, heard, other }))
      }
      const real = chapter.real_speech[(seed + attempt) % Math.max(1, chapter.real_speech.length)]
      if (real) {
        const choices = seededShuffle([real.careful, ...chapter.real_speech.filter((o) => o.careful !== real.careful).slice(0, 2).map((o) => o.careful)], seed + attempt)
        screens.push(ex({ type: 'mcq_fr_to_en', prompt_fr: 'Écoute bien. C’est quelle phrase, dite lentement ?', audio_en: real.natural, choices_en: choices, answer: choices.indexOf(real.careful) }))
      }
      break
    }
    case 11:
      screens.push(
        ...pick(chapter.situations, 6, seed, attempt).map((situation) =>
          ex({ type: 'situation_response', situation_fr: situation.prompt_fr, accepted_en: situation.accepted_en }),
        ),
      )
      break
    case 12:
      screens.push(
        ...pick(chapter.dictation, 6 - Math.min(2, clips.length), seed, attempt).map((sentence) => ex({ type: 'type_what_you_hear', audio_en: sentence }, { group: 'dictation' })),
        ...clipScreens(clips, 'dictation'),
      )
      break
    case 13:
      for (const note of pick(chapter.voice_notes, 2, seed, attempt)) {
        const persona = PERSONAS[note.persona_id]
        screens.push(
          tutor
            ? { kind: 'tutor-note', personaId: note.persona_id, topic: chapter.title_en, fallback: { text_en: note.text_en, text_fr: note.text_fr, keywords: note.expected_keywords } }
            : { kind: 'voice-note', persona: persona.name, voice: persona.voice, text_en: note.text_en, text_fr: note.text_fr, keywords: note.expected_keywords },
        )
      }
      break
    case 14:
      screens.push({ kind: 'reading', reading: chapter.reading }, ...pick(chapter.reading.questions, 5, seed, attempt).map((e) => ex(e, { mode: 'reading' })))
      break
    case 15: {
      const persona = PERSONAS[chapter.roleplay.persona_id]
      screens.push({ kind: 'intro', title: 'Jeu de rôle', body: [chapter.roleplay.learner_goal_fr, `Tu parles avec ${persona.name}. Ta réplique est écrite : dis-la à voix haute.`] })
      for (const turn of chapter.roleplay.guided_script) {
        screens.push({ kind: 'turn', persona: persona.name, voice: persona.voice, tutor_en: turn.tutor_en, tutor_fr: turn.tutor_fr, learner_en: turn.learner_en, learner_fr: turn.learner_fr, accepted: [turn.learner_en, ...turn.accepted_en] })
      }
      break
    }
    case 16: {
      const persona = PERSONAS[chapter.roleplay.persona_id]
      if (tutor) {
        screens.push(
          { kind: 'intro', title: `Conversation avec ${persona.name}`, body: [chapter.roleplay.learner_goal_fr, 'Cette fois, tu parles librement. Si tu bloques, clique sur « Je sais pas dire ».'] },
          { kind: 'conversation' },
        )
        break
      }
      screens.push({ kind: 'intro', title: 'Conversation', body: [chapter.roleplay.learner_goal_fr, `Cette fois, c’est toi qui trouves tes phrases. Un petit indice t’aide à chaque fois.`] })
      for (const turn of chapter.roleplay.fallback_script) {
        screens.push({ kind: 'turn', persona: persona.name, voice: persona.voice, tutor_en: turn.tutor_en, tutor_fr: turn.tutor_fr, hint_fr: turn.hint_fr, accepted: turn.accepted_en })
      }
      break
    }
    case 17:
      screens.push(
        { kind: 'intro', title: 'Les pièges', body: chapter.pitfalls.map((pitfall) => `On ne dit pas « ${pitfall.wrong} », on dit « ${pitfall.right} ». ${pitfall.explain_fr}`) },
        ...pick(chapter.pitfall_exercises, 6, seed, attempt).map((e) => ex(e)),
      )
      break
    case 18: {
      const current = [...chapter.chunk_exercises, ...chapter.pattern_exercises, ...chapter.pitfall_exercises, ...chapter.listening_questions]
      const older = previous.flatMap((c) => [...c.chunk_exercises, ...c.pattern_exercises, ...c.pitfall_exercises])
      screens.push(...seededShuffle([...pick(current, older.length ? 6 : 10, seed, attempt + 5), ...pick(older, 4, seed + 3, attempt)], seed + attempt).map((e) => ex(e)))
      break
    }
    case 19:
      // A0 and A1 repeat longer and longer sentences; from A2, the real 4/3/2 retell (section 8.4).
      if (early && chapter.retell.sentences?.length) {
        for (const sentence of chapter.retell.sentences) {
          const fr = lines.find((line) => line.en === sentence)?.fr ?? ''
          screens.push(ex({ type: 'repeat_sentence', text_en: sentence, text_fr: fr }, { group: 'repeat' }))
        }
      } else {
        screens.push(ex({ type: 'retell', prompt_fr: chapter.retell.prompt_fr, durations_s: chapter.retell.durations_s }))
      }
      break
    case 20: {
      const exercises = isLevelExam(step) && exam ? exam.exercises : chapter.boss
      const perPart = isLevelExam(step) && exam ? 6 : 4
      for (const p of ['listening', 'speaking', 'words', 'structures'] as const) {
        const ofPart = exercises.filter((e) => e.part === p)
        screens.push(...pick(ofPart, perPart, seed + p.length, attempt).map((e) => ex(e, { part: p })))
      }
      break
    }
  }
  return { step, title: stepTitle(step), screens, translations, slow: attempt > 0 }
}

/** The voice of a dialogue line: the speaker's own voice. */
export const voiceOf = (dialogue: Dialogue, speaker: string) => dialogue.speakers.find((s) => s.name === speaker)?.voice ?? LEARNER_VOICES[learner().gender]

export const chapterOfStep = chapterOf
