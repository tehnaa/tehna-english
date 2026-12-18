// Kokoro voices used by the app (grades from kokoro-js, October 2026). Kokoro only has American
// and British voices: the other accents come from the real podcasts.

import type { Gender } from '../content/learner.ts'

export type PersonaId = 'jess' | 'marc' | 'davis' | 'priya' | 'thompson' | 'sarah' | 'oliver' | 'mike'

export type Persona = { id: PersonaId; name: string; voice: string; accent: string; role: string }

export const PERSONAS: Record<PersonaId, Persona> = {
  jess: { id: 'jess', name: 'Jess', voice: 'af_heart', accent: 'américain', role: 'Étudiante à New York, curieuse et drôle' },
  marc: { id: 'marc', name: 'Marc', voice: 'am_michael', accent: 'américain', role: 'Barista dans un café de Brooklyn' },
  davis: { id: 'davis', name: 'Officer Davis', voice: 'am_fenrir', accent: 'américain', role: 'Policier à New York, sérieux et poli' },
  priya: { id: 'priya', name: 'Priya', voice: 'af_bella', accent: 'américain', role: 'Camarade de classe venue de Chicago' },
  thompson: { id: 'thompson', name: 'Mr. Thompson', voice: 'bm_fable', accent: 'britannique', role: 'Propriétaire de l’appartement de ton séjour' },
  sarah: { id: 'sarah', name: 'Sarah', voice: 'af_sarah', accent: 'américain', role: 'Cliente américaine qui veut un site web' },
  oliver: { id: 'oliver', name: 'Oliver', voice: 'bm_george', accent: 'britannique', role: 'Étudiant anglais en échange' },
  mike: { id: 'mike', name: 'Coach Mike', voice: 'am_echo', accent: 'américain', role: 'Ton coach' },
}

/** The learner's own lines in the dialogues, by gender. In the content: "voice": "{am_puck|af_nicole}". */
export const LEARNER_VOICES: Record<Gender, string> = { m: 'am_puck', f: 'af_nicole' }

/** At least six different voices for the ear training (HVPT). */
export const EAR_VOICES = ['af_heart', 'af_bella', 'af_nicole', 'am_michael', 'am_fenrir', 'am_puck', 'bf_emma', 'bm_george']

/** Narrator voice from the settings (accent and gender). */
export const NARRATOR: Record<'us' | 'gb', Record<'f' | 'm', string>> = {
  us: { f: 'af_heart', m: 'am_michael' },
  gb: { f: 'bf_emma', m: 'bm_george' },
}

/** Every voice file the app ships (copied by scripts/copy-assets.ts). */
export const ALL_VOICES = [
  ...new Set([
    ...Object.values(PERSONAS).map((p) => p.voice),
    ...EAR_VOICES,
    ...Object.values(NARRATOR).flatMap((byGender) => Object.values(byGender)),
  ]),
]
