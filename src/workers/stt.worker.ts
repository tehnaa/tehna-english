import { pipeline } from '@huggingface/transformers'
import { serve, setupTransformers } from './serve.ts'

type Recognizer = (
  audio: Float32Array,
  options: Record<string, unknown>,
) => Promise<{ text: string; chunks?: { text: string; timestamp: [number, number | null] }[] }>

let recognize: Recognizer | null = null

serve({
  async load({ model, device, dtype }: { model: string; device: 'webgpu' | 'wasm'; dtype: unknown }, progress) {
    setupTransformers()
    const options = { device, dtype, progress_callback: progress } as Record<string, unknown>
    recognize = (await pipeline('automatic-speech-recognition', model, options)) as unknown as Recognizer
    // One silent second compiles the GPU shaders now, so the learner's first sentence is fast.
    await recognize(new Float32Array(16_000), { language: 'en', task: 'transcribe' })
    return true
  },

  async transcribe({ samples, language }: { samples: Float32Array; language: 'en' | 'fr' }) {
    if (!recognize) throw new Error('Speech recognition not loaded')
    const output = await recognize(samples, { language, task: 'transcribe' })
    return { text: output.text.trim() }
  },

  // A podcast episode: 30-second windows, with the start and end of each piece of sentence.
  async transcribeLong({ samples }: { samples: Float32Array }) {
    if (!recognize) throw new Error('Speech recognition not loaded')
    const output = await recognize(samples, { language: 'en', task: 'transcribe', return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 })
    return (output.chunks ?? []).map((chunk) => ({ text: chunk.text.trim(), start: chunk.timestamp[0], end: chunk.timestamp[1] ?? chunk.timestamp[0] + 5 }))
  },
})
