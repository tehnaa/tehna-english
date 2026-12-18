const oneDecimal = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const integer = new Intl.NumberFormat('fr-FR')
const NARROW_NBSP = String.fromCharCode(0x202f)

/** 124 passed steps → "12,4" (the % sign is drawn separately). Each step is worth 0.1 %. */
export const percentValue = (passedSteps: number) => oneDecimal.format(passedSteps / 10)

/** 124 passed steps → "12,4" + narrow no-break space + "%", as French typography wants. */
export const formatPercent = (passedSteps: number) => `${percentValue(passedSteps)}${NARROW_NBSP}%`

/** 1000 → "1 000". */
export const formatInt = (n: number) => integer.format(n)

/** Local calendar day as 'YYYY-MM-DD' (streaks and reminders follow the learner's clock, not UTC). */
export function dayKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Whole days from today to a 'YYYY-MM-DD' day (negative once it has passed). */
export function daysUntil(day: string, now = new Date()): number {
  const [y, m, d] = day.split('-').map(Number)
  const target = new Date(y, m - 1, d).getTime()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  return Math.round((target - today) / 86_400_000)
}
