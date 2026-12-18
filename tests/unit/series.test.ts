import { describe, expect, test } from 'vitest'
import { parseRange } from '../../electron/shared.ts'
import { cueAt, matchingCue, parseSubtitles } from '../../src/lib/subtitles.ts'

const SRT = `${String.fromCharCode(0xfeff)}1
00:00:01,000 --> 00:00:02,500
<i>Hey, what's up?</i>

2
00:00:02,500 --> 00:01:04,250
I'm gonna grab a coffee,
you want one?

3
00:01:05,000 --> 00:01:06,000
{\\an8}Sure!
`

const VTT = `WEBVTT

00:00:01.100 --> 00:00:02.400 align:center
Salut, ça va ?

00:00:02.600 --> 00:01:04.000
Je vais prendre un café, tu en veux un ?
`

describe('subtitles', () => {
  test('.srt: times in seconds, tags removed, lines joined', () => {
    expect(parseSubtitles(SRT)).toEqual([
      { start: 1, end: 2.5, text: "Hey, what's up?" },
      { start: 2.5, end: 64.25, text: "I'm gonna grab a coffee, you want one?" },
      { start: 65, end: 66, text: 'Sure!' },
    ])
  })

  test('.vtt: header and cue settings ignored', () => {
    expect(parseSubtitles(VTT).map((cue) => [cue.start, cue.end])).toEqual([
      [1.1, 2.4],
      [2.6, 64],
    ])
  })

  test('the French line that overlaps most goes with the English one; the line at a given time', () => {
    const en = parseSubtitles(SRT)
    const fr = parseSubtitles(VTT)
    expect(matchingCue(en[1], fr)?.text).toBe('Je vais prendre un café, tu en veux un ?')
    expect(matchingCue(en[2], fr)).toBeNull()
    expect(cueAt(en, 0)).toBe(0)
    expect(cueAt(en, 3)).toBe(1)
    expect(cueAt(en, 64.5)).toBe(2) // between two lines: the next one
    expect(cueAt(en, 70)).toBe(-1)
  })
})

describe('video byte ranges', () => {
  test('seeking asks for a part of the file', () => {
    expect(parseRange('bytes=0-', 1000)).toEqual({ start: 0, end: 999 })
    expect(parseRange('bytes=100-199', 1000)).toEqual({ start: 100, end: 199 })
    expect(parseRange('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 })
    expect(parseRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 })
    expect(parseRange(null, 1000)).toBeNull()
    expect(parseRange('bytes=2000-', 1000)).toBeNull()
    expect(parseRange('items=0-1', 1000)).toBeNull()
  })
})
