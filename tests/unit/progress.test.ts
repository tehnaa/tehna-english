import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { chapterSchema, type Exam } from '../../src/content/schema.ts'
import { defaultProfile, ensurePath, openDb, type Attempt, type Card, type Note, type Session } from '../../src/data/db.ts'
import { createCard } from '../../src/engines/srs.ts'
import { dayKey } from '../../src/lib/format.ts'
import { type ItemResult } from '../../src/features/path/engine.ts'
import { recordAttempt } from '../../src/features/path/progress.ts'
import { estimate, parseFrequencies, radar, streak, vocabularyCoverage } from '../../src/features/progress/stats.ts'
import { buildPlan } from '../../src/features/steps/plan.ts'

const DAY = 86_400_000
const attempt = (kind: string, score: number, parts: Record<string, number> | null = null): Attempt => ({
  step: 1,
  kind,
  score,
  parts,
  passed: score >= 0.8,
  durationMs: 1,
  helpUsed: false,
  mistakes: [],
  at: 0,
})
const session = (date: Date, stepsPassed = 1, minutes = 12): Session => ({
  date: dayKey(date),
  start: date.getTime(),
  end: date.getTime(),
  reviewDone: true,
  stepsTried: [],
  stepsPassed: Array.from({ length: stepsPassed }, (_, i) => i),
  minutes,
})
const daysAgo = (now: Date, n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 18)

describe('radar', () => {
  test('mean of the last 50 scores per skill, bosses counted part by part', () => {
    const result = radar([attempt('mouth', 0.6), attempt('mouth', 0.8), attempt('boss', 0.9, { listening: 1, words: 0.5 }), attempt('dictation', 0.7)])
    expect(result).toEqual({ listening: 85, speaking: null, vocabulary: 50, pronunciation: 70, reading: null })
    const many = [...Array.from({ length: 60 }, () => attempt('reading', 0)), ...Array.from({ length: 50 }, () => attempt('reading', 1))]
    expect(radar(many).reading).toBe(100)
  })
})

describe('vocabulary coverage', () => {
  test('known words weigh their spoken frequency', () => {
    const now = new Date('2026-10-29T12:00:00')
    const frequencies = parseFrequencies('Lemma,Rank,SFI,U\nbe,1,87,600\nthe,2,87,300\ncoffee,3,50,100\n')
    const notes: Note[] = [
      { id: 1, type: 'word', en: 'be', fr: 'être', source: 'x', tags: [], createdAt: 0 },
      { id: 2, type: 'word', en: 'coffee', fr: 'café', source: 'x', tags: [], createdAt: 0 },
      { id: 3, type: 'chunk', en: 'the', fr: 'le', source: 'x', tags: [], createdAt: 0 },
    ]
    const known = (noteId: number, successes: number): Card => ({ ...createCard(noteId, 1, now), successes, stability: 30, state: 2, last_review: now.getTime() - DAY })
    // "be" is known; "coffee" has only one success; "the" is a chunk, not a word.
    expect(vocabularyCoverage(notes, [known(1, 2), known(2, 1), known(3, 5)], frequencies, now)).toBeCloseTo(0.6)
    // A card that is about to be forgotten does not count.
    const old = { ...known(1, 2), stability: 1, last_review: now.getTime() - 40 * DAY }
    expect(vocabularyCoverage(notes, [old], frequencies, now)).toBe(0)
  })
})

describe('streak', () => {
  const now = new Date('2026-10-29T20:00:00') // a Thursday
  test('days in a row; today not done yet does not break it', () => {
    expect(streak([0, 1, 2].map((n) => session(daysAgo(now, n))), now).days).toBe(3)
    expect(streak([1, 2].map((n) => session(daysAgo(now, n))), now).days).toBe(2)
    expect(streak([], now).days).toBe(0)
    expect(streak([session(daysAgo(now, 0), 0, 5)], now).days).toBe(0) // 5 minutes, nothing passed
    expect(streak([session(daysAgo(now, 0), 0, 10)], now).days).toBe(1)
  })

  test('one joker per week covers one missed day', () => {
    const withGap = [0, 1, 3, 4].map((n) => session(daysAgo(now, n)))
    expect(streak(withGap, now)).toEqual({ days: 4, jokerUsedThisWeek: true })
    const twoGaps = [0, 2, 4, 5].map((n) => session(daysAgo(now, n)))
    expect(streak(twoGaps, now).days).toBe(2) // second gap in the same week: the streak stops
  })
})

describe('estimate over 60 simulated days', () => {
  test('about 3 steps a day in 15 minutes gives a credible date, and what 20 minutes would give', () => {
    const now = new Date('2026-12-28T20:00:00')
    const passedAt: number[] = []
    const sessions: Session[] = []
    for (let day = 59; day >= 0; day--) {
      const date = daysAgo(now, day)
      const steps = day % 7 === 3 ? 0 : day % 2 ? 3 : 4 // one rest day a week
      for (let s = 0; s < steps; s++) passedAt.push(date.getTime() + s * 300_000)
      if (steps) sessions.push(session(date, steps, 15))
    }
    const result = estimate(passedAt, sessions, passedAt.length, now)!
    expect(result.perDay).toBeGreaterThan(2.5)
    expect(result.perDay).toBeLessThan(3.5)
    const daysLeft = (result.finish.getTime() - now.getTime()) / DAY
    expect(daysLeft).toBeGreaterThan((1000 - passedAt.length) / 3.5)
    expect(daysLeft).toBeLessThan((1000 - passedAt.length) / 2.5)
    expect(result.at20!.getTime()).toBeLessThan(result.finish.getTime())
    // Not enough data: a few days of use only.
    expect(estimate(passedAt.slice(-6), sessions.slice(-2), 6, new Date(passedAt.at(-6)! + 3 * DAY))).toBeNull()
  })
})

describe('final exam (step 1000)', () => {
  test('it plays in full with test content, and passing it gives exactly 100 %', async () => {
    const chapter = chapterSchema.parse(JSON.parse(readFileSync(join(process.cwd(), 'content', 'chapters', '01.json'), 'utf8')))
    const exam = { id: 'final', title_fr: 'Examen final', exercises: chapter.boss } as unknown as Exam
    const plan = buildPlan({ step: 1000, chapter: { ...chapter, number: 50 }, attempt: 0, help: 'none', frenchHelp: 'auto', sounds: [], previous: [], exam })
    expect(plan.title).toBe('Examen final')
    const parts = new Set(plan.screens.map((screen) => (screen.kind === 'exercise' ? screen.part : null)))
    expect(parts).toEqual(new Set(['listening', 'speaking', 'words', 'structures']))

    const database = openDb(`final-${Math.random()}`)
    await database.profile.put({ ...defaultProfile(0), onboardedAt: 1, currentStep: 1000 })
    await ensurePath(database)
    await database.stepProgress.toCollection().modify((row) => {
      row.status = row.step === 1000 ? 'current' : 'passed'
    })
    const items: ItemResult[] = plan.screens.map((screen) => ({ correct: true, score: 1, group: 'main', part: screen.kind === 'exercise' ? screen.part : undefined }))
    const report = await recordAttempt({ step: 1000, items, durationMs: 60_000, helpUsed: false, chapter, vocab: new Map(), database })
    expect(report.firstPass).toBe(true)
    expect(await database.stepProgress.where('status').equals('passed').count()).toBe(1000)
    database.close()
  })
})
