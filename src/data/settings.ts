import { z } from 'zod'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

/** Every field falls back to its default when the stored value is missing or broken. */
export const settingsSchema = z.object({
  theme: z.enum(['light', 'dark']).catch('light'),
  textSize: z.enum(['normal', 'large', 'xlarge']).catch('normal'),
  voiceAccent: z.enum(['us', 'gb']).catch('us'),
  voiceGender: z.enum(['f', 'm']).catch('f'),
  voiceSpeed: z.number().min(0.7).max(1.1).catch(1),
  remindersEnabled: z.boolean().catch(false),
  reminderFirst: time.catch('19:00'),
  reminderSecond: time.catch('21:30'),
  launchAtStartup: z.boolean().catch(false),
  engineTier: z.enum(['auto', 'low', 'mid', 'high']).catch('auto'),
  llmModel: z.string().min(1).nullable().catch(null),
  handsFree: z.boolean().catch(false),
  /** The microphone chosen by the learner (deviceId), or null for Windows' default one. */
  micDeviceId: z.string().min(1).nullable().catch(null),
  /** Voice and listening on the graphics card or the processor; auto follows the graphics test. */
  engineDevice: z.enum(['auto', 'webgpu', 'wasm']).catch('auto'),
  /**
   * The graphics test of this PC (src/engines/gpuCheck.ts): some cards garble Kokoro or Whisper on
   * WebGPU. `gpu` names the card tested, so another card is tested again.
   */
  gpuCheck: z
    .object({ gpu: z.string(), tts: z.boolean(), stt: z.boolean().nullable(), at: z.number() })
    .nullable()
    .catch(null),
})

export type Settings = z.infer<typeof settingsSchema>

export const defaultSettings: Settings = settingsSchema.parse({})

export const TEXT_SIZES: Record<Settings['textSize'], string> = {
  normal: '17px',
  large: '19px',
  xlarge: '21px',
}
