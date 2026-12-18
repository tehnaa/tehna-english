import { KokoroTTS } from 'kokoro-js'
import { serve, setupTransformers } from './serve.ts'

const KOKORO = 'onnx-community/Kokoro-82M-v1.0-ONNX'
const HF_VOICES = `https://huggingface.co/${KOKORO}/resolve/main/voices/`

// kokoro-js downloads its voices straight from Hugging Face: the app ships them in /voices/ instead.
const nativeFetch = self.fetch.bind(self)
self.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input)
  if (!url.startsWith(HF_VOICES)) return nativeFetch(input, init)
  return nativeFetch(new URL(`/voices/${url.slice(HF_VOICES.length)}`, self.location.origin), init)
}

let tts: KokoroTTS | null = null

serve({
  async load({ device, dtype }: { device: 'webgpu' | 'wasm'; dtype: 'fp32' | 'q8' }, progress) {
    setupTransformers()
    tts = await KokoroTTS.from_pretrained(KOKORO, { device, dtype, progress_callback: progress })
    return { voices: Object.keys(tts.voices) }
  },

  async speak({ text, voice, speed }: { text: string; voice: string; speed: number }) {
    if (!tts) throw new Error('Voice model not loaded')
    const audio = await tts.generate(text, { voice: voice as keyof KokoroTTS['voices'], speed })
    return { samples: audio.audio as Float32Array, rate: audio.sampling_rate }
  },
})
