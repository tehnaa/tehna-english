import { z } from 'zod'
import type { ChatMessage, ChatResult, JsonRequest } from '../../preload/api.ts'
import { currentProfile } from './engines.ts'

export type { ChatMessage }

const llmModel = async () => (await currentProfile()).llm

/** Streams the tutor's reply. `onDelta` gets each piece of text as soon as Ollama writes it. */
export async function chatStream(
  messages: ChatMessage[],
  { temperature = 0.7, onDelta }: { temperature?: number; onDelta?: (delta: string) => void } = {},
): Promise<ChatResult> {
  const api = window.tehna
  if (!api) throw new Error('The tutor needs the Electron bridge')
  const id = crypto.randomUUID()
  const off = api.ollama.onChunk((chunk) => {
    if (chunk.id === id) onDelta?.(chunk.delta)
  })
  try {
    return await api.ollama.chat({ id, model: await llmModel(), messages, temperature })
  } finally {
    off()
  }
}

export async function chatText(messages: ChatMessage[], temperature = 0.7): Promise<string> {
  return (await chatStream(messages, { temperature })).text
}

export type JsonTransport = (request: JsonRequest) => Promise<string>

const STRICTER =
  'Your previous answer was not valid. Answer again with ONLY one JSON object that matches the schema exactly. No text before or after.'

/**
 * Asks Ollama for JSON forced by a schema, then validates it with zod. One retry with a stricter
 * instruction; after that, null: the caller carries on without this information, never crashes.
 */
export async function chatJson<T>(
  messages: ChatMessage[],
  schema: z.ZodType<T>,
  { temperature = 0.2, transport, model }: { temperature?: number; transport?: JsonTransport; model?: string } = {},
): Promise<T | null> {
  const send: JsonTransport = transport ?? ((request) => window.tehna!.ollama.json(request))
  const format = z.toJSONSchema(schema)
  for (let attempt = 0; attempt < 2; attempt++) {
    const request = {
      model: model ?? (await llmModel()),
      messages: attempt === 0 ? messages : [...messages, { role: 'user' as const, content: STRICTER }],
      temperature,
      format,
    }
    try {
      const parsed = schema.safeParse(JSON.parse(await send(request)))
      if (parsed.success) return parsed.data
      globalThis.window?.tehna?.log('warn', 'llm', `JSON hors schéma : ${parsed.error.message}`)
    } catch (error) {
      globalThis.window?.tehna?.log('warn', 'llm', `JSON illisible : ${String(error)}`)
    }
  }
  return null
}
