// npm run validate:content [-- --complete] [-- --public]
// Checks every file of content/: schemas, counts, references, sentence length per chapter.
// --complete also demands the whole path (50 chapters, 1 000 steps) and the whole NGSL.
// --public also refuses the words of scripts/forbidden-words.local.json, a local list kept out of git.
// Files are checked with their tags filled in for a test learner, the way the app shows them.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { z } from 'zod'
import {
  chapterSchema,
  examSchema,
  exerciseProblems,
  falseFriendsSchema,
  longestSentence,
  maxSentenceWords,
  missionsSchema,
  realSpeechSchema,
  soundsSchema,
  tipsSchema,
  transparentSchema,
  vocabSchema,
  type Chapter,
  type Exercise,
} from '../src/content/schema.ts'
import { ALL_VOICES, LEARNER_VOICES, PERSONAS } from '../src/engines/voices.ts'
import { personalize, tagProblems, type Learner } from '../src/content/learner.ts'
import { levelOfChapter } from '../src/features/path/levels.ts'

const complete = process.argv.includes('--complete')
const publicMode = process.argv.includes('--public')
const TEST_LEARNER: Learner = { name: 'Alex', gender: 'f' }

/**
 * Words refused with --public, read from scripts/forbidden-words.local.json (kept out of git):
 * [{ "label": "…", "pattern": "regex", "flags": "i", "dictionary": true }]. "dictionary" lets vocab/ keep the word.
 */
type Forbidden = { label: string; re: RegExp; dictionary: boolean }
const forbiddenFile = join(process.cwd(), 'scripts', 'forbidden-words.local.json')
const FORBIDDEN: Forbidden[] = existsSync(forbiddenFile)
  ? (JSON.parse(readFileSync(forbiddenFile, 'utf8')) as { label: string; pattern: string; flags?: string; dictionary?: boolean }[]).map((word) => ({
      label: word.label,
      re: new RegExp(word.pattern, word.flags),
      dictionary: Boolean(word.dictionary),
    }))
  : []
const forbiddenCount = new Map<string, number>()
let textsToRewrite = 0

/** Tags well written, no forbidden word (counted, refused with --public). */
function checkStrings(file: string, value: unknown): void {
  if (typeof value === 'string') {
    for (const problem of tagProblems(value)) fail(file, `${problem} : « ${value} »`)
    const found = FORBIDDEN.filter(({ re, dictionary }) => re.test(value) && !(dictionary && file.startsWith('vocab/'))).map(({ label }) => label)
    if (found.length) textsToRewrite++
    for (const label of found) {
      forbiddenCount.set(label, (forbiddenCount.get(label) ?? 0) + 1)
      if (publicMode) fail(file, `« ${label} » interdit dans la version publique : « ${value} »`)
    }
  } else if (Array.isArray(value)) value.forEach((item) => checkStrings(file, item))
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => checkStrings(file, item))
}
const root = join(process.cwd(), 'content')
const errors: string[] = []
const fail = (where: string, message: string) => errors.push(`${where} : ${message}`)

function load<T>(file: string, schema: z.ZodType<T>): T | null {
  const path = join(root, file)
  if (!existsSync(path)) {
    fail(file, 'fichier manquant')
    return null
  }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    fail(file, `JSON illisible (${String(error)})`)
    return null
  }
  checkStrings(file, raw)
  const parsed = schema.safeParse(personalize(raw, TEST_LEARNER))
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 15)) fail(file, `${issue.path.join('.')} : ${issue.message}`)
    return null
  }
  return parsed.data
}

