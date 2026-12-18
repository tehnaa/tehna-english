// End-of-session tip and real-life mission (sections 8.11 and 8.14), and the recurring mistakes.
import { loadMissions, loadTips } from '../../content/load.ts'
import type { LevelId } from './levels.ts'
import { db, type TehnaDb } from '../../data/db.ts'
import { dayKey } from '../../lib/format.ts'
import { similarity } from '../../lib/text.ts'
import { seededShuffle } from './engine.ts'

const LEVEL_ORDER: LevelId[] = ['A0', 'A1', 'A2', 'B1', 'B2']
const reached = (level: LevelId, current: LevelId) => LEVEL_ORDER.indexOf(level) <= LEVEL_ORDER.indexOf(current)
const THREE_DAYS = 3 * 86_400_000

export type Tip = Awaited<ReturnType<typeof loadTips>>[number]
export type Mission = Awaited<ReturnType<typeof loadMissions>>[number]

/** Saves a mistake that has a stable id (from a tip or from the tutor's analysis). */
export async function recordMistake(pattern: string, example: string, now = Date.now(), database: TehnaDb = db) {
  const entry = await database.errorBank.get(pattern)
  await database.errorBank.put({
    id: pattern,
    examples: [example, ...(entry?.examples ?? [])].slice(0, 5),
    count: (entry?.count ?? 0) + 1,
    lastSeen: now,
    resolved: false,
    fixes: 0,
  })
}

/** A right answer to the exercise of a known mistake; the second one marks it resolved (section 7). */
export async function recordFix(pattern: string, database: TehnaDb = db) {
  const entry = await database.errorBank.get(pattern)
  if (!entry || entry.resolved) return
  const fixes = (entry.fixes ?? 0) + 1
  await database.errorBank.put({ ...entry, fixes, resolved: fixes >= 2 })
}

/** A wrong answer to a "fix the mistake" exercise counts as that tip's mistake when they match. */
export function patternOf(tips: Tip[], wrong: string): string | null {
  let best: { score: number; pattern: string | null } = { score: 0, pattern: null }
  for (const tip of tips) {
    if (!tip.wrong_en || !tip.error_pattern) continue
    const score = similarity(tip.wrong_en, wrong)
    if (score > best.score) best = { score, pattern: tip.error_pattern }
  }
  return best.score >= 0.75 ? best.pattern : null
}

/** First a tip about a mistake the learner really makes, otherwise a tip of their level not seen yet. */
export async function pickTip(level: LevelId, chapter: number, now = Date.now(), database: TehnaDb = db): Promise<Tip | null> {
  const tips = await loadTips()
  if (!tips.length) return null
  const seen = new Map((await database.tipsSeen.toArray()).map((row) => [row.tipId, row.at]))
  const fresh = (tip: Tip) => now - (seen.get(tip.id) ?? 0) > THREE_DAYS
  const errors = (await database.errorBank.toArray()).filter((entry) => !entry.resolved).sort((a, b) => b.count - a.count)
  let tip = errors.map((entry) => tips.find((t) => t.error_pattern === entry.id && fresh(t))).find(Boolean)
  tip ??= tips.find((t) => !seen.has(t.id) && t.chapters.includes(chapter))
  tip ??= tips.find((t) => !seen.has(t.id) && reached(t.level, level) && (t.chapters.length === 0 || t.chapters.some((c) => c <= chapter)))
  tip ??= tips.filter((t) => reached(t.level, level) && fresh(t)).sort((a, b) => (seen.get(a.id) ?? 0) - (seen.get(b.id) ?? 0))[0]
  if (tip) await database.tipsSeen.put({ tipId: tip.id, at: now })
  return tip ?? null
}

/** Today's mission: the same all day, among the missions doable wherever the learner lives ("after" ones need an English-speaking city). */
export async function todayMission(
  level: LevelId,
  chapter: number,
  now = new Date(),
  database: TehnaDb = db,
): Promise<{ mission: Mission; done: boolean } | null> {
  const missions = await loadMissions()
  if (!missions.length) return null
  const date = dayKey(now)
  const existing = await database.missions.where('date').equals(date).first()
  const known = existing && missions.find((m) => m.id === existing.missionId)
  if (existing && known) return { mission: known, done: existing.done }
  const doneBefore = new Set((await database.missions.toArray()).filter((m) => m.done).map((m) => m.missionId))
  const fits = missions.filter(
    (m) => reached(m.level, level) && m.when !== 'after' && (m.chapters.length === 0 || m.chapters.some((c) => c <= chapter)),
  )
  const fresh = fits.filter((m) => !doneBefore.has(m.id))
  const choice = seededShuffle(fresh.length ? fresh : fits, Number(date.replaceAll('-', '')))[0]
  if (!choice) return null
  await database.missions.add({ date, missionId: choice.id, done: false })
  return { mission: choice, done: false }
}

export async function setMissionDone(now = new Date(), database: TehnaDb = db) {
  const row = await database.missions.where('date').equals(dayKey(now)).first()
  if (row?.id !== undefined) await database.missions.update(row.id, { done: true })
}
