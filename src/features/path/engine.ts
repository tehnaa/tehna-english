// The rules of the path (section 4). Pure functions, covered by tests/unit/path.test.ts.
import type { Part } from '../../content/schema.ts'
import { chapterOf, firstStepOf, LEVEL_EXAM_CHAPTERS, levelOfStep, slotOf, stepKindOf, TOTAL_STEPS } from './levels.ts'

/** One scored screen of a step. `group` tells which rule of section 4 applies to it. */
export type ItemResult = {
  correct: boolean
  score: number
  group: 'main' | 'repeat' | 'pronounce' | 'dictation' | 'turn'
  part?: Part
  prompt?: string
  expected?: string
  given?: string
}

export type Outcome = { score: number; parts: Partial<Record<Part, number>>; passed: boolean }

/** Step 20 of chapters 6, 18, 31 and 43, and step 1 000: the big exams. */
export const isLevelExam = (step: number) =>
  step === TOTAL_STEPS || (slotOf(step) === 20 && LEVEL_EXAM_CHAPTERS.includes(chapterOf(step)))

const ratio = (items: ItemResult[]) => (items.length ? items.filter((item) => item.correct).length / items.length : 0)
const mean = (items: ItemResult[]) => (items.length ? items.reduce((sum, item) => sum + item.score, 0) / items.length : 0)

export function evaluate(step: number, items: ItemResult[]): Outcome {
  const kind = stepKindOf(step).kind
  const parts: Partial<Record<Part, number>> = {}
  for (const part of ['listening', 'speaking', 'words', 'structures'] as const) {
    const ofPart = items.filter((item) => item.part === part)
    if (ofPart.length) parts[part] = ratio(ofPart)
  }
  if (!items.length) return { score: 0, parts, passed: false }

  if (kind === 'mouth') {
    // Pronunciation: average score of 70/100 in A0 and A1, 75 afterwards.
    const score = mean(items.filter((item) => item.group === 'pronounce'))
    const level = levelOfStep(step).id
    return { score, parts, passed: score >= (level === 'A0' || level === 'A1' ? 0.7 : 0.75) }
  }
  if (kind === 'dictation') {
    const score = mean(items.filter((item) => item.group === 'dictation'))
    return { score, parts, passed: score >= 0.8 }
  }
  if (kind === 'chunks1' || kind === 'chunks2') {
    // Every sentence repeated understandably, and 80 % of the exercises right.
    const repeats = items.filter((item) => item.group === 'repeat')
    const main = items.filter((item) => item.group !== 'repeat')
    const score = ratio(items)
    return { score, parts, passed: repeats.every((item) => item.correct) && (main.length === 0 || ratio(main) >= 0.8) }
  }
  const score = ratio(items)
  if (kind === 'boss') {
    const perPart = isLevelExam(step) ? 0.75 : 0.7
    return { score, parts, passed: score >= 0.8 && Object.values(parts).every((value) => value >= perPart) }
  }
  return { score, parts, passed: score >= 0.8 }
}

/** The pass mark of a step, in the learner's words (section 4). */
export function passRule(step: number): string {
  const kind = stepKindOf(step).kind
  const level = levelOfStep(step).id
  if (kind === 'mouth') return `Il faut un score moyen de ${level === 'A0' || level === 'A1' ? 70 : 75} sur 100 pour passer.`
  if (kind === 'dictation') return 'Il faut 80 % des mots justes pour passer.'
  if (kind === 'chunks1' || kind === 'chunks2') return 'Il faut répéter chaque phrase de façon compréhensible, et 80 % de bonnes réponses.'
  if (kind === 'boss') return `Il faut 80 % au total, et au moins ${isLevelExam(step) ? 75 : 70} % dans chaque partie.`
  if (kind === 'conversation') return 'Il faut atteindre l’objectif de la conversation, avec assez de phrases comprises.'
  return 'Il faut 80 % pour passer.'
}

/** After 2 failures, a boost before the next try; after 4, the offer to redo the linked step. */
export const helpFor = (failures: number) => (failures >= 4 ? 'go-back' : failures >= 2 ? 'boost' : 'none')

/** The earlier step that prepares each slot ("l'étape précédente liée"). */
const LINKED_SLOT: Record<number, number> = {
  2: 1, 3: 2, 4: 1, 5: 3, 6: 5, 7: 4, 8: 7, 9: 4, 10: 6, 11: 3, 12: 4, 13: 11, 14: 5, 15: 11, 16: 15, 17: 6, 18: 10, 19: 15, 20: 18,
}

export function linkedStep(step: number): number | null {
  const slot = slotOf(step)
  if (slot === 1) return step > 1 ? step - 3 : null
  return firstStepOf(chapterOf(step)) + LINKED_SLOT[slot] - 1
}

/** Mulberry32: the same seed always gives the same order (retries vary, replays are stable). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function seededShuffle<T>(items: T[], seed: number): T[] {
  const random = seededRandom(seed)
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Picks `count` items from a pool twice that size: a new try uses the other half (other
 * questions, section 4), later tries mix everything.
 */
export function pick<T>(pool: T[], count: number, seed: number, attempt: number): T[] {
  if (pool.length <= count) return seededShuffle(pool, seed + attempt)
  if (attempt < 2 && pool.length >= count * 2) {
    const half = Math.floor(pool.length / 2)
    const part = attempt === 0 ? pool.slice(0, half) : pool.slice(half)
    return seededShuffle(part, seed + attempt).slice(0, count)
  }
  return seededShuffle(pool, seed + attempt * 7919).slice(0, count)
}