const csvLemmas = (file: string) =>
  readFileSync(join(root, 'sources', file), 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((row) => row.split(',')[0].trim().toLowerCase())

// ---- Banks -------------------------------------------------------------------------------
const REQUIRED_CONTRASTS = ['ih-iy', 'th-s', 'th-t', 'dh-d', 'h', 'uh-uw', 'ae-uh', 'ae-e', 'v-w', 'ed', 'can-cant']
const sounds = load('banks/sounds.json', soundsSchema) ?? []
const soundIds = new Set(sounds.map((sound) => sound.id))
for (const id of REQUIRED_CONTRASTS) {
  const sound = sounds.find((s) => s.id === id)
  if (!sound) fail('banks/sounds.json', `contraste « ${id} » manquant`)
  else if (sound.pairs.length < 15) fail('banks/sounds.json', `« ${id} » : ${sound.pairs.length} paires (15 minimum)`)
}

// Until the whole path is written (--complete), a bank may be missing; a bank that exists is always checked.
const optional = <T>(file: string, schema: z.ZodType<T>): T | null =>
  complete || existsSync(join(root, file)) ? load(file, schema) : null
const minimum = (file: string, list: unknown[] | null, count: number) => {
  if (complete && list && list.length < count) fail(file, `${list.length} éléments (${count} minimum)`)
}
minimum('banks/false-friends.json', optional('banks/false-friends.json', falseFriendsSchema), 40)
minimum('banks/transparent-words.json', optional('banks/transparent-words.json', transparentSchema), 300)
minimum('banks/real-speech.json', optional('banks/real-speech.json', realSpeechSchema), 60)
const tips = optional('tips.json', tipsSchema) ?? []
minimum('tips.json', tips, 200)
const missions = optional('missions.json', missionsSchema) ?? []
minimum('missions.json', missions, 60)
const tipIds = new Set(tips.map((tip) => tip.id))
const missionIds = new Set(missions.map((mission) => mission.id))
if (tipIds.size !== tips.length) fail('tips.json', 'identifiants en double')
if (missionIds.size !== missions.length) fail('missions.json', 'identifiants en double')

// ---- Vocabulary --------------------------------------------------------------------------
const vocab = load('vocab/ngsl.json', vocabSchema) ?? []
const lemmas = new Set(vocab.map((entry) => entry.lemma.toLowerCase()))
if (lemmas.size !== vocab.length) fail('vocab/ngsl.json', 'lemmes en double')
const spoken = csvLemmas('NGSL-Spoken_12_stats.csv')
const ngsl = csvLemmas('NGSL_12_stats.csv')
const missingSpoken = spoken.filter((lemma) => !lemmas.has(lemma))
if (complete && missingSpoken.length) fail('vocab/ngsl.json', `${missingSpoken.length} mots de NGSL-Spoken manquent (${missingSpoken.slice(0, 8).join(', ')}…)`)
const ngslTarget = complete ? ngsl.length : 1000
const missingNgsl = ngsl.slice(0, ngslTarget).filter((lemma) => !lemmas.has(lemma))
if (complete && missingNgsl.length) fail('vocab/ngsl.json', `${missingNgsl.length} des ${ngslTarget} premiers mots NGSL manquent (${missingNgsl.slice(0, 8).join(', ')}…)`)

// ---- Words of a chapter --------------------------------------------------------------------
// A lemma listed in a chapter's `vocab` must appear in its text: as such, inflected (-s, -ed,
// -ing, -er…), irregular (went, children…) or with the British spelling (colour, centre, grey).
const IRREGULAR: Record<string, string[]> = {
  be: ['am', 'is', 'are', 'was', 'were', 'been'], have: ['has', 'had'], do: ['does', 'did', 'done'], go: ['goes', 'went', 'gone'],
  eat: ['ate', 'eaten'], buy: ['bought'], see: ['saw', 'seen'], take: ['took', 'taken'], make: ['made'], get: ['got', 'gotten'],
  come: ['came'], say: ['said'], tell: ['told'], think: ['thought'], find: ['found'], give: ['gave', 'given'], know: ['knew', 'known'],
  leave: ['left'], feel: ['felt'], bring: ['brought'], begin: ['began', 'begun'], keep: ['kept'], hold: ['held'], write: ['wrote', 'written'],
  stand: ['stood'], hear: ['heard'], meet: ['met'], run: ['ran'], pay: ['paid'], sit: ['sat'], speak: ['spoke', 'spoken'], lose: ['lost'],
  fall: ['fell', 'fallen'], send: ['sent'], build: ['built'], understand: ['understood'], draw: ['drew', 'drawn'], break: ['broke', 'broken'],
  spend: ['spent'], grow: ['grew', 'grown'], win: ['won'], teach: ['taught'], catch: ['caught'], sell: ['sold'], fight: ['fought'],
  throw: ['threw', 'thrown'], wear: ['wore', 'worn'], choose: ['chose', 'chosen'], drive: ['drove', 'driven'], ride: ['rode', 'ridden'],
  forget: ['forgot', 'forgotten'], sleep: ['slept'], swim: ['swam'], sing: ['sang', 'sung'], drink: ['drank', 'drunk'], steal: ['stole', 'stolen'],
  shoot: ['shot'], hide: ['hid', 'hidden'], bite: ['bit', 'bitten'], feed: ['fed'], fly: ['flew', 'flown', 'flies'], lead: ['led'], lend: ['lent'],
  light: ['lit'], mean: ['meant'], rise: ['rose', 'risen'], seek: ['sought'], shake: ['shook'], shine: ['shone'], sink: ['sank', 'sunk'],
  strike: ['struck'], swear: ['swore', 'sworn'], tear: ['tore', 'torn'], wake: ['woke', 'woken'], lie: ['lay', 'lying'], die: ['dying'],
  child: ['children'], person: ['people'], man: ['men'], woman: ['women'], foot: ['feet'], tooth: ['teeth'], mouse: ['mice'],
  good: ['better', 'best'], bad: ['worse', 'worst'], far: ['further', 'farther'], i: ['me', 'my', 'mine', "i'm", "i've", "i'll", "i'd"],
  he: ['him', 'his'], she: ['her', 'hers'], we: ['us', 'our'], they: ['them', 'their'], you: ['your', 'yours'], gray: ['grey'],
}
function formsOf(lemma: string): string[] {
  const forms = [lemma, `${lemma}s`, `${lemma}es`, `${lemma}ed`, `${lemma}d`, `${lemma}ing`, `${lemma}er`, `${lemma}est`, `${lemma}ly`, `${lemma}'s`]
  forms.push(lemma.replace(/e$/, 'ing'), lemma.replace(/y$/, 'ies'), lemma.replace(/y$/, 'ied'), lemma.replace(/y$/, 'ily'), lemma.replace(/le$/, 'ly'))
  forms.push(`${lemma}${lemma.at(-1)}ing`, `${lemma}${lemma.at(-1)}ed`, `${lemma}${lemma.at(-1)}er`)
  // British spellings: colour, centre, travelled, organise…
  for (const base of [lemma.replace(/or(?=$|s$|hood)/, 'our'), lemma.replace('or', 'our'), lemma.replace(/er$/, 're'), lemma.replace(/ize/, 'ise'), lemma.replace(/l$/, 'll')]) {
    forms.push(base, `${base}s`, `${base}ed`, `${base}ing`)
  }
  return [...forms, ...(IRREGULAR[lemma] ?? [])]
}

// ---- Exercises ---------------------------------------------------------------------------
function englishOf(exercise: Exercise): string[] {
  switch (exercise.type) {
    case 'mcq_audio_meaning':
    case 'type_what_you_hear':
      return [exercise.audio_en]
    case 'cloze_audio':
      return [exercise.audio_en, ...exercise.choices_en]
    case 'mcq_fr_to_en':
      return exercise.choices_en
    case 'say_it':
    case 'situation_response':
      return exercise.accepted_en
    case 'order_words':
      return [exercise.answer_en]
    case 'true_false_audio':
      return [exercise.statement_en]
    case 'match_pairs':
      return exercise.pairs.map((pair) => pair.en)
    case 'minimal_pair':
      return [exercise.heard, exercise.other]
    case 'false_friend':
      return [exercise.word_en]
    case 'fix_the_mistake':
      return [exercise.wrong_en, ...exercise.choices_en]
    case 'repeat_sentence':
      return [exercise.text_en]
    case 'retell':
      return []
  }
}

function checkExercises(where: string, list: Exercise[], maxWords: number): string[] {
  const english: string[] = []
  list.forEach((exercise, i) => {
    for (const problem of exerciseProblems(exercise)) fail(`${where}[${i}]`, problem)
    if (exercise.type === 'minimal_pair' && !soundIds.has(exercise.contrast_id)) {
      fail(`${where}[${i}]`, `son « ${exercise.contrast_id} » inconnu`)
    }
    english.push(...englishOf(exercise))
  })
  for (const text of english) {
    if (longestSentence(text) > maxWords) fail(where, `phrase trop longue (${maxWords} mots max) : « ${text} »`)
  }
  return english
}

// ---- Chapters ----------------------------------------------------------------------------
const chapterDir = join(root, 'chapters')
const chapterFiles = existsSync(chapterDir) ? readdirSync(chapterDir).filter((name) => /^\d{2}\.json$/.test(name)).sort() : []
const chapters: Chapter[] = []
for (const name of chapterFiles) {
  const file = `chapters/${name}`
  const chapter = load(file, chapterSchema)
  if (!chapter) continue
  chapters.push(chapter)
  const n = chapter.number
  if (name !== `${String(n).padStart(2, '0')}.json`) fail(file, `numéro ${n} différent du nom du fichier`)
  if (chapter.level !== levelOfChapter(n).id) fail(file, `niveau ${chapter.level} au lieu de ${levelOfChapter(n).id}`)
  const max = maxSentenceWords(n)

  const speakers = new Map(chapter.dialogue.speakers.map((s) => [s.name, s]))
  for (const speaker of chapter.dialogue.speakers) {
    if (!ALL_VOICES.includes(speaker.voice)) fail(file, `voix « ${speaker.voice} » non livrée avec l’appli`)
    const expected = speaker.persona_id === 'learner' ? LEARNER_VOICES[TEST_LEARNER.gender] : PERSONAS[speaker.persona_id].voice
    if (speaker.voice !== expected) fail(file, `${speaker.name} doit parler avec la voix ${expected}`)
  }
  if (new Set(chapter.dialogue.speakers.map((s) => s.voice)).size !== speakers.size) fail(file, 'deux personnages ont la même voix')
  const lineRange = chapter.level === 'A0' ? [4, 6] : [6, 12]
  if (chapter.dialogue.lines.length < lineRange[0] || chapter.dialogue.lines.length > lineRange[1]) {
    fail(file, `dialogue de ${chapter.dialogue.lines.length} répliques (${lineRange.join(' à ')} attendues)`)
  }
  for (const line of chapter.dialogue.lines) if (!speakers.has(line.speaker)) fail(file, `réplique d’un inconnu : ${line.speaker}`)

  if (!soundIds.has(chapter.sound.contrast_id)) fail(file, `son « ${chapter.sound.contrast_id} » absent de banks/sounds.json`)
  for (const id of chapter.tip_ids) if (!tipIds.has(id)) fail(file, `astuce « ${id} » inconnue`)
  for (const id of chapter.mission_ids) if (!missionIds.has(id)) fail(file, `mission « ${id} » inconnue`)
  for (const lemma of chapter.vocab) if (!lemmas.has(lemma.toLowerCase())) fail(file, `mot « ${lemma} » absent de vocab/ngsl.json`)
  // Without the tutor, a voice note is checked with these words: a narrow list would refuse a good answer.
  for (const [i, note] of chapter.voice_notes.entries()) {
    if (note.expected_keywords.length < 5) fail(file, `vocal ${i + 1} : ${note.expected_keywords.length} mots-clés (5 au moins, pour accepter les réponses naturelles)`)
  }
  const written = new Set(JSON.stringify({ ...chapter, vocab: [] }).toLowerCase().split(/[^a-z']+/))
  for (const lemma of chapter.vocab) {
    if (!formsOf(lemma.toLowerCase()).some((form) => written.has(form))) fail(file, `mot « ${lemma} » listé dans vocab mais absent des textes du chapitre`)
  }
  if ((chapter.level === 'A0' || chapter.level === 'A1') && !chapter.retell.sentences) {
    fail(file, 'retell.sentences obligatoire en A0 et A1 (phrases à répéter)')
  }

  const texts = [
    ...chapter.dialogue.lines.map((l) => l.en),
    ...chapter.chunks.map((c) => c.en),
    ...chapter.pattern.examples.map((e) => e.en),
    ...chapter.sound.sentences,
    ...chapter.real_speech.flatMap((r) => [r.careful, r.natural]),
    ...chapter.situations.flatMap((s) => s.accepted_en),
    ...chapter.dictation,
    ...chapter.voice_notes.map((v) => v.text_en),
    chapter.reading.text_en,
    ...chapter.roleplay.guided_script.flatMap((s) => [s.tutor_en, s.learner_en, ...s.accepted_en]),
    ...chapter.roleplay.fallback_script.flatMap((s) => [s.tutor_en, ...s.accepted_en]),
    ...chapter.pitfalls.flatMap((p) => [p.wrong, p.right]),
    ...(chapter.retell.sentences ?? []),
  ]
  for (const text of texts) {
    if (longestSentence(text) > max) fail(file, `phrase trop longue (${max} mots max) : « ${text} »`)
  }
  checkExercises(`${file} discovery_questions`, chapter.discovery_questions, max)
  checkExercises(`${file} listening_questions`, chapter.listening_questions, max)
  checkExercises(`${file} chunk_exercises`, chapter.chunk_exercises, max)
  checkExercises(`${file} pattern_exercises`, chapter.pattern_exercises, max)
  checkExercises(`${file} reading.questions`, chapter.reading.questions, max)
  checkExercises(`${file} pitfall_exercises`, chapter.pitfall_exercises, max)
  checkExercises(`${file} boss`, chapter.boss, max)
  for (const p of ['listening', 'speaking', 'words', 'structures'] as const) {
    const count = chapter.boss.filter((exercise) => exercise.part === p).length
    if (count < 5) fail(file, `boss : ${count} exercices « ${p} » (5 minimum)`)
  }
}

const numbers = chapters.map((chapter) => chapter.number)
numbers.forEach((n, i) => {
  if (n !== i + 1) fail('chapters', `chapitre ${i + 1} manquant avant le ${n}`)
})
if (complete && numbers.length !== 50) fail('chapters', `${numbers.length} chapitres sur 50`)

// ---- Exams -------------------------------------------------------------------------------
const EXAMS: Record<string, number> = { a0: 6, a1: 18, a2: 31, b1: 43, final: 50 }
for (const [id, chapter] of Object.entries(EXAMS)) {
  if (!complete && chapter > (numbers.at(-1) ?? 0)) continue
  const exam = load(`exams/${id}.json`, examSchema)
  if (!exam) continue
  if (exam.id !== id) fail(`exams/${id}.json`, `id « ${exam.id} »`)
  checkExercises(`exams/${id}.json`, exam.exercises, maxSentenceWords(chapter))
  for (const p of ['listening', 'speaking', 'words', 'structures'] as const) {
    const count = exam.exercises.filter((exercise) => exercise.part === p).length
    if (count < 10) fail(`exams/${id}.json`, `${count} exercices « ${p} » (10 minimum)`)
  }
}

// ---- Report ------------------------------------------------------------------------------
const steps = numbers.length * 20
console.log(
  `Contenu : ${numbers.length} chapitres sur 50 (${steps} étapes sur 1 000), ${vocab.length} mots, ${sounds.length} sons, ${tips.length} astuces, ${missions.length} missions.`,
)
if (publicMode && !FORBIDDEN.length) console.log('Pas de liste locale de mots interdits (scripts/forbidden-words.local.json) : ce contrôle est sauté.')
if (textsToRewrite) {
  const detail = [...forbiddenCount].map(([label, count]) => `${label} ${count}`).join(', ')
  console.log(`À rendre anonymes : ${textsToRewrite} textes (${detail}).${publicMode ? '' : ' Refusés avec --public.'}`)
}
// --only=chapters/01.json (repeatable): report only the problems of these files.
const only = process.argv.filter((arg) => arg.startsWith('--only=')).map((arg) => arg.slice(7))
const shown = only.length ? errors.filter((error) => only.some((prefix) => error.startsWith(prefix))) : errors
if (shown.length) {
  console.error(`\n${shown.length} erreur(s) :`)
  for (const error of shown.slice(0, 200)) console.error(`- ${error}`)
  process.exit(1)
}
console.log('Aucune erreur.')
