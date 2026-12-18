// Intonation curves (section 8.8): the pitch of the learner's voice and of the model, every 20 ms.
// YIN (de Cheveigné and Kawahara, 2002), written here rather than adding a GPL dependency.

/** Pitch of one frame in Hz, or null when the frame is not voiced. */
export function yin(frame: Float32Array, rate: number, { minHz = 70, maxHz = 400, threshold = 0.15 } = {}): number | null {
  const tauMin = Math.floor(rate / maxHz)
  const tauMax = Math.min(Math.floor(rate / minHz), Math.floor(frame.length / 2))
  const width = frame.length - tauMax
  const cmnd = new Float32Array(tauMax + 1)
  cmnd[0] = 1
  let running = 0
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0
    for (let i = 0; i < width; i++) {
      const d = frame[i] - frame[i + tau]
      sum += d * d
    }
    running += sum
    cmnd[tau] = running ? (sum * tau) / running : 1
  }
  for (let tau = tauMin; tau < tauMax; tau++) {
    if (cmnd[tau] >= threshold) continue
    while (tau + 1 < tauMax && cmnd[tau + 1] < cmnd[tau]) tau++
    // Parabolic interpolation around the minimum for a finer period.
    const [a, b, c] = [cmnd[tau - 1], cmnd[tau], cmnd[tau + 1]]
    const shift = a + c - 2 * b ? (a - c) / (2 * (a + c - 2 * b)) : 0
    return rate / (tau + shift)
  }
  return null
}

/** One value every `hopS` seconds: Hz, or null for silence and unvoiced sounds. */
export function pitchContour(samples: Float32Array, rate: number, hopS = 0.02): (number | null)[] {
  const size = Math.round(rate * 0.04)
  const hop = Math.round(rate * hopS)
  const contour: (number | null)[] = []
  for (let start = 0; start + size <= samples.length; start += hop) {
    const frame = samples.subarray(start, start + size)
    let energy = 0
    for (const value of frame) energy += value * value
    contour.push(Math.sqrt(energy / size) < 0.01 ? null : yin(frame, rate))
  }
  return contour
}

/**
 * Semitones around the speaker's median, without the silence at both ends: a man's and a woman's
 * voice become comparable, and the two curves start and end together.
 */
export function normalizeContour(contour: (number | null)[]): (number | null)[] {
  const first = contour.findIndex((value) => value !== null)
  const last = contour.findLastIndex((value) => value !== null)
  if (first < 0) return []
  const voiced = contour.slice(first, last + 1)
  const sorted = voiced.filter((value): value is number => value !== null).sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  return voiced.map((value) => (value === null ? null : 12 * Math.log2(value / median)))
}
