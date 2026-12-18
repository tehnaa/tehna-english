// Small success sounds (section 11): a short chime for a step, a longer one for a new percent.
export function playSuccess(big = false): void {
  try {
    const context = new AudioContext()
    const gain = context.createGain()
    gain.connect(context.destination)
    const notes = big ? [523, 659, 784, 1047] : [659, 880]
    notes.forEach((frequency, i) => {
      const osc = context.createOscillator()
      osc.type = 'triangle'
      osc.frequency.value = frequency
      osc.connect(gain)
      const start = context.currentTime + i * 0.12
      gain.gain.setValueAtTime(0.18, start)
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.4)
      osc.start(start)
      osc.stop(start + 0.42)
    })
    window.setTimeout(() => void context.close(), 1500)
  } catch {
    // No audio output: the visual celebration is enough.
  }
}
