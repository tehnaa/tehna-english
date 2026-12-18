import 'fake-indexeddb/auto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { chapterSchema, examSchema, soundsSchema, vocabSchema, type Chapter, type Exam } from '../../src/content/schema.ts'
import { defaultProfile, ensurePath, openDb, type TehnaDb } from '../../src/data/db.ts'
import { evaluate, helpFor, isLevelExam, linkedStep, pick, seededShuffle, type ItemResult } from '../../src/features/path/engine.ts'
import { chapterOf, firstStepOf } from '../../src/features/path/levels.ts'
import { recordAttempt, trailingFailures } from '../../src/features/path/progress.ts'
import { buildPlan, isScored, type Screen } from '../../src/features/steps/plan.ts'

const content = join(process.cwd(), 'content')
const sounds = soundsSchema.parse(JSON.parse(readFileSync(join(content, 'banks/sounds.json'), 'utf8')))
const chapters: Chapter[] = readdirSync(join(content, 'chapters'))
  .filter((name) => /^\d{2}\.json$/.test(name))
  .sort()
  .map((name) => chapterSchema.parse(JSON.parse(readFileSync(join(content, 'chapters', name), 'utf8'))))
// The big exams: end of A0, A1, A2, B1, and the final exam (step 1 000).
const EXAM_OF_CHAPTER: Record<number, string> = { 6: 'a0', 18: 'a1', 31: 'a2', 43: 'b1', 50: 'final' }
const exams = new Map<number, Exam>(
  Object.entries(EXAM_OF_CHAPTER).flatMap(([chapter, id]) => {
    const file = join(content, 'exams', `${id}.json`)
    return existsSync(file) ? [[Number(chapter), examSchema.parse(JSON.parse(readFileSync(file, 'utf8')))] as const] : []
  }),
)
const examFor = (step: number) => (isLevelExam(step) ? (exams.get(chapterOf(step)) ?? null) : null)

const ok = (group: ItemResult['group'], part?: ItemResult['part']): ItemResult => ({ correct: true, score: 1, group, part })
const ko = (group: ItemResult['group'], part?: ItemResult['part']): ItemResult => ({ correct: false, score: 0, group, part })

describe('pass marks (section 4)', () => {
  it('asks 80 % for questions, listening, structures, reading and the rest', () => {
    expect(evaluate(4, [ok('main'), ok('main'), ok('main'), ok('main'), ko('main')]).passed).toBe(true)
    expect(evaluate(4, [ok('main'), ok('main'), ok('main'), ko('main'), ko('main')]).passed).toBe(false)
    expect(evaluate(4, []).passed).toBe(false)
  })

  it('asks every repetition understandable in steps 2 and 3', () => {
    expect(evaluate(2, [ok('repeat'), ok('repeat'), ok('main')]).passed).toBe(true)
    expect(evaluate(2, [ok('repeat'), ko('repeat'), ok('main'), ok('main'), ok('main'), ok('main'), ok('main')]).passed).toBe(false)
  })

  it('averages pronunciation (70 in A0/A1, 75 later) and dictation words (80 %)', () => {
    const say = (score: number): ItemResult => ({ correct: score >= 0.7, score, group: 'pronounce' })
    expect(evaluate(8, [say(0.7), say(0.72)]).passed).toBe(true)
    expect(evaluate(368, [say(0.72), say(0.72)]).passed).toBe(false)
    const dictation = (score: number): ItemResult => ({ correct: score >= 0.8, score, group: 'dictation' })
    expect(evaluate(12, [dictation(0.9), dictation(0.75)]).passed).toBe(true)
  })

  it('asks 70 % per part in a boss, 75 % in the big exams', () => {
    const part = (name: ItemResult['part'], right: number) =>
      Array.from({ length: 10 }, (_, i) => (i < right ? ok('main', name) : ko('main', name)))
    const items = [...part('listening', 10), ...part('speaking', 7), ...part('words', 10), ...part('structures', 10)]
    expect(evaluate(20, items).passed).toBe(true)
    expect(evaluate(120, items).passed).toBe(false)
    expect(evaluate(20, [...part('listening', 10), ...part('speaking', 6), ...part('words', 10), ...part('structures', 10)]).passed).toBe(false)
    expect(isLevelExam(120)).toBe(true)
    expect(isLevelExam(1000)).toBe(true)
    expect(isLevelExam(20)).toBe(false)
  })

  it('gives a boost after 2 failures, the linked step after 4', () => {
    expect([helpFor(0), helpFor(1), helpFor(2), helpFor(3), helpFor(4)]).toEqual(['none', 'none', 'boost', 'boost', 'go-back'])
    expect(linkedStep(6)).toBe(5)
    expect(linkedStep(20)).toBe(18)
    expect(linkedStep(26)).toBe(25)
    expect(linkedStep(1)).toBeNull()
    expect(linkedStep(21)).toBe(18)
    expect(trailingFailures([{ passed: true }, { passed: false }, { passed: false }])).toBe(2)
  })

  it('asks other questions on a new try, the same ones on a replay', () => {
    const pool = Array.from({ length: 20 }, (_, i) => i)
    const first = pick(pool, 5, 7, 0)
    const second = pick(pool, 5, 7, 1)
    expect(first.every((n) => n < 10)).toBe(true)
    expect(second.every((n) => n >= 10)).toBe(true)
    expect(pick(pool, 5, 7, 0)).toEqual(first)
    expect(seededShuffle([1, 2, 3, 4], 3)).toEqual(seededShuffle([1, 2, 3, 4], 3))
  })
})

