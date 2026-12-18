import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { BackupError, exportDatabase, importDatabase, parseBackup } from '../../src/data/backup.ts'
import { defaultProfile, ensurePath, openDb, type TehnaDb } from '../../src/data/db.ts'

const opened: TehnaDb[] = []
const freshDb = () => {
  const database = openDb(`test-${Math.random()}`)
  opened.push(database)
  return database
}
afterEach(async () => {
  for (const database of opened.splice(0)) await database.delete()
})

describe('database', () => {
  it('creates the 1 000 steps once, with only step 1 open', async () => {
    const database = freshDb()
    await ensurePath(database)
    await ensurePath(database)
    expect(await database.stepProgress.count()).toBe(1000)
    expect(await database.stepProgress.where('status').equals('current').primaryKeys()).toEqual([1])
    expect(await database.stepProgress.where('status').equals('locked').count()).toBe(999)
  })
})

describe('backup', () => {
  it('round-trips every table through JSON', async () => {
    const source = freshDb()
    await source.profile.put({ ...defaultProfile(1000), firstName: 'Alex', gender: 'f', dailyGoalMin: 15 })
    await source.settings.put({ key: 'theme', value: 'dark' })
    await ensurePath(source)
    await source.notes.add({ type: 'chunk', en: 'Nice to meet you.', fr: 'Enchanté.', source: 'chapter:01', tags: [], createdAt: 5 })

    const text = JSON.stringify(await exportDatabase(source, new Date('2026-10-28T20:00:00Z')))
    const target = freshDb()
    await target.settings.put({ key: 'theme', value: 'light' })
    await importDatabase(parseBackup(text), target)

    expect(await target.profile.get('me')).toMatchObject({ firstName: 'Alex', gender: 'f', dailyGoalMin: 15 })
    expect(await target.settings.get('theme')).toEqual({ key: 'theme', value: 'dark' })
    expect(await target.stepProgress.count()).toBe(1000)
    expect((await target.notes.toArray())[0]).toMatchObject({ en: 'Nice to meet you.', fr: 'Enchanté.' })
  })

  it('refuses files that are not a valid backup, before touching anything', () => {
    expect(() => parseBackup('pas du json')).toThrow(BackupError)
    expect(() => parseBackup('{"app":"autre"}')).toThrow(BackupError)
    const base = { app: 'tehna-english', schema: 1, exportedAt: 'x' }
    expect(() => parseBackup(JSON.stringify({ ...base, tables: { profile: [] } }))).toThrow('le profil manque')
    expect(() => parseBackup(JSON.stringify({ ...base, tables: { hacker: [] } }))).toThrow('autre version')
    const profile = defaultProfile(1)
    expect(() =>
      parseBackup(JSON.stringify({ ...base, tables: { profile: [profile], stepProgress: [{ step: 2000, status: 'passed' }] } })),
    ).toThrow('chemin')
    expect(parseBackup(JSON.stringify({ ...base, tables: { profile: [profile] } })).tables.profile).toHaveLength(1)
  })
})
