// What the learner sees of their progress (section 4): radar, vocabulary coverage, streak with a weekly
// joker, total time, honest estimate. Pure functions over the database rows, covered by
// tests/unit/progress.test.ts. None of them ever changes the percentage.
import type { Part } from '../../content/schema.ts'
import type { Attempt, Card, Note, Session } from '../../data/db.ts'
import { retrievability } from '../../engines/srs.ts'
import { dayKey } from '../../lib/format.ts'
import { TOTAL_STEPS, type StepKind } from '../path/levels.ts'

export type Skill = 'listening' | 'speaking' | 'vocabulary' | 'pronunciation' | 'reading'

export const SKILLS: { id: Skill; label: string }[] = [
  { id: 'listening', label: 'Écoute' },
  { id: 'speaking', label: 'Parole' },
  { id: 'vocabulary', label: 'Vocabulaire' },
  { id: 'pronunciation', label: 'Prononciation' },
  { id: 'reading', label: 'Lecture et structures' },
]

const SKILL_OF: Record<StepKind, Skill | null> = {
  discovery: 'listening',
  listening: 'listening',
  ear: 'listening',
  real_speech: 'listening',
  dictation: 'listening',
  chunks1: 'vocabulary',
  chunks2: 'vocabulary',
  mini_review: 'vocabulary',
  mixed_review: 'vocabulary',
  mouth: 'pronunciation',
  situations: 'speaking',
  voice_note: 'speaking',
  roleplay: 'speaking',
  conversation: 'speaking',
  retell: 'speaking',
  pattern: 'reading',
  pattern_practice: 'reading',
  reading: 'reading',
  pitfalls: 'reading',
  boss: null, // counted part by part
}

const SKILL_OF_PART: Record<Part, Skill> = { listening: 'listening', speaking: 'speaking', words: 'vocabulary', structures: 'reading' }

/** 0 to 100 per skill: the mean of its last 50 scores (null before any). Attempts oldest first. */
export function radar(attempts: Attempt[]): Record<Skill, number | null> {
  const scores: Record<Skill, number[]> = { listening: [], speaking: [], vocabulary: [], pronunciation: [], reading: [] }
  for (const attempt of attempts) {
    const skill = SKILL_OF[attempt.kind as StepKind]
    if (skill) scores[skill].push(attempt.score)
    else for (const [part, value] of Object.entries(attempt.parts ?? {})) scores[SKILL_OF_PART[part as Part]]?.push(value)
  }
  const result = {} as Record<Skill, number | null>
  for (const { id } of SKILLS) {
    const last = scores[id].slice(-50)
    result[id] = last.length ? Math.round((last.reduce((sum, value) => sum + value, 0) / last.length) * 100) : null
  }
  return result
}

/** NGSL-Spoken frequencies per million (columns Lemma, Rank, SFI, U). */
export function parseFrequencies(csv: string): Map<string, number> {
  const rows = csv.trim().split(/\r?\n/).slice(1)
  return new Map(rows.map((row) => row.split(',')).map(([lemma, , , u]) => [lemma.trim().toLowerCase(), Number(u)]))
}

/**
 * Share of the words heard in a conversation that the learner knows: frequencies of the known words
 * divided by the total. A word is known when one of its cards has 2 successes and R ≥ 0.85.
 */
export function vocabularyCoverage(notes: Note[], cards: Card[], frequencies: Map<string, number>, now = new Date()): number {
  let total = 0
  for (const value of frequencies.values()) total += value
  if (!total) return 0
  const knownNotes = new Set(cards.filter((card) => card.successes >= 2 && retrievability(card, now) >= 0.85).map((card) => card.noteId))
  const known = new Set(notes.filter((note) => note.type === 'word' && knownNotes.has(note.id!)).map((note) => note.en.toLowerCase()))
  let covered = 0
  for (const lemma of known) covered += frequencies.get(lemma) ?? 0
  return covered / total
}

const previousDay = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1)
const weekOf = (day: Date) => dayKey(new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7)))

/** A day counts once a step is passed or 10 minutes are done (section 8.3). */
export const isActiveDay = (session: Session) => session.stepsPassed.length > 0 || session.minutes >= 10

/**
 * Days in a row. Today not done yet does not break the streak; one missed day per calendar week
 * (Monday to Sunday) is covered by the joker.
 */
export function streak(sessions: Session[], now = new Date()): { days: number; jokerUsedThisWeek: boolean } {
  const active = new Set(sessions.filter(isActiveDay).map((session) => session.date))
  if (!active.size) return { days: 0, jokerUsedThisWeek: false }
  const earliest = [...active].sort()[0]
  const jokers = new Set<string>()
  let day = active.has(dayKey(now)) ? now : previousDay(now)
  let days = 0
  while (dayKey(day) >= earliest) {
    if (active.has(dayKey(day))) days++
    else if (jokers.has(weekOf(day)) || days === 0) break
    else jokers.add(weekOf(day))
    day = previousDay(day)
  }
  return { days, jokerUsedThisWeek: jokers.has(weekOf(now)) }
}

export const STREAK_MILESTONES = [7, 30, 100, 365]

export const totalMinutes = (sessions: Session[]) => Math.round(sessions.reduce((sum, session) => sum + session.minutes, 0))

const DAY = 86_400_000

/**
 * "À ce rythme, 100 % vers…": steps passed per day over the last 21 days, and what 20 minutes a
 * day would give. Null without enough data (a week of use and 5 steps passed).
 */
export function estimate(
  passedAt: number[],
  sessions: Session[],
  passedSteps: number,
  now = new Date(),
): { finish: Date; at20: Date | null; perDay: number } | null {
  if (passedSteps >= TOTAL_STEPS || !passedAt.length) return null
  const since = now.getTime() - 21 * DAY
  const recent = passedAt.filter((at) => at >= since).length
  const days = Math.min(21, (now.getTime() - Math.min(...passedAt)) / DAY)
  if (days < 7 || recent < 5) return null
  const perDay = recent / days
  const remaining = TOTAL_STEPS - passedSteps
  const minutes = sessions.filter((session) => session.start >= since).reduce((sum, session) => sum + session.minutes, 0)
  const at20 = minutes > 0 ? new Date(now.getTime() + (remaining / ((recent / minutes) * 20)) * DAY) : null
  return { finish: new Date(now.getTime() + (remaining / perDay) * DAY), at20, perDay }
}
