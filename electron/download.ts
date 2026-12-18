import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { pipeline } from 'node:stream/promises'

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<Response>

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** SHA-256 of a file, in hex (a 300 MB model takes about a second). */
export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/**
 * Downloads `url` to `target`. Bytes go to `target.part` first, so an interrupted download resumes
 * where it stopped (HTTP Range). The file is only renamed once its size is exactly `size` and, when
 * `sha256` is given, once its hash matches: a damaged file is deleted and downloaded again.
 */
export async function downloadFile(
  fetchFn: FetchLike,
  url: string,
  target: string,
  size: number,
  onBytes?: (bytes: number) => void,
  { attempts = 4, backoffMs = 1500, sha256 }: { attempts?: number; backoffMs?: number; sha256?: string } = {},
): Promise<void> {
  if (existsSync(target) && statSync(target).size === size) return
  mkdirSync(dirname(target), { recursive: true })
  const part = `${target}.part`
  let lastError: unknown
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      let have = existsSync(part) ? statSync(part).size : 0
      if (have > size) {
        rmSync(part)
        have = 0
      }
      if (have < size) {
        const response = await fetchFn(url, { headers: have ? { Range: `bytes=${have}-` } : {} })
        if (response.status === 200) have = 0
        else if (response.status !== 206) throw new Error(`HTTP ${response.status}`)
        if (!response.body) throw new Error('Réponse vide')
        const out = createWriteStream(part, { flags: have ? 'a' : 'w' })
        try {
          for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
            if (!out.write(chunk)) await once(out, 'drain')
            onBytes?.(chunk.byteLength)
          }
        } finally {
          out.end()
          await once(out, 'close')
        }
      }
      const got = statSync(part).size
      if (got !== size) throw new Error(`Taille inattendue : ${got} octets au lieu de ${size}`)
      if (sha256 && (await sha256File(part)) !== sha256) {
        rmSync(part, { force: true })
        throw new Error('Fichier abîmé (empreinte différente)')
      }
      renameSync(part, target)
      return
    } catch (error) {
      lastError = error
      if (attempt < attempts) await wait(backoffMs * attempt)
    }
  }
  throw lastError
}
