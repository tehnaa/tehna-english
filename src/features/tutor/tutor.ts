// The AI tutor (section 9). Prompts in English (small models follow them better), everything the
// learner reads in French. JSON answers are forced by a schema and checked with zod: a broken answer gives
// null and the step carries on without it, never blocked.
import { z } from 'zod'
import type { Chapter } from '../../content/schema.ts'
import { currentProfile } from '../../engines/engines.ts'
import { chatJson, chatText, type ChatMessage, type JsonTransport } from '../../engines/llm.ts'

/** Tests pass a fake transport and a model name. */
export type JsonOptions = { transport?: JsonTransport; model?: string }
import type { PersonaId } from '../../engines/voices.ts'
import { toWords } from '../../lib/text.ts'
import { learner } from '../../content/learner.ts'
import type { LevelId } from '../path/levels.ts'

export const PERSONA_EN: Record<PersonaId, string> = {
  jess: 'a student in New York, curious and funny',
  marc: 'a barista in a café in Brooklyn, New York',
  davis: 'a police officer in New York, formal and polite, who asks short questions',
  priya: 'a classmate from Chicago',
  thompson: 'the British owner of an apartment rented for a stay in New York',
  sarah: 'an American client who wants a website',
  oliver: 'an exchange student from England',
  mike: "a warm and encouraging English coach",
}

export const LEVEL_RULES: Record<LevelId, string> = {
  A0: 'Use 1 or 2 sentences, 8 words maximum each. Only very common words. Present tense only. Prefer choice questions ("Coffee or tea?").',
  A1: 'Use 2 sentences maximum, 12 words maximum each. Simple present and past. Yes/no questions and simple wh- questions.',
  A2: 'Use 3 sentences maximum. Everyday vocabulary. Simple connectors: because, but, so.',
  B1: 'Use 2 to 4 sentences. Natural but clear. Some idioms that the context explains.',
  B2: 'Speak naturally, with idioms, phrasal verbs, humor and a normal pace.',
}

/** Understandable sentences needed to pass step 16 (section 8.6). */
export const MIN_SENTENCES: Record<LevelId, number> = { A0: 3, A1: 5, A2: 6, B1: 8, B2: 10 }

/** Messages kept in the conversation history: the last 12 turns (section 9). */
const HISTORY = 24

const text = z.string()
const pair = z.object({ en: text, fr: text })

export const turnAnalysisSchema = z.object({
  understood: z.boolean(),
  on_topic: z.boolean(),
  spoke_french: z.boolean(),
  correction: z
    .object({
      said: text,
      better: text,
      explain_fr: text,
      category: z.enum(['grammar', 'word_choice', 'word_order', 'missing_word', 'french_word', 'unclear']),
    })
    .nullable(),
  better: text,
  error_pattern: text.nullable(),
  new_words: z.array(pair),
})
export type TurnAnalysis = z.infer<typeof turnAnalysisSchema>

export const suggestionsSchema = z.object({ easy: pair, medium: pair, bonus: pair })
export type Suggestions = z.infer<typeof suggestionsSchema>

export const reportSchema = z.object({
  summary_fr: text,
  strengths_fr: z.array(text),
  to_work_fr: z.array(z.object({ point_fr: text, error_pattern: text.nullable() })),
  words_to_learn: z.array(z.object({ en: text, fr: text, example_en: text })),
  criteria_met: z.array(z.boolean()),
})
export type Report = z.infer<typeof reportSchema>

export const voiceNoteSchema = z.object({ text_en: text, text_fr: text })
export const judgeSchema = z.object({ acceptable: z.boolean(), better: text, explain_fr: text })

export type TutorContext = { personaId: PersonaId; name: string; level: LevelId; roleplay: Chapter['roleplay'] }
export type Turn = { who: 'tutor' | 'learner'; en: string }

const rules = (level: LevelId) => `- ${LEVEL_RULES[level]}`

/** The learner as the prompts talk about them: first name, pronouns, French agreements. */
function who() {
  const { name, gender } = learner()
  const f = gender === 'f'
  return {
    name: name || 'the learner',
    he: f ? 'she' : 'he',
    He: f ? 'She' : 'He',
    his: f ? 'her' : 'his',
    His: f ? 'Her' : 'His',
    him: f ? 'her' : 'him',
    agree: f ? 'Address the learner in the feminine in French (example: "Tu es prête").' : 'Address the learner in the masculine in French (example: "Tu es prêt").',
  }
}

export function tutorSystem({ personaId, name, level, roleplay }: TutorContext): string {
  return `You are ${name}. You usually are ${PERSONA_EN[personaId]}, but in this scene you play the role the scenario gives you. You are having a spoken conversation with ${who().name}, a French speaker who is learning English. ${who().His} level is ${level}.
Scenario: ${roleplay.scenario_en}. Your goal: ${roleplay.tutor_goal_en}. ${who().name}'s goal: ${roleplay.success_criteria.join('; ')}.

How you speak:
${rules(level)}
- Write only what you would say out loud. No lists, no emojis, no stage directions, no translations.
- Ask one question at a time. ${who().name} should talk more than you.
- If ${who().name} makes a mistake, reuse ${who().his} idea correctly in your reply, naturally. Never say "mistake" or "error".
- If ${who().name} speaks French or says ${who().he} doesn't know, give ${who().him} one short English sentence he can say, then wait.
- If you don't understand ${who().him}, say so kindly, or check your guess: "Do you mean...?"
- Stay in character and in the scenario. Use everyday American English.
- When the goal is reached, wrap up in one or two sentences.`
}

