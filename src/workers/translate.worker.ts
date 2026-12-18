import { pipeline } from '@huggingface/transformers'
import { serve, setupTransformers } from './serve.ts'

type Direction = 'en-fr' | 'fr-en'
type Translator = (text: string) => Promise<{ translation_text: string }[]>

const MODELS: Record<Direction, string> = { 'en-fr': 'Xenova/opus-mt-en-fr', 'fr-en': 'Xenova/opus-mt-fr-en' }
const loaded = new Map<Direction, Promise<Translator>>()

function translator(direction: Direction): Promise<Translator> {
  let promise = loaded.get(direction)
  if (!promise) {
    setupTransformers()
    const options = { dtype: 'q8', device: 'wasm' } as Record<string, unknown>
    promise = pipeline('translation', MODELS[direction], options) as unknown as Promise<Translator>
    promise.catch(() => loaded.delete(direction))
    loaded.set(direction, promise)
  }
  return promise
}

serve({
  async translate({ text, direction }: { text: string; direction: Direction }) {
    const [output] = await (await translator(direction))(text)
    return output.translation_text
  },
})
