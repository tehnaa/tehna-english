import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Reads the color tokens from styles.css and checks WCAG AA (4.5:1) for every text/background pair.
const css = readFileSync(join(process.cwd(), 'src/app/styles.css'), 'utf8')

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  const block = css.slice(start, css.indexOf('}', start))
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]]))
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const PAIRS: [text: string, background: string][] = [
  ['ink', 'bg'],
  ['ink', 'surface'],
  ['ink', 'surface-2'],
  ['ink-2', 'bg'],
  ['ink-2', 'surface-2'],
  ['primary', 'bg'],
  ['primary', 'surface-2'],
  ['primary-ink', 'primary'],
  ['primary-ink', 'primary-hover'],
  ['primary-soft-ink', 'primary-soft'],
  ['lock-ink', 'lock'],
  ['lock-ink', 'bg'],
  ['ok-ink', 'ok'],
  ['almost-ink', 'almost'],
  ['miss-ink', 'miss'],
  ['ok-ink', 'surface'],
  ['almost-ink', 'surface'],
  ['miss-ink', 'surface'],
]

describe.each([
  ['clair', ':root'],
  ['sombre', ":root[data-theme='dark']"],
])('thème %s', (_name, selector) => {
  const theme = tokens(selector)
  it.each(PAIRS)('%s sur %s respecte WCAG AA', (text, background) => {
    expect(theme[text], `--${text}`).toBeDefined()
    expect(theme[background], `--${background}`).toBeDefined()
    expect(contrast(theme[text], theme[background])).toBeGreaterThanOrEqual(4.5)
  })
})
