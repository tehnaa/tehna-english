import { describe, expect, it } from 'vitest'
import { concatSamples, decodeWav, encodeWav, peak, rms } from '../../src/engines/audio/wav.ts'

const tone = (seconds: number, rate: number, amplitude = 0.5) =>
  Float32Array.from({ length: seconds * rate }, (_, i) => amplitude * Math.sin((2 * Math.PI * 440 * i) / rate))

describe('wav', () => {
  it('writes a valid 16 kHz mono PCM header and reads the samples back', () => {
    const samples = tone(1, 16000)
    const buffer = encodeWav(samples, 16000)
    const view = new DataView(buffer)
    expect(buffer.byteLength).toBe(44 + 16000 * 2)
    expect(String.fromCharCode(...new Uint8Array(buffer, 0, 4))).toBe('RIFF')
    expect(view.getUint32(24, true)).toBe(16000)
    expect(view.getUint16(22, true)).toBe(1)
    const decoded = decodeWav(buffer)
    expect(decoded.sampleRate).toBe(16000)
    expect(decoded.samples.length).toBe(16000)
    expect(Math.abs(decoded.samples[100] - samples[100])).toBeLessThan(1e-3)
  })

  it('clips instead of wrapping around', () => {
    const decoded = decodeWav(encodeWav(Float32Array.from([2, -2]), 8000))
    expect(decoded.samples[0]).toBeCloseTo(1, 3)
    expect(decoded.samples[1]).toBe(-1)
  })

  it('measures loudness and joins chunks', () => {
    expect(rms(tone(1, 8000, 1))).toBeCloseTo(Math.SQRT1_2, 2)
    expect(peak(Float32Array.from([0.1, -0.7, 0.3]))).toBeCloseTo(0.7)
    expect(rms(new Float32Array(0))).toBe(0)
    expect(Array.from(concatSamples([Float32Array.from([1]), Float32Array.from([2, 3])]))).toEqual([1, 2, 3])
  })

  it('refuses files that are not WAV', () => {
    expect(() => decodeWav(new ArrayBuffer(64))).toThrow('Not a WAV file')
  })
})
