import workletUrl from '../../workers/recorder.worklet.ts?worker&url'
import { useApp } from '../../app/store.ts'
import { chosenMic, listMics } from '../../lib/mics.ts'
import { concatSamples, encodeWav, peak, rms } from './wav.ts'

/** Whisper wants 16 kHz mono: the AudioContext runs at that rate and Chrome resamples the mic. */
export const RECORD_RATE = 16_000

export type RecordedAudio = { samples: Float32Array; wav: Blob; durationMs: number; peak: number }
export type RecordingSession = { stop(): Promise<RecordedAudio>; cancel(): void }
export type MicErrorKind = 'denied' | 'no-device' | 'busy' | 'unknown'

export class MicError extends Error {
  readonly kind: MicErrorKind
  constructor(kind: MicErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

function toMicError(error: unknown): MicError {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return new MicError('denied', name)
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return new MicError('no-device', name)
  if (name === 'NotReadableError' || name === 'AbortError') return new MicError('busy', name)
  return new MicError('unknown', String(error))
}

const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }

/**
 * Opens the microphone chosen in the settings (or `deviceId`). When it is unplugged, Windows'
 * default microphone is used instead, so the learner can always talk.
 */
export async function openMic(deviceId: string | null = useApp.getState().settings.micDeviceId): Promise<MediaStream> {
  if (deviceId) {
    const plugged = chosenMic(listMics(await navigator.mediaDevices.enumerateDevices()), deviceId)
    if (plugged) {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: { ...AUDIO, deviceId: { exact: plugged } } })
      } catch (error) {
        const name = error instanceof DOMException ? error.name : ''
        if (name !== 'NotFoundError' && name !== 'OverconstrainedError') throw error
      }
    }
  }
  return navigator.mediaDevices.getUserMedia({ audio: AUDIO })
}

/** Starts the microphone. `onLevel` receives the loudness (RMS) of each ~0.1 s of sound. */
export async function startRecording(onLevel?: (level: number) => void): Promise<RecordingSession> {
  let stream: MediaStream
  try {
    stream = await openMic()
  } catch (error) {
    throw toMicError(error)
  }

  const context = new AudioContext({ sampleRate: RECORD_RATE })
  const chunks: Float32Array[] = []
  let flushed: () => void = () => {}
  try {
    await context.audioWorklet.addModule(workletUrl)
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop())
    void context.close()
    throw toMicError(error)
  }
  const source = context.createMediaStreamSource(stream)
  const node = new AudioWorkletNode(context, 'recorder')
  node.port.onmessage = (event: MessageEvent<Float32Array | 'flushed'>) => {
    if (event.data === 'flushed') return flushed()
    chunks.push(event.data)
    onLevel?.(rms(event.data))
  }
  source.connect(node).connect(context.destination)

  const release = () => {
    stream.getTracks().forEach((track) => track.stop())
    node.port.onmessage = null
    void context.close()
  }

  return {
    async stop() {
      // Ask the worklet for the samples it still holds, without waiting forever.
      await Promise.race([
        new Promise<void>((resolve) => {
          flushed = resolve
          node.port.postMessage('flush')
        }),
        new Promise((resolve) => setTimeout(resolve, 300)),
      ])
      release()
      const samples = concatSamples(chunks)
      return {
        samples,
        wav: new Blob([encodeWav(samples, RECORD_RATE)], { type: 'audio/wav' }),
        durationMs: (samples.length / RECORD_RATE) * 1000,
        peak: peak(samples),
      }
    },
    cancel: release,
  }
}