/** System prompt, then the last 12 turns. The first turn asks the character to open. */
export function conversationMessages(context: TutorContext, turns: Turn[]): ChatMessage[] {
  const history: ChatMessage[] = turns.slice(-HISTORY).map((turn) => ({ role: turn.who === 'tutor' ? 'assistant' : 'user', content: turn.en }))
  if (!history.length || history[0].role === 'assistant') history.unshift({ role: 'user', content: '(Start the conversation now with your first line.)' })
  return [{ role: 'system', content: tutorSystem(context) }, ...history]
}

export function analysisMessages(tutorLast: string, learnerText: string, level: LevelId): ChatMessage[] {
  return [
    {
      role: 'user',
      content: `You are an English teacher for a French speaker. Analyze ONLY ${who().name}'s last message.
The tutor just said: "${tutorLast}"
${who().name} said (from speech recognition, it may contain recognition errors): "${learnerText}"
${who().name}'s level: ${level}.

Rules:
- Report at most one correction: the one that hurts understanding the most. Ignore punctuation and capital letters. At A0 and A1, ignore small issues.
- If the sentence is correct and natural for ${who().his} level, "correction" is null.
- "better" is how a native speaker would say the same idea, with words that fit ${who().his} level.
- "explain_fr" is one short sentence in simple, friendly French, without grammar jargon. ${who().agree}
- If ${who().name} spoke French, put the English version in "better" and set "spoke_french" to true.
- "on_topic" is true when ${who().his} message answers what the tutor said.
Return JSON only, matching the schema.`,
    },
  ]
}

export const analyzeTurn = (tutorLast: string, learnerText: string, level: LevelId, options: JsonOptions = {}) =>
  chatJson(analysisMessages(tutorLast, learnerText, level), turnAnalysisSchema, options)

export const suggest = (tutorLast: string, level: LevelId, options: JsonOptions = {}) =>
  chatJson(
    [
      {
        role: 'user',
        content: `${who().name} doesn't know what to answer. The tutor said: "${tutorLast}". ${who().His} level: ${level}.
Give 3 answers ${who().he} could say out loud: "easy" (6 words maximum), "medium", and "bonus" (a bit richer).
Each answer must be a natural, polite reply to what the tutor said, in the same situation.
Each answer has "en" and "fr" (a natural French translation). ${who().agree} Return JSON only.`,
      },
    ],
    suggestionsSchema,
    options,
  )

export function reportMessages({ name, level, roleplay }: TutorContext, turns: Turn[]): ChatMessage[] {
  const transcript = turns.map((turn) => `${turn.who === 'tutor' ? name : who().name}: ${turn.en}`).join('\n')
  return [
    {
      role: 'user',
      content: `Here is a conversation between ${who().name} (level ${level}) and ${name}, in the scenario "${roleplay.scenario_en}".
Success criteria for ${who().name}: ${roleplay.success_criteria.map((criterion, i) => `${i + 1}. ${criterion}`).join(' ')}
${transcript}
Write a short report for ${who().name}, in simple French, with a friendly tone. Talk to ${who().him} directly with "tu", never "${who().name} a..." (example: "Tu as bien commandé ton café."). ${who().agree}
- "summary_fr": 2 sentences.
- "strengths_fr": 2 short points.
- "to_work_fr": 2 short points, each with an "error_pattern" id when possible.
- "words_to_learn": up to 6 items { "en", "fr", "example_en" } that would have helped ${who().him} in this conversation.
- "criteria_met": for each success criterion, true or false.
Return JSON only.`,
    },
  ]
}

export const endReport = (context: TutorContext, turns: Turn[], options: JsonOptions = {}) =>
  chatJson(reportMessages(context, turns), reportSchema, options)

export const voiceNote = (
  { personaId, name, level, topic, history }: { personaId: PersonaId; name: string; level: LevelId; topic: string; history: string[] },
  options: JsonOptions = {},
) =>
  chatJson(
    [
      {
        role: 'user',
        content: `You are ${name}, ${PERSONA_EN[personaId]}. Send ${who().name} (level ${level}) a short, friendly voice message, like on WhatsApp.
Topic: ${topic}. Previous messages: ${history.length ? history.join(' / ') : 'none'}.
${rules(level)}
End with one simple question so ${who().he} can answer. 10 to 30 seconds when spoken.
Return JSON only: { "text_en": string, "text_fr": string }.`,
      },
    ],
    voiceNoteSchema,
    { temperature: 0.7, ...options },
  )

