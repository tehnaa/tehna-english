import { repairPack } from './engines.ts'
import { chatText } from './llm.ts'
import { WorkerClient } from './rpc.ts'

export type Direction = 'en-fr' | 'fr-en'

let client: WorkerClient | null = null

/** Opus-MT in its worker; Ollama as the backup when the translation model is missing. */
export async function translate(text: string, direction: Direction): Promise<string> {
  try {
    client ??= new WorkerClient(new Worker(new URL('../workers/translate.worker.ts', import.meta.url), { type: 'module' }))
    return await client.call<string>('translate', { text, direction })
  } catch (error) {
    window.tehna?.log('warn', 'translate', `Opus-MT indisponible, Ollama prend le relais : ${String(error)}`)
    repairPack(direction === 'en-fr' ? 'opus-en-fr' : 'opus-fr-en')
    const language = direction === 'en-fr' ? 'French' : 'English'
    const reply = await chatText(
      [{ role: 'user', content: `Translate into natural ${language}. Reply with the translation only.\n\n${text}` }],
      0.2,
    )
    return reply.trim()
  }
}
