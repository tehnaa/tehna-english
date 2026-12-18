// Comparing what the learner said or typed with what was expected. Whisper writes "I'm" or "I am",
// "$4.50" or "four fifty", "colour" or "color" as it likes: both sides are brought to one plain
// form first, then compared word by word.

import { learner } from '../content/learner.ts'

const CONTRACTIONS: Record<string, string> = {
  "i'm": 'i am',
  "you're": 'you are',
  "we're": 'we are',
  "they're": 'they are',
  "he's": 'he is',
  "she's": 'she is',
  "it's": 'it is',
  "that's": 'that is',
  "what's": 'what is',
  "where's": 'where is',
  "who's": 'who is',
  "how's": 'how is',
  "there's": 'there is',
  "here's": 'here is',
  "let's": 'let us',
  "i've": 'i have',
  "you've": 'you have',
  "we've": 'we have',
  "they've": 'they have',
  "i'll": 'i will',
  "you'll": 'you will',
  "he'll": 'he will',
  "she'll": 'she will',
  "we'll": 'we will',
  "they'll": 'they will',
  "it'll": 'it will',
  "i'd": 'i would',
  "you'd": 'you would',
  "we'd": 'we would',
  "they'd": 'they would',
  "can't": 'can not',
  cannot: 'can not',
  "won't": 'will not',
  "don't": 'do not',
  "doesn't": 'does not',
  "didn't": 'did not',
  "isn't": 'is not',
  "aren't": 'are not',
  "wasn't": 'was not',
  "weren't": 'were not',
  "haven't": 'have not',
  "hasn't": 'has not',
  "hadn't": 'had not',
  "wouldn't": 'would not',
  "shouldn't": 'should not',
  "couldn't": 'could not',
  gonna: 'going to',
  wanna: 'want to',
  gotta: 'got to',
  ok: 'okay',
  'o.k': 'okay',
  yeah: 'yes',
  yep: 'yes',
}

/** British spellings → the American ones Whisper usually writes. */
const SPELLING: Record<string, string> = {
  colour: 'color',
  colours: 'colors',
  favourite: 'favorite',
  favourites: 'favorites',
  neighbour: 'neighbor',
  neighbours: 'neighbors',
  neighbourhood: 'neighborhood',
  centre: 'center',
  theatre: 'theater',
  travelled: 'traveled',
  travelling: 'traveling',
  cheque: 'check',
  metre: 'meter',
  metres: 'meters',
  kilometre: 'kilometer',
  kilometres: 'kilometers',
  realise: 'realize',
  organise: 'organize',
  apologise: 'apologize',
  labour: 'labor',
  humour: 'humor',
  flavour: 'flavor',
  harbour: 'harbor',
  cancelled: 'canceled',
  programme: 'program',
  grey: 'gray',
  mum: 'mom',
}

/** Words that carry no meaning in an answer ("um", currency names said after a price). */
const FILLERS = new Set(['um', 'uh', 'erm', 'hmm', 'dollars', 'dollar', 'bucks', "o'clock"])

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** 0 to 9 999 in words, the way they are said: 2026 → "two thousand twenty six". */
export function numberToWords(n: number): string {
  if (n < 20) return ONES[n]
  if (n < 100) return [TENS[Math.floor(n / 10)], n % 10 ? ONES[n % 10] : ''].filter(Boolean).join(' ')
  if (n < 1000) return [ONES[Math.floor(n / 100)], 'hundred', n % 100 ? numberToWords(n % 100) : ''].filter(Boolean).join(' ')
  return [numberToWords(Math.floor(n / 1000)), 'thousand', n % 1000 ? numberToWords(n % 1000) : ''].filter(Boolean).join(' ')
}

/** Minutes or cents said after the main number: 05 → "oh five", 30 → "thirty", 00 → nothing. */
const pair = (digits: string) => (digits === '00' ? '' : digits.startsWith('0') ? `oh ${ONES[Number(digits[1])]}` : numberToWords(Number(digits)))

function expandNumbers(text: string): string {
  return (
    text
      // Phone numbers and long digit strings are read digit by digit.
      .replace(/\b\d{3}[-. ]\d{3}[-. ]\d{4}\b|\b\d{5,}\b/g, (match) =>
        match.replace(/\D/g, '').split('').map((d) => ONES[Number(d)]).join(' '),
      )
      // Prices and times: $4.50 / 4.50 / 8:30 → "four fifty", "eight thirty".
      .replace(/\$?\b(\d{1,4})[.:](\d{2})\b/g, (_m, main: string, rest: string) => `${numberToWords(Number(main))} ${pair(rest)}`)
      .replace(/\$?\b(\d{1,4})\b/g, (_m, n: string) => numberToWords(Number(n)))
      .replace(/(\w)%/g, '$1 percent')
  )
}

/** Lowercase, numbers in words, no punctuation, contractions expanded, one spelling. */
export function normalize(text: string): string {
  const plain = expandNumbers(text.toLowerCase().replace(/[’‘`]/g, "'"))
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/(^|\s)'+|'+(?=\s|$)/g, ' ')
  const words: string[] = []
  for (const word of plain.split(/\s+/)) {
    if (!word || FILLERS.has(word)) continue
    words.push(...(CONTRACTIONS[word] ?? SPELLING[word] ?? word).split(' '))
  }
  return words.join(' ')
}

export const toWords = (text: string) => normalize(text).split(' ').filter(Boolean)

export type WordOp = { kind: 'ok' | 'sub' | 'del' | 'ins'; expected?: string; heard?: string }

/**
 * Word-level Levenshtein alignment: what was said right, replaced, forgotten or added. A word of the
 * learner's first name counts as right whatever was heard in its place: Whisper rarely spells a
 * name the way the learner does.
 */
export function alignWords(expected: string[], heard: string[]): WordOp[] {
  // ponytail: a first name that is also a common word ("Will", "Rose") is a joker everywhere.
  const names = new Set(toWords(learner().name))
  const same = (a: string, b: string) => a === b || names.has(a)
  const rows = expected.length + 1
  const cols = heard.length + 1
  const cost: number[][] = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const step = same(expected[i - 1], heard[j - 1]) ? 0 : 1
      cost[i][j] = Math.min(cost[i - 1][j - 1] + step, cost[i - 1][j] + 1, cost[i][j - 1] + 1)
    }
  }
  const ops: WordOp[] = []
  let i = expected.length
  let j = heard.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + (same(expected[i - 1], heard[j - 1]) ? 0 : 1)) {
      ops.push({ kind: same(expected[i - 1], heard[j - 1]) ? 'ok' : 'sub', expected: expected[i - 1], heard: heard[j - 1] })
      i--
      j--
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + 1) {
      ops.push({ kind: 'del', expected: expected[i - 1] })
      i--
    } else {
      ops.push({ kind: 'ins', heard: heard[j - 1] })
      j--
    }
  }
  return ops.reverse()
}

/** 0 to 1: the share of words in the right place, counted against the longer of the two. */
export function similarity(expected: string, heard: string): number {
  const a = toWords(expected)
  const b = toWords(heard)
  if (!a.length && !b.length) return 1
  const ok = alignWords(a, b).filter((op) => op.kind === 'ok').length
  return ok / Math.max(a.length, b.length)
}

/** The accepted answer closest to what the learner said. */
export function bestMatch(heard: string, accepted: string[]): { score: number; target: string } {
  let best = { score: 0, target: accepted[0] ?? '' }
  for (const target of accepted) {
    const score = similarity(target, heard)
    if (score > best.score) best = { score, target }
  }
  return best
}
