// The person learning: first name and gender, asked on the first launch. The content holds tags
// that are filled in when a file loads: {name} for the first name, {masculine|feminine} for the
// words that agree with the gender ("Tu es {prêt|prête}", "{He|She} is from France").

export type Gender = 'm' | 'f'
export type Learner = { name: string; gender: Gender }

let current: Learner = { name: '', gender: 'm' }
const listeners = new Set<() => void>()

export const learner = (): Learner => current

/** Called by the store whenever the profile loads or changes. */
export function setLearner(next: Learner): void {
  if (next.name === current.name && next.gender === current.gender) return
  current = next
  for (const listener of listeners) listener()
}

export function onLearnerChange(listener: () => void): void {
  listeners.add(listener)
}

const NAME_TAG = /\{name\}/g
const GENDER_TAG = /\{([^{}|]*)\|([^{}|]*)\}/g

/** One string with its tags filled in (gender first, so a name is never read as a tag). */
export function fill(text: string, who: Learner = current): string {
  return text
    .replace(GENDER_TAG, (_tag, masculine: string, feminine: string) => (who.gender === 'f' ? feminine : masculine))
    .replace(NAME_TAG, () => who.name)
}

/** A whole content file (objects, arrays, strings) with every string filled in. */
export function personalize<T>(value: T, who: Learner = current): T {
  if (typeof value === 'string') return fill(value, who) as T
  if (Array.isArray(value)) return value.map((item) => personalize(item, who)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, personalize(item, who)])) as T
  }
  return value
}

/** What is wrong with the tags of a string: braces or pipes left once the valid tags are removed. */
export function tagProblems(text: string): string[] {
  const problems: string[] = []
  if (/\b(?:d|l|qu|j|n|s|jusqu|lorsqu|puisqu)['’]\{name\}/i.test(text)) problems.push('élision devant {name} (le prénom peut commencer par une consonne)')
  if (/[{}|]/.test(text.replace(NAME_TAG, '').replace(GENDER_TAG, ''))) problems.push('balise mal écrite (attendu : {name} ou {masculin|féminin})')
  return problems
}
