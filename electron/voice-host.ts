// Kokoro fp32 on the native ONNX Runtime, in its own utility process: about 5 times faster on the
// processor than the WASM build, and the app window never freezes while it speaks.
import fs from 'node:fs/promises'
import { join } from 'node:path'
import { env } from '@huggingface/transformers'
import { KokoroTTS } from 'kokoro-js'

const [modelsDir, voicesDir] = process.argv.slice(2)

// kokoro-js reads its voices next to its own files: the app ships them in its renderer folder.
const readFile = fs.readFile
fs.readFile = ((path: Parameters<typeof readFile>[0], ...rest: unknown[]) => {
  const voice = typeof path === 'string' ? /[\\/]voices[\\/]([\w-]+\.bin)$/.exec(path) : null
  return (readFile as (...args: unknown[]) => unknown)(voice ? join(voicesDir, voice[1]) : path, ...rest)
}) as typeof readFile

env.allowRemoteModels = false
env.allowLocalModels = true
env.localModelPath = `${modelsDir}/`

let tts: Promise<KokoroTTS> | null = null
const load = () => (tts ??= KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' }))

type Request = { id: number; type: 'load' | 'speak'; text?: string; voice?: string; speed?: number }

process.parentPort.on('message', async ({ data }: { data: Request }) => {
  try {
    const model = await load()
    if (data.type === 'load') return process.parentPort.postMessage({ id: data.id, result: true })
    const audio = await model.generate(data.text ?? '', { voice: data.voice as keyof KokoroTTS['voices'], speed: data.speed ?? 1 })
    process.parentPort.postMessage({ id: data.id, result: { samples: audio.audio as Float32Array, rate: audio.sampling_rate } })
  } catch (error) {
    tts = null
    process.parentPort.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})
