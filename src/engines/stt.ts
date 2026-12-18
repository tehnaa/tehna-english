import { currentProfile, onProfileChange, repairPack } from './engines.ts'
import { WorkerClient } from './rpc.ts'

let client: WorkerClient | null = null
let loading: Promise<WorkerClient> | null = null

onProfileChange(() => {
  client?.terminate()
  client = null
  loading = null
})

/** Loads Whisper (and warms it up). Safe to call early, at the start of a session. */
export function loadStt(): Promise<WorkerClient> {
  loading ??= (async () => {
    const { stt } = await currentProfile()
    const worker = new WorkerClient(new Worker(new URL('../workers/stt.worker.ts', import.meta.url), { type: 'module' }))
    try {
      await worker.call('load', { model: stt.model, device: stt.device, dtype: stt.dtype })
    } catch (error) {
      worker.terminate()
      loading = null
      repairPack(stt.pack)
      throw error
    }
    client = worker
    return worker
  })()
  return loading
}

/** 16 kHz mono samples → text. English for the exercises, French for "Je sais pas dire". */
export async function transcribe(samples: Float32Array, language: 'en' | 'fr' = 'en'): Promise<string> {
  const worker = await loadStt()
  const copy = samples.slice()
  const { text } = await worker.call<{ text: string }>('transcribe', { samples: copy, language }, { transfer: [copy.buffer] })
  return text
}

export type Segment = { text: string; start: number; end: number }

/** A long recording (podcast) → pieces of text with their times in seconds. */
export async function transcribeLong(samples: Float32Array): Promise<Segment[]> {
  const worker = await loadStt()
  const copy = samples.slice()
  return worker.call<Segment[]>('transcribeLong', { samples: copy }, { transfer: [copy.buffer] })
}
