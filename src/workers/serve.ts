import { env } from '@huggingface/transformers'

type Handler = (payload: never, progress: (value: unknown) => void) => unknown

/** Worker side of src/engines/rpc.ts. Float32Array results are transferred, not copied. */
export function serve(handlers: Record<string, Handler>): void {
  self.onmessage = async (event: MessageEvent<{ id: number; type: string; payload: never }>) => {
    const { id, type, payload } = event.data
    try {
      const handler = handlers[type]
      if (!handler) throw new Error(`Unknown request: ${type}`)
      const result = await handler(payload, (progress) => self.postMessage({ id, progress }))
      const samples = (result as { samples?: unknown } | null)?.samples
      self.postMessage({ id, result }, samples instanceof Float32Array ? [samples.buffer] : [])
    } catch (error) {
      self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
    }
  }
}

/**
 * Models come from userData/models through models://local/, the ONNX runtime from the app itself:
 * nothing is ever fetched from the internet by a worker.
 */
export function setupTransformers(): void {
  env.allowLocalModels = true
  env.allowRemoteModels = false
  env.localModelPath = 'models://local/'
  env.useBrowserCache = false
  env.useWasmCache = false
  const wasm = (env.backends.onnx as { wasm?: { wasmPaths?: unknown } } | undefined)?.wasm
  if (wasm) {
    wasm.wasmPaths = {
      mjs: new URL('/ort/ort-wasm-simd-threaded.asyncify.mjs', self.location.origin).href,
      wasm: new URL('/ort/ort-wasm-simd-threaded.asyncify.wasm', self.location.origin).href,
    }
  }
}
