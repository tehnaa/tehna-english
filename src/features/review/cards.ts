import type { Exercise } from '../../content/schema.ts'
import type { Card, Note } from '../../data/db.ts'
import { toWords } from '../../lib/text.ts'

/** A stable number in [0, n) from a text: same exercise, same voice, at every render. */
export function hashIndex(text: string, n: number): number {
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  return hash % n
}

/** Fisher-Yates with an injectable random source (tests pass a fixed one). */
export function shuffle<T>(items: T[], random = Math.random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const sentenceOf = (note: Note) => (note.type === 'word' && note.example_en ? note.example_en : note.en)
const translationOf = (note: Note) => (note.type === 'word' && note.example_fr ? note.example_fr : note.fr)

/** The word hidden in a gap: the note's word itself, or the longest word of the sentence. */
export function gapOf(note: Note): { text: string; gap: string } {
  const sentence = sentenceOf(note)
  const raw = sentence.split(/\s+/)
  const clean = (word: string) => word.replace(/[^A-Za-z']/g, '')
  let index = note.type === 'word' ? raw.findIndex((word) => clean(word).toLowerCase().startsWith(note.en.toLowerCase())) : -1
  if (index < 0) {
    index = raw.reduce((best, word, i) => (clean(word).length > clean(raw[best]).length ? i : best), 0)
  }
  const gap = clean(raw[index])
  return { text: raw.map((word, i) => (i === index ? word.replace(gap, '___') : word)).join(' '), gap }
}

/** Turns a review card into the exercise the player knows how to run (section 8.10). */
export function exerciseForCard(card: Card, note: Note, others: Note[], random = Math.random): Exercise {
  if (card.cardType === 1) {
    const distractors = shuffle(
      others.filter((other) => other.id !== note.id && other.fr !== note.fr),
      random,
    )
      .sort((a, b) => Number(b.type === note.type) - Number(a.type === note.type))
      .slice(0, 3)
      .map((other) => other.fr)
    const choices = shuffle([note.fr, ...new Set(distractors)], random)
    return { type: 'mcq_audio_meaning', audio_en: note.en, choices_fr: choices, answer: choices.indexOf(note.fr) }
  }
  if (card.cardType === 2) return { type: 'say_it', prompt_fr: note.fr, accepted_en: [note.en] }
  if (card.cardType === 3) {
    const { text, gap } = gapOf(note)
    return { type: 'say_it', prompt_fr: `Complète à voix haute : « ${text} » (${translationOf(note)})`, accepted_en: [gap] }
  }
  return { type: 'repeat_sentence', text_en: sentenceOf(note), text_fr: translationOf(note) }
}

/** Speaking cards are graded with a slower clock (section 8.10). */
export const isSpoken = (card: Card) => card.cardType !== 1

/** The English sentence an exercise plays, prepared ahead by the lessons and the reviews. */
export function exerciseAudio(exercise: Exercise): string | null {
  if ('audio_en' in exercise) return exercise.audio_en ?? null
  return exercise.type === 'repeat_sentence' ? exercise.text_en : exercise.type === 'minimal_pair' ? exercise.heard : null
}

/** Number of words, to give long sentences more time before "slow". */
export const wordCount = (note: Note) => toWords(sentenceOf(note)).length
