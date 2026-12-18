import { z } from 'zod'
import { db, SCHEMA_VERSION, TABLE_NAMES, type TehnaDb, type TableName } from './db.ts'

const WEEK_MS = 7 * 24 * 3600 * 1000

const profileSchema = z.object({
  id: z.literal('me'),
  firstName: z.string(),
  gender: z.enum(['m', 'f']).nullable(),
  dailyGoalMin: z.number().int().positive(),
  frenchHelp: z.enum(['auto', 'plus', 'moins']),
  currentStep: z.number().int().min(1).max(1000),
  createdAt: z.number(),
  onboardedAt: z.number().nullable(),
})

const stepRowSchema = z.object({
  step: z.number().int().min(1).max(1000),
  status: z.enum(['locked', 'current', 'passed']),
})

const backupSchema = z.object({
  app: z.literal('tehna-english'),
  schema: z.number().int().min(1).max(SCHEMA_VERSION),
  exportedAt: z.string(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
})

export type Backup = z.infer<typeof backupSchema>

export class BackupError extends Error {}

export async function exportDatabase(database: TehnaDb = db, now = new Date()): Promise<Backup> {
  const tables: Record<string, Record<string, unknown>[]> = {}
  await database.transaction('r', database.tables, async () => {
    for (const table of database.tables) tables[table.name] = await table.toArray()
  })
  return { app: 'tehna-english', schema: SCHEMA_VERSION, exportedAt: now.toISOString(), tables }
}

/** Checks that a file really is one of our backups before anything gets replaced. */
export function parseBackup(text: string): Backup {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BackupError("Ce fichier n'est pas une sauvegarde Tehna English.")
  }
  const parsed = backupSchema.safeParse(raw)
  if (!parsed.success) throw new BackupError("Ce fichier n'est pas une sauvegarde Tehna English valide.")
  const { tables } = parsed.data
  if (Object.keys(tables).some((name) => !TABLE_NAMES.includes(name as TableName))) {
    throw new BackupError('Cette sauvegarde vient d’une autre version de l’appli.')
  }
  if (tables.profile?.length !== 1 || !profileSchema.safeParse(tables.profile[0]).success) {
    throw new BackupError('Cette sauvegarde est abîmée : le profil manque.')
  }
  if (!(tables.stepProgress ?? []).every((row) => stepRowSchema.safeParse(row).success)) {
    throw new BackupError('Cette sauvegarde est abîmée : le chemin est illisible.')
  }
  return parsed.data
}

/** Replaces everything with the backup, in one transaction: on failure nothing changes. */
export async function importDatabase(backup: Backup, database: TehnaDb = db): Promise<void> {
  await database.transaction('rw', database.tables, async () => {
    for (const table of database.tables) {
      await table.clear()
      const rows = backup.tables[table.name]
      if (rows?.length) await table.bulkAdd(rows)
    }
  })
}

/** Writes userData/backups/backup-<day>.json when the last one is more than a week old. */
export async function maybeAutoBackup(now = Date.now()): Promise<boolean> {
  const api = window.tehna
  if (!api) return false
  const last = await api.backup.lastAuto()
  if (last !== null && now - last < WEEK_MS) return false
  await api.backup.writeAuto(JSON.stringify(await exportDatabase()))
  return true
}
