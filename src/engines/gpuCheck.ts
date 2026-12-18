// The graphics test (first launch, and « Tester la voix »). Some graphics cards garble Kokoro and
// Whisper on WebGPU: the voice turns into noise. Kokoro says three sentences on the card and on the
// processor (same model, same text); Whisper on the card must then understand the processor's clean
// sentences. A garbled engine leaves the card for the processor (src/engines/engines.ts gpuUse).
import { create } from 'zustand'
import { useApp } from '../app/store.ts'
import { compareVoice, wordRecall } from './audio/compare.ts'
import { resample } from './audio/wav.ts'
import { currentProfile, gpuName, useEngines } from './engines.ts'
import { chooseProfile, gpuTts, packsOf } from './profile.ts'
import { WorkerClient } from './rpc.ts'

const SENTENCES = ['Hello, how are you today?', 'I would like a cup of coffee, please.', 'The train leaves at seven in the morning.']
const VOICE = 'af_heart'
const TIMEOUT_MS = 120_000

export type GpuCheckReport = { tts: boolean; stt: boolean | null; detail: string }

type Audio = { samples: Float32Array; rate: number }

function withTimeout<T>(promise: Promise<T>, what: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${what} : trop long`)), TIMEOUT_MS)),
  ])
}

const ttsWorker = () => new WorkerClient(new Worker(new URL('../workers/tts.worker.ts', import.meta.url), { type: 'module' }))
const sttWorker = () => new WorkerClient(new Worker(new URL('../workers/stt.worker.ts', import.meta.url), { type: 'module' }))

/** Kokoro fp32 on one device: the three sentences, or the error that stopped it. */
async function render(device: 'webgpu' | 'wasm'): Promise<Audio[] | Error> {
  const worker = ttsWorker()
  try {
    await withTimeout(worker.call('load', { device, dtype: gpuTts.dtype }), `voix ${device}`)
    const out: Audio[] = []
    for (const text of SENTENCES) out.push(await withTimeout(worker.call<Audio>('speak', { text, voice: VOICE, speed: 1 }), `voix ${device}`))
    return out
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error))
  } finally {
    worker.terminate()
  }
}

/** Tests: the card plays a hiss where the voice should be. */
const garble = (samples: Float32Array) => Float32Array.from(samples, (x, i) => Math.abs(x) * Math.sin(i * 1.7) * 3)

async function checkVoice(fake: boolean): Promise<{ ok: boolean; detail: string; reference: Audio[] | null }> {
  const card = await render('webgpu')
  const cpu = await render('wasm')
  const reference = cpu instanceof Error ? null : cpu
  if (card instanceof Error) return { ok: false, detail: `voix sur la carte impossible (${card.message})`, reference }
  const verdicts = card.map((audio, i) =>
    compareVoice(reference?.[i].samples ?? null, fake ? garble(audio.samples) : audio.samples, audio.rate),
  )
  return {
    ok: verdicts.every((verdict) => verdict.ok),
    detail: `voix ${verdicts.map((verdict) => `${verdict.ok ? 'OK' : 'KO'} (${verdict.reason})`).join(', ')}`,
    reference,
  }
}

async function checkListening(reference: Audio[], fake: boolean): Promise<{ ok: boolean | null; detail: string }> {
  const { profile } = useEngines.getState()
  if (!profile) return { ok: null, detail: 'écoute non testée' }
  // The listening this PC would use on the card, even when it already runs on the processor.
  const { stt } = chooseProfile(profile.tier, true)
  const packs = (await window.tehna?.models.status()) ?? []
  if (packs.find((pack) => pack.id === stt.pack)?.state !== 'ready') return { ok: null, detail: 'écoute non testée (modèle absent)' }
  const worker = sttWorker()
  try {
    await withTimeout(worker.call('load', { model: stt.model, device: stt.device, dtype: stt.dtype }), 'écoute')
    const scores: number[] = []
    for (const [i, audio] of reference.entries()) {
      const samples = resample(audio.samples, audio.rate, 16_000)
      const { text } = await withTimeout(worker.call<{ text: string }>('transcribe', { samples, language: 'en' }, { transfer: [samples.buffer] }), 'écoute')
      scores.push(wordRecall(SENTENCES[i], fake ? '!!!!' : text))
    }
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length
    return { ok: mean >= 0.6, detail: `écoute ${Math.round(mean * 100)} % des mots` }
  } catch (error) {
    return { ok: false, detail: `écoute sur la carte impossible (${error instanceof Error ? error.message : String(error)})` }
  } finally {
    worker.terminate()
  }
}

async function run(): Promise<GpuCheckReport | null> {
  const api = window.tehna
  const before = await currentProfile()
  const { probe } = useEngines.getState()
  const gpu = gpuName(probe)
  if (!api || !gpu || before.tier === 'low') return null
  // Both renders use the voice in fp32 (the card's model): without it, nothing can be compared.
  const packs = await api.models.status()
  if (packs.find((pack) => pack.id === gpuTts.pack)?.state !== 'ready') return null
  const fake = (await api.info()).fakeGpuNoise
  const voice = await checkVoice(fake)
  const listening = voice.reference ? await checkListening(voice.reference, fake) : { ok: null, detail: 'écoute non testée (pas de référence)' }
  const report: GpuCheckReport = { tts: voice.ok, stt: listening.ok, detail: `${gpu} : ${voice.detail} ; ${listening.detail}` }
  api.log(report.tts && report.stt !== false ? 'info' : 'warn', 'gpu-check', report.detail)

  await useApp.getState().updateSettings({ gpuCheck: { gpu, tts: report.tts, stt: report.stt, at: Date.now() } })
  const after = await useEngines.getState().init()
  if (after.tts.device !== before.tts.device) await api.audioCache.clear()
  // The processor needs its own models (the voice in q8, Whisper base): they download now.
  await api.models.download(packsOf(after))
  return report
}

/** Is the graphics test running now? (the screens show it) */
export const useGpuCheckRunning = create<{ running: boolean }>()(() => ({ running: false }))

let running: Promise<GpuCheckReport | null> | null = null

/** Runs the graphics test once at a time; null when this PC has no card to test. */
export function runGpuCheck(): Promise<GpuCheckReport | null> {
  if (!running) {
    useGpuCheckRunning.setState({ running: true })
    running = run().finally(() => {
      running = null
      useGpuCheckRunning.setState({ running: false })
    })
  }
  return running
}
