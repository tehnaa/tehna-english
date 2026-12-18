// Choice of the microphone (Réglages and "On teste ton micro"). Pure, covered by tests/unit/mics.test.ts.

export type Mic = { deviceId: string; label: string }

/** The microphones plugged in, without the "default" and "communications" aliases Windows adds. */
export function listMics(devices: Pick<MediaDeviceInfo, 'deviceId' | 'kind' | 'label'>[]): Mic[] {
  return devices
    .filter((device) => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default' && device.deviceId !== 'communications')
    .map((device, i) => ({ deviceId: device.deviceId, label: device.label || `Micro ${i + 1}` }))
}

/** The saved microphone when it is still plugged in; otherwise null, meaning Windows' default one. */
export function chosenMic(mics: Mic[], saved: string | null): string | null {
  return saved && mics.some((mic) => mic.deviceId === saved) ? saved : null
}
