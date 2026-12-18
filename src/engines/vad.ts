// Hands-free mode (optional): Silero VAD cuts the learner's speech into sentences by itself.
// It runs on the interface thread with its own ONNX runtime, served from /vad/.

import type { RecordedAudio } from './audio/recorder.ts'
import { openMic } from './audio/recorder.ts'
import { encodeWav, peak } from './audio/wav.ts'

export type HandsFree = { stop(): void }

/** A sentence cut by the VAD, in the same shape as a recording made with the mic button. */
export const asRecording = (samples: Float32Array): RecordedAudio => ({
  samples,
  wav: new Blob([encodeWav(samples, 16_000)], { type: 'audio/wav' }),
  durationMs: (samples.length / 16_000) * 1000,
  peak: peak(samples),
})

export async function startHandsFree(handlers: {
  onSpeechStart?: () => void
  onSpeech: (samples16k: Float32Array) => void
}): Promise<HandsFree> {
  const { MicVAD } = await import('@ricky0123/vad-web')
  const vad = await MicVAD.new({
    baseAssetPath: '/vad/',
    onnxWASMBasePath: '/vad/',
    model: 'v5',
    startOnLoad: true,
    getStream: () => openMic(),
    onSpeechStart: () => handlers.onSpeechStart?.(),
    onSpeechEnd: (audio) => handlers.onSpeech(audio),
  })
  return { stop: () => void vad.destroy() }
}
