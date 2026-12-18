// The contract between the preload bridge and the interface (types only).
import type { PackId } from '../src/engines/models/manifest.ts'

export type LogLevel = 'info' | 'warn' | 'error'

export type AppInfo = {
  version: string
  electron: string
  chrome: string
  node: string
  platform: string
  arch: string
  /** Windows version number (10.0.x): no name, no path. */
  os: string
  userData: string
  packaged: boolean
  /** TEHNA_FAKE_ENGINES=1 (tests): no real voice, answers typed, expected answers exposed. */
  testMode: boolean
  /** TEHNA_FAKE_GPU_NOISE=1 (tests): the graphics card acts as if it garbled the voice and listening. */
  fakeGpuNoise: boolean
}

/** Folders of userData that the interface may write to and read back through media://local/. */
export type MediaFolder = 'recordings' | 'audio-cache' | 'voice-notes' | 'podcasts'

export type Hardware = { ramGB: number; vramGB: number | null; cpu: string; threads: number; freeDiskBytes: number }

export type PackStatus = {
  id: PackId
  label: string
  total: number
  done: number
  state: 'ready' | 'downloading' | 'queued' | 'missing' | 'error'
  error: string | null
}

export type OllamaStatus = { installed: boolean; running: boolean; version: string | null; models: string[] }
export type PullProgress = { model: string; status: string; completed: number; total: number }
/** Installing Ollama: download (bytes), then check the signature, install, start. */
export type InstallProgress = { phase: 'download' | 'check' | 'install' | 'start'; done: number; total: number }
export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }
export type ChatRequest = { id: string; model: string; messages: ChatMessage[]; temperature: number }
export type ChatResult = { text: string; firstTokenMs: number | null; totalMs: number }
export type JsonRequest = { model: string; messages: ChatMessage[]; temperature: number; format: unknown }

export type EpisodeRequest = { level: 'A0' | 'A1' | 'A2' | 'B1' | 'B2'; skip: string[] }
export type Episode = { source: string; title: string; episodeUrl: string; file: string }

export type ReminderConfig = { enabled: boolean; times: string[]; doneOn: string | null; startAtLogin: boolean; goalMin: number }

export type TehnaApi = {
  info(): Promise<AppInfo>
  log(level: LogLevel, scope: string, message: string): void
  files: {
    /** Writes userData/<folder>/<name> and returns its media://local/ URL. */
    write(folder: MediaFolder, name: string, data: ArrayBuffer): Promise<string>
  }
  audioCache: {
    /** media:// URL of a cached sentence (key = sha256 hex), or null. */
    get(key: string): Promise<string | null>
    /** Deletes every cached sentence (the voice changed method). */
    clear(): Promise<void>
  }
  /** Kokoro fp32 on the native ONNX Runtime (electron/voice.ts), for the processor. */
  voice: {
    /** Starts the engine and loads the model; rejects when it cannot run on this PC. */
    load(): Promise<void>
    speak(request: { text: string; voice: string; speed: number }): Promise<{ samples: Float32Array; rate: number }>
    /** Stops the engine and frees its memory (the voice moves to the graphics card). */
    stop(): Promise<void>
  }
  backup: {
    /** Time of the newest automatic backup (epoch ms), or null. */
    lastAuto(): Promise<number | null>
    writeAuto(json: string): Promise<string>
    /** Opens a save dialog; null when the learner cancels. */
    exportTo(json: string): Promise<string | null>
    /** Opens a file dialog and returns the file's text; null when the learner cancels. */
    importFrom(): Promise<string | null>
  }
  models: {
    status(): Promise<PackStatus[]>
    download(ids: PackId[]): Promise<PackStatus[]>
    /** Deletes the packs' files and downloads them again (a damaged model). */
    redownload(ids: PackId[]): Promise<PackStatus[]>
    /** Checks the hashes; a damaged file is deleted and downloaded again. True when one was damaged. */
    verify(ids: PackId[]): Promise<boolean>
    onProgress(listener: (status: PackStatus) => void): () => void
  }
  ollama: {
    status(): Promise<OllamaStatus>
    start(): Promise<boolean>
    pull(model: string): Promise<boolean>
    onPullProgress(listener: (progress: PullProgress) => void): () => void
    chat(request: ChatRequest): Promise<ChatResult>
    onChunk(listener: (chunk: { id: string; delta: string }) => void): () => void
    abort(id: string): Promise<void>
    json(request: JsonRequest): Promise<string>
    openDownloadPage(): Promise<void>
    /** Downloads the official installer, checks its signature, installs and starts Ollama. */
    install(): Promise<void>
    onInstallProgress(listener: (progress: InstallProgress) => void): () => void
  }
  series: {
    /** Remembers a video the learner picked and returns its id (played at media://local/series/<id>). */
    register(file: File): Promise<string>
    /** Is the video still on the disk? (a kept line replays its clip only then) */
    exists(id: string): Promise<boolean>
  }
  podcasts: {
    /** Downloads the start of a new episode (skipping `skip`) and returns its media:// address. */
    fetchEpisode(request: EpisodeRequest): Promise<Episode>
  }
  reminders: {
    /** Settings and the day of the last session; the main process shows the notifications. */
    configure(config: ReminderConfig): Promise<void>
  }
  system: {
    hardware(): Promise<Hardware>
    copyText(text: string): Promise<void>
  }
}
