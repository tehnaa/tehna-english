import { afterEach, describe, expect, it } from 'vitest'
import { fill, personalize, setLearner, tagProblems } from '../../src/content/learner.ts'
import { tutorSystem } from '../../src/features/tutor/tutor.ts'

const alex = { name: 'Alex', gender: 'f' } as const
const sam = { name: 'Sam', gender: 'm' } as const

describe('tags in the content', () => {
  it('fill in the first name and the words that agree with the gender', () => {
    expect(fill('Tu es {prêt|prête}, {name} ?', alex)).toBe('Tu es prête, Alex ?')
    expect(fill('Tu es {prêt|prête}, {name} ?', sam)).toBe('Tu es prêt, Sam ?')
    expect(fill('{He|She} is from France.', alex)).toBe('She is from France.')
    expect(fill('{|e}', alex)).toBe('e')
  })

  it('never read a first name as a tag', () => {
    expect(fill('Hi {name}!', { name: '{a|b}', gender: 'f' })).toBe('Hi {a|b}!')
  })

  it('reach every string of a file, the learner voice included', () => {
    const file = { speakers: [{ name: '{name}', voice: '{am_puck|af_nicole}' }], level: 'A0', n: 3 }
    expect(personalize(file, alex)).toEqual({
      speakers: [{ name: 'Alex', voice: 'af_nicole' }],
      level: 'A0',
      n: 3,
    })
  })

  it('are refused when badly written or after an elision', () => {
    expect(tagProblems('Tu es {prêt|prête}, {name} ?')).toEqual([])
    expect(tagProblems('Tu es {prêt}')).toHaveLength(1)
    expect(tagProblems('Tu es prêt|prête')).toHaveLength(1)
    expect(tagProblems("Le livre d'{name}")).toHaveLength(1)
  })
})

describe('the tutor', () => {
  afterEach(() => setLearner({ name: '', gender: 'm' }))

  it('calls the learner by name, with the right pronouns, in American English', () => {
    setLearner(alex)
    const prompt = tutorSystem({
      personaId: 'jess',
      name: 'Jess',
      level: 'A1',
      roleplay: {
        scenario_en: 'Ordering a coffee',
        tutor_goal_en: 'Take the order',
        success_criteria: ['Order a drink'],
      } as never,
    })
    expect(prompt).toContain('conversation with Alex')
    expect(prompt).toContain('Her level is A1')
    expect(prompt).toContain('American English')
  })
})
