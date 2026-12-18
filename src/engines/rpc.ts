// Request/response over postMessage: { id, type, payload } → { id, progress | result | error }.

type Reply = { id: number; progress?: unknown; result?: unknown; error?: string }
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; onProgress?: (progress: unknown) => void }

export class WorkerClient {
  readonly #worker: Worker
  readonly #pending = new Map<number, Pending>()
  #nextId = 1

  constructor(worker: Worker) {
    this.#worker = worker
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const { id, progress, result, error } = event.data
      const pending = this.#pending.get(id)
      if (!pending) return
      if (progress !== undefined) return pending.onProgress?.(progress)
      this.#pending.delete(id)
      if (error !== undefined) pending.reject(new Error(error))
      else pending.resolve(result)
    }
    worker.onerror = (event) => this.#failAll(new Error(event.message || 'Le moteur s’est arrêté'))
  }

  call<T>(
    type: string,
    payload?: unknown,
    options: { onProgress?: (progress: unknown) => void; transfer?: Transferable[] } = {},
  ): Promise<T> {
    const id = this.#nextId++
    return new Promise<T>((resolve, reject) => {
      this.#pending.set(id, { resolve: resolve as (value: unknown) => void, reject, onProgress: options.onProgress })
      this.#worker.postMessage({ id, type, payload }, options.transfer ?? [])
    })
  }

  terminate(): void {
    this.#worker.terminate()
    this.#failAll(new Error('Moteur arrêté'))
  }

  #failAll(error: Error): void {
    for (const pending of this.#pending.values()) pending.reject(error)
    this.#pending.clear()
  }
}
