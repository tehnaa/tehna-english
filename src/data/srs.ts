import type { Chapter, VocabEntry } from '../content/schema.ts'
import { createCard, gradeFor, retrievability, reviewCard, type CardType } from '../engines/srs.ts'
import { db, type TehnaDb, type Card, type Note } from './db.ts'

export type NewNote = Omit<Note, 'id' | 'createdAt'>

/** Adds the notes not seen yet (same type and English) with their first card: listen → meaning. */
export async function addNotes(notes: NewNote[], now = new Date(), database: TehnaDb = db): Promise<number> {
  let added = 0
  await database.transaction('rw', database.notes, database.cards, async () => {
    for (const note of notes) {
      const existing = await database.notes.where('[type+en]').equals([note.type, note.en]).first()
      if (existing) continue
      const id = (await database.notes.add({ ...note, createdAt: now.getTime() })) as number
      await database.cards.add(createCard(id, 1, now))
      added++
    }
  })
  return added
}

export const countDue = (now = new Date(), database: TehnaDb = db) =>
  database.cards.where('due').belowOrEqual(now.getTime()).count()

/** The cards to review now, the most likely forgotten first. The rest waits for the next days. */
export async function dueCards(now = new Date(), limit = 20, database: TehnaDb = db): Promise<{ card: Card; note: Note }[]> {
  const due = await database.cards.where('due').belowOrEqual(now.getTime()).toArray()
  due.sort((a, b) => retrievability(a, now) - retrievability(b, now) || a.due - b.due)
  const picked = due.slice(0, limit)
  const notes = await database.notes.bulkGet(picked.map((card) => card.noteId))
  return picked.flatMap((card, i) => (notes[i] ? [{ card, note: notes[i] }] : []))
}

/** Saves one answer. Two successes on a card unlock the next kind of card for the same note. */
export async function recordAnswer(
  card: Card,
  correct: boolean,
  durationMs: number,
  spoken: boolean,
  now = new Date(),
  database: TehnaDb = db,
): Promise<Card> {
  const { card: updated, log } = reviewCard(card, gradeFor(correct, durationMs, spoken), now, durationMs)
  await database.transaction('rw', database.cards, database.reviewLogs, async () => {
    await database.cards.put(updated)
    await database.reviewLogs.add(log)
    if (updated.successes >= 2 && updated.cardType < 4) {
      const next = (updated.cardType + 1) as CardType
      const exists = await database.cards.where('[noteId+cardType]').equals([updated.noteId, next]).count()
      if (!exists) await database.cards.add(createCard(updated.noteId, next, now))
    }
  })
  return updated
}

/**
 * What a passed step adds to the reviews (section 8.4): the chunks of steps 2 and 3, the model
 * sentences of step 11, the chapter's words at step 14. Step 16 adds the tutor's words (phase 6).
 */
export function notesForStep(chapter: Chapter, slot: number, vocab: Map<string, VocabEntry>): NewNote[] {
  const source = `chapter:${String(chapter.number).padStart(2, '0')}`
  const tags = [`step:${slot}`]
  if (slot === 2 || slot === 3) {
    const chunks = slot === 2 ? chapter.chunks.slice(0, 5) : chapter.chunks.slice(5)
    return chunks.map((chunk) => ({ type: 'chunk', en: chunk.en, fr: chunk.fr, source, tags }))
  }
  if (slot === 11) {
    return [...chapter.pattern.examples, ...chapter.dialogue.lines].map((line) => ({
      type: 'sentence',
      en: line.en,
      fr: line.fr,
      source,
      tags,
    }))
  }
  if (slot === 14) {
    return chapter.vocab.flatMap((lemma) => {
      const entry = vocab.get(lemma)
      if (!entry) return []
      return [{ type: 'word', en: entry.lemma, fr: entry.fr, source, tags: [...tags, entry.pos], example_en: entry.example_en, example_fr: entry.example_fr }]
    })
  }
  return []
}
