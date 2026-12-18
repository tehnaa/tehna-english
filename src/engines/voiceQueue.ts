// One sentence at a time for the voice engine. A sentence the learner clicks goes first, the
// sentences prepared ahead wait behind it, and a sentence is never generated twice at once.

export type VoiceJob = { id: string; file: string; text: string; voice: string; speed: number }
/** click: speak(), dropped by the next click; now: another caller that needs the audio; ahead: prefetch. */
export type VoiceKind = 'click' | 'now' | 'ahead'

type Entry = VoiceJob & {
  click: boolean
  now: boolean
  ahead: boolean
  promise: Promise<string>
  resolve: (url: string) => void
  reject: (error: Error) => void
}

export const CANCELLED = 'Phrase annulée'
export const isCancelled = (error: unknown) => error instanceof Error && error.message === CANCELLED

const urgent = (entry: Entry) => entry.click || entry.now

export class VoiceQueue {
  readonly #generate: (job: VoiceJob) => Promise<string>
  readonly #waiting: Entry[] = []
  readonly #entries = new Map<string, Entry>()
  #running = false
  #holds = 0

  constructor(generate: (job: VoiceJob) => Promise<string>) {
    this.#generate = generate
  }

  request(job: VoiceJob, kind: VoiceKind): Promise<string> {
    let entry = this.#entries.get(job.id)
    if (!entry) {
      let resolve!: (url: string) => void
      let reject!: (error: Error) => void
      const promise = new Promise<string>((ok, fail) => {
        resolve = ok
        reject = fail
      })
      promise.catch(() => {})
      entry = { ...job, click: false, now: false, ahead: false, promise, resolve, reject }
      this.#entries.set(job.id, entry)
      this.#waiting.push(entry)
    }
    entry[kind] = true
    void this.#pump()
    return entry.promise
  }

  /** A new click: the sentences clicked before and not started yet are not wanted anymore. */
  dropClicks(): void {
    for (const entry of [...this.#waiting]) {
      entry.click = false
      if (!entry.now && !entry.ahead) this.#cancel(entry)
    }
  }

  /** The screens ahead changed: only these sentences are still worth preparing. */
  keepAhead(ids: Set<string>): void {
    for (const entry of [...this.#waiting]) {
      if (ids.has(entry.id)) continue
      entry.ahead = false
      if (!urgent(entry)) this.#cancel(entry)
    }
  }

  /** No preparation ahead while the task runs (the tutor answers); clicks still go through. */
  async hold<T>(task: Promise<T>): Promise<T> {
    this.#holds++
    try {
      return await task
    } finally {
      this.#holds--
      void this.#pump()
    }
  }

  get pending(): string[] {
    return this.#waiting.map((entry) => entry.id)
  }

  #cancel(entry: Entry): void {
    this.#waiting.splice(this.#waiting.indexOf(entry), 1)
    this.#entries.delete(entry.id)
    entry.reject(new Error(CANCELLED))
  }

  #next(): Entry | undefined {
    const index = this.#waiting.findIndex(urgent)
    if (index >= 0) return this.#waiting.splice(index, 1)[0]
    return this.#holds > 0 ? undefined : this.#waiting.shift()
  }

  async #pump(): Promise<void> {
    if (this.#running) return
    this.#running = true
    try {
      for (let entry = this.#next(); entry; entry = this.#next()) {
        try {
          entry.resolve(await this.#generate(entry))
        } catch (error) {
          entry.reject(error instanceof Error ? error : new Error(String(error)))
        } finally {
          this.#entries.delete(entry.id)
        }
      }
    } finally {
      this.#running = false
    }
  }
}
