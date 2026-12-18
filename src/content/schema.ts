// The format of everything in content/ (section 10). Checked by `npm run validate:content`
// and again when the app loads a file.
import { z } from 'zod'

const en = z.string().trim().min(1)
const fr = z.string().trim().min(1)
const choiceIndex = z.number().int().min(0)

export const LEVELS = ['A0', 'A1', 'A2', 'B1', 'B2'] as const
export const PERSONA_IDS = ['jess', 'marc', 'davis', 'priya', 'thompson', 'sarah', 'oliver', 'mike'] as const

/** Parts of a boss, a level exam and the final exam (section 4). */
export const PART = z.enum(['listening', 'speaking', 'words', 'structures'])
export type Part = z.infer<typeof PART>

const part = { part: PART.optional() }

/** One sub-type per row of the table of section 8.11. */
export const exerciseSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('mcq_audio_meaning'),
    audio_en: en,
    /** Optional question about what was heard ("Combien ça coûte ?"); otherwise "what does it mean?". */
    question_fr: fr.optional(),
    choices_fr: z.array(fr).min(3).max(4),
    answer: choiceIndex,
    ...part,
  }),
  z.object({
    type: z.literal('mcq_fr_to_en'),
    prompt_fr: fr,
    /** Heard instead of read (step 9: the natural form, to recognise without the text). */
    audio_en: en.optional(),
    choices_en: z.array(en).min(3).max(4),
    answer: choiceIndex,
    ...part,
  }),
  z.object({ type: z.literal('type_what_you_hear'), audio_en: en, ...part }),
  z.object({ type: z.literal('say_it'), prompt_fr: fr, accepted_en: z.array(en).min(1), ...part }),
  z.object({ type: z.literal('order_words'), prompt_fr: fr, answer_en: en, ...part }),
  z.object({
    type: z.literal('cloze_audio'),
    audio_en: en,
    /** The word or words hidden in audio_en, exactly as written there. */
    gap: en,
    choices_en: z.array(en).min(3).max(4),
    ...part,
  }),
  z.object({ type: z.literal('true_false_audio'), statement_en: en, statement_fr: fr, answer: z.boolean(), ...part }),
  z.object({ type: z.literal('match_pairs'), pairs: z.array(z.object({ en, fr })).min(3).max(5), ...part }),
  z.object({
    type: z.literal('minimal_pair'),
    contrast_id: z.string().min(1),
    heard: en,
    other: en,
    ...part,
  }),
  z.object({ type: z.literal('situation_response'), situation_fr: fr, accepted_en: z.array(en).min(1), ...part }),
  z.object({
    type: z.literal('false_friend'),
    word_en: en,
    choices_fr: z.array(fr).min(3).max(4),
    answer: choiceIndex,
    explain_fr: fr,
    ...part,
  }),
  z.object({
    type: z.literal('fix_the_mistake'),
    wrong_en: en,
    choices_en: z.array(en).min(3).max(4),
    answer: choiceIndex,
    explain_fr: fr,
    ...part,
  }),
  z.object({ type: z.literal('repeat_sentence'), text_en: en, text_fr: fr, ...part }),
  z.object({ type: z.literal('retell'), prompt_fr: fr, durations_s: z.array(z.number().positive()).length(3), ...part }),
])

export type Exercise = z.infer<typeof exerciseSchema>
export type ExerciseType = Exercise['type']

/** Consistency rules zod cannot express field by field. Returns problems in French. */
export function exerciseProblems(exercise: Exercise): string[] {
  const problems: string[] = []
  const choices =
    'choices_fr' in exercise ? exercise.choices_fr : 'choices_en' in exercise ? exercise.choices_en : null
  if (choices && 'answer' in exercise && typeof exercise.answer === 'number' && exercise.answer >= choices.length) {
    problems.push(`réponse ${exercise.answer} hors des ${choices.length} choix`)
  }
  if (choices && new Set(choices.map((c) => c.toLowerCase())).size !== choices.length) problems.push('choix en double')
  if (exercise.type === 'cloze_audio') {
    if (!exercise.audio_en.toLowerCase().includes(exercise.gap.toLowerCase())) problems.push(`« ${exercise.gap} » absent de la phrase`)
    if (!exercise.choices_en.some((c) => c.toLowerCase() === exercise.gap.toLowerCase())) problems.push('le trou n’est pas parmi les choix')
  }
  if (exercise.type === 'order_words') {
    const count = exercise.answer_en.split(/\s+/).length
    if (count < 2 || count > 14) problems.push(`${count} mots à remettre dans l’ordre`)
  }
  if (exercise.type === 'minimal_pair' && exercise.heard.toLowerCase() === exercise.other.toLowerCase()) {
    problems.push('paire minimale identique')
  }
  return problems
}

const line = z.object({ en, fr })
const personaId = z.enum(PERSONA_IDS)

