export type Probe = {
  isolated: boolean
  webgpu: { vendor: string; architecture: string; description: string; fp16: boolean } | null
}

/** Asks a fresh worker what the model workers will get: threads (isolation) and WebGPU. */
export function probeWorker(): Promise<Probe> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('../workers/probe.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<Probe>) => {
      resolve(event.data)
      worker.terminate()
    }
    worker.onerror = () => {
      resolve({ isolated: false, webgpu: null })
      worker.terminate()
    }
  })
}
