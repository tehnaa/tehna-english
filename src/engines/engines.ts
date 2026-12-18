import { create } from 'zustand'
import type { Hardware, PackStatus } from '../../preload/api.ts'
import { useApp } from '../app/store.ts'
import type { Settings } from '../data/settings.ts'
import { pcInfo } from '../lib/pcInfo.ts'
import { probeWorker, type Probe } from './isolation.ts'
import type { PackId } from './models/manifest.ts'
import { chooseProfile, packsOf, tierFor, type EngineProfile, type GpuUse } from './profile.ts'

type EnginesState = {
  hardware: Hardware | null
  probe: Probe | null
  profile: EngineProfile | null
  /** Detects the PC once and picks the models (section 5), honouring the tier chosen in the settings. */
  init(): Promise<EngineProfile>
}

/** The graphics card WebGPU gives the workers, as the graphics test remembers it. */
export const gpuName = (probe: Probe | null): string | null =>
  probe?.webgpu ? [probe.webgpu.vendor, probe.webgpu.description || probe.webgpu.architecture].filter(Boolean).join(' ') || 'WebGPU' : null

/** The graphics test result for this very card, or null when it has not been tested. */
export const gpuCheckFor = (settings: Settings, probe: Probe | null) => {
  const check = settings.gpuCheck
  return check && check.gpu === gpuName(probe) ? check : null
}

/** The learner's choice wins; in auto, an engine leaves the card once the test found it garbled. */
export function gpuUse(settings: Settings, probe: Probe | null): GpuUse {
  if (settings.engineDevice === 'wasm') return { tts: false, stt: false }
  if (settings.engineDevice === 'webgpu') return { tts: true, stt: true }
  const check = gpuCheckFor(settings, probe)
  return { tts: check?.tts ?? true, stt: check?.stt ?? true }
}

export const useEngines = create<EnginesState>()((set) => ({
  hardware: null,
  probe: null,
  profile: null,
  async init() {
    const [hardware, probe] = await Promise.all([window.tehna?.system.hardware() ?? null, probeWorker()])
    const settings = useApp.getState().settings
    const { engineTier, llmModel } = settings
    const tier = engineTier === 'auto' ? tierFor(hardware?.ramGB ?? 8, hardware?.vramGB ?? null) : engineTier
    const profile = chooseProfile(tier, probe.webgpu !== null, llmModel, gpuUse(settings, probe))
    set({ hardware, probe, profile })
    return profile
  },
}))

let pending: Promise<EngineProfile> | null = null

export function currentProfile(): Promise<EngineProfile> {
  const { profile } = useEngines.getState()
  if (profile) return Promise.resolve(profile)
  pending ??= useEngines
    .getState()
    .init()
    .finally(() => {
      pending = null
    })
  return pending
}

/** Calls `reset` whenever the chosen models change, so the engine reloads with the new ones. */
export function onProfileChange(reset: () => void): void {
  useEngines.subscribe((state, previous) => {
    if (previous.profile && state.profile !== previous.profile) reset()
  })
}

/** In auto, a voice or listening running on a card that was never tested waits for the test. */
export function needsGpuCheck(): boolean {
  const { profile, probe } = useEngines.getState()
  const settings = useApp.getState().settings
  if (!profile || settings.engineDevice !== 'auto') return false
  return (profile.tts.device === 'webgpu' || profile.stt.device === 'webgpu') && !gpuCheckFor(settings, probe)
}

/** Voice, listening and translation are all on the disk (the lessons need them). */
export const packsReady = (profile: EngineProfile, packs: PackStatus[]) =>
  packsOf(profile).every((id) => packs.find((pack) => pack.id === id)?.state === 'ready')

const repaired = new Set<PackId>()

/** A model that does not load gets its hashes checked once per session; a damaged file comes again. */
export function repairPack(id: PackId): void {
  if (repaired.has(id)) return
  repaired.add(id)
  void window.tehna?.models.verify([id]).then((damaged) => {
    if (damaged) window.tehna?.log('warn', 'models', `${id} abîmé, téléchargé à nouveau`)
  })
}

/** The text of « Copier les infos de mon PC » (src/lib/pcInfo.ts says what goes in, and what never does). */
/** Speed of the last sentence (src/engines/tts.ts): generation time / sentence duration. */
let voiceSpeed: { engine: string; ratio: number } | null = null
export const noteVoiceSpeed = (speed: { engine: string; ratio: number }) => {
  voiceSpeed = speed
}

export async function pcInfoText(): Promise<string> {
  const api = window.tehna
  const profile = await currentProfile()
  const { hardware, probe } = useEngines.getState()
  const [app, ollama] = await Promise.all([api?.info() ?? null, api?.ollama.status().catch(() => null) ?? null])
  return pcInfo({ app, hardware, probe, gpu: gpuName(probe), profile, settings: useApp.getState().settings, ollama, voiceSpeed })
}
