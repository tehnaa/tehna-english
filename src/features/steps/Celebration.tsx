import { motion, useReducedMotion } from 'motion/react'

// Confetti for the big moments (section 8.3): a new percent, a chapter, a new level, a streak
// milestone. Theme colours only; nothing moves when Windows asks for reduced motion.
const COLOURS = ['var(--primary)', 'var(--ok-ink)', 'var(--almost-ink)', 'var(--miss-ink)', 'var(--glow)']

export function Celebration({ big = false }: { big?: boolean }) {
  const reduced = useReducedMotion()
  if (reduced) return null
  const count = big ? 60 : 28
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden data-testid="celebration">
      {Array.from({ length: count }, (_, i) => {
        // Spread by index (no randomness in render): position, delay, spin and colour.
        const left = (i * 37) % 100
        const delay = ((i * 13) % 10) / 20
        const drift = ((i * 29) % 21) - 10
        return (
          <motion.span
            key={i}
            className="absolute top-0 block size-3 rounded-sm"
            style={{ left: `${left}%`, background: COLOURS[i % COLOURS.length] }}
            initial={{ y: -20, x: 0, rotate: 0, opacity: 1 }}
            animate={{ y: '105vh', x: drift * 6, rotate: 360 + i * 20, opacity: [1, 1, 0] }}
            transition={{ duration: big ? 2.6 : 1.8, delay, ease: 'easeIn' }}
          />
        )
      })}
    </div>
  )
}
