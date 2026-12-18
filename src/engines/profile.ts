import type { PackId } from './models/manifest.ts'

export type Tier = 'low' | 'mid' | 'high'
export type Device = 'webgpu' | 'wasm'

export type EngineProfile = {
  tier: Tier
  /** 'native': the native ONNX Runtime of electron/voice.ts, much faster than WASM on the processor. */
  tts: { pack: PackId; device: Device | 'native'; dtype: 'fp32' }
  stt: { pack: PackId; model: string; device: Device; dtype: 'q8' | Record<string, string> }
  translate: PackId[]
  llm: string
}

/** Ollama model per PC class (section 5). Confirmed against the real tutor prompts in phase 6. */
export const LLM_BY_TIER: Record<Tier, string> = {
  low: 'qwen3:1.7b',
  mid: 'qwen3:4b',
  high: 'qwen3:8b',
}

/**
 * Windows reports a little less than the installed RAM: a 16 GB PC shows about 15.3 GB. A graphics
 * card with 8 GB of video memory also makes a powerful PC (section 5).
 */
export const tierFor = (ramGB: number, vramGB: number | null = null): Tier =>
  ramGB >= 14.5 || (vramGB ?? 0) >= 7.5 ? 'high' : ramGB < 7.5 ? 'low' : 'mid'

const GPU_WHISPER_DTYPE = { encoder_model: 'fp32', decoder_model_merged: 'q4' }

/** Which engines may use the graphics card: some cards garble them (src/engines/gpuCheck.ts). */
export type GpuUse = { tts: boolean; stt: boolean }

export const gpuTts = { pack: 'kokoro-fp32', device: 'webgpu', dtype: 'fp32' } as const
/** fp32 and not q8: on the processor, q8 is twice as slow (measured in December 2026). */
export const cpuTts = { pack: 'kokoro-fp32', device: 'native', dtype: 'fp32' } as const

export function chooseProfile(tier: Tier, webgpu: boolean, llmOverride?: string | null, use: GpuUse = { tts: true, stt: true }): EngineProfile {
  const gpu = webgpu && tier !== 'low'
  const sttGpu = gpu && use.stt
  return {
    tier,
    tts: gpu && use.tts ? { ...gpuTts } : { ...cpuTts },
    stt:
      sttGpu && tier === 'high'
        ? { pack: 'whisper-small-gpu', model: 'onnx-community/whisper-small', device: 'webgpu', dtype: GPU_WHISPER_DTYPE }
        : sttGpu
          ? { pack: 'whisper-base-gpu', model: 'onnx-community/whisper-base', device: 'webgpu', dtype: GPU_WHISPER_DTYPE }
          : { pack: 'whisper-base-q8', model: 'onnx-community/whisper-base', device: 'wasm', dtype: 'q8' },
    translate: ['opus-en-fr', 'opus-fr-en'],
    llm: llmOverride || LLM_BY_TIER[tier],
  }
}

export const packsOf = (profile: EngineProfile): PackId[] => [profile.tts.pack, profile.stt.pack, ...profile.translate]
