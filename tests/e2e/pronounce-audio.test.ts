// Phase 7 with the real models (run with TEHNA_E2E_ENGINES=1, after tests/e2e/engines.test.ts has
// downloaded them): Kokoro says a sentence, Whisper writes it down, the score compares it with the
// target. The exact sentence must score at least 90, a different sentence less than 60.
import { pipeline, env } from '@huggingface/transformers'
import { dictionary } from 'cmu-pronouncing-dictionary'
import { KokoroTTS } from 'kokoro-js'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { resample } from '../../src/engines/audio/wav.ts'
import { normalizeContour, pitchContour } from '../../src/lib/pitch.ts'
import { phonesFrom, scorePronunciation } from '../../src/lib/pronounce.ts'

const phones = phonesFrom(dictionary)
const TARGETS = ['Where is the smoking area?', 'I think this is my bag.', 'Can I have a coffee, please?']

describe.skipIf(!process.env.TEHNA_E2E_ENGINES)('pronunciation score on real audio', () => {
  test('Kokoro, then Whisper, then the score', async () => {
    const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' })
    env.localModelPath = join(process.cwd(), '.cache', 'e2e-engines', 'userData', 'models')
    env.allowRemoteModels = false
    const whisper = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-small', {
      dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
      device: 'cpu',
    })
    const hear = async (text: string, voice: 'am_michael' | 'af_heart' | 'bm_george') => {
      const audio = await tts.generate(text, { voice })
      const samples = resample(audio.audio as Float32Array, audio.sampling_rate, 16_000)
      const output = (await whisper(samples, { language: 'en', task: 'transcribe' })) as { text: string }
      return { text: output.text.trim(), samples }
    }

    for (const [i, target] of TARGETS.entries()) {
      const voice = (['am_michael', 'af_heart', 'bm_george'] as const)[i]
      const same = await hear(target, voice)
      const exact = scorePronunciation(target, same.text, phones)
      console.log(`${target} → « ${same.text} » : ${exact.score}`)
      expect(exact.score, `${target} / ${same.text}`).toBeGreaterThanOrEqual(90)

      const other = await hear(TARGETS[(i + 1) % TARGETS.length], voice)
      const different = scorePronunciation(target, other.text, phones)
      console.log(`${target} ≠ « ${other.text} » : ${different.score}`)
      expect(different.score).toBeLessThan(60)

      // The curve exists: enough voiced frames to draw the melody of the sentence.
      const curve = normalizeContour(pitchContour(same.samples, 16_000)).filter((value) => value !== null)
      expect(curve.length).toBeGreaterThan(20)
    }
  }, 600_000)
})
