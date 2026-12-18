// Reports what the model workers can use: cross-origin isolation (threads) and a WebGPU adapter.
type Adapter = { info?: { vendor?: string; architecture?: string; description?: string }; features: Set<string> }
const gpu = (navigator as unknown as { gpu?: { requestAdapter(options?: object): Promise<Adapter | null> } }).gpu

const adapter = gpu ? await gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null) : null

export {}

self.postMessage({
  isolated: self.crossOriginIsolated,
  webgpu: adapter
    ? {
        vendor: adapter.info?.vendor ?? '',
        architecture: adapter.info?.architecture ?? '',
        description: adapter.info?.description ?? '',
        fp16: adapter.features.has('shader-f16'),
      }
    : null,
})
