import { learner } from '../content/learner.ts'
import { PERSONAS } from '../engines/voices.ts'

// Drawn avatars of the characters (section 8.6). Only theme tokens, so they follow the dark theme;
// each character is told apart by hair, accessory and colours.
type Look = {
  bg: string
  shirt: string
  hair: string
  style: 'long' | 'short' | 'bob' | 'curly' | 'bald'
  extra?: 'glasses' | 'cap' | 'beard' | 'whistle'
}

const LOOKS: Record<string, Look> = {
  Jess: { bg: 'var(--miss)', shirt: 'var(--primary)', hair: 'var(--almost-ink)', style: 'long' },
  Marc: { bg: 'var(--ok)', shirt: 'var(--almost-ink)', hair: 'var(--ink)', style: 'short', extra: 'beard' },
  'Officer Davis': { bg: 'var(--lock)', shirt: 'var(--ink)', hair: 'var(--ink)', style: 'short', extra: 'cap' },
  Priya: { bg: 'var(--almost)', shirt: 'var(--ok-ink)', hair: 'var(--ink)', style: 'long' },
  'Mr. Thompson': { bg: 'var(--surface-2)', shirt: 'var(--lock-ink)', hair: 'var(--lock-ink)', style: 'bald', extra: 'glasses' },
  Sarah: { bg: 'var(--primary-soft)', shirt: 'var(--primary)', hair: 'var(--almost-ink)', style: 'bob' },
  Oliver: { bg: 'var(--ok)', shirt: 'var(--miss-ink)', hair: 'var(--almost-ink)', style: 'curly' },
  'Coach Mike': { bg: 'var(--almost)', shirt: 'var(--ok-ink)', hair: 'var(--ink)', style: 'bald', extra: 'whistle' },
}

const HAIR_BEHIND: Partial<Record<Look['style'], string>> = {
  long: 'M17 30 C17 14 47 14 47 30 L49 50 L15 50 Z',
  bob: 'M17 30 C17 14 47 14 47 30 L47 40 L17 40 Z',
}
const HAIR_TOP: Record<Look['style'], string> = {
  long: 'M18 28 C19 15 45 15 46 28 C40 22 26 21 18 28 Z',
  bob: 'M18 28 C19 15 45 15 46 28 C40 23 26 22 18 28 Z',
  short: 'M18 27 C19 14 45 14 46 27 C42 21 24 20 18 27 Z',
  curly: 'M17 27 C15 17 22 12 27 15 C29 10 37 10 39 15 C44 12 50 18 47 27 C42 21 24 20 17 27 Z',
  bald: 'M18 30 C17 25 19 22 21 22 L21 30 Z M46 30 C47 25 45 22 43 22 L43 30 Z',
}

/** The character's face, by display name; the learner's hair follows the gender (neutral look otherwise). */
export function Avatar({ name, size = 56 }: { name: string; size?: number }) {
  const known = Object.values(PERSONAS).some((persona) => persona.name === name)
  const self = !known && name === learner().name
  const look = (known && LOOKS[name]) || {
    bg: 'var(--primary-soft)',
    shirt: 'var(--primary)',
    hair: 'var(--ink)',
    style: self && learner().gender === 'f' ? ('long' as const) : ('short' as const),
  }
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} role="img" aria-label={name} className="shrink-0">
      <circle cx="32" cy="32" r="32" fill={look.bg} />
      {HAIR_BEHIND[look.style] ? <path d={HAIR_BEHIND[look.style]} fill={look.hair} /> : null}
      <path d="M12 64 C14 50 22 46 32 46 C42 46 50 50 52 64 Z" fill={look.shirt} />
      <circle cx="32" cy="30" r="14" fill="var(--surface)" stroke="var(--ink)" strokeWidth="1.5" />
      <path d={HAIR_TOP[look.style]} fill={look.hair} />
      {look.extra === 'beard' ? <path d="M19 33 C21 44 43 44 45 33 C43 41 37 43 32 43 C27 43 21 41 19 33 Z" fill={look.hair} /> : null}
      <circle cx="26.5" cy="30" r="1.7" fill="var(--ink)" />
      <circle cx="37.5" cy="30" r="1.7" fill="var(--ink)" />
      <path d="M27 36 Q32 40 37 36" fill="none" stroke="var(--ink)" strokeWidth="1.6" strokeLinecap="round" />
      {look.extra === 'glasses' ? (
        <g fill="none" stroke="var(--ink)" strokeWidth="1.4">
          <circle cx="26.5" cy="30" r="4" />
          <circle cx="37.5" cy="30" r="4" />
          <path d="M30.5 30 L33.5 30" />
        </g>
      ) : null}
      {look.extra === 'cap' ? <path d="M17 24 C18 12 46 12 47 24 Z M15 24 L49 24 L49 27 L15 27 Z" fill="var(--primary)" /> : null}
      {look.extra === 'whistle' ? <path d="M24 46 L32 56 L40 46" fill="none" stroke="var(--surface)" strokeWidth="1.5" /> : null}
    </svg>
  )
}
