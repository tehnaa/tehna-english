import { describe, expect, it } from 'vitest'
import { isCancelled, VoiceQueue, type VoiceJob } from '../../src/engines/voiceQueue.ts'

/** A fake engine: each sentence waits until the test finishes it, and the start order is kept. */
function engine() {
  const started: string[] = []
  const finish = new Map<string, () => void>()
  const queue = new VoiceQueue(
    (job: VoiceJob) =>
      new Promise<string>((resolve) => {
        started.push(job.id)
        finish.set(job.id, () => resolve(`media://${job.file}.wav`))
      }),
  )
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  const done = async (id: string) => {
    finish.get(id)?.()
    await tick()
  }
  const job = (id: string): VoiceJob => ({ id, file: id, text: id, voice: 'af_heart', speed: 1 })
  return { queue, started, done, job, tick }
}

describe('voice queue', () => {
  it('plays a click before the sentences prepared ahead, and never makes a sentence twice', async () => {
    const { queue, started, done, job, tick } = engine()
    for (const id of ['a', 'b', 'c']) void queue.request(job(id), 'ahead')
    await tick()
    const clicked = queue.request(job('c'), 'click')
    const other = queue.request(job('z'), 'click')
    await done('a')
    expect(started).toEqual(['a', 'c'])
    await done('c')
    expect(await clicked).toBe('media://c.wav')
    await done('z')
    expect(await other).toBe('media://z.wav')
    await done('b')
    expect(started).toEqual(['a', 'c', 'z', 'b'])
  })

  it('drops an older click not started yet, but keeps what is prepared ahead', async () => {
    const { queue, started, done, job, tick } = engine()
    void queue.request(job('running'), 'click')
    await tick()
    const old = queue.request(job('old'), 'click')
    void queue.request(job('ahead'), 'ahead')
    void queue.request(job('ahead'), 'click')
    queue.dropClicks()
    const fresh = queue.request(job('new'), 'click')
    await expect(old).rejects.toSatisfy(isCancelled)
    await done('running')
    expect(queue.pending).toEqual(['ahead'])
    await done('new')
    expect(await fresh).toBe('media://new.wav')
    await done('ahead')
    expect(started).toEqual(['running', 'new', 'ahead'])
  })

  it('stops preparing the sentences of a screen left behind', async () => {
    const { queue, done, job, tick } = engine()
    void queue.request(job('one'), 'ahead')
    await tick()
    const gone = queue.request(job('two'), 'ahead')
    void queue.request(job('three'), 'ahead')
    void queue.request(job('clicked'), 'click')
    queue.keepAhead(new Set(['three']))
    await expect(gone).rejects.toSatisfy(isCancelled)
    expect(queue.pending).toEqual(['three', 'clicked'])
    await done('one')
  })

  it('waits for the tutor before preparing ahead, but a click still goes through', async () => {
    const { queue, started, done, job, tick } = engine()
    let answer!: () => void
    const tutor = queue.hold(new Promise<void>((resolve) => (answer = resolve)))
    void queue.request(job('ahead'), 'ahead')
    const clicked = queue.request(job('clicked'), 'click')
    await tick()
    expect(started).toEqual(['clicked'])
    await done('clicked')
    await clicked
    expect(started).toEqual(['clicked'])
    answer()
    await tutor
    await tick()
    expect(started).toEqual(['clicked', 'ahead'])
  })
})
