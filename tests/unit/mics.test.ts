import { describe, expect, test } from 'vitest'
import { chosenMic, listMics } from '../../src/lib/mics.ts'

const devices = [
  { deviceId: 'default', kind: 'audioinput' as const, label: 'Par défaut - Micro (Realtek)' },
  { deviceId: 'communications', kind: 'audioinput' as const, label: 'Communications - Micro (Realtek)' },
  { deviceId: 'realtek-1', kind: 'audioinput' as const, label: 'Micro (Realtek)' },
  { deviceId: 'usb-2', kind: 'audioinput' as const, label: 'Casque USB' },
  { deviceId: 'speakers', kind: 'audiooutput' as const, label: 'Haut-parleurs' },
]

describe('choice of the microphone', () => {
  test('the list holds the real microphones, not the Windows aliases nor the speakers', () => {
    expect(listMics(devices)).toEqual([
      { deviceId: 'realtek-1', label: 'Micro (Realtek)' },
      { deviceId: 'usb-2', label: 'Casque USB' },
    ])
  })

  test('names are hidden until the microphone is allowed: generic names instead', () => {
    expect(listMics([{ deviceId: 'abc', kind: 'audioinput', label: '' }])).toEqual([{ deviceId: 'abc', label: 'Micro 1' }])
  })

  test('the saved microphone is used while plugged; unplugged, Windows default takes over', () => {
    const mics = listMics(devices)
    expect(chosenMic(mics, 'usb-2')).toBe('usb-2')
    expect(chosenMic(mics, 'unplugged-headset')).toBeNull()
    expect(chosenMic(mics, null)).toBeNull()
  })
})
