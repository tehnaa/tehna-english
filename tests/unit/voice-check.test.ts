import { describe, expect, it } from 'vitest'
import { compareVoice, wordRecall } from '../../src/engines/audio/compare.ts'

const RATE = 24_000

/** A deterministic pseudo-random source, so the test never flickers. */
function noise(seed = 1) {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31
    return state / 2 ** 30 - 1
  }
}

/** Something shaped like speech: syllables of harmonics (gliding pitch) and a few "s" sounds. */
function speechLike(seconds = 2.5): Float32Array {
  const random = noise(7)
  const out = new Float32Array(Math.round(seconds * RATE))
  let phase = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    const f0 = 140 + 40 * Math.sin(2 * Math.PI * 0.7 * t)
    phase += (2 * Math.PI * f0) / RATE
    const syllable = Math.max(0, Math.sin(2 * Math.PI * 3.5 * t)) ** 2
    let voiced = 0
    for (let k = 1; k <= 30; k++) {
      const hz = k * f0
      const formants = Math.exp(-(((hz - 700) / 300) ** 2)) + 0.7 * Math.exp(-(((hz - 1200) / 400) ** 2)) + 0.3 * Math.exp(-(((hz - 2600) / 600) ** 2))
      voiced += ((0.2 + formants) / k) * Math.sin(k * phase)
    }
    const hiss = Math.sin(2 * Math.PI * 1.1 * t) > 0.9 ? random() * 0.05 : 0
    out[i] = 0.2 * syllable * voiced + hiss
  }
  return out
}

const map = (samples: Float32Array, f: (x: number, i: number) => number) => Float32Array.from(samples, f)

describe('the graphics test of the voice', () => {
  const reference = speechLike()

  it('accepts the same voice rendered with tiny differences, louder or softer', () => {
    const random = noise(3)
    const twin = map(reference, (x) => x * 0.6 + random() * 1e-4)
    expect(compareVoice(reference, twin, RATE)).toMatchObject({ ok: true })
    const longer = new Float32Array(Math.round(reference.length * 1.01))
    longer.set(reference)
    expect(compareVoice(reference, longer, RATE).ok).toBe(true)
  })

  it('refuses noise that keeps the rhythm of the sentence', () => {
    const random = noise(5)
    const envelopeOnly = map(reference, (x) => Math.abs(x) * random() * 3)
    expect(compareVoice(reference, envelopeOnly, RATE).ok).toBe(false)
  })

  it('refuses a muffled voice', () => {
    const muffled = map(reference, (_, i) => {
      let sum = 0
      for (let k = 0; k < 24; k++) sum += reference[Math.max(0, i - k)]
      return sum / 24
    })
    expect(compareVoice(reference, muffled, RATE).ok).toBe(false)
  })

  it('refuses a voice with a hiss on top', () => {
    const random = noise(9)
    let last = 0
    const hissy = map(reference, (x) => {
      const white = random()
      const high = white - last
      last = white
      return x + high * 0.03
    })
    expect(compareVoice(reference, hissy, RATE).ok).toBe(false)
  })

  it('refuses silence, broken values and a voice of the wrong length', () => {
    expect(compareVoice(reference, new Float32Array(reference.length), RATE).reason).toBe('silence')
    expect(compareVoice(null, new Float32Array(reference.length), RATE).ok).toBe(false)
    expect(compareVoice(reference, map(reference, (x, i) => (i === 100 ? Number.NaN : x)), RATE).reason).toBe('valeurs invalides')
    expect(compareVoice(reference, reference.subarray(0, reference.length * 0.6), RATE).ok).toBe(false)
    expect(compareVoice(null, reference, RATE).ok).toBe(true)
  })
})

describe('the graphics test of the listening', () => {
  it('counts the words heard, whatever the punctuation and case', () => {
    expect(wordRecall('I would like a cup of coffee, please.', ' I would like a cup of coffee please.')).toBe(1)
    expect(wordRecall('Hello, how are you today?', 'Hello how are you?')).toBe(0.8)
    expect(wordRecall('The train leaves at seven in the morning.', '!!!!!!!!!!')).toBe(0)
    expect(wordRecall('Hello', '')).toBe(0)
  })
})
