import { dictionary } from 'cmu-pronouncing-dictionary'
import { describe, expect, test } from 'vitest'
import { normalizeContour, pitchContour, yin } from '../../src/lib/pitch.ts'
import { phonesFrom, scorePronunciation, soundOf } from '../../src/lib/pronounce.ts'

const phones = phonesFrom(dictionary)
const sine = (hz: (t: number) => number, seconds: number, rate = 16_000) => {
  const samples = new Float32Array(Math.round(seconds * rate))
  let phase = 0
  for (let i = 0; i < samples.length; i++) {
    phase += (2 * Math.PI * hz(i / rate)) / rate
    samples[i] = 0.5 * Math.sin(phase)
  }
  return samples
}

describe('pronunciation score', () => {
  test('the exact sentence scores 100, a different one scores low', () => {
    expect(scorePronunciation('Where is the smoking area?', 'Where is the smoking area?', phones).score).toBe(100)
    expect(scorePronunciation('Where is the smoking area?', "I'd like a cup of tea.", phones).score).toBeLessThan(60)
  })

  test('a word heard as a close word is orange, with the sound to work on', () => {
    const result = scorePronunciation('I think so', 'I sink so', phones)
    expect(result.words.map((w) => w.status)).toEqual(['ok', 'close', 'ok'])
    expect(result.sounds).toEqual(['th-s'])
    expect(result.score).toBe(83)
  })

  test('the CMU dictionary names the sound behind the mistake', () => {
    const sound = (a: string, b: string) => soundOf(a, phones(a)!, phones(b)!)
    expect(sound('ship', 'sheep')).toBe('ih-iy')
    expect(sound('hungry', 'angry')).toBe('h')
    expect(sound('very', 'wary')).toBe('v-w')
    expect(sound('they', 'day')).toBe('dh-d')
    expect(sound('three', 'tree')).toBe('th-t')
    expect(sound('full', 'fool')).toBe('uh-uw')
    expect(sound('worked', 'work')).toBe('ed')
  })

  test('homophones count as right, missing and extra words cost points', () => {
    expect(scorePronunciation('I have two cats', 'I have to cats', phones).score).toBe(100)
    expect(scorePronunciation('I have two cats', 'I have cats', phones).words[2].status).toBe('missed')
    expect(scorePronunciation('Hello', 'Hello hello hello', phones).score).toBe(0)
    expect(scorePronunciation('Hello', '', phones).score).toBe(0)
  })
})

describe('intonation', () => {
  test('YIN finds the pitch of a pure tone', () => {
    const tone = sine(() => 200, 0.04)
    expect(yin(tone, 16_000)).toBeCloseTo(200, 0)
    expect(yin(new Float32Array(640), 16_000)).toBeNull()
  })

  test('a rising voice gives a rising curve, silence is cut off', () => {
    const rising = sine((t) => 120 + 200 * t, 1)
    const padded = new Float32Array(rising.length + 8000)
    padded.set(rising, 4000)
    const curve = normalizeContour(pitchContour(padded, 16_000)).filter((v): v is number => v !== null)
    expect(curve.length).toBeGreaterThan(40)
    expect(curve.at(-1)! - curve[0]).toBeGreaterThan(8) // 120 Hz to 320 Hz is about 17 semitones
    expect(normalizeContour([null, null])).toEqual([])
  })
})
