import type { z } from 'zod'
import { onLearnerChange, personalize } from './learner.ts'
import {
  chapterSchema,
  examSchema,
  falseFriendsSchema,
  missionsSchema,
  soundsSchema,
  tipsSchema,
  transparentSchema,
  vocabSchema,
  type Chapter,
  type Exam,
  type VocabEntry,
} from './schema.ts'

// The programme is bundled with the app; each file is loaded the first time it is needed.
type Loader = () => Promise<unknown>
const chapterLoaders = import.meta.glob('../../content/chapters/*.json', { import: 'default' }) as Record<string, Loader>
const examLoaders = import.meta.glob('../../content/exams/*.json', { import: 'default' }) as Record<string, Loader>
const otherLoaders = import.meta.glob(
  ['../../content/banks/*.json', '../../content/tips.json', '../../content/missions.json', '../../content/vocab/ngsl.json'],
  { import: 'default' },
) as Record<string, Loader>

// Files are kept with the tags filled in ({name}, {masculine|feminine}): a new name or gender
// in the settings empties the cache, so the next screen loads them again.
const cache = new Map<string, Promise<unknown>>()
onLearnerChange(() => cache.clear())
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  let promise = cache.get(key) as Promise<T> | undefined
  if (!promise) {
    promise = load()
    promise.catch(() => cache.delete(key))
    cache.set(key, promise)
  }
  return promise
}

const numberOf = (path: string) => Number(/(\d+)\.json$/.exec(path)?.[1])

/** Chapters present in content/ (all 50 once the programme is complete). */
export const chapterNumbers = Object.keys(chapterLoaders).map(numberOf).sort((a, b) => a - b)

export function loadChapter(n: number): Promise<Chapter | null> {
  const path = Object.keys(chapterLoaders).find((key) => numberOf(key) === n)
  if (!path) return Promise.resolve(null)
  return once(path, async () => chapterSchema.parse(personalize(await chapterLoaders[path]())))
}

export function loadExam(id: Exam['id']): Promise<Exam | null> {
  const path = Object.keys(examLoaders).find((key) => key.endsWith(`/${id}.json`))
  if (!path) return Promise.resolve(null)
  return once(path, async () => examSchema.parse(personalize(await examLoaders[path]())))
}

function loadOther<T>(file: string, schema: z.ZodType<T>, empty: T): Promise<T> {
  const path = Object.keys(otherLoaders).find((key) => key.endsWith(`/${file}`))
  if (!path) return Promise.resolve(empty)
  return once(path, async () => schema.parse(personalize(await otherLoaders[path]())))
}

export const loadSounds = () => loadOther('banks/sounds.json', soundsSchema, [])
export const loadFalseFriends = () => loadOther('banks/false-friends.json', falseFriendsSchema, [])
export const loadTransparentWords = () => loadOther('banks/transparent-words.json', transparentSchema, [])
export const loadTips = () => loadOther('tips.json', tipsSchema, [])
export const loadMissions = () => loadOther('missions.json', missionsSchema, [])

export const loadVocab = (): Promise<Map<string, VocabEntry>> =>
  once('vocab-map', async () => new Map((await loadOther('vocab/ngsl.json', vocabSchema, [])).map((entry) => [entry.lemma, entry])))

/** NGSL-Spoken frequencies (CSV of the list's authors), for the vocabulary coverage. */
export const loadSpokenCsv = () =>
  once('spoken-csv', async () => (await import('../../content/sources/NGSL-Spoken_12_stats.csv?raw')).default)
