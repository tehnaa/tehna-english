// Subtitles of the series bonus (section 8.12): .srt and .vtt read into cues with times in seconds.

export type Cue = { start: number; end: number; text: string }

/** Byte order mark some editors put at the start of a file. */
const BOM = new RegExp(`^${String.fromCharCode(0xfeff)}`)

const time = (value: string) => {
  const [clock, ms = '0'] = value.trim().replace(',', '.').split('.')
  const parts = clock.split(':').map(Number)
  const seconds = parts.reduce((total, part) => total * 60 + part, 0)
  return seconds + Number(`0.${ms}`)
}

/** Cues in time order; formatting tags (<i>, {\an8}…) removed, lines of a cue joined by a space. */
export function parseSubtitles(text: string): Cue[] {
  const cues: Cue[] = []
  for (const block of text.replace(/\r/g, '').replace(BOM, '').split(/\n{2,}/)) {
    const lines = block.split('\n')
    const at = lines.findIndex((line) => line.includes('-->'))
    if (at < 0) continue
    const [from, to] = lines[at].split('-->')
    const words = lines
      .slice(at + 1)
      .join(' ')
      .replace(/<[^>]+>|\{[^}]+\}/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (words) cues.push({ start: time(from), end: time(to.trim().split(/\s+/)[0]), text: words })
  }
  return cues.sort((a, b) => a.start - b.start)
}

/** The French cue that overlaps an English one the most (for the "both" subtitles mode). */
export function matchingCue(cue: Cue, others: Cue[]): Cue | null {
  let best: { overlap: number; cue: Cue | null } = { overlap: 0, cue: null }
  for (const other of others) {
    const overlap = Math.min(cue.end, other.end) - Math.max(cue.start, other.start)
    if (overlap > best.overlap) best = { overlap, cue: other }
  }
  return best.cue
}

/** Index of the cue playing at `seconds`, or of the next one; -1 after the last. */
export function cueAt(cues: Cue[], seconds: number): number {
  return cues.findIndex((cue) => seconds < cue.end)
}
