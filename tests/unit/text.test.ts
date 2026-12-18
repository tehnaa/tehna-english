import { afterEach, describe, expect, it } from 'vitest'
import { setLearner } from '../../src/content/learner.ts'
import { alignWords, bestMatch, normalize, numberToWords, similarity, toWords } from '../../src/lib/text.ts'

describe('normalize', () => {
  it('expands contractions and drops punctuation and case', () => {
    expect(normalize("I'm from France!")).toBe('i am from france')
    expect(normalize('I am from France.')).toBe('i am from france')
    expect(normalize("Can't you see? It's OK")).toBe('can not you see it is okay')
    expect(normalize('I’m gonna go')).toBe('i am going to go')
  })

  it('reads numbers, prices, times and phone numbers the way they are said', () => {
    expect(numberToWords(0)).toBe('zero')
    expect(numberToWords(45)).toBe('forty five')
    expect(numberToWords(2026)).toBe('two thousand twenty six')
    expect(normalize("It's $4.50.")).toBe(normalize("It's four fifty."))
    expect(normalize('It is 8:30')).toBe('it is eight thirty')
    expect(normalize('At 8:05')).toBe('at eight oh five')
    expect(normalize('5 dollars')).toBe('five')
    expect(normalize('My number is 212-555-0147')).toBe('my number is two one two five five five zero one four seven')
  })

  it('accepts the British spelling', () => {
    expect(normalize('My favourite colour')).toBe('my favorite color')
  })
})

describe("the learner's first name", () => {
  afterEach(() => setLearner({ name: '', gender: 'm' }))

  it('counts as said right whatever Whisper wrote in its place', () => {
    setLearner({ name: 'Siobhan', gender: 'f' })
    expect(similarity('Hello, my name is Siobhan.', 'Hello, my name is Shivon.')).toBe(1)
    expect(similarity('Hi, I am Siobhan.', 'Hi, I am')).toBeLessThan(1)
  })

  it('is an ordinary word for anyone else', () => {
    setLearner({ name: 'Siobhan', gender: 'f' })
    expect(similarity('Hello, my name is Paul.', 'Hello, my name is Shivon.')).toBeLessThan(1)
  })
})

describe('compare', () => {
  it('aligns words and finds what was missed or replaced', () => {
    const ops = alignWords(toWords('I want to go home'), toWords('I want go home now'))
    expect(ops.map((op) => op.kind)).toEqual(['ok', 'ok', 'del', 'ok', 'ok', 'ins'])
    expect(alignWords(['think'], ['sink'])).toEqual([{ kind: 'sub', expected: 'think', heard: 'sink' }])
  })

  it('scores similarity from 0 to 1 against the longer sentence', () => {
    expect(similarity('Nice to meet you.', 'nice to meet you')).toBe(1)
    expect(similarity("I'm from France", 'I am from France')).toBe(1)
    expect(similarity('Nice to meet you', 'nice meet you')).toBe(0.75)
    expect(similarity('Nice to meet you', '')).toBe(0)
    expect(similarity('', '')).toBe(1)
  })

  it('picks the closest accepted answer', () => {
    const match = bestMatch('No worries', ["You're welcome.", 'No worries.', 'No problem.'])
    expect(match).toEqual({ score: 1, target: 'No worries.' })
    expect(bestMatch('banana', ['Yes, please.']).score).toBe(0)
  })
})
