import Dexie, { type EntityTable } from 'dexie'
import type { Gender } from '../content/learner.ts'

// Timestamps are epoch milliseconds and calendar days are local 'YYYY-MM-DD' strings:
// both survive a JSON export/import unchanged.

export type FrenchHelp = 'auto' | 'plus' | 'moins'

export type Profile = {
  id: 'me'
  firstName: string
  /** Asked on the first launch (masculine or feminine wording); null until then. */
  gender: Gender | null
  dailyGoalMin: number
  frenchHelp: FrenchHelp
  currentStep: number
  createdAt: number
  onboardedAt: number | null
}

export type SettingRow = { key: string; value: unknown }

export type StepStatus = 'locked' | 'current' | 'passed'

export type StepProgress = {
  step: number
  status: StepStatus
  bestScore: number | null
  attempts: number
  partScores: Record<string, number> | null
  passedAt: number | null
}

export type Attempt = {
  id?: number
  step: number
  kind: string
  score: number
  parts: Record<string, number> | null
  passed: boolean
  durationMs: number
  helpUsed: boolean
  mistakes: { prompt: string; expected: string; given: string }[]
  at: number
}

export type ProgressSnapshot = { date: string; passedSteps: number; radar: Record<string, number> }

export type NoteType = 'word' | 'chunk' | 'sentence' | 'minimal_pair' | 'false_friend' | 'real_speech'

export type Note = {
  id?: number
  type: NoteType
  en: string
  fr: string
  phonetic?: string
  source: string
  tags: string[]
  /** Words only: the example sentence used by the gap and repeat cards. */
  example_en?: string
  example_fr?: string
  createdAt: number
}

/** FSRS fields are kept as ts-fsrs 6 names them; dates as epoch ms. */
export type Card = {
  id?: number
  noteId: number
  cardType: 1 | 2 | 3 | 4
  due: number
  stability: number
  difficulty: number
  scheduled_days: number
  learning_steps: number
  reps: number
  lapses: number
  state: number
  last_review: number | null
  successes: number
}

export type ReviewLog = {
  id?: number
  cardId: number
  rating: number
  state: number
  due: number
  stability: number
  difficulty: number
  scheduled_days: number
  learning_steps: number
  review: number
  durationMs: number
}

export type Recording = { id?: number; file: string; target: string; transcript: string | null; score: number | null; at: number }

export type Conversation = {
  id?: number
  step: number
  scenario: string
  persona: string
  level: string
  messages: unknown[]
  report: unknown
  at: number
}

export type VoiceNote = {
  id?: number
  step: number
  persona: string
  from: 'persona' | 'learner'
  textEn: string
  textFr: string | null
  file: string | null
  at: number
}

/** `fixes`: right answers since the last slip; two make the mistake resolved. */
export type ErrorEntry = { id: string; examples: string[]; count: number; lastSeen: number; resolved: boolean; fixes?: number }

export type Session = {
  id?: number
  date: string
  start: number
  end: number | null
  reviewDone: boolean
  stepsTried: number[]
  stepsPassed: number[]
  minutes: number
}

/** A sentence cut from a real podcast episode (steps 4 and 12 from A2). `start`/`end` in seconds. */
export type PodcastClip = {
  id?: number
  source: string
  file: string
  episodeUrl: string
  text: string
  start: number
  end: number
  words: string[]
  usedAt: number | null
  at: number
}
/** A video of the series bonus. `path` holds its id at media://local/series/<id>; subtitles are kept as text. */
export type MediaItem = { id?: number; path: string; name: string; subtitles: { en?: string; fr?: string }; lastPosition: number; addedAt: number }
export type Immersion = { id?: number; date: string; minutes: number }
export type TipSeen = { tipId: string; at: number }
export type Mission = { id?: number; date: string; missionId: string; done: boolean }

export const SCHEMA_VERSION = 1

/** Version 1 of the schema. A later change adds `.version(2).stores(...).upgrade(...)` in openDb. */
const SCHEMA_V1 = {
  profile: '&id',
  settings: '&key',
  stepProgress: '&step, status',
  attempts: '++id, step, at',
  progressHistory: '&date',
  notes: '++id, type, source, [type+en]',
  cards: '++id, noteId, due, [noteId+cardType]',
  reviewLogs: '++id, cardId, review',
  recordings: '++id, at',
  conversations: '++id, step, at',
  voiceNotes: '++id, step, at',
  errorBank: '&id, lastSeen',
  sessions: '++id, date, start',
  podcastClips: '++id, source, at',
  media: '++id, &path',
  immersion: '++id, date',
  tipsSeen: '&tipId, at',
  missions: '++id, date',
} as const

export type TableName = keyof typeof SCHEMA_V1
export const TABLE_NAMES = Object.keys(SCHEMA_V1) as TableName[]

export type TehnaDb = Dexie & {
  profile: EntityTable<Profile, 'id'>
  settings: EntityTable<SettingRow, 'key'>
  stepProgress: EntityTable<StepProgress, 'step'>
  attempts: EntityTable<Attempt, 'id'>
  progressHistory: EntityTable<ProgressSnapshot, 'date'>
  notes: EntityTable<Note, 'id'>
  cards: EntityTable<Card, 'id'>
  reviewLogs: EntityTable<ReviewLog, 'id'>
  recordings: EntityTable<Recording, 'id'>
  conversations: EntityTable<Conversation, 'id'>
  voiceNotes: EntityTable<VoiceNote, 'id'>
  errorBank: EntityTable<ErrorEntry, 'id'>
  sessions: EntityTable<Session, 'id'>
  podcastClips: EntityTable<PodcastClip, 'id'>
  media: EntityTable<MediaItem, 'id'>
  immersion: EntityTable<Immersion, 'id'>
  tipsSeen: EntityTable<TipSeen, 'tipId'>
  missions: EntityTable<Mission, 'id'>
}

export function openDb(name = 'tehna-english'): TehnaDb {
  const database = new Dexie(name) as TehnaDb
  database.version(1).stores(SCHEMA_V1)
  return database
}

export const db = openDb()

export function defaultProfile(now = Date.now()): Profile {
  return {
    id: 'me',
    firstName: '',
    gender: null,
    dailyGoalMin: 10,
    frenchHelp: 'auto',
    currentStep: 1,
    createdAt: now,
    onboardedAt: null,
  }
}

/** Creates the 1 000 rows of the path once: step 1 is current, every other step is locked. */
export async function ensurePath(database: TehnaDb = db): Promise<void> {
  if ((await database.stepProgress.count()) > 0) return
  await database.stepProgress.bulkAdd(
    Array.from({ length: 1000 }, (_, i) => ({
      step: i + 1,
      status: i === 0 ? ('current' as const) : ('locked' as const),
      bestScore: null,
      attempts: 0,
      partScores: null,
      passedAt: null,
    })),
  )
}
