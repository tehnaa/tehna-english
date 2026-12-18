import { app, ipcMain } from 'electron'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { parseRange, protocolHeaders } from './shared.ts'

// Series bonus (section 8.12): only the videos the learner picked themselves. Their paths are kept in
// userData/series.json, and media://local/series/<id> streams them with byte ranges (seeking).

const VIDEO = /\.(mp4|m4v|webm)$/i
const registryFile = () => join(app.getPath('userData'), 'series.json')

function registry(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(registryFile(), 'utf8')) as Record<string, string>
  } catch {
    return {}
  }
}

export function registerSeries() {
  ipcMain.handle('series:register', (_event, path: string) => {
    if (!VIDEO.test(path) || !existsSync(path)) throw new Error('Vidéo mp4 ou webm introuvable')
    const id = createHash('sha1').update(path).digest('hex').slice(0, 16)
    writeFileSync(registryFile(), JSON.stringify({ ...registry(), [id]: path }))
    return id
  })
  ipcMain.handle('series:exists', (_event, id: string) => {
    const path = registry()[id]
    return Boolean(path && existsSync(path))
  })
}

export function serveSeries(request: Request): Response {
  const id = new URL(request.url).pathname.split('/')[2] ?? ''
  const file = registry()[id]
  if (!file || !existsSync(file)) return new Response('Introuvable', { status: 404 })
  const size = statSync(file).size
  const range = parseRange(request.headers.get('Range'), size)
  const { start, end } = range ?? { start: 0, end: size - 1 }
  const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      ...protocolHeaders('data', file),
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    },
  })
}
