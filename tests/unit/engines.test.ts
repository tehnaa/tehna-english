import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { cacheToPrune, ndjson } from '../../electron/shared.ts'
import { resample } from '../../src/engines/audio/wav.ts'
import { chatJson, type JsonTransport } from '../../src/engines/llm.ts'
import { PACK_IDS, PACKS, packBytes } from '../../src/engines/models/manifest.ts'
import { chooseProfile, packsOf, tierFor } from '../../src/engines/profile.ts'
import { ALL_VOICES, EAR_VOICES, PERSONAS } from '../../src/engines/voices.ts'
import { pcInfo } from '../../src/lib/pcInfo.ts'
import type { AppInfo } from '../../preload/api.ts'

describe('profile', () => {
  it('maps the RAM to the three classes of section 5', () => {
    expect(tierFor(3.8)).toBe('low')
    expect(tierFor(7.7)).toBe('mid')
    expect(tierFor(15.3)).toBe('high')
    expect(tierFor(31.9)).toBe('high')
    // A card with 8 GB of video memory makes a powerful PC, even with less RAM.
    expect(tierFor(7.7, 7.96)).toBe('high')
    expect(tierFor(7.7, 4)).toBe('mid')
  })

  it('uses WebGPU and the bigger models only when the PC can take them', () => {
    const high = chooseProfile('high', true)
    expect([high.tts.pack, high.stt.pack, high.llm]).toEqual(['kokoro-fp32', 'whisper-small-gpu', 'qwen3:8b'])
    const highNoGpu = chooseProfile('high', false)
    expect([highNoGpu.tts.device, highNoGpu.stt.pack]).toEqual(['native', 'whisper-base-q8'])
    const low = chooseProfile('low', true)
    expect([low.tts.device, low.stt.pack, low.llm]).toEqual(['native', 'whisper-base-q8', 'qwen3:1.7b'])
    expect(chooseProfile('mid', true, 'gemma4:e4b').llm).toBe('gemma4:e4b')
    expect(packsOf(low)).toEqual(['kokoro-fp32', 'whisper-base-q8', 'opus-en-fr', 'opus-fr-en'])
  })

  it('moves only the garbled engine to the processor, with the processor models', () => {
    const noVoice = chooseProfile('high', true, null, { tts: false, stt: true })
    expect([noVoice.tts, noVoice.stt.pack]).toEqual([{ pack: 'kokoro-fp32', device: 'native', dtype: 'fp32' }, 'whisper-small-gpu'])
    const noEar = chooseProfile('mid', true, null, { tts: true, stt: false })
    expect([noEar.tts.device, noEar.stt.pack, noEar.stt.device]).toEqual(['webgpu', 'whisper-base-q8', 'wasm'])
  })
})

describe('« Copier les infos de mon PC »', () => {
  it('describes the PC and the engines, and nothing personal', () => {
    const app: AppInfo = {
      version: '1.0.0',
      electron: '45.1.0',
      chrome: '150.0',
      node: '24',
      platform: 'win32',
      arch: 'x64',
      os: '10.0.26100',
      userData: String.raw`C:\Users\Jean.Dupont\AppData\Roaming\Tehna English`,
      packaged: true,
      testMode: false,
      fakeGpuNoise: false,
    }
    const gpu = 'intel Intel(R) Iris(R) Xe Graphics'
    const text = pcInfo({
      app,
      hardware: { ramGB: 15.7, vramGB: 2, cpu: '11th Gen Intel(R) Core(TM) i5-1135G7', threads: 8, freeDiskBytes: 120 * 1024 ** 3 },
      probe: { isolated: true, webgpu: { vendor: 'intel', architecture: 'gen-12lp', description: 'Intel(R) Iris(R) Xe Graphics', fp16: true } },
      gpu,
      profile: chooseProfile('high', true, null, { tts: false, stt: true }),
      settings: { engineTier: 'auto', engineDevice: 'auto', gpuCheck: { gpu, tts: false, stt: true, at: Date.UTC(2026, 11, 17, 12) } },
      ollama: { installed: true, running: true, version: '0.40.23', models: ['qwen3:8b'] },
      voiceSpeed: { engine: 'native', ratio: 0.243 },
    })
    for (const expected of ['Tehna English 1.0.0', 'Windows 10.0.26100', '16 Go de RAM', 'Iris(R) Xe', 'Voix : kokoro-fp32 sur processeur (moteur natif)', 'Vitesse de la voix : 0,24 × la durée de la phrase, moteur natif', 'voix déformée, écoute OK', 'Ollama : lancé (0.40.23)'])
      expect(text).toContain(expected)
    for (const personal of ['Jean', 'Dupont', 'Users', 'AppData', String.fromCharCode(92), '@']) expect(text).not.toContain(personal)
  })
})

