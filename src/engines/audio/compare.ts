// Pure checks for the graphics test (src/engines/gpuCheck.ts). Some graphics cards garble Kokoro on
// WebGPU (onnxruntime issue 29807: Intel Iris Xe and UHD, AMD RDNA3): the voice keeps the rhythm of
// the sentence but turns into noise or a muffled sound. The same model on the processor (WASM) is
// clean everywhere, so the card's render is compared with the processor's render of the same text.

export type Verdict = { ok: boolean; reason: string }

const FFT_SIZE = 1024
// Band edges in Hz: the bug either adds high-frequency noise or drops the middle band (700-2000 Hz).
const BANDS = [80, 300, 700, 1200, 2000, 3000, 4500, 6500, 9000, 12000]
/** Largest gap allowed on a band, in dB. Measured on real Kokoro renders: the same model in q8 and
 * fp32 differs by 1 dB at most, a muffled or noisy render by 5 to 25 dB. */
export const MAX_BAND_GAP_DB = 2
const MIN_ENVELOPE_MATCH = 0.7

const rms = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / Math.max(1, samples.length))

/** In-place radix-2 FFT of a power-of-two length. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (-2 * Math.PI) / size
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const cos = Math.cos(step * k)
        const sin = Math.sin(step * k)
        const a = start + k
        const b = a + size / 2
        const tre = re[b] * cos - im[b] * sin
        const tim = re[b] * sin + im[b] * cos
        re[b] = re[a] - tre
        im[b] = im[a] - tim
        re[a] += tre
        im[a] += tim
      }
    }
  }
}

/** Share of the energy in each band, in dB (the overall loudness does not count). */
export function bandShares(samples: Float32Array, rate: number): number[] {
  const power = new Float64Array(FFT_SIZE / 2)
  const window = Float64Array.from({ length: FFT_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE))
  for (let start = 0; start + FFT_SIZE <= samples.length; start += FFT_SIZE / 2) {
    const re = Float64Array.from({ length: FFT_SIZE }, (_, i) => samples[start + i] * window[i])
    const im = new Float64Array(FFT_SIZE)
    fft(re, im)
    for (let k = 0; k < power.length; k++) power[k] += re[k] * re[k] + im[k] * im[k]
  }
  const bands = BANDS.slice(0, -1).map((low, i) => {
    let sum = 0
    for (let k = 0; k < power.length; k++) {
      const hz = (k * rate) / FFT_SIZE
      if (hz >= low && hz < BANDS[i + 1]) sum += power[k]
    }
    return sum
  })
  const total = bands.reduce((a, b) => a + b, 0) || 1
  return bands.map((band) => 10 * Math.log10(band / total + 1e-12))
}

/** Loudness every 20 ms, in dB. */
function envelope(samples: Float32Array, rate: number): number[] {
  const frame = Math.round(rate / 50)
  const out: number[] = []
  for (let start = 0; start + frame <= samples.length; start += frame) out.push(20 * Math.log10(rms(samples.subarray(start, start + frame)) + 1e-5))
  return out
}

/** Pearson correlation of two curves, the second stretched to the length of the first. */
function correlation(a: number[], b: number[]): number {
  if (a.length < 2 || b.length < 2) return 0
  const stretched = a.map((_, i) => b[Math.min(b.length - 1, Math.round((i * (b.length - 1)) / (a.length - 1)))])
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
  const ma = mean(a)
  const mb = mean(stretched)
  let num = 0
  let da = 0
  let db = 0
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (stretched[i] - mb)
    da += (a[i] - ma) ** 2
    db += (stretched[i] - mb) ** 2
  }
  return da && db ? num / Math.sqrt(da * db) : 0
}

/**
 * Is `candidate` (the card's render) the same voice as `reference` (the processor's render of the
 * same sentence)? Without a reference, only silence and broken values are caught.
 */
export function compareVoice(reference: Float32Array | null, candidate: Float32Array, rate: number): Verdict {
  if (!candidate.length || candidate.some((x) => !Number.isFinite(x))) return { ok: false, reason: 'valeurs invalides' }
  const level = rms(candidate)
  if (level < 1e-3 || (reference && level < rms(reference) * 0.1)) return { ok: false, reason: 'silence' }
  if (!reference) return { ok: true, reason: 'son présent (pas de référence)' }
  const ratio = candidate.length / reference.length
  if (ratio < 0.8 || ratio > 1.25) return { ok: false, reason: `durée ×${ratio.toFixed(2)}` }
  const ref = bandShares(reference, rate)
  const got = bandShares(candidate, rate)
  const loudest = Math.max(...ref)
  // Bands almost empty in the reference say nothing: a few stray bits would move them a lot.
  const gap = Math.max(...ref.map((value, i) => (value > loudest - 35 ? Math.abs(got[i] - value) : 0)))
  const match = correlation(envelope(reference, rate), envelope(candidate, rate))
  const reason = `écart ${gap.toFixed(1)} dB, rythme ${match.toFixed(2)}`
  return { ok: gap <= MAX_BAND_GAP_DB && match >= MIN_ENVELOPE_MATCH, reason }
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z' ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

/** Share of the expected words that the recognition heard (order and punctuation do not count). */
export function wordRecall(expected: string, heard: string): number {
  const want = words(expected)
  const got = new Set(words(heard))
  return want.length ? want.filter((word) => got.has(word)).length / want.length : 0
}
