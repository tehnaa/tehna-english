import { useEffect, useState } from 'react'
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart } from 'recharts'
import { loadChapter, loadSpokenCsv } from '../../content/load.ts'
import { db, type ProgressSnapshot } from '../../data/db.ts'
import { dayKey, formatInt } from '../../lib/format.ts'
import { STEPS_PER_CHAPTER } from '../path/levels.ts'
import { estimate, parseFrequencies, radar, SKILLS, streak, totalMinutes, vocabularyCoverage, type Skill } from './stats.ts'

type Data = {
  canDo: string[]
  skills: Record<Skill, number | null>
  coverage: number
  streakDays: number
  joker: boolean
  minutes: number
  forecast: ReturnType<typeof estimate>
  history: ProgressSnapshot[]
}

const monthYear = new Intl.DateTimeFormat('fr-CA', { month: 'long', year: 'numeric' })

/** Today's photo of the percentage and the radar (table `progressHistory`), for the history curve. */
export async function saveSnapshot(now = new Date()) {
  const [attempts, passedSteps] = await Promise.all([db.attempts.toArray(), db.stepProgress.where('status').equals('passed').count()])
  attempts.sort((a, b) => a.at - b.at)
  const skills = Object.fromEntries(Object.entries(radar(attempts)).filter(([, value]) => value !== null)) as Record<string, number>
  await db.progressHistory.put({ date: dayKey(now), passedSteps, radar: skills })
}

async function loadData(): Promise<Data> {
  const now = new Date()
  await saveSnapshot(now)
  const [attempts, sessions, notes, cards, passed, csv, history] = await Promise.all([
    db.attempts.toArray(),
    db.sessions.toArray(),
    db.notes.toArray(),
    db.cards.toArray(),
    db.stepProgress.where('status').equals('passed').toArray(),
    loadSpokenCsv(),
    db.progressHistory.orderBy('date').toArray(),
  ])
  attempts.sort((a, b) => a.at - b.at)
  const passedChapters = passed.filter((row) => row.step % STEPS_PER_CHAPTER === 0).map((row) => row.step / STEPS_PER_CHAPTER)
  const chapters = await Promise.all(passedChapters.sort((a, b) => a - b).map(loadChapter))
  const { days, jokerUsedThisWeek } = streak(sessions, now)
  return {
    canDo: chapters.flatMap((chapter) => (chapter ? [chapter.can_do_fr] : [])),
    skills: radar(attempts),
    coverage: vocabularyCoverage(notes, cards, parseFrequencies(csv), now),
    streakDays: days,
    joker: jokerUsedThisWeek,
    minutes: totalMinutes(sessions),
    forecast: estimate(passed.flatMap((row) => (row.passedAt ? [row.passedAt] : [])), sessions, passed.length, now),
    history: history.slice(-60),
  }
}

function History({ history }: { history: ProgressSnapshot[] }) {
  if (history.length < 2) return <p className="text-ink-2">La courbe de ta progression apparaît dès demain.</p>
  const max = Math.max(10, ...history.map((point) => point.passedSteps))
  const points = history.map((point, i) => `${((i / (history.length - 1)) * 300).toFixed(1)},${(80 - (point.passedSteps / max) * 76).toFixed(1)}`)
  return (
    <svg viewBox="0 0 300 84" className="h-24 w-full" role="img" aria-label={`Ta progression sur ${history.length} jours`}>
      <polyline points={`0,84 ${points.join(' ')} 300,84`} fill="var(--primary-soft)" stroke="none" />
      <polyline points={points.join(' ')} fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  )
}

/** Top of "Mon chemin": what the learner can do, their skills and their pace. Never changes the percentage. */
export function ProgressPanel() {
  const [data, setData] = useState<Data | null>(null)
  useEffect(() => {
    void loadData().then(setData)
  }, [])
  if (!data) return null
  const chart = SKILLS.map((skill) => ({ skill: skill.label, value: data.skills[skill.id] ?? 0 }))
  const hours = Math.floor(data.minutes / 60)

  return (
    <section className="mb-10 grid gap-5 sm:grid-cols-2" aria-label="Ta progression" data-testid="progress-panel">
      <div className="rounded-3xl bg-surface p-5 shadow-soft sm:col-span-2">
        <h2 className="font-display text-xl font-bold">Ce que je sais faire</h2>
        {data.canDo.length ? (
          <ul className="mt-2 space-y-1 text-lg">
            {data.canDo.map((line) => (
              <li key={line}>✓ {line}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-ink-2">Réussis ton premier chapitre : sa nouvelle compétence s’affichera ici.</p>
        )}
      </div>

      <div className="rounded-3xl bg-surface p-5 shadow-soft">
        <h2 className="font-display text-xl font-bold">Tes compétences</h2>
        <div className="flex justify-center" data-testid="radar">
          <RadarChart width={300} height={240} data={chart} outerRadius={80}>
            <PolarGrid stroke="var(--line)" />
            <PolarAngleAxis dataKey="skill" tick={{ fill: 'var(--ink-2)', fontSize: 12 }} />
            <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
            <Radar dataKey="value" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.3} isAnimationActive={false} />
          </RadarChart>
        </div>
        <p className="text-sm text-ink-2">Pour info : tes notes récentes par compétence. Ça ne change pas ton pourcentage.</p>
      </div>

      <div className="space-y-4 rounded-3xl bg-surface p-5 shadow-soft">
        <p className="text-lg" data-testid="coverage">
          Tu connais <strong>{Math.round(data.coverage * 100)} %</strong> des mots qu’on entend dans une conversation.
        </p>
        <p className="text-lg">
          Série : <strong>{formatInt(data.streakDays)} jour{data.streakDays > 1 ? 's' : ''}</strong>
          {data.joker ? <span className="text-ink-2"> (joker de la semaine utilisé)</span> : null}
        </p>
        <p className="text-lg">
          Temps total : <strong>{hours ? `${hours} h ` : ''}{data.minutes % 60} min</strong>
        </p>
        {data.forecast ? (
          <p className="text-lg" data-testid="estimate">
            À ce rythme, 100 % vers <strong>{monthYear.format(data.forecast.finish)}</strong>.
            {data.forecast.at20 ? ` À 20 minutes par jour : ${monthYear.format(data.forecast.at20)}.` : ''} Ça bouge avec ton rythme.
          </p>
        ) : (
          <p className="text-ink-2">Après une semaine d’entraînement, je pourrai estimer quand tu arriveras à 100 %.</p>
        )}
        <History history={data.history} />
      </div>
    </section>
  )
}
