import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { parseFeedItems } from '../../electron/shared.ts'
import { chapterSchema } from '../../src/content/schema.ts'
import { coverage, knownWords, pickClips } from '../../src/features/podcasts/clips.ts'
import { buildPlan } from '../../src/features/steps/plan.ts'

const chapter = chapterSchema.parse(JSON.parse(readFileSync(join(process.cwd(), 'content', 'chapters', '03.json'), 'utf8')))

describe('podcast feed', () => {
  test('episodes with their mp3 and length, CDATA and entities decoded', () => {
    const xml = `<rss><channel><title>Show</title>
      <item><title><![CDATA[Let's Learn English! Trips & Travel]]></title><enclosure url="https://x.fm/a.mp3" length="1" type="audio/mpeg"/><itunes:duration>00:22:07</itunes:duration></item>
      <item><title>Words &amp; phrases &#8211; part 2</title><enclosure length="2" url="https://x.fm/b.mp3"/><itunes:duration>268</itunes:duration></item>
      <item><title>No audio</title></item>
    </channel></rss>`
    expect(parseFeedItems(xml)).toEqual([
      { title: "Let's Learn English! Trips & Travel", url: 'https://x.fm/a.mp3', durationS: 1327 },
      { title: 'Words & phrases – part 2', url: 'https://x.fm/b.mp3', durationS: 268 },
    ])
  })
})

describe('easy sentences', () => {
  const known = knownWords([chapter])
  test('the words of the chapters are known, with their plural and -ing forms', () => {
    expect(known.has('coffee')).toBe(true)
    expect(coverage('Coffee, please.', known)).toBe(1)
    expect(coverage('Coffees, please.', known)).toBe(1)
    expect(coverage('The epistemological ramifications are profound.', known)).toBeLessThan(0.5)
  })

  test('only short, clear sentences with 95 % known words are kept, once', () => {
    const segments = [
      { text: 'Welcome to the show!', start: 0, end: 2 }, // jingle at the very start
      { text: 'Can I have a coffee, please?', start: 10, end: 12.5 },
      { text: 'Can I have a coffee, please?', start: 40, end: 42.5 }, // repeated
      { text: 'Okay.', start: 13, end: 13.5 }, // too short
      { text: 'The epistemological ramifications of caffeine are profound.', start: 20, end: 24 },
      { text: 'Can I have a coffee please and a muffin too and a tea and a cookie for my friend?', start: 30, end: 36 }, // too long
    ]
    expect(pickClips(segments, known).map((clip) => clip.text)).toEqual(['Can I have a coffee, please?'])
  })
})

describe('steps 4 and 12 with real accents', () => {
  const base = { chapter, attempt: 0, help: 'none' as const, frenchHelp: 'auto' as const, sounds: [], previous: [], exam: null }
  const clips = [
    { id: 1, file: 'media://local/podcasts/a.mp3', start: 10, end: 12, text: 'Can I have a coffee?', source: 'All Ears English' },
    { id: 2, file: 'media://local/podcasts/a.mp3', start: 20, end: 23, text: 'It is really cold today.', source: 'All Ears English' },
  ]
  test('two podcast sentences replace two Kokoro ones', () => {
    const dictation = buildPlan({ ...base, step: 52, clips }).screens
    expect(dictation).toHaveLength(6)
    expect(dictation.filter((s) => s.kind === 'clip').map((s) => s.kind === 'clip' && s.group)).toEqual(['dictation', 'dictation'])
    const listening = buildPlan({ ...base, step: 44, clips }).screens
    expect(listening.filter((s) => s.kind === 'clip')).toHaveLength(2)
  })
  test('without clips (no internet), the steps keep the Kokoro voices', () => {
    expect(buildPlan({ ...base, step: 52 }).screens.every((s) => s.kind === 'exercise')).toBe(true)
  })
})