/** The right answer for every scored screen, as a perfect learner would give it. */
const perfect = (screen: Screen): ItemResult => {
  const group = screen.kind === 'exercise' ? screen.group : screen.kind === 'chunk' ? 'repeat' : screen.kind === 'pronounce' ? 'pronounce' : screen.kind === 'same-different' ? 'main' : 'turn'
  return { correct: true, score: 1, group, part: screen.kind === 'exercise' ? screen.part : undefined }
}

describe('every step of the written content can be built and passed', () => {
  it.each(chapters.map((chapter) => [chapter.number, chapter] as const))('chapitre %i : 20 étapes jouables', (_n, chapter) => {
    const previous = chapters.filter((c) => c.number < chapter.number).slice(-2)
    for (let slot = 1; slot <= 20; slot++) {
      const step = firstStepOf(chapter.number) + slot - 1
      for (const attempt of [0, 1, 2]) {
        const plan = buildPlan({ step, chapter, attempt, help: attempt === 2 ? 'boost' : 'none', frenchHelp: 'auto', sounds, previous, exam: examFor(step) })
        const scored = plan.screens.filter(isScored)
        expect(scored.length, `étape ${step}`).toBeGreaterThan(0)
        expect(evaluate(step, scored.map(perfect)).passed, `étape ${step}, essai ${attempt}`).toBe(true)
      }
    }
  })
})

