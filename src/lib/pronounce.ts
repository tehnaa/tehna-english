// Pronunciation score (section 8.8): the transcription is aligned word by word with the target
// sentence, then a word heard as another one gets a hint per sound from the CMU dictionary
// ("think" heard "sink": the problem is the th). Pure, covered by tests/unit/pronounce.test.ts.
import { alignWords, toWords } from './text.ts'

/** CMU phones of a word without stress marks, or null when the word is unknown. */
export type Phones = (word: string) => string[] | null

export type WordResult = { word: string; status: 'ok' | 'close' | 'missed'; heard?: string; sound?: string }
export type PronunciationResult = { score: number; words: WordResult[]; sounds: string[] }

export const phonesFrom =
  (dictionary: Record<string, string>): Phones =>
  (word) =>
    dictionary[word]?.replace(/\d/g, '').split(' ') ?? null

const pairIs = (a: string, b: string, x: string, y: string) => (a === x && b === y) || (a === y && b === x)

/** The sound of the bank (content/banks/sounds.json) that explains why `target` was heard as `heard`. */
export function soundOf(word: string, target: string[], heard: string[]): string | null {
  const ops = alignWords(target, heard)
  for (const [i, op] of ops.entries()) {
    const e = op.expected ?? ''
    const h = op.heard ?? ''
    const last = i === ops.length - 1
    if (op.kind === 'sub') {
      if (e === 'TH') return h === 'T' ? 'th-t' : 'th-s'
      if (e === 'DH') return 'dh-d'
      if (pairIs(e, h, 'IH', 'IY')) return 'ih-iy'
      if (pairIs(e, h, 'UH', 'UW')) return 'uh-uw'
      if (pairIs(e, h, 'AE', 'EH')) return 'ae-e'
      if (['AE', 'AH', 'AA'].includes(e) && ['AE', 'AH', 'AA'].includes(h)) return 'ae-uh'
      if (pairIs(e, h, 'V', 'W')) return 'v-w'
      if (pairIs(e, h, 'R', 'L')) return 'r-l'
      if (e === 'NG') return 'ng'
    }
    if (op.kind === 'del') {
      if (e === 'HH') return 'h'
      if (e === 'NG') return 'ng'
      if (last && ['D', 'T'].includes(e) && word.endsWith('ed')) return 'ed'
      if (last && ['S', 'Z'].includes(e) && word.endsWith('s')) return 's-endings'
      if (e === 'R') return 'r-l'
    }
    if (op.kind === 'ins') {
      if (h === 'G' && ops[i - 1]?.expected === 'NG') return 'ng'
      if (h === 'IH' && word.endsWith('ed')) return 'ed'
      if (h === 'HH') return 'h'
    }
  }
  return null
}

/** 0 to 1: how much two words sound alike (1 for homophones such as "two" and "to"). */
function closeness(target: string[], heard: string[]): number {
  const changes = alignWords(target, heard).filter((op) => op.kind !== 'ok').length
  return 1 - changes / Math.max(target.length, heard.length)
}

/**
 * Score from 0 to 100. A word heard right counts 1; heard as a word that sounds close (same
 * phones for at least half) counts 0.5 and is orange; missed or very different counts 0 and is red.
 * Each extra word heard costs half a word.
 */
export function scorePronunciation(target: string, heard: string, phones: Phones = () => null): PronunciationResult {
  const ops = alignWords(toWords(target), toWords(heard))
  const words: WordResult[] = []
  let credit = 0
  let extra = 0
  for (const op of ops) {
    if (op.kind === 'ins') {
      extra++
      continue
    }
    const word = op.expected ?? ''
    if (op.kind === 'ok') {
      credit += 1
      words.push({ word, status: 'ok' })
      continue
    }
    if (op.kind === 'del') {
      words.push({ word, status: 'missed' })
      continue
    }
    const a = phones(word)
    const b = phones(op.heard ?? '')
    const near = a && b ? closeness(a, b) : 0
    if (near === 1) {
      credit += 1
      words.push({ word, status: 'ok', heard: op.heard })
    } else if (near >= 0.5) {
      credit += 0.5
      words.push({ word, status: 'close', heard: op.heard, sound: soundOf(word, a!, b!) ?? undefined })
    } else {
      words.push({ word, status: 'missed', heard: op.heard, sound: a && b ? (soundOf(word, a, b) ?? undefined) : undefined })
    }
  }
  const total = Math.max(1, words.length)
  const score = Math.round(Math.max(0, (credit - extra / 2) / total) * 100)
  const sounds = [...new Set(words.flatMap((w) => (w.sound ? [w.sound] : [])))]
  return { score, words, sounds }
}

let dictionary: Promise<Phones> | null = null

/** The CMU dictionary (4.7 MB) is loaded the first time a pronunciation is scored. */
export const loadPhones = () => (dictionary ??= import('cmu-pronouncing-dictionary').then((module) => phonesFrom(module.dictionary)))
