// The learner's recordings (section 7): the WAV goes to userData, the table keeps its path, the target
// sentence, what Whisper heard and the score. The main process keeps the 500 newest files.
import type { RecordedAudio } from '../engines/audio/recorder.ts'
import { db } from './db.ts'

const KEEP = 500

/** Saves a recording; returns its media:// address, or null when it could not be written. */
export async function saveRecording(
  audio: RecordedAudio | undefined,
  target: string,
  transcript: string | null,
  score: number | null,
  folder: 'recordings' | 'voice-notes' = 'recordings',
): Promise<string | null> {
  if (!audio || !window.tehna) return null
  try {
    const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`
    const file = await window.tehna.files.write(folder, name, await audio.wav.arrayBuffer())
    if (folder === 'recordings') {
      await db.recordings.add({ file, target, transcript, score, at: Date.now() })
      const extra = (await db.recordings.count()) - KEEP
      if (extra > 0) await db.recordings.orderBy('at').limit(extra).delete()
    }
    return file
  } catch (error) {
    window.tehna.log('warn', 'recordings', String(error))
    return null
  }
}
