import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { downloadFile, sha256File } from '../../electron/download.ts'

const payload = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251))
const dir = mkdtempSync(join(process.cwd(), 'node_modules', '.tmp-download-'))
let server: Server
let base = ''
let mode: 'cut-once' | 'no-range' | 'normal' = 'normal'
let cut = false
const ranges: (string | undefined)[] = []

beforeAll(async () => {
  server = createServer((request, response) => {
    ranges.push(request.headers.range)
    const start = mode !== 'no-range' && request.headers.range ? Number(/bytes=(\d+)-/.exec(request.headers.range)?.[1]) : 0
    response.writeHead(start ? 206 : 200, { 'Content-Length': payload.length - start })
    if (mode === 'cut-once' && !cut) {
      // Sends a third of the file, then the connection drops.
      cut = true
      response.write(payload.subarray(start, 100_000))
      setTimeout(() => response.destroy(), 20)
      return
    }
    response.end(payload.subarray(start))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => {
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

const options = { attempts: 3, backoffMs: 10 }

describe('downloadFile', () => {
  it('resumes an interrupted download with a Range request and checks the size', async () => {
    mode = 'cut-once'
    ranges.length = 0
    const target = join(dir, 'a', 'model.onnx')
    let bytes = 0
    await downloadFile(fetch, `${base}/model`, target, payload.length, (n) => (bytes += n), options)
    expect(readFileSync(target).equals(payload)).toBe(true)
    expect(existsSync(`${target}.part`)).toBe(false)
    expect(ranges[0]).toBeUndefined()
    expect(ranges.at(-1)).toMatch(/^bytes=\d+-$/)
    expect(bytes).toBe(payload.length)
  })

  it('starts over when the server ignores the range', async () => {
    mode = 'no-range'
    const target = join(dir, 'b.onnx')
    writeFileSync(`${target}.part`, payload.subarray(0, 5000))
    await downloadFile(fetch, `${base}/model`, target, payload.length, undefined, options)
    expect(readFileSync(target).equals(payload)).toBe(true)
  })

  it('does nothing when the file is already complete, and fails on a wrong size', async () => {
    mode = 'normal'
    const target = join(dir, 'c.onnx')
    writeFileSync(target, payload)
    ranges.length = 0
    await downloadFile(fetch, `${base}/model`, target, payload.length, undefined, options)
    expect(ranges).toHaveLength(0)
    await expect(downloadFile(fetch, `${base}/model`, join(dir, 'd.onnx'), payload.length + 1, undefined, options)).rejects.toThrow(
      'Taille inattendue',
    )
  })

  it('downloads again a file of the right size whose hash is wrong, and never keeps a bad one', async () => {
    mode = 'normal'
    const sha256 = createHash('sha256').update(payload).digest('hex')
    const target = join(dir, 'e.onnx')
    // A finished but damaged download: right size, wrong bytes.
    writeFileSync(`${target}.part`, Buffer.alloc(payload.length, 7))
    await downloadFile(fetch, `${base}/model`, target, payload.length, undefined, { ...options, sha256 })
    expect(readFileSync(target).equals(payload)).toBe(true)
    expect(await sha256File(target)).toBe(sha256)

    const bad = join(dir, 'f.onnx')
    await expect(downloadFile(fetch, `${base}/model`, bad, payload.length, undefined, { ...options, sha256: '0'.repeat(64) })).rejects.toThrow(
      'abîmé',
    )
    expect(existsSync(bad)).toBe(false)
    expect(existsSync(`${bad}.part`)).toBe(false)
  })
})
