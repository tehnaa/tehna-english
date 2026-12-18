import { app, ipcMain, net } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Episode, EpisodeRequest } from '../preload/api.ts'
import { parseFeedItems, type LogLevel } from './shared.ts'

// Real accents (section 8.9): the main process finds a podcast feed with the iTunes Search API,
// reads its RSS and downloads the start of an episode. The renderer transcribes it with Whisper.

/** Feeds by level: American first, then British. Looked up by name each time. */
export const FEEDS = [
  { name: 'All Ears English', term: 'All Ears English Podcast', match: 'all ears english', from: 'A2' },
  { name: 'Culips', term: 'Culips Everyday English Podcast', match: 'culips', from: 'A2' },
  { name: 'Real English Conversations', term: 'Real English Conversations Podcast', match: 'real english conversations', from: 'A2' },
  { name: 'VOA Learning English', term: 'VOA Learning English American Stories', match: 'voa', from: 'A2' },
  { name: '6 Minute English (BBC)', term: '6 Minute English BBC', match: '6 minute english', from: 'B1' },
  // From B1, native American English (NPR); in B2, other accents (chapter 47).
  { name: 'Up First (NPR)', term: 'Up First NPR', match: 'up first', from: 'B1' },
  { name: 'Planet Money (NPR)', term: 'Planet Money NPR', match: 'planet money', from: 'B1' },
  { name: 'Conversations (ABC, accent australien)', term: 'ABC Conversations', match: 'conversations', from: 'B2' },
  { name: 'The Irish Passport (accent irlandais)', term: 'The Irish Passport', match: 'irish passport', from: 'B2' },
  { name: 'Off the Ball (BBC Scotland, accent écossais)', term: 'BBC Scotland Off the Ball', match: 'off the ball', from: 'B2' },
  { name: 'The Seen and the Unseen (accent indien)', term: 'The Seen and the Unseen', match: 'the seen and the unseen', from: 'B2' },
] as const

const LEVELS = ['A0', 'A1', 'A2', 'B1', 'B2']
/** About 6 minutes of a 128 kb/s mp3: enough sentences, quick to download and transcribe. */
const BYTES = 6_000_000

async function feedUrl(term: string, match: string): Promise<string | null> {
  const response = await net.fetch(`https://itunes.apple.com/search?media=podcast&limit=5&term=${encodeURIComponent(term)}`)
  const { results } = (await response.json()) as { results: { collectionName?: string; feedUrl?: string }[] }
  return results.find((result) => result.feedUrl && result.collectionName?.toLowerCase().includes(match))?.feedUrl ?? null
}

export function registerPodcasts(log: (level: LogLevel, scope: string, ...parts: unknown[]) => void) {
  ipcMain.handle('podcasts:fetch-episode', async (_event, { level, skip }: EpisodeRequest): Promise<Episode> => {
    const open = FEEDS.filter((feed) => LEVELS.indexOf(feed.from) <= LEVELS.indexOf(level))
    // Turn through the sources: each new episode comes from the next podcast of the list.
    const first = skip.length % open.length
    const feeds = [...open.slice(first), ...open.slice(0, first)]
    const errors: string[] = []
    for (const feed of feeds) {
      try {
        const url = await feedUrl(feed.term, feed.match)
        if (!url) throw new Error('flux introuvable')
        const items = parseFeedItems(await (await net.fetch(url)).text())
        const item = items.find((entry) => !skip.includes(entry.url) && (entry.durationS === null || entry.durationS <= 30 * 60))
        if (!item) throw new Error('aucun nouvel épisode')
        const name = `${createHash('sha1').update(item.url).digest('hex').slice(0, 16)}.mp3`
        const dir = join(app.getPath('userData'), 'podcasts')
        if (!existsSync(join(dir, name))) {
          const response = await net.fetch(item.url, { headers: { Range: `bytes=0-${BYTES - 1}` } })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          mkdirSync(dir, { recursive: true })
          writeFileSync(join(dir, name), Buffer.from(await response.arrayBuffer()))
        }
        log('info', 'podcasts', `${feed.name} : ${item.title}`)
        return { source: feed.name, title: item.title, episodeUrl: item.url, file: `media://local/podcasts/${name}` }
      } catch (error) {
        errors.push(`${feed.name} : ${String(error)}`)
      }
    }
    throw new Error(`Aucun épisode disponible (${errors.join(' ; ')})`)
  })
}