/** The character's short spoken answer to the learner's voice note. Null when the tutor is down. */
export async function replyToNote({ personaId, name, level }: { personaId: PersonaId; name: string; level: LevelId }, note: string, reply: string) {
  try {
    const answer = await chatText([
      {
        role: 'system',
        content: `You are ${name}, ${PERSONA_EN[personaId]}. You chat with ${who().name} by voice messages. ${who().His} English level is ${level}.\n${rules(level)}\n- Answer warmly in one or two short sentences. No question. No emojis.`,
      },
      { role: 'assistant', content: note },
      { role: 'user', content: reply },
    ])
    return cleanSpoken(answer) || null
  } catch {
    return null
  }
}

export const judgeAnswer = (frenchPrompt: string, accepted: string[], learnerText: string, level: LevelId, options: JsonOptions = {}) =>
  chatJson(
    [
      {
        role: 'user',
        content: `${who().name} (level ${level}) had to say in English: "${frenchPrompt}".
Accepted answers include: ${accepted.map((answer) => `"${answer}"`).join(', ')}.
${who().name} said: "${learnerText}".
Is ${who().his} answer acceptable: the same meaning, in English that is understandable for ${who().his} level? Small grammar slips are acceptable at A0 and A1.
${who().agree}
Return JSON only: { "acceptable": boolean, "better": string, "explain_fr": string }.`,
      },
    ],
    judgeSchema,
    options,
  )

let availability: { at: number; ok: boolean } | null = null

/** True when Ollama runs and has this PC's model. Checked at most every 30 s. */
export async function tutorAvailable(): Promise<boolean> {
  if (availability && Date.now() - availability.at < 30_000) return availability.ok
  let ok: boolean
  try {
    const status = await window.tehna!.ollama.status()
    const { llm } = await currentProfile()
    ok = status.running && (status.version === 'fake' || status.models.includes(llm))
  } catch {
    ok = false
  }
  availability = { at: Date.now(), ok }
  return ok
}

/** After a failed call: the steps switch to their versions without the tutor. */
export const markTutorDown = () => {
  availability = { at: Date.now(), ok: false }
}

/** Loads the model while the learner does the guided role play (step 15), so step 16 starts fast. */
export const warmTutor = () => void chatText([{ role: 'user', content: 'Say hi.' }], 0).catch(() => markTutorDown())

const ABBREVIATION = /\b(Mr|Mrs|Ms|Dr|St)\.$/

/** Cuts the complete sentences off a streamed text; the rest waits for more text. */
export function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = []
  let start = 0
  const end = /[.!?]+["')\]]*\s+/g
  for (let match = end.exec(buffer); match; match = end.exec(buffer)) {
    const stop = match.index + match[0].length
    const sentence = buffer.slice(start, stop).trim()
    if (ABBREVIATION.test(sentence)) continue
    if (sentence) sentences.push(sentence)
    start = stop
  }
  return { sentences, rest: buffer.slice(start) }
}

/** What the voice reads: no emojis, no *actions*, no stray markdown. */
export const cleanSpoken = (spoken: string) =>
  spoken
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[#_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * Whether the learner's sentence counts as understandable: `understood` and not French (section 9).
 * ponytail: without an analysis (broken JSON), two English words count, so a model hiccup never blocks.
 */
export const isUnderstandable = (analysis: TurnAnalysis | null, said: string) =>
  analysis ? analysis.understood && !analysis.spoke_french : toWords(said).length >= 2

/** Step 16: enough understandable sentences, and 70 % of the scenario's criteria met. */
export function conversationPassed(criteriaMet: boolean[] | null, criteriaCount: number, understood: number, level: LevelId): boolean {
  if (understood < MIN_SENTENCES[level]) return false
  if (!criteriaMet) return true // no report: the sentence count alone decides (section 9)
  const met = criteriaMet.slice(0, criteriaCount).filter(Boolean).length
  return met / criteriaCount >= 0.7
}

/** Stable snake_case id for the error bank, or null. */
export const patternId = (pattern: string | null | undefined) => {
  const id = (pattern ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
  return id.length >= 3 ? id : null
}

export const explainSchema = z.object({ meaning_fr: text, usage_fr: text, is_vulgar: z.boolean(), example_en: text, example_fr: text })
export type Explanation = z.infer<typeof explainSchema>

/** "Explique-moi" in the series bonus: an expression or slang heard in a line (section 9). */
export const explainLine = (line: string, expression: string, level: LevelId, options: JsonOptions = {}) =>
  chatJson(
    [
      {
        role: 'user',
        content: `${who().name} (a French speaker, level ${level}) heard this line in a series: "${line}". ${who().He} asks about: "${expression}".
Explain in simple French, in 2 sentences maximum, what it means and when people say it. If it is vulgar or offensive, say so clearly.
Give one simple example in English with its French translation.
Return JSON only: { "meaning_fr": string, "usage_fr": string, "is_vulgar": boolean, "example_en": string, "example_fr": string }.`,
      },
    ],
    explainSchema,
    options,
  )
