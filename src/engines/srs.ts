// Spaced repetition with FSRS (ts-fsrs). Pure functions: the database lives in src/data/srs.ts.
import { createEmptyCard, fsrs, generatorParameters, Rating, type Card as FsrsCard, type Grade, type State } from 'ts-fsrs'
import type { Card, ReviewLog } from '../data/db.ts'

/** 1 listen → meaning, 2 French → say it, 3 sentence with a gap said aloud, 4 listen and repeat. */
export type CardType = 1 | 2 | 3 | 4

export const scheduler = fsrs(generatorParameters({ request_retention: 0.9, maximum_interval: 365, enable_fuzz: true }))

const toFsrs = (card: Card): FsrsCard => ({
  due: new Date(card.due),
  stability: card.stability,
  difficulty: card.difficulty,
  scheduled_days: card.scheduled_days,
  learning_steps: card.learning_steps,
  reps: card.reps,
  lapses: card.lapses,
  state: card.state as State,
  last_review: card.last_review === null ? undefined : new Date(card.last_review),
})

export function createCard(noteId: number, cardType: CardType, now: Date): Card {
  const empty = createEmptyCard(now)
  return {
    noteId,
    cardType,
    due: empty.due.getTime(),
    stability: empty.stability,
    difficulty: empty.difficulty,
    scheduled_days: empty.scheduled_days,
    learning_steps: empty.learning_steps,
    reps: 0,
    lapses: 0,
    state: empty.state,
    last_review: null,
    successes: 0,
  }
}

/** Automatic grade (section 8.10): wrong → Again, right but slow → Hard, right → Good, right and fast → Easy. */
export function gradeFor(correct: boolean, durationMs: number, spoken: boolean): Grade {
  if (!correct) return Rating.Again
  const [fast, slow] = spoken ? [4_000, 12_000] : [2_500, 8_000]
  return durationMs <= fast ? Rating.Easy : durationMs <= slow ? Rating.Good : Rating.Hard
}

export function reviewCard(card: Card, grade: Grade, now: Date, durationMs: number): { card: Card; log: ReviewLog } {
  const { card: next, log } = scheduler.next(toFsrs(card), now, grade)
  return {
    card: {
      ...card,
      due: next.due.getTime(),
      stability: next.stability,
      difficulty: next.difficulty,
      scheduled_days: next.scheduled_days,
      learning_steps: next.learning_steps,
      reps: next.reps,
      lapses: next.lapses,
      state: next.state,
      last_review: now.getTime(),
      successes: card.successes + (grade === Rating.Again ? 0 : 1),
    },
    log: {
      cardId: card.id ?? 0,
      rating: log.rating,
      state: log.state,
      due: log.due.getTime(),
      stability: log.stability,
      difficulty: log.difficulty,
      scheduled_days: log.scheduled_days,
      learning_steps: log.learning_steps,
      review: now.getTime(),
      durationMs,
    },
  }
}

/** Probability that the learner still remembers the card right now (0 when never reviewed). */
export const retrievability = (card: Card, now: Date) =>
  card.last_review === null ? 0 : scheduler.retrievability(toFsrs(card), now)

/** Section 4: a word counts as known with two successes and a recall probability of 0.85 or more. */
export const isKnown = (card: Card, now: Date) => card.successes >= 2 && retrievability(card, now) >= 0.85

/** Daily review: 20 cards and 3 minutes at most (section 8.10). */
export const REVIEW_LIMITS = { cards: 20, ms: 3 * 60_000 }

/** Below 60 % right, a short catch-up step on the forgotten words comes before the next step. */
export const needsRemediation = (results: boolean[]) =>
  results.length > 0 && results.filter(Boolean).length / results.length < 0.6
