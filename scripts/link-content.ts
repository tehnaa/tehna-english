// node scripts/link-content.ts
// Fills each chapter's tip_ids and mission_ids from the `chapters` field of tips.json and missions.json.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(process.cwd(), 'content')
const read = (file: string) => JSON.parse(readFileSync(join(root, file), 'utf8'))
const tips: { id: string; chapters: number[] }[] = read('tips.json')
const missions: { id: string; chapters: number[] }[] = read('missions.json')

for (const name of readdirSync(join(root, 'chapters')).filter((n) => /^\d{2}\.json$/.test(n))) {
  const file = join(root, 'chapters', name)
  const chapter = JSON.parse(readFileSync(file, 'utf8'))
  chapter.tip_ids = tips.filter((t) => t.chapters.includes(chapter.number)).map((t) => t.id)
  chapter.mission_ids = missions.filter((m) => m.chapters.includes(chapter.number)).map((m) => m.id)
  writeFileSync(file, `${JSON.stringify(chapter, null, 2)}\n`)
  console.log(`${name} : ${chapter.tip_ids.length} astuces, ${chapter.mission_ids.length} missions`)
}
