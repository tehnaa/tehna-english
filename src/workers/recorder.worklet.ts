// AudioWorklet: copies the microphone samples to the main thread in blocks of 2 048.
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

class RecorderProcessor extends AudioWorkletProcessor {
  buffer = new Float32Array(2048)
  filled = 0

  constructor() {
    super()
    this.port.onmessage = () => {
      this.flush()
      this.port.postMessage('flushed')
    }
  }

  flush() {
    if (this.filled === 0) return
    this.port.postMessage(this.buffer.slice(0, this.filled))
    this.filled = 0
  }

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0]
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.buffer[this.filled++] = channel[i]
        if (this.filled === this.buffer.length) this.flush()
      }
    }
    return true
  }
}

registerProcessor('recorder', RecorderProcessor)