describe('progress in the database', () => {
  const opened: TehnaDb[] = []
  const fresh = async () => {
    const database = openDb(`path-${Math.random()}`)
    opened.push(database)
    await database.profile.put({ ...defaultProfile(0), onboardedAt: 1 })
    await ensurePath(database)
    return database
  }
  afterEach(async () => {
    for (const database of opened.splice(0)) await database.delete()
  })

  const chapter = chapters[0]
  const play = (database: TehnaDb, step: number, items: ItemResult[]) =>
    recordAttempt({ step, items, durationMs: 60_000, helpUsed: false, chapter, vocab: new Map(), database })

  it('refuses a locked step, opens the next one only on success, adds exactly 0.1 % per step', async () => {
    const database = await fresh()
    await expect(play(database, 2, [ok('main')])).rejects.toThrow('verrouillée')

    const failed = await play(database, 1, [ko('main'), ko('main'), ok('main')])
    expect(failed.outcome.passed).toBe(false)
    expect(failed.failures).toBe(1)
    expect((await database.stepProgress.get(2))?.status).toBe('locked')
    expect(failed.passedSteps).toBe(0)

    const passed = await play(database, 1, [ok('main'), ok('main'), ok('main')])
    expect(passed.firstPass).toBe(true)
    expect(passed.passedSteps).toBe(1)
    expect((await database.stepProgress.get(1))?.status).toBe('passed')
    expect((await database.stepProgress.get(2))?.status).toBe('current')
    expect((await database.profile.get('me'))?.currentStep).toBe(2)

    // A replay, even failed, changes nothing: the percentage never drops.
    const replay = await play(database, 1, [ko('main')])
    expect(replay.firstPass).toBe(false)
    expect(replay.passedSteps).toBe(1)
    expect((await database.stepProgress.get(1))?.status).toBe('passed')
    expect((await database.profile.get('me'))?.currentStep).toBe(2)
  })

  it('feeds the reviews when step 2 is passed', async () => {
    const database = await fresh()
    await play(database, 1, [ok('main')])
    await play(database, 2, [ok('repeat'), ok('main')])
    expect(await database.notes.count()).toBe(5)
    expect(await database.cards.count()).toBe(5)
  })
})

describe('the whole written path, step after step', () => {
  it('passes every step in order, +0.1 % each time, up to the last chapter (100 % with all 50)', async () => {
    const vocab = new Map(vocabSchema.parse(JSON.parse(readFileSync(join(content, 'vocab/ngsl.json'), 'utf8'))).map((entry) => [entry.lemma, entry]))
    const database = openDb(`whole-${Math.random()}`)
    await database.profile.put({ ...defaultProfile(0), onboardedAt: 1 })
    await ensurePath(database)
    let last = 0
    while (chapters[last]?.number === last + 1) last++ // chapters written without a gap from 1
    const start = new Date('2027-01-04T18:00:00').getTime()
    for (let step = 1; step <= last * 20; step++) {
      const chapter = chapters[chapterOf(step) - 1]
      const previous = chapters.slice(Math.max(0, chapter.number - 3), chapter.number - 1)
      const plan = buildPlan({ step, chapter, attempt: 0, help: 'none', frenchHelp: 'auto', sounds, previous, exam: examFor(step) })
      const report = await recordAttempt({
        step,
        items: plan.screens.filter(isScored).map(perfect),
        durationMs: 180_000,
        helpUsed: false,
        chapter,
        vocab,
        database,
        now: new Date(start + step * 60_000),
      })
      expect(report.firstPass, `étape ${step}`).toBe(true)
      expect(report.passedSteps, `étape ${step}`).toBe(step)
    }
    expect(await database.stepProgress.where('status').equals('passed').count()).toBe(last * 20)
    if (last === 50) {
      expect(await database.stepProgress.where('status').equals('current').count()).toBe(0)
      expect((await database.profile.get('me'))?.currentStep).toBe(1000)
    }
    console.log(`Chemin traversé : ${last * 20} étapes sur 1 000 (${last} chapitres), ${await database.notes.count()} notes en révision`)
    await database.delete()
  }, 600_000)
})

describe('mistakes bank', () => {
  it('a mistake is resolved after two right answers, and comes back with a new slip', async () => {
    const { recordFix, recordMistake } = await import('../../src/features/path/coach.ts')
    const database = openDb(`errors-${Math.random()}`)
    await recordMistake('i_am_agree', 'I am agree', 1, database)
    await recordFix('i_am_agree', database)
    expect((await database.errorBank.get('i_am_agree'))?.resolved).toBe(false)
    await recordFix('i_am_agree', database)
    expect((await database.errorBank.get('i_am_agree'))?.resolved).toBe(true)
    await recordMistake('i_am_agree', 'I am agree', 2, database)
    expect(await database.errorBank.get('i_am_agree')).toMatchObject({ resolved: false, fixes: 0, count: 2 })
    await database.delete()
  })
})
