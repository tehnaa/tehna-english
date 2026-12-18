import { describe, expect, it } from 'vitest'
import { chapterOf, levelOfStep, slotOf, stepKindOf, stepTitle } from '../../src/features/path/levels.ts'
import { daysUntil, dayKey, formatPercent, percentValue } from '../../src/lib/format.ts'

describe('levels', () => {
  it('maps steps to chapters, slots and levels like the table of section 4', () => {
    expect([chapterOf(1), chapterOf(20), chapterOf(21), chapterOf(1000)]).toEqual([1, 1, 2, 50])
    expect([slotOf(1), slotOf(20), slotOf(21), slotOf(1000)]).toEqual([1, 20, 1, 20])
    expect(stepKindOf(13).kind).toBe('voice_note')
    expect(levelOfStep(120).id).toBe('A0')
    expect(levelOfStep(121).id).toBe('A1')
    expect(levelOfStep(360).id).toBe('A1')
    expect(levelOfStep(361).id).toBe('A2')
    expect(levelOfStep(620).id).toBe('A2')
    expect(levelOfStep(621).id).toBe('B1')
    expect(levelOfStep(861).id).toBe('B2')
  })

  it('names the bosses, the level exams and the final exam', () => {
    expect(stepTitle(1)).toBe('Découverte')
    expect(stepTitle(20)).toBe('Boss du chapitre')
    expect(stepTitle(120)).toBe('Grand bilan A0')
    expect(stepTitle(860)).toBe('Grand bilan B1')
    expect(stepTitle(1000)).toBe('Examen final')
  })
})

describe('format', () => {
  it('shows the percentage with one decimal, 0.1 % per step', () => {
    expect(percentValue(0)).toBe('0,0')
    expect(percentValue(124)).toBe('12,4')
    expect(percentValue(999)).toBe('99,9')
    expect(formatPercent(1000)).toBe('100,0 %')
  })

  it('counts days in local time', () => {
    const now = new Date(2026, 9, 28, 23, 30)
    expect(dayKey(now)).toBe('2026-10-28')
    expect(daysUntil('2026-10-29', now)).toBe(1)
    expect(daysUntil('2027-01-10', now)).toBe(74)
    expect(daysUntil('2026-10-27', now)).toBe(-1)
  })
})
