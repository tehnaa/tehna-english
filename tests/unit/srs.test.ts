import 'fake-indexeddb/auto'
import { Rating } from 'ts-fsrs'
import { afterEach, describe, expect, it } from 'vitest'
import { openDb, type TehnaDb, type Card, type Note } from '../../src/data/db.ts'
import { addNotes, countDue, dueCards, recordAnswer } from '../../src/data/srs.ts'
import { createCard, gradeFor, isKnown, needsRemediation, retrievability, reviewCard } from '../../src/engines/srs.ts'
import { exerciseForCard, gapOf } from '../../src/features/review/cards.ts'

const DAY = 86_400_000
const t0 = new Date('2026-11-01T18:00:00Z')

describe('grading and scheduling', () => {
  it('grades answers automatically from correctness and speed', () => {
    expect(gradeFor(false, 1000, false)).toBe(Rating.Again)
    expect(gradeFor(true, 2000, false)).toBe(Rating.Easy)
    expect(gradeFor(true, 5000, false)).toBe(Rating.Good)
    expect(gradeFor(true, 9000, false)).toBe(Rating.Hard)
    expect(gradeFor(true, 9000, true)).toBe(Rating.Good)
  })

  it('a 30-day simulation gives growing intervals, and a lapse brings the card back soon', () => {
    let card: Card = { ...createCard(1, 1, t0), id: 1 }
    let now = t0
    const intervals: number[] = []
    // The learner answers right ("Good") each time the card is due, for 30 days.
    while (now.getTime() - t0.getTime() < 30 * DAY) {
      card = reviewCard(card, Rating.Good, now, 4000).card
      intervals.push((card.due - now.getTime()) / DAY)
      now = new Date(Math.max(card.due, now.getTime() + 60_000))
    }
    const days = intervals.filter((interval) => interval >= 1)
    expect(days.length).toBeGreaterThanOrEqual(3)
    for (let i = 1; i < days.length; i++) expect(days[i]).toBeGreaterThan(days[i - 1])
    expect(intervals.length).toBeLessThanOrEqual(10)
    expect(days.at(-1)).toBeLessThanOrEqual(365)
    // Then he forgets it: the card comes back the same day.
    const lapsed = reviewCard(card, Rating.Again, now, 4000).card
    expect(lapsed.due - now.getTime()).toBeLessThan(DAY)
    expect(lapsed.lapses).toBe(1)
  })

  it('knows a word after two successes with a high recall probability', () => {
    let card: Card = { ...createCard(1, 1, t0), id: 1 }
    expect(retrievability(card, t0)).toBe(0)
    card = reviewCard(card, Rating.Good, t0, 3000).card
    expect(isKnown(card, t0)).toBe(false)
    card = reviewCard(card, Rating.Good, new Date(card.due), 3000).card
    expect(isKnown(card, new Date(card.last_review!))).toBe(true)
  })

  it('asks for a catch-up below 60 % right', () => {
    expect(needsRemediation([true, false, false, true, false])).toBe(true)
    expect(needsRemediation([true, true, false])).toBe(false)
    expect(needsRemediation([])).toBe(false)
  })
})

describe('notes and cards in the database', () => {
  const opened: TehnaDb[] = []
  const fresh = () => {
    const database = openDb(`srs-${Math.random()}`)
    opened.push(database)
    return database
  }
  afterEach(async () => {
    for (const database of opened.splice(0)) await database.delete()
  })

  const chunk = (en: string, fr: string) => ({ type: 'chunk' as const, en, fr, source: 'chapter:01', tags: [] })

  it('adds each note once with its first card, due now', async () => {
    const database = fresh()
    expect(await addNotes([chunk('Nice to meet you.', 'Enchanté.'), chunk('Hi!', 'Salut !')], t0, database)).toBe(2)
    expect(await addNotes([chunk('Hi!', 'Salut !')], t0, database)).toBe(0)
    expect(await database.cards.count()).toBe(2)
    expect(await countDue(t0, database)).toBe(2)
  })

  it('unlocks the next kind of card after two successes, and limits the daily review', async () => {
    const database = fresh()
    await addNotes(Array.from({ length: 25 }, (_, i) => chunk(`Sentence ${i}.`, `Phrase ${i}.`)), t0, database)
    const due = await dueCards(t0, 20, database)
    expect(due).toHaveLength(20)
    let card = due[0].card
    card = await recordAnswer(card, true, 3000, false, t0, database)
    expect(await database.cards.where('noteId').equals(card.noteId).count()).toBe(1)
    card = await recordAnswer(card, true, 3000, false, new Date(card.due), database)
    const kinds = (await database.cards.where('noteId').equals(card.noteId).toArray()).map((c) => c.cardType).sort()
    expect(kinds).toEqual([1, 2])
    expect(await database.reviewLogs.count()).toBe(2)
  })

  it('turns each kind of card into an exercise', () => {
    const note: Note = { id: 1, type: 'word', en: 'coffee', fr: 'café', source: 'chapter:06', tags: [], example_en: 'Can I get a coffee?', example_fr: 'Je peux avoir un café ?', createdAt: 0 }
    const others: Note[] = ['thé', 'eau', 'lait', 'jus'].map((fr, i) => ({ ...note, id: i + 2, en: fr, fr }))
    const card = (cardType: 1 | 2 | 3 | 4): Card => ({ ...createCard(1, cardType, t0), id: cardType })
    const listen = exerciseForCard(card(1), note, others, () => 0.3)
    expect(listen.type).toBe('mcq_audio_meaning')
    if (listen.type === 'mcq_audio_meaning') expect(listen.choices_fr[listen.answer]).toBe('café')
    expect(exerciseForCard(card(2), note, others)).toMatchObject({ type: 'say_it', accepted_en: ['coffee'] })
    expect(gapOf(note)).toEqual({ text: 'Can I get a ___?', gap: 'coffee' })
    expect(exerciseForCard(card(4), note, others)).toMatchObject({ type: 'repeat_sentence', text_en: 'Can I get a coffee?' })
  })
})
