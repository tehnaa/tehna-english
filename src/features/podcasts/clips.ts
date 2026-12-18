// Real accents (section 8.9): the start of a real podcast episode is transcribed by Whisper, then
// the app keeps the sentences where the learner knows at least 95 % of the words. Steps 4 and 12 use
// them from A2; when nothing is ready (no internet, no easy sentence), they keep the Kokoro voices.
import { chapterNumbers, loadChapter } from '../../content/load.ts'
import type { Chapter } from '../../content/schema.ts'
import { db } from '../../data/db.ts'
import { transcribeLong, type Segment } from '../../engines/stt.ts'
import { dayKey } from '../../lib/format.ts'
import { toWords } from '../../lib/text.ts'
import { chapterOf, levelOfStep, type LevelId } from '../path/levels.ts'

/** First chapter of A2: the real accents start here. */
export const CLIPS_FROM_CHAPTER = 19
const READY_TARGET = 6

/** Every word of the chapters' English (dialogues, chunks, exercises, vocabulary...). */
export function knownWords(chapters: Chapter[]): Set<string> {
  const known = new Set<string>()
  const walk = (value: unknown): void => {
    if (typeof value === 'string') for (const word of toWords(value)) known.add(word)
    else if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') Object.values(value).forEach(walk)
  }
  chapters.forEach(walk)
  return known
}

const forms = (word: string) => [word, word.replace(/'s$/, ''), word.replace(/s$/, ''), word.replace(/es$/, ''), word.replace(/ed$/, ''), word.replace(/d$/, ''), word.replace(/ing$/, ''), word.replace(/ly$/, '')]

/** Share of a sentence's words that the learner knows (plurals, -ed, -ing and -ly forms count). */
export function coverage(sentence: string, known: Set<string>): number {
  const words = toWords(sentence)
  if (!words.length) return 0
  return words.filter((word) => forms(word).some((form) => known.has(form))).length / words.length
}

/** The pieces worth a dictation: 4 to 14 words, 1.2 to 9 seconds, 95 % known words, no repeats. */
export function pickClips(segments: Segment[], known: Set<string>, max = 12): Segment[] {
  const seen = new Set<string>()
  return segments
    .filter((segment) => {
      const words = toWords(segment.text).length
      const length = segment.end - segment.start
      const key = toWords(segment.text).join(' ')
      if (seen.has(key)) return false
      seen.add(key)
      return segment.start >= 5 && words >= 4 && words <= 14 && length >= 1.2 && length <= 9 && coverage(segment.text, known) >= 0.95
    })
    .slice(0, max)
}

/** Downloads, transcribes and keeps the easy sentences of one new episode. */
export async function prepareClips(level: LevelId, chapter: number): Promise<{ source: string; title: string; added: number }> {
  const chapters = (await Promise.all(chapterNumbers.filter((n) => n <= chapter).map(loadChapter))).filter((c): c is Chapter => c !== null)
  const known = knownWords(chapters)
  const skip = [...new Set((await db.podcastClips.toArray()).map((clip) => clip.episodeUrl))]
  const episode = await window.tehna!.podcasts.fetchEpisode({ level, skip })
  const data = await (await fetch(episode.file)).arrayBuffer()
  // Decoding in a 16 kHz context resamples the mp3 to what Whisper expects.
  const decoded = await new OfflineAudioContext(1, 16_000, 16_000).decodeAudioData(data)
  const samples = decoded.getChannelData(0).slice(0, 16_000 * 360)
  const picked = pickClips(await transcribeLong(samples), known)
  const now = Date.now()
  const rows = picked.map((segment) => ({
    source: episode.source,
    file: episode.file,
    episodeUrl: episode.episodeUrl,
    text: segment.text,
    start: segment.start,
    end: segment.end,
    words: toWords(segment.text),
    usedAt: null,
    at: now,
  }))
  // An episode without any easy sentence is remembered too, so it is not downloaded again.
  await db.podcastClips.bulkAdd(rows.length ? rows : [{ source: episode.source, file: episode.file, episodeUrl: episode.episodeUrl, text: '', start: 0, end: 0, words: [], usedAt: now, at: now }])
  return { source: episode.source, title: episode.title, added: rows.length }
}

/** Unused sentences, oldest first. */
export const readyClips = async (limit: number) =>
  (await db.podcastClips.orderBy('at').toArray()).filter((clip) => clip.text && clip.usedAt === null).slice(0, limit)

export const markClipUsed = (id: number) => db.podcastClips.update(id, { usedAt: Date.now() })

/** At most once a day, in the background, from A2: keeps a few sentences ready for the next steps. */
export async function prepareInBackground(currentStep: number) {
  if (chapterOf(currentStep) < CLIPS_FROM_CHAPTER || (await readyClips(READY_TARGET)).length >= READY_TARGET) return
  try {
    if (localStorage.getItem('clips-tried') === dayKey()) return
    localStorage.setItem('clips-tried', dayKey())
  } catch {
    return
  }
  try {
    await prepareClips(levelOfStep(currentStep).id, chapterOf(currentStep))
  } catch (error) {
    window.tehna?.log('warn', 'podcasts', String(error))
  }
}
