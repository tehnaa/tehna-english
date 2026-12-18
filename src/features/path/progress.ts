import type { Chapter, VocabEntry } from '../../content/schema.ts'
import { db, type TehnaDb, type Attempt } from '../../data/db.ts'
import { todaySession } from '../../data/sessions.ts'
import { addNotes, notesForStep } from '../../data/srs.ts'
import { evaluate, type ItemResult, type Outcome } from './engine.ts'
import { slotOf, stepKindOf, TOTAL_STEPS } from './levels.ts'

export type AttemptReport = {
  outcome: Outcome
  /** True the first time the step is passed: the percentage goes up by 0.1. */
  firstPass: boolean
  /** Failures in a row on this step (0 after a success). */
  failures: number
  passedSteps: number
  /** What went wrong (at most 12), shown on the result screen: "ce qui a coincé". */
  mistakes: { prompt: string; expected: string; given: string }[]
}

/** Consecutive failed attempts at the end of the list (the oldest first). */
export const trailingFailures = (attempts: Pick<Attempt, 'passed'>[]) => {
  let count = 0
  for (let i = attempts.length - 1; i >= 0 && !attempts[i].passed; i--) count++
  return count
}

export async function failuresOf(step: number, database: TehnaDb = db): Promise<number> {
  return trailingFailures(await database.attempts.where('step').equals(step).sortBy('at'))
}

/**
 * Saves a try of a step. A first success passes the step, opens the next one, moves the profile
 * on and feeds the reviews. Nothing ever goes backwards: a locked step cannot be played, a passed
 * step stays passed, the percentage never drops (section 4).
 */
export async function recordAttempt(input: {
  step: number
  items: ItemResult[]
  durationMs: number
  helpUsed: boolean
  chapter: Chapter
  vocab: Map<string, VocabEntry>
  now?: Date
  database?: TehnaDb
}): Promise<AttemptReport> {
  const { step, items, durationMs, helpUsed, chapter, vocab } = input
  const now = input.now ?? new Date()
  const database = input.database ?? db
  const outcome = evaluate(step, items)
  const mistakes = items
    .filter((item) => !item.correct)
    .slice(0, 12)
    .map((item) => ({ prompt: item.prompt ?? '', expected: item.expected ?? '', given: item.given ?? '' }))

  const session = await todaySession(now, database)
  let firstPass = false
  await database.transaction('rw', [database.stepProgress, database.attempts, database.profile, database.sessions], async () => {
    const row = await database.stepProgress.get(step)
    if (!row || row.status === 'locked') throw new Error(`L'étape ${step} est encore verrouillée`)
    await database.attempts.add({
      step,
      kind: stepKindOf(step).kind,
      score: outcome.score,
      parts: Object.keys(outcome.parts).length ? (outcome.parts as Record<string, number>) : null,
      passed: outcome.passed,
      durationMs,
      helpUsed,
      mistakes,
      at: now.getTime(),
    })
    const best = Math.max(row.bestScore ?? 0, Math.round(outcome.score * 100))
    firstPass = outcome.passed && row.status === 'current'
    await database.stepProgress.put({
      ...row,
      attempts: row.attempts + 1,
      bestScore: outcome.passed || row.bestScore !== null ? best : row.bestScore,
      partScores: Object.keys(outcome.parts).length ? (outcome.parts as Record<string, number>) : row.partScores,
      status: firstPass ? 'passed' : row.status,
      passedAt: firstPass ? now.getTime() : row.passedAt,
    })
    if (firstPass && step < TOTAL_STEPS) await database.stepProgress.update(step + 1, { status: 'current' })
    if (firstPass) {
      const profile = await database.profile.get('me')
      if (profile) await database.profile.put({ ...profile, currentStep: Math.min(step + 1, TOTAL_STEPS) })
    }
    await database.sessions.update(session.id!, {
      stepsTried: [...session.stepsTried, step],
      stepsPassed: firstPass ? [...session.stepsPassed, step] : session.stepsPassed,
      minutes: session.minutes + durationMs / 60_000,
      end: now.getTime(),
    })
  })
  if (firstPass) await addNotes(notesForStep(chapter, slotOf(step), vocab), now, database)
  const failures = outcome.passed ? 0 : await failuresOf(step, database)
  const passedSteps = await database.stepProgress.where('status').equals('passed').count()
  return { outcome, firstPass, failures, passedSteps, mistakes }
}
