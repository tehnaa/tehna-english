import { useEffect, useState } from 'react'
import { useApp } from '../../app/store.ts'
import { inputClass } from '../../app/ui.tsx'
import { openMic } from '../../engines/audio/recorder.ts'
import { rms } from '../../engines/audio/wav.ts'
import { chosenMic, listMics, type Mic } from '../../lib/mics.ts'

/** The microphones plugged in; their names only show once the microphone is allowed. */
async function pluggedMics(): Promise<Mic[]> {
  let devices = await navigator.mediaDevices.enumerateDevices()
  if (devices.some((device) => device.kind === 'audioinput' && !device.label)) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((track) => track.stop())
      devices = await navigator.mediaDevices.enumerateDevices()
    } catch {
      // Microphone refused: the list keeps generic names, the help of the mic test explains why.
    }
  }
  return listMics(devices)
}

/**
 * Which microphone to use (Réglages and "On teste ton micro"), with a level meter to check that
 * it is the right one. The choice is saved; an unplugged microphone gives way to Windows' default.
 */
export function MicPicker() {
  const saved = useApp((state) => state.settings.micDeviceId)
  const updateSettings = useApp((state) => state.updateSettings)
  const [mics, setMics] = useState<Mic[] | null>(null)
  const [level, setLevel] = useState(0)
  const active = mics ? chosenMic(mics, saved) : saved

  // The list follows the microphones plugged in or out.
  useEffect(() => {
    const refresh = () => void pluggedMics().then(setMics)
    refresh()
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh)
  }, [])

  // Live level of the microphone in use.
  useEffect(() => {
    if (mics === null) return
    let stopped = false
    let frame = 0
    let stream: MediaStream | null = null
    let context: AudioContext | null = null
    void openMic(active)
      .then((opened) => {
        if (stopped) return opened.getTracks().forEach((track) => track.stop())
        stream = opened
        context = new AudioContext()
        const analyser = context.createAnalyser()
        analyser.fftSize = 1024
        context.createMediaStreamSource(opened).connect(analyser)
        const samples = new Float32Array(analyser.fftSize)
        const tick = () => {
          analyser.getFloatTimeDomainData(samples)
          setLevel(rms(samples))
          frame = requestAnimationFrame(tick)
        }
        tick()
      })
      .catch(() => setLevel(0))
    return () => {
      stopped = true
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach((track) => track.stop())
      void context?.close()
    }
  }, [active, mics])

  const percent = Math.min(100, Math.round(level * 400))
  return (
    <div className="space-y-3" data-testid="mic-picker">
      <label className="block">
        <span className="mb-2 block font-semibold">Ton micro</span>
        <select
          className={inputClass}
          value={active ?? ''}
          onChange={(event) => void updateSettings({ micDeviceId: event.target.value || null })}
          aria-label="Ton micro"
        >
          <option value="">Micro par défaut de Windows</option>
          {(mics ?? []).map((mic) => (
            <option key={mic.deviceId} value={mic.deviceId}>
              {mic.label}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-center gap-3">
        <span className="text-ink-2">Parle :</span>
        <div className="h-3 flex-1 overflow-hidden rounded-full bg-line" role="meter" aria-label="Niveau du micro" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} data-testid="mic-meter" data-level={percent}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-75" style={{ width: `${percent}%` }} />
        </div>
      </div>
      {saved && mics && !active ? (
        <p className="rounded-2xl bg-almost px-4 py-2 text-almost-ink" role="status">
          Le micro choisi est débranché : j’utilise le micro par défaut de Windows. Rebranche-le et il revient tout seul.
        </p>
      ) : (
        <p className="text-ink-2">Si la barre bouge quand tu parles, c’est le bon micro.</p>
      )}
    </div>
  )
}
