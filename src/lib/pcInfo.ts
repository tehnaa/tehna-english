// « Copier les infos de mon PC »: what a tester sends when something goes wrong. Only the machine
// and the engines: no user name, no computer name, no path, no e-mail. Every field is picked by
// hand below, so nothing else from AppInfo (its userData path) can slip in.
import type { AppInfo, Hardware, OllamaStatus } from '../../preload/api.ts'
import type { Settings } from '../data/settings.ts'
import type { Probe } from '../engines/isolation.ts'
import type { EngineProfile } from '../engines/profile.ts'

export type PcInfoInput = {
  app: Pick<AppInfo, 'version' | 'electron' | 'chrome' | 'os' | 'arch'> | null
  hardware: Hardware | null
  probe: Probe | null
  gpu: string | null
  profile: EngineProfile | null
  settings: Pick<Settings, 'engineTier' | 'engineDevice' | 'gpuCheck'>
  ollama: OllamaStatus | null
  /** The last sentence: generation time / sentence duration, and the engine that made it. */
  voiceSpeed: { engine: string; ratio: number } | null
}

const gb = (value: number) => `${Math.round(value)} Go`
const where = (device: string) => (device === 'webgpu' ? 'carte graphique' : device === 'native' ? 'processeur (moteur natif)' : 'processeur')
const ENGINE: Record<string, string> = { native: 'moteur natif', webgpu: 'carte graphique', wasm: 'processeur en WASM' }
const yesNo = (value: boolean | null) => (value === null ? 'pas testée' : value ? 'OK' : 'déformée')

export function pcInfo({ app, hardware, probe, gpu, profile, settings, ollama, voiceSpeed }: PcInfoInput): string {
  const check = settings.gpuCheck && settings.gpuCheck.gpu === gpu ? settings.gpuCheck : null
  return [
    app ? `Tehna English ${app.version} (Electron ${app.electron}, Chrome ${app.chrome})` : 'Tehna English',
    app ? `Windows ${app.os} (${app.arch})` : null,
    hardware ? `Mémoire : ${gb(hardware.ramGB)} de RAM, ${gb(hardware.freeDiskBytes / 1024 ** 3)} libres sur le disque` : null,
    hardware ? `Processeur : ${hardware.cpu} (${hardware.threads} threads)` : null,
    gpu
      ? `Carte graphique : ${gpu}${hardware?.vramGB ? `, ${gb(hardware.vramGB)} de mémoire vidéo` : ''}, fp16 ${probe?.webgpu?.fp16 ? 'oui' : 'non'}`
      : 'Carte graphique : pas de WebGPU',
    `Calcul sur plusieurs cœurs : ${probe?.isolated ? 'oui' : 'non'}`,
    profile ? `Classe du PC : ${profile.tier} (réglage ${settings.engineTier})` : null,
    `Carte ou processeur : ${settings.engineDevice}`,
    profile ? `Voix : ${profile.tts.pack} sur ${where(profile.tts.device)}` : null,
    voiceSpeed
      ? `Vitesse de la voix : ${voiceSpeed.ratio.toFixed(2).replace('.', ',')} × la durée de la phrase, ${ENGINE[voiceSpeed.engine] ?? voiceSpeed.engine}`
      : 'Vitesse de la voix : pas encore mesurée',
    profile ? `Écoute : ${profile.stt.pack} sur ${where(profile.stt.device)}` : null,
    check
      ? `Test de la carte : voix ${yesNo(check.tts)}, écoute ${yesNo(check.stt)} (${new Date(check.at).toLocaleDateString('fr-FR')})`
      : 'Test de la carte : pas fait',
    profile ? `Prof : ${profile.llm}` : null,
    ollama ? `Ollama : ${ollama.running ? `lancé (${ollama.version})` : ollama.installed ? 'installé mais éteint' : 'pas installé'}` : null,
  ]
    .filter((line) => line !== null)
    .join('\n')
}