describe('manifest and voices', () => {
  it('pins every pack to a revision with real file sizes', () => {
    for (const id of PACK_IDS) {
      expect(PACKS[id].revision).toMatch(/^[0-9a-f]{40}$/)
      expect(PACKS[id].files.every((file) => file.size > 0)).toBe(true)
    }
    expect(packBytes('whisper-small-gpu')).toBeGreaterThan(5e8)
  })

  it('gives every character a shipped voice and the ear training at least six voices', () => {
    for (const persona of Object.values(PERSONAS)) expect(ALL_VOICES).toContain(persona.voice)
    expect(new Set(EAR_VOICES).size).toBeGreaterThanOrEqual(6)
  })
})

describe('ndjson', () => {
  it('rebuilds lines cut anywhere between chunks', async () => {
    const text = '{"a":1}\n{"b":"é"}\n\n{"c":3}'
    const bytes = new TextEncoder().encode(text)
    const chunks = [bytes.subarray(0, 3), bytes.subarray(3, 13), bytes.subarray(13)]
    const lines = []
    for await (const line of ndjson((async function* () { yield* chunks })())) lines.push(line)
    expect(lines).toEqual([{ a: 1 }, { b: 'é' }, { c: 3 }])
  })
})

describe('audio cache', () => {
  it('deletes the oldest files until the cache is back under 90 % of the limit', () => {
    const files = [
      { name: 'new.wav', size: 400, mtimeMs: 3 },
      { name: 'old.wav', size: 400, mtimeMs: 1 },
      { name: 'mid.wav', size: 400, mtimeMs: 2 },
    ]
    expect(cacheToPrune(files, 1000)).toEqual(['old.wav'])
    expect(cacheToPrune(files, 2000)).toEqual([])
  })

  it('resamples 24 kHz speech to 16 kHz', () => {
    const out = resample(Float32Array.from({ length: 2400 }, (_, i) => i), 24_000, 16_000)
    expect(out.length).toBe(1600)
    expect(out[3]).toBeCloseTo(4.5)
  })
})

describe('chatJson', () => {
  const schema = z.object({ en: z.string(), fr: z.string() })
  const scripted = (...answers: (string | Error)[]) => {
    const calls: number[] = []
    const transport: JsonTransport = async (request) => {
      calls.push(request.messages.length)
      const answer = answers.shift()
      if (answer instanceof Error) throw answer
      return answer ?? ''
    }
    return { transport, calls }
  }

  it('returns valid JSON straight away', async () => {
    const { transport } = scripted('{"en":"Hi!","fr":"Salut !"}')
    expect(await chatJson([{ role: 'user', content: 'x' }], schema, { transport, model: 'test' })).toEqual({ en: 'Hi!', fr: 'Salut !' })
  })

  it('retries once with a stricter instruction', async () => {
    const { transport, calls } = scripted('{"en":"Hi!"}', '{"en":"Hi!","fr":"Salut !"}')
    expect(await chatJson([{ role: 'user', content: 'x' }], schema, { transport, model: 'test' })).toEqual({ en: 'Hi!', fr: 'Salut !' })
    expect(calls).toEqual([1, 2])
  })

  it('gives up with null after two bad answers, without throwing', async () => {
    const { transport } = scripted('pas du json', new Error('Ollama is down'))
    expect(await chatJson([{ role: 'user', content: 'x' }], schema, { transport, model: 'test' })).toBeNull()
  })
})