export const chapterSchema = z.object({
  number: z.number().int().min(1).max(50),
  level: z.enum(LEVELS),
  title_fr: fr,
  title_en: en,
  can_do_fr: fr,
  /** NGSL lemmas this chapter teaches (they must exist in content/vocab/ngsl.json). */
  vocab: z.array(z.string().min(1)),
  dialogue: z.object({
    speakers: z
      .array(z.object({ name: z.string().min(1), persona_id: z.union([personaId, z.literal('learner')]), voice: z.string().min(1) }))
      .min(2)
      .max(3),
    lines: z.array(z.object({ speaker: z.string().min(1), en, fr })).min(4).max(12),
  }),
  discovery_questions: z.array(exerciseSchema).length(6),
  listening_questions: z.array(exerciseSchema).length(10),
  chunks: z.array(z.object({ en, fr, note_fr: fr.optional() })).length(10),
  chunk_exercises: z.array(exerciseSchema).length(20),
  pattern: z.object({ title_fr: fr, explain_fr: fr, examples: z.array(line).min(3) }),
  pattern_exercises: z.array(exerciseSchema).length(24),
  sound: z.object({
    contrast_id: z.string().min(1),
    tip_fr: fr,
    words: z.array(en).min(5),
    sentences: z.array(en).min(3),
  }),
  real_speech: z.array(z.object({ careful: en, natural: en, tip_fr: fr })).min(4).max(6),
  situations: z.array(z.object({ prompt_fr: fr, accepted_en: z.array(en).min(1) })).length(12),
  dictation: z.array(en).length(12),
  voice_notes: z
    .array(z.object({ persona_id: personaId, text_en: en, text_fr: fr, expected_keywords: z.array(z.string().min(1)).min(1) }))
    .length(3),
  reading: z.object({
    kind: z.enum(['message', 'menu', 'sign', 'announcement', 'story', 'email', 'article']),
    text_en: en,
    text_fr: fr,
    questions: z.array(exerciseSchema).length(8),
  }),
  roleplay: z.object({
    persona_id: personaId,
    scenario_en: en,
    tutor_goal_en: en,
    learner_goal_fr: fr,
    success_criteria: z.array(en).min(2).max(5),
    guided_script: z
      .array(z.object({ tutor_en: en, tutor_fr: fr, learner_en: en, learner_fr: fr, accepted_en: z.array(en).min(1) }))
      .min(3)
      .max(8),
    fallback_script: z
      .array(z.object({ tutor_en: en, tutor_fr: fr, hint_fr: fr, accepted_en: z.array(en).min(1) }))
      .min(3)
      .max(8),
  }),
  pitfalls: z.array(z.object({ wrong: en, right: en, explain_fr: fr })).min(4).max(6),
  pitfall_exercises: z.array(exerciseSchema).length(12),
  retell: z.object({
    prompt_fr: fr,
    durations_s: z.array(z.number().positive()).length(3),
    sentences: z.array(en).min(3).optional(),
  }),
  boss: z.array(exerciseSchema.and(z.object({ part: PART }))).length(30),
  culture_fr: fr.optional(),
  tip_ids: z.array(z.string().min(1)),
  mission_ids: z.array(z.string().min(1)),
})

export type Chapter = z.infer<typeof chapterSchema>

export const examSchema = z.object({
  id: z.enum(['a0', 'a1', 'a2', 'b1', 'final']),
  title_fr: fr,
  exercises: z.array(exerciseSchema.and(z.object({ part: PART }))).min(60),
})

export type Exam = z.infer<typeof examSchema>

export const soundsSchema = z.array(
  z.object({
    id: z.string().min(1),
    title_fr: fr,
    explain_fr: fr,
    mouth_fr: fr,
    examples_en: z.array(en).min(3),
    /** "Which word did you hear?": a and b differ only by the sound of this topic. */
    pairs: z.array(z.object({ a: en, b: en, a_fr: fr.optional(), b_fr: fr.optional() })).min(8),
  }),
)

export const falseFriendsSchema = z.array(
  z.object({ en, looks_like_fr: fr, real_fr: fr, example_en: en, example_fr: fr }),
)

export const transparentSchema = z.array(z.object({ en, fr }))

export const realSpeechSchema = z.array(
  z.object({
    careful: en,
    natural: en,
    tip_fr: fr,
    kind: z.enum(['reduction', 'flap_t', 'linking', 'weak_form', 'elision']),
  }),
)

export const tipsSchema = z.array(
  z.object({
    id: z.string().regex(/^tip-[a-z0-9-]+$/),
    kind: z.enum(['mistake', 'pronunciation', 'culture', 'travel', 'method', 'expression']),
    level: z.enum(LEVELS),
    /** Chapters this tip belongs to (empty: a general tip). */
    chapters: z.array(z.number().int().min(1).max(50)),
    text_fr: fr,
    wrong_en: en.optional(),
    right_en: en.optional(),
    /** Stable id of the mistake in errorBank, e.g. "missing_s_third_person". */
    error_pattern: z.string().regex(/^[a-z0-9_]+$/).optional(),
  }),
)

export const missionsSchema = z.array(
  z.object({
    id: z.string().regex(/^mission-[a-z0-9-]+$/),
    when: z.enum(['before', 'after', 'any']),
    level: z.enum(LEVELS),
    chapters: z.array(z.number().int().min(1).max(50)),
    text_fr: fr,
  }),
)

export const vocabSchema = z.array(
  z.object({
    lemma: z.string().min(1),
    /** 'spoken' = in NGSL-Spoken 1.2 (its rank and frequency per million), otherwise NGSL 1.2 only. */
    list: z.enum(['spoken', 'ngsl']),
    rank: z.number().int().positive(),
    freq: z.number().nonnegative(),
    pos: z.string().min(1),
    fr,
    example_en: en,
    example_fr: fr,
  }),
)

export type VocabEntry = z.infer<typeof vocabSchema>[number]

/** Longest English sentence allowed in a chapter (section 10). */
export const maxSentenceWords = (chapter: number) => (chapter <= 3 ? 6 : chapter <= 6 ? 8 : Infinity)

/** Words per sentence: split on . ! ? and count the words of each piece. */
export function longestSentence(text: string): number {
  return Math.max(0, ...text.split(/[.!?]+/).map((sentence) => sentence.split(/\s+/).filter((w) => /\w/.test(w)).length))
}
