import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  appendLog,
  backupsToPrune,
  dueReminder,
  parseVramGB,
  contentSecurityPolicy,
  formatLogLine,
  localDateKey,
  protocolHeaders,
  resolveInside,
} from '../../electron/shared.ts'
import { defaultSettings } from '../../src/data/settings.ts'

describe('backups', () => {
  it('keeps the 8 most recent automatic backups and ignores other files', () => {
    const names = Array.from({ length: 10 }, (_, i) => `backup-2026-10-${String(10 + i)}.json`)
    expect(backupsToPrune([...names, 'notes.txt', 'backup-x.json'], 8)).toEqual([
      'backup-2026-10-11.json',
      'backup-2026-10-10.json',
    ])
    expect(backupsToPrune(names.slice(0, 3), 8)).toEqual([])
    expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})

const root = join(process.cwd(), 'out', 'renderer')

describe('resolveInside', () => {
  it('maps a normal path inside the root', () => {
    expect(resolveInside(root, '/assets/index.js')).toBe(join(root, 'assets', 'index.js'))
    expect(resolveInside(root, '/fichier%20avec%20espace.txt')).toBe(join(root, 'fichier avec espace.txt'))
  })

  it('refuses anything that escapes the root', () => {
    expect(resolveInside(root, '/../package.json')).toBeNull()
    expect(resolveInside(root, '/%2e%2e/%2e%2e/secret')).toBeNull()
    expect(resolveInside(root, '/..%5C..%5Cwindows')).toBeNull()
    expect(resolveInside(root, '/')).toBeNull()
    expect(resolveInside(root, '/a%00b')).toBeNull()
    expect(resolveInside(root, '/%E0%A4%A')).toBeNull()
  })
})

describe('protocolHeaders', () => {
  it('isolates every response and only lets models and media be read cross-origin', () => {
    const app = protocolHeaders('app', 'index.html')
    expect(app['Cross-Origin-Opener-Policy']).toBe('same-origin')
    expect(app['Cross-Origin-Embedder-Policy']).toBe('require-corp')
    expect(app['Content-Security-Policy']).toContain("'wasm-unsafe-eval'")
    expect(app['Access-Control-Allow-Origin']).toBeUndefined()
    const data = protocolHeaders('data', 'model.onnx')
    expect(data['Cross-Origin-Resource-Policy']).toBe('cross-origin')
    expect(data['Access-Control-Allow-Origin']).toBe('*')
    expect(protocolHeaders('data', 'x.wasm')['Content-Type']).toBe('application/wasm')
  })

  it('never allows inline scripts outside dev', () => {
    expect(contentSecurityPolicy(false)).not.toContain('unsafe-inline\' \'wasm')
    expect(contentSecurityPolicy(false)).toMatch(/script-src 'self' 'wasm-unsafe-eval';/)
  })
})

describe('logs', () => {
  const dirs: string[] = []
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

  it('formats errors with their stack and survives circular objects', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    const line = formatLogLine('error', 'test', [new Error('boom'), circular], new Date(0))
    expect(line.startsWith('1970-01-01T00:00:00.000Z [error] [test] Error: boom')).toBe(true)
    expect(line.endsWith('[object Object]\n')).toBe(true)
  })

  it('rotates and keeps at most `keep` old files', () => {
    const dir = mkdtempSync(join(process.cwd(), 'node_modules', '.tmp-logs-'))
    dirs.push(dir)
    for (let i = 0; i < 40; i++) appendLog(dir, `ligne ${i} ${'x'.repeat(40)}\n`, 200, 3)
    const files = readdirSync(dir).sort()
    expect(files).toEqual(['main.log', 'main.log.1', 'main.log.2', 'main.log.3'])
    expect(existsSync(join(dir, 'main.log.4'))).toBe(false)
    expect(readFileSync(join(dir, 'main.log'), 'utf8')).toContain('ligne 39')
  })
})

describe('daily reminders', () => {
  it('are off by default, like the start with Windows', () => {
    expect(defaultSettings).toMatchObject({ remindersEnabled: false, launchAtStartup: false })
  })
  const config = { enabled: true, times: ['19:00', '21:30'], doneOn: null, startAtLogin: true, goalMin: 10 }
  const at = (time: string) => new Date(`2026-10-29T${time}:00`)
  it('reminds at each time when the session is not done, once', () => {
    expect(dueReminder(config, at('18:59'), new Set())).toBeNull()
    expect(dueReminder(config, at('19:00'), new Set())).toBe('2026-10-29 19:00')
    expect(dueReminder(config, at('19:04'), new Set())).toBe('2026-10-29 19:00') // the PC woke up a bit late
    expect(dueReminder(config, at('19:04'), new Set(['2026-10-29 19:00']))).toBeNull()
    expect(dueReminder(config, at('19:30'), new Set())).toBeNull()
    expect(dueReminder(config, at('21:30'), new Set(['2026-10-29 19:00']))).toBe('2026-10-29 21:30')
  })
  it('stays quiet when the session is done or the reminders are off', () => {
    expect(dueReminder({ ...config, doneOn: '2026-10-29' }, at('19:00'), new Set())).toBeNull()
    expect(dueReminder({ ...config, doneOn: '2026-10-28' }, at('19:00'), new Set())).toBe('2026-10-29 19:00')
    expect(dueReminder({ ...config, enabled: false }, at('19:00'), new Set())).toBeNull()
  })
})

describe('video memory', () => {
  it('reads the largest card from the registry', () => {
    const output = [
      'HKEY_LOCAL_MACHINE/Class/0000',
      '    HardwareInformation.qwMemorySize    REG_QWORD    0x1fd700000',
      '',
      'HKEY_LOCAL_MACHINE/Class/0001',
      '    HardwareInformation.qwMemorySize    REG_QWORD    0x80000000',
    ].join(String.fromCharCode(10))
    expect(parseVramGB(output)).toBeCloseTo(7.96, 1)
    expect(parseVramGB('rien')).toBeNull()
  })
})
