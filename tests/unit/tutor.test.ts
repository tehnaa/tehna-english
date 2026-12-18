import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { chapterSchema } from '../../src/content/schema.ts'
import type { JsonTransport } from '../../src/engines/llm.ts'
import { buildPlan } from '../../src/features/steps/plan.ts'
import {
  analyzeTurn,
  cleanSpoken,
  conversationMessages,
  conversationPassed,
  endReport,
  isUnderstandable,
  patternId,
  takeSentences,
  turnAnalysisSchema,
  type Turn,
} from '../../src/features/tutor/tutor.ts'

const chapter = chapterSchema.parse(JSON.parse(readFileSync(join(process.cwd(), 'content', 'chapters', '01.json'), 'utf8')))
const context = { personaId: chapter.roleplay.persona_id, name: 'Jess', level: 'A0' as const, roleplay: chapter.roleplay }
const analysis = { understood: true, on_topic: true, spoke_french: false, correction: null, better: 'Hi!', error_pattern: null, new_words: [] }

describe('streamed reply', () => {
  test('complete sentences go to the voice, the rest waits', () => {
    expect(takeSentences('Hi Alex! How are you? I am')).toEqual({ sentences: ['Hi Alex!', 'How are you?'], rest: 'I am' })
    expect(takeSentences('Hello.')).toEqual({ sentences: [], rest: 'Hello.' })
    expect(takeSentences('I am Mr. Thompson. Welcome! ').sentences).toEqual(['I am Mr. Thompson.', 'Welcome!'])
  })

  test('the voice never reads emojis or stage directions', () => {
    expect(cleanSpoken('*smiles* Hi Alex! 😀 Coffee?')).toBe('Hi Alex! Coffee?')
  })
})

describe('conversation history', () => {
  test('the character opens, then only the last 12 turns are sent', () => {
    expect(conversationMessages(context, []).map((m) => m.role)).toEqual(['system', 'user'])
    const turns: Turn[] = Array.from({ length: 40 }, (_, i) => ({ who: i % 2 ? 'learner' : 'tutor', en: `line ${i}` }))
    const messages = conversationMessages(context, turns)
    expect(messages[0].content).toContain('His level is A0')
    expect(messages.filter((m) => m.role !== 'system').length).toBeLessThanOrEqual(25)
    expect(messages.at(-1)?.content).toBe('line 39')
  })
})

describe('analysis and report', () => {
  test('an invalid JSON never crashes: one retry, then null', async () => {
    let calls = 0
    const broken: JsonTransport = async () => {
      calls++
      return '{"understood": tru'
    }
    expect(await analyzeTurn('Coffee or tea?', 'Coffee please', 'A0', { transport: broken, model: 'test' })).toBeNull()
    expect(calls).toBe(2)
    const fixed: JsonTransport = async (request) => (request.messages.length > 1 ? JSON.stringify(analysis) : 'nope')
    expect(await analyzeTurn('Coffee or tea?', 'Coffee please', 'A0', { transport: fixed, model: 'test' })).toEqual(analysis)
  })

  test('the schema holds at most one correction per turn', () => {
    const two = { ...analysis, correction: [{ said: 'a', better: 'b', explain_fr: 'c', category: 'grammar' }, { said: 'd', better: 'e', explain_fr: 'f', category: 'grammar' }] }
    expect(turnAnalysisSchema.safeParse(two).success).toBe(false)
  })

  test('the report prompt lists the scenario criteria', async () => {
    let prompt = ''
    const transport: JsonTransport = async (request) => {
      prompt = request.messages[0].content
      return 'x'
    }
    expect(await endReport(context, [{ who: 'learner', en: 'Hi' }], { transport, model: 'test' })).toBeNull()
    for (const criterion of chapter.roleplay.success_criteria) expect(prompt).toContain(criterion)
  })

  test('a sentence counts when understood and in English', () => {
    expect(isUnderstandable(analysis, 'Hi')).toBe(true)
    expect(isUnderstandable({ ...analysis, spoke_french: true }, 'Bonjour')).toBe(false)
    expect(isUnderstandable(null, 'Coffee please')).toBe(true)
    expect(isUnderstandable(null, 'Coffee')).toBe(false)
  })

  test('error ids are stable snake_case', () => {
    expect(patternId('Missing S third-person')).toBe('missing_s_third_person')
    expect(patternId(null)).toBeNull()
  })
})

describe('step 16 rules', () => {
  test('enough sentences for the level, and 70 % of the criteria', () => {
    expect(conversationPassed([true, true, true], 3, 3, 'A0')).toBe(true)
    expect(conversationPassed([true, true, true], 3, 2, 'A0')).toBe(false)
    expect(conversationPassed([true, false, false], 3, 5, 'A0')).toBe(false)
    expect(conversationPassed([true, true, true, false], 4, 5, 'A1')).toBe(true)
    expect(conversationPassed([true, true, true], 3, 4, 'A1')).toBe(false)
    // No report (broken JSON): the sentence count alone decides, the step is never blocked.
    expect(conversationPassed(null, 3, 3, 'A0')).toBe(true)
  })

  test('with the tutor, steps 13 and 16 use it; without, their written versions', () => {
    const base = { chapter, attempt: 0, help: 'none' as const, frenchHelp: 'auto' as const, sounds: [], previous: [], exam: null }
    expect(buildPlan({ ...base, step: 16, tutor: true }).screens.map((s) => s.kind)).toEqual(['intro', 'conversation'])
    expect(buildPlan({ ...base, step: 16 }).screens.some((s) => s.kind === 'conversation')).toBe(false)
    expect(buildPlan({ ...base, step: 13, tutor: true }).screens.every((s) => s.kind === 'tutor-note')).toBe(true)
    expect(buildPlan({ ...base, step: 13 }).screens.every((s) => s.kind === 'voice-note')).toBe(true)
  })
})
