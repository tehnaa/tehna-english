export const TOTAL_STEPS = 1000
export const STEPS_PER_CHAPTER = 20
export const TOTAL_CHAPTERS = TOTAL_STEPS / STEPS_PER_CHAPTER

export type LevelId = 'A0' | 'A1' | 'A2' | 'B1' | 'B2'

export const LEVELS: readonly { id: LevelId; name: string; lastChapter: number }[] = [
  { id: 'A0', name: 'A0 Départ', lastChapter: 6 },
  { id: 'A1', name: 'A1 Survie', lastChapter: 18 },
  { id: 'A2', name: 'A2 Quotidien', lastChapter: 31 },
  { id: 'B1', name: 'B1 Autonome', lastChapter: 43 },
  { id: 'B2', name: 'B2 Courant', lastChapter: 50 },
]

/** The 20 steps of every chapter, always in this order (section 8.4). */
export const STEP_KINDS = [
  { kind: 'discovery', title: 'Découverte' },
  { kind: 'chunks1', title: 'Mots et phrases 1' },
  { kind: 'chunks2', title: 'Mots et phrases 2' },
  { kind: 'listening', title: 'Écoute' },
  { kind: 'pattern', title: 'Le truc' },
  { kind: 'pattern_practice', title: 'Le truc en pratique' },
  { kind: 'ear', title: 'Oreille' },
  { kind: 'mouth', title: 'Bouche' },
  { kind: 'real_speech', title: 'Parler réel' },
  { kind: 'mini_review', title: 'Mini-bilan' },
  { kind: 'situations', title: 'Situations' },
  { kind: 'dictation', title: 'Dictée' },
  { kind: 'voice_note', title: 'Le vocal de Jess' },
  { kind: 'reading', title: 'Lecture' },
  { kind: 'roleplay', title: 'Jeu de rôle guidé' },
  { kind: 'conversation', title: 'Conversation avec le prof' },
  { kind: 'pitfalls', title: 'Les pièges' },
  { kind: 'mixed_review', title: 'Révision mélangée' },
  { kind: 'retell', title: 'Raconte' },
  { kind: 'boss', title: 'Boss du chapitre' },
] as const

export type StepKind = (typeof STEP_KINDS)[number]['kind']

/** Chapters whose step 20 is the big end-of-level exam. */
export const LEVEL_EXAM_CHAPTERS = [6, 18, 31, 43]

export const chapterOf = (step: number) => Math.ceil(step / STEPS_PER_CHAPTER)
export const slotOf = (step: number) => ((step - 1) % STEPS_PER_CHAPTER) + 1
export const stepKindOf = (step: number) => STEP_KINDS[slotOf(step) - 1]
export const firstStepOf = (chapter: number) => (chapter - 1) * STEPS_PER_CHAPTER + 1

export function levelOfChapter(chapter: number) {
  return LEVELS.find((level) => chapter <= level.lastChapter) ?? LEVELS[LEVELS.length - 1]
}

export const levelOfStep = (step: number) => levelOfChapter(chapterOf(step))

export function stepTitle(step: number): string {
  if (step === TOTAL_STEPS) return 'Examen final'
  const { kind, title } = stepKindOf(step)
  if (kind === 'boss' && LEVEL_EXAM_CHAPTERS.includes(chapterOf(step))) {
    return `Grand bilan ${levelOfStep(step).id}`
  }
  return title
}
