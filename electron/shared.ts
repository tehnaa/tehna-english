import type { ReminderConfig } from '../preload/api.ts'
// Pure helpers for the main process: no Electron import, so they can be unit-tested with Node.
import { appendFileSync, existsSync, renameSync, rmSync, statSync } from 'node:fs'
import { extname, isAbsolute, join, relative, sep } from 'node:path'

/** COOP + COEP make the page cross-origin isolated: SharedArrayBuffer, so ONNX can use threads. */
export const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
} as const

/** The renderer only talks to its own origin and to local protocols; the main process does the networking. */
export function contentSecurityPolicy(dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval'${dev ? " 'unsafe-inline'" : ''}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' data: blob: models: media:",
    `connect-src 'self' data: blob: models: media:${dev ? ' ws://localhost:* http://localhost:*' : ''}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.vtt': 'text/vtt; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
}

export function mimeFor(file: string): string {
  return MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
}

/** Maps a URL path to a file inside `root`, or null if it would escape it (path traversal). */
export function resolveInside(root: string, urlPath: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const full = join(root, decoded)
  const rel = relative(root, full)
  if (!rel || isAbsolute(rel) || rel.split(sep)[0] === '..') return null
  return full
}

/** Headers for files served by our protocols. `app` = the interface itself, `data` = models and media. */
export function protocolHeaders(kind: 'app' | 'data', file: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': mimeFor(file),
    'X-Content-Type-Options': 'nosniff',
    ...ISOLATION_HEADERS,
    'Cross-Origin-Resource-Policy': kind === 'app' ? 'same-origin' : 'cross-origin',
  }
  if (kind === 'app') headers['Content-Security-Policy'] = contentSecurityPolicy(false)
  else headers['Access-Control-Allow-Origin'] = '*'
  return headers
}

/** Local calendar day as 'YYYY-MM-DD'. */
export function localDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Automatic backups to delete so that only the `keep` most recent remain. */
export function backupsToPrune(names: string[], keep: number): string[] {
  return names
    .filter((name) => /^backup-\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .sort()
    .reverse()
    .slice(keep)
}

/** Reads a stream of newline-delimited JSON (Ollama's streaming format), whatever the chunk cuts. */
export async function* ndjson<T>(body: AsyncIterable<Uint8Array> | ReadableStream<Uint8Array>): AsyncGenerator<T> {
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true })
    let newline: number
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (line) yield JSON.parse(line) as T
    }
  }
  const rest = (buffer + decoder.decode()).trim()
  if (rest) yield JSON.parse(rest) as T
}

/** Cached audio files to delete (oldest first) so that the cache goes back under 90 % of `limit`. */
export function cacheToPrune(files: { name: string; size: number; mtimeMs: number }[], limit: number): string[] {
  let total = files.reduce((sum, file) => sum + file.size, 0)
  if (total <= limit) return []
  const victims: string[] = []
  for (const file of [...files].sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (total <= limit * 0.9) break
    victims.push(file.name)
    total -= file.size
  }
  return victims
}

export type LogLevel = 'info' | 'warn' | 'error'

export function formatLogLine(level: LogLevel, scope: string, parts: unknown[], now = new Date()) {
  const text = parts
    .map((part) => {
      if (part instanceof Error) return part.stack ?? part.message
      if (typeof part === 'string') return part
      try {
        return JSON.stringify(part)
      } catch {
        return String(part)
      }
    })
    .join(' ')
  return `${now.toISOString()} [${level}] [${scope}] ${text}\n`
}

/** Appends to dir/main.log, rotating to main.log.1 ... main.log.<keep> when the file gets too big. */
export function appendLog(dir: string, line: string, maxBytes = 1_000_000, keep = 5): void {
  const file = join(dir, 'main.log')
  if (existsSync(file) && statSync(file).size + Buffer.byteLength(line) > maxBytes) {
    rmSync(`${file}.${keep}`, { force: true })
    for (let i = keep - 1; i >= 1; i--) {
      if (existsSync(`${file}.${i}`)) renameSync(`${file}.${i}`, `${file}.${i + 1}`)
    }
    renameSync(file, `${file}.1`)
  }
  appendFileSync(file, line)
}


/**
 * The reminder to show now ("2026-10-29 19:00"), or null: reminders on, the day's session not done
 * yet, the time reached in the last 10 minutes (a PC waking from sleep still reminds), not shown yet.
 */
export function dueReminder(config: ReminderConfig, now: Date, shown: Set<string>): string | null {
  if (!config.enabled) return null
  const today = localDateKey(now)
  if (config.doneOn === today) return null
  const minutes = now.getHours() * 60 + now.getMinutes()
  for (const time of config.times) {
    const [h, m] = time.split(':').map(Number)
    const late = minutes - (h * 60 + m)
    const key = `${today} ${time}`
    if (late >= 0 && late < 10 && !shown.has(key)) return key
  }
  return null
}

export type FeedItem = { title: string; url: string; durationS: number | null }

/** Episodes of a podcast RSS feed, newest first (title, mp3 address, length when given). */
export function parseFeedItems(xml: string): FeedItem[] {
  const text = (value: string | undefined) =>
    (value ?? '')
      .replace(/^<!\[CDATA\[|\]\]>$/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
      .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
      .trim()
  return xml
    .split(/<item[\s>]/)
    .slice(1)
    .flatMap((item) => {
      const url = /<enclosure[^>]*\burl="([^"]+)"/.exec(item)?.[1]
      if (!url) return []
      const raw = /<itunes:duration>([^<]+)<\/itunes:duration>/.exec(item)?.[1]
      const parts = raw ? raw.trim().split(':').map(Number) : []
      const durationS = parts.length && parts.every(Number.isFinite) ? parts.reduce((total, part) => total * 60 + part, 0) : null
      return [{ title: text(/<title>([\s\S]*?)<\/title>/.exec(item)?.[1]), url: text(url), durationS }]
    })
}

/** "bytes=START-END" (or "bytes=START-") → the byte range to send, or null for the whole file. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start <= end && start < size ? { start, end } : null
}

/** Video memory in GB from `reg query ... HardwareInformation.qwMemorySize` (largest card), or null. */
export function parseVramGB(output: string): number | null {
  const sizes = [...output.matchAll(/qwMemorySize\s+REG_QWORD\s+0x([0-9a-f]+)/gi)].map((match) => Number.parseInt(match[1], 16))
  return sizes.length ? Math.max(...sizes) / 1024 ** 3 : null
}
