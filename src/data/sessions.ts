import { dayKey } from '../lib/format.ts'
import { db, type TehnaDb, type Session } from './db.ts'

/** Today's session row, created on first use (one row per calendar day). */
export async function todaySession(now = new Date(), database: TehnaDb = db): Promise<Session> {
  const date = dayKey(now)
  const existing = await database.sessions.where('date').equals(date).first()
  if (existing) return existing
  const session: Session = { date, start: now.getTime(), end: null, reviewDone: false, stepsTried: [], stepsPassed: [], minutes: 0 }
  session.id = (await database.sessions.add(session)) as number
  return session
}

export async function updateToday(patch: Partial<Omit<Session, 'id' | 'date'>>, now = new Date(), database: TehnaDb = db) {
  const session = await todaySession(now, database)
  await database.sessions.update(session.id!, { ...patch, end: now.getTime() })
}

export const markReviewDone = (now = new Date(), database: TehnaDb = db) => updateToday({ reviewDone: true }, now, database)

export const reviewDoneToday = async (now = new Date(), database: TehnaDb = db) => (await todaySession(now, database)).reviewDone
